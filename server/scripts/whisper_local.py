import argparse
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

VALID_MODELS = {
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
}


def emit(obj: dict) -> None:
    print(json.dumps(obj), flush=True)


def is_faster_whisper_installed() -> bool:
    return importlib.util.find_spec("faster_whisper") is not None


def get_downloaded_models(models_dir: Path) -> list[str]:
    downloaded = []
    for name in VALID_MODELS:
        model_path = models_dir / name
        if model_path.exists() and (model_path / "model.bin").exists():
            downloaded.append(name)
    return downloaded


def cmd_status(models_dir: Path) -> None:
    emit({
        "installed": is_faster_whisper_installed(),
        "downloadedModels": get_downloaded_models(models_dir),
    })


def run_pip_install(packages: list[str], start_pct: int, end_pct: int) -> None:
    proc = subprocess.Popen(
        [sys.executable, "-m", "pip", "install", "-U", *packages],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    pct = start_pct
    step = max(1, (end_pct - start_pct) // 12)
    tail: list[str] = []
    assert proc.stdout is not None
    for raw_line in proc.stdout:
        line = raw_line.strip()
        if not line:
            continue
        tail.append(line)
        if len(tail) > 20:
            tail.pop(0)
        if line.startswith(("Collecting ", "Downloading ", "Installing collected", "Using cached ")):
            pct = min(end_pct, pct + step)
            emit({"type": "progress", "percent": pct, "message": line[:120]})
    code = proc.wait()
    if code != 0:
        emit({"type": "error", "message": f"pip install failed: {' | '.join(tail[-5:])}"})
        sys.exit(1)


def cmd_download(model_name: str, models_dir: Path) -> None:
    if model_name not in VALID_MODELS:
        emit({"type": "error", "message": f"Unknown model: {model_name}"})
        sys.exit(1)

    if not is_faster_whisper_installed():
        emit({"type": "progress", "percent": 5, "message": "Installing faster-whisper Python package..."})
        run_pip_install(["faster-whisper", "huggingface_hub"], 5, 22)

    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")
    emit({"type": "progress", "percent": 24, "message": f"Fetching {model_name} model metadata..."})

    import threading
    import time
    try:
        from huggingface_hub import HfApi, hf_hub_download

        repo_id = VALID_MODELS[model_name]
        target_dir = models_dir / model_name
        target_dir.mkdir(parents=True, exist_ok=True)

        api = HfApi(token=False)
        info = api.model_info(repo_id=repo_id, files_metadata=True, token=False)
        siblings = [s for s in (info.siblings or []) if s.rfilename]
        total_bytes = sum((s.size or 0) for s in siblings) or 1

        stop_monitor = threading.Event()
        current_file = {"name": "model files"}

        def monitor_dir() -> None:
            last_pct = -1
            while not stop_monitor.is_set():
                try:
                    cur_bytes = sum(p.stat().st_size for p in target_dir.rglob("*") if p.is_file())
                    ratio = min(1.0, cur_bytes / total_bytes)
                    pct = min(98, 25 + int(ratio * 73))
                    if pct != last_pct:
                        last_pct = pct
                        mb_done = cur_bytes / (1024 * 1024)
                        mb_total = total_bytes / (1024 * 1024)
                        emit({
                            "type": "progress",
                            "percent": pct,
                            "message": f"Downloading {current_file['name']} ({mb_done:.1f} / {mb_total:.1f} MB)...",
                        })
                except Exception:
                    pass
                time.sleep(0.5)

        monitor = threading.Thread(target=monitor_dir, daemon=True)
        monitor.start()
        try:
            for s in siblings:
                current_file["name"] = s.rfilename
                hf_hub_download(
                    repo_id=repo_id,
                    filename=s.rfilename,
                    local_dir=str(target_dir),
                    token=False,
                )
        finally:
            stop_monitor.set()
            monitor.join(timeout=1.0)
    except Exception as exc:
        emit({"type": "error", "message": f"{type(exc).__name__}: {exc}"})
        sys.exit(1)

    emit({"type": "progress", "percent": 100, "message": f"Local Whisper ({model_name}) ready!"})
    emit({"type": "done", "model": model_name})


def decode_audio(audio_path: str):
    import numpy as np

    # Pass samples directly: faster-whisper 1.2.1 uses an av.open argument removed in PyAV 19.
    decoded = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", audio_path,
         "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"],
        capture_output=True,
    )
    if decoded.returncode:
        detail = decoded.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg could not decode the audio: {detail}")
    if not decoded.stdout:
        raise ValueError("The audio track contains no samples.")
    return np.frombuffer(decoded.stdout, dtype="<f4")


def cmd_transcribe(audio_path: str, model_name: str, models_dir: Path) -> None:
    if not is_faster_whisper_installed():
        emit({"type": "error", "message": "faster-whisper is not installed. Download a local Whisper model first."})
        sys.exit(1)

    model_path = models_dir / model_name
    if not (model_path / "model.bin").exists():
        emit({"type": "error", "message": f"Local Whisper model '{model_name}' is not downloaded yet."})
        sys.exit(1)

    from faster_whisper import WhisperModel

    audio = decode_audio(audio_path)

    def transcribe(device: str):
        model = WhisperModel(str(model_path), device=device, compute_type="int8")
        segments, _info = model.transcribe(audio, word_timestamps=True)
        # Inference is lazy; missing CUDA libraries may only surface during iteration.
        return list(segments)

    try:
        segments = transcribe("auto")
    except RuntimeError as exc:
        if not any(name in str(exc).lower() for name in ("cuda", "cublas", "cudnn", "cufft")):
            raise
        print(f"GPU transcription unavailable ({exc}); retrying on CPU.", file=sys.stderr)
        segments = transcribe("cpu")

    words = []
    segs_out = []
    for seg in segments:
        seg_text = (seg.text or "").strip()
        if seg_text:
            segs_out.append({
                "start": round(seg.start, 2),
                "end": round(seg.end, 2),
                "text": seg_text,
            })
        if seg.words:
            for w in seg.words:
                txt = (w.word or "").strip()
                if txt:
                    words.append({"word": txt, "start": round(w.start, 3), "end": round(w.end, 3)})
        else:
            if seg_text:
                parts = seg_text.split()
                step = (seg.end - seg.start) / max(1, len(parts))
                for idx, p in enumerate(parts):
                    words.append({
                        "word": p,
                        "start": round(seg.start + idx * step, 3),
                        "end": round(seg.start + (idx + 1) * step, 3),
                    })

    emit({"type": "result", "segments": segs_out, "words": words})


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["status", "download", "transcribe"])
    parser.add_argument("--models-dir", required=True)
    parser.add_argument("--model", default="base")
    parser.add_argument("--audio", default="")
    args = parser.parse_args()

    models_dir = Path(args.models_dir)
    models_dir.mkdir(parents=True, exist_ok=True)

    if args.command == "status":
        cmd_status(models_dir)
    elif args.command == "download":
        cmd_download(args.model, models_dir)
    elif args.command == "transcribe":
        try:
            cmd_transcribe(args.audio, args.model, models_dir)
        except Exception as exc:
            sys.exit(f"Local Whisper transcription failed: {type(exc).__name__}: {exc}")


if __name__ == "__main__":
    main()
