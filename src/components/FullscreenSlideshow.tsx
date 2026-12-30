import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  ArchiveImageEntry,
  SlideshowSettings,
  SlideshowTransition,
  ZoomSamplingMode,
} from '../types/archive';
import { getSamplingImageStyle } from '../utils/sampling';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface FullscreenSlideshowProps {
  images: ArchiveImageEntry[];
  startIndex: number;
  archiveName: string;
  cache: ArchiveImageCache;
  settings: SlideshowSettings;
  samplingMode: ZoomSamplingMode;
  onUpdateSettings: (next: SlideshowSettings) => void;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

interface CrossfadeStage {
  activeLayer: 0 | 1;
  layerUrls: [string | null, string | null];
  layerKeys: [string, string];
  layerIds: [string | null, string | null];
}

const SPEED_PRESETS = [1.5, 3, 5, 8, 12];

export const FullscreenSlideshow: React.FC<FullscreenSlideshowProps> = ({
  images,
  startIndex,
  archiveName,
  cache,
  settings,
  samplingMode,
  onUpdateSettings,
  onIndexChange,
  onClose,
}) => {
  const samplingStyle = getSamplingImageStyle(samplingMode, 1);
  const rootRef = useRef<HTMLDivElement>(null);
  const [currentIndex, setCurrentIndex] = useState(startIndex);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);

  // 合併雙圖層狀態，避免在 setState updater 內呼叫其他 setState 造成併發錯位
  const [stage, setStage] = useState<CrossfadeStage>({
    activeLayer: 0,
    layerUrls: [null, null],
    layerKeys: ['init-0', 'init-1'],
    layerIds: [null, null],
  });
  const [isSlideReady, setIsSlideReady] = useState(false);
  const [slideReadyKey, setSlideReadyKey] = useState(0);

  const hudTimerRef = useRef<number | null>(null);
  const wasNativeFsRef = useRef(false);
  const manualFsToggleRef = useRef(false);
  const currentEntry = images[currentIndex] ?? images[0];

  // 保護目前雙圖層正在顯示的圖片，避免被 LRU 快取淘汰
  useEffect(() => {
    const protectedIds = stage.layerIds.filter((id): id is string => Boolean(id));
    if (protectedIds.length > 0) {
      cache.setProtectedFullIds(protectedIds);
    }
  }, [stage.layerIds, cache]);

  // 進入時嘗試開啟瀏覽器原生全螢幕（若處於受限 iframe 則優雅退回視窗全螢幕）
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = rootRef.current;
    if (el && el.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          wasNativeFsRef.current = true;
          setIsNativeFullscreen(true);
        })
        .catch(() => setIsNativeFullscreen(false));
    }

    const handleFsChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      const exitedUnexpectedly = wasNativeFsRef.current && !isFs && !manualFsToggleRef.current;
      wasNativeFsRef.current = isFs;
      manualFsToggleRef.current = false;
      setIsNativeFullscreen(isFs);
      // 若使用者按瀏覽器 Esc 退出原生全螢幕，直接一次關閉幻燈片
      if (exitedUnexpectedly) {
        onCloseRef.current();
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      if (document.fullscreenElement) {
        manualFsToggleRef.current = true;
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  const toggleNativeFullscreen = () => {
    const el = rootRef.current;
    if (!document.fullscreenElement && el?.requestFullscreen) {
      manualFsToggleRef.current = true;
      el.requestFullscreen().catch(() => {
        manualFsToggleRef.current = false;
      });
    } else if (document.fullscreenElement) {
      manualFsToggleRef.current = true;
      document.exitFullscreen().catch(() => {
        manualFsToggleRef.current = false;
      });
    }
  };

  // Auto-hide HUD after 2.8s of mouse stillness
  const wakeHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      if (!showSettingsDrawer) {
        setHudVisible(false);
      }
    }, 2800);
  }, [showSettingsDrawer]);

  useEffect(() => {
    wakeHud();
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, [wakeHud]);

  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;
  const currentEntryId = currentEntry?.id ?? null;

  // 解碼目前投影片並單次更新雙圖層狀態；待影像真正就緒後才啟動倒數計時
  useEffect(() => {
    if (!currentEntry || !currentEntryId) return;
    let cancelled = false;
    setIsSlideReady(false);

    const commitUrl = (url: string) => {
      if (cancelled) return;
      const stamp = Date.now();
      setStage((prev) => {
        const nextLayer: 0 | 1 = prev.activeLayer === 0 ? 1 : 0;
        const nextUrls: [string | null, string | null] =
          nextLayer === 0 ? [url, prev.layerUrls[1]] : [prev.layerUrls[0], url];
        const nextKeys: [string, string] =
          nextLayer === 0
            ? [`${currentEntryId}-${stamp}`, prev.layerKeys[1]]
            : [prev.layerKeys[0], `${currentEntryId}-${stamp}`];
        const nextIds: [string | null, string | null] =
          nextLayer === 0 ? [currentEntryId, prev.layerIds[1]] : [prev.layerIds[0], currentEntryId];
        return {
          activeLayer: nextLayer,
          layerUrls: nextUrls,
          layerKeys: nextKeys,
          layerIds: nextIds,
        };
      });
      setIsSlideReady(true);
      setSlideReadyKey((k) => k + 1);
    };

    const cached = cache.getCachedFullUrl(currentEntryId);
    if (cached) {
      commitUrl(cached);
    } else {
      cache
        .getFullUrl(currentEntry)
        .then(commitUrl)
        .catch(() => {
          // 若單張圖片解碼失敗，仍標記就緒避免自動播放卡死
          if (!cancelled) {
            setIsSlideReady(true);
            setSlideReadyKey((k) => k + 1);
          }
        });
    }

    // 預載接下來 2 張原圖以達零延遲轉場
    const upcoming: ArchiveImageEntry[] = [];
    if (images.length > 1) {
      upcoming.push(images[(currentIndex + 1) % images.length]);
      upcoming.push(images[(currentIndex + 2) % images.length]);
    }
    cache.prefetchFull(upcoming);
    onIndexChangeRef.current(currentIndex);

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEntryId, cache]);

  const stepNext = useCallback(() => {
    if (images.length <= 1) return;
    setCurrentIndex((prev) => {
      if (settings.shuffle) {
        let next = prev;
        let guard = 0;
        while (next === prev && guard < 10) {
          next = Math.floor(Math.random() * images.length);
          guard++;
        }
        return next;
      }
      if (prev + 1 >= images.length) {
        if (settings.loop) return 0;
        setIsPlaying(false);
        return prev;
      }
      return prev + 1;
    });
  }, [images.length, settings.shuffle, settings.loop]);

  const stepPrev = useCallback(() => {
    if (images.length <= 1) return;
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
  }, [images.length]);

  // 僅於目前投影片載入就緒後才啟動自動播放倒數
  useEffect(() => {
    if (!isPlaying || !isSlideReady || images.length <= 1) return;
    const ms = Math.max(1000, settings.intervalSec * 1000);
    const id = window.setTimeout(() => {
      stepNext();
    }, ms);
    return () => window.clearTimeout(id);
  }, [isPlaying, isSlideReady, slideReadyKey, settings.intervalSec, stepNext, images.length]);

  // Keyboard controls inside slideshow
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 保留瀏覽器原生組合鍵（如 Ctrl+A / Ctrl+D / Alt+←）
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
        wakeHud();
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        stepNext();
        wakeHud();
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        stepPrev();
        wakeHud();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onUpdateSettings({
          ...settings,
          intervalSec: Math.min(20, Number((settings.intervalSec + 1).toFixed(1))),
        });
        wakeHud();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onUpdateSettings({
          ...settings,
          intervalSec: Math.max(1, Number((settings.intervalSec - 1).toFixed(1))),
        });
        wakeHud();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, stepNext, stepPrev, wakeHud, settings, onUpdateSettings]);

  const getLayerClasses = (layerIndex: 0 | 1) => {
    const isActive = stage.activeLayer === layerIndex;
    if (settings.transition === 'none') {
      return isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none';
    }
    if (settings.transition === 'zoom-fade') {
      return isActive
        ? 'opacity-100 scale-100 z-10 transition-[opacity,transform] duration-700 ease-out'
        : 'opacity-0 scale-[1.035] z-0 pointer-events-none transition-[opacity,transform] duration-700 ease-out';
    }
    // Default smooth fade-in / fade-out crossfade
    return isActive
      ? 'opacity-100 z-10 transition-opacity duration-600 ease-in-out'
      : 'opacity-0 z-0 pointer-events-none transition-opacity duration-600 ease-in-out';
  };

  const transitionLabels: Array<{ id: SlideshowTransition; label: string }> = [
    { id: 'fade', label: '淡入淡出' },
    { id: 'zoom-fade', label: '柔焦微縮放' },
    { id: 'none', label: '直接切換' },
  ];

  return (
    <div
      ref={rootRef}
      onMouseMove={wakeHud}
      onClick={wakeHud}
      className={`fixed inset-0 z-50 flex flex-col bg-[#050507] text-[#F4F4F6] select-none ${
        hudVisible ? 'cursor-default' : 'cursor-none'
      }`}
    >
      {/* Top Countdown Progress Line */}
      <div className="absolute left-0 right-0 top-0 z-30 h-[2px] bg-white/10">
        {isPlaying && isSlideReady && images.length > 1 && (
          <div
            key={`${slideReadyKey}-${settings.intervalSec}`}
            className="h-full bg-[#E5A93B] origin-left"
            style={{
              animation: `slideshow-progress ${settings.intervalSec}s linear forwards`,
            }}
          />
        )}
      </div>

      <style>{`
        @keyframes slideshow-progress {
          from { transform: scaleX(0); }
          to { transform: scaleX(1); }
        }
      `}</style>

      {/* Dual-Layer Crossfade Stage */}
      <div className="relative flex-1 overflow-hidden">
        {([0, 1] as const).map((idx) => (
          <div
            key={idx}
            className={`absolute inset-0 flex items-center justify-center p-4 sm:p-8 ${getLayerClasses(idx)}`}
          >
            {stage.layerUrls[idx] && (
              <img
                key={stage.layerKeys[idx]}
                src={stage.layerUrls[idx]!}
                alt={currentEntry?.name ?? ''}
                referrerPolicy="no-referrer"
                style={samplingStyle}
                className="max-h-full max-w-full object-contain shadow-[0_24px_80px_rgba(0,0,0,0.7)]"
              />
            )}
          </div>
        ))}

        {/* Click Zones for Prev / Next */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            stepPrev();
            wakeHud();
          }}
          aria-label="上一張"
          className={`absolute left-5 top-1/2 z-20 -translate-y-1/2 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white backdrop-blur-md transition-opacity duration-200 hover:bg-black/80 cursor-pointer ${
            hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronLeft className="h-6 w-6" />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            stepNext();
            wakeHud();
          }}
          aria-label="下一張"
          className={`absolute right-5 top-1/2 z-20 -translate-y-1/2 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white backdrop-blur-md transition-opacity duration-200 hover:bg-black/80 cursor-pointer ${
            hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      {/* Top Scrim Header */}
      <div
        className={`absolute left-0 right-0 top-0 z-20 flex items-center justify-between gap-6 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-6 pb-10 pt-5 transition-opacity duration-200 ${
          hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-white">{currentEntry?.name}</p>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-xs text-white/65">
            <span>
              {String(currentIndex + 1).padStart(2, '0')} / {String(images.length).padStart(2, '0')}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{archiveName}</span>
            {currentEntry?.folder && (
              <>
                <span aria-hidden="true">/</span>
                <span className="truncate">{currentEntry.folder}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleNativeFullscreen();
            }}
            title={isNativeFullscreen ? '離開瀏覽器全螢幕' : '進入瀏覽器全螢幕'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-black/50 text-white/85 backdrop-blur-md transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
          >
            {isNativeFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="關閉幻燈片 (Esc)"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-black/50 px-3 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/15 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
            離開
          </button>
        </div>
      </div>

      {/* Bottom Floating Studio Control Dock */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute bottom-6 left-1/2 z-20 -translate-x-1/2 flex flex-col items-center gap-3 transition-opacity duration-200 ${
          hudVisible || showSettingsDrawer ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Expandable Speed & Transition Popover */}
        {showSettingsDrawer && (
          <div className="w-[340px] max-w-[92vw] rounded-xl border border-white/15 bg-[#121217]/95 p-4 backdrop-blur-xl shadow-2xl">
            <div className="space-y-4">
              {/* Speed Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/70">播放速度（每張停留時間）</span>
                  <span className="font-mono font-medium text-[#E5A93B]">
                    {settings.intervalSec} 秒
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {SPEED_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, intervalSec: sec })}
                      className={`h-8 rounded-md font-mono text-xs transition-colors cursor-pointer ${
                        settings.intervalSec === sec
                          ? 'bg-[#E5A93B] font-semibold text-[#0B0B0D]'
                          : 'bg-white/8 text-white/80 hover:bg-white/15'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={1}
                  max={15}
                  step={0.5}
                  value={settings.intervalSec}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, intervalSec: parseFloat(e.target.value) })
                  }
                  aria-label="播放間隔秒數"
                  className="w-full accent-[#E5A93B] cursor-pointer"
                />
              </div>

              {/* Transition Selector */}
              <div className="space-y-2">
                <span className="text-xs text-white/70">轉場效果</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {transitionLabels.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, transition: item.id })}
                      className={`h-8 rounded-md text-xs transition-colors whitespace-nowrap cursor-pointer ${
                        settings.transition === item.id
                          ? 'bg-white text-[#0B0B0D] font-medium'
                          : 'bg-white/8 text-white/80 hover:bg-white/15'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Primary Playback Bar */}
        <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#121217]/90 px-3 py-2 backdrop-blur-xl shadow-2xl">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E5A93B] px-3.5 text-xs font-semibold text-[#0B0B0D] transition-colors hover:bg-[#F0BA54] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
            {isPlaying ? '暫停' : '播放'}
          </button>

          <span className="mx-1 h-4 w-px bg-white/15" aria-hidden="true" />

          {/* Quick inline speed chips */}
          <div className="hidden items-center gap-1 sm:flex">
            {[2, 4, 7].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, intervalSec: sec })}
                className={`h-8 rounded-md px-2 font-mono text-xs transition-colors cursor-pointer ${
                  settings.intervalSec === sec
                    ? 'bg-white/20 text-white font-medium'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, loop: !settings.loop })}
            title={settings.loop ? '已開啟循環播放' : '循環播放'}
            className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
              settings.loop ? 'bg-white/15 text-[#E5A93B]' : 'text-white/65 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Repeat className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, shuffle: !settings.shuffle })}
            title={settings.shuffle ? '已開啟隨機播放' : '隨機播放'}
            className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
              settings.shuffle ? 'bg-white/15 text-[#E5A93B]' : 'text-white/65 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Shuffle className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowSettingsDrawer((s) => !s)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSettingsDrawer
                ? 'bg-white text-[#0B0B0D] font-medium'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            速度與轉場
          </button>
        </div>
      </div>
    </div>
  );
};
