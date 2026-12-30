import React, { lazy, Suspense, useState } from 'react';
import { Archive, Check, Copy, Download, FileOutput, Star } from 'lucide-react';
import type {
  ArchiveImageEntry,
  ExifMetadata,
  HistogramData,
  ImageDimensions,
  LoadedArchive,
  ViewMode,
} from '../types/archive';
import { formatBytes } from '../utils/archiveParser';
import { isDarkroomIdentity, type DarkroomState } from '../utils/darkroom';

const DarkroomPanel = lazy(() =>
  import('./DarkroomPanel').then((mod) => ({ default: mod.DarkroomPanel }))
);

interface InspectorPanelProps {
  archive: LoadedArchive;
  entry: ArchiveImageEntry | null;
  dimensions: ImageDimensions | null;
  histogram: HistogramData | null;
  exif: ExifMetadata | null;
  viewMode: ViewMode;
  activeTab: 'info' | 'darkroom';
  onChangeTab: (tab: 'info' | 'darkroom') => void;
  darkroomState: DarkroomState;
  canUndoDarkroom: boolean;
  canRedoDarkroom: boolean;
  onCommitDarkroom: (next: DarkroomState) => void;
  onUndoDarkroom: () => void;
  onRedoDarkroom: () => void;
  isStarred: boolean;
  starredCount: number;
  isExportingZip: boolean;
  onToggleStar: () => void;
  onDownloadCurrent: () => void;
  onOpenExport: () => void;
  onCopyImage: () => Promise<boolean>;
  onExportStarredZip: () => void;
  onToast: (message: string, isError?: boolean) => void;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function buildHistogramPath(values: number[], width: number, height: number): string {
  if (values.length === 0) return '';
  const step = width / Math.max(1, values.length - 1);
  let d = `M 0 ${height}`;
  values.forEach((v, i) => {
    const x = i * step;
    const y = height - Math.max(0, Math.min(1, v)) * (height - 4);
    d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  d += ` L ${width} ${height} Z`;
  return d;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  archive,
  entry,
  dimensions,
  histogram,
  exif,
  viewMode,
  activeTab,
  onChangeTab,
  darkroomState,
  canUndoDarkroom,
  canRedoDarkroom,
  onCommitDarkroom,
  onUndoDarkroom,
  onRedoDarkroom,
  isStarred,
  starredCount,
  isExportingZip,
  onToggleStar,
  onDownloadCurrent,
  onOpenExport,
  onCopyImage,
  onExportStarredZip,
  onToast,
}) => {
  const [copied, setCopied] = useState(false);
  const hasDarkroomEdits = !isDarkroomIdentity(darkroomState);

  const handleCopy = async () => {
    const ok = await onCopyImage();
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  if (!entry) {
    return (
      <aside className="flex h-full w-[264px] shrink-0 flex-col items-center justify-center border-l border-[#E2E2DC] bg-[#F7F7F4] p-6 text-center text-xs text-[#71717A] dark:border-[#22222A] dark:bg-[#111115] dark:text-[#8E8E98]">
        選取任一圖片以檢視詳細資訊與色彩直方圖
      </aside>
    );
  }

  const ratioLabel = (() => {
    if (!dimensions || dimensions.width === 0 || dimensions.height === 0) return '—';
    const d = gcd(dimensions.width, dimensions.height);
    const rw = dimensions.width / d;
    const rh = dimensions.height / d;
    if (rw <= 21 && rh <= 21) return `${rw}:${rh}`;
    return `${(dimensions.width / dimensions.height).toFixed(2)}:1`;
  })();

  const compressionSavedPct =
    entry.uncompressedSize > 0 && entry.compressedSize > 0 && entry.compressedSize <= entry.uncompressedSize
      ? ((1 - entry.compressedSize / entry.uncompressedSize) * 100).toFixed(1)
      : null;

  const formattedDate = entry.lastModified
    ? entry.lastModified.toLocaleString('zh-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col overflow-y-auto border-l border-[#E2E2DC] bg-[#F7F7F4] p-4 dark:border-[#22222A] dark:bg-[#111115]">
      {/* Info / Darkroom Tabs */}
      <div
        role="tablist"
        aria-label="右側面板檢視分頁"
        className="mb-3 grid grid-cols-2 gap-1 rounded-md bg-[#ECECE8] p-0.5 dark:bg-[#18181F]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'info'}
          onClick={() => onChangeTab('info')}
          className={`rounded py-1 text-xs transition-colors cursor-pointer ${
            activeTab === 'info'
              ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#262630] dark:text-[#F4F4F6]'
              : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
          }`}
        >
          影像資訊
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'darkroom'}
          onClick={() => onChangeTab('darkroom')}
          className={`inline-flex items-center justify-center gap-1.5 rounded py-1 text-xs transition-colors cursor-pointer ${
            activeTab === 'darkroom'
              ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#262630] dark:text-[#F4F4F6]'
              : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
          }`}
        >
          暗房調色
          {hasDarkroomEdits && (
            <span
              className="inline-block h-1.5 w-1.5 rounded-full bg-[#E5A93B]"
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {activeTab === 'darkroom' ? (
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center py-10 text-xs text-[#71717A] dark:text-[#8E8E98]">
              載入暗房調色面板中…
            </div>
          }
        >
          <DarkroomPanel
            state={darkroomState}
            histogram={histogram}
            imageWidth={dimensions?.width ?? 0}
            imageHeight={dimensions?.height ?? 0}
            canUndo={canUndoDarkroom}
            canRedo={canRedoDarkroom}
            onCommit={onCommitDarkroom}
            onUndo={onUndoDarkroom}
            onRedo={onRedoDarkroom}
            onOpenExport={onOpenExport}
            onToast={onToast}
          />
        </Suspense>
      ) : (
        <>
          {/* Header */}
          <div className="border-b border-[#E2E2DC] pb-3 dark:border-[#22222A]">
            <p
              className="break-all text-sm font-semibold text-[#141417] dark:text-[#F4F4F6]"
              title={entry.path}
            >
              {entry.name}
            </p>
            <p className="mt-1 break-all font-mono text-[11px] text-[#71717A] dark:text-[#8E8E98]">
              {entry.folder ? `${entry.folder}/` : '壓縮檔根目錄'}
            </p>
          </div>

      {/* Live RGB + Luminance Histogram */}
      <div className="border-b border-[#E2E2DC] py-4 dark:border-[#22222A]">
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <span className="font-medium text-[#71717A] dark:text-[#8E8E98]">色階分佈直方圖</span>
          {histogram && (
            <span className="flex items-center gap-1.5 font-mono text-[#52525B] dark:text-[#A1A1AA]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs border border-black/15 dark:border-white/15"
                style={{ backgroundColor: histogram.dominantHex }}
              />
              {histogram.dominantHex}
            </span>
          )}
        </div>

        <div className="overflow-hidden rounded-lg border border-[#E2E2DC] bg-[#ECECE8] p-2 dark:border-[#22222A] dark:bg-[#0B0B0E]">
          {histogram ? (
            <svg
              role="img"
              viewBox="0 0 220 72"
              className="h-[72px] w-full"
              aria-label="RGB 色彩直方圖"
            >
              <path d={buildHistogramPath(histogram.r, 220, 72)} fill="rgba(239, 68, 68, 0.34)" />
              <path d={buildHistogramPath(histogram.g, 220, 72)} fill="rgba(34, 197, 94, 0.30)" />
              <path d={buildHistogramPath(histogram.b, 220, 72)} fill="rgba(59, 130, 246, 0.34)" />
              <path
                d={buildHistogramPath(histogram.luma, 220, 72)}
                fill="none"
                stroke="rgba(229, 169, 59, 0.85)"
                strokeWidth="1.2"
              />
            </svg>
          ) : viewMode === 'grid' ? (
            <div className="flex h-[72px] items-center justify-center px-2 text-center text-[11px] text-[#71717A]">
              切換單頁或雙頁檢視以計算直方圖
            </div>
          ) : (
            <div className="flex h-[72px] items-center justify-center font-mono text-[11px] text-[#71717A]">
              計算中…
            </div>
          )}
        </div>
        {histogram && (
          <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-[#71717A] dark:text-[#8E8E98]">
            <span>平均亮度</span>
            <span>{histogram.avgLuma}%</span>
          </div>
        )}
      </div>

      {/* Tabular Technical Specs */}
      <dl className="space-y-2.5 border-b border-[#E2E2DC] py-4 text-xs dark:border-[#22222A]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">解析度</dt>
          <dd className="font-mono text-[#18181B] dark:text-[#EDEDEF]">
            {dimensions ? `${dimensions.width} × ${dimensions.height}` : '—'}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">長寬比</dt>
          <dd className="font-mono text-[#18181B] dark:text-[#EDEDEF]">{ratioLabel}</dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">影像格式</dt>
          <dd className="font-mono text-[#18181B] dark:text-[#EDEDEF]">{entry.ext}</dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">原始大小</dt>
          <dd className="font-mono text-[#18181B] dark:text-[#EDEDEF]">
            {formatBytes(entry.uncompressedSize)}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">壓縮後大小</dt>
          <dd className="font-mono text-[#18181B] dark:text-[#EDEDEF]">
            {formatBytes(entry.compressedSize)}
            {compressionSavedPct && Number(compressionSavedPct) > 0.2 ? (
              <span className="ml-1.5 text-[11px] text-[#71717A] dark:text-[#8E8E98]">
                (-{compressionSavedPct}%)
              </span>
            ) : null}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">封裝格式</dt>
          <dd className="font-mono text-[#18181B] dark:text-[#EDEDEF]">
            {archive.format.toUpperCase()}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-[#71717A] dark:text-[#8E8E98]">修改時間</dt>
          <dd className="font-mono text-[11px] text-[#18181B] dark:text-[#EDEDEF]">
            {formattedDate}
          </dd>
        </div>

        {exif?.dateTaken && (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#71717A] dark:text-[#8E8E98]">拍攝時間</dt>
            <dd className="font-mono text-[11px] text-[#18181B] dark:text-[#EDEDEF]">
              {exif.dateTaken.toLocaleString('zh-TW', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              })}
            </dd>
          </div>
        )}

        {exif?.camera && (
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-[#71717A] dark:text-[#8E8E98]">相機</dt>
            <dd
              className="truncate text-right text-[11px] text-[#18181B] dark:text-[#EDEDEF]"
              title={exif.camera}
            >
              {exif.camera}
            </dd>
          </div>
        )}

        {(exif?.focalLength || exif?.aperture || exif?.exposureTime || exif?.iso) && (
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-[#71717A] dark:text-[#8E8E98]">曝光參數</dt>
            <dd className="truncate text-right font-mono text-[11px] text-[#18181B] dark:text-[#EDEDEF]">
              {[
                exif.focalLength,
                exif.aperture,
                exif.exposureTime,
                exif.iso ? `ISO ${exif.iso}` : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
            </dd>
          </div>
        )}
      </dl>

      {/* Direct Extraction & Collection Actions */}
      <div className="mt-4 space-y-2">
        <button
          type="button"
          onClick={onDownloadCurrent}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#141417] px-3 text-xs font-medium text-white transition-colors hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          提取單張原圖
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#DCDCD5] bg-white px-3 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:text-[#E4E4E7] dark:hover:bg-[#20202A] cursor-pointer"
        >
          <FileOutput className="h-3.5 w-3.5" />
          匯出副本（轉檔／縮放）
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#DCDCD5] bg-white px-2.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:text-[#E4E4E7] dark:hover:bg-[#20202A] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? '已複製' : '複製圖片'}
          </button>

          <button
            type="button"
            onClick={onToggleStar}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
              isStarred
                ? 'border-[#E5A93B]/60 bg-[#E5A93B]/15 text-[#9A630C] dark:text-[#F0BA54]'
                : 'border-[#DCDCD5] bg-white text-[#18181B] hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:text-[#E4E4E7] dark:hover:bg-[#20202A]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} />
            {isStarred ? '已精選' : '加入精選'}
          </button>
        </div>

        {starredCount > 0 && (
          <button
            type="button"
            onClick={onExportStarredZip}
            disabled={isExportingZip}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#B87A14]/45 bg-[#B87A14]/10 px-3 text-xs font-medium text-[#9A630C] transition-colors hover:bg-[#B87A14]/20 disabled:opacity-50 dark:border-[#E5A93B]/45 dark:bg-[#E5A93B]/10 dark:text-[#F0BA54] dark:hover:bg-[#E5A93B]/20 cursor-pointer"
          >
            <Archive className="h-3.5 w-3.5" />
            {isExportingZip ? '正在打包精選 ZIP…' : `匯出精選為 ZIP (${starredCount} 張)`}
          </button>
        )}
      </div>
        </>
      )}
    </aside>
  );
};
