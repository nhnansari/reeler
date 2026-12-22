import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { PROJECT_ROOT, STORAGE_DIR } from './config/store.js';
import { settingsRouter } from './routes/settings.js';
import { mediaRouter } from './routes/media.js';
import { assetsRouter } from './routes/assets.js';
import { studioRouter } from './routes/studio.js';
import { agentRouter } from './routes/agent.js';
import { templatesRouter } from './routes/templates.js';
import { jobsRouter } from './routes/jobs.js';
import { whisperRouter } from './routes/whisper.js';
import { modelsRouter } from './routes/models.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors({
  origin: (origin, cb) => {
    if (!origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      cb(null, true);
    } else {
      cb(new Error('Origin not allowed by CORS'));
    }
  },
}));
app.use(express.json({ limit: '10mb' }));

// Serve stored media (supports HTTP Range requests for video seeking)
app.use('/storage', express.static(STORAGE_DIR));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'reeler-studio', timestamp: new Date().toISOString() });
});

app.use('/api/settings', settingsRouter);
app.use('/api/media', mediaRouter);
app.use('/api/assets', assetsRouter);
app.use('/api/studio', studioRouter);
app.use('/api/templates', templatesRouter);
app.use('/api/jobs', jobsRouter);
app.use('/api/whisper', whisperRouter);
app.use('/api/models', modelsRouter);
app.use('/api/agent', agentRouter);

// Serve built client in production if present
const clientDist = path.join(PROJECT_ROOT, 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Reeler Studio server running at http://localhost:${PORT}`);
});
