import type { ArchiveImageEntry, LoadedArchive } from '../types/archive';
import { triggerDownload } from './archiveParser';
import {
  canUseImageWorker,
  clusterPHashIndicesInWorker,
  computeImagePHashInWorker,
} from './imageWorkerClient';
import { LONG_TASK_BUDGET_MS, yieldToMain } from './scheduler';

export type DuplicateMode = 'exact' | 'similar';
export type KeepStrategy = 'keep-largest' | 'keep-first';

export interface DuplicateGroup {
  id: string;
  items: ArchiveImageEntry[];
  /** 群組內成對圖片的最大 Hamming 距離（0 代表完全一致） */
  maxDistance: number;
}

const DEFAULT_PHASH_DIM = 32;
const DEFAULT_HASH_SIZE = 8;
const SCAN_CONCURRENCY = 4;

// 預計算 32×32 DCT-II 餘弦查詢表，避免大量重複呼叫 Math.cos
const COS_TABLE_CACHE = new Map<number, Float64Array>();

function getCosTable(n: number): Float64Array {
  let table = COS_TABLE_CACHE.get(n);
  if (table) return table;
  table = new Float64Array(n * n);
  for (let k = 0; k < n; k++) {
    const rowOffset = k * n;
    for (let i = 0; i < n; i++) {
      table[rowOffset + i] = Math.cos((Math.PI * (2 * i + 1) * k) / (2 * n));
    }
  }
  COS_TABLE_CACHE.set(n, table);
  return table;
}

/**
 * 僅計算 2D DCT-II 左上 `hashSize × hashSize` 低頻區塊，降低 pHash 運算量。
 */
export function computeDct2dLowFreq(
  pixels: Float64Array,
  n: number,
  hashSize: number
): Float64Array {
  const cos = getCosTable(n);
  const hs = Math.min(hashSize, n);
  const rowBuf = new Float64Array(n * hs);

  // 第一段：列方向 1D DCT（僅計算前 hs 個水平頻率）
  for (let y = 0; y < n; y++) {
    const pixOffset = y * n;
    const outOffset = y * hs;
    for (let u = 0; u < hs; u++) {
      const cosOffset = u * n;
      let sum = 0;
      for (let x = 0; x < n; x++) {
        sum += pixels[pixOffset + x] * cos[cosOffset + x];
      }
      rowBuf[outOffset + u] = sum;
    }
  }

  // 第二段：行方向 1D DCT（僅計算前 hs 個垂直頻率）
  const out = new Float64Array(hs * hs);
  for (let v = 0; v < hs; v++) {
    const cosOffset = v * n;
    for (let u = 0; u < hs; u++) {
      let sum = 0;
      for (let y = 0; y < n; y++) {
        sum += rowBuf[y * hs + u] * cos[cosOffset + y];
      }
      out[v * hs + u] = sum;
    }
  }
  return out;
}

function computeMedian(values: Float64Array): number {
  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

/**
 * 從 `dim × dim` 灰階陣列計算 64-bit（8 bytes）感知雜湊 pHash。
 */
export function computePHashFromGray(
  gray: Uint8Array,
  dim = DEFAULT_PHASH_DIM,
  hashSize = DEFAULT_HASH_SIZE
): Uint8Array {
  const pixels = new Float64Array(dim * dim);
  const limit = Math.min(gray.length, pixels.length);
  for (let i = 0; i < limit; i++) {
    pixels[i] = gray[i];
  }

  const lowDct = computeDct2dLowFreq(pixels, dim, hashSize);
  const hs = Math.min(hashSize, dim);
  const acValues = new Float64Array(Math.max(1, hs * hs - 1));
  let acIdx = 0;
  for (let y = 0; y < hs; y++) {
    for (let x = 0; x < hs; x++) {
      if (x === 0 && y === 0) continue; // 排除 DC 分量
      acValues[acIdx++] = lowDct[y * hs + x];
    }
  }

  const median = computeMedian(acValues);
  const totalBits = hs * hs;
  const hashBytes = new Uint8Array(Math.ceil(totalBits / 8));

  let bitIdx = 0;
  for (let y = 0; y < hs; y++) {
    for (let x = 0; x < hs; x++) {
      if (lowDct[y * hs + x] > median) {
        const byteIdx = bitIdx >> 3;
        const bitPos = 7 - (bitIdx & 7);
        hashBytes[byteIdx] |= 1 << bitPos;
      }
      bitIdx += 1;
    }
  }
  return hashBytes;
}

const POPCOUNT_TABLE = (() => {
  const tbl = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let c = 0;
    let v = i;
    while (v) {
      c += v & 1;
      v >>= 1;
    }
    tbl[i] = c;
  }
  return tbl;
})();

/**
 * 計算兩組位元組陣列之間的 Hamming 距離（相異 bit 數）。
 */
export function hammingDistance(a: Uint8Array, b: Uint8Array): number {
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  let dist = 0;
  for (let i = 0; i < minLen; i++) {
    dist += POPCOUNT_TABLE[a[i] ^ b[i]];
  }
  dist += (maxLen - minLen) * 8;
  return dist;
}

/**
 * 具備路徑壓縮與按秩合併的並查集（Union-Find），同時維護群組內最大距離。
 */
export class UnionFind {
  private parent: number[];
  private rank: number[];
  private maxDist: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
    this.rank = new Array<number>(size).fill(0);
    this.maxDist = new Array<number>(size).fill(0);
  }

  public find(i: number): number {
    let root = i;
    while (root !== this.parent[root]) {
      root = this.parent[root];
    }
    let curr = i;
    while (curr !== root) {
      const next = this.parent[curr];
      this.parent[curr] = root;
      curr = next;
    }
    return root;
  }

  public union(i: number, j: number, distance: number): void {
    const ri = this.find(i);
    const rj = this.find(j);
    if (ri === rj) {
      if (distance > this.maxDist[ri]) this.maxDist[ri] = distance;
      return;
    }

    const combined = Math.max(this.maxDist[ri], this.maxDist[rj], distance);
    if (this.rank[ri] < this.rank[rj]) {
      this.parent[ri] = rj;
      this.maxDist[rj] = combined;
    } else if (this.rank[ri] > this.rank[rj]) {
      this.parent[rj] = ri;
      this.maxDist[ri] = combined;
    } else {
      this.parent[rj] = ri;
      this.rank[ri] += 1;
      this.maxDist[ri] = combined;
    }
  }

  public getMaxDistance(i: number): number {
    return this.maxDist[this.find(i)];
  }
}

/**
 * 依 pHash 與 Hamming 距離門檻進行相似圖片聚類分群。
 */
export function clusterByPHash(
  entries: Array<{ entry: ArchiveImageEntry; hash: Uint8Array }>,
  threshold: number
): DuplicateGroup[] {
  const n = entries.length;
  if (n < 2) return [];

  const uf = new UnionFind(n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dist = hammingDistance(entries[i].hash, entries[j].hash);
      if (dist <= threshold) {
        uf.union(i, j, dist);
      }
    }
  }

  const bucketMap = new Map<number, ArchiveImageEntry[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    let list = bucketMap.get(root);
    if (!list) {
      list = [];
      bucketMap.set(root, list);
    }
    list.push(entries[i].entry);
  }

  const groups: DuplicateGroup[] = [];
  let gIdx = 0;
  for (const [root, items] of bucketMap.entries()) {
    if (items.length < 2) continue;
    groups.push({
      id: `dup-group-${gIdx++}`,
      items,
      maxDistance: uf.getMaxDistance(root),
    });
  }
  return groups;
}

/**
 * 非同步版 pHash 聚類分群：在 O(N²) 比對迴圈中依 50ms 預算交還主執行緒，並支援 AbortSignal 合作式取消。
 */
export async function clusterByPHashAsync(
  entries: Array<{ entry: ArchiveImageEntry; hash: Uint8Array }>,
  threshold: number,
  signal?: AbortSignal
): Promise<DuplicateGroup[]> {
  const n = entries.length;
  if (n < 2) return [];

  const uf = new UnionFind(n);
  let deadline = performance.now() + LONG_TASK_BUDGET_MS;

  for (let i = 0; i < n; i++) {
    if (signal?.aborted) return [];
    for (let j = i + 1; j < n; j++) {
      const dist = hammingDistance(entries[i].hash, entries[j].hash);
      if (dist <= threshold) {
        uf.union(i, j, dist);
      }
    }
    if (performance.now() >= deadline) {
      await yieldToMain();
      deadline = performance.now() + LONG_TASK_BUDGET_MS;
    }
  }

  if (signal?.aborted) return [];

  const bucketMap = new Map<number, ArchiveImageEntry[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    let list = bucketMap.get(root);
    if (!list) {
      list = [];
      bucketMap.set(root, list);
    }
    list.push(entries[i].entry);
  }

  const groups: DuplicateGroup[] = [];
  let gIdx = 0;
  for (const [root, items] of bucketMap.entries()) {
    if (items.length < 2) continue;
    groups.push({
      id: `dup-group-${gIdx++}`,
      items,
      maxDistance: uf.getMaxDistance(root),
    });
  }
  return groups;
}

/**
 * 依指定保留策略計算應排除的圖片 ID 集合。
 */
export function pickExcludedIds(
  groups: DuplicateGroup[],
  strategy: KeepStrategy
): Set<string> {
  const excluded = new Set<string>();
  for (const group of groups) {
    if (group.items.length < 2) continue;
    let keeper = group.items[0];
    if (strategy === 'keep-largest') {
      for (let i = 1; i < group.items.length; i++) {
        const candidate = group.items[i];
        if (
          candidate.uncompressedSize > keeper.uncompressedSize ||
          (candidate.uncompressedSize === keeper.uncompressedSize &&
            candidate.archiveOrder < keeper.archiveOrder)
        ) {
          keeper = candidate;
        }
      }
    }
    for (const item of group.items) {
      if (item.id !== keeper.id) {
        excluded.add(item.id);
      }
    }
  }
  return excluded;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * 使用 Web Crypto API 計算精確重複偵測用 SHA-256 雜湊字串。
 */
export async function computeExactSha256(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * 計算單張圖片的 64-bit pHash；環境支援時優先交由 Web Worker 處理，否則降級主執行緒。
 */
export async function computeImagePHash(blob: Blob, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  if (canUseImageWorker()) {
    try {
      return await computeImagePHashInWorker(blob, signal);
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError') ||
        signal?.aborted
      ) {
        throw err;
      }
      // Worker 執行失敗時降級回主執行緒 Canvas
    }
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const dim = DEFAULT_PHASH_DIM;
    const canvas = document.createElement('canvas');
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('無法建立縮圖畫布環境');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, dim, dim);
    const { data } = ctx.getImageData(0, 0, dim, dim);
    const gray = new Uint8Array(dim * dim);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      // ITU-R BT.709 亮度轉換
      gray[p] = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
    return computePHashFromGray(gray, dim, DEFAULT_HASH_SIZE);
  } finally {
    bitmap.close();
  }
}

/**
 * 掃描壓縮檔內重複或相似圖片；支援合作式取消與進度回報。
 */
export async function scanArchiveDuplicates(
  images: ArchiveImageEntry[],
  mode: DuplicateMode,
  threshold: number,
  options?: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<DuplicateGroup[]> {
  const signal = options?.signal;
  const onProgress = options?.onProgress;

  if (images.length < 2) {
    onProgress?.(images.length, images.length);
    return [];
  }

  if (mode === 'exact') {
    // 先依檔案大小分組，直接略過唯一大小的檔案以大幅減少雜湊 I/O
    const sizeBuckets = new Map<number, ArchiveImageEntry[]>();
    for (const img of images) {
      const key = img.uncompressedSize;
      let list = sizeBuckets.get(key);
      if (!list) {
        list = [];
        sizeBuckets.set(key, list);
      }
      list.push(img);
    }

    const candidates: ArchiveImageEntry[] = [];
    for (const list of sizeBuckets.values()) {
      if (list.length >= 2) candidates.push(...list);
    }

    if (candidates.length < 2) {
      onProgress?.(images.length, images.length);
      return [];
    }

    const hashBuckets = new Map<string, ArchiveImageEntry[]>();
    let done = 0;
    let cursor = 0;
    onProgress?.(0, candidates.length);

    const workers = Array.from(
      { length: Math.min(SCAN_CONCURRENCY, candidates.length) },
      async () => {
        while (cursor < candidates.length) {
          if (signal?.aborted) return;
          const idx = cursor++;
          const img = candidates[idx];
          try {
            const blob = await img.loadBlob();
            if (signal?.aborted) return;
            const digest = await computeExactSha256(blob);
            let list = hashBuckets.get(digest);
            if (!list) {
              list = [];
              hashBuckets.set(digest, list);
            }
            list.push(img);
          } catch {
            // 單張讀取失敗略過，不影響整體掃描
          } finally {
            done += 1;
            onProgress?.(done, candidates.length);
          }
        }
      }
    );

    await Promise.all(workers);
    if (signal?.aborted) return [];

    const groups: DuplicateGroup[] = [];
    let gIdx = 0;
    for (const items of hashBuckets.values()) {
      if (items.length < 2) continue;
      groups.push({
        id: `exact-group-${gIdx++}`,
        items,
        maxDistance: 0,
      });
    }
    return groups;
  }

  // 感知相似（pHash）模式
  const results: Array<{ entry: ArchiveImageEntry; hash: Uint8Array }> = [];
  let done = 0;
  let cursor = 0;
  onProgress?.(0, images.length);

  const workers = Array.from(
    { length: Math.min(SCAN_CONCURRENCY, images.length) },
    async () => {
      while (cursor < images.length) {
        if (signal?.aborted) return;
        const idx = cursor++;
        const img = images[idx];
        try {
          const blob = await img.loadBlob();
          if (signal?.aborted) return;
          const hash = await computeImagePHash(blob, signal);
          results.push({ entry: img, hash });
        } catch {
          // 單張解碼失敗略過
        } finally {
          done += 1;
          onProgress?.(done, images.length);
        }
      }
    }
  );

  await Promise.all(workers);
  if (signal?.aborted) return [];

  const clampedThreshold = Math.max(0, Math.min(64, threshold));
  if (results.length >= 2 && canUseImageWorker()) {
    try {
      const rawGroups = await clusterPHashIndicesInWorker(
        results.map((r) => r.hash),
        clampedThreshold,
        signal
      );
      return rawGroups.map((g, idx) => ({
        id: `dup-group-${idx}`,
        items: g.indices.map((i) => results[i].entry),
        maxDistance: g.maxDistance,
      }));
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError') ||
        signal?.aborted
      ) {
        return [];
      }
      // Worker 聚類失敗時降級回主執行緒
    }
  }

  return clusterByPHashAsync(results, clampedThreshold, signal);
}

/**
 * 將排除指定項目後的保留圖片重新打包為新的 ZIP 下載。
 */
export async function exportDeduplicatedZip(
  archive: LoadedArchive,
  excludedIds: Set<string>,
  onProgress?: (pct: number) => void
): Promise<number> {
  const kept = archive.images.filter((img) => !excludedIds.has(img.id));
  if (kept.length === 0) return 0;

  const { default: JSZip } = await import('jszip');
  const outZip = new JSZip();
  for (let i = 0; i < kept.length; i++) {
    const img = kept[i];
    const blob = await img.loadBlob();
    outZip.file(img.path, blob);
    onProgress?.(Math.round(((i + 1) / kept.length) * 80));
  }

  const zipBlob = await outZip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (meta) => onProgress?.(80 + Math.round(meta.percent * 0.2))
  );

  const baseName = archive.name.replace(/\.(zip|cbz|rar|cbr|7z|cb7|epub|tar\.gz|tgz|tar)$/i, '');
  triggerDownload(zipBlob, `${baseName}_去重_${kept.length}張.zip`);
  return kept.length;
}
