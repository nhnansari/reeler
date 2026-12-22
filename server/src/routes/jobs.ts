import { Router } from 'express';
import { getJob, listJobs } from '../services/jobs.js';

export const jobsRouter = Router();

jobsRouter.get('/', (_req, res) => {
  res.json({ jobs: listJobs() });
});

jobsRouter.get('/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found' });
    return;
  }
  res.json({ job });
});
