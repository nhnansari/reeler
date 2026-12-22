import { spawn } from 'node:child_process';
import path from 'node:path';
import { Router } from 'express';
import { SERVER_ROOT, WHISPER_MODELS_DIR } from '../config/store.js';
import { runCommand } from '../services/ffmpeg.js';
import { enqueueRenderJob, listJobs } from '../services/jobs.js';

export const whisperRouter = Router();

const SCRIPT_PATH = path.join(SERVER_ROOT, 'scripts', 'whisper_local.py');

export const WHISPER_MODEL_CATALOG = [
  { id: 'tiny', label: 'Tiny (~75 MB)', description: 'Fastest, lowest RAM, good for clear speech' },
  { id: 'base', label: 'Base (~145 MB)', description: 'Balanced speed & accuracy (Recommended)' },
  { id: 'small', label: 'Small (~465 MB)', description: 'High accuracy for accents & fast speech' },
  { id: 'medium', label: 'Medium (~1.5 GB)', description: 'Near-studio accuracy, slower on CPU' },
];

export async function getLocalWhisperStatus(): Promise<{ installed: boolean; downloadedModels: string[] }> {
  const { stdout } = await runCommand('python', [
    SCRIPT_PATH,
    'status',
    '--models-dir', WHISPER_MODELS_DIR,
  ], 15_000);
  return JSON.parse(stdout.trim()) as { installed: boolean; downloadedModels: string[] };
}

whisperRouter.get('/status', async (_req, res) => {
  try {
    const status = await getLocalWhisperStatus();
    res.json({ ...status, catalog: WHISPER_MODEL_CATALOG });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

whisperRouter.post('/download', (req, res) => {
  const model = String(req.body?.model || 'base');
  if (!WHISPER_MODEL_CATALOG.some((m) => m.id === model)) {
    res.status(400).json({ error: `Invalid Whisper model: ${model}` });
    return;
  }

  const label = `Download Whisper (${model})`;
  const existing = listJobs().find((j) => j.status === 'running' && j.label === label);
  if (existing) {
    res.json({ ok: true, job: existing });
    return;
  }

  const job = enqueueRenderJob(label, (setProgress) => {
    return new Promise((resolve, reject) => {
      const proc = spawn('python', [
        SCRIPT_PATH,
        'download',
        '--model', model,
        '--models-dir', WHISPER_MODELS_DIR,
      ], { windowsHide: true });

      let buffer = '';
      let stderr = '';

      proc.stdout.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const ev = JSON.parse(trimmed) as { type: string; percent?: number; message?: string };
            if (ev.type === 'progress') {
              setProgress(ev.percent ?? 0, ev.message);
            } else if (ev.type === 'error') {
              reject(new Error(ev.message || 'Whisper download failed'));
            }
          } catch {
            // ignore non-json
          }
        }
      });

      proc.stderr.on('data', (d) => {
        stderr += d.toString();
      });

      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code === 0) {
          setProgress(100, `Local Whisper (${model}) ready!`);
          resolve(undefined);
        } else {
          reject(new Error(stderr.slice(-600) || `Whisper download exited with code ${code}`));
        }
      });
    });
  });

  res.json({ ok: true, job });
});
