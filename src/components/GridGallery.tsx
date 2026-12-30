import React, { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Download, Star } from 'lucide-react';
import type { ArchiveImageEntry, GridDensity } from '../types/archive';
import { formatBytes } from '../utils/archiveParser';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface GridGalleryProps {
  images: ArchiveImageEntry[];
  selectedId: string | null;
  starredSet: Set<string>;
  density: GridDensity;
  cache: ArchiveImageCache;
  onSelectAndOpen: (entry: ArchiveImageEntry) => void;
  onToggleStar: (id: string) => void;
  onDownloadImage: (entry: ArchiveImageEntry) => void;
}

interface GridCardProps {
  entry: ArchiveImageEntry;
  index: number;
  isSelected: boolean;
  isStarred: boolean;
  cache: ArchiveImageCache;
  onSelectAndOpen: (entry: ArchiveImageEntry) => void;
  onToggleStar: (id: string) => void;
  onDownloadImage: (entry: ArchiveImageEntry) => void;
}

const GridCard: React.FC<GridCardProps> = ({
  entry,
  index,
  isSelected,
  isStarred,
  cache,
  onSelectAndOpen,
  onToggleStar,
  onDownloadImage,
}) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => cache.getCachedThumbUrl(entry.id) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const cached = cache.getCachedThumbUrl(entry.id);
    if (cached) {
      setThumbUrl(cached);
      setFailed(false);
      return;
    }
    setThumbUrl(null);
    setFailed(false);

    const unsub = cache.subscribeThumbById(entry.id, (url) => {
      setThumbUrl(url);
    });
    // 因已採用虛擬滾動，掛載即代表接近可視區，直接優先排程產生縮圖
    cache
      .getThumbUrl(entry, true)
      .then((url) => setThumbUrl(url))
      .catch(() => setFailed(true));

    return unsub;
  }, [entry, cache]);

  return (
    <article
      className={`group relative flex flex-col overflow-hidden rounded-lg border transition-all duration-150 ${
        isSelected
          ? 'border-[#B87A14] bg-white ring-1 ring-[#B87A14]/40 dark:border-[#E5A93B] dark:bg-[#17171D] dark:ring-[#E5A93B]/30'
          : 'border-[#E2E2DC] bg-white hover:border-[#C4C4BC] dark:border-[#22222A] dark:bg-[#131317] dark:hover:border-[#363642]'
      }`}
    >
      {/* 主動作按鈕（避免 <div role="button"> 內部巢狀按鈕） */}
      <button
        type="button"
        onClick={() => onSelectAndOpen(entry)}
        className="flex w-full flex-col text-left cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#E5A93B]"
      >
        {/* Thumbnail Surface */}
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#ECECE8] dark:bg-[#0D0D10]">
          {thumbUrl && !failed ? (
            <img
              src={thumbUrl}
              alt={entry.name}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              onError={() => setFailed(true)}
            />
          ) : failed ? (
            <div className="flex h-full w-full items-center justify-center text-xs text-[#71717A]">
              預覽失敗
            </div>
          ) : (
            <div className="h-full w-full animate-pulse bg-[#E4E4E7]/60 dark:bg-[#1B1B22]" />
          )}

          {/* Always-visible star indicator when starred */}
          {isStarred && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-md bg-black/60 text-[#E5A93B] group-hover:opacity-0"
            >
              <Star className="h-3.5 w-3.5 fill-current" />
            </span>
          )}
        </div>

        {/* Unboxed Clean Metadata Footer */}
        <div className="flex flex-col gap-0.5 px-3 py-2.5">
          <p
            className="truncate text-xs font-medium text-[#18181B] dark:text-[#EDEDEF]"
            title={entry.path}
          >
            {entry.name}
          </p>
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#71717A] dark:text-[#8E8E98]">
            <span>#{String(index + 1).padStart(2, '0')}</span>
            <span aria-hidden="true">·</span>
            <span>{entry.ext}</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(entry.uncompressedSize)}</span>
          </div>
        </div>
      </button>

      {/* 同層獨立操作列（不巢狀於主按鈕內） */}
      <div className="absolute right-2 top-2 z-10 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          onClick={() => onToggleStar(entry.id)}
          title="收藏圖片"
          aria-label={isStarred ? `取消收藏 ${entry.name}` : `收藏 ${entry.name}`}
          aria-pressed={isStarred}
          className={`flex h-7 w-7 items-center justify-center rounded-md bg-black/65 backdrop-blur-sm transition-colors focus-visible:outline-2 focus-visible:outline-[#E5A93B] cursor-pointer ${
            isStarred ? 'text-[#E5A93B]' : 'text-white/90 hover:text-[#E5A93B]'
          }`}
        >
          <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onDownloadImage(entry)}
          title="下載原圖"
          aria-label={`下載原圖 ${entry.name}`}
          className="flex h-7 w-7 items-center justify-center rounded-md bg-black/65 text-white/90 backdrop-blur-sm transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93B] cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
};

function computeColumnCount(containerWidth: number, density: GridDensity): number {
  if (density === 'compact') {
    if (containerWidth >= 1280) return 6;
    if (containerWidth >= 768) return 4;
    if (containerWidth >= 640) return 3;
    return 2;
  }
  if (density === 'large') {
    if (containerWidth >= 1024) return 3;
    if (containerWidth >= 640) return 2;
    return 1;
  }
  if (containerWidth >= 1280) return 5;
  if (containerWidth >= 1024) return 4;
  if (containerWidth >= 640) return 3;
  return 2;
}

export const GridGallery: React.FC<GridGalleryProps> = ({
  images,
  selectedId,
  starredSet,
  density,
  cache,
  onSelectAndOpen,
  onToggleStar,
  onDownloadImage,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(960);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => {
      setContainerWidth(Math.max(240, el.clientWidth - 40));
    };
    update();

    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gap = density === 'compact' ? 12 : density === 'large' ? 20 : 16;
  const colCount = computeColumnCount(containerWidth, density);
  const cardWidth = Math.max(100, (containerWidth - gap * (colCount - 1)) / colCount);
  const rowHeight = Math.round(cardWidth * 0.75 + 58 + gap);
  const rowCount = Math.ceil(images.length / colCount);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 4,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, colCount, rowVirtualizer]);

  if (images.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-[#71717A] dark:text-[#8E8E98]">
        此篩選條件下沒有符合的圖片。
      </div>
    );
  }

  return (
    <div ref={scrollRef} className="h-full w-full overflow-y-auto bg-[#F4F4F0] p-5 dark:bg-[#0B0B0D]">
      <div
        className="relative w-full"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const startIdx = virtualRow.index * colCount;
          const rowItems = images.slice(startIdx, startIdx + colCount);
          return (
            <div
              key={virtualRow.key}
              className="absolute left-0 right-0 grid"
              style={{
                top: 0,
                transform: `translateY(${virtualRow.start}px)`,
                gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
                gap: `${gap}px`,
                paddingBottom: `${gap}px`,
              }}
            >
              {rowItems.map((entry, offset) => {
                const idx = startIdx + offset;
                return (
                  <GridCard
                    key={entry.id}
                    entry={entry}
                    index={idx}
                    isSelected={entry.id === selectedId}
                    isStarred={starredSet.has(entry.id)}
                    cache={cache}
                    onSelectAndOpen={onSelectAndOpen}
                    onToggleStar={onToggleStar}
                    onDownloadImage={onDownloadImage}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
};
