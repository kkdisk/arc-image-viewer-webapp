import { describe, expect, it } from 'vitest';
import {
  computeSpreadPair,
  getNextSpreadIndex,
  getPrevSpreadIndex,
} from '../spread';

describe('spread 雙頁配對與翻頁邏輯', () => {
  it('空清單時回傳安全預設值', () => {
    expect(computeSpreadPair(0, 0, true)).toEqual([0, null]);
    expect(computeSpreadPair(0, 3, false)).toEqual([0, null]);
    expect(getPrevSpreadIndex(0, 2, true)).toBe(0);
    expect(getNextSpreadIndex(0, 2, true)).toBe(0);
  });

  it('開啟首頁單頁（coverOffset = true）時正確配對奇偶頁', () => {
    expect(computeSpreadPair(5, 0, true)).toEqual([0, null]);
    expect(computeSpreadPair(5, 1, true)).toEqual([1, 2]);
    expect(computeSpreadPair(5, 2, true)).toEqual([1, 2]);
    expect(computeSpreadPair(5, 3, true)).toEqual([3, 4]);
    expect(computeSpreadPair(6, 5, true)).toEqual([5, null]);
  });

  it('關閉首頁單頁（coverOffset = false）時由 0 開始兩兩成對', () => {
    expect(computeSpreadPair(5, 0, false)).toEqual([0, 1]);
    expect(computeSpreadPair(5, 1, false)).toEqual([0, 1]);
    expect(computeSpreadPair(5, 2, false)).toEqual([2, 3]);
    expect(computeSpreadPair(5, 4, false)).toEqual([4, null]);
  });

  it('超出範圍的索引會先 clamp 至有效邊界', () => {
    expect(computeSpreadPair(4, -5, true)).toEqual([0, null]);
    expect(computeSpreadPair(4, 99, true)).toEqual([3, null]);
    expect(computeSpreadPair(4, 99, false)).toEqual([2, 3]);
  });

  it('getNextSpreadIndex 與 getPrevSpreadIndex 在邊界停止且不環狀跳轉', () => {
    // coverOffset = true, total = 5: [0], [1,2], [3,4]
    expect(getNextSpreadIndex(5, 0, true)).toBe(1);
    expect(getNextSpreadIndex(5, 1, true)).toBe(3);
    expect(getNextSpreadIndex(5, 3, true)).toBe(3);
    expect(getPrevSpreadIndex(5, 0, true)).toBe(0);
    expect(getPrevSpreadIndex(5, 1, true)).toBe(0);
    expect(getPrevSpreadIndex(5, 3, true)).toBe(1);

    // coverOffset = false, total = 4: [0,1], [2,3]
    expect(getNextSpreadIndex(4, 0, false)).toBe(2);
    expect(getNextSpreadIndex(4, 2, false)).toBe(2);
    expect(getPrevSpreadIndex(4, 2, false)).toBe(0);
    expect(getPrevSpreadIndex(4, 0, false)).toBe(0);
  });
});
