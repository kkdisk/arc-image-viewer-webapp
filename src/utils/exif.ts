import type { ArchiveImageEntry, ExifMetadata, SortKey } from '../types/archive';
import { sortImages } from './archiveParser';

let exifrPromise: Promise<typeof import('exifr').default> | null = null;
async function loadExifr() {
  if (!exifrPromise) {
    exifrPromise = import('exifr').then((mod) => mod.default);
  }
  return exifrPromise;
}

const EXIF_HEADER_BYTES = 512 * 1024;
const naturalCollator = new Intl.Collator('zh-Hant', {
  numeric: true,
  sensitivity: 'base',
});

/**
 * 將相機品牌與型號整理為單一標籤；若型號已包含品牌名稱則避免重複。
 */
export function formatCameraLabel(make?: string, model?: string): string | undefined {
  const cleanMake = typeof make === 'string' ? make.trim() : '';
  const cleanModel = typeof model === 'string' ? model.trim() : '';

  if (!cleanMake && !cleanModel) return undefined;
  if (!cleanMake) return cleanModel;
  if (!cleanModel) return cleanMake;
  if (cleanModel.toLowerCase().startsWith(cleanMake.toLowerCase())) {
    return cleanModel;
  }
  return `${cleanMake} ${cleanModel}`;
}

/**
 * 將 Date 物件轉為 YYYY-MM-DD 本地日期鍵（用於日期篩選分桶）。
 */
export function formatDateKey(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 將曝光時間秒數格式化為攝影習慣文字（例如 1/250s 或 1.5s）。
 */
export function formatExposureTime(seconds?: number): string | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }
  if (seconds >= 1) {
    return `${Number(seconds.toFixed(1))}s`;
  }
  const denom = Math.round(1 / seconds);
  return denom >= 1 ? `1/${denom}s` : `${seconds.toFixed(3)}s`;
}

/**
 * 僅讀取檔案前 512 KiB 解析 EXIF 拍攝資訊，降低大圖包背景索引的 I/O 與記憶體負擔。
 */
export async function extractExifFromBlob(blob: Blob): Promise<ExifMetadata> {
  const empty: ExifMetadata = { dateTaken: null, dateKey: null };
  // 僅針對可能內嵌 EXIF 的常見格式進行解析
  if (
    blob.type === 'image/svg+xml' ||
    blob.type === 'image/gif' ||
    blob.type === 'image/bmp' ||
    blob.type === 'image/x-icon'
  ) {
    return empty;
  }

  try {
    const exifr = await loadExifr();
    const header = blob.size > EXIF_HEADER_BYTES ? blob.slice(0, EXIF_HEADER_BYTES) : blob;
    const raw = (await exifr.parse(header, {
      pick: [
        'DateTimeOriginal',
        'CreateDate',
        'Make',
        'Model',
        'LensModel',
        'FocalLength',
        'FNumber',
        'ExposureTime',
        'ISO',
      ],
      tiff: true,
      exif: true,
      translateKeys: true,
      translateValues: false,
      reviveValues: true,
    })) as Record<string, unknown> | undefined;

    if (!raw) return empty;

    const candidateDate = raw.DateTimeOriginal ?? raw.CreateDate;
    const dateTaken =
      candidateDate instanceof Date && !Number.isNaN(candidateDate.getTime())
        ? candidateDate
        : null;
    const dateKey = dateTaken ? formatDateKey(dateTaken) : null;

    const camera = formatCameraLabel(
      typeof raw.Make === 'string' ? raw.Make : undefined,
      typeof raw.Model === 'string' ? raw.Model : undefined
    );
    const lens =
      typeof raw.LensModel === 'string' && raw.LensModel.trim()
        ? raw.LensModel.trim()
        : undefined;
    const focalLength =
      typeof raw.FocalLength === 'number' && Number.isFinite(raw.FocalLength)
        ? `${Number(raw.FocalLength.toFixed(1))}mm`
        : undefined;
    const aperture =
      typeof raw.FNumber === 'number' && Number.isFinite(raw.FNumber)
        ? `f/${Number(raw.FNumber.toFixed(1))}`
        : undefined;
    const exposureTime = formatExposureTime(
      typeof raw.ExposureTime === 'number' ? raw.ExposureTime : undefined
    );
    const iso =
      typeof raw.ISO === 'number' && Number.isFinite(raw.ISO)
        ? Math.round(raw.ISO)
        : undefined;

    return {
      dateTaken,
      dateKey,
      camera,
      lens,
      focalLength,
      aperture,
      exposureTime,
      iso,
    };
  } catch {
    return empty;
  }
}

/**
 * 結合 EXIF 拍攝日期進行排序；當排序鍵為 date-desc / date-asc 時，未知日期不論升降冪一律置於尾端。
 */
export function sortImagesWithExif(
  images: ArchiveImageEntry[],
  sortKey: SortKey,
  exifMap: Record<string, ExifMetadata>
): ArchiveImageEntry[] {
  if (sortKey !== 'date-desc' && sortKey !== 'date-asc') {
    return sortImages(images, sortKey);
  }

  const direction = sortKey === 'date-asc' ? 1 : -1;
  return images.toSorted((a, b) => {
    const ta = exifMap[a.id]?.dateTaken?.getTime() ?? null;
    const tb = exifMap[b.id]?.dateTaken?.getTime() ?? null;
    if (ta === null && tb === null) {
      return naturalCollator.compare(a.path, b.path);
    }
    if (ta === null) return 1;
    if (tb === null) return -1;
    if (ta === tb) {
      return naturalCollator.compare(a.path, b.path);
    }
    return (ta - tb) * direction;
  });
}

/**
 * 依日期篩選圖片：'' 代表全部，'no-date' 代表無可用拍攝日期，'YYYY-MM-DD' 代表指定日期。
 */
export function filterImagesByDate(
  images: ArchiveImageEntry[],
  exifMap: Record<string, ExifMetadata>,
  dateFilter: string
): ArchiveImageEntry[] {
  const clean = dateFilter.trim();
  if (!clean) return images;

  if (clean === 'no-date') {
    return images.filter((img) => {
      const info = exifMap[img.id];
      return !info || info.dateKey === null;
    });
  }

  return images.filter((img) => exifMap[img.id]?.dateKey === clean);
}

/**
 * 統計所有已解析圖片的拍攝日期與數量（依日期由新到舊排序）。
 */
export function collectDateBuckets(
  images: ArchiveImageEntry[],
  exifMap: Record<string, ExifMetadata>
): { buckets: Array<{ dateKey: string; count: number }>; noDateCount: number } {
  const counts = new Map<string, number>();
  let noDateCount = 0;

  for (const img of images) {
    const info = exifMap[img.id];
    if (!info) continue;
    if (!info.dateKey) {
      noDateCount += 1;
      continue;
    }
    counts.set(info.dateKey, (counts.get(info.dateKey) ?? 0) + 1);
  }

  const buckets = Array.from(counts.entries())
    .map(([dateKey, count]) => ({ dateKey, count }))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  return { buckets, noDateCount };
}
