import path from 'node:path';
import {
  getTargetDimensions,
  probeMedia,
  runFfmpegWithProgress,
  sanitizeColor,
} from './ffmpeg.js';

type RenderProgress = (pct: number, message?: string) => void;

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);

function isImageFile(filePath: string, duration: number): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) || duration <= 0;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function buildAtempoChain(speed: number): string {
  const parts: string[] = [];
  let rem = clamp(speed, 0.25, 4.0);
  while (rem > 2.0) {
    parts.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    parts.push('atempo=0.5');
    rem /= 0.5;
  }
  parts.push(`atempo=${rem.toFixed(4)}`);
  return parts.join(',');
}

// ============================================================================
// 1. Manual Keyframing / Positioning
// ============================================================================

export type EasingType = 'linear' | 'ease_in' | 'ease_out' | 'ease_in_out';

export interface KeyframePoint {
  time: number;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
}

export interface KeyframeTransformOptions {
  keyframes: KeyframePoint[];
  easing?: EasingType;
  aspect?: '9:16' | '16:9' | '1:1' | '4:5';
  bgColor?: string;
  duration?: number;
}

function buildPiecewiseExpr(
  points: Array<{ time: number; value: number }>,
  easing: EasingType,
): string {
  if (points.length === 1) {
    return points[0].value.toFixed(4);
  }

  let expr = points[points.length - 1].value.toFixed(4);

  for (let i = points.length - 2; i >= 0; i--) {
    const t0 = points[i].time;
    const t1 = points[i + 1].time;
    const v0 = points[i].value;
    const v1 = points[i + 1].value;
    const dt = Math.max(0.0001, t1 - t0);
    const dv = v1 - v0;

    let segExpr: string;
    if (Math.abs(dv) < 1e-6) {
      segExpr = v0.toFixed(4);
    } else {
      const p = `clip((t-${t0.toFixed(4)})/${dt.toFixed(4)},0,1)`;
      let eased: string;
      switch (easing) {
        case 'ease_in':
          eased = `pow(${p},2)`;
          break;
        case 'ease_out':
          eased = `(1-pow(1-${p},2))`;
          break;
        case 'ease_in_out':
          eased = `if(lt(${p},0.5),2*pow(${p},2),1-2*pow(1-${p},2))`;
          break;
        default:
          eased = p;
      }
      segExpr = `(${v0.toFixed(4)}+${dv.toFixed(4)}*${eased})`;
    }

    expr = `if(lt(t,${t1.toFixed(4)}),${segExpr},${expr})`;
  }

  return expr;
}

export async function keyframeTransform(
  inputPath: string,
  outputPath: string,
  options: KeyframeTransformOptions,
  onProgress?: RenderProgress,
): Promise<void> {
  if (!options.keyframes || options.keyframes.length === 0) {
    throw new Error('At least one keyframe is required');
  }

  const probe = await probeMedia(inputPath);
  const isImg = isImageFile(inputPath, probe.duration);
  const totalDuration = isImg
    ? clamp(Number(options.duration) || 5, 0.5, 120)
    : Math.max(0.5, probe.duration);

  const dims = options.aspect
    ? getTargetDimensions(options.aspect)
    : {
        width: probe.width > 0 ? probe.width : 1080,
        height: probe.height > 0 ? probe.height : 1920,
      };
  const width = Math.max(2, Math.round(dims.width / 2) * 2);
  const height = Math.max(2, Math.round(dims.height / 2) * 2);

  // Sort keyframes by time and deduplicate identical timestamps (last wins)
  const deduped = new Map<number, KeyframePoint>();
  for (const kf of [...options.keyframes].sort((a, b) => a.time - b.time)) {
    const t = Math.max(0, Number(kf.time) || 0);
    deduped.set(t, { ...kf, time: t });
  }
  const sorted = Array.from(deduped.values()).sort((a, b) => a.time - b.time);

  const easing: EasingType = options.easing || 'ease_in_out';
  const bg = sanitizeColor(options.bgColor, '#000000');

  const xPoints = sorted.map((k) => ({ time: k.time, value: clamp(k.x ?? 0.5, -1, 2) }));
  const yPoints = sorted.map((k) => ({ time: k.time, value: clamp(k.y ?? 0.5, -1, 2) }));
  const scalePoints = sorted.map((k) => ({ time: k.time, value: clamp(k.scale ?? 1.0, 0.05, 5.0) }));
  const rotPoints = sorted.map((k) => ({ time: k.time, value: ((k.rotation ?? 0) * Math.PI) / 180 }));
  const opPoints = sorted.map((k) => ({ time: k.time, value: clamp(k.opacity ?? 1.0, 0, 1) }));

  const xExpr = buildPiecewiseExpr(xPoints, easing);
  const yExpr = buildPiecewiseExpr(yPoints, easing);
  const scaleExpr = buildPiecewiseExpr(scalePoints, easing);
  const rotExpr = buildPiecewiseExpr(rotPoints, easing);
  const opExpr = buildPiecewiseExpr(opPoints, easing);

  const hasRotation = rotPoints.some((p) => Math.abs(p.value) > 1e-4);
  const hasOpacity = opPoints.some((p) => Math.abs(p.value - 1.0) > 1e-3);

  const fgChain: string[] = [
    '[0:v]format=rgba',
    `scale=w='max(2,trunc(iw*(${scaleExpr})/2)*2)':h='max(2,trunc(ih*(${scaleExpr})/2)*2)':eval=frame`,
  ];
  if (hasRotation) {
    fgChain.push(`rotate=a='${rotExpr}':fillcolor=none:ow=rotw(iw):oh=roth(ih)`);
  }
  if (hasOpacity) {
    fgChain.push(`format=yuva420p,geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='alpha(X,Y)*(${opExpr})'`);
  }

  const filterComplex =
    `color=c=${bg}:s=${width}x${height}:r=30:d=${totalDuration.toFixed(3)}[bg];` +
    `${fgChain.join(',')}[fg];` +
    `[bg][fg]overlay=x='(W*(${xExpr}))-w/2':y='(H*(${yExpr}))-h/2':shortest=1,format=yuv420p[v]`;

  const args = ['-y'];
  if (isImg) {
    args.push('-loop', '1', '-t', totalDuration.toFixed(3));
  }
  args.push('-i', inputPath, '-filter_complex', filterComplex, '-map', '[v]');
  if (probe.hasAudio && !isImg) {
    args.push('-map', '0:a', '-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outputPath);

  await runFfmpegWithProgress(args, totalDuration, onProgress, 180_000);
}

// ============================================================================
// 2. Picture-in-Picture Overlay
// ============================================================================

export type PipPosition = 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right' | 'center' | 'custom';

export interface PictureInPictureOptions {
  position?: PipPosition;
  x?: number;
  y?: number;
  scale?: number;
  margin?: number;
  startTime?: number;
  endTime?: number;
  roundedCorners?: boolean;
  borderWidth?: number;
  borderColor?: string;
  audioMode?: 'base_only' | 'overlay_only' | 'mix';
  overlayVolume?: number;
}

export async function pictureInPicture(
  basePath: string,
  overlayPath: string,
  outputPath: string,
  options: PictureInPictureOptions = {},
  onProgress?: RenderProgress,
): Promise<void> {
  const baseProbe = await probeMedia(basePath);
  const ovProbe = await probeMedia(overlayPath);
  if (baseProbe.width === 0 || baseProbe.height === 0) {
    throw new Error('Base video has no video stream');
  }
  if (ovProbe.width === 0 || ovProbe.height === 0) {
    throw new Error('Overlay media has no video stream');
  }

  const ovIsImg = isImageFile(overlayPath, ovProbe.duration);
  const scale = clamp(Number(options.scale) || 0.3, 0.1, 0.9);
  const margin = Math.max(0, Math.round(Number(options.margin) ?? 36));
  const pipW = Math.max(32, Math.round((baseProbe.width * scale) / 2) * 2);
  const startTime = Math.max(0, Number(options.startTime) || 0);
  const endTime = options.endTime !== undefined ? Math.max(startTime + 0.1, Number(options.endTime)) : undefined;
  const rounded = options.roundedCorners !== undefined ? Boolean(options.roundedCorners) : true;
  const borderWidth = clamp(Math.round(Number(options.borderWidth) || 0), 0, 20);
  const borderColor = sanitizeColor(options.borderColor, 'white');
  const audioMode = options.audioMode || 'base_only';
  const ovVol = clamp(Number(options.overlayVolume) || 0.8, 0, 2);

  const ovSteps: string[] = [];
  if (!ovIsImg && startTime > 0) {
    ovSteps.push(`setpts=PTS-STARTPTS+${startTime.toFixed(3)}/TB`);
  }
  ovSteps.push(`scale=${pipW}:-2:flags=lanczos`);
  if (borderWidth > 0) {
    ovSteps.push(`pad=w=iw+${borderWidth * 2}:h=ih+${borderWidth * 2}:x=${borderWidth}:y=${borderWidth}:color=${borderColor}`);
  }
  if (rounded) {
    const r = 18;
    ovSteps.push(
      `format=yuva420p,geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='if(gt(abs(W/2-X),W/2-${r})*gt(abs(H/2-Y),H/2-${r}),if(lte(hypot(${r}-(W/2-abs(W/2-X)),${r}-(H/2-abs(H/2-Y))),${r}),255,0),255)'`,
    );
  }

  let xExpr: string;
  let yExpr: string;
  switch (options.position || 'bottom_right') {
    case 'top_left':
      xExpr = String(margin);
      yExpr = String(margin);
      break;
    case 'top_right':
      xExpr = `W-w-${margin}`;
      yExpr = String(margin);
      break;
    case 'bottom_left':
      xExpr = String(margin);
      yExpr = `H-h-${margin}`;
      break;
    case 'center':
      xExpr = '(W-w)/2';
      yExpr = '(H-h)/2';
      break;
    case 'custom': {
      const nx = clamp(Number(options.x) ?? 0.5, 0, 1);
      const ny = clamp(Number(options.y) ?? 0.5, 0, 1);
      xExpr = `(W*${nx.toFixed(4)})-w/2`;
      yExpr = `(H*${ny.toFixed(4)})-h/2`;
      break;
    }
    case 'bottom_right':
    default:
      xExpr = `W-w-${margin}`;
      yExpr = `H-h-${margin}`;
      break;
  }

  const enableClause =
    startTime > 0 || endTime !== undefined
      ? `:enable='between(t,${startTime.toFixed(3)},${(endTime ?? Math.max(baseProbe.duration, 3600)).toFixed(3)})'`
      : '';

  const filterParts: string[] = [
    `[1:v]${ovSteps.join(',')}[pip]`,
    `[0:v][pip]overlay=x='${xExpr}':y='${yExpr}':eof_action=pass${enableClause},format=yuv420p[v]`,
  ];

  const args = ['-y', '-i', basePath];
  if (ovIsImg) {
    args.push('-loop', '1', '-t', String(Math.max(1, baseProbe.duration)));
  }
  args.push('-i', overlayPath);

  let audioMap: string | null = null;
  const delayMs = Math.round(startTime * 1000);

  if (audioMode === 'overlay_only' && ovProbe.hasAudio && !ovIsImg) {
    filterParts.push(
      delayMs > 0
        ? `[1:a]volume=${ovVol},adelay=delays=${delayMs}:all=1[a]`
        : `[1:a]volume=${ovVol}[a]`,
    );
    audioMap = '[a]';
  } else if (audioMode === 'mix' && baseProbe.hasAudio && ovProbe.hasAudio && !ovIsImg) {
    const ovAudio = delayMs > 0
      ? `[1:a]volume=${ovVol},adelay=delays=${delayMs}:all=1[a1]`
      : `[1:a]volume=${ovVol}[a1]`;
    filterParts.push(ovAudio);
    filterParts.push('[0:a][a1]amix=inputs=2:duration=first:normalize=0[a]');
    audioMap = '[a]';
  } else if (baseProbe.hasAudio) {
    audioMap = '0:a';
  } else if (ovProbe.hasAudio && !ovIsImg && audioMode === 'mix') {
    filterParts.push(
      delayMs > 0
        ? `[1:a]volume=${ovVol},adelay=delays=${delayMs}:all=1[a]`
        : `[1:a]volume=${ovVol}[a]`,
    );
    audioMap = '[a]';
  }

  args.push('-filter_complex', filterParts.join(';'), '-map', '[v]');
  if (audioMap) {
    args.push('-map', audioMap, '-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outputPath);

  await runFfmpegWithProgress(args, baseProbe.duration, onProgress, 180_000);
}

// ============================================================================
// 3. LUTs / Color Filters Beyond Grayscale
// ============================================================================

export type ColorFilterPreset =
  | 'none'
  | 'cinematic_teal_orange'
  | 'vintage_film'
  | 'warm_golden'
  | 'cool_moody'
  | 'high_contrast_bw'
  | 'sepia'
  | 'cyberpunk_neon'
  | 'vibrant_pop'
  | 'faded_matte'
  | 'noir';

export interface ColorFilterOptions {
  preset?: ColorFilterPreset;
  lutPath?: string;
  intensity?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  gamma?: number;
  vignette?: boolean;
}

const PRESET_FILTERS: Record<ColorFilterPreset, string[]> = {
  none: [],
  cinematic_teal_orange: [
    'colorbalance=rs=-0.12:gs=-0.02:bs=0.14:rm=0.04:gm=0.0:bm=-0.04:rh=0.16:gh=0.04:bh=-0.14',
    'eq=contrast=1.12:saturation=1.15',
  ],
  vintage_film: [
    'curves=r=\'0/0.06 0.5/0.52 1/0.94\':g=\'0/0.04 0.5/0.5 1/0.92\':b=\'0/0.08 0.5/0.46 1/0.86\'',
    'eq=contrast=0.95:saturation=0.78',
  ],
  warm_golden: [
    'colorbalance=rs=0.08:gs=0.03:bs=-0.08:rm=0.1:gm=0.04:bm=-0.1:rh=0.14:gh=0.06:bh=-0.12',
    'eq=contrast=1.06:saturation=1.22:brightness=0.03',
  ],
  cool_moody: [
    'colorbalance=rs=-0.1:gs=0.0:bs=0.14:rm=-0.06:gm=0.0:bm=0.08:rh=-0.04:gh=0.02:bh=0.1',
    'eq=contrast=1.14:saturation=0.82:brightness=-0.03',
  ],
  high_contrast_bw: [
    'hue=s=0',
    'eq=contrast=1.35:brightness=-0.02',
  ],
  sepia: [
    'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:0',
  ],
  cyberpunk_neon: [
    'colorbalance=rs=0.12:gs=-0.08:bs=0.18:rm=0.08:gm=-0.06:bm=0.16:rh=0.14:gh=-0.04:bh=0.12',
    'eq=contrast=1.22:saturation=1.45',
  ],
  vibrant_pop: [
    'eq=contrast=1.12:saturation=1.38:gamma=1.04',
  ],
  faded_matte: [
    'curves=all=\'0/0.08 0.25/0.27 0.75/0.76 1/0.93\'',
    'eq=saturation=0.85',
  ],
  noir: [
    'hue=s=0',
    'curves=all=\'0/0 0.25/0.15 0.75/0.85 1/1\'',
    'vignette=PI/4',
  ],
};

export async function applyColorFilter(
  inputPath: string,
  outputPath: string,
  options: ColorFilterOptions = {},
  onProgress?: RenderProgress,
): Promise<void> {
  const probe = await probeMedia(inputPath);
  const preset = options.preset || 'none';
  const intensity = clamp(options.intensity !== undefined ? Number(options.intensity) : 1.0, 0, 1);

  const filters: string[] = [...(PRESET_FILTERS[preset] || [])];

  if (options.lutPath) {
    const escapedLut = options.lutPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    filters.push(`lut3d=file='${escapedLut}'`);
  }

  const b = options.brightness !== undefined ? clamp(Number(options.brightness), -1, 1) : 0;
  const c = options.contrast !== undefined ? clamp(Number(options.contrast), 0, 2) : 1;
  const s = options.saturation !== undefined ? clamp(Number(options.saturation), 0, 3) : 1;
  const g = options.gamma !== undefined ? clamp(Number(options.gamma), 0.1, 3) : 1;

  if (b !== 0 || c !== 1 || s !== 1 || g !== 1) {
    filters.push(`eq=brightness=${b.toFixed(3)}:contrast=${c.toFixed(3)}:saturation=${s.toFixed(3)}:gamma=${g.toFixed(3)}`);
  }

  if (options.vignette && preset !== 'noir') {
    filters.push('vignette=PI/4');
  }

  if (filters.length === 0) {
    throw new Error('Specify a color filter preset, lutPath, vignette, or color adjustment (brightness/contrast/saturation/gamma)');
  }

  let filterComplex: string;
  if (intensity < 0.999) {
    const k = intensity.toFixed(3);
    const inv = (1 - intensity).toFixed(3);
    filterComplex =
      `[0:v]split[orig][fx];` +
      `[fx]${filters.join(',')}[graded];` +
      `[orig][graded]blend=all_expr='A*${inv}+B*${k}',format=yuv420p[v]`;
  } else {
    filterComplex = `[0:v]${filters.join(',')},format=yuv420p[v]`;
  }

  const args = ['-y', '-i', inputPath, '-filter_complex', filterComplex, '-map', '[v]'];
  if (probe.hasAudio) {
    args.push('-map', '0:a', '-c:a', 'copy');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outputPath);

  await runFfmpegWithProgress(args, probe.duration, onProgress, 180_000);
}

// ============================================================================
// 4. Speed Ramping
// ============================================================================

export type SpeedRampPreset = 'custom' | 'smooth_slow_mo' | 'flash_fast' | 'hero_ramp';

export interface SpeedRampSegment {
  startTime: number;
  endTime: number;
  startSpeed: number;
  endSpeed?: number;
}

export interface SpeedRampOptions {
  preset?: SpeedRampPreset;
  segments?: SpeedRampSegment[];
}

export async function speedRamp(
  inputPath: string,
  outputPath: string,
  options: SpeedRampOptions = {},
  onProgress?: RenderProgress,
): Promise<void> {
  const probe = await probeMedia(inputPath);
  const totalDur = probe.duration;
  if (totalDur <= 0.2) {
    throw new Error('Video is too short for speed ramping');
  }

  let rawSegments: SpeedRampSegment[] = Array.isArray(options.segments) ? options.segments : [];
  const preset = options.preset || (rawSegments.length > 0 ? 'custom' : 'hero_ramp');

  if (rawSegments.length === 0) {
    if (preset === 'smooth_slow_mo') {
      rawSegments = [
        { startTime: 0, endTime: totalDur * 0.25, startSpeed: 1.0, endSpeed: 0.45 },
        { startTime: totalDur * 0.25, endTime: totalDur * 0.75, startSpeed: 0.45, endSpeed: 0.45 },
        { startTime: totalDur * 0.75, endTime: totalDur, startSpeed: 0.45, endSpeed: 1.0 },
      ];
    } else if (preset === 'flash_fast') {
      rawSegments = [
        { startTime: 0, endTime: totalDur * 0.2, startSpeed: 1.0, endSpeed: 2.5 },
        { startTime: totalDur * 0.2, endTime: totalDur * 0.8, startSpeed: 2.5, endSpeed: 2.5 },
        { startTime: totalDur * 0.8, endTime: totalDur, startSpeed: 2.5, endSpeed: 1.0 },
      ];
    } else {
      // hero_ramp: fast -> slow-mo -> fast
      rawSegments = [
        { startTime: 0, endTime: totalDur * 0.22, startSpeed: 1.8, endSpeed: 0.4 },
        { startTime: totalDur * 0.22, endTime: totalDur * 0.72, startSpeed: 0.4, endSpeed: 0.4 },
        { startTime: totalDur * 0.72, endTime: totalDur, startSpeed: 0.4, endSpeed: 1.8 },
      ];
    }
  }

  // Clamp, sort, and fill any uncovered gaps with 1.0x
  const clampedSegs = rawSegments
    .map((s) => ({
      startTime: clamp(Number(s.startTime) || 0, 0, totalDur),
      endTime: clamp(Number(s.endTime) || totalDur, 0, totalDur),
      startSpeed: clamp(Number(s.startSpeed) || 1, 0.25, 4.0),
      endSpeed: clamp(s.endSpeed !== undefined ? Number(s.endSpeed) : Number(s.startSpeed) || 1, 0.25, 4.0),
    }))
    .filter((s) => s.endTime - s.startTime > 0.05)
    .sort((a, b) => a.startTime - b.startTime);

  const filled: SpeedRampSegment[] = [];
  let cursor = 0;
  for (const seg of clampedSegs) {
    const start = Math.max(cursor, seg.startTime);
    if (start > cursor + 0.05) {
      filled.push({ startTime: cursor, endTime: start, startSpeed: 1.0, endSpeed: 1.0 });
    }
    if (seg.endTime > start + 0.05) {
      filled.push({ ...seg, startTime: start });
      cursor = seg.endTime;
    }
  }
  if (totalDur - cursor > 0.05) {
    filled.push({ startTime: cursor, endTime: totalDur, startSpeed: 1.0, endSpeed: 1.0 });
  }

  if (filled.length === 0) {
    throw new Error('No valid speed ramp segments');
  }

  // Subdivide ramping segments into discrete slices for smooth FFmpeg PTS + atempo transitions
  const slices: Array<{ start: number; end: number; speed: number }> = [];
  for (const seg of filled) {
    const dur = seg.endTime - seg.startTime;
    const s0 = seg.startSpeed;
    const s1 = seg.endSpeed ?? s0;
    if (Math.abs(s1 - s0) < 0.03) {
      slices.push({ start: seg.startTime, end: seg.endTime, speed: s0 });
    } else {
      const steps = clamp(Math.round(dur / 0.25), 3, 10);
      const stepDur = dur / steps;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const speed = clamp(s0 + (s1 - s0) * t, 0.25, 4.0);
        slices.push({
          start: seg.startTime + i * stepDur,
          end: seg.startTime + (i + 1) * stepDur,
          speed,
        });
      }
    }
  }

  const filterParts: string[] = [];
  const concatInputs: string[] = [];
  let estOutDuration = 0;

  slices.forEach((sl, idx) => {
    const inv = (1 / sl.speed).toFixed(4);
    estOutDuration += (sl.end - sl.start) / sl.speed;
    filterParts.push(
      `[0:v]trim=start=${sl.start.toFixed(3)}:end=${sl.end.toFixed(3)},setpts=PTS-STARTPTS,setpts=${inv}*PTS[v${idx}]`,
    );
    if (probe.hasAudio) {
      const atempo = buildAtempoChain(sl.speed);
      filterParts.push(
        `[0:a]atrim=start=${sl.start.toFixed(3)}:end=${sl.end.toFixed(3)},asetpts=PTS-STARTPTS,${atempo}[a${idx}]`,
      );
      concatInputs.push(`[v${idx}][a${idx}]`);
    } else {
      concatInputs.push(`[v${idx}]`);
    }
  });

  if (probe.hasAudio) {
    filterParts.push(`${concatInputs.join('')}concat=n=${slices.length}:v=1:a=1[v][a]`);
  } else {
    filterParts.push(`${concatInputs.join('')}concat=n=${slices.length}:v=1:a=0[v]`);
  }

  const args = ['-y', '-i', inputPath, '-filter_complex', filterParts.join(';'), '-map', '[v]'];
  if (probe.hasAudio) {
    args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputPath);

  await runFfmpegWithProgress(args, estOutDuration, onProgress, 180_000);
}

// ============================================================================
// 5. Sound-Effect Insertion
// ============================================================================

export interface SoundEffectItem {
  sfxPath: string;
  startTime: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  maxDuration?: number;
  duckOriginal?: boolean;
}

export async function insertSoundEffect(
  videoPath: string,
  effects: SoundEffectItem[],
  outputPath: string,
  onProgress?: RenderProgress,
): Promise<void> {
  if (!effects || effects.length === 0) {
    throw new Error('At least one sound effect is required');
  }

  const videoProbe = await probeMedia(videoPath);
  const args = ['-y', '-i', videoPath];
  const sfxProbes = await Promise.all(effects.map((e) => probeMedia(e.sfxPath)));

  for (const eff of effects) {
    args.push('-i', eff.sfxPath);
  }

  let baseAudioLabel = '0:a';
  const filterParts: string[] = [];

  if (!videoProbe.hasAudio) {
    const dur = Math.max(1, videoProbe.duration);
    args.push('-f', 'lavfi', '-t', dur.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    baseAudioLabel = `${1 + effects.length}:a`;
  } else {
    // Apply optional ducking windows on original audio where duckOriginal is true
    const duckFilters: string[] = [];
    effects.forEach((eff, idx) => {
      if (eff.duckOriginal) {
        const start = Math.max(0, Number(eff.startTime) || 0);
        const rawDur = sfxProbes[idx].duration || 1.0;
        const dur = eff.maxDuration ? Math.min(rawDur, eff.maxDuration) : rawDur;
        const end = start + Math.max(0.1, dur);
        duckFilters.push(`volume=enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':volume=0.35`);
      }
    });
    if (duckFilters.length > 0) {
      filterParts.push(`[0:a]${duckFilters.join(',')}[base_a]`);
      baseAudioLabel = '[base_a]';
    } else {
      baseAudioLabel = '[0:a]';
    }
  }

  if (baseAudioLabel !== '[base_a]' && baseAudioLabel !== '[0:a]') {
    baseAudioLabel = `[${baseAudioLabel}]`;
  }

  const mixInputs: string[] = [baseAudioLabel];

  effects.forEach((eff, idx) => {
    const inputIdx = idx + 1;
    const start = Math.max(0, Number(eff.startTime) || 0);
    const delayMs = Math.round(start * 1000);
    const vol = clamp(eff.volume !== undefined ? Number(eff.volume) : 1.0, 0, 3);
    const sfxSteps: string[] = [];

    const sfxDur = sfxProbes[idx].duration || 2;
    const effectiveDur = eff.maxDuration ? Math.min(sfxDur, Math.max(0.05, Number(eff.maxDuration))) : sfxDur;

    if (eff.maxDuration !== undefined) {
      sfxSteps.push(`atrim=0:${effectiveDur.toFixed(3)},asetpts=PTS-STARTPTS`);
    }
    if (eff.fadeIn && eff.fadeIn > 0) {
      sfxSteps.push(`afade=t=in:st=0:d=${Math.min(effectiveDur, eff.fadeIn).toFixed(3)}`);
    }
    if (eff.fadeOut && eff.fadeOut > 0) {
      const fadeDur = Math.min(effectiveDur, eff.fadeOut);
      const fadeStart = Math.max(0, effectiveDur - fadeDur);
      sfxSteps.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeDur.toFixed(3)}`);
    }
    sfxSteps.push(`volume=${vol.toFixed(3)}`);
    if (delayMs > 0) {
      sfxSteps.push(`adelay=delays=${delayMs}:all=1`);
    }

    filterParts.push(`[${inputIdx}:a]${sfxSteps.join(',')}[sfx${idx}]`);
    mixInputs.push(`[sfx${idx}]`);
  });

  filterParts.push(`${mixInputs.join('')}amix=inputs=${mixInputs.length}:duration=first:normalize=0[a]`);

  args.push(
    '-filter_complex', filterParts.join(';'),
    '-map', '0:v',
    '-map', '[a]',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-movflags', '+faststart',
    outputPath,
  );

  await runFfmpegWithProgress(args, videoProbe.duration, onProgress, 180_000);
}

// ============================================================================
// 6. Green Screen / Chroma Key
// ============================================================================

export interface ChromaKeyOptions {
  backgroundPath?: string;
  bgColor?: string;
  keyColor?: string;
  similarity?: number;
  blend?: number;
  despill?: boolean;
  scale?: number;
  x?: number;
  y?: number;
  audioMode?: 'foreground' | 'background' | 'mix';
}

function normalizeKeyColor(color?: string): { hex: string; despillType: 'green' | 'blue' | null } {
  const c = (color || '#00ff00').trim().toLowerCase();
  if (c === 'green') return { hex: '0x00ff00', despillType: 'green' };
  if (c === 'blue') return { hex: '0x0000ff', despillType: 'blue' };
  const cleaned = c.replace(/^#/, '').replace(/^0x/, '');
  if (/^[0-9a-f]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    const despillType = g > r && g > b ? 'green' : b > r && b > g ? 'blue' : null;
    return { hex: `0x${cleaned}`, despillType };
  }
  return { hex: '0x00ff00', despillType: 'green' };
}

export async function chromaKey(
  foregroundPath: string,
  outputPath: string,
  options: ChromaKeyOptions = {},
  onProgress?: RenderProgress,
): Promise<void> {
  const fgProbe = await probeMedia(foregroundPath);
  const fgIsImg = isImageFile(foregroundPath, fgProbe.duration);
  const bgProbe = options.backgroundPath ? await probeMedia(options.backgroundPath) : null;
  const bgIsImg = options.backgroundPath && bgProbe ? isImageFile(options.backgroundPath, bgProbe.duration) : false;

  const width = Math.max(2, Math.round(((bgProbe?.width || fgProbe.width || 1080)) / 2) * 2);
  const height = Math.max(2, Math.round(((bgProbe?.height || fgProbe.height || 1920)) / 2) * 2);
  const totalDur = Math.max(
    1,
    !fgIsImg && fgProbe.duration > 0 ? fgProbe.duration : bgProbe?.duration || 5,
  );

  const { hex, despillType } = normalizeKeyColor(options.keyColor);
  const similarity = clamp(options.similarity !== undefined ? Number(options.similarity) : 0.25, 0.01, 1.0);
  const blend = clamp(options.blend !== undefined ? Number(options.blend) : 0.08, 0.0, 1.0);
  const useDespill = options.despill !== undefined ? Boolean(options.despill) : true;
  const scale = clamp(options.scale !== undefined ? Number(options.scale) : 1.0, 0.1, 2.0);
  const nx = clamp(options.x !== undefined ? Number(options.x) : 0.5, 0, 1);
  const ny = clamp(options.y !== undefined ? Number(options.y) : 0.5, 0, 1);

  const fgW = Math.max(2, Math.round((width * scale) / 2) * 2);
  const fgSteps = [
    `[0:v]scale=${fgW}:-2:force_original_aspect_ratio=decrease`,
    `format=rgba`,
    `chromakey=color=${hex}:similarity=${similarity.toFixed(3)}:blend=${blend.toFixed(3)}`,
  ];
  if (useDespill && despillType) {
    fgSteps.push(`despill=type=${despillType}`);
  }

  const args = ['-y'];
  if (fgIsImg) {
    args.push('-loop', '1', '-t', totalDur.toFixed(3));
  }
  args.push('-i', foregroundPath);

  let filterComplex: string;
  if (options.backgroundPath) {
    if (bgIsImg) {
      args.push('-loop', '1', '-t', totalDur.toFixed(3));
    } else if (!fgIsImg && bgProbe && bgProbe.duration > 0 && bgProbe.duration < fgProbe.duration) {
      args.push('-stream_loop', '-1');
    }
    args.push('-i', options.backgroundPath);
    filterComplex =
      `[1:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1[bg];` +
      `${fgSteps.join(',')}[fg];` +
      `[bg][fg]overlay=x='(W*${nx.toFixed(4)})-w/2':y='(H*${ny.toFixed(4)})-h/2':shortest=1,format=yuv420p[v]`;
  } else {
    const bgColor = sanitizeColor(options.bgColor, '#000000');
    filterComplex =
      `color=c=${bgColor}:s=${width}x${height}:r=30:d=${totalDur.toFixed(3)}[bg];` +
      `${fgSteps.join(',')}[fg];` +
      `[bg][fg]overlay=x='(W*${nx.toFixed(4)})-w/2':y='(H*${ny.toFixed(4)})-h/2':shortest=1,format=yuv420p[v]`;
  }

  const audioMode = options.audioMode || (fgProbe.hasAudio && !fgIsImg ? 'foreground' : 'background');
  let audioMap: string | null = null;

  if (audioMode === 'mix' && fgProbe.hasAudio && !fgIsImg && bgProbe?.hasAudio && !bgIsImg) {
    filterComplex += `;[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]`;
    audioMap = '[a]';
  } else if (audioMode === 'background' && bgProbe?.hasAudio && !bgIsImg) {
    audioMap = '1:a';
  } else if (fgProbe.hasAudio && !fgIsImg) {
    audioMap = '0:a';
  } else if (bgProbe?.hasAudio && !bgIsImg) {
    audioMap = '1:a';
  }

  args.push('-filter_complex', filterComplex, '-map', '[v]');
  if (audioMap) {
    args.push('-map', audioMap, '-c:a', 'aac', '-b:a', '128k');
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-movflags', '+faststart', outputPath);

  await runFfmpegWithProgress(args, totalDur, onProgress, 180_000);
}
