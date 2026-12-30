import { describe, expect, it } from 'vitest';
import type { ArchiveImageEntry } from '../../types/archive';
import {
  clusterByPHash,
  clusterByPHashAsync,
  computePHashFromGray,
  hammingDistance,
  pickExcludedIds,
  UnionFind,
} from '../duplicateFinder';

function makeImg(id: string, size: number, order: number): ArchiveImageEntry {
  return {
    id,
    name: `${id}.jpg`,
    path: `${id}.jpg`,
    folder: '',
    ext: 'JPG',
    mimeType: 'image/jpeg',
    archiveOrder: order,
    uncompressedSize: size,
    compressedSize: size,
    lastModified: null,
    loadBlob: async () => new Blob(),
  };
}

describe('duplicateFinder 查重與聚類演算法', () => {
  it('computePHashFromGray 對相同圖產生 0 距離，對反相/差異圖產生非零距離', () => {
    const dim = 32;
    const gradA = new Uint8Array(dim * dim);
    const gradB = new Uint8Array(dim * dim);
    for (let y = 0; y < dim; y++) {
      for (let x = 0; x < dim; x++) {
        gradA[y * dim + x] = Math.round(((x + y) / (dim * 2)) * 255);
        gradB[y * dim + x] = 255 - gradA[y * dim + x];
      }
    }

    const hashA1 = computePHashFromGray(gradA, dim, 8);
    const hashA2 = computePHashFromGray(gradA, dim, 8);
    const hashB = computePHashFromGray(gradB, dim, 8);

    expect(hashA1).toHaveLength(8);
    expect(hammingDistance(hashA1, hashA2)).toBe(0);
    expect(hammingDistance(hashA1, hashB)).toBeGreaterThan(10);
  });

  it('hammingDistance 支援不同長度位元組陣列', () => {
    expect(hammingDistance(new Uint8Array([0b10101010]), new Uint8Array([0b10101011]))).toBe(1);
    expect(hammingDistance(new Uint8Array([0]), new Uint8Array([0, 0]))).toBe(8);
  });

  it('UnionFind 正確合併集合與維護最大距離', () => {
    const uf = new UnionFind(4);
    uf.union(0, 1, 2);
    uf.union(1, 2, 5);
    expect(uf.find(0)).toBe(uf.find(2));
    expect(uf.find(0)).not.toBe(uf.find(3));
    expect(uf.getMaxDistance(0)).toBe(5);
  });

  it('clusterByPHash 與 pickExcludedIds（保留最大檔／保留首張）', () => {
    const e1 = makeImg('small', 1000, 0);
    const e2 = makeImg('large', 5000, 1);
    const e3 = makeImg('unique', 2000, 2);

    const groups = clusterByPHash(
      [
        { entry: e1, hash: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]) },
        { entry: e2, hash: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0b00000011]) },
        { entry: e3, hash: new Uint8Array([0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0]) },
      ],
      4
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].maxDistance).toBe(2);
    expect(groups[0].items.map((i) => i.id)).toEqual(['small', 'large']);

    expect(Array.from(pickExcludedIds(groups, 'keep-largest'))).toEqual(['small']);
    expect(Array.from(pickExcludedIds(groups, 'keep-first'))).toEqual(['large']);
  });

  it('clusterByPHashAsync 與同步版結果一致並支援 AbortSignal 取消', async () => {
    const items = [
      { entry: makeImg('a', 100, 0), hash: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0]) },
      { entry: makeImg('b', 200, 1), hash: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0b00000001]) },
      { entry: makeImg('c', 300, 2), hash: new Uint8Array([0xff, 0xff, 0, 0, 0, 0, 0, 0]) },
    ];
    const syncRes = clusterByPHash(items, 4);
    const asyncRes = await clusterByPHashAsync(items, 4);
    expect(asyncRes.map((g) => g.items.map((i) => i.id))).toEqual(
      syncRes.map((g) => g.items.map((i) => i.id))
    );

    const controller = new AbortController();
    controller.abort();
    const cancelled = await clusterByPHashAsync(items, 4, controller.signal);
    expect(cancelled).toEqual([]);
  });
});
