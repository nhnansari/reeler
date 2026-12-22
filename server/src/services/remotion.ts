import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import type { CardEditProps } from '../remotion/CardEdit.js';
import { getTargetDimensions } from './ffmpeg.js';

export type RenderProgress = (progress: number, message?: string) => void;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTRY_POINT = path.resolve(__dirname, '../remotion/index.ts');

let cachedBundleUrl: string | null = null;
let bundlePromise: Promise<string> | null = null;

async function getServeUrl(onProgress?: RenderProgress): Promise<string> {
  if (cachedBundleUrl) return cachedBundleUrl;
  if (!bundlePromise) {
    onProgress?.(5, 'Bundling Remotion studio…');
    bundlePromise = bundle({
      entryPoint: ENTRY_POINT,
      onProgress: (p) => {
        onProgress?.(Math.round(5 + p * 0.2), 'Bundling Remotion studio…');
      },
    })
      .then((url) => {
        cachedBundleUrl = url;
        return url;
      })
      .catch((err) => {
        bundlePromise = null;
        throw err;
      });
  }
  return bundlePromise;
}

export async function renderCardEditVideo(
  props: CardEditProps,
  outputPath: string,
  aspect: '9:16' | '16:9' | '1:1' | '4:5' = '9:16',
  onProgress?: RenderProgress,
): Promise<void> {
  const serveUrl = await getServeUrl(onProgress);
  const { width, height } = getTargetDimensions(aspect);

  onProgress?.(25, 'Preparing CardEdit composition…');
  const composition = await selectComposition({
    serveUrl,
    id: 'CardEdit',
    inputProps: props as unknown as Record<string, unknown>,
  });

  await renderMedia({
    composition: {
      ...composition,
      width,
      height,
    },
    serveUrl,
    codec: 'h264',
    outputLocation: outputPath,
    inputProps: props as unknown as Record<string, unknown>,
    onProgress: ({ progress }) => {
      const pct = Math.min(99, Math.round(25 + progress * 74));
      onProgress?.(pct, `Rendering cards (${Math.round(progress * 100)}%)…`);
    },
  });

  onProgress?.(100, 'CardEdit render complete');
}
