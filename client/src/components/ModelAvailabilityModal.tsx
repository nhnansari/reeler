import { useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Download,
  KeyRound,
  Loader2,
  RefreshCw,
  Cpu,
} from 'lucide-react';
import { api } from '../api';
import { CopyableNotice } from './CopyButton';
import { ModelAvailabilityResponse, RenderJob } from '../types';

interface ModelAvailabilityModalProps {
  open: boolean;
  onClose: () => void;
  availability: ModelAvailabilityResponse | null;
  loading: boolean;
  activeJobs: RenderJob[];
  jobOutcomes: RenderJob[];
  onDismissJobOutcome: (id: string) => void;
  onTrackJob: (job: RenderJob) => void;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
}

export function ModelAvailabilityModal({
  open,
  onClose,
  availability,
  loading,
  activeJobs,
  jobOutcomes,
  onDismissJobOutcome,
  onTrackJob,
  onRefresh,
  onOpenSettings,
}: ModelAvailabilityModalProps) {
  const [whisperModel, setWhisperModel] = useState<'tiny' | 'base' | 'small' | 'medium'>('base');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleDownloadWhisper = async () => {
    setError(null);
    try {
      const { job } = await api.downloadWhisperModel(whisperModel);
      onTrackJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start Whisper download');
    }
  };

  const handleInstallTts = async () => {
    setError(null);
    try {
      const { job } = await api.installTts();
      onTrackJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start Edge TTS install');
    }
  };

  const handleInstallYtdlp = async () => {
    setError(null);
    try {
      const { job } = await api.installYtdlp();
      onTrackJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start yt-dlp install');
    }
  };

  const handleConnectApi = () => {
    onClose();
    onOpenSettings();
  };

  const busy = activeJobs.some(
    (j) => j.label.startsWith('Download Whisper') || j.label.startsWith('Install '),
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 sticky top-0 bg-zinc-900 z-10">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-violet-600/20 border border-violet-500/30 flex items-center justify-center">
              <Cpu className="h-4 w-4 text-violet-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Required Models &amp; API Availability</h2>
              <p className="text-xs text-zinc-400">
                Download local models for offline use or connect cloud APIs.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onRefresh}
              disabled={loading || busy}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-50"
              title="Re-check availability"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={onClose} className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              <CopyableNotice text={error}/>
            </div>
          )}

          {jobOutcomes.map((job) => (
            <div
              key={job.id}
              className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                job.status === 'done'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {job.status === 'done' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-medium">{job.label}</p>
                  <p className="text-[11px] opacity-90 break-words">
                    <CopyableNotice label="Copy job message" text={job.status === 'done'
                      ? job.message || 'Completed successfully.'
                      : job.error || 'Download failed.'}/>
                  </p>
                </div>
              </div>
              <button
                onClick={() => onDismissJobOutcome(job.id)}
                className="p-1 rounded hover:bg-black/20 shrink-0"
                aria-label="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          {activeJobs.map((job) => (
            <div key={job.id} className="p-3 rounded-xl bg-violet-500/10 border border-violet-500/30 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-violet-200">
                <span className="flex items-center gap-2 font-medium">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {job.label}
                </span>
                <span>{job.progress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-zinc-950 overflow-hidden">
                <div
                  className="h-full bg-violet-500 transition-all duration-300"
                  style={{ width: `${job.progress}%` }}
                />
              </div>
              {job.message && <CopyableNotice text={job.message} label="Copy job progress"/>}
            </div>
          ))}

          {!availability ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
              Checking model and API availability...
            </div>
          ) : (
            <>
              {/* 1. AI Director LLM */}
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-white">AI Director (Chat Agent)</h3>
                      {availability.aiDirector.ready ? (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="h-3 w-3" />
                          Ready ({availability.aiDirector.activeProvider.toUpperCase()})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <AlertTriangle className="h-3 w-3" />
                          API Key Required
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Active model: <span className="text-zinc-200 font-mono">{availability.aiDirector.activeModel}</span>
                    </p>
                  </div>
                  <button
                    onClick={handleConnectApi}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white flex items-center gap-1.5 shrink-0 transition"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {availability.aiDirector.ready ? 'Manage API Keys' : 'Connect API'}
                  </button>
                </div>
              </div>

              {/* 2. Auto-Captions (Whisper) */}
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-white">Auto-Captions (Whisper Speech-to-Text)</h3>
                      {availability.autoCaptions.ready ? (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="h-3 w-3" />
                          {availability.autoCaptions.local.ready ? 'Local Ready' : 'OpenAI API Ready'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <AlertTriangle className="h-3 w-3" />
                          Not Available
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Download a free offline Whisper model or connect an OpenAI API key.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    value={whisperModel}
                    onChange={(e) => setWhisperModel(e.target.value as 'tiny' | 'base' | 'small' | 'medium')}
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100"
                  >
                    {availability.autoCaptions.local.catalog.map((m) => {
                      const downloaded = availability.autoCaptions.local.downloadedModels.includes(m.id);
                      return (
                        <option key={m.id} value={m.id}>
                          {m.label} {downloaded ? '✓ Downloaded' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    onClick={handleDownloadWhisper}
                    disabled={busy || availability.autoCaptions.local.downloadedModels.includes(whisperModel)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 flex items-center gap-1.5 disabled:opacity-40 transition"
                  >
                    <Download className="h-3.5 w-3.5 text-violet-400" />
                    {availability.autoCaptions.local.downloadedModels.includes(whisperModel)
                      ? 'Model Downloaded'
                      : 'Download Local Model'}
                  </button>
                  <button
                    onClick={handleConnectApi}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                    {availability.autoCaptions.api.openaiConfigured ? 'OpenAI Connected' : 'Connect OpenAI API'}
                  </button>
                </div>
              </div>

              {/* 3. Voiceover (TTS) */}
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-medium text-white">Voiceover (Text-to-Speech)</h3>
                      {availability.voiceover.ready ? (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="h-3 w-3" />
                          {availability.voiceover.local.edgeTtsInstalled ? 'Edge TTS Installed' : 'OpenAI API Ready'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <AlertTriangle className="h-3 w-3" />
                          Not Installed
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Uses free Microsoft Edge Neural TTS locally or OpenAI TTS API.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    onClick={handleInstallTts}
                    disabled={busy || availability.voiceover.local.edgeTtsInstalled}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 flex items-center gap-1.5 disabled:opacity-40 transition"
                  >
                    <Download className="h-3.5 w-3.5 text-violet-400" />
                    {availability.voiceover.local.edgeTtsInstalled ? 'Edge TTS Installed' : 'Download Edge TTS'}
                  </button>
                  <button
                    onClick={handleConnectApi}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                    {availability.voiceover.api.openaiConfigured ? 'OpenAI Connected' : 'Connect OpenAI API'}
                  </button>
                </div>
              </div>

              {/* 4. Clip Downloader (yt-dlp) */}
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-medium text-white">Clip Downloader (yt-dlp)</h3>
                    {availability.dependencies.ytDlp ? (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        <CheckCircle2 className="h-3 w-3" />
                        Installed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        <AlertTriangle className="h-3 w-3" />
                        Not Installed
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Required for searching and downloading clips from YouTube, TikTok, and web URLs.
                  </p>
                </div>
                <button
                  onClick={handleInstallYtdlp}
                  disabled={busy || availability.dependencies.ytDlp}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-100 flex items-center gap-1.5 shrink-0 disabled:opacity-40 transition"
                >
                  <Download className="h-3.5 w-3.5 text-violet-400" />
                  {availability.dependencies.ytDlp ? 'Installed' : 'Download yt-dlp'}
                </button>
              </div>

              {/* 5. AI Scene Images */}
              <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-medium text-white">AI Scene Images (Optional)</h3>
                    {availability.imageGeneration.ready ? (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        <CheckCircle2 className="h-3 w-3" />
                        Gemini Connected
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                        Not Connected
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Used when &ldquo;AI-generated backgrounds&rdquo; is enabled in Prompt to Video.
                  </p>
                </div>
                <button
                  onClick={handleConnectApi}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 flex items-center gap-1.5 shrink-0 transition"
                >
                  <KeyRound className="h-3.5 w-3.5 text-violet-400" />
                  {availability.imageGeneration.ready ? 'Connected' : 'Connect Gemini API'}
                </button>
              </div>

              {/* 5. System Dependencies */}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-zinc-400">
                <span className="font-medium text-zinc-300">System Tools:</span>
                {(
                  [
                    { name: 'Python', ok: availability.dependencies.python },
                    { name: 'FFmpeg', ok: availability.dependencies.ffmpeg },
                    { name: 'yt-dlp', ok: availability.dependencies.ytDlp },
                  ] as const
                ).map((dep) => (
                  <span
                    key={dep.name}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                      dep.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${dep.ok ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                    {dep.name}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
