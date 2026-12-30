import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileOutput,
  FlipHorizontal2,
  FlipVertical2,
  Grid,
  Maximize2,
  Play,
  RotateCcw,
  RotateCw,
  SearchCode,
  Star,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MagnifierOverlay } from './MagnifierOverlay';
import type {
  ArchiveImageEntry,
  FitMode,
  ImageDimensions,
  ZoomSamplingMode,
} from '../types/archive';
import { nextMagnifierZoom, type MagnifierZoom, type RectLike } from '../utils/magnifier';
import {
  getSamplingImageStyle,
  nextSamplingMode,
  SHARP_FILTER_ID,
  ZOOM_SAMPLING_LABELS,
} from '../utils/sampling';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface SingleViewerProps {
  entry: ArchiveImageEntry;
  currentIndex: number;
  totalCount: number;
  cache: ArchiveImageCache;
  isStarred: boolean;
  shortcutsEnabled?: boolean;
  samplingMode: ZoomSamplingMode;
  overridePreviewUrl?: string | null;
  hasDarkroomEdits?: boolean;
  isRenderingDarkroom?: boolean;
  onChangeSamplingMode: (mode: ZoomSamplingMode) => void;
  onOpenExport: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleStar: () => void;
  onDownloadCurrent: () => void;
  onStartSlideshow: () => void;
  onImageLoaded?: (imgEl: HTMLImageElement, dims: ImageDimensions) => void;
}

export const SingleViewer: React.FC<SingleViewerProps> = ({
  entry,
  currentIndex,
  totalCount,
  cache,
  isStarred,
  shortcutsEnabled = true,
  samplingMode,
  overridePreviewUrl = null,
  hasDarkroomEdits = false,
  isRenderingDarkroom = false,
  onChangeSamplingMode,
  onOpenExport,
  onPrev,
  onNext,
  onToggleStar,
  onDownloadCurrent,
  onStartSlideshow,
  onImageLoaded,
}) => {
  const [holdingOriginal, setHoldingOriginal] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(() => cache.getCachedFullUrl(entry.id) ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(() => !cache.getCachedFullUrl(entry.id));
  const [error, setError] = useState<string | null>(null);

  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [rotation, setRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);
  const [showChecker, setShowChecker] = useState<boolean>(false);
  const [naturalDims, setNaturalDims] = useState<ImageDimensions | null>(null);

  // 局部放大鏡與可輸入縮放百分比狀態
  const [magnifierEnabled, setMagnifierEnabled] = useState<boolean>(false);
  const [magnifierZoom, setMagnifierZoom] = useState<MagnifierZoom>(4);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [viewportRect, setViewportRect] = useState<RectLike | null>(null);
  const [imageRect, setImageRect] = useState<RectLike | null>(null);
  const [isEditingZoom, setIsEditingZoom] = useState<boolean>(false);
  const [zoomInput, setZoomInput] = useState<string>('');

  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number }>({
    x: 0,
    y: 0,
    panX: 0,
    panY: 0,
  });
  const touchStateRef = useRef<{
    mode: 'none' | 'pan' | 'swipe' | 'pinch';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    panX: number;
    panY: number;
    pinchDist: number;
    pinchZoom: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    panX: 0,
    panY: 0,
    pinchDist: 0,
    pinchZoom: 1,
  });

  // Load image URL when entry changes
  useEffect(() => {
    let cancelled = false;
    const cached = cache.getCachedFullUrl(entry.id);
    if (cached) {
      setImageUrl(cached);
      setIsLoading(false);
      setError(null);
    } else {
      setIsLoading(true);
      setError(null);
      cache
        .getFullUrl(entry)
        .then((url) => {
          if (!cancelled) {
            setImageUrl(url);
            setIsLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setError('無法解碼此圖片檔案，可能已損毀或格式不受瀏覽器支援。');
            setIsLoading(false);
          }
        });
    }

    // Reset transform for each new image
    setFitMode('contain');
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setFlipH(false);
    setFlipV(false);

    return () => {
      cancelled = true;
    };
  }, [entry, cache]);

  const computeBaseScale = useCallback(
    (dims: ImageDimensions | null, mode: FitMode): number => {
      const el = containerRef.current;
      if (!el || !dims || dims.width === 0 || dims.height === 0) return 1;
      // 與 <img> 的 max-w/max-h calc(100% - 64px) 保持一致
      const pad = 64;
      const availW = Math.max(100, el.clientWidth - pad);
      const availH = Math.max(100, el.clientHeight - pad);
      const rotated = Math.abs(rotation) % 180 === 90;
      const effW = rotated ? dims.height : dims.width;
      const effH = rotated ? dims.width : dims.height;

      if (mode === 'actual') return 1;
      if (mode === 'width') return availW / effW;
      return Math.min(availW / effW, availH / effH, 1);
    },
    [rotation]
  );

  const applyFit = useCallback(
    (mode: FitMode) => {
      setFitMode(mode);
      if (mode === 'actual') {
        const containScale = computeBaseScale(naturalDims, 'contain');
        const target = containScale > 0 ? 1 / containScale : 1;
        setZoom(Math.max(0.1, Math.min(8, target)));
      } else if (mode === 'width' && naturalDims && containerRef.current) {
        const containScale = computeBaseScale(naturalDims, 'contain');
        const widthScale = computeBaseScale(naturalDims, 'width');
        setZoom(containScale > 0 ? Math.max(0.25, Math.min(8, widthScale / containScale)) : 1);
      } else {
        setZoom(1);
      }
      setPan({ x: 0, y: 0 });
    },
    [computeBaseScale, naturalDims]
  );

  const zoomBy = useCallback((factor: number) => {
    setFitMode('custom');
    setZoom((prev) => {
      const next = Math.max(0.2, Math.min(8, Number((prev * factor).toFixed(3))));
      if (next <= 1.01) {
        setPan({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  // 單頁模式專屬鍵盤快捷鍵（僅在無全螢幕幻燈片或彈窗開啟時啟用）
  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // 保留 Ctrl+R、Ctrl+0、Ctrl++ 等瀏覽器原生組合鍵
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        zoomBy(1.25);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        zoomBy(0.8);
      } else if (e.key === '0') {
        e.preventDefault();
        applyFit('contain');
      } else if (e.key === '1') {
        e.preventDefault();
        applyFit('actual');
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setRotation((r) => (r + (e.shiftKey ? -90 : 90)) % 360);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        if (e.shiftKey) {
          setMagnifierZoom((z) => nextMagnifierZoom(z));
          setMagnifierEnabled(true);
        } else {
          setMagnifierEnabled((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsEnabled, zoomBy, applyFit]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomBy(factor);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || zoom <= 1.02) return;
    e.preventDefault();
    setIsPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (magnifierEnabled && containerRef.current && imgRef.current) {
      const vRect = containerRef.current.getBoundingClientRect();
      const iRect = imgRef.current.getBoundingClientRect();
      setViewportRect({
        left: vRect.left,
        top: vRect.top,
        width: vRect.width,
        height: vRect.height,
      });
      setImageRect({
        left: iRect.left,
        top: iRect.top,
        width: iRect.width,
        height: iRect.height,
      });
      setCursorPos({ x: e.clientX, y: e.clientY });
    }
    if (!isPanning) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  const handleMouseLeave = () => {
    setIsPanning(false);
    setCursorPos(null);
  };

  const commitZoomInput = () => {
    const pct = parseFloat(zoomInput);
    setIsEditingZoom(false);
    if (!Number.isFinite(pct)) return;
    const clampedPct = Math.max(10, Math.min(800, pct));
    const base = computeBaseScale(naturalDims, 'contain');
    const targetZoom = base > 0 ? clampedPct / 100 / base : clampedPct / 100;
    setFitMode('custom');
    setZoom(Math.max(0.2, Math.min(8, Number(targetZoom.toFixed(3)))));
    if (targetZoom <= 1.01) {
      setPan({ x: 0, y: 0 });
    }
  };

  const handleDoubleClick = () => {
    if (zoom > 1.05) {
      applyFit('contain');
    } else {
      setFitMode('custom');
      setZoom(2);
    }
  };

  const getTouchDistance = (touches: React.TouchList): number => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      touchStateRef.current = {
        ...touchStateRef.current,
        mode: 'pinch',
        pinchDist: Math.max(1, getTouchDistance(e.touches)),
        pinchZoom: zoom,
      };
      setIsPanning(true);
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      touchStateRef.current = {
        mode: zoom > 1.02 ? 'pan' : 'swipe',
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastY: t.clientY,
        panX: pan.x,
        panY: pan.y,
        pinchDist: 0,
        pinchZoom: zoom,
      };
      if (zoom > 1.02) setIsPanning(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const st = touchStateRef.current;
    if (st.mode === 'pinch' && e.touches.length === 2) {
      const dist = getTouchDistance(e.touches);
      const scale = dist / st.pinchDist;
      const nextZoom = Math.max(0.2, Math.min(8, Number((st.pinchZoom * scale).toFixed(3))));
      setFitMode('custom');
      setZoom(nextZoom);
      if (nextZoom <= 1.01) {
        setPan({ x: 0, y: 0 });
      }
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      st.lastX = t.clientX;
      st.lastY = t.clientY;
      if (st.mode === 'pan') {
        setPan({
          x: st.panX + (t.clientX - st.startX),
          y: st.panY + (t.clientY - st.startY),
        });
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const st = touchStateRef.current;
    if (st.mode === 'swipe' && e.touches.length === 0 && totalCount > 1) {
      const dx = st.lastX - st.startX;
      const dy = st.lastY - st.startY;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) onNext();
        else onPrev();
      }
    }
    if (e.touches.length === 0) {
      touchStateRef.current.mode = 'none';
      setIsPanning(false);
    } else if (e.touches.length === 1 && st.mode === 'pinch') {
      const t = e.touches[0];
      touchStateRef.current = {
        ...st,
        mode: zoom > 1.02 ? 'pan' : 'none',
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastY: t.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    }
  };

  const effectiveScale = computeBaseScale(naturalDims, 'contain') * zoom;
  const effectivePercent = Math.round(effectiveScale * 100);
  const samplingStyle = getSamplingImageStyle(samplingMode, effectiveScale);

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

      {/* Main Interactive Viewport */}
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onDoubleClick={handleDoubleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className={`relative flex flex-1 touch-none items-center justify-center overflow-hidden ${
          showChecker ? 'checkerboard-bg' : 'bg-[#ECECE8] dark:bg-[#09090B]'
        } ${
          magnifierEnabled
            ? 'cursor-crosshair'
            : zoom > 1.02
              ? isPanning
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : 'cursor-default'
        }`}
      >
        {isLoading && (
          <div className="flex flex-col items-center gap-3 text-[#71717A] dark:text-[#8E8E98]">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#E5A93B]/30 border-t-[#E5A93B]" />
            <span className="text-xs font-mono">正在從壓縮檔解碼影像…</span>
          </div>
        )}

        {error && !isLoading && (
          <div className="mx-6 max-w-md rounded-xl border border-[#E2E2DC] bg-white p-6 text-center dark:border-[#26262E] dark:bg-[#141419]">
            <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F6]">{entry.name}</p>
            <p className="mt-2 text-xs text-[#71717A] dark:text-[#9898A3]">{error}</p>
          </div>
        )}

        {imageUrl && !error && (
          <img
            ref={imgRef}
            key={entry.id}
            src={!holdingOriginal && hasDarkroomEdits && overridePreviewUrl ? overridePreviewUrl : imageUrl}
            alt={entry.name}
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              const dims = { width: img.naturalWidth, height: img.naturalHeight };
              setNaturalDims(dims);
              if (!hasDarkroomEdits || !overridePreviewUrl || holdingOriginal) {
                onImageLoaded?.(img, dims);
              }
            }}
            onError={() => {
              setError('瀏覽器無法顯示此圖片格式。');
            }}
            style={{
              ...samplingStyle,
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom * (flipH ? -1 : 1)}, ${zoom * (flipV ? -1 : 1)}) rotate(${rotation}deg)`,
              transition: isPanning ? 'none' : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className="max-h-[calc(100%-64px)] max-w-[calc(100%-64px)] object-contain will-change-transform shadow-[0_20px_60px_rgba(0,0,0,0.35)]"
          />
        )}

        {/* 暗房調色預覽提示與按住對照原圖 */}
        {hasDarkroomEdits && imageUrl && !error && (
          <div className="absolute top-3 left-1/2 z-20 -translate-x-1/2 flex items-center gap-2 rounded-full border border-[#E5A93B]/50 bg-[#141419]/88 px-3 py-1 text-[11px] text-[#F4F4F6] shadow-lg backdrop-blur-md">
            <span className="font-medium text-[#E5A93B]">
              {isRenderingDarkroom ? '正在運算預覽…' : holdingOriginal ? '對照原圖中' : '暗房預覽中'}
            </span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.stopPropagation();
                setHoldingOriginal(true);
              }}
              onMouseUp={() => setHoldingOriginal(false)}
              onMouseLeave={() => setHoldingOriginal(false)}
              onTouchStart={() => setHoldingOriginal(true)}
              onTouchEnd={() => setHoldingOriginal(false)}
              className="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-white/85 hover:bg-white/10 cursor-pointer"
            >
              按住對照原圖
            </button>
          </div>
        )}

        {/* 局部放大鏡浮動檢視器 */}
        {magnifierEnabled && imageUrl && !error && (
          <MagnifierOverlay
            imgEl={imgRef.current}
            viewportRect={viewportRect}
            imageRect={imageRect}
            cursorPos={cursorPos}
            zoom={magnifierZoom}
            rotation={rotation}
            flipH={flipH}
            flipV={flipV}
          />
        )}

        {/* Left / Right Subtle Edge Navigation Arrows */}
        {totalCount > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPrev();
              }}
              aria-label="上一張圖片"
              className="absolute left-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[#18181B] backdrop-blur-md transition-all hover:bg-white hover:scale-105 focus-visible:outline-2 focus-visible:outline-[#E5A93B] dark:border-white/10 dark:bg-[#141419]/80 dark:text-[#F4F4F6] dark:hover:bg-[#1E1E26] cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNext();
              }}
              aria-label="下一張圖片"
              className="absolute right-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-white/80 text-[#18181B] backdrop-blur-md transition-all hover:bg-white hover:scale-105 focus-visible:outline-2 focus-visible:outline-[#E5A93B] dark:border-white/10 dark:bg-[#141419]/80 dark:text-[#F4F4F6] dark:hover:bg-[#1E1E26] cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      {/* Bottom Precision Control Toolbar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-4 border-t border-[#E2E2DC] bg-white px-4 dark:border-[#22222A] dark:bg-[#121216]">
        {/* Left: Position & Filename */}
        <div className="flex min-w-0 items-center gap-3 text-xs">
          <span className="font-mono font-medium text-[#18181B] dark:text-[#F4F4F6] whitespace-nowrap shrink-0">
            {String(currentIndex + 1).padStart(2, '0')} / {String(totalCount).padStart(2, '0')}
          </span>
          <span className="text-[#D4D4D8] dark:text-[#2E2E36]" aria-hidden="true">
            |
          </span>
          <span className="truncate font-medium text-[#3F3F46] dark:text-[#D4D4D8]" title={entry.path}>
            {entry.name}
          </span>
          {naturalDims && (
            <span className="hidden font-mono text-[#71717A] dark:text-[#8E8E98] md:inline whitespace-nowrap shrink-0">
              {naturalDims.width} × {naturalDims.height}
            </span>
          )}
        </div>

        {/* Center: Zoom & Transform Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            title="縮小 (-)"
            aria-label="縮小影像"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6] cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>

          {isEditingZoom ? (
            <input
              type="text"
              inputMode="numeric"
              autoFocus
              value={zoomInput}
              onChange={(e) => setZoomInput(e.target.value)}
              onBlur={commitZoomInput}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  // 避免中文／日文輸入法選字組字時誤觸送出
                  if (e.nativeEvent.isComposing || e.keyCode === 229) {
                    return;
                  }
                  commitZoomInput();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsEditingZoom(false);
                }
              }}
              aria-label="輸入縮放百分比"
              className="h-7 w-[58px] rounded-md border border-[#E5A93B] bg-white px-1.5 text-center font-mono text-xs text-[#18181B] focus:outline-none dark:bg-[#191920] dark:text-[#F4F4F6]"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setZoomInput(String(effectivePercent));
                setIsEditingZoom(true);
              }}
              title="點擊直接輸入縮放百分比（10–800%）"
              className="min-w-[54px] rounded-md px-2 py-1 text-center font-mono text-xs text-[#3F3F46] transition-colors hover:bg-[#F4F4F5] dark:text-[#D4D4D8] dark:hover:bg-[#22222A] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {effectivePercent}%
            </button>
          )}

          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            title="放大 (+)"
            aria-label="放大影像"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6] cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => applyFit('contain')}
            title="符合視窗 (0)"
            className={`hidden h-8 items-center rounded-md px-2 text-xs transition-colors sm:inline-flex whitespace-nowrap shrink-0 cursor-pointer ${
              fitMode === 'contain'
                ? 'bg-[#141417]/8 font-medium text-[#141417] dark:bg-white/10 dark:text-white'
                : 'text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#22222A]'
            }`}
          >
            <Maximize2 className="mr-1 h-3.5 w-3.5" />
            符合
          </button>

          <span className="mx-1 h-4 w-px bg-[#E4E4E7] dark:bg-[#26262E]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setRotation((r) => (r - 90) % 360)}
            title="逆時針旋轉 90°"
            aria-label="逆時針旋轉 90 度"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="順時針旋轉 90° (R)"
            aria-label="順時針旋轉 90 度"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#52525B] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6] cursor-pointer"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setFlipH((v) => !v)}
            title="水平翻轉"
            aria-label="水平翻轉"
            aria-pressed={flipH}
            className={`hidden h-8 w-8 items-center justify-center rounded-md transition-colors md:flex cursor-pointer ${
              flipH
                ? 'bg-[#E5A93B]/20 text-[#B87A14] dark:text-[#E5A93B]'
                : 'text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#22222A]'
            }`}
          >
            <FlipHorizontal2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setFlipV((v) => !v)}
            title="垂直翻轉"
            aria-label="垂直翻轉"
            aria-pressed={flipV}
            className={`hidden h-8 w-8 items-center justify-center rounded-md transition-colors md:flex cursor-pointer ${
              flipV
                ? 'bg-[#E5A93B]/20 text-[#B87A14] dark:text-[#E5A93B]'
                : 'text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#22222A]'
            }`}
          >
            <FlipVertical2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setShowChecker((v) => !v)}
            title="透明格紋背景"
            aria-label="切換透明格紋背景"
            aria-pressed={showChecker}
            className={`hidden h-8 w-8 items-center justify-center rounded-md transition-colors lg:flex cursor-pointer ${
              showChecker
                ? 'bg-[#E5A93B]/20 text-[#B87A14] dark:text-[#E5A93B]'
                : 'text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#22222A]'
            }`}
          >
            <Grid className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onChangeSamplingMode(nextSamplingMode(samplingMode))}
            title="切換縮放取樣模式（平滑 / 像素 / 銳利）"
            aria-label={`縮放取樣模式：${ZOOM_SAMPLING_LABELS[samplingMode]}，點擊切換`}
            className={`hidden h-8 items-center rounded-md px-2 text-xs transition-colors lg:inline-flex whitespace-nowrap shrink-0 cursor-pointer ${
              samplingMode !== 'smooth'
                ? 'bg-[#E5A93B]/20 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                : 'text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#22222A]'
            }`}
          >
            {ZOOM_SAMPLING_LABELS[samplingMode]}
          </button>

          <button
            type="button"
            onClick={() => setMagnifierEnabled((v) => !v)}
            title="切換局部放大鏡 (M 開關 / Shift+M 切換倍率)"
            aria-label="切換局部放大鏡"
            aria-pressed={magnifierEnabled}
            className={`hidden h-8 items-center gap-1 rounded-md px-2 text-xs transition-colors md:inline-flex whitespace-nowrap shrink-0 cursor-pointer ${
              magnifierEnabled
                ? 'bg-[#E5A93B]/20 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                : 'text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#22222A]'
            }`}
          >
            <SearchCode className="h-3.5 w-3.5" aria-hidden="true" />
            {magnifierEnabled ? `${magnifierZoom}×` : ''}
          </button>
        </div>

        {/* Right: Quick Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleStar}
            title="加入精選收藏 (S)"
            aria-label={isStarred ? '取消精選收藏' : '加入精選收藏'}
            aria-pressed={isStarred}
            className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
              isStarred
                ? 'text-[#D97706] dark:text-[#E5A93B]'
                : 'text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#8E8E98] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6]'
            }`}
          >
            <Star className={`h-4 w-4 ${isStarred ? 'fill-current' : ''}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            title="匯出副本（轉檔／品質／縮放）"
            aria-label="匯出副本（轉檔、品質與縮放）"
            className="hidden h-8 w-8 items-center justify-center rounded-md text-[#71717A] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#8E8E98] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6] sm:flex cursor-pointer"
          >
            <FileOutput className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onDownloadCurrent}
            title="提取下載此原圖"
            aria-label="提取下載此原圖"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#71717A] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B] dark:text-[#8E8E98] dark:hover:bg-[#22222A] dark:hover:text-[#F4F4F6] cursor-pointer"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onStartSlideshow}
            title="全螢幕幻燈片播放 (P)"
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
