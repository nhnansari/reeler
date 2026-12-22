import fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';
import { v4 as uuid } from 'uuid';
import {
  EXPORTS_DIR,
  SERVER_ROOT,
  TEMP_DIR,
  WHISPER_MODELS_DIR,
  MediaItem,
  addMediaItem,
  getApiKey,
  urlForFile,
} from '../../config/store.js';
import { getLocalWhisperStatus } from '../../routes/whisper.js';
import { probeMedia, runCommand } from '../ffmpeg.js';

export type TtsVoice = 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer' | (string & {});

const VOICE_PRESET_MAP: Record<string, string> = {
  onyx: 'en-US-AndrewNeural',
  alloy: 'en-US-GuyNeural',
  echo: 'en-US-ChristopherNeural',
  fable: 'en-GB-RyanNeural',
  nova: 'en-US-AriaNeural',
  shimmer: 'en-US-JennyNeural',
};

function resolveEdgeVoice(voice?: string): string {
  const v = (voice || 'onyx').trim();
  return VOICE_PRESET_MAP[v] || v;
}

function formatEdgeRate(speed: number): string {
  const clamped = Math.min(2.0, Math.max(0.5, Number(speed) || 1.0));
  const pct = Math.round((clamped - 1.0) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

export async function generateVoiceover(options: {
  text: string;
  voice?: TtsVoice;
  speed?: number;
  name?: string;
}): Promise<MediaItem> {
  const cleanText = options.text.trim();
  if (!cleanText) {
    throw new Error('Voiceover text cannot be empty');
  }

  const voiceLabel = (options.voice || 'onyx').trim();
  const edgeVoice = resolveEdgeVoice(voiceLabel);
  const rateStr = formatEdgeRate(options.speed ?? 1.0);

  const id = uuid();
  const outPath = path.join(EXPORTS_DIR, `${id}.mp3`);
  const scriptPath = path.join(SERVER_ROOT, 'scripts', 'tts_edge.py');

  await runCommand('python', [
    scriptPath,
    '--text', cleanText,
    '--voice', edgeVoice,
    '--rate', rateStr,
    '--output', outPath,
  ], 120_000);

  if (!fs.existsSync(outPath)) {
    throw new Error('Voiceover generation completed but MP3 file was not created');
  }

  const stat = fs.statSync(outPath);
  const probe = await probeMedia(outPath).catch(() => ({
    duration: 0,
    width: 0,
    height: 0,
    hasAudio: true,
    codec: 'mp3',
  }));

  return addMediaItem({
    id,
    name: options.name || `Voiceover (${voiceLabel})`,
    filename: `${id}.mp3`,
    url: urlForFile(outPath),
    filePath: outPath,
    type: 'audio',
    source: 'generated',
    duration: probe.duration,
    width: 0,
    height: 0,
    size: stat.size,
    createdAt: new Date().toISOString(),
    meta: { voice: voiceLabel, edgeVoice, text: cleanText },
  });
}

export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

function formatAssTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.min(99, Math.floor((rem - whole) * 100));
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function buildAssFromWords(
  words: WordTimestamp[],
  options: { width: number; height: number; style?: 'bold_pop' | 'classic'; highlightColor?: string },
): string {
  const playResX = options.width || 1080;
  const playResY = options.height || 1920;
  const fontSize = Math.min(64, Math.max(28, Math.round(Math.min(playResX, playResY) * 0.052)));
  const marginV = Math.round(playResY * 0.10);
  const marginH = Math.round(playResX * 0.06);
  const outline = Math.max(2, Math.round(fontSize * 0.065));
  const shadow = Math.max(1, Math.round(fontSize * 0.03));
  const highlight = options.highlightColor || '&H0000FFFF'; // ASS BGR yellow

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${playResX}
PlayResY: ${playResY}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,${fontSize},&H00FFFFFF,&H0000FFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${outline},${shadow},2,${marginH},${marginH},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const maxChunkChars = Math.min(28, Math.max(14, Math.floor((playResX * 0.84) / (fontSize * 0.62))));
  const chunks: WordTimestamp[][] = [];
  let currentChunk: WordTimestamp[] = [];
  let currentLen = 0;

  for (const w of words) {
    const clean = w.word.trim();
    if (!clean) continue;
    const nextLen = currentChunk.length === 0 ? clean.length : currentLen + 1 + clean.length;
    if (currentChunk.length >= 3 || (currentChunk.length > 0 && nextLen > maxChunkChars)) {
      chunks.push(currentChunk);
      currentChunk = [w];
      currentLen = clean.length;
    } else {
      currentChunk.push(w);
      currentLen = nextLen;
    }
  }
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  const sanitizeAssWord = (text: string) => text.trim().replace(/[{}]/g, '').toUpperCase();
  const events: string[] = [];

  for (const chunk of chunks) {
    if (options.style === 'classic') {
      const start = formatAssTime(chunk[0].start);
      const end = formatAssTime(chunk[chunk.length - 1].end);
      const text = chunk.map((w) => sanitizeAssWord(w.word)).join(' ');
      events.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${text}`);
    } else {
      // Word-by-word highlight within the chunk
      for (let activeIdx = 0; activeIdx < chunk.length; activeIdx++) {
        const w = chunk[activeIdx];
        const start = formatAssTime(w.start);
        const end = formatAssTime(
          activeIdx < chunk.length - 1 ? Math.max(w.end, chunk[activeIdx + 1].start) : w.end,
        );
        const line = chunk
          .map((item, j) =>
            j === activeIdx
              ? `{\\c${highlight}}${sanitizeAssWord(item.word)}{\\c&H00FFFFFF&}`
              : sanitizeAssWord(item.word),
          )
          .join(' ');
        events.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${line}`);
      }
    }
  }

  return `${header}\n${events.join('\n')}\n`;
}

export async function transcribeVideoWithWhisper(options: {
  videoPath: string;
  engine?: 'auto' | 'local' | 'openai';
  localModel?: 'tiny' | 'base' | 'small' | 'medium';
}): Promise<{
  words: WordTimestamp[];
  segments: TranscriptSegment[];
  engineUsed: 'local' | 'openai';
  duration: number;
  width: number;
  height: number;
}> {
  const probe = await probeMedia(options.videoPath);
  if (!probe.hasAudio) {
    throw new Error('This video has no audio track to transcribe.');
  }

  const localStatus = await getLocalWhisperStatus().catch(() => ({ installed: false, downloadedModels: [] as string[] }));
  const preferredModel = options.localModel && localStatus.downloadedModels.includes(options.localModel)
    ? options.localModel
    : localStatus.downloadedModels[0];
  const localReady = localStatus.installed && Boolean(preferredModel);
  const openaiKey = getApiKey('openai');

  let useEngine: 'local' | 'openai';
  if (options.engine === 'openai') {
    if (!openaiKey) {
      throw new Error('OpenAI API key is not configured. Connect your OpenAI API key in Settings or download Local Whisper.');
    }
    useEngine = 'openai';
  } else if (options.engine === 'local') {
    if (!localReady) {
      throw new Error('Local Whisper model is not downloaded yet. Download a Whisper model in Models -> Local Whisper.');
    }
    useEngine = 'local';
  } else {
    if (localReady) {
      useEngine = 'local';
    } else if (openaiKey) {
      useEngine = 'openai';
    } else {
      throw new Error('No transcription model available. Download a Local Whisper model in Models -> Local Whisper.');
    }
  }

  const audioTmp = path.join(TEMP_DIR, `whisper_${uuid()}.mp3`);
  try {
    let words: WordTimestamp[] = [];
    let segments: TranscriptSegment[] = [];

    if (useEngine === 'openai') {
      await runCommand('ffmpeg', [
        '-y', '-i', options.videoPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', audioTmp,
      ]);
      const openai = new OpenAI({ apiKey: openaiKey });
      const transcription = await openai.audio.transcriptions.create({
        file: fs.createReadStream(audioTmp),
        model: 'whisper-1',
        response_format: 'verbose_json',
        timestamp_granularities: ['word', 'segment'],
      });
      const raw = transcription as unknown as {
        words?: Array<{ word: string; start: number; end: number }>;
        segments?: Array<{ start: number; end: number; text: string }>;
      };
      words = (raw.words || []).map((w) => ({ word: w.word, start: w.start, end: w.end }));
      segments = (raw.segments || []).map((s) => ({
        start: Number(s.start.toFixed(2)),
        end: Number(s.end.toFixed(2)),
        text: s.text.trim(),
      }));
    } else {
      const scriptPath = path.join(SERVER_ROOT, 'scripts', 'whisper_local.py');
      const { stdout } = await runCommand('python', [
        scriptPath,
        'transcribe',
        '--audio', options.videoPath,
        '--model', preferredModel!,
        '--models-dir', WHISPER_MODELS_DIR,
      ], 1_200_000);
      const lines = stdout.trim().split(/\r?\n/);
      const lastLine = lines[lines.length - 1] || '{}';
      const parsed = JSON.parse(lastLine) as {
        type?: string;
        words?: WordTimestamp[];
        segments?: TranscriptSegment[];
        message?: string;
      };
      if (parsed.type === 'error') {
        throw new Error(parsed.message || 'Local Whisper transcription failed');
      }
      words = parsed.words || [];
      segments = parsed.segments || [];
    }

    if (words.length === 0 && segments.length === 0) {
      throw new Error('No speech detected in audio track.');
    }

    // Fallback: synthesize segments from words if needed
    if (segments.length === 0 && words.length > 0) {
      for (let i = 0; i < words.length; i += 12) {
        const chunk = words.slice(i, i + 12);
        segments.push({
          start: Number(chunk[0].start.toFixed(2)),
          end: Number(chunk[chunk.length - 1].end.toFixed(2)),
          text: chunk.map((w) => w.word).join(' '),
        });
      }
    }

    return {
      words,
      segments,
      engineUsed: useEngine,
      duration: probe.duration,
      width: probe.width,
      height: probe.height,
    };
  } finally {
    if (fs.existsSync(audioTmp)) fs.unlinkSync(audioTmp);
  }
}

const HOOK_PATTERNS = [
  /\b(how to|why you|stop doing|never do|secret|truth|mistake|biggest|best|worst|actually|literally|nobody tells you|here's why|watch this|listen)\b/i,
  /\b(\d+%|\$\d+|\d+x|\d+ reasons|\d+ steps|\d+ mistakes)\b/i,
  /[?!]/,
];

export interface ViralMomentCandidate {
  startTime: number;
  endTime: number;
  duration: number;
  score: number;
  hookText: string;
  transcript: string;
  reasons: string[];
}

export function scoreViralWindows(
  segments: TranscriptSegment[],
  options?: { minDuration?: number; maxDuration?: number; topK?: number; topic?: string },
): ViralMomentCandidate[] {
  const minDur = Math.max(8, options?.minDuration ?? 15);
  const maxDur = Math.max(minDur + 5, options?.maxDuration ?? 55);
  const topK = Math.min(10, Math.max(1, options?.topK ?? 5));
  const topicWords = (options?.topic || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const candidates: ViralMomentCandidate[] = [];

  for (let i = 0; i < segments.length; i++) {
    const start = segments[i].start;
    let end = segments[i].end;
    const windowSegs: TranscriptSegment[] = [segments[i]];

    for (let j = i + 1; j < segments.length; j++) {
      const nextEnd = segments[j].end;
      if (nextEnd - start > maxDur) break;
      windowSegs.push(segments[j]);
      end = nextEnd;
    }

    const dur = Number((end - start).toFixed(2));
    if (dur < minDur && i < segments.length - 1) continue;

    const fullText = windowSegs.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
    const wordCount = fullText.split(/\s+/).filter(Boolean).length;
    const wps = dur > 0 ? wordCount / dur : 0;

    let score = 0;
    const reasons: string[] = [];

    // Strong opening hook in first 1-2 segments
    const openingText = windowSegs.slice(0, 2).map((s) => s.text).join(' ');
    if (HOOK_PATTERNS[0].test(openingText)) {
      score += 30;
      reasons.push('Strong hook phrase');
    }
    if (HOOK_PATTERNS[1].test(fullText)) {
      score += 18;
      reasons.push('Specific numbers/stats');
    }
    if (HOOK_PATTERNS[2].test(openingText)) {
      score += 15;
      reasons.push('Question/emphasis');
    }

    // Ideal pacing (2.2 - 3.8 words/sec)
    if (wps >= 2.0 && wps <= 4.2) {
      score += 20;
      reasons.push('Engaging speaking pace');
    } else if (wps > 1.3) {
      score += 10;
    }

    // Sweet-spot reel duration (20-45s)
    if (dur >= 20 && dur <= 45) {
      score += 15;
      reasons.push('Ideal reel length');
    }

    if (topicWords.length > 0) {
      const lower = fullText.toLowerCase();
      const hits = topicWords.filter((tw) => lower.includes(tw)).length;
      if (hits > 0) {
        score += hits * 20;
        reasons.push('Matches requested topic');
      }
    }

    candidates.push({
      startTime: Number(start.toFixed(2)),
      endTime: Number(end.toFixed(2)),
      duration: dur,
      score,
      hookText: windowSegs[0].text,
      transcript: fullText,
      reasons: reasons.length > 0 ? reasons : ['Complete speech segment'],
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  // Deduplicate overlapping windows (>40% overlap)
  const picked: ViralMomentCandidate[] = [];
  for (const c of candidates) {
    const overlaps = picked.some((p) => {
      const overlapStart = Math.max(p.startTime, c.startTime);
      const overlapEnd = Math.min(p.endTime, c.endTime);
      const overlapDur = Math.max(0, overlapEnd - overlapStart);
      return overlapDur > Math.min(p.duration, c.duration) * 0.4;
    });
    if (!overlaps) {
      picked.push(c);
      if (picked.length >= topK) break;
    }
  }

  return picked;
}

export async function generateAutoCaptions(options: {
  videoPath: string;
  outputPath: string;
  style?: 'bold_pop' | 'classic';
  engine?: 'auto' | 'local' | 'openai';
  localModel?: 'tiny' | 'base' | 'small' | 'medium';
}): Promise<{ wordCount: number; engineUsed: 'local' | 'openai' }> {
  const { words, engineUsed, width, height } = await transcribeVideoWithWhisper({
    videoPath: options.videoPath,
    engine: options.engine,
    localModel: options.localModel,
  });

  const assTmp = path.join(TEMP_DIR, `subs_${uuid()}.ass`);
  try {
    const assContent = buildAssFromWords(words, {
      width: width || 1080,
      height: height || 1920,
      style: options.style || 'bold_pop',
    });
    fs.writeFileSync(assTmp, assContent, 'utf-8');

    const escapedAssPath = assTmp.replace(/\\/g, '/').replace(/:/g, '\\:');
    await runCommand('ffmpeg', [
      '-y',
      '-i', options.videoPath,
      '-vf', `ass='${escapedAssPath}'`,
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '22',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      options.outputPath,
    ]);

    return { wordCount: words.length, engineUsed };
  } finally {
    if (fs.existsSync(assTmp)) fs.unlinkSync(assTmp);
  }
}
