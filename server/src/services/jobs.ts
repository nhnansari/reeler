import { v4 as uuid } from 'uuid';
import { MediaItem } from '../config/store.js';

export interface RenderJob {
  id: string;
  label: string;
  status: 'queued' | 'running' | 'done' | 'error';
  progress: number;
  message?: string;
  mediaItem?: MediaItem;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

const jobs = new Map<string, RenderJob>();

export function listJobs(): RenderJob[] {
  return Array.from(jobs.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 20);
}

export function getJob(id: string): RenderJob | undefined {
  return jobs.get(id);
}

export function enqueueRenderJob(
  label: string,
  runner: (setProgress: (pct: number, message?: string) => void) => Promise<MediaItem | undefined>,
): RenderJob {
  const now = new Date().toISOString();
  const job: RenderJob = {
    id: `job-${uuid().slice(0, 8)}`,
    label,
    status: 'running',
    progress: 0,
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(job.id, job);

  const setProgress = (pct: number, message?: string) => {
    job.progress = Math.min(100, Math.max(0, Math.round(pct)));
    if (message !== undefined) job.message = message;
    job.updatedAt = new Date().toISOString();
  };

  // Run asynchronously so HTTP returns immediately for long-form renders
  Promise.resolve()
    .then(() => runner(setProgress))
    .then((item) => {
      job.status = 'done';
      job.progress = 100;
      job.mediaItem = item;
      job.updatedAt = new Date().toISOString();
    })
    .catch((err) => {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : String(err);
      job.updatedAt = new Date().toISOString();
    });

  return job;
}
