import { describe, expect, it } from 'vitest';
import {
  getSamplingImageStyle,
  nextSamplingMode,
  SHARP_FILTER_ID,
} from '../sampling';

describe('sampling 縮放取樣模式', () => {
  it('依序循環 smooth -> pixelated -> sharp -> smooth', () => {
    expect(nextSamplingMode('smooth')).toBe('pixelated');
    expect(nextSamplingMode('pixelated')).toBe('sharp');
    expect(nextSamplingMode('sharp')).toBe('smooth');
  });

  it('smooth 與 pixelated 回傳對應樣式', () => {
    expect(getSamplingImageStyle('smooth', 2)).toEqual({});
    expect(getSamplingImageStyle('pixelated', 1)).toEqual({ imageRendering: 'pixelated' });
    expect(getSamplingImageStyle('pixelated', 3)).toEqual({ imageRendering: 'pixelated' });
  });

  it('sharp 僅於倍率 > 1.05 時啟用 SVG 銳化濾鏡', () => {
    expect(getSamplingImageStyle('sharp', 0.8)).toEqual({});
    expect(getSamplingImageStyle('sharp', 1.0)).toEqual({});
    expect(getSamplingImageStyle('sharp', 1.05)).toEqual({});
    expect(getSamplingImageStyle('sharp', 1.2)).toEqual({
      filter: `url(#${SHARP_FILTER_ID})`,
    });
  });
});
