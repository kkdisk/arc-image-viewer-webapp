/**
 * 雙圖同步比對模式純函式工具。
 */

/**
 * 取得右側對照圖（B）的預設索引：優先選取下一張，若已為尾張則選取上一張。
 */
export function getDefaultCompareSecondaryIndex(
  total: number,
  primaryIndex: number
): number {
  if (total <= 1) return 0;
  const clamped = Math.max(0, Math.min(total - 1, primaryIndex));
  if (clamped + 1 < total) return clamped + 1;
  return clamped - 1;
}

/**
 * 將捲簾滑桿位置限制於 2%–98% 之間。
 */
export function clampSplitPercent(pct: number): number {
  if (!Number.isFinite(pct)) return 50;
  return Math.max(2, Math.min(98, pct));
}

/**
 * 將比對視口縮放倍率限制於 0.2×–8× 之間。
 */
export function clampCompareZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(0.2, Math.min(8, Number(zoom.toFixed(3))));
}
