import { describe, expect, it } from 'vitest';
import {
  computeMagnifierPosition,
  computeMagnifierSample,
  getMagnifierRadius,
  nextMagnifierZoom,
} from '../magnifier';

describe('magnifier 局部放大鏡座標與定位', () => {
  it('倍率循環切換 2 -> 4 -> 8 -> 2', () => {
    expect(nextMagnifierZoom(2)).toBe(4);
    expect(nextMagnifierZoom(4)).toBe(8);
    expect(nextMagnifierZoom(8)).toBe(2);
    expect(getMagnifierRadius(2)).toBe(11);
    expect(getMagnifierRadius(4)).toBe(7);
    expect(getMagnifierRadius(8)).toBe(4);
  });

  it('游標超出影像範圍或尺寸為 0 時回傳 inside: false', () => {
    const rect = { left: 100, top: 50, width: 200, height: 100 };
    expect(computeMagnifierSample(99, 75, rect, 400, 200, 0, false, false).inside).toBe(false);
    expect(computeMagnifierSample(300, 75, rect, 400, 200, 0, false, false).inside).toBe(false);
    expect(computeMagnifierSample(150, 150, rect, 400, 200, 0, false, false).inside).toBe(false);
    expect(
      computeMagnifierSample(150, 75, { left: 0, top: 0, width: 0, height: 100 }, 400, 200, 0, false, false).inside
    ).toBe(false);
  });

  it('無旋轉翻轉與旋轉/翻轉後的座標反算正確', () => {
    const rect = { left: 0, top: 0, width: 100, height: 100 };
    // 左上角 (10%, 20%)，原圖 200x100
    expect(computeMagnifierSample(10, 20, rect, 200, 100, 0, false, false)).toEqual({
      px: 20,
      py: 20,
      inside: true,
    });
    // 水平翻轉：u=0.1 -> srcU=0.9
    expect(computeMagnifierSample(10, 20, rect, 200, 100, 0, true, false)).toEqual({
      px: 180,
      py: 20,
      inside: true,
    });
    // 垂直翻轉：v=0.2 -> srcV=0.8
    expect(computeMagnifierSample(10, 20, rect, 200, 100, 0, false, true)).toEqual({
      px: 20,
      py: 80,
      inside: true,
    });
    // 順時針旋轉 90°：螢幕右上角 (90%, 10%) 應對應原圖左上角 (10%, 10%)
    const rot90 = computeMagnifierSample(90, 10, rect, 100, 100, 90, false, false);
    expect(rot90.inside).toBe(true);
    expect(rot90.px).toBe(10);
    expect(rot90.py).toBe(10);
    // 旋轉 180°：螢幕 (10%, 20%) 應對應原圖 (90%, 80%)
    expect(computeMagnifierSample(10, 20, rect, 100, 100, 180, false, false)).toEqual({
      px: 90,
      py: 80,
      inside: true,
    });
  });

  it('靠近視口右下邊界時自動翻轉位置並 clamp 在視口內', () => {
    const vp = { left: 0, top: 0, width: 400, height: 300 };
    const normal = computeMagnifierPosition(50, 50, vp, 196, 248, 20);
    expect(normal).toEqual({ left: 70, top: 8 }); // top 因 50-248-20 < 8 而被 clamp 至 8

    const corner = computeMagnifierPosition(390, 290, vp, 196, 248, 20);
    expect(corner.left + 196).toBeLessThanOrEqual(392);
    expect(corner.top).toBeGreaterThanOrEqual(8);
  });
});
