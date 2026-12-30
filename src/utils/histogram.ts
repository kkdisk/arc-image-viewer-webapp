import type { HistogramData } from '../types/archive';

const BINS = 48;

export function computeImageHistogram(imgEl: HTMLImageElement): HistogramData | null {
  try {
    const sampleW = 160;
    const ratio = imgEl.naturalHeight / Math.max(1, imgEl.naturalWidth);
    const sampleH = Math.max(1, Math.round(sampleW * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(imgEl, 0, 0, sampleW, sampleH);
    const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

    const r = new Array<number>(BINS).fill(0);
    const g = new Array<number>(BINS).fill(0);
    const b = new Array<number>(BINS).fill(0);
    const luma = new Array<number>(BINS).fill(0);

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumLuma = 0;
    const totalPixels = Math.max(1, data.length / 4);

    for (let i = 0; i < data.length; i += 4) {
      const rv = data[i];
      const gv = data[i + 1];
      const bv = data[i + 2];
      const lv = Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv);

      const rb = Math.min(BINS - 1, Math.floor((rv / 256) * BINS));
      const gb = Math.min(BINS - 1, Math.floor((gv / 256) * BINS));
      const bb = Math.min(BINS - 1, Math.floor((bv / 256) * BINS));
      const lb = Math.min(BINS - 1, Math.floor((lv / 256) * BINS));

      r[rb]++;
      g[gb]++;
      b[bb]++;
      luma[lb]++;

      sumR += rv;
      sumG += gv;
      sumB += bv;
      sumLuma += lv;
    }

    const maxVal = Math.max(1, ...r, ...g, ...b, ...luma);
    const norm = (arr: number[]) => arr.map((v) => v / maxVal);

    const avgR = Math.round(sumR / totalPixels);
    const avgG = Math.round(sumG / totalPixels);
    const avgB = Math.round(sumB / totalPixels);
    const toHex = (n: number) => n.toString(16).padStart(2, '0');

    return {
      r: norm(r),
      g: norm(g),
      b: norm(b),
      luma: norm(luma),
      avgLuma: Math.round((sumLuma / totalPixels / 255) * 100),
      dominantHex: `#${toHex(avgR)}${toHex(avgG)}${toHex(avgB)}`.toUpperCase(),
    };
  } catch {
    return null;
  }
}
