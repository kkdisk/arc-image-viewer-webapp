import { describe, expect, it } from 'vitest';
import {
  buildExportFilename,
  computeExportDimensions,
  normalizeQuality,
} from '../imageExport';

describe('imageExport 匯出副本純函式', () => {
  it('buildExportFilename 正確轉換副檔名並附加 _export', () => {
    expect(buildExportFilename('01_kyoto.png', 'image/jpeg')).toBe('01_kyoto_export.jpg');
    expect(buildExportFilename('photo.v2.JPG', 'image/webp')).toBe('photo.v2_export.webp');
    expect(buildExportFilename('noext', 'image/png')).toBe('noext_export.png');
  });

  it('computeExportDimensions 鎖定比例與解鎖比例計算正確', () => {
    expect(computeExportDimensions(2000, 1000, 1000, 1000, true, 'width')).toEqual({
      width: 1000,
      height: 500,
    });
    expect(computeExportDimensions(2000, 1000, 2000, 250, true, 'height')).toEqual({
      width: 500,
      height: 250,
    });
    expect(computeExportDimensions(2000, 1000, 800, 800, false, 'width')).toEqual({
      width: 800,
      height: 800,
    });
    expect(computeExportDimensions(2000, 1000, -50, 99999, false, 'width')).toEqual({
      width: 1,
      height: 16384,
    });
  });

  it('normalizeQuality 限制於 0.1–1.0', () => {
    expect(normalizeQuality(0)).toBe(0.1);
    expect(normalizeQuality(0.856)).toBe(0.86);
    expect(normalizeQuality(1.5)).toBe(1);
    expect(normalizeQuality(Number.NaN)).toBe(0.9);
  });
});
