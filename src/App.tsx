import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Calendar,
  Columns2,
  CopyCheck,
  FolderOpen,
  Info,
  Keyboard,
  LayoutGrid,
  Menu,
  Moon,
  PanelLeft,
  Play,
  RefreshCw,
  Search,
  Square,
  Star,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { ArchiveSidebar } from './components/ArchiveSidebar';
import { InspectorPanel } from './components/InspectorPanel';
import { PasswordModal, ShortcutsModal } from './components/Modals';
import { DialogToastContext } from './components/NativeDialog';
import { SingleViewer } from './components/SingleViewer';
import { WelcomeDropzone } from './components/WelcomeDropzone';

const CompareViewer = lazy(() =>
  import('./components/CompareViewer').then((mod) => ({ default: mod.CompareViewer }))
);
const DuplicateFinderModal = lazy(() =>
  import('./components/DuplicateFinderModal').then((mod) => ({
    default: mod.DuplicateFinderModal,
  }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((mod) => ({ default: mod.ExportModal }))
);
const FullscreenSlideshow = lazy(() =>
  import('./components/FullscreenSlideshow').then((mod) => ({
    default: mod.FullscreenSlideshow,
  }))
);
const GridGallery = lazy(() =>
  import('./components/GridGallery').then((mod) => ({ default: mod.GridGallery }))
);
const SpreadViewer = lazy(() =>
  import('./components/SpreadViewer').then((mod) => ({ default: mod.SpreadViewer }))
);
import type {
  ArchiveImageEntry,
  ExifMetadata,
  FilenameEncoding,
  GridDensity,
  HistogramData,
  ImageDimensions,
  LoadedArchive,
  NestedArchiveEntry,
  SlideshowSettings,
  SortKey,
  ViewMode,
  ZoomSamplingMode,
} from './types/archive';
import {
  ArchivePasswordRequiredError,
  createArchiveFromLooseFiles,
  exportStarredAsZip,
  formatBytes,
  isSupportedArchiveName,
  isSupportedImageName,
  parseArchiveFile,
  triggerDownload,
} from './utils/archiveParser';
import {
  commitDarkroomState,
  createDarkroomHistory,
  createDefaultDarkroomState,
  isDarkroomIdentity,
  redoDarkroomState,
  renderDarkroomBlob,
  undoDarkroomState,
  type DarkroomHistory,
  type DarkroomState,
} from './utils/darkroom';
import {
  collectDateBuckets,
  extractExifFromBlob,
  filterImagesByDate,
  sortImagesWithExif,
} from './utils/exif';
import { computeImageHistogram } from './utils/histogram';
import { buildSampleZipFile } from './utils/sampleArchive';
import { computeSpreadPair, getNextSpreadIndex, getPrevSpreadIndex } from './utils/spread';
import { ArchiveImageCache } from './utils/thumbnailEngine';

const PREFS_KEY = 'arcview-prefs-v1';
const THUMB_PREWARM_LIMIT = 200;
const EXIF_CONCURRENCY = 4;

interface SavedPrefs {
  darkMode: boolean;
  rtl: boolean;
  coverOffset: boolean;
  gridDensity: GridDensity;
  thumbCols: 1 | 2;
  samplingMode: ZoomSamplingMode;
  slideshow: SlideshowSettings;
}

const DEFAULT_PREFS: SavedPrefs = {
  darkMode: true,
  rtl: true,
  coverOffset: true,
  gridDensity: 'standard',
  thumbCols: 2,
  samplingMode: 'smooth',
  slideshow: {
    intervalSec: 4,
    transition: 'fade',
    loop: true,
    shuffle: false,
  },
};

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      slideshow: {
        ...DEFAULT_PREFS.slideshow,
        ...(parsed.slideshow ?? {}),
      },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export default function App() {
  const [prefs, setPrefs] = useState<SavedPrefs>(loadPrefs);

  const [archives, setArchives] = useState<LoadedArchive[]>([]);
  const [activeArchiveId, setActiveArchiveId] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('name-asc');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [showDatePopover, setShowDatePopover] = useState<boolean>(false);
  const [dateInput, setDateInput] = useState<string>('');
  const [exifMap, setExifMap] = useState<Record<string, ExifMetadata>>({});
  const [isIndexingExif, setIsIndexingExif] = useState<boolean>(false);
  const [exifIndexedCount, setExifIndexedCount] = useState<number>(0);
  const [onlyStarred, setOnlyStarred] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>('single');

  const [showSidebar, setShowSidebar] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [showInspector, setShowInspector] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1180 : true
  );
  const [showMobileMenu, setShowMobileMenu] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState<boolean>(false);
  const [inspectorTab, setInspectorTab] = useState<'info' | 'darkroom'>('info');
  const [slideshowOpen, setSlideshowOpen] = useState<boolean>(false);

  const [darkroomHistoryMap, setDarkroomHistoryMap] = useState<Record<string, DarkroomHistory>>({});
  const [darkroomPreviewUrl, setDarkroomPreviewUrl] = useState<string | null>(null);
  const [isRenderingDarkroom, setIsRenderingDarkroom] = useState<boolean>(false);
  const darkroomPreviewUrlRef = useRef<string | null>(null);

  const exifGenRef = useRef<number>(0);

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [isLoadingSample, setIsLoadingSample] = useState<boolean>(false);
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);
  const [toastPaused, setToastPaused] = useState<boolean>(false);

  const [passwordPrompt, setPasswordPrompt] = useState<{
    file: File;
    isWrongPassword: boolean;
    parentArchiveName?: string;
  } | null>(null);

  const [currentDims, setCurrentDims] = useState<ImageDimensions | null>(null);
  const [currentHistogram, setCurrentHistogram] = useState<HistogramData | null>(null);
  const [thumbReadyCount, setThumbReadyCount] = useState<number>(0);

  const cacheRef = useRef<ArchiveImageCache | null>(null);
  if (!cacheRef.current) {
    cacheRef.current = new ArchiveImageCache();
  }
  const cache = cacheRef.current;

  const archiveInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef<number>(0);

  // Sync dark mode class on <html> and save preferences
  useEffect(() => {
    document.documentElement.classList.toggle('dark', prefs.darkMode);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota errors
    }
  }, [prefs]);

  // Cleanup all Object URLs on unmount
  useEffect(() => {
    return () => {
      cache.disposeAll();
    };
  }, [cache]);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    setToastPaused(false);
  }, []);

  // 一般通知 3.2 秒自動關閉（滑鼠懸停或焦點進入時暫停）；錯誤通知維持顯示直到手動關閉
  useEffect(() => {
    if (!toast || toast.isError || toastPaused) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast, toastPaused]);

  const activeArchive = useMemo(
    () => archives.find((a) => a.id === activeArchiveId) ?? null,
    [archives, activeArchiveId]
  );

  // 動態更新 SPA 頁面標題以符合無障礙 2.4.2
  useEffect(() => {
    document.title = activeArchive
      ? `${activeArchive.name} — 映匣 ArcView`
      : '映匣 ArcView — 壓縮檔直覽看圖軟體';
  }, [activeArchive?.name]);

  const activeId = activeArchive?.id ?? null;
  const activeImages = activeArchive?.images ?? null;

  // 僅於切換壓縮檔時啟動縮圖預產並追蹤進度，避免標記精選時重複執行
  useEffect(() => {
    if (!activeId || !activeImages) {
      setThumbReadyCount(0);
      return;
    }

    const targets = activeImages.slice(0, THUMB_PREWARM_LIMIT);
    const targetIds = new Set(targets.map((img) => img.id));
    const readyIds = new Set<string>();

    for (const img of targets) {
      if (cache.getCachedThumbUrl(img.id)) {
        readyIds.add(img.id);
      }
    }
    setThumbReadyCount(readyIds.size);

    cache.pregenerateThumbnails(activeImages, THUMB_PREWARM_LIMIT);

    const unsub = cache.subscribeThumb((id) => {
      if (targetIds.has(id) && !readyIds.has(id)) {
        readyIds.add(id);
        setThumbReadyCount(readyIds.size);
      }
    });

    return unsub;
  }, [activeId, activeImages, cache]);

  const thumbTargetCount = activeImages ? Math.min(activeImages.length, THUMB_PREWARM_LIMIT) : 0;

  const starredSet = useMemo(
    () => new Set(activeArchive?.starredIds ?? []),
    [activeArchive]
  );

  const filteredImages = useMemo(() => {
    if (!activeArchive) return [];
    const q = searchQuery.trim().toLowerCase();
    const baseList = activeArchive.images.filter((img) => {
      if (selectedFolder) {
        const inFolder =
          img.folder === selectedFolder || img.folder.startsWith(`${selectedFolder}/`);
        if (!inFolder) return false;
      }
      if (onlyStarred && !starredSet.has(img.id)) return false;
      if (q && !img.path.toLowerCase().includes(q)) return false;
      return true;
    });
    const dateFiltered = filterImagesByDate(baseList, exifMap, dateFilter);
    return sortImagesWithExif(dateFiltered, sortKey, exifMap);
  }, [activeArchive, selectedFolder, onlyStarred, starredSet, searchQuery, dateFilter, exifMap, sortKey]);

  const dateStats = useMemo(() => {
    if (!activeArchive) return { buckets: [] as Array<{ dateKey: string; count: number }>, noDateCount: 0 };
    return collectDateBuckets(activeArchive.images, exifMap);
  }, [activeArchive, exifMap]);

  const [selectedIdMap, setSelectedIdMap] = useState<Record<string, string>>({});

  const currentIndex = useMemo(() => {
    if (!activeArchive || filteredImages.length === 0) return 0;
    const targetId = selectedIdMap[activeArchive.id] ?? activeArchive.lastSelectedId;
    const idx = filteredImages.findIndex((i) => i.id === targetId);
    return idx >= 0 ? idx : 0;
  }, [activeArchive, filteredImages, selectedIdMap]);

  const currentEntry: ArchiveImageEntry | null = filteredImages[currentIndex] ?? null;
  const currentExif: ExifMetadata | null = currentEntry ? exifMap[currentEntry.id] ?? null : null;
  const currentDarkroomHistory = currentEntry
    ? darkroomHistoryMap[currentEntry.id] ?? null
    : null;
  const currentDarkroomState: DarkroomState =
    currentDarkroomHistory?.present ?? createDefaultDarkroomState();
  const hasCurrentDarkroomEdits = !isDarkroomIdentity(currentDarkroomState);

  const handleCommitDarkroom = useCallback(
    (next: DarkroomState) => {
      if (!currentEntry) return;
      setDarkroomHistoryMap((prev) => {
        const base = prev[currentEntry.id] ?? createDarkroomHistory();
        return { ...prev, [currentEntry.id]: commitDarkroomState(base, next) };
      });
    },
    [currentEntry]
  );

  const handleUndoDarkroom = useCallback(() => {
    if (!currentEntry) return;
    setDarkroomHistoryMap((prev) => {
      const base = prev[currentEntry.id];
      if (!base) return prev;
      return { ...prev, [currentEntry.id]: undoDarkroomState(base) };
    });
  }, [currentEntry]);

  const handleRedoDarkroom = useCallback(() => {
    if (!currentEntry) return;
    setDarkroomHistoryMap((prev) => {
      const base = prev[currentEntry.id];
      if (!base) return prev;
      return { ...prev, [currentEntry.id]: redoDarkroomState(base) };
    });
  }, [currentEntry]);

  // 暗房預覽：120ms debounce 產生代理預覽 ObjectURL，渲染中保留舊畫面防閃爍，並釋放舊 URL
  useEffect(() => {
    if (!currentEntry || !hasCurrentDarkroomEdits) {
      if (darkroomPreviewUrlRef.current) {
        URL.revokeObjectURL(darkroomPreviewUrlRef.current);
        darkroomPreviewUrlRef.current = null;
      }
      setDarkroomPreviewUrl(null);
      setIsRenderingDarkroom(false);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    setIsRenderingDarkroom(true);
    const timer = window.setTimeout(() => {
      currentEntry
        .loadBlob()
        .then((blob) =>
          renderDarkroomBlob(blob, currentDarkroomState, {
            maxEdge: 1400,
            format: 'image/jpeg',
            quality: 0.92,
            signal,
          })
        )
        .then(({ blob }) => {
          if (signal.aborted) return;
          const nextUrl = URL.createObjectURL(blob);
          if (darkroomPreviewUrlRef.current) {
            URL.revokeObjectURL(darkroomPreviewUrlRef.current);
          }
          darkroomPreviewUrlRef.current = nextUrl;
          setDarkroomPreviewUrl(nextUrl);
          setIsRenderingDarkroom(false);
        })
        .catch(() => {
          if (!signal.aborted) setIsRenderingDarkroom(false);
        });
    }, 120);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [currentEntry, currentDarkroomState, hasCurrentDarkroomEdits]);

  useEffect(() => {
    return () => {
      if (darkroomPreviewUrlRef.current) {
        URL.revokeObjectURL(darkroomPreviewUrlRef.current);
        darkroomPreviewUrlRef.current = null;
      }
    };
  }, []);

  // 切換壓縮檔時取消先前的背景 EXIF 索引並重置篩選狀態
  useEffect(() => {
    exifGenRef.current += 1;
    setIsIndexingExif(false);
    setExifIndexedCount(0);
    setDateFilter('');
    setDateInput('');
    setShowDatePopover(false);
  }, [activeId]);

  // 當前顯示圖片即時解析 EXIF 供右側資訊面板顯示
  useEffect(() => {
    if (!currentEntry || exifMap[currentEntry.id]) return;
    let cancelled = false;
    currentEntry
      .loadBlob()
      .then((blob) => extractExifFromBlob(blob))
      .then((info) => {
        if (!cancelled) {
          setExifMap((prev) => (prev[currentEntry.id] ? prev : { ...prev, [currentEntry.id]: info }));
        }
      })
      .catch(() => {
        // 單張 EXIF 讀取失敗時略過
      });
    return () => {
      cancelled = true;
    };
  }, [currentEntry, exifMap]);

  const startExifIndexing = useCallback(
    async (force = false) => {
      if (!activeArchive || activeArchive.images.length === 0) return;
      const gen = ++exifGenRef.current;
      const targets = force
        ? activeArchive.images
        : activeArchive.images.filter((img) => !exifMap[img.id]);

      if (targets.length === 0) {
        setExifIndexedCount(activeArchive.images.length);
        setIsIndexingExif(false);
        return;
      }

      setIsIndexingExif(true);
      let completed = activeArchive.images.length - targets.length;
      setExifIndexedCount(completed);

      let cursor = 0;
      const workers = Array.from({ length: Math.min(EXIF_CONCURRENCY, targets.length) }, async () => {
        while (cursor < targets.length) {
          if (exifGenRef.current !== gen) return;
          const idx = cursor++;
          const img = targets[idx];
          try {
            const blob = await img.loadBlob();
            const meta = await extractExifFromBlob(blob);
            if (exifGenRef.current !== gen) return;
            setExifMap((prev) => ({ ...prev, [img.id]: meta }));
          } catch {
            if (exifGenRef.current !== gen) return;
            setExifMap((prev) => ({
              ...prev,
              [img.id]: { dateTaken: null, dateKey: null },
            }));
          } finally {
            if (exifGenRef.current === gen) {
              completed += 1;
              setExifIndexedCount(completed);
            }
          }
        }
      });

      await Promise.all(workers);
      if (exifGenRef.current === gen) {
        setIsIndexingExif(false);
      }
    },
    [activeArchive, exifMap]
  );

  // 使用者開啟日期篩選面板或選擇拍攝日期排序時，自動啟動背景 EXIF 索引
  useEffect(() => {
    if (!activeArchive) return;
    if (showDatePopover || sortKey === 'date-desc' || sortKey === 'date-asc') {
      const hasUnindexed = activeArchive.images.some((img) => !exifMap[img.id]);
      if (hasUnindexed && !isIndexingExif) {
        void startExifIndexing(false);
      }
    }
    // 僅在切換視窗/排序/壓縮檔時觸發
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, showDatePopover, sortKey]);

  // Prefetch next & previous full-res images for instant flipping
  useEffect(() => {
    if (filteredImages.length <= 1) return;
    const neighbors: ArchiveImageEntry[] = [];
    if (currentIndex + 1 < filteredImages.length) neighbors.push(filteredImages[currentIndex + 1]);
    if (currentIndex + 2 < filteredImages.length) neighbors.push(filteredImages[currentIndex + 2]);
    if (currentIndex - 1 >= 0) neighbors.push(filteredImages[currentIndex - 1]);
    cache.prefetchFull(neighbors);
  }, [currentIndex, filteredImages, cache]);

  // Reset inspector metrics when switching image
  useEffect(() => {
    setCurrentDims(null);
    setCurrentHistogram(null);
  }, [currentEntry?.id]);

  // 同步目前顯示原圖至快取保護清單，避免被 LRU 淘汰（幻燈片開啟時由幻燈片元件接管）
  useEffect(() => {
    if (slideshowOpen) return;
    if (viewMode === 'spread' && filteredImages.length > 0) {
      const [firstIdx, secondIdx] = computeSpreadPair(
        filteredImages.length,
        currentIndex,
        prefs.coverOffset
      );
      const ids: string[] = [];
      if (filteredImages[firstIdx]) ids.push(filteredImages[firstIdx].id);
      if (secondIdx !== null && filteredImages[secondIdx]) {
        ids.push(filteredImages[secondIdx].id);
      }
      cache.setProtectedFullIds(ids);
    } else if (currentEntry) {
      cache.setProtectedFullIds([currentEntry.id]);
    } else {
      cache.setProtectedFullIds([]);
    }
  }, [slideshowOpen, viewMode, filteredImages, currentIndex, prefs.coverOffset, currentEntry, cache]);

  const selectImageById = useCallback(
    (imageId: string) => {
      if (!activeArchiveId) return;
      setSelectedIdMap((prev) =>
        prev[activeArchiveId] === imageId ? prev : { ...prev, [activeArchiveId]: imageId }
      );
    },
    [activeArchiveId]
  );

  const selectImageByIndex = useCallback(
    (nextIdx: number) => {
      if (filteredImages.length === 0) return;
      const clamped = ((nextIdx % filteredImages.length) + filteredImages.length) % filteredImages.length;
      selectImageById(filteredImages[clamped].id);
    },
    [filteredImages, selectImageById]
  );

  const handleFilesIngest = useCallback(
    async (fileList: FileList | File[], password?: string, parentArchiveName?: string) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const archiveFiles = files.filter((f) => isSupportedArchiveName(f.name));
      const looseImages = files.filter((f) => !isSupportedArchiveName(f.name) && isSupportedImageName(f.name));

      if (archiveFiles.length === 0 && looseImages.length === 0) {
        showToast('未偵測到支援的壓縮檔（ZIP / RAR / 7Z / CBZ / CBR / CB7 / EPUB / TAR）或圖片檔案', true);
        return;
      }

      setIsParsing(true);
      const newlyLoaded: LoadedArchive[] = [];

      try {
        for (const arcFile of archiveFiles) {
          try {
            const parsed = await parseArchiveFile(arcFile, 'auto', parentArchiveName, password);
            if (parsed.images.length === 0 && parsed.nestedArchives.length === 0) {
              showToast(`「${arcFile.name}」內沒有找到任何圖片檔案`, true);
              continue;
            }
            newlyLoaded.push(parsed);
          } catch (err) {
            if (err instanceof ArchivePasswordRequiredError) {
              setPasswordPrompt({
                file: err.file,
                isWrongPassword: err.isWrongPassword,
                parentArchiveName,
              });
              return;
            }
            const msg = err instanceof Error ? err.message : '解析壓縮檔失敗';
            showToast(`讀取「${arcFile.name}」失敗：${msg}`, true);
          }
        }

        if (looseImages.length > 0) {
          const virtualArc = createArchiveFromLooseFiles(looseImages);
          if (virtualArc.images.length > 0) {
            newlyLoaded.push(virtualArc);
          }
        }

        if (newlyLoaded.length > 0) {
          const first = newlyLoaded[0];
          setArchives((prev) => [...newlyLoaded, ...prev]);
          setActiveArchiveId(first.id);
          setSelectedFolder('');
          setSearchQuery('');
          setOnlyStarred(false);
          if (window.innerWidth >= 768) {
            setShowSidebar(true);
          }
          if (viewMode === 'grid' && first.images.length <= 2) {
            setViewMode('single');
          }
          showToast(
            `已開啟「${first.name}」，共 ${first.images.length} 張圖片`
          );
        }
      } finally {
        setIsParsing(false);
      }
    },
    [showToast, viewMode]
  );

  const handleLoadSampleArchive = useCallback(async () => {
    setIsLoadingSample(true);
    try {
      const sampleZip = await buildSampleZipFile();
      await handleFilesIngest([sampleZip]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '載入範例壓縮檔失敗', true);
    } finally {
      setIsLoadingSample(false);
    }
  }, [handleFilesIngest, showToast]);

  const handleDownloadSampleArchive = useCallback(async () => {
    try {
      const sampleZip = await buildSampleZipFile();
      triggerDownload(sampleZip, sampleZip.name);
      showToast('已開始下載範例 ZIP，您可直接拖回視窗測試！');
    } catch {
      showToast('無法建立範例壓縮檔', true);
    }
  }, [showToast]);

  const handleOpenNestedArchive = useCallback(
    async (nested: NestedArchiveEntry) => {
      try {
        setIsParsing(true);
        const file = await nested.loadFile();
        await handleFilesIngest([file], undefined, activeArchive?.name);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '無法開啟內嵌壓縮檔', true);
      } finally {
        setIsParsing(false);
      }
    },
    [handleFilesIngest, activeArchive?.name, showToast]
  );

  const handleChangeEncoding = useCallback(
    async (encoding: FilenameEncoding) => {
      if (!activeArchive?.sourceFile) return;
      setIsParsing(true);
      try {
        // 紀錄原本已精選與目前選取圖片的 archiveOrder，重解析後還原對應的新 ID
        const oldStarredSet = new Set(activeArchive.starredIds);
        const starredOrders = new Set<number>();
        let selectedOrder: number | null = null;
        const oldSelectedId = selectedIdMap[activeArchive.id] ?? activeArchive.lastSelectedId;

        for (const img of activeArchive.images) {
          if (oldStarredSet.has(img.id)) starredOrders.add(img.archiveOrder);
          if (img.id === oldSelectedId) selectedOrder = img.archiveOrder;
        }

        const reparsed = await parseArchiveFile(
          activeArchive.sourceFile,
          encoding,
          activeArchive.parentArchiveName
        );

        const restoredStarredIds = reparsed.images
          .filter((img) => starredOrders.has(img.archiveOrder))
          .map((img) => img.id);
        const restoredSelectedImg =
          selectedOrder !== null
            ? reparsed.images.find((img) => img.archiveOrder === selectedOrder)
            : undefined;

        const nextArchive: LoadedArchive = {
          ...reparsed,
          starredIds: restoredStarredIds,
          lastSelectedId: restoredSelectedImg?.id ?? reparsed.lastSelectedId,
        };

        cache.revokeArchive(activeArchive.id);
        setArchives((prev) =>
          prev.map((a) => (a.id === activeArchive.id ? nextArchive : a))
        );
        setSelectedIdMap((prev) => {
          const next = { ...prev };
          delete next[activeArchive.id];
          if (restoredSelectedImg) {
            next[nextArchive.id] = restoredSelectedImg.id;
          }
          return next;
        });
        setActiveArchiveId(nextArchive.id);
        setSelectedFolder('');
        showToast(`已使用 ${encoding.toUpperCase()} 重新解析檔名`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '重新解析失敗', true);
      } finally {
        setIsParsing(false);
      }
    },
    [activeArchive, selectedIdMap, cache, showToast]
  );

  const handleCloseArchive = useCallback(
    (archiveId: string) => {
      cache.revokeArchive(archiveId);
      setDarkroomHistoryMap((prev) => {
        const next: Record<string, DarkroomHistory> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(archiveId)) next[k] = v;
        }
        return next;
      });
      setArchives((prev) => {
        const remaining = prev.filter((a) => a.id !== archiveId);
        if (activeArchiveId === archiveId) {
          setActiveArchiveId(remaining[0]?.id ?? null);
          setSelectedFolder('');
          setSearchQuery('');
          setOnlyStarred(false);
        }
        return remaining;
      });
    },
    [activeArchiveId, cache]
  );

  const handleAddKeptToStarred = useCallback(
    (keptIds: string[]) => {
      if (!activeArchiveId) return;
      setArchives((prev) =>
        prev.map((a) => {
          if (a.id !== activeArchiveId) return a;
          const merged = new Set([...a.starredIds, ...keptIds]);
          return { ...a, starredIds: Array.from(merged) };
        })
      );
    },
    [activeArchiveId]
  );

  const handleToggleStar = useCallback(
    (imageId?: string) => {
      const targetId = imageId ?? currentEntry?.id;
      if (!activeArchiveId || !targetId) return;
      setArchives((prev) =>
        prev.map((a) => {
          if (a.id !== activeArchiveId) return a;
          const exists = a.starredIds.includes(targetId);
          return {
            ...a,
            starredIds: exists
              ? a.starredIds.filter((id) => id !== targetId)
              : [...a.starredIds, targetId],
          };
        })
      );
    },
    [activeArchiveId, currentEntry?.id]
  );

  const handleDownloadImage = useCallback(
    async (entry: ArchiveImageEntry) => {
      try {
        const blob = await entry.loadBlob();
        triggerDownload(blob, entry.name);
        showToast(`已提取原圖：${entry.name}`);
      } catch {
        showToast('提取圖片失敗', true);
      }
    },
    [showToast]
  );

  const handleCopyCurrentImage = useCallback(async (): Promise<boolean> => {
    if (!currentEntry) return false;
    try {
      const blob = await currentEntry.loadBlob();
      if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        // 若原始圖片已為 PNG 則直接寫入剪貼簿，避免重複解碼與重繪
        let pngBlob: Blob | null = blob.type === 'image/png' ? blob : null;
        if (!pngBlob) {
          const bitmap = await createImageBitmap(blob);
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(bitmap, 0, 0);
          bitmap.close();
          pngBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/png')
          );
        }
        if (pngBlob) {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
          showToast('已複製圖片到剪貼簿');
          return true;
        }
      }
    } catch {
      // fallback message below
    }
    showToast('瀏覽器限制無法直接複製圖片，請改用「提取單張原圖」', true);
    return false;
  }, [currentEntry, showToast]);

  const handleCopySourcePath = useCallback(async () => {
    if (!activeArchive || !currentEntry) return;
    const sourceText =
      activeArchive.format === 'folder' || activeArchive.format === 'files'
        ? currentEntry.path
        : `${activeArchive.name} :: ${currentEntry.path}`;
    try {
      await navigator.clipboard.writeText(sourceText);
      showToast(`已複製路徑：${sourceText}`);
    } catch {
      showToast('瀏覽器限制無法寫入剪貼簿', true);
    }
  }, [activeArchive, currentEntry, showToast]);

  const handleExportStarredZip = useCallback(async () => {
    if (!activeArchive || activeArchive.starredIds.length === 0) return;
    setIsExportingZip(true);
    try {
      await exportStarredAsZip(activeArchive);
      showToast(`已匯出 ${activeArchive.starredIds.length} 張精選圖片為 ZIP`);
    } catch {
      showToast('匯出精選 ZIP 失敗', true);
    } finally {
      setIsExportingZip(false);
    }
  }, [activeArchive, showToast]);

  const handleImageLoaded = useCallback((imgEl: HTMLImageElement, dims: ImageDimensions) => {
    setCurrentDims(dims);
    setCurrentHistogram(computeImageHistogram(imgEl));
  }, []);

  // 全域剪貼簿貼上圖片（焦點不在輸入框時直接建立虛擬相簿檢視）
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
            const file = new File(
              [blob],
              blob.name && blob.name !== 'image.png'
                ? blob.name
                : `貼上圖片_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`,
              { type: blob.type }
            );
            imageFiles.push(file);
          }
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleFilesIngest(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFilesIngest]);

  // Global keyboard shortcuts (disabled while Slideshow / modals are open)
  useEffect(() => {
    if (slideshowOpen || passwordPrompt || showExportModal || showDuplicateModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setShowShortcuts((s) => !s);
        return;
      }
      if (e.key === 'Escape') {
        setShowShortcuts(false);
        setShowMobileMenu(false);
        setShowDatePopover(false);
        return;
      }
      // 快捷鍵說明視窗開啟時僅保留上方的 ? 與 Esc
      if (showShortcuts) return;
      if (!activeArchive || filteredImages.length === 0) return;

      // 暗房復原／重做快捷鍵（Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y）
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (inspectorTab === 'darkroom') {
          e.preventDefault();
          if (e.shiftKey) handleRedoDarkroom();
          else handleUndoDarkroom();
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        if (inspectorTab === 'darkroom') {
          e.preventDefault();
          handleRedoDarkroom();
          return;
        }
      }

      // Ctrl+C / Cmd+C（保留文字選取時的原生複製）與 Ctrl+Shift+C 複製路徑
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (e.shiftKey) {
          e.preventDefault();
          void handleCopySourcePath();
          return;
        }
        const selection = window.getSelection()?.toString() ?? '';
        if (!selection) {
          e.preventDefault();
          void handleCopyCurrentImage();
        }
        return;
      }

      // 其餘皆為單鍵快捷鍵：保留 Ctrl+V 貼上、Ctrl+S、Alt+← 等瀏覽器原生組合鍵
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        if (viewMode === 'spread') {
          const nextIdx = prefs.rtl
            ? getPrevSpreadIndex(filteredImages.length, currentIndex, prefs.coverOffset)
            : getNextSpreadIndex(filteredImages.length, currentIndex, prefs.coverOffset);
          selectImageByIndex(nextIdx);
        } else {
          selectImageByIndex(currentIndex + 1);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        if (viewMode === 'spread') {
          const nextIdx = prefs.rtl
            ? getNextSpreadIndex(filteredImages.length, currentIndex, prefs.coverOffset)
            : getPrevSpreadIndex(filteredImages.length, currentIndex, prefs.coverOffset);
          selectImageByIndex(nextIdx);
        } else {
          selectImageByIndex(currentIndex - 1);
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectImageByIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectImageByIndex(filteredImages.length - 1);
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'F5') {
        e.preventDefault();
        setSlideshowOpen(true);
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        setViewMode('grid');
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        setViewMode('spread');
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        setViewMode('compare');
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        setViewMode('single');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleToggleStar();
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        setShowInspector((s) => !s);
      } else if (e.key === '[') {
        e.preventDefault();
        setShowSidebar((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    slideshowOpen,
    passwordPrompt,
    showExportModal,
    showDuplicateModal,
    showShortcuts,
    inspectorTab,
    activeArchive,
    filteredImages.length,
    viewMode,
    currentIndex,
    prefs.rtl,
    prefs.coverOffset,
    selectImageByIndex,
    handleToggleStar,
    handleCopyCurrentImage,
    handleCopySourcePath,
    handleUndoDarkroom,
    handleRedoDarkroom,
  ]);

  // Global drag-and-drop handlers
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFilesIngest(e.dataTransfer.files);
    }
  };

  const openArchivePicker = () => archiveInputRef.current?.click();
  const openFolderPicker = () => folderInputRef.current?.click();

  // 對話框開啟時通知改由 NativeDialog 渲染於對話框內
  const isDialogOpen =
    (showExportModal && !!currentEntry) ||
    (showDuplicateModal && !!activeArchive) ||
    !!passwordPrompt ||
    showShortcuts;

  // 通知隨對話框開關搬移容器時不會觸發 mouseleave／blur，需主動解除暫停以免永不自動關閉
  useEffect(() => {
    setToastPaused(false);
  }, [isDialogOpen]);

  const toastNode = toast ? (
    <div
      role={toast.isError ? 'alert' : 'status'}
      aria-live={toast.isError ? 'assertive' : 'polite'}
      onMouseEnter={() => setToastPaused(true)}
      onMouseLeave={() => setToastPaused(false)}
      onFocus={() => setToastPaused(true)}
      onBlur={() => setToastPaused(false)}
      className={`pointer-events-auto flex max-w-[min(90vw,30rem)] items-center gap-2.5 rounded-lg border px-4 py-2 text-xs font-medium shadow-xl backdrop-blur-md ${
        toast.isError
          ? 'border-red-500/40 bg-red-950/95 text-red-100'
          : 'border-white/15 bg-[#16161C]/95 text-[#F4F4F6]'
      }`}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="關閉通知"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-[#E5A93B] cursor-pointer"
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#F6F6F3] text-[#141417] dark:bg-[#0B0B0D] dark:text-[#EDEDEF]"
    >
      {/* Hidden File & Folder Inputs */}
      <input
        ref={archiveInputRef}
        type="file"
        multiple
        accept=".zip,.cbz,.rar,.cbr,.7z,.cb7,.epub,.tar,.tar.gz,.tgz,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFilesIngest(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFilesIngest(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#E2E2DC] bg-white px-5 dark:border-[#22222A] dark:bg-[#111115]">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveArchiveId(null)}
          className="font-display text-lg font-semibold tracking-tight text-[#141417] transition-opacity hover:opacity-80 dark:text-[#F4F4F6] whitespace-nowrap shrink-0 cursor-pointer"
        >
          映匣 ArcView
        </button>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav className="hidden items-center gap-6 text-sm text-[#52525B] dark:text-[#A1A1AA] md:flex">
          <button
            type="button"
            onClick={openArchivePicker}
            className="transition-colors hover:text-[#141417] dark:hover:text-[#F4F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            開啟壓縮檔
          </button>
          <button
            type="button"
            onClick={openFolderPicker}
            className="transition-colors hover:text-[#141417] dark:hover:text-[#F4F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            開啟資料夾
          </button>
          <button
            type="button"
            onClick={handleLoadSampleArchive}
            className="transition-colors hover:text-[#141417] dark:hover:text-[#F4F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            範例相簿
          </button>
          <button
            type="button"
            onClick={() => setShowShortcuts(true)}
            className="transition-colors hover:text-[#141417] dark:hover:text-[#F4F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            快捷鍵
          </button>
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, darkMode: !p.darkMode }))}
            className="inline-flex items-center gap-1.5 transition-colors hover:text-[#141417] dark:hover:text-[#F4F4F6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {prefs.darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {prefs.darkMode ? '淺色紙面' : '暗房深色'}
          </button>
        </nav>

        {/* Zone 3: Single Primary Action + Mobile Menu Toggle */}
        <div className="relative flex items-center gap-2 shrink-0">
          {activeArchive && filteredImages.length > 0 ? (
            <button
              type="button"
              onClick={() => setSlideshowOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#141417] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] whitespace-nowrap shrink-0 cursor-pointer sm:px-4"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              全螢幕幻燈片
            </button>
          ) : (
            <button
              type="button"
              onClick={openArchivePicker}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#141417] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] whitespace-nowrap shrink-0 cursor-pointer sm:px-4"
            >
              <Archive className="h-3.5 w-3.5" />
              開啟壓縮檔
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowMobileMenu((v) => !v)}
            aria-label={showMobileMenu ? '關閉選單' : '開啟選單'}
            aria-expanded={showMobileMenu}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCDCD5] text-[#52525B] transition-colors hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1E1E26] md:hidden cursor-pointer"
          >
            {showMobileMenu ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>

          {showMobileMenu && (
            <>
              <div
                onClick={() => setShowMobileMenu(false)}
                className="fixed inset-0 z-30 md:hidden"
              />
              <div className="absolute right-0 top-12 z-40 w-48 rounded-xl border border-[#E2E2DC] bg-white p-1.5 shadow-xl dark:border-[#262630] dark:bg-[#141419] md:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    openArchivePicker();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#27272A] hover:bg-[#F4F4F5] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F28] cursor-pointer"
                >
                  <Archive className="h-3.5 w-3.5" />
                  開啟壓縮檔
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    openFolderPicker();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#27272A] hover:bg-[#F4F4F5] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F28] cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  開啟資料夾
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    void handleLoadSampleArchive();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#27272A] hover:bg-[#F4F4F5] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F28] cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  範例相簿
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    setShowShortcuts(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#27272A] hover:bg-[#F4F4F5] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F28] cursor-pointer"
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  快捷鍵
                </button>
                <div className="my-1 border-t border-[#ECECE8] dark:border-[#22222A]" />
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenu(false);
                    setPrefs((p) => ({ ...p, darkMode: !p.darkMode }));
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#27272A] hover:bg-[#F4F4F5] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F28] cursor-pointer"
                >
                  {prefs.darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  {prefs.darkMode ? '切換淺色紙面' : '切換暗房深色'}
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Secondary Workspace Toolbar — Shown Only When Viewing an Archive */}
      {activeArchive && (
        <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[#E2E2DC] bg-[#F7F7F4] px-3 dark:border-[#22222A] dark:bg-[#141419]">
          {/* Left: Panel Toggles & View Mode Switcher */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSidebar((s) => !s)}
              title="開關左側縮圖側邊欄 ([)"
              aria-label="開關左側縮圖側邊欄"
              aria-pressed={showSidebar}
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#E5A93B] cursor-pointer ${
                showSidebar
                  ? 'bg-[#141417]/8 text-[#141417] dark:bg-white/10 dark:text-white'
                  : 'text-[#71717A] hover:bg-[#ECECE8] dark:text-[#8E8E98] dark:hover:bg-[#1F1F28]'
              }`}
            >
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-0.5 rounded-md bg-[#E8E8E2] p-0.5 dark:bg-[#1D1D25]">
              <button
                type="button"
                aria-pressed={viewMode === 'single'}
                onClick={() => setViewMode('single')}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'single'
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-[#F4F4F6]'
                    : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
                }`}
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                單頁
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'spread'}
                onClick={() => setViewMode('spread')}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'spread'
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-[#F4F4F6]'
                    : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                雙頁漫畫
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'compare'}
                onClick={() => setViewMode('compare')}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'compare'
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-[#F4F4F6]'
                    : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                雙圖比對
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#2B2B36] dark:text-[#F4F4F6]'
                    : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                網格總覽
              </button>
            </div>

            {viewMode === 'grid' && (
              <div className="hidden items-center gap-1 border-l border-[#E2E2DC] pl-2 dark:border-[#262630] sm:flex">
                {(['compact', 'standard', 'large'] as GridDensity[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={prefs.gridDensity === d}
                    onClick={() => setPrefs((p) => ({ ...p, gridDensity: d }))}
                    className={`rounded px-2 py-1 text-xs transition-colors whitespace-nowrap cursor-pointer ${
                      prefs.gridDensity === d
                        ? 'bg-[#141417]/8 font-medium text-[#141417] dark:bg-white/10 dark:text-white'
                        : 'text-[#71717A] hover:text-[#141417] dark:text-[#8E8E98] dark:hover:text-white'
                    }`}
                  >
                    {d === 'compact' ? '緊湊' : d === 'standard' ? '標準' : '大圖'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Center/Right: Search, Starred Filter, Sort & Inspector Toggle */}
          <div className="flex items-center gap-2">
            <search className="relative hidden sm:block">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="搜尋檔名或路徑"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋檔名或路徑…"
                className="h-8 w-44 rounded-md border border-[#DCDCD5] bg-white pl-8 pr-2.5 text-xs text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#E5A93B] focus-visible:outline-2 focus-visible:outline-[#E5A93B] dark:border-[#262632] dark:bg-[#191920] dark:text-[#EDEDEF] lg:w-56"
              />
            </search>

            <button
              type="button"
              onClick={() => setShowDuplicateModal(true)}
              title="掃描壓縮檔內重複或相似圖片"
              className="hidden h-8 items-center gap-1.5 rounded-md border border-[#DCDCD5] bg-white px-2.5 text-xs text-[#52525B] transition-colors hover:text-[#141417] dark:border-[#262632] dark:bg-[#191920] dark:text-[#A1A1AA] dark:hover:text-white whitespace-nowrap shrink-0 lg:inline-flex cursor-pointer"
            >
              <CopyCheck className="h-3.5 w-3.5" aria-hidden="true" />
              查重
            </button>

            <button
              type="button"
              aria-pressed={onlyStarred}
              onClick={() => setOnlyStarred((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                onlyStarred
                  ? 'border-[#E5A93B]/60 bg-[#E5A93B]/15 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                  : 'border-[#DCDCD5] bg-white text-[#52525B] hover:text-[#141417] dark:border-[#262632] dark:bg-[#191920] dark:text-[#A1A1AA] dark:hover:text-white'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${onlyStarred ? 'fill-current' : ''}`} aria-hidden="true" />
              精選
              {activeArchive.starredIds.length > 0 && (
                <span className="font-mono">({activeArchive.starredIds.length})</span>
              )}
            </button>

            {/* EXIF 日期篩選彈出面板 */}
            <div className="relative hidden md:block">
              <button
                type="button"
                aria-expanded={showDatePopover}
                onClick={() => setShowDatePopover((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dateFilter
                    ? 'border-[#E5A93B]/60 bg-[#E5A93B]/15 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                    : 'border-[#DCDCD5] bg-white text-[#52525B] hover:text-[#141417] dark:border-[#262632] dark:bg-[#191920] dark:text-[#A1A1AA] dark:hover:text-white'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                {dateFilter === 'no-date'
                  ? '無日期'
                  : dateFilter
                    ? dateFilter
                    : '日期篩選'}
              </button>

              {showDatePopover && (
                <>
                  <div
                    onClick={() => setShowDatePopover(false)}
                    className="fixed inset-0 z-30"
                  />
                  <div className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-[#E2E2DC] bg-white p-3 text-xs shadow-2xl dark:border-[#262630] dark:bg-[#141419]">
                    <div className="flex items-center justify-between gap-2 pb-2">
                      <span className="font-medium text-[#141417] dark:text-[#F4F4F6]">
                        EXIF 拍攝日期
                      </span>
                      <button
                        type="button"
                        onClick={() => void startExifIndexing(true)}
                        disabled={isIndexingExif}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#141417] disabled:opacity-50 dark:hover:bg-[#1F1F28] dark:hover:text-white cursor-pointer"
                      >
                        <RefreshCw className={`h-3 w-3 ${isIndexingExif ? 'animate-spin' : ''}`} />
                        重讀
                      </button>
                    </div>

                    {isIndexingExif && (
                      <p className="mb-2 font-mono text-[10px] text-[#71717A] dark:text-[#8E8E98]">
                        背景讀取中 {exifIndexedCount} / {activeArchive.images.length}
                      </p>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = dateInput.trim();
                        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
                          setDateFilter(trimmed);
                          setShowDatePopover(false);
                        }
                      }}
                      className="mb-2 flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={dateInput}
                        onChange={(e) => setDateInput(e.target.value)}
                        placeholder="YYYY-MM-DD"
                        className="h-7 flex-1 rounded border border-[#DCDCD5] bg-white px-2 font-mono text-[11px] focus:border-[#E5A93B] focus:outline-none dark:border-[#2A2A34] dark:bg-[#0D0D11]"
                      />
                      <button
                        type="submit"
                        className="h-7 rounded bg-[#141417] px-2 text-[11px] text-white dark:bg-[#E5A93B] dark:text-[#0B0B0D] cursor-pointer"
                      >
                        篩選
                      </button>
                    </form>

                    <div className="max-h-48 space-y-0.5 overflow-y-auto border-t border-[#ECECE8] pt-2 dark:border-[#22222A]">
                      <button
                        type="button"
                        onClick={() => {
                          setDateFilter('');
                          setDateInput('');
                          setShowDatePopover(false);
                        }}
                        className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left cursor-pointer ${
                          dateFilter === ''
                            ? 'bg-[#E5A93B]/15 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                            : 'hover:bg-[#F4F4F5] dark:hover:bg-[#1F1F28]'
                        }`}
                      >
                        <span>全部日期</span>
                        <span className="font-mono text-[10px] opacity-70">
                          {activeArchive.images.length}
                        </span>
                      </button>

                      {dateStats.buckets.map((b) => (
                        <button
                          key={b.dateKey}
                          type="button"
                          onClick={() => {
                            setDateFilter(b.dateKey);
                            setDateInput(b.dateKey);
                            setShowDatePopover(false);
                          }}
                          className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left font-mono cursor-pointer ${
                            dateFilter === b.dateKey
                              ? 'bg-[#E5A93B]/15 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                              : 'hover:bg-[#F4F4F5] dark:hover:bg-[#1F1F28]'
                          }`}
                        >
                          <span>{b.dateKey}</span>
                          <span className="text-[10px] opacity-70">{b.count}</span>
                        </button>
                      ))}

                      {dateStats.noDateCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDateFilter('no-date');
                            setDateInput('');
                            setShowDatePopover(false);
                          }}
                          className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left cursor-pointer ${
                            dateFilter === 'no-date'
                              ? 'bg-[#E5A93B]/15 font-medium text-[#9A630C] dark:text-[#F0BA54]'
                              : 'hover:bg-[#F4F4F5] dark:hover:bg-[#1F1F28]'
                          }`}
                        >
                          <span>無可用拍攝日期</span>
                          <span className="font-mono text-[10px] opacity-70">
                            {dateStats.noDateCount}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              aria-label="排序方式"
              className="hidden h-8 rounded-md border border-[#DCDCD5] bg-white px-2 text-xs text-[#18181B] focus:border-[#E5A93B] focus:outline-none dark:border-[#262632] dark:bg-[#191920] dark:text-[#E4E4E7] md:block cursor-pointer"
            >
              <option value="name-asc">檔名自然排序 (A→Z)</option>
              <option value="name-desc">檔名反向排序 (Z→A)</option>
              <option value="date-desc">拍攝日期（新→舊）</option>
              <option value="date-asc">拍攝日期（舊→新）</option>
              <option value="archive-order">壓縮檔原始順序</option>
              <option value="size-desc">檔案大小（大→小）</option>
              <option value="size-asc">檔案大小（小→大）</option>
              <option value="type">圖片格式分組</option>
            </select>

            <button
              type="button"
              onClick={() => setShowShortcuts(true)}
              title="快捷鍵 (?)"
              aria-label="顯示鍵盤快捷鍵說明"
              className="hidden h-8 w-8 items-center justify-center rounded-md text-[#71717A] transition-colors hover:bg-[#ECECE8] hover:text-[#141417] dark:text-[#8E8E98] dark:hover:bg-[#1F1F28] dark:hover:text-white focus-visible:outline-2 focus-visible:outline-[#E5A93B] lg:flex cursor-pointer"
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setShowInspector((s) => !s)}
              title="開關右側資訊面板 (I)"
              aria-label="開關右側資訊面板"
              aria-pressed={showInspector}
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[#E5A93B] cursor-pointer ${
                showInspector
                  ? 'bg-[#141417]/8 text-[#141417] dark:bg-white/10 dark:text-white'
                  : 'text-[#71717A] hover:bg-[#ECECE8] dark:text-[#8E8E98] dark:hover:bg-[#1F1F28]'
              }`}
            >
              <Info className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace Area */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {!activeArchive ? (
          <WelcomeDropzone
            isDragging={isDragging}
            isLoadingSample={isLoadingSample}
            onOpenArchivePicker={openArchivePicker}
            onOpenFolderPicker={openFolderPicker}
            onLoadSampleArchive={handleLoadSampleArchive}
            onDownloadSampleArchive={handleDownloadSampleArchive}
          />
        ) : (
          <>
            {/* Left Sidebar: Desktop Docked / Mobile Overlay Drawer */}
            {showSidebar && (
              <>
                <div
                  onClick={() => setShowSidebar(false)}
                  className="fixed inset-0 z-20 bg-black/40 md:hidden"
                />
                <div className="absolute inset-y-0 left-0 z-30 h-full shadow-2xl md:static md:z-auto md:shadow-none">
                  <ArchiveSidebar
                    archives={archives}
                    activeArchive={activeArchive}
                    filteredImages={filteredImages}
                    selectedId={currentEntry?.id ?? null}
                    selectedFolder={selectedFolder}
                    starredSet={starredSet}
                    cache={cache}
                    thumbReadyCount={thumbReadyCount}
                    thumbTargetCount={thumbTargetCount}
                    thumbCols={prefs.thumbCols}
                    onChangeThumbCols={(cols) => setPrefs((p) => ({ ...p, thumbCols: cols }))}
                    onSwitchArchive={(id) => {
                      setActiveArchiveId(id);
                      setSelectedFolder('');
                      setSearchQuery('');
                      setOnlyStarred(false);
                    }}
                    onCloseArchive={handleCloseArchive}
                    onSelectFolder={setSelectedFolder}
                    onSelectImage={(entry) => {
                      selectImageById(entry.id);
                      if (viewMode === 'grid') setViewMode('single');
                      if (window.innerWidth < 768) setShowSidebar(false);
                    }}
                    onOpenNestedArchive={handleOpenNestedArchive}
                    onChangeEncoding={handleChangeEncoding}
                  />
                </div>
              </>
            )}

            {/* Center Viewport */}
            <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
              {filteredImages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                  <FolderOpen className="h-8 w-8 text-[#A1A1AA]" />
                  <p className="text-sm font-medium text-[#18181B] dark:text-[#EDEDEF]">
                    沒有符合篩選條件的圖片
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFolder('');
                      setSearchQuery('');
                      setDateFilter('');
                      setDateInput('');
                      setOnlyStarred(false);
                    }}
                    className="rounded-md border border-[#DCDCD5] px-3 py-1.5 text-xs text-[#3F3F46] hover:bg-[#ECECE8] dark:border-[#2C2C36] dark:text-[#D4D4D8] dark:hover:bg-[#1E1E26] cursor-pointer"
                  >
                    重設篩選條件
                  </button>
                </div>
              ) : viewMode === 'single' && currentEntry ? (
                <SingleViewer
                  entry={currentEntry}
                  currentIndex={currentIndex}
                  totalCount={filteredImages.length}
                  cache={cache}
                  isStarred={starredSet.has(currentEntry.id)}
                  shortcutsEnabled={
                    !slideshowOpen &&
                    !passwordPrompt &&
                    !showShortcuts &&
                    !showExportModal &&
                    !showDuplicateModal
                  }
                  samplingMode={prefs.samplingMode}
                  overridePreviewUrl={darkroomPreviewUrl}
                  hasDarkroomEdits={hasCurrentDarkroomEdits}
                  isRenderingDarkroom={isRenderingDarkroom}
                  onChangeSamplingMode={(mode) => setPrefs((p) => ({ ...p, samplingMode: mode }))}
                  onOpenExport={() => setShowExportModal(true)}
                  onPrev={() => selectImageByIndex(currentIndex - 1)}
                  onNext={() => selectImageByIndex(currentIndex + 1)}
                  onToggleStar={() => handleToggleStar(currentEntry.id)}
                  onDownloadCurrent={() => void handleDownloadImage(currentEntry)}
                  onStartSlideshow={() => setSlideshowOpen(true)}
                  onImageLoaded={handleImageLoaded}
                />
              ) : viewMode === 'spread' ? (
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center text-xs text-[#71717A] dark:text-[#8E8E98]">
                      載入雙頁檢視中…
                    </div>
                  }
                >
                  <SpreadViewer
                    images={filteredImages}
                    currentIndex={currentIndex}
                    cache={cache}
                    rtl={prefs.rtl}
                    coverOffset={prefs.coverOffset}
                    samplingMode={prefs.samplingMode}
                    onToggleRtl={() => setPrefs((p) => ({ ...p, rtl: !p.rtl }))}
                    onToggleCoverOffset={() => setPrefs((p) => ({ ...p, coverOffset: !p.coverOffset }))}
                    onChangeIndex={selectImageByIndex}
                    onStartSlideshow={() => setSlideshowOpen(true)}
                    onImageLoaded={handleImageLoaded}
                  />
                </Suspense>
              ) : viewMode === 'compare' ? (
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center text-xs text-[#71717A] dark:text-[#8E8E98]">
                      載入雙圖比對模式中…
                    </div>
                  }
                >
                  <CompareViewer
                    images={filteredImages}
                    primaryIndex={currentIndex}
                    cache={cache}
                    starredSet={starredSet}
                    samplingMode={prefs.samplingMode}
                    onToggleStar={handleToggleStar}
                    onChangePrimaryIndex={selectImageByIndex}
                  />
                </Suspense>
              ) : (
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center text-xs text-[#71717A] dark:text-[#8E8E98]">
                      載入網格總覽中…
                    </div>
                  }
                >
                  <GridGallery
                    images={filteredImages}
                    selectedId={currentEntry?.id ?? null}
                    starredSet={starredSet}
                    density={prefs.gridDensity}
                    cache={cache}
                    onSelectAndOpen={(entry) => {
                      selectImageById(entry.id);
                      setViewMode('single');
                    }}
                    onToggleStar={handleToggleStar}
                    onDownloadImage={(entry) => void handleDownloadImage(entry)}
                  />
                </Suspense>
              )}
            </section>

            {/* Right Inspector Panel: Desktop Docked / Narrow Overlay Drawer */}
            {showInspector && (
              <>
                <div
                  onClick={() => setShowInspector(false)}
                  className="fixed inset-0 z-20 bg-black/40 xl:hidden"
                />
                <div className="absolute inset-y-0 right-0 z-30 h-full shadow-2xl xl:static xl:z-auto xl:shadow-none">
                  <InspectorPanel
                    archive={activeArchive}
                    entry={currentEntry}
                    dimensions={currentDims}
                    histogram={currentHistogram}
                    exif={currentExif}
                    viewMode={viewMode}
                    activeTab={inspectorTab}
                    onChangeTab={setInspectorTab}
                    darkroomState={currentDarkroomState}
                    canUndoDarkroom={Boolean(currentDarkroomHistory?.past.length)}
                    canRedoDarkroom={Boolean(currentDarkroomHistory?.future.length)}
                    onCommitDarkroom={handleCommitDarkroom}
                    onUndoDarkroom={handleUndoDarkroom}
                    onRedoDarkroom={handleRedoDarkroom}
                    isStarred={Boolean(currentEntry && starredSet.has(currentEntry.id))}
                    starredCount={activeArchive.starredIds.length}
                    isExportingZip={isExportingZip}
                    onToggleStar={() => handleToggleStar()}
                    onDownloadCurrent={() => {
                      if (currentEntry) void handleDownloadImage(currentEntry);
                    }}
                    onOpenExport={() => setShowExportModal(true)}
                    onCopyImage={handleCopyCurrentImage}
                    onExportStarredZip={() => void handleExportStarredZip()}
                    onToast={showToast}
                  />
                </div>
              </>
            )}
          </>
        )}

        {/* Global Drag-and-Drop Overlay */}
        {isDragging && (
          <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/55 backdrop-blur-xs">
            <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[#E5A93B] bg-[#141419]/95 px-12 py-10 text-center text-white shadow-2xl">
              <Upload className="h-9 w-9 text-[#E5A93B]" />
              <p className="font-display text-lg font-semibold">放開即可直接瀏覽壓縮檔圖片</p>
              <p className="font-mono text-xs text-white/65">
                ZIP · RAR · 7Z · CBZ · CBR · CB7 · EPUB · TAR · TAR.GZ
              </p>
            </div>
          </div>
        )}

        {/* Parsing Overlay */}
        {isParsing && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#141419] px-5 py-3.5 text-sm text-white shadow-2xl">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#E5A93B]/30 border-t-[#E5A93B]" />
              <span>正在讀取壓縮檔目錄結構…</span>
            </div>
          </div>
        )}
      </main>

      {/* Fullscreen Crossfade Slideshow Overlay */}
      {slideshowOpen && activeArchive && filteredImages.length > 0 && (
        <Suspense fallback={null}>
          <FullscreenSlideshow
            images={filteredImages}
            startIndex={currentIndex}
            archiveName={activeArchive.name}
            cache={cache}
            settings={prefs.slideshow}
            samplingMode={prefs.samplingMode}
            onUpdateSettings={(next) => setPrefs((p) => ({ ...p, slideshow: next }))}
            onIndexChange={selectImageByIndex}
            onClose={() => setSlideshowOpen(false)}
          />
        </Suspense>
      )}

      <DialogToastContext.Provider value={toastNode}>
        {/* Export Copy Modal */}
        {showExportModal && currentEntry && (
          <Suspense fallback={null}>
            <ExportModal
              entry={currentEntry}
              dimensions={currentDims}
              darkroomState={hasCurrentDarkroomEdits ? currentDarkroomState : null}
              onExported={(filename, sizeBytes) => {
                showToast(`已匯出副本：${filename}（${formatBytes(sizeBytes)}）`);
              }}
              onClose={() => setShowExportModal(false)}
            />
          </Suspense>
        )}

        {/* Duplicate / Similar Image Finder Modal */}
        {showDuplicateModal && activeArchive && (
          <Suspense fallback={null}>
            <DuplicateFinderModal
              archive={activeArchive}
              cache={cache}
              onLocateImage={(entry) => {
                setSelectedFolder('');
                setSearchQuery('');
                setDateFilter('');
                setOnlyStarred(false);
                selectImageById(entry.id);
                setViewMode('single');
              }}
              onAddKeptToStarred={handleAddKeptToStarred}
              onToast={showToast}
              onClose={() => setShowDuplicateModal(false)}
            />
          </Suspense>
        )}

        {/* Password Prompt for Encrypted RAR/CBR */}
        {passwordPrompt && (
          <PasswordModal
            filename={passwordPrompt.file.name}
            isWrongPassword={passwordPrompt.isWrongPassword}
            onSubmit={(pw) => {
              const target = passwordPrompt;
              setPasswordPrompt(null);
              void handleFilesIngest([target.file], pw, target.parentArchiveName);
            }}
            onCancel={() => setPasswordPrompt(null)}
          />
        )}

        {/* Keyboard Shortcuts Modal */}
        {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      </DialogToastContext.Provider>

      {/* Accessible Live-Region Toast Notification Container */}
      <div
        role="region"
        aria-label="系統通知"
        className="pointer-events-none fixed bottom-16 left-1/2 z-50 -translate-x-1/2"
      >
        {!isDialogOpen && toastNode}
      </div>
    </div>
  );
}
