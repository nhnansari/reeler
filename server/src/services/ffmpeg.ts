import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuid } from 'uuid';
import { TEMP_DIR } from '../config/store.js';

export interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  codec: string;
}

export function runCommand(cmd: string, args: string[], timeoutMs = 180_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`${cmd} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    proc.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${cmd} exited with code ${code}: ${stderr.slice(-800)}`));
      }
    });
  });
}

export function runFfmpegWithProgress(
  args: string[],
  totalDurationSec: number,
  onProgress?: (pct: number) => void,
  timeoutMs = 1_800_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const fullArgs = ['-progress', 'pipe:1', '-nostats', ...args];
    const proc = spawn('ffmpeg', fullArgs, { windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`ffmpeg timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    proc.stdout.on('data', (chunk) => {
      if (!onProgress || totalDurationSec <= 0) return;
      const text = chunk.toString();
      const match = text.match(/out_time_us=(\d+)/);
      if (match) {
        const outSec = Number(match[1]) / 1_000_000;
        const pct = Math.min(99, Math.max(0, Math.round((outSec / totalDurationSec) * 100)));
        onProgress(pct);
      }
    });
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-800)}`));
      }
    });
  });
}

export async function probeMedia(filePath: string): Promise<ProbeResult> {
  const { stdout } = await runCommand('ffprobe', [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath,
  ], 30_000);

  const info = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      duration?: string;
    }>;
  };

  const videoStream = info.streams?.find((s) => s.codec_type === 'video');
  const audioStream = info.streams?.find((s) => s.codec_type === 'audio');
  const duration = Number(info.format?.duration || videoStream?.duration || audioStream?.duration || 0);

  return {
    duration: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : 0,
    width: videoStream?.width || 0,
    height: videoStream?.height || 0,
    hasAudio: Boolean(audioStream),
    codec: videoStream?.codec_name || audioStream?.codec_name || 'unknown',
  };
}

export function getTargetDimensions(aspect: '9:16' | '16:9' | '1:1' | '4:5'): { width: number; height: number } {
  switch (aspect) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '1:1':
      return { width: 1080, height: 1080 };
  }
}

function getCleanSansFontSpec(): string {
  const candidates = [
    'C:/Windows/Fonts/segoeui.ttf',
    'C:/Windows/Fonts/arial.ttf',
    'C:/Windows/Fonts/arialbd.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return `fontfile='${c.replace(/:/g, '\\:')}'`;
    }
  }
  return "font='Arial'";
}

function getFontSpec(): string {
  const candidates = [
    'C:/Windows/Fonts/arialbd.ttf',
    'C:/Windows/Fonts/impact.ttf',
    'C:/Windows/Fonts/segoeui.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      // Escape colon for ffmpeg filtergraph
      return `fontfile='${c.replace(/:/g, '\\:')}'`;
    }
  }
  return "font='Arial'";
}

function wrapText(text: string, maxChars = 26): string {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';
    for (const word of words) {
      if (word.length > maxChars) {
        if (current) {
          lines.push(current);
          current = '';
        }
        for (let i = 0; i < word.length; i += maxChars) {
          const slice = word.slice(i, i + maxChars);
          if (slice.length === maxChars) {
            lines.push(slice);
          } else {
            current = slice;
          }
        }
        continue;
      }
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.join('\n');
}

export function sanitizeColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  return /^[a-zA-Z0-9#@.]+$/.test(trimmed) ? trimmed : fallback;
}

function escapeDrawtextLine(line: string): string {
  return line
    .replace(/'/g, '\u2019')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%');
}

function buildWrappedDrawtextFilters(opts: {
  text: string;
  width: number;
  height: number;
  fontSize: number;
  fontSpec: string;
  fontColor: string;
  boxColor: string;
  placement: 'top' | 'center' | 'bottom';
  enableClause?: string;
  maxHeightRatio?: number;
}): string[] {
  let fontSize = opts.fontSize;
  const maxHeightPx = Math.round(opts.height * (opts.maxHeightRatio ?? (opts.placement === 'center' ? 0.55 : 0.28)));

  let lines: string[] = [];
  let lineHeight = Math.round(fontSize * 1.32);

  // Shrink font size if needed so multi-line captions stay within their zone and don't extend into the middle
  for (let attempt = 0; attempt < 8; attempt++) {
    const usableWidth = opts.width * 0.86;
    const approxCharWidth = fontSize * 0.56;
    const maxChars = Math.min(44, Math.max(10, Math.floor(usableWidth / approxCharWidth)));
    lines = wrapText(opts.text, maxChars).split('\n').filter(Boolean);
    lineHeight = Math.round(fontSize * 1.32);
    const totalHeight = lines.length > 0 ? (lines.length - 1) * lineHeight + fontSize : fontSize;
    if (totalHeight <= maxHeightPx || fontSize <= 20) {
      break;
    }
    fontSize = Math.max(20, Math.floor(fontSize * 0.85));
  }

  if (lines.length === 0) return [];

  const totalHeight = (lines.length - 1) * lineHeight + fontSize;
  const boxBorderW = Math.max(6, Math.round(fontSize * 0.22));
  const borderW = Math.max(2, Math.round(fontSize * 0.055));
  const enable = opts.enableClause || '';
  const baseParams = `${opts.fontSpec}:fontsize=${fontSize}:fontcolor=${opts.fontColor}:borderw=${borderW}:bordercolor=black:box=1:boxcolor=${opts.boxColor}:boxborderw=${boxBorderW}${enable}`;

  let startY: number;
  if (opts.placement === 'top') {
    startY = Math.round(opts.height * 0.06);
  } else if (opts.placement === 'center') {
    startY = Math.round((opts.height - totalHeight) / 2);
  } else {
    startY = Math.round(opts.height * 0.90 - totalHeight);
  }

  return lines.map((line, idx) => {
    const yPos = startY + idx * lineHeight;
    return `drawtext=text='${escapeDrawtextLine(line)}':${baseParams}:x=(w-text_w)/2:y=${yPos}`;
  });
}

type RenderProgress = (pct: number, message?: string) => void;

export async function trimVideo(
  inputPath: string,
  outputPath: string,
  startSeconds: number,
  endSeconds?: number,
  onProgress?: RenderProgress,
): Promise<void> {
  if (endSeconds !== undefined && endSeconds <= startSeconds) {
    throw new Error(`End time (${endSeconds}s) must be greater than start time (${startSeconds}s)`);
  }
  const args = ['-y', '-ss', String(Math.max(0, startSeconds)), '-i', inputPath];
  if (endSeconds !== undefined) {
    args.push('-t', String(endSeconds - Math.max(0, startSeconds)));
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath);
  const end = endSeconds ?? (await probeMedia(inputPath)).duration;
  await runFfmpegWithProgress(args, end - Math.max(0, startSeconds), onProgress, 180_000);
}

export async function convertAspectRatio(
  inputPath: string,
  outputPath: string,
  aspect: '9:16' | '16:9' | '1:1' = '9:16',
  mode: 'crop' | 'blur_pad' = 'blur_pad',
  onProgress?: RenderProgress,
): Promise<void> {
  const { width, height } = getTargetDimensions(aspect);
  let filterComplex: string;

  if (mode === 'crop') {
    filterComplex = `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1[v]`;
  } else {
    filterComplex =
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=24:6,setsar=1[bg];` +
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2[v]`;
  }

  const probe = await probeMedia(inputPath);
  const args = ['-y', '-i', inputPath, '-filter_complex', filterComplex, '-map', '[v]'];
  if (probe.hasAudio) {
    args.push('-map', '0:a', '-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputPath);
  await runFfmpegWithProgress(args, probe.duration, onProgress, 180_000);
}

export interface TextOverlayOptions {
  topText?: string;
  bottomText?: string;
  centerText?: string;
  fontSize?: number;
  fontColor?: string;
  boxColor?: string;
  startTime?: number;
  endTime?: number;
}

export async function addTextOverlay(
  inputPath: string,
  outputPath: string,
  options: TextOverlayOptions,
  onProgress?: RenderProgress,
): Promise<void> {
  const probe = await probeMedia(inputPath);
  const width = probe.width || 1080;
  const height = probe.height || 1920;
  const defaultFontSize = Math.min(56, Math.max(24, Math.round(Math.min(width, height) * 0.048)));
  const fontSpec = getFontSpec();
  const fontSize = Math.min(120, Math.max(16, Number(options.fontSize) || defaultFontSize));
  const fontColor = sanitizeColor(options.fontColor, 'white');
  const boxColor = sanitizeColor(options.boxColor, 'black@0.55');
  const enableClause =
    options.startTime !== undefined && options.endTime !== undefined
      ? `:enable='between(t,${options.startTime},${options.endTime})'`
      : '';

  const filters: string[] = [];

  if (options.topText) {
    filters.push(...buildWrappedDrawtextFilters({
      text: options.topText,
      width,
      height,
      fontSize,
      fontSpec,
      fontColor,
      boxColor,
      placement: 'top',
      enableClause,
    }));
  }
  if (options.centerText) {
    filters.push(...buildWrappedDrawtextFilters({
      text: options.centerText,
      width,
      height,
      fontSize,
      fontSpec,
      fontColor,
      boxColor,
      placement: 'center',
      enableClause,
    }));
  }
  if (options.bottomText) {
    filters.push(...buildWrappedDrawtextFilters({
      text: options.bottomText,
      width,
      height,
      fontSize,
      fontSpec,
      fontColor,
      boxColor,
      placement: 'bottom',
      enableClause,
    }));
  }

  if (filters.length === 0) {
    throw new Error('At least one of topText, centerText, or bottomText must be provided');
  }

  const args = ['-y', '-i', inputPath, '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p'];
  if (probe.hasAudio) {
    args.push('-c:a', 'copy');
  }
  args.push('-movflags', '+faststart', outputPath);
  await runFfmpegWithProgress(args, probe.duration, onProgress, 180_000);
}

export async function changeSpeed(inputPath: string, outputPath: string, speed: number, onProgress?: RenderProgress): Promise<void> {
  const clamped = Math.min(4, Math.max(0.25, speed));
  const probe = await probeMedia(inputPath);
  const videoFilter = `setpts=${(1 / clamped).toFixed(4)}*PTS`;

  // Chain atempo filters if outside 0.5..2.0
  const atempoParts: string[] = [];
  let rem = clamped;
  while (rem > 2.0) {
    atempoParts.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    atempoParts.push('atempo=0.5');
    rem /= 0.5;
  }
  atempoParts.push(`atempo=${rem.toFixed(4)}`);

  const args = ['-y', '-i', inputPath];
  if (probe.hasAudio) {
    args.push('-filter_complex', `[0:v]${videoFilter}[v];[0:a]${atempoParts.join(',')}[a]`, '-map', '[v]', '-map', '[a]', '-c:a', 'aac', '-b:a', '128k');
  } else {
    args.push('-vf', videoFilter);
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outputPath);
  await runFfmpegWithProgress(args, probe.duration / clamped, onProgress, 180_000);
}

export type TransitionType = 'cut' | 'fade' | 'wipeleft' | 'slideleft';

export async function concatVideos(
  inputPaths: string[],
  outputPath: string,
  aspect: '9:16' | '16:9' | '1:1' = '9:16',
  options: { transition?: TransitionType; transitionDuration?: number; onProgress?: RenderProgress } = {},
): Promise<void> {
  if (inputPaths.length < 2) {
    throw new Error('concatVideos requires at least 2 input clips');
  }

  const transition = options.transition || 'cut';
  const td = Math.min(1.5, Math.max(0.2, Number(options.transitionDuration) || 0.5));
  const { width, height } = getTargetDimensions(aspect);
  const normalizedPaths: string[] = [];
  const durations: number[] = [];

  try {
    for (const p of inputPaths) {
      options.onProgress?.(0, `Preparing clip ${normalizedPaths.length + 1} of ${inputPaths.length}`);
      const probe = await probeMedia(p);
      if (probe.width === 0 || probe.height === 0) {
        throw new Error(`Cannot concatenate "${path.basename(p)}": no video stream found`);
      }
      const normPath = path.join(TEMP_DIR, `norm_${uuid()}.mp4`);
      const filter =
        `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p`;

      const args = ['-y', '-i', p];
      if (!probe.hasAudio) {
        args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
        args.push('-vf', filter, '-map', '0:v', '-map', '1:a', '-shortest');
      } else {
        args.push('-vf', filter, '-map', '0:v', '-map', '0:a', '-ar', '44100', '-ac', '2');
      }
      args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-c:a', 'aac', '-b:a', '128k', normPath);
      await runCommand('ffmpeg', args);
      normalizedPaths.push(normPath);
      const normProbe = await probeMedia(normPath);
      durations.push(Math.max(0.5, normProbe.duration || probe.duration || 1));
    }

    const totalDuration = durations.reduce((a, b) => a + b, 0);
    options.onProgress?.(0, 'Combining clips…');

    if (transition === 'cut' || durations.some((d) => d <= td + 0.2)) {
      const listFile = path.join(TEMP_DIR, `concat_${uuid()}.txt`);
      const listContent = normalizedPaths.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n');
      fs.writeFileSync(listFile, listContent, 'utf-8');

      try {
        await runFfmpegWithProgress(
          [
            '-y',
            '-f', 'concat',
            '-safe', '0',
            '-i', listFile,
            '-c', 'copy',
            '-movflags', '+faststart',
            outputPath,
          ],
          totalDuration,
          options.onProgress,
        );
      } finally {
        if (fs.existsSync(listFile)) fs.unlinkSync(listFile);
      }
    } else {
      // Build xfade + acrossfade filtergraph
      const args = ['-y'];
      for (const np of normalizedPaths) {
        args.push('-i', np);
      }

      const vFilters: string[] = [];
      const aFilters: string[] = [];
      let prevV = '0:v';
      let prevA = '0:a';
      let offset = durations[0] - td;

      for (let i = 1; i < normalizedPaths.length; i++) {
        const outV = i === normalizedPaths.length - 1 ? 'v' : `v${i}`;
        const outA = i === normalizedPaths.length - 1 ? 'a' : `a${i}`;
        vFilters.push(
          `[${prevV}][${i}:v]xfade=transition=${transition}:duration=${td}:offset=${offset.toFixed(3)}[${outV}]`,
        );
        aFilters.push(`[${prevA}][${i}:a]acrossfade=d=${td}[${outA}]`);
        prevV = outV;
        prevA = outA;
        offset += durations[i] - td;
      }

      args.push(
        '-filter_complex', `${vFilters.join(';')};${aFilters.join(';')}`,
        '-map', '[v]',
        '-map', '[a]',
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        outputPath,
      );

      await runFfmpegWithProgress(args, totalDuration, options.onProgress);
    }
  } finally {
    for (const np of normalizedPaths) {
      if (fs.existsSync(np)) fs.unlinkSync(np);
    }
  }
}

export async function mixAudio(
  videoPath: string,
  audioPath: string,
  outputPath: string,
  options: { videoVolume?: number; audioVolume?: number; replaceAudio?: boolean; duckMusic?: boolean } = {},
  onProgress?: RenderProgress,
): Promise<void> {
  const probe = await probeMedia(videoPath);
  const vVol = options.videoVolume ?? (options.duckMusic ? 1.0 : 0.6);
  const aVol = options.audioVolume ?? (options.duckMusic ? 0.55 : 0.8);

  const args = ['-y', '-i', videoPath, '-i', audioPath];
  if (options.replaceAudio || !probe.hasAudio) {
    args.push(
      '-filter_complex', `[1:a]volume=${aVol}[a]`,
      '-map', '0:v',
      '-map', '[a]',
      '-shortest',
    );
  } else if (options.duckMusic) {
    // Sidechain compress music ([1:a]) whenever main video/voiceover ([0:a]) speaks
    args.push(
      '-filter_complex',
      `[0:a]volume=${vVol},asplit=2[voice][sc];` +
      `[1:a]volume=${aVol}[music];` +
      `[music][sc]sidechaincompress=threshold=0.02:ratio=6:attack=40:release=350[ducked];` +
      `[voice][ducked]amix=inputs=2:duration=first:dropout_transition=2[a]`,
      '-map', '0:v',
      '-map', '[a]',
    );
  } else {
    args.push(
      '-filter_complex', `[0:a]volume=${vVol}[a0];[1:a]volume=${aVol}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[a]`,
      '-map', '0:v',
      '-map', '[a]',
    );
  }
  args.push('-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath);
  await runFfmpegWithProgress(args, probe.duration, onProgress, 180_000);
}

export async function createStyledVideoFromSlides(
  slides: Array<{ imagePath?: string; text: string; duration?: number; bgColor?: string }>,
  outputPath: string,
  aspect: '9:16' | '16:9' | '1:1' = '9:16',
): Promise<void> {
  const { width, height } = getTargetDimensions(aspect);
  const fontSpec = getFontSpec();
  const segmentPaths: string[] = [];

  try {
    for (const slide of slides) {
      const dur = Math.min(15, Math.max(1.5, slide.duration || 3));
      const segPath = path.join(TEMP_DIR, `slide_${uuid()}.mp4`);
      const slideFilters = slide.text
        ? buildWrappedDrawtextFilters({
            text: slide.text,
            width,
            height,
            fontSize: 52,
            fontSpec,
            fontColor: 'white',
            boxColor: 'black@0.45',
            placement: 'center',
          })
        : [];
      const textFilter = slideFilters.length > 0 ? `,${slideFilters.join(',')}` : '';

      if (slide.imagePath && fs.existsSync(slide.imagePath)) {
        // Ken Burns subtle zoom on image
        const frames = Math.round(dur * 30);
        const vf = `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2},zoompan=z='min(zoom+0.0012,1.15)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=30,format=yuv420p${textFilter}`;
        await runCommand('ffmpeg', [
          '-y',
          '-loop', '1',
          '-i', slide.imagePath,
          '-f', 'lavfi',
          '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
          '-vf', vf,
          '-t', String(dur),
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '22',
          '-c:a', 'aac',
          '-shortest',
          segPath,
        ]);
      } else {
        const bg = sanitizeColor(slide.bgColor, '#111827');
        const vf = `format=yuv420p${textFilter}`;
        await runCommand('ffmpeg', [
          '-y',
          '-f', 'lavfi',
          '-i', `color=c=${bg}:s=${width}x${height}:d=${dur}:r=30`,
          '-f', 'lavfi',
          '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
          '-vf', vf,
          '-t', String(dur),
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '22',
          '-c:a', 'aac',
          '-shortest',
          segPath,
        ]);
      }
      segmentPaths.push(segPath);
    }

    if (segmentPaths.length === 1) {
      fs.copyFileSync(segmentPaths[0], outputPath);
    } else {
      await concatVideos(segmentPaths, outputPath, aspect);
    }
  } finally {
    for (const sp of segmentPaths) {
      if (fs.existsSync(sp)) fs.unlinkSync(sp);
    }
  }
}

export interface TopBarMemeOptions {
  caption: string;
  theme?: 'dark' | 'light';
  aspect?: '9:16' | '4:5' | '1:1';
  grayscale?: boolean;
  fontSize?: number;
}

export async function createTopBarMeme(
  inputPath: string,
  outputPath: string,
  options: TopBarMemeOptions,
  onProgress?: RenderProgress,
): Promise<void> {
  const aspect = options.aspect || '4:5';
  const theme = options.theme || 'dark';
  const { width, height } = getTargetDimensions(aspect);
  const bgHex = theme === 'light' ? '#ffffff' : '#14181d';
  const textHex = theme === 'light' ? '#111827' : '#f4f4f5';
  const fontSize = Math.min(84, Math.max(28, Number(options.fontSize) || 52));
  const lineHeight = Math.round(fontSize * 1.32);

  const maxChars = Math.min(36, Math.max(12, Math.floor((width * 0.86) / (fontSize * 0.56))));
  const wrappedLines = wrapText(options.caption, maxChars).split('\n').filter(Boolean);
  if (wrappedLines.length === 0) {
    throw new Error('Caption text is required');
  }

  const paddingY = 64;
  const headerHeight = Math.min(
    Math.round(height * 0.45),
    Math.max(220, wrappedLines.length * lineHeight + paddingY * 2),
  );
  const videoHeight = height - headerHeight;
  const fontSpec = getCleanSansFontSpec();
  const grayFilter = options.grayscale ? ',hue=s=0' : '';

  const totalTextHeight = wrappedLines.length * lineHeight;
  const startY = Math.round((headerHeight - totalTextHeight) / 2);

  const drawtextFilters = wrappedLines.map((line, idx) => {
    const escaped = line
      .replace(/'/g, '\u2019')
      .replace(/\\/g, '\\\\')
      .replace(/:/g, '\\:')
      .replace(/%/g, '\\%');
    const yPos = startY + idx * lineHeight;
    return `drawtext=text='${escaped}':${fontSpec}:fontsize=${fontSize}:fontcolor=${textHex}:x=(w-text_w)/2:y=${yPos}`;
  });

  const filterComplex =
    `[0:v]scale=${width}:${videoHeight}:force_original_aspect_ratio=increase,crop=${width}:${videoHeight}${grayFilter},setsar=1[vid];` +
    `color=c=${bgHex}:s=${width}x${height}[bg];` +
    `[bg][vid]overlay=0:${headerHeight}:shortest=1,${drawtextFilters.join(',')},format=yuv420p[v]`;

  const probe = await probeMedia(inputPath);
  const args = ['-y', '-i', inputPath, '-filter_complex', filterComplex, '-map', '[v]'];
  if (probe.hasAudio) {
    args.push('-map', '0:a', '-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outputPath);
  await runFfmpegWithProgress(args, probe.duration, onProgress, 180_000);
}
