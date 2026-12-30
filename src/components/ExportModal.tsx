import React, { useEffect, useState } from 'react';
import { Download, Lock, Unlock, X } from 'lucide-react';
import type { ArchiveImageEntry, ImageDimensions } from '../types/archive';
import { triggerDownload } from '../utils/archiveParser';
import { isDarkroomIdentity, renderDarkroomBlob, type DarkroomState } from '../utils/darkroom';
import {
  buildExportFilename,
  computeExportDimensions,
  EXPORT_FORMAT_LABELS,
  normalizeQuality,
  renderExportBlob,
  type ExportFormat,
} from '../utils/imageExport';

interface ExportModalProps {
  entry: ArchiveImageEntry;
  dimensions: ImageDimensions | null;
  darkroomState?: DarkroomState | null;
  onExported: (filename: string, sizeBytes: number) => void;
  onClose: () => void;
}

const SCALE_PRESETS = [1, 0.75, 0.5, 0.25];

/**
 * 匯出副本對話框：支援 PNG / JPEG / WebP 轉檔、品質設定、鎖定比例縮放與 JPEG 透明底色。
 * 若目前有暗房調色或裁切效果，將一併於全解析度輸出。
 */
export const ExportModal: React.FC<ExportModalProps> = ({
  entry,
  dimensions,
  darkroomState = null,
  onExported,
  onClose,
}) => {
  const hasDarkroom = Boolean(darkroomState && !isDarkroomIdentity(darkroomState));
  const initialW =
    dimensions && darkroomState?.crop
      ? Math.max(1, Math.round(dimensions.width * darkroomState.crop.width))
      : dimensions?.width ?? 0;
  const initialH =
    dimensions && darkroomState?.crop
      ? Math.max(1, Math.round(dimensions.height * darkroomState.crop.height))
      : dimensions?.height ?? 0;

  const [origW, setOrigW] = useState(initialW);
  const [origH, setOrigH] = useState(initialH);
  const [width, setWidth] = useState(initialW);
  const [height, setHeight] = useState(initialH);
  const [lockAspect, setLockAspect] = useState(true);
  const [format, setFormat] = useState<ExportFormat>('image/jpeg');
  const [qualityPct, setQualityPct] = useState(90);
  const [backgroundColor, setBackgroundColor] = useState('#FFFFFF');
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 若尚未取得原圖尺寸，開啟視窗時主動讀取
  useEffect(() => {
    if (origW > 0 && origH > 0) return;
    let cancelled = false;
    entry
      .loadBlob()
      .then((blob) => createImageBitmap(blob))
      .then((bitmap) => {
        if (!cancelled) {
          const cw = darkroomState?.crop
            ? Math.max(1, Math.round(bitmap.width * darkroomState.crop.width))
            : bitmap.width;
          const ch = darkroomState?.crop
            ? Math.max(1, Math.round(bitmap.height * darkroomState.crop.height))
            : bitmap.height;
          setOrigW(cw);
          setOrigH(ch);
          setWidth(cw);
          setHeight(ch);
        }
        bitmap.close();
      })
      .catch(() => {
        if (!cancelled) setError('無法讀取圖片原始尺寸');
      });
    return () => {
      cancelled = true;
    };
  }, [entry, origW, origH]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExporting, onClose]);

  const handleDimensionChange = (axis: 'width' | 'height', valueStr: string) => {
    const val = parseInt(valueStr, 10);
    if (!Number.isFinite(val)) return;
    const next = computeExportDimensions(
      origW || width || 1,
      origH || height || 1,
      axis === 'width' ? val : width,
      axis === 'height' ? val : height,
      lockAspect,
      axis
    );
    setWidth(next.width);
    setHeight(next.height);
  };

  const applyScalePreset = (ratio: number) => {
    if (origW <= 0 || origH <= 0) return;
    setWidth(Math.max(1, Math.round(origW * ratio)));
    setHeight(Math.max(1, Math.round(origH * ratio)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (width <= 0 || height <= 0) {
      setError('請輸入有效的輸出寬高');
      return;
    }
    setIsExporting(true);
    setError(null);
    try {
      const sourceBlob = await entry.loadBlob();
      let outBlob: Blob;
      if (hasDarkroom && darkroomState) {
        const rendered = await renderDarkroomBlob(sourceBlob, darkroomState, {
          format,
          quality: normalizeQuality(qualityPct / 100),
          targetWidth: width,
          targetHeight: height,
          backgroundColor,
        });
        outBlob = rendered.blob;
      } else {
        outBlob = await renderExportBlob(sourceBlob, {
          format,
          quality: normalizeQuality(qualityPct / 100),
          width,
          height,
          backgroundColor,
        });
      }
      const filename = buildExportFilename(entry.name, format);
      triggerDownload(outBlob, filename);
      onExported(filename, outBlob.size);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '匯出失敗');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!isExporting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-[#E2E2DC] bg-white p-6 shadow-2xl dark:border-[#262630] dark:bg-[#141419]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E2DC] pb-3 dark:border-[#22222A]">
          <div className="min-w-0">
            <h2
              id="export-modal-title"
              className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]"
            >
              匯出副本
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#71717A] dark:text-[#8E8E98]" title={entry.name}>
              {entry.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            aria-label="關閉匯出視窗"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#71717A] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
          {/* Format */}
          <div className="space-y-1.5">
            <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">輸出格式</span>
            <div className="grid grid-cols-3 gap-2">
              {(['image/jpeg', 'image/png', 'image/webp'] as ExportFormat[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`h-9 rounded-lg border px-2 text-xs transition-colors cursor-pointer ${
                    format === fmt
                      ? 'border-[#B87A14] bg-[#B87A14]/12 font-medium text-[#9A630C] dark:border-[#E5A93B] dark:bg-[#E5A93B]/15 dark:text-[#F0BA54]'
                      : 'border-[#DCDCD5] text-[#52525B] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1E1E26]'
                  }`}
                >
                  {EXPORT_FORMAT_LABELS[fmt].split('（')[0]}
                </button>
              ))}
            </div>
          </div>

          {/* Quality (JPEG / WebP) */}
          {format !== 'image/png' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">壓縮品質</span>
                <span className="font-mono font-medium text-[#141417] dark:text-[#F4F4F6]">
                  {qualityPct}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={1}
                value={qualityPct}
                onChange={(e) => setQualityPct(Number(e.target.value))}
                aria-label="壓縮品質百分比"
                className="w-full accent-[#E5A93B] cursor-pointer"
              />
            </div>
          )}

          {/* JPEG Background Color */}
          {format === 'image/jpeg' && (
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">
                透明區域背景色
              </span>
              <div className="flex items-center gap-1.5">
                {['#FFFFFF', '#000000'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setBackgroundColor(hex)}
                    className={`h-7 rounded border px-2 font-mono text-[11px] cursor-pointer ${
                      backgroundColor.toUpperCase() === hex
                        ? 'border-[#E5A93B] font-medium'
                        : 'border-[#DCDCD5] dark:border-[#2A2A34]'
                    }`}
                  >
                    {hex === '#FFFFFF' ? '白' : '黑'}
                  </button>
                ))}
                <input
                  type="color"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                  aria-label="自訂背景色"
                  className="h-7 w-9 cursor-pointer rounded border border-[#DCDCD5] bg-transparent p-0.5 dark:border-[#2A2A34]"
                />
              </div>
            </div>
          )}

          {/* Dimensions & Aspect Ratio */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#52525B] dark:text-[#A1A1AA]">輸出尺寸（像素）</span>
              <div className="flex items-center gap-1">
                {SCALE_PRESETS.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => applyScalePreset(ratio)}
                    className="rounded border border-[#DCDCD5] px-1.5 py-0.5 font-mono text-[10px] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:hover:bg-[#1E1E26] cursor-pointer"
                  >
                    {Math.round(ratio * 100)}%
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-1.5 rounded-lg border border-[#DCDCD5] px-2.5 py-1.5 dark:border-[#2A2A34] dark:bg-[#0D0D11]">
                <span className="text-[#71717A]">寬</span>
                <input
                  type="number"
                  min={1}
                  max={16384}
                  value={width || ''}
                  onChange={(e) => handleDimensionChange('width', e.target.value)}
                  className="w-full bg-transparent text-right font-mono focus:outline-none"
                />
              </label>

              <button
                type="button"
                onClick={() => setLockAspect((v) => !v)}
                title={lockAspect ? '已鎖定比例' : '未鎖定比例'}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border cursor-pointer ${
                  lockAspect
                    ? 'border-[#E5A93B]/60 bg-[#E5A93B]/15 text-[#9A630C] dark:text-[#F0BA54]'
                    : 'border-[#DCDCD5] text-[#71717A] dark:border-[#2A2A34]'
                }`}
              >
                {lockAspect ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>

              <label className="flex flex-1 items-center gap-1.5 rounded-lg border border-[#DCDCD5] px-2.5 py-1.5 dark:border-[#2A2A34] dark:bg-[#0D0D11]">
                <span className="text-[#71717A]">高</span>
                <input
                  type="number"
                  min={1}
                  max={16384}
                  value={height || ''}
                  onChange={(e) => handleDimensionChange('height', e.target.value)}
                  className="w-full bg-transparent text-right font-mono focus:outline-none"
                />
              </label>
            </div>
            {origW > 0 && origH > 0 && (
              <p className="font-mono text-[11px] text-[#71717A] dark:text-[#8E8E98]">
                原始尺寸：{origW} × {origH}
              </p>
            )}
          </div>

          <p className="rounded-lg bg-[#F4F4F0] px-3 py-2 text-[11px] leading-relaxed text-[#52525B] dark:bg-[#1A1A22] dark:text-[#9898A3]">
            {hasDarkroom
              ? '將套用目前的暗房調色與裁切效果於全解析度輸出；不會修改來源壓縮檔，亦不保留 EXIF。'
              : '匯出副本不會修改來源壓縮檔，且不會保留原始 EXIF / GPS / ICC 資訊。'}
          </p>

          {error && <p className="text-xs text-red-500">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="h-9 rounded-lg border border-[#DCDCD5] px-4 text-xs font-medium text-[#3F3F46] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:text-[#C4C4CC] dark:hover:bg-[#1E1E26] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isExporting || width <= 0 || height <= 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#141417] px-4 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {isExporting ? '正在匯出…' : '下載副本'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
