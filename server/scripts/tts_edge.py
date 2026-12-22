import argparse
import asyncio
import importlib.util
import subprocess
import sys


def ensure_edge_tts() -> None:
    if importlib.util.find_spec("edge_tts") is not None:
        return
    proc = subprocess.run(
        [sys.executable, "-m", "pip", "install", "-U", "edge-tts"],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Failed to install edge-tts: {proc.stderr[-500:]}")


async def synthesize(text: str, voice: str, rate: str, output_path: str) -> None:
    import edge_tts

    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    await communicate.save(output_path)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text", required=True)
    parser.add_argument("--voice", default="en-US-AndrewNeural")
    parser.add_argument("--rate", default="+0%")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    ensure_edge_tts()
    asyncio.run(synthesize(args.text, args.voice, args.rate, args.output))


if __name__ == "__main__":
    main()
