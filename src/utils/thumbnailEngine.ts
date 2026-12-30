import type { ArchiveImageEntry } from '../types/archive';

const MAX_THUMB_EDGE = 240;
const THUMB_CONCURRENCY = 4;
const MAX_FULL_CACHE = 24;

type ThumbListener = (id: string, url: string) => void;
type EntryThumbListener = (url: string) => void;

/**
 * 壓縮檔圖片的高速縮圖與原圖快取引擎。
 * - 原圖快取具備 LRU 淘汰上限，並支援保護目前畫面正在顯示的項目，避免大型壓縮檔造成 OOM。
 * - 縮圖透過具備優先權與併發上限的佇列背景產生，並提供 O(1) 單筆訂閱機制。
 * - 已關閉的壓縮檔會標記 revokedPrefixes，確保進行中的非同步任務結束時立即釋放 ObjectURL。
 */
export class ArchiveImageCache {
  private fullUrls = new Map<string, string>();
  private fullPending = new Map<string, Promise<string>>();
  private protectedFullIds = new Set<string>();

  private thumbUrls = new Map<string, string>();
  private thumbPending = new Map<string, Promise<string>>();

  private queue: Array<{
    entry: ArchiveImageEntry;
    resolve: (url: string) => void;
    reject: (err: unknown) => void;
    priority: boolean;
  }> = [];
  private activeWorkers = 0;
  private listeners = new Set<ThumbListener>();
  private thumbEntryListeners = new Map<string, Set<EntryThumbListener>>();
  private revokedPrefixes = new Set<string>();

  private isRevoked(id: string): boolean {
    for (const prefix of this.revokedPrefixes) {
      if (id.startsWith(prefix)) return true;
    }
    return false;
  }

  public setProtectedFullIds(ids: string[]): void {
    this.protectedFullIds = new Set(ids);
  }

  private evictFullIfNeeded(): void {
    if (this.fullUrls.size <= MAX_FULL_CACHE) return;
    // Map 保留插入順序，前段即為最久未使用（LRU）
    const keys = Array.from(this.fullUrls.keys());
    for (const key of keys) {
      if (this.fullUrls.size <= MAX_FULL_CACHE) break;
      if (this.protectedFullIds.has(key)) continue;
      const url = this.fullUrls.get(key);
      if (url) {
        URL.revokeObjectURL(url);
      }
      this.fullUrls.delete(key);
    }
  }

  public subscribeThumb(listener: ThumbListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeThumbById(id: string, listener: EntryThumbListener): () => void {
    let set = this.thumbEntryListeners.get(id);
    if (!set) {
      set = new Set();
      this.thumbEntryListeners.set(id, set);
    }
    set.add(listener);
    return () => {
      const current = this.thumbEntryListeners.get(id);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.thumbEntryListeners.delete(id);
      }
    };
  }

  public getCachedFullUrl(id: string): string | undefined {
    const existing = this.fullUrls.get(id);
    if (existing !== undefined) {
      // 命中快取時移至尾端（更新為 MRU）
      this.fullUrls.delete(id);
      this.fullUrls.set(id, existing);
    }
    return existing;
  }

  public getCachedThumbUrl(id: string): string | undefined {
    return this.thumbUrls.get(id);
  }

  public async getFullUrl(entry: ArchiveImageEntry): Promise<string> {
    const existing = this.getCachedFullUrl(entry.id);
    if (existing) return existing;

    const pending = this.fullPending.get(entry.id);
    if (pending) return pending;

    const task = (async () => {
      const blob = await entry.loadBlob();
      const url = URL.createObjectURL(blob);
      if (this.isRevoked(entry.id)) {
        URL.revokeObjectURL(url);
        throw new Error('壓縮檔已關閉，已取消載入影像');
      }
      this.fullUrls.set(entry.id, url);
      this.evictFullIfNeeded();
      return url;
    })();

    this.fullPending.set(entry.id, task);
    try {
      return await task;
    } finally {
      this.fullPending.delete(entry.id);
    }
  }

  public getThumbUrl(entry: ArchiveImageEntry, priority = false): Promise<string> {
    const existing = this.thumbUrls.get(entry.id);
    if (existing) return Promise.resolve(existing);

    const pending = this.thumbPending.get(entry.id);
    if (pending) return pending;

    const promise = new Promise<string>((resolve, reject) => {
      const item = { entry, resolve, reject, priority };
      if (priority) {
        this.queue.unshift(item);
      } else {
        this.queue.push(item);
      }
      this.drainQueue();
    });

    this.thumbPending.set(entry.id, promise);
    promise.finally(() => {
      this.thumbPending.delete(entry.id);
    });
    return promise;
  }

  /**
   * Proactively warm up sidebar thumbnails for an entire archive in the background
   * using controlled concurrency so the UI stays 60fps responsive.
   */
  public pregenerateThumbnails(entries: ArchiveImageEntry[], maxBatch = 200): void {
    const slice = entries.slice(0, maxBatch);
    for (const entry of slice) {
      if (!this.thumbUrls.has(entry.id) && !this.thumbPending.has(entry.id)) {
        void this.getThumbUrl(entry, false).catch(() => {
          // Individual corrupt image should not halt batch
        });
      }
    }
  }

  public prefetchFull(entries: ArchiveImageEntry[]): void {
    for (const entry of entries) {
      if (!this.fullUrls.has(entry.id) && !this.fullPending.has(entry.id)) {
        void this.getFullUrl(entry).catch(() => {
          // ignore prefetch errors
        });
      }
    }
  }

  private drainQueue(): void {
    while (this.activeWorkers < THUMB_CONCURRENCY && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      this.activeWorkers += 1;

      this.generateThumbnailUrl(job.entry)
        .then((url) => {
          if (this.isRevoked(job.entry.id)) {
            URL.revokeObjectURL(url);
            job.reject(new Error('壓縮檔已關閉，已取消縮圖產生'));
            return;
          }
          this.thumbUrls.set(job.entry.id, url);
          const entryListeners = this.thumbEntryListeners.get(job.entry.id);
          if (entryListeners) {
            entryListeners.forEach((fn) => fn(url));
          }
          this.listeners.forEach((fn) => fn(job.entry.id, url));
          job.resolve(url);
        })
        .catch((err) => {
          job.reject(err);
        })
        .finally(() => {
          this.activeWorkers -= 1;
          this.drainQueue();
        });
    }
  }

  private async generateThumbnailUrl(entry: ArchiveImageEntry): Promise<string> {
    const blob = await entry.loadBlob();

    // SVG and animated GIFs or tiny files (<45KB) can use direct ObjectURL directly
    if (
      entry.mimeType === 'image/svg+xml' ||
      entry.mimeType === 'image/x-icon' ||
      blob.size < 45 * 1024
    ) {
      return URL.createObjectURL(blob);
    }

    try {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, MAX_THUMB_EDGE / Math.max(bitmap.width, bitmap.height));
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));

      let thumbBlob: Blob | null = null;
      if (typeof OffscreenCanvas !== 'undefined') {
        const off = new OffscreenCanvas(targetW, targetH);
        const ctx = off.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, targetW, targetH);
          thumbBlob = await off.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
        }
      }

      if (!thumbBlob) {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, targetW, targetH);
          thumbBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.78)
          );
        }
      }

      bitmap.close();
      if (thumbBlob) {
        return URL.createObjectURL(thumbBlob);
      }
    } catch {
      // Fallback to original blob URL if createImageBitmap isn't supported for this format
    }

    return URL.createObjectURL(blob);
  }

  public revokeArchive(archiveIdPrefix: string): void {
    this.revokedPrefixes.add(archiveIdPrefix);
    for (const [id, url] of this.fullUrls.entries()) {
      if (id.startsWith(archiveIdPrefix)) {
        URL.revokeObjectURL(url);
        this.fullUrls.delete(id);
      }
    }
    for (const [id, url] of this.thumbUrls.entries()) {
      if (id.startsWith(archiveIdPrefix)) {
        URL.revokeObjectURL(url);
        this.thumbUrls.delete(id);
      }
    }
    for (const id of Array.from(this.thumbEntryListeners.keys())) {
      if (id.startsWith(archiveIdPrefix)) {
        this.thumbEntryListeners.delete(id);
      }
    }
    for (const id of Array.from(this.protectedFullIds)) {
      if (id.startsWith(archiveIdPrefix)) {
        this.protectedFullIds.delete(id);
      }
    }
    this.queue = this.queue.filter((j) => !j.entry.id.startsWith(archiveIdPrefix));
  }

  public disposeAll(): void {
    this.fullUrls.forEach((url) => URL.revokeObjectURL(url));
    this.thumbUrls.forEach((url) => URL.revokeObjectURL(url));
    this.fullUrls.clear();
    this.thumbUrls.clear();
    this.fullPending.clear();
    this.thumbPending.clear();
    this.thumbEntryListeners.clear();
    this.protectedFullIds.clear();
    this.revokedPrefixes.clear();
    this.queue = [];
  }
}
