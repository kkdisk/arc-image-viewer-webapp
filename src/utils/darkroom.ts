import { normalizeQuality, type ExportFormat } from './imageExport';
import { canUseImageWorker, renderDarkroomInWorker } from './imageWorkerClient';
import { LONG_TASK_BUDGET_MS, yieldToMain } from './scheduler';

export interface CurvePoint {
  input: number;
  output: number;
}

export type CurveInterpolation = 'smooth' | 'linear';
export type CurveChannel = 'rgb' | 'red' | 'green' | 'blue';

export interface CurveSet {
  interpolation: CurveInterpolation;
  rgb: CurvePoint[];
  red: CurvePoint[];
  green: CurvePoint[];
  blue: CurvePoint[];
}

export type StyleId =
  | 'japanese-air'
  | 'fuji-film'
  | 'creamy-cool'
  | 'warm-vintage'
  | 'teal-orange'
  | 'chic-bw';

export type QuickFixKey = 'autoEnhance' | 'autoContrast' | 'autoWhiteBalance' | 'clarity';

export interface QuickFixState {
  autoEnhance: boolean;
  autoContrast: boolean;
  autoWhiteBalance: boolean;
  clarity: boolean;
}

export type CropAspectPreset = 'none' | '1:1' | '4:3' | '3:2' | '16:9' | '4:5';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DarkroomState {
  quickFix: QuickFixState;
  style: { id: StyleId; strength: number } | null;
  temperature: number; // -100..100
  tint: number; // -100..100
  brightness: number; // 0.0..2.0（預設 1.0）
  contrast: number; // 0.0..2.0（預設 1.0）
  saturation: number; // 0.0..2.0（預設 1.0）
  curves: CurveSet;
  cropPreset: CropAspectPreset;
  crop: CropRect | null;
}

export interface StylePreset {
  id: StyleId;
  label: string;
  curves: [
    ReadonlyArray<readonly [number, number]>,
    ReadonlyArray<readonly [number, number]>,
    ReadonlyArray<readonly [number, number]>,
  ];
  saturation: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
}

const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { input: 0, output: 0 },
  { input: 255, output: 255 },
];

const MIDTONE_ENHANCE_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [64, 58],
  [128, 136],
  [192, 202],
  [255, 255],
];

const JAPANESE_AIR_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 18],
  [64, 78],
  [128, 142],
  [192, 204],
  [255, 250],
];

const CREAMY_COOL_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 16],
  [64, 80],
  [128, 146],
  [192, 208],
  [255, 252],
];

const TEAL_ORANGE_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 6],
  [64, 54],
  [128, 128],
  [192, 202],
  [255, 248],
];

const CHIC_BW_CURVE: ReadonlyArray<readonly [number, number]> = [
  [0, 4],
  [64, 50],
  [128, 128],
  [192, 208],
  [255, 252],
];

/**
 * 內建 6 種熱門風格（數值對齊 Rust 版 `crates/core-image/src/filters.rs`）。
 */
export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'japanese-air',
    label: '日系空氣',
    curves: [JAPANESE_AIR_CURVE, JAPANESE_AIR_CURVE, JAPANESE_AIR_CURVE],
    saturation: 0.84,
    shadowTint: [-4, 2, 10],
    highlightTint: [4, 4, 6],
  },
  {
    id: 'fuji-film',
    label: '富士膠片',
    curves: [
      [
        [0, 8],
        [64, 62],
        [128, 130],
        [192, 198],
        [255, 248],
      ],
      [
        [0, 10],
        [64, 68],
        [128, 136],
        [192, 202],
        [255, 252],
      ],
      [
        [0, 14],
        [64, 66],
        [128, 126],
        [192, 190],
        [255, 242],
      ],
    ],
    saturation: 1.06,
    shadowTint: [-6, 8, 4],
    highlightTint: [6, 4, -4],
  },
  {
    id: 'creamy-cool',
    label: '奶油冷白',
    curves: [CREAMY_COOL_CURVE, CREAMY_COOL_CURVE, CREAMY_COOL_CURVE],
    saturation: 0.82,
    shadowTint: [2, 4, 8],
    highlightTint: [8, 4, 6],
  },
  {
    id: 'warm-vintage',
    label: '暖陽底片',
    curves: [
      [
        [0, 14],
        [64, 74],
        [128, 140],
        [192, 206],
        [255, 252],
      ],
      [
        [0, 10],
        [64, 66],
        [128, 130],
        [192, 194],
        [255, 244],
      ],
      [
        [0, 6],
        [64, 52],
        [128, 110],
        [192, 174],
        [255, 228],
      ],
    ],
    saturation: 0.94,
    shadowTint: [8, 2, -6],
    highlightTint: [12, 6, -10],
  },
  {
    id: 'teal-orange',
    label: '電影青橙',
    curves: [TEAL_ORANGE_CURVE, TEAL_ORANGE_CURVE, TEAL_ORANGE_CURVE],
    saturation: 1.1,
    shadowTint: [-14, 4, 14],
    highlightTint: [16, 6, -12],
  },
  {
    id: 'chic-bw',
    label: '高冷黑白',
    curves: [CHIC_BW_CURVE, CHIC_BW_CURVE, CHIC_BW_CURVE],
    saturation: 0.0,
    shadowTint: [-2, 0, 4],
    highlightTint: [2, 2, 2],
  },
];

export const CROP_ASPECT_RATIOS: Array<{ id: CropAspectPreset; label: string; ratio: number | null }> = [
  { id: 'none', label: '原比例', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
];

export const MAX_DARKROOM_HISTORY = 20;
const CLARITY_AMOUNT = 0.45;
const AUTO_ENHANCE_SATURATION = 1.1;

function clonePoints(points: CurvePoint[]): CurvePoint[] {
  return points.map((p) => ({ input: p.input, output: p.output }));
}

export function createDefaultCurvePoints(): CurvePoint[] {
  return clonePoints(DEFAULT_CURVE_POINTS);
}

export function createDefaultDarkroomState(): DarkroomState {
  return {
    quickFix: {
      autoEnhance: false,
      autoContrast: false,
      autoWhiteBalance: false,
      clarity: false,
    },
    style: null,
    temperature: 0,
    tint: 0,
    brightness: 1,
    contrast: 1,
    saturation: 1,
    curves: {
      interpolation: 'smooth',
      rgb: createDefaultCurvePoints(),
      red: createDefaultCurvePoints(),
      green: createDefaultCurvePoints(),
      blue: createDefaultCurvePoints(),
    },
    cropPreset: 'none',
    crop: null,
  };
}

function isCurveIdentity(points: CurvePoint[]): boolean {
  return points.every((p) => p.input === p.output);
}

export function isColorIdentity(state: DarkroomState): boolean {
  const { quickFix, style, temperature, tint, brightness, contrast, saturation, curves } = state;
  if (quickFix.autoEnhance || quickFix.autoContrast || quickFix.autoWhiteBalance || quickFix.clarity) {
    return false;
  }
  if (style && style.strength > 0) return false;
  if (temperature !== 0 || tint !== 0) return false;
  if (Math.abs(brightness - 1) > 1e-4 || Math.abs(contrast - 1) > 1e-4 || Math.abs(saturation - 1) > 1e-4) {
    return false;
  }
  return (
    isCurveIdentity(curves.rgb) &&
    isCurveIdentity(curves.red) &&
    isCurveIdentity(curves.green) &&
    isCurveIdentity(curves.blue)
  );
}

export function isDarkroomIdentity(state: DarkroomState): boolean {
  return isColorIdentity(state) && state.crop === null;
}

/**
 * 切換快速修復選項：autoEnhance 與 autoContrast / autoWhiteBalance 互斥，clarity 可並用。
 */
export function toggleQuickFix(prev: QuickFixState, key: QuickFixKey): QuickFixState {
  const nextVal = !prev[key];
  if (key === 'clarity') {
    return { ...prev, clarity: nextVal };
  }
  if (key === 'autoEnhance') {
    return {
      ...prev,
      autoEnhance: nextVal,
      autoContrast: nextVal ? false : prev.autoContrast,
      autoWhiteBalance: nextVal ? false : prev.autoWhiteBalance,
    };
  }
  return {
    ...prev,
    [key]: nextVal,
    autoEnhance: nextVal ? false : prev.autoEnhance,
  };
}

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * 以線性內插建置單通道 256 階 LUT。
 */
export function buildLinearCurveLut(points: ReadonlyArray<readonly [number, number]>): Uint8Array {
  const lut = new Uint8Array(256);
  if (points.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  for (let x = 0; x < 256; x++) {
    let value: number;
    if (x <= points[0][0]) {
      value = points[0][1];
    } else if (x >= points[points.length - 1][0]) {
      value = points[points.length - 1][1];
    } else {
      let j = points.length - 2;
      for (let i = 0; i < points.length - 1; i++) {
        if (x >= points[i][0] && x < points[i + 1][0]) {
          j = i;
          break;
        }
      }
      const [x0, y0] = points[j];
      const [x1, y1] = points[j + 1];
      const slope = (y1 - y0) / Math.max(1e-6, x1 - x0);
      value = y0 + slope * (x - x0);
    }
    lut[x] = clampByte(value);
  }
  return lut;
}

/**
 * 保形三次 Hermite 插值或折線插值建置單通道 256 階 LUT（演算法對齊 Rust 版 `curves.rs`）。
 */
export function buildCurveLut(
  points: CurvePoint[],
  interpolation: CurveInterpolation
): Uint8Array {
  const sorted = points.toSorted((a, b) => a.input - b.input);
  if (sorted.length < 2) {
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  if (interpolation === 'linear' || sorted.length === 2) {
    return buildLinearCurveLut(sorted.map((p) => [p.input, p.output] as const));
  }

  const count = sorted.length;
  const widths = new Array<number>(count - 1);
  const slopes = new Array<number>(count - 1);
  const tangents = new Array<number>(count).fill(0);

  for (let i = 0; i < count - 1; i++) {
    widths[i] = Math.max(1, sorted[i + 1].input - sorted[i].input);
    slopes[i] = (sorted[i + 1].output - sorted[i].output) / widths[i];
  }

  const endpoint = (h0: number, h1: number, d0: number, d1: number): number => {
    const t = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (t * d0 <= 0) return 0;
    if (d0 * d1 <= 0 && Math.abs(t) > 3 * Math.abs(d0)) return 3 * d0;
    return t;
  };

  tangents[0] = endpoint(widths[0], widths[1], slopes[0], slopes[1]);
  tangents[count - 1] = endpoint(
    widths[count - 2],
    widths[count - 3],
    slopes[count - 2],
    slopes[count - 3]
  );

  for (let i = 1; i < count - 1; i++) {
    const left = slopes[i - 1];
    const right = slopes[i];
    if (left * right > 0) {
      const w1 = 2 * widths[i] + widths[i - 1];
      const w2 = widths[i] + 2 * widths[i - 1];
      tangents[i] = (w1 + w2) / (w1 / left + w2 / right);
    }
  }

  const lut = new Uint8Array(256);
  for (let i = 0; i < count - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const h = widths[i];
    for (let x = a.input; x <= b.input; x++) {
      const t = (x - a.input) / h;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const val =
        h00 * a.output + h10 * h * tangents[i] + h01 * b.output + h11 * h * tangents[i + 1];
      lut[x] = clampByte(val);
    }
  }
  return lut;
}

/**
 * 計算置中裁切框（正規化 0..1 座標）。
 */
export function computeCenteredCropRect(
  origW: number,
  origH: number,
  preset: CropAspectPreset
): CropRect | null {
  if (preset === 'none' || origW <= 0 || origH <= 0) return null;
  const spec = CROP_ASPECT_RATIOS.find((p) => p.id === preset);
  if (!spec || spec.ratio === null) return null;

  const srcRatio = origW / origH;
  const targetRatio = spec.ratio;

  if (srcRatio > targetRatio) {
    const normW = targetRatio / srcRatio;
    return {
      x: (1 - normW) / 2,
      y: 0,
      width: normW,
      height: 1,
    };
  }
  const normH = srcRatio / targetRatio;
  return {
    x: 0,
    y: (1 - normH) / 2,
    width: 1,
    height: normH,
  };
}

/**
 * 計算色溫與色調對應的 RGB 增益倍率。
 */
function getWhiteBalanceMultipliers(temperature: number, tint: number): [number, number, number] {
  const t = Math.max(-100, Math.min(100, temperature)) / 100;
  const ti = Math.max(-100, Math.min(100, tint)) / 100;
  const rGain = 1 + t * 0.25 + ti * 0.1;
  const gGain = 1 - ti * 0.15;
  const bGain = 1 - t * 0.25 + ti * 0.1;
  return [rGain, gGain, bGain];
}

function applyClarityInPlace(data: Uint8ClampedArray, width: number, height: number): void {
  if (width < 3 || height < 3) return;
  const src = new Uint8ClampedArray(data);
  const stride = width * 4;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * stride + x * 4;
      const a = src[idx + 3];
      if (a === 0) continue;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const nIdx = (y + ky) * stride + (x + kx) * 4;
          const na = src[nIdx + 3];
          if (na === 0) continue;
          const w = na / 255;
          sumR += src[nIdx] * w;
          sumG += src[nIdx + 1] * w;
          sumB += src[nIdx + 2] * w;
          sumW += w;
        }
      }

      if (sumW <= 0) continue;
      const blurR = sumR / sumW;
      const blurG = sumG / sumW;
      const blurB = sumB / sumW;

      data[idx] = clampByte(src[idx] + (src[idx] - blurR) * CLARITY_AMOUNT);
      data[idx + 1] = clampByte(src[idx + 1] + (src[idx + 1] - blurG) * CLARITY_AMOUNT);
      data[idx + 2] = clampByte(src[idx + 2] + (src[idx + 2] - blurB) * CLARITY_AMOUNT);
    }
  }
}

function buildAutoContrastLut(data: Uint8ClampedArray): Uint8Array {
  const hist = new Uint32Array(256);
  let opaqueCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue;
    const luma = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    hist[luma] += 1;
    opaqueCount += 1;
  }

  const lut = new Uint8Array(256);
  if (opaqueCount < 16) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  const lowTarget = Math.floor(opaqueCount * 0.01);
  const highTarget = Math.floor(opaqueCount * 0.99);
  let acc = 0;
  let low = 0;
  let high = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowTarget) {
      low = i;
      break;
    }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highTarget) {
      high = i;
      break;
    }
  }

  const span = high - low;
  if (span < 12) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  for (let i = 0; i < 256; i++) {
    lut[i] = clampByte(((i - low) / span) * 255);
  }
  return lut;
}

function computeAutoWhiteBalanceGains(data: Uint8ClampedArray): [number, number, number] {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue;
    sumR += data[i];
    sumG += data[i + 1];
    sumB += data[i + 2];
    count += 1;
  }
  if (count === 0) return [1, 1, 1];
  const avgR = sumR / count;
  const avgG = sumG / count;
  const avgB = sumB / count;
  const avgAll = (avgR + avgG + avgB) / 3;
  if (avgAll < 1) return [1, 1, 1];
  const clampGain = (g: number) => Math.max(0.75, Math.min(1.35, g));
  return [
    clampGain(avgAll / Math.max(1, avgR)),
    clampGain(avgAll / Math.max(1, avgG)),
    clampGain(avgAll / Math.max(1, avgB)),
  ];
}

/**
 * 執行完整非破壞式暗房像素管線：
 * 清晰度 → 快速修復 → 熱門風格 → 白平衡 → 細部調整 → 色調曲線（完整保留 Alpha）。
 */
export function applyDarkroomToRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  state: DarkroomState
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (isColorIdentity(state)) return out;

  // 1. 清晰度
  if (state.quickFix.clarity) {
    applyClarityInPlace(out, width, height);
  }

  // 2. 快速修復（自動對比 / 自動白平衡 / 自動增強）
  const useAutoContrast = state.quickFix.autoEnhance || state.quickFix.autoContrast;
  const useAutoWb = state.quickFix.autoEnhance || state.quickFix.autoWhiteBalance;
  const autoContrastLut = useAutoContrast ? buildAutoContrastLut(out) : null;
  const midtoneLut = state.quickFix.autoEnhance ? buildLinearCurveLut(MIDTONE_ENHANCE_CURVE) : null;
  const [awbR, awbG, awbB] = useAutoWb ? computeAutoWhiteBalanceGains(out) : [1, 1, 1];

  // 3. 熱門風格
  const activeStyle =
    state.style && state.style.strength > 0
      ? STYLE_PRESETS.find((p) => p.id === state.style!.id) ?? null
      : null;
  const styleFactor = activeStyle ? Math.max(0, Math.min(1, state.style!.strength / 100)) : 0;
  const styleLuts = activeStyle
    ? activeStyle.curves.map((curve) => buildLinearCurveLut(curve))
    : null;

  // 4. 白平衡倍率
  const [wbR, wbG, wbB] = getWhiteBalanceMultipliers(state.temperature, state.tint);

  // 5. 細部調整
  const brightness = state.brightness;
  const contrast = state.contrast;
  const saturation =
    state.saturation * (state.quickFix.autoEnhance ? AUTO_ENHANCE_SATURATION : 1);

  // 6. 融合色調曲線 LUT（先各自 R/G/B，再套用 RGB 總曲線）
  const lutR0 = buildCurveLut(state.curves.red, state.curves.interpolation);
  const lutG0 = buildCurveLut(state.curves.green, state.curves.interpolation);
  const lutB0 = buildCurveLut(state.curves.blue, state.curves.interpolation);
  const lutRgb = buildCurveLut(state.curves.rgb, state.curves.interpolation);
  const finalLutR = new Uint8Array(256);
  const finalLutG = new Uint8Array(256);
  const finalLutB = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    finalLutR[i] = lutRgb[lutR0[i]];
    finalLutG[i] = lutRgb[lutG0[i]];
    finalLutB[i] = lutRgb[lutB0[i]];
  }

  for (let i = 0; i < out.length; i += 4) {
    let r = out[i];
    let g = out[i + 1];
    let b = out[i + 2];

    if (autoContrastLut) {
      r = autoContrastLut[r];
      g = autoContrastLut[g];
      b = autoContrastLut[b];
    }
    if (midtoneLut) {
      r = midtoneLut[r];
      g = midtoneLut[g];
      b = midtoneLut[b];
    }
    if (useAutoWb) {
      r = clampByte(r * awbR);
      g = clampByte(g * awbG);
      b = clampByte(b * awbB);
    }

    if (activeStyle && styleLuts && styleFactor > 0) {
      let sr = styleLuts[0][clampByte(r)];
      let sg = styleLuts[1][clampByte(g)];
      let sb = styleLuts[2][clampByte(b)];

      const luma = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
      sr = luma + (sr - luma) * activeStyle.saturation;
      sg = luma + (sg - luma) * activeStyle.saturation;
      sb = luma + (sb - luma) * activeStyle.saturation;

      const t = Math.max(0, Math.min(1, luma / 255));
      const shadowW = 1 - t;
      sr += activeStyle.shadowTint[0] * shadowW + activeStyle.highlightTint[0] * t;
      sg += activeStyle.shadowTint[1] * shadowW + activeStyle.highlightTint[1] * t;
      sb += activeStyle.shadowTint[2] * shadowW + activeStyle.highlightTint[2] * t;

      r = r + (sr - r) * styleFactor;
      g = g + (sg - g) * styleFactor;
      b = b + (sb - b) * styleFactor;
    }

    // 白平衡
    if (state.temperature !== 0 || state.tint !== 0) {
      r *= wbR;
      g *= wbG;
      b *= wbB;
    }

    // 亮度與對比
    if (brightness !== 1) {
      r *= brightness;
      g *= brightness;
      b *= brightness;
    }
    if (contrast !== 1) {
      r = (r - 128) * contrast + 128;
      g = (g - 128) * contrast + 128;
      b = (b - 128) * contrast + 128;
    }

    // 飽和度
    if (saturation !== 1) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * saturation;
      g = luma + (g - luma) * saturation;
      b = luma + (b - luma) * saturation;
    }

    // 色調曲線（融合單通道 + RGB）
    out[i] = finalLutR[clampByte(r)];
    out[i + 1] = finalLutG[clampByte(g)];
    out[i + 2] = finalLutB[clampByte(b)];
    // Alpha (out[i + 3]) 完全保留不變
  }

  return out;
}

async function applyClarityInPlaceAsync(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  signal?: AbortSignal
): Promise<void> {
  if (width < 3 || height < 3) return;
  const src = new Uint8ClampedArray(data);
  const stride = width * 4;
  let deadline = performance.now() + LONG_TASK_BUDGET_MS;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * stride + x * 4;
      const a = src[idx + 3];
      if (a === 0) continue;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const nIdx = (y + ky) * stride + (x + kx) * 4;
          const na = src[nIdx + 3];
          if (na === 0) continue;
          const w = na / 255;
          sumR += src[nIdx] * w;
          sumG += src[nIdx + 1] * w;
          sumB += src[nIdx + 2] * w;
          sumW += w;
        }
      }

      if (sumW <= 0) continue;
      const blurR = sumR / sumW;
      const blurG = sumG / sumW;
      const blurB = sumB / sumW;

      data[idx] = clampByte(src[idx] + (src[idx] - blurR) * CLARITY_AMOUNT);
      data[idx + 1] = clampByte(src[idx + 1] + (src[idx + 1] - blurG) * CLARITY_AMOUNT);
      data[idx + 2] = clampByte(src[idx + 2] + (src[idx + 2] - blurB) * CLARITY_AMOUNT);
    }

    if (performance.now() >= deadline) {
      await yieldToMain();
      signal?.throwIfAborted();
      deadline = performance.now() + LONG_TASK_BUDGET_MS;
    }
  }
}

/**
 * 非同步版暗房像素管線：依 50ms 預算定期交還主執行緒以避免阻塞使用者互動（INP），
 * 輸出結果與同步版 `applyDarkroomToRgba` 逐位元組完全一致。
 * 傳入 `signal` 時，中止後會於下一次交還主執行緒後拋出 AbortError。
 */
export async function applyDarkroomToRgbaAsync(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  state: DarkroomState,
  signal?: AbortSignal
): Promise<Uint8ClampedArray> {
  signal?.throwIfAborted();
  const out = new Uint8ClampedArray(rgba);
  if (isColorIdentity(state)) return out;

  if (state.quickFix.clarity) {
    await applyClarityInPlaceAsync(out, width, height, signal);
  }

  const useAutoContrast = state.quickFix.autoEnhance || state.quickFix.autoContrast;
  const useAutoWb = state.quickFix.autoEnhance || state.quickFix.autoWhiteBalance;
  const autoContrastLut = useAutoContrast ? buildAutoContrastLut(out) : null;
  const midtoneLut = state.quickFix.autoEnhance ? buildLinearCurveLut(MIDTONE_ENHANCE_CURVE) : null;
  const [awbR, awbG, awbB] = useAutoWb ? computeAutoWhiteBalanceGains(out) : [1, 1, 1];

  const activeStyle =
    state.style && state.style.strength > 0
      ? STYLE_PRESETS.find((p) => p.id === state.style!.id) ?? null
      : null;
  const styleFactor = activeStyle ? Math.max(0, Math.min(1, state.style!.strength / 100)) : 0;
  const styleLuts = activeStyle
    ? activeStyle.curves.map((curve) => buildLinearCurveLut(curve))
    : null;

  const [wbR, wbG, wbB] = getWhiteBalanceMultipliers(state.temperature, state.tint);

  const brightness = state.brightness;
  const contrast = state.contrast;
  const saturation =
    state.saturation * (state.quickFix.autoEnhance ? AUTO_ENHANCE_SATURATION : 1);

  const lutR0 = buildCurveLut(state.curves.red, state.curves.interpolation);
  const lutG0 = buildCurveLut(state.curves.green, state.curves.interpolation);
  const lutB0 = buildCurveLut(state.curves.blue, state.curves.interpolation);
  const lutRgb = buildCurveLut(state.curves.rgb, state.curves.interpolation);
  const finalLutR = new Uint8Array(256);
  const finalLutG = new Uint8Array(256);
  const finalLutB = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    finalLutR[i] = lutRgb[lutR0[i]];
    finalLutG[i] = lutRgb[lutG0[i]];
    finalLutB[i] = lutRgb[lutB0[i]];
  }

  let deadline = performance.now() + LONG_TASK_BUDGET_MS;
  const chunkPixels = 16384; // 每 16,384 像素檢查一次時間預算
  const totalBytes = out.length;

  for (let i = 0; i < totalBytes; i += 4) {
    let r = out[i];
    let g = out[i + 1];
    let b = out[i + 2];

    if (autoContrastLut) {
      r = autoContrastLut[r];
      g = autoContrastLut[g];
      b = autoContrastLut[b];
    }
    if (midtoneLut) {
      r = midtoneLut[r];
      g = midtoneLut[g];
      b = midtoneLut[b];
    }
    if (useAutoWb) {
      r = clampByte(r * awbR);
      g = clampByte(g * awbG);
      b = clampByte(b * awbB);
    }

    if (activeStyle && styleLuts && styleFactor > 0) {
      let sr = styleLuts[0][clampByte(r)];
      let sg = styleLuts[1][clampByte(g)];
      let sb = styleLuts[2][clampByte(b)];

      const luma = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
      sr = luma + (sr - luma) * activeStyle.saturation;
      sg = luma + (sg - luma) * activeStyle.saturation;
      sb = luma + (sb - luma) * activeStyle.saturation;

      const t = Math.max(0, Math.min(1, luma / 255));
      const shadowW = 1 - t;
      sr += activeStyle.shadowTint[0] * shadowW + activeStyle.highlightTint[0] * t;
      sg += activeStyle.shadowTint[1] * shadowW + activeStyle.highlightTint[1] * t;
      sb += activeStyle.shadowTint[2] * shadowW + activeStyle.highlightTint[2] * t;

      r = r + (sr - r) * styleFactor;
      g = g + (sg - g) * styleFactor;
      b = b + (sb - b) * styleFactor;
    }

    if (state.temperature !== 0 || state.tint !== 0) {
      r *= wbR;
      g *= wbG;
      b *= wbB;
    }
    if (brightness !== 1) {
      r *= brightness;
      g *= brightness;
      b *= brightness;
    }
    if (contrast !== 1) {
      r = (r - 128) * contrast + 128;
      g = (g - 128) * contrast + 128;
      b = (b - 128) * contrast + 128;
    }
    if (saturation !== 1) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = luma + (r - luma) * saturation;
      g = luma + (g - luma) * saturation;
      b = luma + (b - luma) * saturation;
    }

    out[i] = finalLutR[clampByte(r)];
    out[i + 1] = finalLutG[clampByte(g)];
    out[i + 2] = finalLutB[clampByte(b)];

    if ((i & ((chunkPixels << 2) - 1)) === 0 && i > 0 && performance.now() >= deadline) {
      await yieldToMain();
      signal?.throwIfAborted();
      deadline = performance.now() + LONG_TASK_BUDGET_MS;
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// JSON 調色預設集（完全相容 Rust 版 Schema v1）
// ---------------------------------------------------------------------------

interface RawToningPresetV1 {
  version: number;
  algorithm: number;
  name: string;
  temperature: number;
  tint: number;
  brightness: number;
  contrast: number;
  saturation: number;
  curves: [Array<[number, number]>, Array<[number, number]>, Array<[number, number]>, Array<[number, number]>];
}

export function serializeToningPreset(name: string, state: DarkroomState): string {
  const safeName = name.trim().slice(0, 80) || '未命名預設';
  const toPairs = (pts: CurvePoint[]): Array<[number, number]> =>
    pts.map((p) => [clampByte(p.input), clampByte(p.output)]);

  const payload: RawToningPresetV1 = {
    version: 1,
    algorithm: state.curves.interpolation === 'linear' ? 1 : 2,
    name: safeName,
    temperature: Math.round(state.temperature),
    tint: Math.round(state.tint),
    brightness: Number(state.brightness.toFixed(3)),
    contrast: Number(state.contrast.toFixed(3)),
    saturation: Number(state.saturation.toFixed(3)),
    curves: [
      toPairs(state.curves.rgb),
      toPairs(state.curves.red),
      toPairs(state.curves.green),
      toPairs(state.curves.blue),
    ],
  };
  return JSON.stringify(payload, null, 2);
}

function validateCurvePairs(raw: unknown): CurvePoint[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 16) {
    throw new Error('每條曲線需要 2–16 個控制點');
  }
  const points: CurvePoint[] = raw.map((pair) => {
    if (!Array.isArray(pair) || pair.length !== 2) {
      throw new Error('曲線控制點格式不正確');
    }
    const [inp, out] = pair;
    if (
      typeof inp !== 'number' ||
      typeof out !== 'number' ||
      !Number.isInteger(inp) ||
      !Number.isInteger(out) ||
      inp < 0 ||
      inp > 255 ||
      out < 0 ||
      out > 255
    ) {
      throw new Error('曲線控制點座標必須為 0–255 整數');
    }
    return { input: inp, output: out };
  });

  if (points[0].input !== 0 || points[points.length - 1].input !== 255) {
    throw new Error('曲線必須包含輸入為 0 與 255 的端點');
  }
  for (let i = 0; i < points.length - 1; i++) {
    if (points[i].input >= points[i + 1].input) {
      throw new Error('曲線輸入位置必須嚴格遞增');
    }
  }
  return points;
}

export function parseToningPreset(jsonText: string): {
  name: string;
  patch: Pick<DarkroomState, 'temperature' | 'tint' | 'brightness' | 'contrast' | 'saturation' | 'curves'>;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('無法解析 JSON 預設檔');
  }
  if (!raw || typeof raw !== 'object') {
    throw new Error('預設檔內容格式不正確');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 || (obj.algorithm !== 1 && obj.algorithm !== 2)) {
    throw new Error('不支援此預設集或演算法版本');
  }
  if (typeof obj.name !== 'string' || !obj.name.trim() || obj.name.trim().length > 80) {
    throw new Error('預設集名稱須為 1–80 字元');
  }
  const numCheck = (v: unknown, min: number, max: number, label: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
      throw new Error(`${label}數值超出有效範圍`);
    }
    return v;
  };
  const temperature = Math.round(numCheck(obj.temperature, -100, 100, '色溫'));
  const tint = Math.round(numCheck(obj.tint, -100, 100, '色調'));
  const brightness = numCheck(obj.brightness, 0, 2, '亮度');
  const contrast = numCheck(obj.contrast, 0, 2, '對比');
  const saturation = numCheck(obj.saturation, 0, 2, '飽和度');

  if (!Array.isArray(obj.curves) || obj.curves.length !== 4) {
    throw new Error('預設集必須包含 4 條通道曲線');
  }

  return {
    name: obj.name.trim(),
    patch: {
      temperature,
      tint,
      brightness,
      contrast,
      saturation,
      curves: {
        interpolation: obj.algorithm === 1 ? 'linear' : 'smooth',
        rgb: validateCurvePairs(obj.curves[0]),
        red: validateCurvePairs(obj.curves[1]),
        green: validateCurvePairs(obj.curves[2]),
        blue: validateCurvePairs(obj.curves[3]),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// 歷史紀錄（Undo / Redo，上限 20 步）
// ---------------------------------------------------------------------------

export interface DarkroomHistory {
  past: DarkroomState[];
  present: DarkroomState;
  future: DarkroomState[];
}

export function createDarkroomHistory(initial = createDefaultDarkroomState()): DarkroomHistory {
  return { past: [], present: initial, future: [] };
}

export function commitDarkroomState(
  history: DarkroomHistory,
  next: DarkroomState
): DarkroomHistory {
  const past = [...history.past, history.present];
  if (past.length > MAX_DARKROOM_HISTORY) {
    past.shift();
  }
  return { past, present: next, future: [] };
}

export function undoDarkroomState(history: DarkroomHistory): DarkroomHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoDarkroomState(history: DarkroomHistory): DarkroomHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

/**
 * 透過 Canvas 渲染暗房效果（含裁切與選用縮放），產生預覽或最終匯出 Blob。
 */
export async function renderDarkroomBlob(
  sourceBlob: Blob,
  state: DarkroomState,
  options?: {
    maxEdge?: number;
    format?: ExportFormat;
    quality?: number;
    backgroundColor?: string;
    targetWidth?: number;
    targetHeight?: number;
    signal?: AbortSignal;
  }
): Promise<{ blob: Blob; width: number; height: number }> {
  const signal = options?.signal;
  signal?.throwIfAborted();

  if (canUseImageWorker()) {
    try {
      return await renderDarkroomInWorker(sourceBlob, state, options);
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError') ||
        signal?.aborted
      ) {
        throw err;
      }
      // 環境不支援 OffscreenCanvas 或 Worker 初始化異常時自動降級回主執行緒
    }
  }

  const bitmap = await createImageBitmap(sourceBlob);
  try {
    signal?.throwIfAborted();
    const crop = state.crop;
    const sx = crop ? Math.max(0, Math.round(crop.x * bitmap.width)) : 0;
    const sy = crop ? Math.max(0, Math.round(crop.y * bitmap.height)) : 0;
    const sw = crop
      ? Math.max(1, Math.min(bitmap.width - sx, Math.round(crop.width * bitmap.width)))
      : bitmap.width;
    const sh = crop
      ? Math.max(1, Math.min(bitmap.height - sy, Math.round(crop.height * bitmap.height)))
      : bitmap.height;

    let outW = options?.targetWidth ? Math.max(1, Math.round(options.targetWidth)) : sw;
    let outH = options?.targetHeight ? Math.max(1, Math.round(options.targetHeight)) : sh;

    if (options?.maxEdge && Math.max(outW, outH) > options.maxEdge) {
      const scale = options.maxEdge / Math.max(outW, outH);
      outW = Math.max(1, Math.round(outW * scale));
      outH = Math.max(1, Math.round(outH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('無法建立畫布繪圖環境');

    const format = options?.format ?? 'image/jpeg';
    if (format === 'image/jpeg') {
      ctx.fillStyle = options?.backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, outW, outH);

    if (!isColorIdentity(state)) {
      const imageData = ctx.getImageData(0, 0, outW, outH);
      const adjusted = await applyDarkroomToRgbaAsync(imageData.data, outW, outH, state, signal);
      imageData.data.set(adjusted);
      ctx.putImageData(imageData, 0, 0);
    }

    const quality = format === 'image/png' ? undefined : normalizeQuality(options?.quality ?? 0.92);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, format, quality)
    );
    if (!blob) throw new Error('影像編碼失敗');
    return { blob, width: outW, height: outH };
  } finally {
    bitmap.close();
  }
}
