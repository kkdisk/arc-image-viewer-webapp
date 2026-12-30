import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArchiveImageCache } from '../thumbnailEngine';
import type { ArchiveImageEntry } from '../../types/archive';

function createEntry(
  id: string,
  loader?: () => Promise<Blob>
): ArchiveImageEntry {
  return {
    id,
    name: `${id}.jpg`,
    path: `${id}.jpg`,
    folder: '',
    ext: 'JPG',
    mimeType: 'image/jpeg',
    archiveOrder: 0,
    uncompressedSize: 100,
    compressedSize: 100,
    lastModified: null,
    loadBlob: loader ?? (async () => new Blob([id], { type: 'image/jpeg' })),
  };
}

describe('ArchiveImageCache LRU 與防洩漏機制', () => {
  let nextUrlId = 1;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];

  beforeEach(() => {
    nextUrlId = 1;
    createdUrls.length = 0;
    revokedUrls.length = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:mock-${nextUrlId++}`;
      createdUrls.push(url);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
      revokedUrls.push(url);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('超過 LRU 上限（24 張）時自動淘汰並釋放最舊的原圖 URL', async () => {
    const cache = new ArchiveImageCache();
    const entries = Array.from({ length: 26 }, (_, i) => createEntry(`arc1-img-${i}`));

    for (const entry of entries) {
      await cache.getFullUrl(entry);
    }

    expect(revokedUrls).toHaveLength(2);
    expect(cache.getCachedFullUrl('arc1-img-0')).toBeUndefined();
    expect(cache.getCachedFullUrl('arc1-img-1')).toBeUndefined();
    expect(cache.getCachedFullUrl('arc1-img-25')).toBeDefined();
  });

  it('受保護的圖片 ID 不會被 LRU 淘汰', async () => {
    const cache = new ArchiveImageCache();
    cache.setProtectedFullIds(['arc1-img-0']);

    const entries = Array.from({ length: 26 }, (_, i) => createEntry(`arc1-img-${i}`));
    for (const entry of entries) {
      await cache.getFullUrl(entry);
    }

    // arc1-img-0 受到保護，因此淘汰的是 arc1-img-1 與 arc1-img-2
    expect(cache.getCachedFullUrl('arc1-img-0')).toBeDefined();
    expect(cache.getCachedFullUrl('arc1-img-1')).toBeUndefined();
    expect(cache.getCachedFullUrl('arc1-img-2')).toBeUndefined();
  });

  it('subscribeThumbById 僅通知對應圖片的訂閱者', async () => {
    const cache = new ArchiveImageCache();
    const entryA = createEntry('arc1-img-a');
    const entryB = createEntry('arc1-img-b');

    const listenerA = vi.fn();
    const listenerB = vi.fn();
    cache.subscribeThumbById(entryA.id, listenerA);
    cache.subscribeThumbById(entryB.id, listenerB);

    await cache.getThumbUrl(entryA);

    expect(listenerA).toHaveBeenCalledTimes(1);
    expect(listenerB).not.toHaveBeenCalled();
  });

  it('關閉壓縮檔後，仍在進行中的非同步讀取完成時會立即 revoke 並丟棄結果', async () => {
    const cache = new ArchiveImageCache();
    let resolveBlob!: (blob: Blob) => void;
    const slowEntry = createEntry(
      'arc-slow-img-0',
      () => new Promise<Blob>((resolve) => { resolveBlob = resolve; })
    );

    const pending = cache.getFullUrl(slowEntry);
    // 模擬使用者在圖片解碼完成前就關閉壓縮檔
    cache.revokeArchive('arc-slow');
    resolveBlob(new Blob(['late'], { type: 'image/jpeg' }));

    await expect(pending).rejects.toThrow('壓縮檔已關閉');
    expect(revokedUrls).toHaveLength(1);
    expect(cache.getCachedFullUrl('arc-slow-img-0')).toBeUndefined();
  });
});
