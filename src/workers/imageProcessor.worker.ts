import { applyDarkroomToRgbaAsync, isColorIdentity, type DarkroomState } from '../utils/darkroom';
import { computePHashFromGray, hammingDistance, UnionFind } from '../utils/duplicateFinder';
import { normalizeQuality, type ExportFormat } from '../utils/imageExport';
import { LONG_TASK_BUDGET_MS, yieldToMain } from '../utils/scheduler';

const DEFAULT_PHASH_DIM = 32;
const DEFAULT_HASH_SIZE = 8;

export type ImageWorkerRequest =
  | {
      id: number;
      type: 'render-darkroom-blob';
      sourceBlob: Blob;
      state: DarkroomState;
      options?: {
        maxEdge?: number;
        format?: ExportFormat;
        quality?: number;
        backgroundColor?: string;
        targetWidth?: number;
        targetHeight?: number;
      };
    }
  | {
      id: number;
      type: 'phash-blob';
      blob: Blob;
    }
  | {
      id: number;
      type: 'cluster-phash';
      hashes: ArrayBuffer[];
      threshold: number;
    }
  | {
      id: number;
      type: 'cancel';
    };

export type ImageWorkerClusterGroup = {
  indices: number[];
  maxDistance: number;
};

export type ImageWorkerResponse =
  | {
      id: number;
      ok: true;
      type: 'render-darkroom-blob';
      result: { blob: Blob; width: number; height: number };
    }
  | {
      id: number;
      ok: true;
      type: 'phash-blob';
      hashBuffer: ArrayBuffer;
    }
  | {
      id: number;
      ok: true;
      type: 'cluster-phash';
      groups: ImageWorkerClusterGroup[];
    }
  | {
      id: number;
      ok: false;
      aborted?: boolean;
      error?: string;
    };

const activeControllers = new Map<number, AbortController>();

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

async function handleRenderDarkroom(
  msg: Extract<ImageWorkerRequest, { type: 'render-darkroom-blob' }>,
  signal: AbortSignal
): Promise<{ blob: Blob; width: number; height: number }> {
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(msg.sourceBlob);
  try {
    signal.throwIfAborted();
    const { state, options } = msg;
    const crop = state.crop;
    const sx = crop ? Math.max(0, Math.round(crop.x * bitmap.width)) : 0;
    const sy = crop ? Math.max(0, Math.round(crop.y * bitmap.height)) : 0;
    const sw = crop
      ? Math.max(1, Math.min(bitmap.width - sx, Math.round(crop.width * bitmap.width)))
      : bitmap.width;
    const sh = crop
      ? Math.max(1, Math.min(bitmap.height - sy, Math.round(crop.height * bitmap.height)))
      : bitmap.height;

    let outW = options?.targetWidth ? Math.max(1, Math.round(options.targetWidth)) : sw;
    let outH = options?.targetHeight ? Math.max(1, Math.round(options.targetHeight)) : sh;

    if (options?.maxEdge && Math.max(outW, outH) > options.maxEdge) {
      const scale = options.maxEdge / Math.max(outW, outH);
      outW = Math.max(1, Math.round(outW * scale));
      outH = Math.max(1, Math.round(outH * scale));
    }

    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('無法建立 Worker 離屏畫布環境');

    const format = options?.format ?? 'image/jpeg';
    if (format === 'image/jpeg') {
      ctx.fillStyle = options?.backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, outW, outH);

    if (!isColorIdentity(state)) {
      const imageData = ctx.getImageData(0, 0, outW, outH);
      const adjusted = await applyDarkroomToRgbaAsync(imageData.data, outW, outH, state, signal);
      imageData.data.set(adjusted);
      ctx.putImageData(imageData, 0, 0);
    }

    signal.throwIfAborted();
    const quality = format === 'image/png' ? undefined : normalizeQuality(options?.quality ?? 0.92);
    const blob = await canvas.convertToBlob({ type: format, quality });
    return { blob, width: outW, height: outH };
  } finally {
    bitmap.close();
  }
}

async function handleComputePHash(blob: Blob, signal: AbortSignal): Promise<ArrayBuffer> {
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob);
  try {
    signal.throwIfAborted();
    const dim = DEFAULT_PHASH_DIM;
    const canvas = new OffscreenCanvas(dim, dim);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('無法建立 Worker 縮圖畫布環境');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, dim, dim);
    const { data } = ctx.getImageData(0, 0, dim, dim);
    const gray = new Uint8Array(dim * dim);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      // ITU-R BT.709 亮度轉換
      gray[p] = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
    const hash = computePHashFromGray(gray, dim, DEFAULT_HASH_SIZE);
    return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength) as ArrayBuffer;
  } finally {
    bitmap.close();
  }
}

async function handleClusterPHash(
  buffers: ArrayBuffer[],
  threshold: number,
  signal: AbortSignal
): Promise<ImageWorkerClusterGroup[]> {
  const n = buffers.length;
  if (n < 2) return [];
  const hashes = buffers.map((buf) => new Uint8Array(buf));
  const uf = new UnionFind(n);
  let deadline = performance.now() + LONG_TASK_BUDGET_MS;

  for (let i = 0; i < n; i++) {
    signal.throwIfAborted();
    for (let j = i + 1; j < n; j++) {
      const dist = hammingDistance(hashes[i], hashes[j]);
      if (dist <= threshold) {
        uf.union(i, j, dist);
      }
    }
    if (performance.now() >= deadline) {
      await yieldToMain();
      deadline = performance.now() + LONG_TASK_BUDGET_MS;
    }
  }

  signal.throwIfAborted();
  const bucketMap = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    let list = bucketMap.get(root);
    if (!list) {
      list = [];
      bucketMap.set(root, list);
    }
    list.push(i);
  }

  const groups: ImageWorkerClusterGroup[] = [];
  for (const [root, indices] of bucketMap.entries()) {
    if (indices.length < 2) continue;
    groups.push({ indices, maxDistance: uf.getMaxDistance(root) });
  }
  return groups;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ImageWorkerRequest>) => void) | null;
  postMessage: (message: ImageWorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<ImageWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    const ctrl = activeControllers.get(msg.id);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(msg.id);
    }
    return;
  }

  const controller = new AbortController();
  activeControllers.set(msg.id, controller);

  void (async () => {
    try {
      if (msg.type === 'render-darkroom-blob') {
        const result = await handleRenderDarkroom(msg, controller.signal);
        workerScope.postMessage({
          id: msg.id,
          ok: true,
          type: 'render-darkroom-blob',
          result,
        });
      } else if (msg.type === 'phash-blob') {
        const hashBuffer = await handleComputePHash(msg.blob, controller.signal);
        workerScope.postMessage(
          {
            id: msg.id,
            ok: true,
            type: 'phash-blob',
            hashBuffer,
          },
          [hashBuffer]
        );
      } else if (msg.type === 'cluster-phash') {
        const groups = await handleClusterPHash(msg.hashes, msg.threshold, controller.signal);
        workerScope.postMessage({
          id: msg.id,
          ok: true,
          type: 'cluster-phash',
          groups,
        });
      }
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) {
        workerScope.postMessage({ id: msg.id, ok: false, aborted: true });
      } else {
        workerScope.postMessage({
          id: msg.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      activeControllers.delete(msg.id);
    }
  })();
};
