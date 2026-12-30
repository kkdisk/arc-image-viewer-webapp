import type { DarkroomState } from './darkroom';
import type { ExportFormat } from './imageExport';
import type {
  ImageWorkerClusterGroup,
  ImageWorkerRequest,
  ImageWorkerResponse,
} from '../workers/imageProcessor.worker';

interface PendingTask {
  resolve: (msg: ImageWorkerResponse) => void;
  reject: (err: unknown) => void;
  cleanup?: () => void;
}

let workerInstance: Worker | null = null;
let nextRequestId = 1;
const pendingTasks = new Map<number, PendingTask>();

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Aborted', 'AbortError');
  }
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

/**
 * 判斷目前執行環境是否支援 Web Worker 搭配 OffscreenCanvas 離屏影像運算。
 */
export function canUseImageWorker(): boolean {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

function failAllPending(reason: Error): void {
  for (const [, task] of pendingTasks) {
    task.cleanup?.();
    task.reject(reason);
  }
  pendingTasks.clear();
}

function ensureWorker(): Worker {
  if (workerInstance) return workerInstance;

  const worker = new Worker(
    new URL('../workers/imageProcessor.worker.ts', import.meta.url),
    { type: 'module' }
  );

  worker.onmessage = (event: MessageEvent<ImageWorkerResponse>) => {
    const data = event.data;
    const task = pendingTasks.get(data.id);
    if (!task) return;
    pendingTasks.delete(data.id);
    task.cleanup?.();

    if (data.ok) {
      task.resolve(data);
    } else if (data.aborted) {
      task.reject(createAbortError());
    } else {
      task.reject(new Error(data.error || 'Worker 影像處理失敗'));
    }
  };

  worker.onerror = (event: ErrorEvent) => {
    const message = event.message || '影像處理 Worker 發生非預期錯誤';
    workerInstance = null;
    worker.terminate();
    failAllPending(new Error(message));
  };

  workerInstance = worker;
  return worker;
}

function dispatchWorkerTask(
  buildPayload: (id: number) => { message: ImageWorkerRequest; transfer?: Transferable[] },
  signal?: AbortSignal
): Promise<ImageWorkerResponse> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  let worker: Worker;
  try {
    worker = ensureWorker();
  } catch (err) {
    return Promise.reject(err);
  }

  const id = nextRequestId++;
  return new Promise<ImageWorkerResponse>((resolve, reject) => {
    const onAbort = () => {
      const task = pendingTasks.get(id);
      if (!task) return;
      pendingTasks.delete(id);
      task.cleanup?.();
      try {
        worker.postMessage({ id, type: 'cancel' } satisfies ImageWorkerRequest);
      } catch {
        // Worker 可能已關閉，忽略取消訊號傳送失敗
      }
      reject(createAbortError());
    };

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    pendingTasks.set(id, { resolve, reject, cleanup });
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const { message, transfer } = buildPayload(id);
      if (transfer && transfer.length > 0) {
        worker.postMessage(message, transfer);
      } else {
        worker.postMessage(message);
      }
    } catch (err) {
      pendingTasks.delete(id);
      cleanup();
      reject(err);
    }
  });
}

/**
 * 於背景 Web Worker 執行暗房渲染與編碼，避免阻塞主執行緒 UI 操作。
 */
export async function renderDarkroomInWorker(
  sourceBlob: Blob,
  state: DarkroomState,
  options?: {
    maxEdge?: number;
    format?: ExportFormat;
    quality?: number;
    backgroundColor?: string;
    targetWidth?: number;
    targetHeight?: number;
    signal?: AbortSignal;
  }
): Promise<{ blob: Blob; width: number; height: number }> {
  const { signal, ...restOptions } = options ?? {};
  const res = await dispatchWorkerTask(
    (id) => ({
      message: {
        id,
        type: 'render-darkroom-blob',
        sourceBlob,
        state,
        options: restOptions,
      },
    }),
    signal
  );

  if (!res.ok || res.type !== 'render-darkroom-blob') {
    throw new Error('Worker 回傳的暗房渲染格式不正確');
  }
  return res.result;
}

/**
 * 於背景 Web Worker 計算單張圖片的 64-bit pHash。
 */
export async function computeImagePHashInWorker(
  blob: Blob,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const res = await dispatchWorkerTask(
    (id) => ({
      message: { id, type: 'phash-blob', blob },
    }),
    signal
  );

  if (!res.ok || res.type !== 'phash-blob') {
    throw new Error('Worker 回傳的 pHash 格式不正確');
  }
  return new Uint8Array(res.hashBuffer);
}

/**
 * 於背景 Web Worker 執行 pHash 相似度 Union-Find 聚類，回傳群組索引與最大距離。
 */
export async function clusterPHashIndicesInWorker(
  hashes: Uint8Array[],
  threshold: number,
  signal?: AbortSignal
): Promise<ImageWorkerClusterGroup[]> {
  const buffers = hashes.map((h) => h.buffer.slice(h.byteOffset, h.byteOffset + h.byteLength) as ArrayBuffer);
  const res = await dispatchWorkerTask(
    (id) => ({
      message: { id, type: 'cluster-phash', hashes: buffers, threshold },
      transfer: buffers,
    }),
    signal
  );

  if (!res.ok || res.type !== 'cluster-phash') {
    throw new Error('Worker 回傳的聚類結果格式不正確');
  }
  return res.groups;
}

/**
 * 供單元測試重置 Worker 單例與待處理任務佇列。
 */
export function resetImageWorkerForTest(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  pendingTasks.clear();
  nextRequestId = 1;
}
