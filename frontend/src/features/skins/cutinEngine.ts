export type CutinKeyframe = readonly [
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
  rotationDeg: number,
  opacity: number,
];

export type CutinEffectRecord = readonly [
  x: number,
  y: number,
  w: number,
  h: number,
  offset: number,
  size: number,
];

export type WebmCodecPreference = 'auto' | 'vp9' | 'vp8';

export interface CutinWebmChoice {
  config: VideoEncoderConfig;
  id: 'V_VP9' | 'V_VP8';
  codecLabel: 'VP9' | 'VP8';
  alphaConfig: VideoEncoderConfig;
  alphaOptions: VideoEncoderEncodeOptions & { vp9?: { quantizer: number } };
}

export interface CutinTransform {
  scalePct: number;
  x: number;
  y: number;
}

/** 2D canvas surface supported on both the main thread and Worker OffscreenCanvas. */
export type CutinCanvas = HTMLCanvasElement | OffscreenCanvas;

/** 2D rendering context shared across HTMLCanvasElement and OffscreenCanvas. */
export type Cutin2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const CUTIN_META = {
  width: 1504,
  height: 1080,
  fps: 30,
  frameCount: 40,
  defaultPreviewFrame: 26,
  slot: [1400, 1700, 700, 850] as const,
  anchor: [764.700012207031, 349] as const,
  echoAnchor: [764.700012207031, 349] as const,
  defaultEchoColor: '#cb315d',
  archiveUrl: './cutin/effects.zip',
  archiveBytes: 5910101,
  portraitUrl: './cutin/portrait-red.webp',
  hero: [
    [2218.9299, 1733.75, 0.76, 0.76, 15, 0],
    [1918.83, 1261.39, 0.83, 0.83, 13, 1],
    [1869.61, 1254.42, 0.89, 0.89, 11, 1],
    [1789.24, 1192.51, 0.95, 0.95, 9, 1],
    [1583.39, 1056.89, 1, 1, 8, 1],
    [1430.11, 825.36, 1.05, 1.05, 6.4, 1],
    [884.23, 399.58, 1.0941, 1.0941, -12.68, 1],
    [970.19, 393.53, 1.0337, 1.0337, -6.41, 1],
    [1000.46, 393.08, 1.0125, 1.0125, -4.01, 1],
    [1021.9, 395.72, 0.9896, 0.9896, -2.34, 1],
    [1032.61, 395.3, 0.984, 0.984, -1.44, 1],
    [1044.2, 395.72, 0.9727, 0.9727, -0.22, 1],
    [1048.3199, 396.48, 0.97, 0.97, 0, 1],
    [1050.4, 397.45, 0.9682, 0.9682, 0.06, 1],
    [1053.33, 397.66, 0.9639, 0.9639, 0.35, 1],
    [1054.4399, 397.81, 0.9633, 0.9633, 0.48, 1],
    [1055.13, 398.5, 0.9684, 0.9684, 0.52, 1],
    [1055.54, 403.82, 0.9826, 0.9826, 0.11, 1],
    [1054.6801, 417.09, 1.0182, 1.0182, -0.68, 1],
    [1050.66, 458.38, 1.0699, 1.0699, -2.26, 1],
    [1036.12, 543.26, 1.1469, 1.1469, -5.23, 1],
    [1022.39, 579.39, 1.2537, 1.2537, -7.45, 1],
    [1012.58, 544.98, 1.38, 1.38, -8.65, 1],
    [1006.84, 495.16, 1.4851, 1.4851, -9.21, 1],
    [1004.31, 467.89, 1.5373, 1.5373, -9.36, 1],
    [1004.51, 465.43, 1.5434, 1.5434, -9.37, 1],
    [1012.34, 471.1, 1.5389, 1.5389, -9.02, 1],
    [1027.1899, 480.88, 1.5317, 1.5317, -8.35, 1],
    [1039.34, 490.74, 1.5242, 1.5242, -7.82, 1],
    [1045.99, 498.04, 1.5185, 1.5185, -7.53, 1],
    [1048.84, 502.56, 1.5144, 1.5144, -7.42, 1],
    [1044.24, 502.94, 1.5139, 1.5139, -7.57, 1],
    [1034.98, 500.57, 1.5165, 1.5165, -7.96, 1],
    [1026.36, 497.52, 1.5223, 1.5223, -8.29, 1],
    [1023.37, 495.92, 1.5239, 1.5239, -8.37, 1],
    [1038.49, 497.2, 1.5205, 1.5205, -8.24, 1],
    [1094.7, 502.96, 1.5024, 1.5024, -7.78, 1],
    [1216.24, 513.18, 1.469, 1.469, -6.76, 1],
    [1471.84, 528.44, 1.4068, 1.4068, -4.75, 0.93],
    [1956.6801, 821.53, 1.315, 1.315, 0.3, 0.08],
  ] as readonly CutinKeyframe[],
  echo: [
    [2218.9299, 1733.75, 0.76, 0.76, 15, 0],
    [2054.2725, 1500.0887, 0.83, 0.83, 13, 0.08],
    [1889.61, 1266.42, 0.9, 0.9, 11, 0.16],
    [1823.24, 1210.51, 0.96, 0.96, 9, 0.38],
    [1629.39, 1079.89, 1.02, 1.02, 8, 0.65],
    [1489.11, 847.36, 1.07, 1.07, 6.4, 0.88],
    [944.23, 384.58, 1.1041, 1.1041, -12.68, 1],
    [932.19, 384.53, 1.0337, 1.0337, -6.41, 0.93],
    [979.46, 394.08, 1.0225, 1.0225, -4.01, 0.67],
    [1011.9, 396.72, 0.9896, 0.9896, -2.34, 0.31],
    [1032.61, 395.3, 0.984, 0.984, -1.44, 0],
    [1035.8857, 396.5171, 0.9838, 0.9838, -1.2186, 0],
    [1039.1636, 397.7351, 0.9836, 0.9836, -0.9971, 0],
    [1042.4372, 398.9515, 0.9834, 0.9834, -0.7757, 0],
    [1045.7125, 400.1684, 0.9832, 0.9832, -0.5543, 0],
    [1048.9862, 401.3848, 0.983, 0.983, -0.3329, 0],
    [1052.2643, 402.6029, 0.9828, 0.9828, -0.1114, 0],
    [1055.54, 403.82, 0.9826, 0.9826, 0.11, 0],
    [1044.6801, 403.09, 1.0282, 1.0282, -0.68, 0.21],
    [1027.66, 429.38, 1.0899, 1.0899, -2.26, 0.7],
    [1002.12, 501.26, 1.1769, 1.1769, -5.23, 1],
    [973.39, 531.39, 1.2837, 1.2837, -7.45, 1],
    [970.58, 525.98, 1.4, 1.4, -8.65, 0.9],
    [979.84, 498.16, 1.4951, 1.4951, -9.21, 0.63],
    [990.31, 473.89, 1.5373, 1.5373, -9.36, 0.26],
    [1004.51, 465.43, 1.5434, 1.5434, -9.37, 0],
    [1008.8629, 470.45, 1.5396, 1.5396, -9.1686, 0],
    [1013.2188, 475.4736, 1.5357, 1.5357, -8.9671, 0],
    [1017.569, 480.4905, 1.5319, 1.5319, -8.7657, 0],
    [1021.9213, 485.5099, 1.528, 1.528, -8.5643, 0],
    [1026.2714, 490.5267, 1.5242, 1.5242, -8.3629, 0],
    [1030.6271, 495.55, 1.5203, 1.5203, -8.1614, 0],
    [1034.98, 500.57, 1.5165, 1.5165, -7.96, 0],
    [1020.36, 491.52, 1.5223, 1.5223, -8.29, 0.12],
    [1013.37, 484.92, 1.5239, 1.5239, -8.37, 0.24],
    [1021.49, 476.2, 1.5205, 1.5205, -8.24, 0.53],
    [1062.7, 478.96, 1.5124, 1.5124, -7.78, 0.82],
    [1165.24, 479.18, 1.489, 1.489, -6.76, 1],
    [1407.84, 479.44, 1.4268, 1.4268, -4.75, 1],
    [1742.6801, 806.53, 1.39, 1.39, 0.3, 1],
  ] as readonly CutinKeyframe[],
  effects: [
    null,
    null,
    null,
    null,
    [1144, 915, 360, 165, 38, 7418],
    [798, 530, 706, 550, 7494, 29588],
    [859, 654, 593, 426, 37120, 31706],
    [509, 262, 995, 818, 68864, 68652],
    [420, 188, 1084, 892, 137554, 89290],
    [326, 147, 1178, 933, 226882, 109140],
    [311, 77, 1193, 1003, 336060, 112668],
    [358, 31, 1146, 1049, 448766, 109882],
    [368, 0, 1136, 1080, 558686, 111542],
    [379, 0, 1125, 1080, 670266, 112254],
    [408, 0, 1096, 1080, 782558, 112468],
    [360, 0, 1144, 1080, 895064, 118900],
    [335, 0, 1169, 1080, 1014002, 116814],
    [311, 0, 1193, 1080, 1130854, 113904],
    [404, 56, 1100, 1024, 1244796, 92714],
    [403, 134, 1101, 946, 1337548, 149038],
    [361, 20, 1143, 1060, 1486624, 177152],
    [301, 0, 1203, 1080, 1663814, 198492],
    [188, 0, 1316, 1080, 1862344, 216132],
    [134, 0, 1370, 1080, 2078514, 297406],
    [81, 0, 1423, 961, 2375958, 250972],
    [62, 0, 1442, 964, 2626968, 256832],
    [43, 0, 1461, 968, 2883838, 265324],
    [18, 0, 1486, 972, 3149200, 276080],
    [0, 0, 1504, 977, 3425318, 283476],
    [0, 0, 1504, 980, 3708832, 292216],
    [0, 0, 1504, 982, 4001086, 290504],
    [0, 0, 1504, 983, 4291628, 286730],
    [0, 0, 1504, 982, 4578396, 282408],
    [10, 0, 1494, 970, 4860842, 259350],
    [168, 0, 1336, 955, 5120230, 230664],
    [192, 0, 1294, 875, 5350932, 196858],
    [222, 0, 1275, 838, 5547828, 154804],
    [579, 97, 925, 703, 5702670, 84804],
    [798, 170, 706, 543, 5787512, 43554],
    null,
  ] as readonly (CutinEffectRecord | null)[],
} as const;

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_PORTRAIT_PIXELS = 32_000_000;
const MAX_PORTRAIT_BYTES = 48 * 1024 * 1024;

export function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export async function decodeImageBlob(
  blob: Blob,
  box?: ImageBitmapOptions,
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof globalThis.createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, box);
    } catch (err) {
      if (!box) throw err;
      return createImageBitmap(blob);
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function closeDecodedImage(img: ImageBitmap | HTMLImageElement | null | undefined): void {
  if (img && 'close' in img && typeof img.close === 'function') {
    img.close();
  }
}

export function getEffectSliceBlob(bundle: Blob, record: CutinEffectRecord): Blob {
  const offset = record[4];
  const size = record[5];
  return bundle.slice(offset, offset + size, 'image/webp');
}

export function isPngSignature(data: Uint8Array): boolean {
  return data.length >= 25 && PNG_SIGNATURE.every((byte, i) => data[i] === byte);
}

function isWebpSignature(data: Uint8Array): boolean {
  if (data.length < 16) return false;
  return (
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  );
}

export async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取文件头失败。'));
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
}

export async function loadValidatedPortrait(
  file: File,
): Promise<{ image: ImageBitmap | HTMLImageElement; width: number; height: number; safeName: string }> {
  if (file.size > MAX_PORTRAIT_BYTES) {
    throw new Error('图片体积过大，请选择 48 MB 以内的透明 PNG 或 WebP。');
  }
  const header = new Uint8Array(await readBlobArrayBuffer(file.slice(0, 32)));
  const isPng =
    isPngSignature(header) &&
    String.fromCharCode(header[12]!, header[13]!, header[14]!, header[15]!) === 'IHDR';
  const isWebp = isWebpSignature(header);
  if (!isPng && !isWebp) {
    throw new Error('请选择带透明通道的 PNG 或 WebP 立绘。');
  }
  if (isPng) {
    const dv = new DataView(header.buffer);
    const width = dv.getUint32(16);
    const height = dv.getUint32(20);
    if (!width || !height || width * height > MAX_PORTRAIT_PIXELS) {
      throw new Error('图片分辨率过大，请使用 3200 万像素以内的图片。');
    }
  }
  const image = await decodeImageBlob(file);
  if (image.width * image.height > MAX_PORTRAIT_PIXELS) {
    closeDecodedImage(image);
    throw new Error('图片分辨率过大，请使用 3200 万像素以内的图片。');
  }
  const safeName =
    file.name
      .replace(/\.(png|webp)$/i, '')
      .replace(/[\\/:*?"<>|]/g, '')
      .trim()
      .slice(0, 100) || '技能动画';
  return { image, width: image.width, height: image.height, safeName };
}

export function refreshSlotCanvases(
  slotCtx: Cutin2DContext,
  tintCtx: Cutin2DContext,
  art: CanvasImageSource & { width: number; height: number },
  transform: CutinTransform,
  echoColor: string,
): void {
  const [slotW, slotH, centerX, centerY] = CUTIN_META.slot;
  const zoom = transform.scalePct / 100;
  const fit = Math.min(slotW / art.width, slotH / art.height) * zoom;
  const width = art.width * fit;
  const height = art.height * fit;

  slotCtx.clearRect(0, 0, slotW, slotH);
  slotCtx.imageSmoothingQuality = 'high';
  slotCtx.drawImage(art, centerX + transform.x - width / 2, centerY + transform.y - height / 2, width, height);

  tintCtx.clearRect(0, 0, slotW, slotH);
  tintCtx.drawImage(slotCtx.canvas, 0, 0);
  tintCtx.globalCompositeOperation = 'source-in';
  tintCtx.fillStyle = echoColor;
  tintCtx.fillRect(0, 0, slotW, slotH);
  tintCtx.globalCompositeOperation = 'source-over';
}

function drawTransformedLayer(
  g: Cutin2DContext,
  source: CanvasImageSource,
  key: CutinKeyframe,
  anchor: readonly [number, number],
): void {
  if (!key[5]) return;
  g.save();
  g.translate(key[0], key[1]);
  g.rotate((key[4] * Math.PI) / 180);
  g.scale(key[2], key[3]);
  g.globalAlpha = key[5];
  g.drawImage(source, -anchor[0], -anchor[1]);
  g.restore();
}

export function renderCutinFrame(
  g: Cutin2DContext,
  frameIndex: number,
  slotCanvas: CutinCanvas,
  tintCanvas: CutinCanvas,
  effectImage: (CanvasImageSource & { width?: number }) | null,
  options?: { showGuides?: boolean },
): void {
  const at = Math.max(0, Math.min(CUTIN_META.frameCount - 1, frameIndex));
  g.save();
  g.resetTransform();
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.scale(g.canvas.width / CUTIN_META.width, g.canvas.height / CUTIN_META.height);
  g.imageSmoothingQuality = 'high';

  const box = CUTIN_META.effects[at];
  if (box && effectImage) {
    g.drawImage(effectImage, box[0], box[1], box[2], box[3]);
  }
  const echoKey = CUTIN_META.echo[at]!;
  const heroKey = CUTIN_META.hero[at]!;
  drawTransformedLayer(g, tintCanvas, echoKey, CUTIN_META.echoAnchor);
  drawTransformedLayer(g, slotCanvas, heroKey, CUTIN_META.anchor);

  if (options?.showGuides) {
    const key = heroKey;
    const [slotW, slotH] = CUTIN_META.slot;
    const [ax, ay] = CUTIN_META.anchor;
    g.save();
    g.translate(key[0], key[1]);
    g.rotate((key[4] * Math.PI) / 180);
    g.scale(key[2], key[3]);
    g.strokeStyle = 'rgba(244, 63, 126, 0.85)';
    g.lineWidth = 3 / Math.max(0.25, key[2]);
    g.setLineDash([16, 10]);
    g.strokeRect(-ax, -ay, slotW, slotH);
    g.setLineDash([]);
    g.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    g.beginPath();
    g.moveTo(slotW / 2 - ax - 36, slotH / 2 - ay);
    g.lineTo(slotW / 2 - ax + 36, slotH / 2 - ay);
    g.moveTo(slotW / 2 - ax, slotH / 2 - ay - 36);
    g.lineTo(slotW / 2 - ax, slotH / 2 - ay + 36);
    g.stroke();
    g.restore();
  }

  g.restore();
}

/**
 * Convert pointer drag delta in CSS pixels into portrait slot-space delta
 * accounting for the active frame's hero scale and rotation.
 */
export function screenDeltaToSlotDelta(
  dxScreen: number,
  dyScreen: number,
  canvasRectWidth: number,
  canvasRectHeight: number,
  frameIndex: number,
): { dx: number; dy: number } {
  if (canvasRectWidth <= 0 || canvasRectHeight <= 0) return { dx: 0, dy: 0 };
  const stageDx = (dxScreen * CUTIN_META.width) / canvasRectWidth;
  const stageDy = (dyScreen * CUTIN_META.height) / canvasRectHeight;
  const key = CUTIN_META.hero[Math.max(0, Math.min(CUTIN_META.frameCount - 1, frameIndex))]!;
  const rad = (-key[4] * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = stageDx * cos - stageDy * sin;
  const ry = stageDx * sin + stageDy * cos;
  return {
    dx: rx / (key[2] || 1),
    dy: ry / (key[3] || 1),
  };
}

/**
 * Extract a vivid dominant accent hex color from a transparent portrait image.
 */
export function extractAccentColor(art: CanvasImageSource & { width: number; height: number }): string {
  const sampleSize = 48;
  const c = createOffscreenCanvas(sampleSize, sampleSize);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return CUTIN_META.defaultEchoColor;
  ctx.clearRect(0, 0, sampleSize, sampleSize);
  ctx.drawImage(art, 0, 0, sampleSize, sampleSize);
  const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

  const buckets = new Map<number, { weight: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    if (a < 96) continue;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const sat = max === 0 ? 0 : delta / max;
    const lum = (max + min) / 510;
    if (sat < 0.2 || lum < 0.1 || lum > 0.92) continue;

    // 18-degree hue buckets
    let hue = 0;
    if (delta > 0) {
      if (max === r) hue = ((g - b) / delta) % 6;
      else if (max === g) hue = (b - r) / delta + 2;
      else hue = (r - g) / delta + 4;
      hue *= 60;
      if (hue < 0) hue += 360;
    }
    const bucket = Math.floor(hue / 18);
    const weight = (a / 255) * sat * (1 - Math.abs(lum - 0.5) * 0.8);
    const entry = buckets.get(bucket) ?? { weight: 0, r: 0, g: 0, b: 0 };
    entry.weight += weight;
    entry.r += r * weight;
    entry.g += g * weight;
    entry.b += b * weight;
    buckets.set(bucket, entry);
  }

  let best: { weight: number; r: number; g: number; b: number } | null = null;
  for (const entry of buckets.values()) {
    if (!best || entry.weight > best.weight) best = entry;
  }
  if (!best || best.weight <= 0) return CUTIN_META.defaultEchoColor;
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(best.r / best.weight)}${toHex(best.g / best.weight)}${toHex(best.b / best.weight)}`;
}

export async function chooseWebmConfig(
  preference: WebmCodecPreference = 'auto',
): Promise<CutinWebmChoice | null> {
  if (typeof globalThis.VideoEncoder !== 'function' || typeof globalThis.VideoFrame !== 'function') {
    return null;
  }
  const basic: VideoEncoderConfig = {
    codec: 'vp09.00.40.08',
    width: CUTIN_META.width,
    height: CUTIN_META.height,
    framerate: CUTIN_META.fps,
    hardwareAcceleration: 'prefer-software',
    latencyMode: 'realtime',
    bitrateMode: 'variable',
  };

  const candidates: ReadonlyArray<readonly [string, 'V_VP9' | 'V_VP8', 'VP9' | 'VP8']> =
    preference === 'vp8'
      ? [['vp8', 'V_VP8', 'VP8']]
      : preference === 'vp9'
        ? [['vp09.00.40.08', 'V_VP9', 'VP9']]
        : [
            ['vp09.00.40.08', 'V_VP9', 'VP9'],
            ['vp8', 'V_VP8', 'VP8'],
          ];

  for (const [codec, id, codecLabel] of candidates) {
    const config: VideoEncoderConfig = { ...basic, codec, bitrate: 14_000_000 };
    try {
      if (!(await VideoEncoder.isConfigSupported(config)).supported) continue;
      let alphaConfig: VideoEncoderConfig = { ...config, bitrate: 11_000_000 };
      let alphaOptions: VideoEncoderEncodeOptions & { vp9?: { quantizer: number } } = {};
      if (id === 'V_VP9') {
        const precise: VideoEncoderConfig = { ...alphaConfig, bitrateMode: 'quantizer' };
        try {
          if ((await VideoEncoder.isConfigSupported(precise)).supported) {
            alphaConfig = precise;
            alphaOptions = { vp9: { quantizer: 0 } };
          }
        } catch {
          // ignore optional quantizer support probe failure
        }
      }
      return { config, id, codecLabel, alphaConfig, alphaOptions };
    } catch {
      // try next candidate
    }
  }
  return null;
}

function makeAlphaWebm(
  codec: 'V_VP9' | 'V_VP8',
  colorFrames: Map<number, { type: EncodedVideoChunkType; bytes: Uint8Array }>,
  alphaFrames: Map<number, { type: EncodedVideoChunkType; bytes: Uint8Array }>,
): Blob {
  const join = (...parts: Uint8Array[]): Uint8Array => {
    const buffer = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      buffer.set(part, offset);
      offset += part.length;
    }
    return buffer;
  };
  const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  const unsigned = (input: number) => {
    const bytes: number[] = [];
    let val = input;
    do {
      bytes.unshift(val % 256);
      val = Math.floor(val / 256);
    } while (val > 0);
    return Uint8Array.from(bytes);
  };
  const vintSize = (value: number) => {
    let length = 1;
    while (value >= 2 ** (length * 7) - 1) length++;
    const output = new Uint8Array(length);
    let val = value;
    for (let i = length - 1; i >= 0; i--) {
      output[i] = val % 256;
      val = Math.floor(val / 256);
    }
    output[0]! |= 1 << (8 - length);
    return output;
  };
  const element = (id: string, ...parts: Uint8Array[]) => {
    const bytes = join(...parts);
    return join(hex(id), vintSize(bytes.length), bytes);
  };
  const integer = (id: string, n: number) => element(id, unsigned(n));
  const str = (id: string, value: string) => element(id, new TextEncoder().encode(value));
  const signed16 = (value: number) => {
    const array = new Uint8Array(2);
    new DataView(array.buffer).setInt16(0, value);
    return array;
  };

  const durationBytes = new Uint8Array(8);
  new DataView(durationBytes.buffer).setFloat64(0, (CUTIN_META.frameCount * 1000) / CUTIN_META.fps);

  const ebml = element(
    '1A45DFA3',
    integer('4286', 1),
    integer('42F7', 1),
    integer('42F2', 4),
    integer('42F3', 8),
    str('4282', 'webm'),
    integer('4287', 4),
    integer('4285', 2),
  );
  const info = element(
    '1549A966',
    integer('2AD7B1', 1_000_000),
    element('4489', durationBytes),
    str('4D80', 'AstralParty.Toys Cut-In Studio'),
    str('5741', 'AstralParty.Toys Cut-In Studio'),
  );
  const video = element(
    'E0',
    integer('B0', CUTIN_META.width),
    integer('BA', CUTIN_META.height),
    integer('53C0', 1),
  );
  const tracks = element(
    '1654AE6B',
    element(
      'AE',
      integer('D7', 1),
      integer('73C5', 1),
      integer('83', 1),
      integer('9C', 0),
      str('86', codec),
      integer('23E383', Math.round(1e9 / CUTIN_META.fps)),
      video,
    ),
  );

  if (colorFrames.size !== CUTIN_META.frameCount || alphaFrames.size !== CUTIN_META.frameCount) {
    throw new Error(`编码器没有输出完整的 ${CUTIN_META.frameCount} 帧。`);
  }

  let last = 0;
  const blocks: Uint8Array[] = [];
  for (let n = 0; n < CUTIN_META.frameCount; n++) {
    const micros = Math.round((n * 1e6) / CUTIN_META.fps);
    const color = colorFrames.get(micros);
    const alpha = alphaFrames.get(micros);
    if (!color || !alpha) throw new Error('WebM 颜色帧与透明帧未能对齐。');
    if (!n && (color.type !== 'key' || alpha.type !== 'key')) {
      throw new Error('WebM 缺少起始关键帧。');
    }
    const ticks = Math.round(micros / 1000);
    const block = element('A1', Uint8Array.of(0x81), signed16(ticks), Uint8Array.of(0), color.bytes);
    const alphaBlock = element('75A1', element('A6', integer('EE', 1), element('A5', alpha.bytes)));
    const parts = [block, alphaBlock];
    if (n && (color.type !== 'key' || alpha.type !== 'key')) {
      parts.push(element('FB', signed16(last - ticks)));
    }
    blocks.push(element('A0', ...parts));
    last = ticks;
  }

  const cluster = element('1F43B675', integer('E7', 0), ...blocks);
  const cues = element(
    '1C53BB6B',
    element('BB', integer('B3', 0), element('B7', integer('F7', 1), integer('F1', info.length + tracks.length))),
  );
  const segment = element('18538067', info, tracks, cluster, cues);
  const bytes = join(ebml, segment);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'video/webm' });
}

export async function encodeTransparentWebm(
  choice: CutinWebmChoice,
  drawFrame: (ctx: Cutin2DContext, frameIndex: number) => Promise<void>,
  onProgress: (frameIndex: number) => void,
  createSurface: (width: number, height: number) => CutinCanvas = createOffscreenCanvas,
): Promise<Blob> {
  const { width, height, fps, frameCount } = CUTIN_META;
  const canvas = createSurface(width, height);
  const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true }) as Cutin2DContext | null;
  if (!ctx) throw new Error('无法创建 2D 导出画布。');

  const lumaSize = width * height;
  const alphaPlane = new Uint8Array((lumaSize * 3) / 2);
  alphaPlane.fill(128, lumaSize);
  const alphaSpace: VideoColorSpaceInit = {
    primaries: 'bt709',
    transfer: 'bt709',
    matrix: 'bt709',
    fullRange: true,
  };

  const color = new Map<number, { type: EncodedVideoChunkType; bytes: Uint8Array }>();
  const alpha = new Map<number, { type: EncodedVideoChunkType; bytes: Uint8Array }>();
  let encoderError: unknown;

  const createChannel = (store: Map<number, { type: EncodedVideoChunkType; bytes: Uint8Array }>) =>
    new VideoEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        store.set(chunk.timestamp, { type: chunk.type, bytes });
      },
      error: (err) => {
        encoderError ||= err;
      },
    });

  const rgbEncoder = createChannel(color);
  const alphaEncoder = createChannel(alpha);

  try {
    rgbEncoder.configure(choice.config);
    alphaEncoder.configure(choice.alphaConfig);

    for (let n = 0; n < frameCount; n++) {
      if (encoderError) throw encoderError;
      onProgress(n);
      await drawFrame(ctx, n);

      const buffer = ctx.getImageData(0, 0, width, height).data;
      for (let j = 0, i = 3; j < lumaSize; j++, i += 4) {
        alphaPlane[j] = buffer[i]!;
        buffer[i] = 255;
      }

      const timestamp = Math.round((n * 1e6) / fps);
      const duration = Math.round(((n + 1) * 1e6) / fps) - timestamp;
      const init = { codedWidth: width, codedHeight: height, timestamp, duration };

      const frame = new VideoFrame(buffer, { ...init, format: 'RGBA' });
      try {
        const mask = new VideoFrame(alphaPlane, { ...init, format: 'I420', colorSpace: alphaSpace });
        try {
          const opt: VideoEncoderEncodeOptions = { keyFrame: n % 15 === 0 };
          rgbEncoder.encode(frame, opt);
          alphaEncoder.encode(mask, { ...opt, ...choice.alphaOptions });
        } finally {
          mask.close();
        }
      } finally {
        frame.close();
      }

      if (rgbEncoder.encodeQueueSize > 6 || alphaEncoder.encodeQueueSize > 6) {
        await Promise.all([rgbEncoder.flush(), alphaEncoder.flush()]);
      }
    }

    await Promise.all([rgbEncoder.flush(), alphaEncoder.flush()]);
    if (encoderError) throw encoderError;
    return makeAlphaWebm(choice.id, color, alpha);
  } finally {
    if (rgbEncoder.state !== 'closed') rgbEncoder.close();
    if (alphaEncoder.state !== 'closed') alphaEncoder.close();
    canvas.width = canvas.height = 1;
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, id) => {
  let value = id;
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

function pngChunk(name: string, ...blocks: Uint8Array[]): Uint8Array {
  const length = blocks.reduce((sum, block) => sum + block.length, 0);
  const result = new Uint8Array(length + 12);
  const dv = new DataView(result.buffer);
  dv.setUint32(0, length);
  for (let i = 0; i < 4; i++) result[4 + i] = name.charCodeAt(i);
  let head = 8;
  for (const block of blocks) {
    result.set(block, head);
    head += block.length;
  }
  let crc = 0xffffffff;
  for (let i = 4; i < head; i++) crc = CRC_TABLE[(crc ^ result[i]!) & 255]! ^ (crc >>> 8);
  dv.setUint32(head, (crc ^ 0xffffffff) >>> 0);
  return result;
}

function pngParts(buf: ArrayBuffer): { header: Uint8Array; parts: Uint8Array[] } {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  if (!isPngSignature(bytes)) throw new Error('生成的 PNG 数据不完整。');
  const parts: Uint8Array[] = [];
  let header: Uint8Array | undefined;
  for (let i = 8; i + 12 <= bytes.length; ) {
    const length = view.getUint32(i);
    if (i + length + 12 > bytes.length) throw new Error('PNG 数据不完整。');
    const type = String.fromCharCode(bytes[i + 4]!, bytes[i + 5]!, bytes[i + 6]!, bytes[i + 7]!);
    const body = bytes.subarray(i + 8, i + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') parts.push(body);
    if (type === 'IEND') break;
    i += length + 12;
  }
  if (!header || header.length !== 13 || header[8] !== 8 || header[9] !== 6 || !parts.length) {
    throw new Error('当前内核未生成 RGBA PNG。');
  }
  return { header, parts };
}

function encodeCanvasPng(surface: CutinCanvas): Promise<Blob> {
  if ('convertToBlob' in surface && typeof surface.convertToBlob === 'function') {
    return surface.convertToBlob({ type: 'image/png' });
  }
  return new Promise((resolve, reject) => {
    (surface as HTMLCanvasElement).toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('无法编码 PNG 帧。'))),
      'image/png',
    );
  });
}

export async function encodeTransparentApng(
  drawFrame: (ctx: Cutin2DContext, frameIndex: number) => Promise<void>,
  onProgress: (frameIndex: number) => void,
  createSurface: (width: number, height: number) => CutinCanvas = createOffscreenCanvas,
): Promise<Blob> {
  const { width, height, fps, frameCount } = CUTIN_META;
  const output = createSurface(width, height);
  const renderCtx = output.getContext('2d', { alpha: true }) as Cutin2DContext | null;
  if (!renderCtx) throw new Error('无法创建 APNG 导出画布。');

  const outputBlocks: Uint8Array[] = [new Uint8Array(PNG_SIGNATURE)];
  const controls = new Uint8Array(8);
  new DataView(controls.buffer).setUint32(0, frameCount);
  let seq = 0;
  let firstHeader: Uint8Array | undefined;

  try {
    for (let n = 0; n < frameCount; n++) {
      onProgress(n);
      await drawFrame(renderCtx, n);
      const { header, parts } = pngParts(await (await encodeCanvasPng(output)).arrayBuffer());
      if (!n) {
        firstHeader = header;
        outputBlocks.push(pngChunk('IHDR', header), pngChunk('acTL', controls));
      } else if (!firstHeader || !header.every((value, at) => value === firstHeader![at])) {
        throw new Error('动画帧格式不一致。');
      }

      const fc = new Uint8Array(26);
      const fv = new DataView(fc.buffer);
      fv.setUint32(0, seq++);
      fv.setUint32(4, width);
      fv.setUint32(8, height);
      fv.setUint16(20, 1);
      fv.setUint16(22, fps);
      outputBlocks.push(pngChunk('fcTL', fc));

      for (const part of parts) {
        if (!n) {
          outputBlocks.push(pngChunk('IDAT', part));
        } else {
          const sequence = new Uint8Array(4);
          new DataView(sequence.buffer).setUint32(0, seq++);
          outputBlocks.push(pngChunk('fdAT', sequence, part));
        }
      }
    }
    outputBlocks.push(pngChunk('IEND'));
    return new Blob(outputBlocks as BlobPart[], { type: 'image/png' });
  } finally {
    output.width = 1;
    output.height = 1;
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取导出数据失败。'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      if (comma < 0) {
        reject(new Error('无法编码导出数据。'));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}
