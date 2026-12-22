import { spawn } from 'node:child_process';
import { Router } from 'express';
import { PROVIDER_MODELS, ProviderId, getApiKey, getStore } from '../config/store.js';
import { runCommand } from '../services/ffmpeg.js';
import { enqueueRenderJob, listJobs } from '../services/jobs.js';
import { WHISPER_MODEL_CATALOG, getLocalWhisperStatus } from './whisper.js';

export const modelsRouter = Router();

async function checkCommandAvailable(cmd: string, args: string[]): Promise<boolean> {
  try {
    await runCommand(cmd, args, 8_000);
    return true;
  } catch {
    return false;
  }
}

async function checkPythonModule(moduleName: string): Promise<boolean> {
  try {
    const { stdout } = await runCommand(
      'python',
      ['-c', `import importlib.util; print("1" if importlib.util.find_spec("${moduleName}") else "0")`],
      8_000,
    );
    return stdout.trim() === '1';
  } catch {
    return false;
  }
}

export async function getModelAvailability() {
  const { settings } = getStore();
  const activeProvider = settings.activeProvider;
  const activeModel = settings.activeModel;

  const geminiConfigured = Boolean(getApiKey('gemini'));
  const openaiConfigured = Boolean(getApiKey('openai'));
  const deepseekConfigured = Boolean(getApiKey('deepseek'));
  const orcarouterConfigured = Boolean(getApiKey('orcarouter'));

  const providerConfigured: Record<ProviderId, boolean> = {
    gemini: geminiConfigured,
    openai: openaiConfigured,
    deepseek: deepseekConfigured,
    orcarouter: orcarouterConfigured,
    local: true,
  };

  const [whisperLocal, edgeTtsInstalled, pythonAvailable, ffmpegAvailable, ytDlpAvailable] = await Promise.all([
    getLocalWhisperStatus().catch(() => ({ installed: false, downloadedModels: [] as string[] })),
    checkPythonModule('edge_tts'),
    checkCommandAvailable('python', ['--version']),
    checkCommandAvailable('ffmpeg', ['-version']),
    checkPythonModule('yt_dlp'),
  ]);

  const whisperLocalReady = whisperLocal.installed && whisperLocal.downloadedModels.length > 0;
  const autoCaptionsReady = whisperLocalReady || openaiConfigured;
  const voiceoverReady = edgeTtsInstalled || openaiConfigured;
  const aiDirectorReady = providerConfigured[activeProvider];

  return {
    aiDirector: {
      ready: aiDirectorReady,
      activeProvider,
      activeModel,
      providers: providerConfigured,
      availableModels: PROVIDER_MODELS,
    },
    autoCaptions: {
      ready: autoCaptionsReady,
      local: {
        installed: whisperLocal.installed,
        downloadedModels: whisperLocal.downloadedModels,
        ready: whisperLocalReady,
        catalog: WHISPER_MODEL_CATALOG,
      },
      api: {
        openaiConfigured,
      },
    },
    voiceover: {
      ready: voiceoverReady,
      local: {
        edgeTtsInstalled,
      },
      api: {
        openaiConfigured,
      },
    },
    imageGeneration: {
      ready: geminiConfigured,
      api: {
        geminiConfigured,
      },
    },
    dependencies: {
      python: pythonAvailable,
      ffmpeg: ffmpegAvailable,
      ytDlp: ytDlpAvailable,
    },
  };
}

modelsRouter.get('/availability', async (_req, res) => {
  try {
    const availability = await getModelAvailability();
    res.json(availability);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

function enqueuePipInstallJob(label: string, pkgName: string, readyMessage: string) {
  const existing = listJobs().find((j) => j.status === 'running' && j.label === label);
  if (existing) return existing;

  return enqueueRenderJob(label, (setProgress) => {
    return new Promise((resolve, reject) => {
      setProgress(10, `Starting ${pkgName} installation...`);
      const proc = spawn('python', ['-m', 'pip', 'install', '-U', pkgName], { windowsHide: true });
      let buffer = '';
      let stderr = '';
      let pct = 10;

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        if (/^(Collecting|Downloading|Using cached|Installing collected|Successfully installed)/i.test(trimmed)) {
          pct = Math.min(95, pct + 14);
          setProgress(pct, trimmed.slice(0, 120));
        }
      };

      proc.stdout.on('data', (chunk) => {
        buffer += chunk.toString();
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        lines.forEach(handleLine);
      });
      proc.stderr.on('data', (d) => {
        stderr += d.toString();
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (buffer.trim()) handleLine(buffer);
        if (code === 0) {
          setProgress(100, readyMessage);
          resolve(undefined);
        } else {
          reject(new Error(stderr.slice(-600) || `pip install ${pkgName} exited with code ${code}`));
        }
      });
    });
  });
}

modelsRouter.post('/install-tts', (_req, res) => {
  const job = enqueuePipInstallJob('Install Edge TTS (Local Voiceover)', 'edge-tts', 'Edge TTS installed and ready!');
  res.json({ ok: true, job });
});

modelsRouter.post('/install-ytdlp', (_req, res) => {
  const job = enqueuePipInstallJob('Install yt-dlp (Clip Downloader)', 'yt-dlp', 'yt-dlp installed and ready!');
  res.json({ ok: true, job });
});
