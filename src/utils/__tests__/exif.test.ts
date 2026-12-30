import { describe, expect, it } from 'vitest';
import type { ArchiveImageEntry, ExifMetadata } from '../../types/archive';
import {
  collectDateBuckets,
  filterImagesByDate,
  formatCameraLabel,
  formatDateKey,
  formatExposureTime,
  sortImagesWithExif,
} from '../exif';

function makeImg(id: string, name: string): ArchiveImageEntry {
  return {
    id,
    name,
    path: name,
    folder: '',
    ext: 'JPG',
    mimeType: 'image/jpeg',
    archiveOrder: 0,
    uncompressedSize: 100,
    compressedSize: 100,
    lastModified: null,
    loadBlob: async () => new Blob(),
  };
}

describe('exif 格式化、排序與日期篩選', () => {
  it('formatCameraLabel 正確清理空白並避免品牌名稱重複', () => {
    expect(formatCameraLabel('SONY', 'ILCE-7M4')).toBe('SONY ILCE-7M4');
    expect(formatCameraLabel('Canon', 'Canon EOS R6')).toBe('Canon EOS R6');
    expect(formatCameraLabel('FUJIFILM', '   ')).toBe('FUJIFILM');
    expect(formatCameraLabel(undefined, 'X100VI')).toBe('X100VI');
    expect(formatCameraLabel(undefined, undefined)).toBeUndefined();
  });

  it('formatDateKey 與 formatExposureTime 格式正確', () => {
    expect(formatDateKey(new Date(2026, 4, 7, 15, 30))).toBe('2026-05-07');
    expect(formatExposureTime(1 / 250)).toBe('1/250s');
    expect(formatExposureTime(1.5)).toBe('1.5s');
    expect(formatExposureTime(0)).toBeUndefined();
    expect(formatExposureTime(undefined)).toBeUndefined();
  });

  it('date-desc 與 date-asc 排序時未知日期一律置於尾端', () => {
    const imgs = [
      makeImg('a', 'a.jpg'),
      makeImg('b', 'b.jpg'),
      makeImg('c', 'c.jpg'),
      makeImg('d', 'd.jpg'),
    ];
    const exifMap: Record<string, ExifMetadata> = {
      a: { dateTaken: new Date(2025, 0, 10, 9, 0), dateKey: '2025-01-10' },
      b: { dateTaken: null, dateKey: null },
      c: { dateTaken: new Date(2026, 11, 25, 18, 0), dateKey: '2026-12-25' },
      // d 尚未索引
    };

    expect(sortImagesWithExif(imgs, 'date-desc', exifMap).map((i) => i.id)).toEqual([
      'c',
      'a',
      'b',
      'd',
    ]);
    expect(sortImagesWithExif(imgs, 'date-asc', exifMap).map((i) => i.id)).toEqual([
      'a',
      'c',
      'b',
      'd',
    ]);
  });

  it('filterImagesByDate 與 collectDateBuckets 統計正確', () => {
    const imgs = [
      makeImg('1', '1.jpg'),
      makeImg('2', '2.jpg'),
      makeImg('3', '3.jpg'),
      makeImg('4', '4.jpg'),
    ];
    const exifMap: Record<string, ExifMetadata> = {
      '1': { dateTaken: new Date(2026, 0, 1), dateKey: '2026-01-01' },
      '2': { dateTaken: new Date(2026, 5, 15), dateKey: '2026-06-15' },
      '3': { dateTaken: new Date(2026, 5, 15), dateKey: '2026-06-15' },
      '4': { dateTaken: null, dateKey: null },
    };

    expect(filterImagesByDate(imgs, exifMap, '').map((i) => i.id)).toEqual(['1', '2', '3', '4']);
    expect(filterImagesByDate(imgs, exifMap, '2026-06-15').map((i) => i.id)).toEqual(['2', '3']);
    expect(filterImagesByDate(imgs, exifMap, 'no-date').map((i) => i.id)).toEqual(['4']);

    expect(collectDateBuckets(imgs, exifMap)).toEqual({
      buckets: [
        { dateKey: '2026-06-15', count: 2 },
        { dateKey: '2026-01-01', count: 1 },
      ],
      noDateCount: 1,
    });
  });
});
