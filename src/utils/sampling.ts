import type { CSSProperties } from 'react';
import type { ZoomSamplingMode } from '../types/archive';

export const SHARP_FILTER_ID = 'arcview-sharp-filter';

export const ZOOM_SAMPLING_ORDER: ZoomSamplingMode[] = ['smooth', 'pixelated', 'sharp'];

export const ZOOM_SAMPLING_LABELS: Record<ZoomSamplingMode, string> = {
  smooth: '平滑',
  pixelated: '像素',
  sharp: '銳利',
};

/**
 * 依序循環切換縮放取樣模式：平滑 → 像素 → 銳利 → 平滑。
 */
export function nextSamplingMode(current: ZoomSamplingMode): ZoomSamplingMode {
  const idx = ZOOM_SAMPLING_ORDER.indexOf(current);
  return ZOOM_SAMPLING_ORDER[(idx + 1) % ZOOM_SAMPLING_ORDER.length];
}

/**
 * 產生對應取樣模式的影像 CSS 樣式。
 * 「銳利」僅於實際放大超過 1.05× 時套用 SVG 銳化濾鏡，避免未放大或縮小時過度銳化產生雜訊。
 */
export function getSamplingImageStyle(
  mode: ZoomSamplingMode,
  effectiveZoomRatio = 1
): CSSProperties {
  if (mode === 'pixelated') {
    return { imageRendering: 'pixelated' };
  }
  if (mode === 'sharp' && effectiveZoomRatio > 1.05) {
    return { filter: `url(#${SHARP_FILTER_ID})` };
  }
  return {};
}
