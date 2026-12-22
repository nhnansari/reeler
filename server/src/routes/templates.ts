import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import {
  MediaItem,
  StudioTemplate,
  getMediaById,
  getStore,
  getTemplateById,
  saveStore,
} from '../config/store.js';

export const templatesRouter = Router();

function hydrateTemplate(tpl: StudioTemplate) {
  const resources = tpl.resourceMediaIds
    .map((id) => getMediaById(id))
    .filter((m): m is MediaItem => Boolean(m));
  const samples = tpl.sampleMediaIds
    .map((id) => getMediaById(id))
    .filter((m): m is MediaItem => Boolean(m));
  return { ...tpl, resources, samples };
}

templatesRouter.get('/', (_req, res) => {
  const templates = getStore().templates.map(hydrateTemplate);
  res.json({ templates });
});

templatesRouter.post('/', (req, res) => {
  const body = req.body as Partial<StudioTemplate>;
  if (!body.name?.trim() || !body.prompt?.trim()) {
    res.status(400).json({ error: 'Template name and prompt are required' });
    return;
  }

  const now = new Date().toISOString();
  const tpl: StudioTemplate = {
    id: `tpl-${uuid().slice(0, 8)}`,
    name: body.name.trim(),
    description: (body.description || '').trim(),
    prompt: body.prompt.trim(),
    resourceMediaIds: Array.isArray(body.resourceMediaIds) ? body.resourceMediaIds.map(String) : [],
    sampleMediaIds: Array.isArray(body.sampleMediaIds) ? body.sampleMediaIds.map(String) : [],
    defaultAspect: body.defaultAspect && ['9:16', '4:5', '1:1', '16:9'].includes(body.defaultAspect)
      ? body.defaultAspect
      : '9:16',
    createdAt: now,
    updatedAt: now,
  };

  getStore().templates.unshift(tpl);
  saveStore();
  res.json({ template: hydrateTemplate(tpl) });
});

templatesRouter.put('/:id', (req, res) => {
  const tpl = getTemplateById(req.params.id);
  if (!tpl) {
    res.status(404).json({ error: 'Template not found' });
    return;
  }

  const body = req.body as Partial<StudioTemplate>;
  if (typeof body.name === 'string' && body.name.trim()) tpl.name = body.name.trim();
  if (typeof body.description === 'string') tpl.description = body.description.trim();
  if (typeof body.prompt === 'string' && body.prompt.trim()) tpl.prompt = body.prompt.trim();
  if (Array.isArray(body.resourceMediaIds)) tpl.resourceMediaIds = body.resourceMediaIds.map(String);
  if (Array.isArray(body.sampleMediaIds)) tpl.sampleMediaIds = body.sampleMediaIds.map(String);
  if (body.defaultAspect && ['9:16', '4:5', '1:1', '16:9'].includes(body.defaultAspect)) {
    tpl.defaultAspect = body.defaultAspect;
  }
  tpl.updatedAt = new Date().toISOString();

  saveStore();
  res.json({ template: hydrateTemplate(tpl) });
});

templatesRouter.delete('/:id', (req, res) => {
  const store = getStore();
  const idx = store.templates.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Template not found' });
    return;
  }
  store.templates.splice(idx, 1);
  saveStore();
  res.json({ ok: true });
});
