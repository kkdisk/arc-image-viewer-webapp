export type ExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ExportOptions {
  format: ExportFormat;
  /** 編碼品質（0.1 至 1.0，僅 JPEG / WebP 有效） */
  quality: number;
  width: number;
  height: number;
  /** 匯出為 JPEG 時填補透明區域的背景色 */
  backgroundColor: string;
}

export const EXPORT_FORMAT_EXT: Record<ExportFormat, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = {
  'image/png': 'PNG（無損）',
  'image/jpeg': 'JPEG（相容性佳）',
  'image/webp': 'WebP（高壓縮）',
};

/**
 * 將品質參數正規化至 [0.1, 1.0]。
 */
export function normalizeQuality(quality: number): number {
  if (!Number.isFinite(quality)) return 0.9;
  return Math.max(0.1, Math.min(1, Number(quality.toFixed(2))));
}

/**
 * 依鎖定比例設定計算匯出尺寸，確保寬高皆為至少 1 的整數。
 */
export function computeExportDimensions(
  origW: number,
  origH: number,
  targetW: number,
  targetH: number,
  lockAspect: boolean,
  changedAxis: 'width' | 'height'
): { width: number; height: number } {
  const safeOrigW = Math.max(1, Math.round(origW));
  const safeOrigH = Math.max(1, Math.round(origH));
  const clampedW = Math.max(1, Math.min(16384, Math.round(Number.isFinite(targetW) ? targetW : safeOrigW)));
  const clampedH = Math.max(1, Math.min(16384, Math.round(Number.isFinite(targetH) ? targetH : safeOrigH)));

  if (!lockAspect) {
    return { width: clampedW, height: clampedH };
  }

  const ratio = safeOrigW / safeOrigH;
  if (changedAxis === 'width') {
    return {
      width: clampedW,
      height: Math.max(1, Math.round(clampedW / ratio)),
    };
  }
  return {
    width: Math.max(1, Math.round(clampedH * ratio)),
    height: clampedH,
  };
}

/**
 * 依目標格式組裝匯出副本檔名（加上 `_export` 後綴以避免覆蓋混淆）。
 */
export function buildExportFilename(originalName: string, format: ExportFormat): string {
  const ext = EXPORT_FORMAT_EXT[format];
  const base = originalName.replace(/\.[^.]+$/, '') || 'image';
  return `${base}_export.${ext}`;
}

/**
 * 使用瀏覽器 Canvas 將影像來源 Blob 轉檔／縮放並編碼為新的副本 Blob。
 */
export async function renderExportBlob(
  sourceBlob: Blob,
  options: ExportOptions
): Promise<Blob> {
  const bitmap = await createImageBitmap(sourceBlob);
  try {
    const targetW = Math.max(1, Math.round(options.width));
    const targetH = Math.max(1, Math.round(options.height));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('無法建立畫布繪圖環境');
    }

    if (options.format === 'image/jpeg') {
      ctx.fillStyle = options.backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const quality = options.format === 'image/png' ? undefined : normalizeQuality(options.quality);
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, options.format, quality)
    );
    if (!outBlob) {
      throw new Error('影像編碼失敗，請嘗試其他格式或較小尺寸');
    }
    return outBlob;
  } finally {
    bitmap.close();
  }
}
