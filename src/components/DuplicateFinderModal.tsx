import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CopyCheck,
  LocateFixed,
  Play,
  Square,
  Star,
  X,
} from 'lucide-react';
import type { ArchiveImageEntry, LoadedArchive } from '../types/archive';
import { formatBytes } from '../utils/archiveParser';
import {
  exportDeduplicatedZip,
  pickExcludedIds,
  scanArchiveDuplicates,
  type DuplicateGroup,
  type DuplicateMode,
} from '../utils/duplicateFinder';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface DuplicateFinderModalProps {
  archive: LoadedArchive;
  cache: ArchiveImageCache;
  onLocateImage: (entry: ArchiveImageEntry) => void;
  onAddKeptToStarred: (keptIds: string[]) => void;
  onToast: (message: string, isError?: boolean) => void;
  onClose: () => void;
}

const DupThumb: React.FC<{ entry: ArchiveImageEntry; cache: ArchiveImageCache }> = ({
  entry,
  cache,
}) => {
  const [url, setUrl] = useState<string | null>(() => cache.getCachedThumbUrl(entry.id) ?? null);
  useEffect(() => {
    const cached = cache.getCachedThumbUrl(entry.id);
    if (cached) {
      setUrl(cached);
      return;
    }
    let cancelled = false;
    cache
      .getThumbUrl(entry, true)
      .then((u) => {
        if (!cancelled) setUrl(u);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [entry, cache]);

  if (!url) {
    return <div className="h-12 w-12 shrink-0 animate-pulse rounded bg-[#E4E4E0] dark:bg-[#1E1E26]" />;
  }
  return (
    <img
      src={url}
      alt={entry.name}
      className="h-12 w-12 shrink-0 rounded object-cover bg-[#18181F]"
    />
  );
};

export const DuplicateFinderModal: React.FC<DuplicateFinderModalProps> = ({
  archive,
  cache,
  onLocateImage,
  onAddKeptToStarred,
  onToast,
  onClose,
}) => {
  const [mode, setMode] = useState<DuplicateMode>('similar');
  const [threshold, setThreshold] = useState(6);
  const [isScanning, setIsScanning] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());
  const [isExporting, setIsExporting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        e.preventDefault();
        abortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      abortRef.current?.abort();
    };
  }, [isExporting, onClose]);

  const savedBytes = useMemo(() => {
    let total = 0;
    for (const img of archive.images) {
      if (excludedIds.has(img.id)) {
        total += img.uncompressedSize;
      }
    }
    return total;
  }, [archive.images, excludedIds]);

  const keptCount = archive.images.length - excludedIds.size;

  const handleStartScan = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsScanning(true);
    setHasScanned(false);
    setProgress({ done: 0, total: archive.images.length });
    setGroups([]);
    setExcludedIds(new Set());

    try {
      const result = await scanArchiveDuplicates(archive.images, mode, threshold, {
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      if (controller.signal.aborted) return;
      setGroups(result);
      setExcludedIds(pickExcludedIds(result, 'keep-largest'));
      setHasScanned(true);
    } catch (err) {
      if (!controller.signal.aborted) {
        onToast(err instanceof Error ? err.message : '掃描重複圖片失敗', true);
      }
    } finally {
      if (abortRef.current === controller) {
        setIsScanning(false);
      }
    }
  };

  const handleCancelScan = () => {
    abortRef.current?.abort();
    setIsScanning(false);
  };

  const toggleExclude = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportDedup = async () => {
    if (keptCount === 0) return;
    setIsExporting(true);
    try {
      const count = await exportDeduplicatedZip(archive, excludedIds);
      onToast(`已匯出去重 ZIP，保留 ${count} 張圖片`);
    } catch {
      onToast('匯出去重 ZIP 失敗', true);
    } finally {
      setIsExporting(false);
    }
  };

  const handleKeepToStarred = () => {
    const keptIds = archive.images
      .filter((img) => !excludedIds.has(img.id))
      .map((img) => img.id);
    onAddKeptToStarred(keptIds);
    onToast(`已將保留的 ${keptIds.length} 張圖片加入精選`);
  };

  const progressPct =
    progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <div
      onClick={() => {
        if (!isExporting) {
          abortRef.current?.abort();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dup-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#E2E2DC] bg-white shadow-2xl dark:border-[#262630] dark:bg-[#141419]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E2DC] px-5 py-4 dark:border-[#22222A]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E5A93B]/15 text-[#B87A14] dark:text-[#E5A93B]">
              <CopyCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="dup-modal-title"
                className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]"
              >
                壓縮檔重複／相似圖片檢查
              </h2>
              <p className="truncate text-xs text-[#71717A] dark:text-[#8E8E98]">
                {archive.name}（共 {archive.images.length} 張）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            disabled={isExporting}
            aria-label="關閉查重視窗"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#71717A] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scan Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E2DC] bg-[#F7F7F4] px-5 py-3 text-xs dark:border-[#22222A] dark:bg-[#111115]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-0.5 rounded-md bg-[#E8E8E2] p-0.5 dark:bg-[#1D1D25]">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => setMode('similar')}
                className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                  mode === 'similar'
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-white'
                    : 'text-[#52525B] dark:text-[#9898A3]'
                }`}
              >
                感知相似 (pHash)
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => setMode('exact')}
                className={`rounded px-2.5 py-1 transition-colors cursor-pointer ${
                  mode === 'exact'
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-white'
                    : 'text-[#52525B] dark:text-[#9898A3]'
                }`}
              >
                完全相同 (SHA-256)
              </button>
            </div>

            {mode === 'similar' && (
              <label className="flex items-center gap-2">
                <span className="text-[#71717A] dark:text-[#8E8E98]">門檻</span>
                <input
                  type="range"
                  min={0}
                  max={16}
                  step={1}
                  disabled={isScanning}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  aria-label="Hamming 距離門檻"
                  className="w-24 accent-[#E5A93B] cursor-pointer"
                />
                <span className="w-5 font-mono text-[#141417] dark:text-[#F4F4F6]">
                  {threshold}
                </span>
              </label>
            )}
          </div>

          {isScanning ? (
            <button
              type="button"
              onClick={handleCancelScan}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 font-medium text-red-600 dark:text-red-400 cursor-pointer"
            >
              <Square className="h-3 w-3 fill-current" />
              取消掃描
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStartScan()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#141417] px-3.5 font-medium text-white hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] cursor-pointer"
            >
              <Play className="h-3 w-3 fill-current" />
              開始掃描
            </button>
          )}
        </div>

        {/* Progress Bar */}
        {isScanning && (
          <div className="border-b border-[#E2E2DC] px-5 py-2.5 text-xs dark:border-[#22222A]">
            <div className="flex items-center justify-between font-mono text-[11px] text-[#71717A] dark:text-[#8E8E98]">
              <span>正在分析圖片雜湊…</span>
              <span>
                {progress.done} / {progress.total} ({progressPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E4E0] dark:bg-[#1F1F27]">
              <div
                className="h-full bg-[#E5A93B] transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Strategy & Summary Strip */}
        {hasScanned && groups.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E2DC] px-5 py-2 text-xs dark:border-[#22222A]">
            <span className="text-[#52525B] dark:text-[#A1A1AA]">
              找到 <strong className="font-mono text-[#141417] dark:text-white">{groups.length}</strong> 組，
              已排除 <strong className="font-mono text-[#B87A14] dark:text-[#E5A93B]">{excludedIds.size}</strong> 張
              （約省 {formatBytes(savedBytes)}）
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setExcludedIds(pickExcludedIds(groups, 'keep-largest'))}
                className="rounded border border-[#DCDCD5] px-2 py-1 text-[11px] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:hover:bg-[#1E1E26] cursor-pointer"
              >
                保留最大檔
              </button>
              <button
                type="button"
                onClick={() => setExcludedIds(pickExcludedIds(groups, 'keep-first'))}
                className="rounded border border-[#DCDCD5] px-2 py-1 text-[11px] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:hover:bg-[#1E1E26] cursor-pointer"
              >
                保留首張
              </button>
              <button
                type="button"
                onClick={() => setExcludedIds(new Set())}
                className="rounded border border-[#DCDCD5] px-2 py-1 text-[11px] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:hover:bg-[#1E1E26] cursor-pointer"
              >
                清除排除
              </button>
            </div>
          </div>
        )}

        {/* Groups List */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!hasScanned && !isScanning && (
            <div className="py-14 text-center text-xs text-[#71717A] dark:text-[#8E8E98]">
              選擇「感知相似」或「完全相同」後點擊「開始掃描」，結果僅用於匯出去重 ZIP，不會改動原壓縮檔。
            </div>
          )}

          {hasScanned && groups.length === 0 && (
            <div className="py-14 text-center text-sm text-[#52525B] dark:text-[#A1A1AA]">
              未偵測到重複或相似的圖片。
            </div>
          )}

          {groups.length > 0 && (
            <div className="space-y-3">
              {groups.map((group, gIdx) => (
                <div
                  key={group.id}
                  className="overflow-hidden rounded-lg border border-[#E2E2DC] bg-[#FAFAF7] dark:border-[#24242C] dark:bg-[#101014]"
                >
                  <div className="flex items-center justify-between border-b border-[#ECECE6] px-3 py-1.5 text-[11px] text-[#71717A] dark:border-[#1E1E26] dark:text-[#8E8E98]">
                    <span className="font-medium">
                      群組 #{gIdx + 1}（{group.items.length} 張）
                    </span>
                    <span className="font-mono">
                      {group.maxDistance === 0 ? '完全一致' : `最大距離 ${group.maxDistance}`}
                    </span>
                  </div>

                  <div className="divide-y divide-[#ECECE6] dark:divide-[#1C1C23]">
                    {group.items.map((item) => {
                      const isExcluded = excludedIds.has(item.id);
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-3 px-3 py-2 text-xs transition-colors ${
                            isExcluded ? 'opacity-60' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isExcluded}
                            onChange={() => toggleExclude(item.id)}
                            aria-label={`排除 ${item.name}`}
                            className="h-4 w-4 accent-[#E5A93B] cursor-pointer"
                          />
                          <DupThumb entry={item} cache={cache} />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate font-medium ${
                                isExcluded ? 'line-through' : ''
                              }`}
                              title={item.path}
                            >
                              {item.name}
                            </p>
                            <p className="truncate font-mono text-[10px] text-[#71717A] dark:text-[#8E8E98]">
                              {formatBytes(item.uncompressedSize)} · {item.ext}
                              {item.folder ? ` · ${item.folder}` : ''}
                            </p>
                          </div>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium shrink-0 ${
                              isExcluded
                                ? 'bg-red-500/12 text-red-600 dark:text-red-400'
                                : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {isExcluded ? '排除' : '保留'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onLocateImage(item);
                              onClose();
                            }}
                            title="定位檢視此圖"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#DCDCD5] text-[#52525B] hover:bg-[#ECECE8] dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1E1E26] cursor-pointer"
                          >
                            <LocateFixed className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {hasScanned && groups.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E2DC] bg-[#F7F7F4] px-5 py-3 text-xs dark:border-[#22222A] dark:bg-[#111115]">
            <button
              type="button"
              onClick={handleKeepToStarred}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCDCD5] bg-white px-3.5 font-medium text-[#18181B] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:bg-[#191920] dark:text-[#E4E4E7] dark:hover:bg-[#23232C] cursor-pointer"
            >
              <Star className="h-3.5 w-3.5 text-[#E5A93B]" />
              保留項加入精選
            </button>
            <button
              type="button"
              disabled={isExporting || keptCount === 0}
              onClick={() => void handleExportDedup()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#141417] px-4 font-medium text-white hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              {isExporting ? '正在打包…' : `匯出去重 ZIP（保留 ${keptCount} 張）`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
