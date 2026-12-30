import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Columns2,
  FolderOpen,
  Link2,
  Link2Off,
  Maximize2,
  SlidersHorizontal,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ArchiveImageEntry, ZoomSamplingMode } from '../types/archive';
import { formatBytes } from '../utils/archiveParser';
import {
  clampCompareZoom,
  clampSplitPercent,
  getDefaultCompareSecondaryIndex,
} from '../utils/compare';
import { getSamplingImageStyle, SHARP_FILTER_ID } from '../utils/sampling';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface CompareViewerProps {
  images: ArchiveImageEntry[];
  primaryIndex: number;
  cache: ArchiveImageCache;
  starredSet: Set<string>;
  samplingMode: ZoomSamplingMode;
  onToggleStar: (id: string) => void;
  onChangePrimaryIndex: (index: number) => void;
}

type CompareLayout = 'side-by-side' | 'split';

/**
 * 雙圖同步比對檢視器：支援「並排同步縮放平移」與「滑桿捲簾對比」，可選擇同壓縮檔圖片或載入外部參考圖。
 */
export const CompareViewer: React.FC<CompareViewerProps> = ({
  images,
  primaryIndex,
  cache,
  starredSet,
  samplingMode,
  onToggleStar,
  onChangePrimaryIndex,
}) => {
  const [layout, setLayout] = useState<CompareLayout>('side-by-side');
  const [syncView, setSyncView] = useState(true);
  const [secondaryIdx, setSecondaryIdx] = useState(() =>
    getDefaultCompareSecondaryIndex(images.length, primaryIndex)
  );
  const [externalRef, setExternalRef] = useState<{ name: string; url: string; size: number } | null>(
    null
  );

  const [zoomA, setZoomA] = useState(1);
  const [panA, setPanA] = useState({ x: 0, y: 0 });
  const [zoomB, setZoomB] = useState(1);
  const [panB, setPanB] = useState({ x: 0, y: 0 });
  const [splitPct, setSplitPct] = useState(50);

  const [primaryUrl, setPrimaryUrl] = useState<string | null>(null);
  const [secondaryUrl, setSecondaryUrl] = useState<string | null>(null);
  const [primaryDims, setPrimaryDims] = useState<{ w: number; h: number } | null>(null);
  const [secondaryDims, setSecondaryDims] = useState<{ w: number; h: number } | null>(null);

  const externalInputRef = useRef<HTMLInputElement>(null);
  const splitStageRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<{
    target: 'A' | 'B' | 'split';
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const primaryEntry = images[primaryIndex] ?? images[0];
  const safeSecondaryIdx =
    images.length > 0 ? Math.max(0, Math.min(images.length - 1, secondaryIdx)) : 0;
  const secondaryEntry = externalRef ? null : images[safeSecondaryIdx] ?? null;

  // 確保當清單長度縮小時，secondaryIdx 不會越界
  useEffect(() => {
    if (secondaryIdx >= images.length && images.length > 0) {
      setSecondaryIdx(getDefaultCompareSecondaryIndex(images.length, primaryIndex));
    }
  }, [images.length, secondaryIdx, primaryIndex]);

  // 載入主圖（A）
  useEffect(() => {
    if (!primaryEntry) {
      setPrimaryUrl(null);
      return;
    }
    let cancelled = false;
    setPrimaryDims(null);
    const cached = cache.getCachedFullUrl(primaryEntry.id);
    if (cached) {
      setPrimaryUrl(cached);
    } else {
      setPrimaryUrl(null);
      cache
        .getFullUrl(primaryEntry)
        .then((url) => {
          if (!cancelled) setPrimaryUrl(url);
        })
        .catch(() => {
          if (!cancelled) setPrimaryUrl(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [primaryEntry, cache]);

  // 載入對照圖（B）
  useEffect(() => {
    if (externalRef) {
      setSecondaryUrl(externalRef.url);
      setSecondaryDims(null);
      return;
    }
    if (!secondaryEntry) {
      setSecondaryUrl(null);
      return;
    }
    let cancelled = false;
    setSecondaryDims(null);
    const cached = cache.getCachedFullUrl(secondaryEntry.id);
    if (cached) {
      setSecondaryUrl(cached);
    } else {
      setSecondaryUrl(null);
      cache
        .getFullUrl(secondaryEntry)
        .then((url) => {
          if (!cancelled) setSecondaryUrl(url);
        })
        .catch(() => {
          if (!cancelled) setSecondaryUrl(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [secondaryEntry, externalRef, cache]);

  // 卸載時釋放外部參考圖 ObjectURL
  useEffect(() => {
    return () => {
      if (externalRef) {
        URL.revokeObjectURL(externalRef.url);
      }
    };
  }, [externalRef]);

  const resetView = useCallback(() => {
    setZoomA(1);
    setPanA({ x: 0, y: 0 });
    setZoomB(1);
    setPanB({ x: 0, y: 0 });
  }, []);

  const adjustZoom = useCallback(
    (target: 'A' | 'B', factor: number) => {
      if (syncView || layout === 'split') {
        setZoomA((prev) => {
          const next = clampCompareZoom(prev * factor);
          setZoomB(next);
          if (next <= 1.01) {
            setPanA({ x: 0, y: 0 });
            setPanB({ x: 0, y: 0 });
          }
          return next;
        });
        return;
      }
      if (target === 'A') {
        setZoomA((prev) => {
          const next = clampCompareZoom(prev * factor);
          if (next <= 1.01) setPanA({ x: 0, y: 0 });
          return next;
        });
      } else {
        setZoomB((prev) => {
          const next = clampCompareZoom(prev * factor);
          if (next <= 1.01) setPanB({ x: 0, y: 0 });
          return next;
        });
      }
    },
    [syncView, layout]
  );

  const handlePaneMouseDown = (target: 'A' | 'B', e: React.MouseEvent) => {
    const activeZoom = target === 'A' ? zoomA : zoomB;
    if (e.button !== 0 || activeZoom <= 1.02) return;
    e.preventDefault();
    const activePan = target === 'A' ? panA : panB;
    draggingRef.current = {
      target,
      startX: e.clientX,
      startY: e.clientY,
      panX: activePan.x,
      panY: activePan.y,
    };
  };

  const handleWindowMouseMove = useCallback(
    (e: MouseEvent) => {
      const drag = draggingRef.current;
      if (!drag) return;

      if (drag.target === 'split') {
        const el = splitStageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = ((e.clientX - rect.left) / rect.width) * 100;
        setSplitPct(clampSplitPercent(pct));
        return;
      }

      const nextPan = {
        x: drag.panX + (e.clientX - drag.startX),
        y: drag.panY + (e.clientY - drag.startY),
      };
      if (syncView || layout === 'split') {
        setPanA(nextPan);
        setPanB(nextPan);
      } else if (drag.target === 'A') {
        setPanA(nextPan);
      } else {
        setPanB(nextPan);
      }
    },
    [syncView, layout]
  );

  const handleWindowMouseUp = useCallback(() => {
    draggingRef.current = null;
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [handleWindowMouseMove, handleWindowMouseUp]);

  const handleLoadExternalRef = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (externalRef) {
      URL.revokeObjectURL(externalRef.url);
    }
    const url = URL.createObjectURL(file);
    setExternalRef({ name: file.name, url, size: file.size });
  };

  const clearExternalRef = () => {
    if (externalRef) {
      URL.revokeObjectURL(externalRef.url);
      setExternalRef(null);
    }
  };

  const samplingStyleA = getSamplingImageStyle(samplingMode, zoomA);
  const samplingStyleB = getSamplingImageStyle(samplingMode, syncView || layout === 'split' ? zoomA : zoomB);

  const displayNameB = externalRef ? externalRef.name : secondaryEntry?.name ?? '—';
  const displaySizeB = externalRef
    ? formatBytes(externalRef.size)
    : secondaryEntry
      ? formatBytes(secondaryEntry.uncompressedSize)
      : '—';

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden select-none">
      {/* 銳利取樣模式 SVG 濾鏡 */}
      <svg className="pointer-events-none absolute h-0 w-0" aria-hidden="true">
        <defs>
          <filter id={SHARP_FILTER_ID} colorInterpolationFilters="sRGB">
            <feConvolveMatrix
              order="3"
              kernelMatrix="0 -0.35 0 -0.35 2.4 -0.35 0 -0.35 0"
              preserveAlpha="true"
            />
          </filter>
        </defs>
      </svg>

      <input
        ref={externalInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleLoadExternalRef}
      />

      {/* Top Selection Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E2E2DC] bg-[#F7F7F4] px-3 py-2 text-xs dark:border-[#22222A] dark:bg-[#141419]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-[#B87A14] dark:text-[#E5A93B]">
            A
          </span>
          <select
            value={primaryIndex}
            onChange={(e) => onChangePrimaryIndex(Number(e.target.value))}
            aria-label="選擇基準圖 A"
            className="h-7 max-w-[180px] rounded border border-[#DCDCD5] bg-white px-2 text-xs text-[#18181B] dark:border-[#2A2A34] dark:bg-[#191920] dark:text-[#EDEDEF] cursor-pointer"
          >
            {images.map((img, i) => (
              <option key={img.id} value={i}>
                {i + 1}. {img.name}
              </option>
            ))}
          </select>

          <span className="mx-1 text-[#A1A1AA]">vs</span>

          <span className="font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-400">
            B
          </span>
          {externalRef ? (
            <span className="inline-flex h-7 items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-2 text-xs text-sky-700 dark:text-sky-300">
              <span className="max-w-[140px] truncate" title={externalRef.name}>
                外部：{externalRef.name}
              </span>
              <button
                type="button"
                onClick={clearExternalRef}
                aria-label="移除外部參考圖"
                className="hover:text-red-500 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : (
            <select
              value={safeSecondaryIdx}
              onChange={(e) => setSecondaryIdx(Number(e.target.value))}
              aria-label="選擇對照圖 B"
              className="h-7 max-w-[180px] rounded border border-[#DCDCD5] bg-white px-2 text-xs text-[#18181B] dark:border-[#2A2A34] dark:bg-[#191920] dark:text-[#EDEDEF] cursor-pointer"
            >
              {images.map((img, i) => (
                <option key={img.id} value={i}>
                  {i + 1}. {img.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => externalInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1 rounded border border-[#DCDCD5] bg-white px-2 text-xs text-[#3F3F46] hover:bg-[#ECECE8] dark:border-[#2A2A34] dark:bg-[#191920] dark:text-[#D4D4D8] dark:hover:bg-[#23232C] whitespace-nowrap cursor-pointer"
          >
            <FolderOpen className="h-3 w-3" />
            外部參考圖
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded bg-[#E8E8E2] p-0.5 dark:bg-[#1D1D25]">
            <button
              type="button"
              onClick={() => setLayout('side-by-side')}
              aria-pressed={layout === 'side-by-side'}
              className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] transition-colors cursor-pointer ${
                layout === 'side-by-side'
                  ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-white'
                  : 'text-[#52525B] dark:text-[#9898A3]'
              }`}
            >
              <Columns2 className="h-3 w-3" aria-hidden="true" />
              並排
            </button>
            <button
              type="button"
              onClick={() => setLayout('split')}
              aria-pressed={layout === 'split'}
              className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] transition-colors cursor-pointer ${
                layout === 'split'
                  ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-white'
                  : 'text-[#52525B] dark:text-[#9898A3]'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              捲簾
            </button>
          </div>

          {layout === 'side-by-side' && (
            <button
              type="button"
              onClick={() => setSyncView((v) => !v)}
              title="同步縮放與平移"
              aria-pressed={syncView}
              className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] transition-colors whitespace-nowrap cursor-pointer ${
                syncView
                  ? 'border-[#E5A93B]/60 bg-[#E5A93B]/15 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                  : 'border-[#DCDCD5] bg-white text-[#52525B] dark:border-[#2A2A34] dark:bg-[#191920] dark:text-[#9898A3]'
              }`}
            >
              {syncView ? <Link2 className="h-3 w-3" /> : <Link2Off className="h-3 w-3" />}
              {syncView ? '同步視口' : '獨立視口'}
            </button>
          )}
        </div>
      </div>

      {/* Main Compare Canvas */}
      {layout === 'side-by-side' ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-px bg-[#D4D4CE] dark:bg-[#22222A] sm:grid-cols-2">
          {/* Pane A */}
          <div
            onWheel={(e) => {
              e.preventDefault();
              adjustZoom('A', e.deltaY < 0 ? 1.15 : 1 / 1.15);
            }}
            onMouseDown={(e) => handlePaneMouseDown('A', e)}
            onDoubleClick={resetView}
            className={`relative flex items-center justify-center overflow-hidden bg-[#ECECE8] dark:bg-[#09090B] ${
              zoomA > 1.02 ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
            }`}
          >
            <span className="pointer-events-none absolute left-3 top-3 z-10 rounded bg-black/65 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#E5A93B]">
              A · {primaryEntry?.name}
            </span>
            {primaryUrl ? (
              <img
                src={primaryUrl}
                alt={primaryEntry?.name ?? ''}
                draggable={false}
                onLoad={(e) =>
                  setPrimaryDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                }
                style={{
                  ...samplingStyleA,
                  transform: `translate3d(${panA.x}px, ${panA.y}px, 0) scale(${zoomA})`,
                }}
                className="max-h-[calc(100%-32px)] max-w-[calc(100%-32px)] object-contain will-change-transform"
              />
            ) : (
              <div className="h-48 w-48 animate-pulse rounded bg-[#D4D4D8]/40 dark:bg-[#1E1E26]" />
            )}
          </div>

          {/* Pane B */}
          <div
            onWheel={(e) => {
              e.preventDefault();
              adjustZoom('B', e.deltaY < 0 ? 1.15 : 1 / 1.15);
            }}
            onMouseDown={(e) => handlePaneMouseDown('B', e)}
            onDoubleClick={resetView}
            className={`relative flex items-center justify-center overflow-hidden bg-[#ECECE8] dark:bg-[#09090B] ${
              (syncView ? zoomA : zoomB) > 1.02 ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
            }`}
          >
            <span className="pointer-events-none absolute left-3 top-3 z-10 rounded bg-black/65 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-400">
              B · {displayNameB}
            </span>
            {secondaryUrl ? (
              <img
                src={secondaryUrl}
                alt={displayNameB}
                draggable={false}
                onLoad={(e) =>
                  setSecondaryDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                }
                style={{
                  ...samplingStyleB,
                  transform: `translate3d(${(syncView ? panA : panB).x}px, ${(syncView ? panA : panB).y}px, 0) scale(${syncView ? zoomA : zoomB})`,
                }}
                className="max-h-[calc(100%-32px)] max-w-[calc(100%-32px)] object-contain will-change-transform"
              />
            ) : (
              <div className="h-48 w-48 animate-pulse rounded bg-[#D4D4D8]/40 dark:bg-[#1E1E26]" />
            )}
          </div>
        </div>
      ) : (
        /* Split Curtain Mode */
        <div
          ref={splitStageRef}
          onWheel={(e) => {
            e.preventDefault();
            adjustZoom('A', e.deltaY < 0 ? 1.15 : 1 / 1.15);
          }}
          onMouseDown={(e) => handlePaneMouseDown('A', e)}
          onDoubleClick={resetView}
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#ECECE8] dark:bg-[#09090B]"
        >
          {/* Base Layer: Image B */}
          <div className="absolute inset-0 flex items-center justify-center p-4">
            {secondaryUrl && (
              <img
                src={secondaryUrl}
                alt={displayNameB}
                draggable={false}
                onLoad={(e) =>
                  setSecondaryDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                }
                style={{
                  ...samplingStyleB,
                  transform: `translate3d(${panA.x}px, ${panA.y}px, 0) scale(${zoomA})`,
                }}
                className="max-h-full max-w-full object-contain will-change-transform"
              />
            )}
          </div>

          {/* Clipped Overlay Layer: Image A */}
          <div
            className="absolute inset-0 flex items-center justify-center p-4"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            {primaryUrl && (
              <img
                src={primaryUrl}
                alt={primaryEntry?.name ?? ''}
                draggable={false}
                onLoad={(e) =>
                  setPrimaryDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
                }
                style={{
                  ...samplingStyleA,
                  transform: `translate3d(${panA.x}px, ${panA.y}px, 0) scale(${zoomA})`,
                }}
                className="max-h-full max-w-full object-contain will-change-transform"
              />
            )}
          </div>

          {/* Labels */}
          <span className="pointer-events-none absolute left-3 top-3 z-20 rounded bg-black/65 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#E5A93B]">
            A · {primaryEntry?.name}
          </span>
          <span className="pointer-events-none absolute right-3 top-3 z-20 rounded bg-black/65 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-400">
            B · {displayNameB}
          </span>

          {/* Draggable Split Handle */}
          <div
            style={{ left: `${splitPct}%` }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              draggingRef.current = {
                target: 'split',
                startX: e.clientX,
                startY: e.clientY,
                panX: 0,
                panY: 0,
              };
            }}
            className="absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 cursor-ew-resize bg-[#E5A93B] shadow-[0_0_8px_rgba(229,169,59,0.7)]"
          >
            <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/40 bg-[#141419]/90 text-[10px] font-mono text-[#E5A93B] shadow-lg">
              ⇄
            </div>
          </div>
        </div>
      )}

      {/* Bottom Comparison Summary & Controls */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-t border-[#E2E2DC] bg-white px-4 text-xs dark:border-[#22222A] dark:bg-[#121216]">
        {/* Primary A Info */}
        <div className="flex min-w-0 items-center gap-2">
          {primaryEntry && (
            <button
              type="button"
              onClick={() => onToggleStar(primaryEntry.id)}
              title="收藏基準圖 A"
              aria-label={starredSet.has(primaryEntry.id) ? '取消收藏基準圖 A' : '收藏基準圖 A'}
              aria-pressed={starredSet.has(primaryEntry.id)}
              className={`shrink-0 cursor-pointer ${
                starredSet.has(primaryEntry.id)
                  ? 'text-[#D97706] dark:text-[#E5A93B]'
                  : 'text-[#71717A] hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${starredSet.has(primaryEntry.id) ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
          )}
          <span className="truncate font-mono text-[11px] text-[#3F3F46] dark:text-[#D4D4D8]">
            A: {primaryDims ? `${primaryDims.w}×${primaryDims.h}` : '—'} ·{' '}
            {primaryEntry ? formatBytes(primaryEntry.uncompressedSize) : '—'}
          </span>
        </div>

        {/* Center Zoom Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => adjustZoom('A', 0.8)}
            title="縮小"
            aria-label="縮小比對影像"
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#F4F4F5] dark:hover:bg-[#22222A] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px]">
            {Math.round(zoomA * 100)}%
          </span>
          <button
            type="button"
            onClick={() => adjustZoom('A', 1.25)}
            title="放大"
            aria-label="放大比對影像"
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#F4F4F5] dark:hover:bg-[#22222A] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="重設縮放與平移"
            aria-label="重設縮放與平移"
            className="flex h-7 w-7 items-center justify-center rounded hover:bg-[#F4F4F5] dark:hover:bg-[#22222A] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Secondary B Info */}
        <div className="flex min-w-0 items-center justify-end gap-2">
          <span className="truncate font-mono text-[11px] text-[#3F3F46] dark:text-[#D4D4D8]">
            B: {secondaryDims ? `${secondaryDims.w}×${secondaryDims.h}` : '—'} · {displaySizeB}
          </span>
          {secondaryEntry && (
            <button
              type="button"
              onClick={() => onToggleStar(secondaryEntry.id)}
              title="收藏對照圖 B"
              aria-label={starredSet.has(secondaryEntry.id) ? '取消收藏對照圖 B' : '收藏對照圖 B'}
              aria-pressed={starredSet.has(secondaryEntry.id)}
              className={`shrink-0 cursor-pointer ${
                starredSet.has(secondaryEntry.id)
                  ? 'text-[#D97706] dark:text-[#E5A93B]'
                  : 'text-[#71717A] hover:text-[#18181B] dark:hover:text-white'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${starredSet.has(secondaryEntry.id) ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
