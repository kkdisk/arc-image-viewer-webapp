import { describe, expect, it } from 'vitest';
import {
  clampCompareZoom,
  clampSplitPercent,
  getDefaultCompareSecondaryIndex,
} from '../compare';

describe('compare 雙圖比對純函式', () => {
  it('getDefaultCompareSecondaryIndex 優先取下一張，尾張取上一張', () => {
    expect(getDefaultCompareSecondaryIndex(0, 0)).toBe(0);
    expect(getDefaultCompareSecondaryIndex(1, 0)).toBe(0);
    expect(getDefaultCompareSecondaryIndex(4, 0)).toBe(1);
    expect(getDefaultCompareSecondaryIndex(4, 2)).toBe(3);
    expect(getDefaultCompareSecondaryIndex(4, 3)).toBe(2);
  });

  it('clampSplitPercent 限制於 2–98%', () => {
    expect(clampSplitPercent(-10)).toBe(2);
    expect(clampSplitPercent(50)).toBe(50);
    expect(clampSplitPercent(120)).toBe(98);
    expect(clampSplitPercent(Number.NaN)).toBe(50);
  });

  it('clampCompareZoom 限制於 0.2–8×', () => {
    expect(clampCompareZoom(0.05)).toBe(0.2);
    expect(clampCompareZoom(1.23456)).toBe(1.235);
    expect(clampCompareZoom(15)).toBe(8);
    expect(clampCompareZoom(Number.POSITIVE_INFINITY)).toBe(1);
  });
});
