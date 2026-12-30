import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultDarkroomState } from '../darkroom';
import {
  canUseImageWorker,
  clusterPHashIndicesInWorker,
  computeImagePHashInWorker,
  renderDarkroomInWorker,
  resetImageWorkerForTest,
} from '../imageWorkerClient';

class MockWorker {
  public static instances: MockWorker[] = [];
  public onmessage: ((ev: MessageEvent<unknown>) => void) | null = null;
  public onerror: ((ev: ErrorEvent) => void) | null = null;
  public posted: Array<{ message: Record<string, unknown>; transfer?: Transferable[] }> = [];
  public terminated = false;

  constructor(_url: URL, _opts?: WorkerOptions) {
    MockWorker.instances.push(this);
  }

  public postMessage(message: Record<string, unknown>, transfer?: Transferable[]) {
    this.posted.push({ message, transfer });
  }

  public terminate() {
    this.terminated = true;
  }

  public emitMessage(data: unknown) {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  public emitError(message: string) {
    this.onerror?.({ message } as ErrorEvent);
  }
}

afterEach(() => {
  resetImageWorkerForTest();
  MockWorker.instances = [];
  vi.unstubAllGlobals();
});

describe('imageWorkerClient Web Worker 用戶端', () => {
  it('在 Node 環境（無 Worker / OffscreenCanvas）下 canUseImageWorker 回傳 false', () => {
    expect(canUseImageWorker()).toBe(false);
  });

  it('正確派發並解析暗房渲染、pHash 與聚類請求', async () => {
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('OffscreenCanvas', class OffscreenCanvas {});
    expect(canUseImageWorker()).toBe(true);

    // 1. 暗房渲染
    const renderPromise = renderDarkroomInWorker(
      new Blob(['img'], { type: 'image/png' }),
      createDefaultDarkroomState(),
      { maxEdge: 800, format: 'image/jpeg', quality: 0.9 }
    );
    const worker = MockWorker.instances[0];
    const renderMsg = worker.posted[0].message;
    expect(renderMsg.type).toBe('render-darkroom-blob');
    const outBlob = new Blob(['out'], { type: 'image/jpeg' });
    worker.emitMessage({
      id: renderMsg.id,
      ok: true,
      type: 'render-darkroom-blob',
      result: { blob: outBlob, width: 800, height: 600 },
    });
    const rendered = await renderPromise;
    expect(rendered).toEqual({ blob: outBlob, width: 800, height: 600 });

    // 2. pHash 計算
    const phashPromise = computeImagePHashInWorker(new Blob(['img2'], { type: 'image/png' }));
    const phashMsg = worker.posted[1].message;
    expect(phashMsg.type).toBe('phash-blob');
    const rawHash = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    worker.emitMessage({
      id: phashMsg.id,
      ok: true,
      type: 'phash-blob',
      hashBuffer: rawHash.buffer,
    });
    expect(Array.from(await phashPromise)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    // 3. pHash 聚類
    const clusterPromise = clusterPHashIndicesInWorker([rawHash, rawHash], 4);
    const clusterMsg = worker.posted[2].message;
    expect(clusterMsg.type).toBe('cluster-phash');
    expect(worker.posted[2].transfer?.length).toBe(2);
    worker.emitMessage({
      id: clusterMsg.id,
      ok: true,
      type: 'cluster-phash',
      groups: [{ indices: [0, 1], maxDistance: 0 }],
    });
    expect(await clusterPromise).toEqual([{ indices: [0, 1], maxDistance: 0 }]);
  });

  it('AbortSignal 中止時會發送 cancel 訊息並以 AbortError reject', async () => {
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('OffscreenCanvas', class OffscreenCanvas {});

    const controller = new AbortController();
    const task = computeImagePHashInWorker(
      new Blob(['img'], { type: 'image/png' }),
      controller.signal
    );
    const worker = MockWorker.instances[0];
    const reqId = worker.posted[0].message.id;

    controller.abort();
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.posted[1].message).toEqual({ id: reqId, type: 'cancel' });
  });

  it('Worker 發生錯誤時會 reject 所有 pending 任務並重置單例', async () => {
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('OffscreenCanvas', class OffscreenCanvas {});

    const task1 = computeImagePHashInWorker(new Blob(['a'], { type: 'image/png' }));
    const task2 = computeImagePHashInWorker(new Blob(['b'], { type: 'image/png' }));
    const worker1 = MockWorker.instances[0];

    worker1.emitError('worker crashed');
    await expect(task1).rejects.toThrow('worker crashed');
    await expect(task2).rejects.toThrow('worker crashed');
    expect(worker1.terminated).toBe(true);

    // 後續呼叫應建立新的 Worker 實例
    const task3 = computeImagePHashInWorker(new Blob(['c'], { type: 'image/png' }));
    const worker2 = MockWorker.instances[1];
    expect(worker2).toBeDefined();
    expect(worker2).not.toBe(worker1);
    worker2.emitMessage({
      id: worker2.posted[0].message.id,
      ok: true,
      type: 'phash-blob',
      hashBuffer: new Uint8Array(8).buffer,
    });
    expect((await task3).length).toBe(8);
  });
});
