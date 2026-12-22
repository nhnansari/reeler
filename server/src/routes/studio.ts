import { Router } from 'express';
import { getMediaById } from '../config/store.js';
import { executeStudioTool } from '../services/ai/tools.js';
import { enqueueRenderJob } from '../services/jobs.js';

export const studioRouter = Router();

const ACTION_TO_TOOL: Record<string, string> = {
  trim: 'trim_video',
  aspect: 'convert_to_reel_format',
  caption: 'add_meme_caption',
  'meme-card': 'create_top_bar_meme',
  speed: 'change_speed',
  concat: 'concat_clips',
  'mix-audio': 'mix_audio',
  voiceover: 'generate_voiceover',
  'auto-captions': 'add_auto_captions',
  generate: 'create_video_from_prompt',
  keyframe: 'keyframe_transform',
  pip: 'picture_in_picture',
  'color-filter': 'apply_color_filter',
  'speed-ramp': 'speed_ramp',
  sfx: 'insert_sound_effect',
  'chroma-key': 'chroma_key',
};

async function runToolRoute(toolName: string, args: Record<string, unknown>, res: import('express').Response) {
  try {
    const result = await executeStudioTool(toolName, args);
    const createdMedia = result.createdMediaId ? getMediaById(result.createdMediaId) : undefined;
    res.json({ ok: true, result: result.output, item: createdMedia });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(400).json({ ok: false, error: msg });
  }
}

studioRouter.post('/async/:action', (req, res) => {
  const toolName = ACTION_TO_TOOL[req.params.action];
  if (!toolName) {
    res.status(404).json({ ok: false, error: `Unknown studio action: ${req.params.action}` });
    return;
  }
  const job = enqueueRenderJob(`Render: ${req.params.action}`, async (setProgress) => {
    const result = await executeStudioTool(toolName, req.body, setProgress);
    return result.createdMediaId ? getMediaById(result.createdMediaId) : undefined;
  });
  res.json({ ok: true, job });
});

studioRouter.post('/trim', (req, res) => runToolRoute('trim_video', req.body, res));
studioRouter.post('/aspect', (req, res) => runToolRoute('convert_to_reel_format', req.body, res));
studioRouter.post('/caption', (req, res) => runToolRoute('add_meme_caption', req.body, res));
studioRouter.post('/meme-card', (req, res) => runToolRoute('create_top_bar_meme', req.body, res));
studioRouter.post('/speed', (req, res) => runToolRoute('change_speed', req.body, res));
studioRouter.post('/concat', (req, res) => runToolRoute('concat_clips', req.body, res));
studioRouter.post('/mix-audio', (req, res) => runToolRoute('mix_audio', req.body, res));
studioRouter.post('/voiceover', (req, res) => runToolRoute('generate_voiceover', req.body, res));
studioRouter.post('/auto-captions', (req, res) => runToolRoute('add_auto_captions', req.body, res));
studioRouter.post('/generate', (req, res) => runToolRoute('create_video_from_prompt', req.body, res));
studioRouter.post('/keyframe', (req, res) => runToolRoute('keyframe_transform', req.body, res));
studioRouter.post('/pip', (req, res) => runToolRoute('picture_in_picture', req.body, res));
studioRouter.post('/color-filter', (req, res) => runToolRoute('apply_color_filter', req.body, res));
studioRouter.post('/speed-ramp', (req, res) => runToolRoute('speed_ramp', req.body, res));
studioRouter.post('/sfx', (req, res) => runToolRoute('insert_sound_effect', req.body, res));
studioRouter.post('/chroma-key', (req, res) => runToolRoute('chroma_key', req.body, res));
