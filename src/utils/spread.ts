/**
 * 雙頁漫畫／畫冊跨頁配對與翻頁純函式模組。
 * 統一供 SpreadViewer 與 App 鍵盤快捷鍵共用，避免兩邊翻頁邏輯不一致。
 */

/**
 * 計算給定索引所屬的跨頁配對 [firstIdx, secondIdx | null]。
 * 當 coverOffset 為 true 時，第 0 頁視為獨立封面單頁，後續自 1 開始成對 (1-2, 3-4, ...)。
 */
export function computeSpreadPair(
  total: number,
  currentIndex: number,
  coverOffset: boolean
): [number, number | null] {
  if (total <= 0) return [0, null];
  const idx = Math.max(0, Math.min(total - 1, currentIndex));

  if (coverOffset && idx === 0) return [0, null];

  let start = idx;
  if (coverOffset) {
    start = idx % 2 === 1 ? idx : Math.max(1, idx - 1);
  } else {
    start = idx % 2 === 0 ? idx : idx - 1;
  }

  const second = start + 1 < total ? start + 1 : null;
  return [start, second];
}

/**
 * 取得上一組跨頁的起始索引（抵達首頁時停留於 0，不環狀跳轉）。
 */
export function getPrevSpreadIndex(
  total: number,
  currentIndex: number,
  coverOffset: boolean
): number {
  if (total <= 0) return 0;
  const [firstIdx] = computeSpreadPair(total, currentIndex, coverOffset);
  if (firstIdx === 0) return 0;
  if (coverOffset && firstIdx === 1) return 0;
  return Math.max(0, firstIdx - 2);
}

/**
 * 取得下一組跨頁的起始索引（抵達尾頁時停留於最後一組，不環狀跳轉）。
 */
export function getNextSpreadIndex(
  total: number,
  currentIndex: number,
  coverOffset: boolean
): number {
  if (total <= 0) return 0;
  const [firstIdx, secondIdx] = computeSpreadPair(total, currentIndex, coverOffset);
  if (secondIdx === null) {
    return firstIdx + 1 < total ? firstIdx + 1 : firstIdx;
  }
  return secondIdx + 1 < total ? secondIdx + 1 : firstIdx;
}
