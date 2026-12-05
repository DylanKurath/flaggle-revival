import { MASK_WIDTH, MASK_HEIGHT, MATCH_GREEN_RGB, MATCH_BLACK_RGB } from './palette.js';
import { quantizeRgbaBuffer, type HexColorOverrides } from './colorClassifier.js';
import type { MaskComparisonResult } from '../types';

const maskPixelCache = new Map<string, Uint8ClampedArray>();

export function resolveAssetUrl(assetPath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${assetPath.replace(/^\/+/, '')}`;
}

export function invalidateMaskCache(code?: string) {
  if (code) {
    maskPixelCache.delete(code.toLowerCase());
  } else {
    maskPixelCache.clear();
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

/**
 * Load a stored canonical color mask PNG and return its raw RGBA bytes.
 */
export async function loadMaskPixels(
  code: string,
  cacheVersion = 0
): Promise<Uint8ClampedArray> {
  const lower = code.toLowerCase();
  const cacheKey = `${lower}@${cacheVersion}`;
  const cached = maskPixelCache.get(cacheKey);
  if (cached) return cached;

  const basePath = resolveAssetUrl(`masks/${lower}.png`);
  const url = cacheVersion > 0 ? `${basePath}?v=${cacheVersion}` : basePath;
  const img = await loadImage(url);

  const canvas = document.createElement('canvas');
  canvas.width = MASK_WIDTH;
  canvas.height = MASK_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not acquire 2D canvas context');

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, MASK_WIDTH, MASK_HEIGHT);
  const { data } = ctx.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT);

  maskPixelCache.set(cacheKey, data);
  return data;
}

/**
 * Pixel-by-pixel comparison of two normalized 10-color masks.
 * Matching canonical color pixels -> bright green; non-matching -> black.
 */
export function compareMaskBuffers(
  guessRgba: Uint8ClampedArray,
  targetRgba: Uint8ClampedArray
): MaskComparisonResult {
  const totalPixels = MASK_WIDTH * MASK_HEIGHT;
  const out = new Uint8ClampedArray(totalPixels * 4);
  let matchedPixels = 0;

  const [gr, gg, gb] = MATCH_GREEN_RGB;
  const [br, bg, bb] = MATCH_BLACK_RGB;

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const isMatch =
      guessRgba[idx] === targetRgba[idx] &&
      guessRgba[idx + 1] === targetRgba[idx + 1] &&
      guessRgba[idx + 2] === targetRgba[idx + 2];

    if (isMatch) {
      matchedPixels++;
      out[idx] = gr;
      out[idx + 1] = gg;
      out[idx + 2] = gb;
      out[idx + 3] = 255;
    } else {
      out[idx] = br;
      out[idx + 1] = bg;
      out[idx + 2] = bb;
      out[idx + 3] = 255;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = MASK_WIDTH;
  canvas.height = MASK_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D canvas context');

  ctx.putImageData(new ImageData(out, MASK_WIDTH, MASK_HEIGHT), 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    matchPercent: Number(((matchedPixels / totalPixels) * 100).toFixed(1)),
    matchedPixels,
    totalPixels,
  };
}

export async function compareFlagMasks(
  guessCode: string,
  targetCode: string,
  cacheVersion = 0
): Promise<MaskComparisonResult> {
  const [guessPixels, targetPixels] = await Promise.all([
    loadMaskPixels(guessCode, cacheVersion),
    loadMaskPixels(targetCode, cacheVersion),
  ]);
  return compareMaskBuffers(guessPixels, targetPixels);
}

/**
 * Live client-side SVG -> 10-color mask preview for the Mask Inspector when
 * testing per-hex overrides before saving to disk.
 */
export async function renderLiveMaskPreview(
  flagUrl: string,
  hexOverrides: HexColorOverrides | null
): Promise<{
  dataUrl: string;
  maskRgba: Uint8ClampedArray;
  colorRatios: ReturnType<typeof quantizeRgbaBuffer>['colorRatios'];
  sourceColors: ReturnType<typeof quantizeRgbaBuffer>['sourceColors'];
}> {
  const response = await fetch(flagUrl);
  let svgText = await response.text();
  if (!/shape-rendering\s*=/.test(svgText)) {
    svgText = svgText.replace(/<svg(\s)/i, `<svg shape-rendering="crispEdges"$1`);
  }

  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  try {
    const img = await loadImage(blobUrl);
    const canvas = document.createElement('canvas');
    canvas.width = MASK_WIDTH;
    canvas.height = MASK_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not acquire 2D canvas context');

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, MASK_WIDTH, MASK_HEIGHT);
    const { data } = ctx.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT);

    const quantized = quantizeRgbaBuffer(data, MASK_WIDTH, MASK_HEIGHT, hexOverrides);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = MASK_WIDTH;
    outCanvas.height = MASK_HEIGHT;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) throw new Error('Could not acquire 2D canvas context');

    outCtx.putImageData(
      new ImageData(
        new Uint8ClampedArray(quantized.maskRgba),
        MASK_WIDTH,
        MASK_HEIGHT
      ),
      0,
      0
    );

    return {
      dataUrl: outCanvas.toDataURL('image/png'),
      maskRgba: quantized.maskRgba,
      colorRatios: quantized.colorRatios,
      sourceColors: quantized.sourceColors,
    };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
