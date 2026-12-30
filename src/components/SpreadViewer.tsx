import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, BookOpen, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { ArchiveImageEntry, ImageDimensions, ZoomSamplingMode } from '../types/archive';
import { getSamplingImageStyle } from '../utils/sampling';
import { computeSpreadPair, getNextSpreadIndex, getPrevSpreadIndex } from '../utils/spread';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface SpreadViewerProps {
  images: ArchiveImageEntry[];
  currentIndex: number;
  cache: ArchiveImageCache;
  rtl: boolean;
  coverOffset: boolean;
  samplingMode: ZoomSamplingMode;
  onToggleRtl: () => void;
  onToggleCoverOffset: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onStartSlideshow: () => void;
  onImageLoaded?: (imgEl: HTMLImageElement, dims: ImageDimensions) => void;
}

export const SpreadViewer: React.FC<SpreadViewerProps> = ({
  images,
  currentIndex,
  cache,
  rtl,
  coverOffset,
  samplingMode,
  onToggleRtl,
  onToggleCoverOffset,
  onChangeIndex,
  onStartSlideshow,
  onImageLoaded,
}) => {
  const samplingStyle = getSamplingImageStyle(samplingMode, 1);
  const [firstIdx, secondIdx] = computeSpreadPair(images.length, currentIndex, coverOffset);
  const firstEntry = images[firstIdx];
  const secondEntry = secondIdx !== null ? images[secondIdx] : null;

  const [firstUrl, setFirstUrl] = useState<string | null>(null);
  const [secondUrl, setSecondUrl] = useState<string | null>(null);
  const [firstError, setFirstError] = useState(false);
  const [secondError, setSecondError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFirstError(false);
    setSecondError(false);

    if (firstEntry) {
      const cached = cache.getCachedFullUrl(firstEntry.id);
      if (cached) {
        setFirstUrl(cached);
      } else {
        setFirstUrl(null);
        cache
          .getFullUrl(firstEntry)
          .then((url) => {
            if (!cancelled) setFirstUrl(url);
          })
          .catch(() => {
            if (!cancelled) setFirstError(true);
          });
      }
    } else {
      setFirstUrl(null);
    }

    if (secondEntry) {
      const cached = cache.getCachedFullUrl(secondEntry.id);
      if (cached) {
        setSecondUrl(cached);
      } else {
        setSecondUrl(null);
        cache
          .getFullUrl(secondEntry)
          .then((url) => {
            if (!cancelled) setSecondUrl(url);
          })
          .catch(() => {
            if (!cancelled) setSecondError(true);
          });
      }
    } else {
      setSecondUrl(null);
    }

    return () => {
      cancelled = true;
    };
  }, [firstEntry, secondEntry, cache]);

  const goPrevSpread = () => {
    const prevIdx = getPrevSpreadIndex(images.length, currentIndex, coverOffset);
    if (prevIdx !== firstIdx) {
      onChangeIndex(prevIdx);
    }
  };

  const goNextSpread = () => {
    const nextIdx = getNextSpreadIndex(images.length, currentIndex, coverOffset);
    if (nextIdx !== firstIdx) {
      onChangeIndex(nextIdx);
    }
  };

  // 左右槽位依右至左（日漫）閱讀方向對調
  const leftSlot = rtl
    ? { entry: secondEntry, url: secondUrl, error: secondError, isPrimary: false }
    : { entry: firstEntry, url: firstUrl, error: firstError, isPrimary: true };
  const rightSlot = rtl
    ? { entry: firstEntry, url: firstUrl, error: firstError, isPrimary: true }
    : { entry: secondEntry, url: secondUrl, error: secondError, isPrimary: false };

  const handleLeftArrow = rtl ? goNextSpread : goPrevSpread;
  const handleRightArrow = rtl ? goPrevSpread : goNextSpread;

  const renderSlot = (slot: typeof leftSlot, alignClass: string, onClick?: () => void) => (
    <div
      onClick={onClick}
      className={`flex h-full w-1/2 items-center ${alignClass} ${onClick ? 'cursor-pointer' : ''}`}
    >
      {slot.error ? (
        <div className="mx-4 max-w-xs rounded-lg border border-[#E2E2DC] bg-white px-4 py-3 text-center text-xs text-[#71717A] dark:border-[#26262E] dark:bg-[#141419] dark:text-[#9898A3]">
          無法載入「{slot.entry?.name}」
        </div>
      ) : slot.url ? (
        <img
          src={slot.url}
          alt={slot.entry?.name ?? ''}
          referrerPolicy="no-referrer"
          style={samplingStyle}
          onLoad={
            slot.isPrimary
              ? (e) => {
                  const img = e.currentTarget;
                  onImageLoaded?.(img, { width: img.naturalWidth, height: img.naturalHeight });
                }
              : undefined
          }
          className="max-h-full max-w-full object-contain shadow-[0_16px_48px_rgba(0,0,0,0.35)]"
        />
      ) : (
        <div className="h-64 w-48 animate-pulse rounded bg-[#D4D4D8]/40 dark:bg-[#1E1E26]" />
      )}
    </div>
  );

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden select-none">
      {/* Dual-Page Book Canvas */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-[#ECECE8] px-14 py-6 dark:bg-[#09090B]">
        <div className="flex h-full w-full max-w-7xl items-center justify-center">
          {secondEntry ? (
            <div className="flex h-full w-full items-center justify-center">
              {renderSlot(leftSlot, 'justify-end', handleLeftArrow)}
              {renderSlot(rightSlot, 'justify-start', handleRightArrow)}
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              {firstError ? (
                <div className="mx-4 max-w-xs rounded-lg border border-[#E2E2DC] bg-white px-4 py-3 text-center text-xs text-[#71717A] dark:border-[#26262E] dark:bg-[#141419] dark:text-[#9898A3]">
                  無法載入「{firstEntry?.name}」
                </div>
              ) : firstUrl ? (
                <img
                  src={firstUrl}
                  alt={firstEntry?.name ?? ''}
                  referrerPolicy="no-referrer"
                  style={samplingStyle}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    onImageLoaded?.(img, { width: img.naturalWidth, height: img.naturalHeight });
                  }}
                  className="max-h-full max-w-full object-contain shadow-[0_16px_48px_rgba(0,0,0,0.35)]"
                />
              ) : (
                <div className="h-72 w-56 animate-pulse rounded bg-[#D4D4D8]/40 dark:bg-[#1E1E26]" />
              )}
            </div>
          )}
        </div>

        {/* Edge Nav Buttons */}
        <button
          type="button"
          onClick={handleLeftArrow}
          aria-label={rtl ? '下一組跨頁' : '上一組跨頁'}
          className="absolute left-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[#18181B] backdrop-blur-md transition-all hover:bg-white dark:border-white/10 dark:bg-[#141419]/80 dark:text-[#F4F4F6] dark:hover:bg-[#1E1E26] cursor-pointer"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={handleRightArrow}
          aria-label={rtl ? '上一組跨頁' : '下一組跨頁'}
          className="absolute right-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[#18181B] backdrop-blur-md transition-all hover:bg-white dark:border-white/10 dark:bg-[#141419]/80 dark:text-[#F4F4F6] dark:hover:bg-[#1E1E26] cursor-pointer"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Bottom Spread Control Bar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-t border-[#E2E2DC] bg-white px-4 dark:border-[#22222A] dark:bg-[#121216]">
        <div className="flex min-w-0 items-center gap-3 text-xs">
          <span className="font-mono font-medium text-[#18181B] dark:text-[#F4F4F6] whitespace-nowrap shrink-0">
            {secondIdx !== null
              ? `${String(firstIdx + 1).padStart(2, '0')}–${String(secondIdx + 1).padStart(2, '0')} / ${String(images.length).padStart(2, '0')}`
              : `${String(firstIdx + 1).padStart(2, '0')} / ${String(images.length).padStart(2, '0')} (單頁封面)`}
          </span>
          <span className="hidden truncate text-[#71717A] dark:text-[#9898A3] sm:inline">
            {firstEntry?.name}
            {secondEntry ? ` · ${secondEntry.name}` : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleRtl}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E2E2DC] px-2.5 text-xs text-[#3F3F46] transition-colors hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:text-[#D4D4D8] dark:hover:bg-[#22222A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            {rtl ? '右至左 (日漫)' : '左至右 (畫冊)'}
          </button>

          <button
            type="button"
            onClick={onToggleCoverOffset}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              coverOffset
                ? 'border-[#E5A93B]/50 bg-[#E5A93B]/15 text-[#9A630C] dark:text-[#F0BA54]'
                : 'border-[#E2E2DC] text-[#3F3F46] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:text-[#D4D4D8] dark:hover:bg-[#22222A]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            首頁單頁
          </button>

          <button
            type="button"
            onClick={onStartSlideshow}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#141417] px-3 text-xs font-medium text-white transition-colors hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3 w-3 fill-current" />
            幻燈片
          </button>
        </div>
      </div>
    </div>
  );
};
