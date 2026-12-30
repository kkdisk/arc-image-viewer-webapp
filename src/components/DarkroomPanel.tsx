import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileOutput,
  Redo2,
  RotateCcw,
  Undo2,
  Upload,
} from 'lucide-react';
import type { HistogramData } from '../types/archive';
import { triggerDownload } from '../utils/archiveParser';
import {
  CROP_ASPECT_RATIOS,
  computeCenteredCropRect,
  createDefaultDarkroomState,
  isDarkroomIdentity,
  parseToningPreset,
  serializeToningPreset,
  STYLE_PRESETS,
  toggleQuickFix,
  type CropAspectPreset,
  type DarkroomState,
  type QuickFixKey,
} from '../utils/darkroom';
import { CurveEditor } from './CurveEditor';

interface DarkroomPanelProps {
  state: DarkroomState;
  histogram: HistogramData | null;
  imageWidth: number;
  imageHeight: number;
  canUndo: boolean;
  canRedo: boolean;
  onCommit: (next: DarkroomState) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenExport: () => void;
  onToast: (message: string, isError?: boolean) => void;
}

const QUICK_FIX_ITEMS: Array<{ key: QuickFixKey; label: string }> = [
  { key: 'autoEnhance', label: '自動增強' },
  { key: 'autoContrast', label: '自動對比' },
  { key: 'autoWhiteBalance', label: '自動白平衡' },
  { key: 'clarity', label: '清晰度' },
];

export const DarkroomPanel: React.FC<DarkroomPanelProps> = ({
  state,
  histogram,
  imageWidth,
  imageHeight,
  canUndo,
  canRedo,
  onCommit,
  onUndo,
  onRedo,
  onOpenExport,
  onToast,
}) => {
  const [curveExpanded, setCurveExpanded] = useState(false);
  const presetInputRef = useRef<HTMLInputElement>(null);

  const isIdentity = isDarkroomIdentity(state);

  const handleExportPreset = () => {
    const json = serializeToningPreset('ArcView 調色預設', state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    triggerDownload(blob, 'arcview-toning-preset.json');
    onToast('已匯出 JSON 調色預設集（相容 Rust 版 v1，不含濾鏡）');
  };

  const handleImportPreset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 64 * 1024) {
        throw new Error('預設檔超過 64 KB 上限');
      }
      const text = await file.text();
      const { name, patch } = parseToningPreset(text);
      onCommit({
        ...state,
        ...patch,
      });
      onToast(`已套用預設集「${name}」（保留目前濾鏡）`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '匯入預設集失敗', true);
    }
  };

  const handleCropPreset = (preset: CropAspectPreset) => {
    const crop = computeCenteredCropRect(imageWidth || 4, imageHeight || 3, preset);
    onCommit({
      ...state,
      cropPreset: preset,
      crop,
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <input
        ref={presetInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleImportPreset(e)}
      />

      {/* Undo / Redo / Reset */}
      <div className="flex items-center justify-between gap-1.5 border-b border-[#E2E2DC] pb-3 dark:border-[#22222A]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="復原 (Ctrl+Z)"
            aria-label="復原暗房調整"
            className="flex h-7 w-7 items-center justify-center rounded border border-[#DCDCD5] text-[#52525B] hover:bg-[#ECECE8] disabled:opacity-35 dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1F1F28] cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="重做 (Ctrl+Y)"
            aria-label="重做暗房調整"
            className="flex h-7 w-7 items-center justify-center rounded border border-[#DCDCD5] text-[#52525B] hover:bg-[#ECECE8] disabled:opacity-35 dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1F1F28] cursor-pointer"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          disabled={isIdentity}
          onClick={() => onCommit(createDefaultDarkroomState())}
          className="inline-flex h-7 items-center gap-1 rounded border border-[#DCDCD5] px-2 text-[11px] text-[#52525B] hover:bg-[#ECECE8] disabled:opacity-35 dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1F1F28] cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
          重設全部
        </button>
      </div>

      {/* Quick Fix */}
      <div className="space-y-2">
        <p className="text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">快速修復</p>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_FIX_ITEMS.map((item) => {
            const active = state.quickFix[item.key];
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onCommit({
                    ...state,
                    quickFix: toggleQuickFix(state.quickFix, item.key),
                  })
                }
                className={`h-8 rounded-md border text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'border-[#B87A14] bg-[#B87A14]/15 font-medium text-[#9A630C] dark:border-[#E5A93B] dark:bg-[#E5A93B]/15 dark:text-[#F0BA54]'
                    : 'border-[#DCDCD5] bg-white text-[#3F3F46] hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:text-[#D4D4D8] dark:hover:bg-[#20202A]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Popular Styles */}
      <div className="space-y-2 border-t border-[#E2E2DC] pt-3 dark:border-[#22222A]">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">熱門風格</p>
          {state.style && (
            <span className="font-mono text-[10px] text-[#B87A14] dark:text-[#E5A93B]">
              {state.style.strength}%
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {STYLE_PRESETS.map((preset) => {
            const active = state.style?.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onCommit({
                    ...state,
                    style: active ? null : { id: preset.id, strength: 80 },
                  })
                }
                className={`h-8 rounded-md border text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'border-[#B87A14] bg-[#B87A14]/15 font-medium text-[#9A630C] dark:border-[#E5A93B] dark:bg-[#E5A93B]/15 dark:text-[#F0BA54]'
                    : 'border-[#DCDCD5] bg-white text-[#3F3F46] hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:text-[#D4D4D8] dark:hover:bg-[#20202A]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {state.style && (
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={state.style.strength}
            onChange={(e) =>
              onCommit({
                ...state,
                style: { ...state.style!, strength: Number(e.target.value) },
              })
            }
            aria-label="風格強度"
            className="w-full accent-[#E5A93B] cursor-pointer"
          />
        )}
      </div>

      {/* White Balance & Fine Tune Sliders */}
      <div className="space-y-3 border-t border-[#E2E2DC] pt-3 dark:border-[#22222A]">
        <p className="text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">
          白平衡與細部微調（雙擊標籤重設）
        </p>

        {/* Temperature */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span
              onDoubleClick={() => onCommit({ ...state, temperature: 0 })}
              className="cursor-pointer select-none"
            >
              色溫
            </span>
            <span className="font-mono text-[#71717A] dark:text-[#A1A1AA]">
              {state.temperature > 0 ? `+${state.temperature}` : state.temperature}
            </span>
          </div>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={state.temperature}
            onChange={(e) => onCommit({ ...state, temperature: Number(e.target.value) })}
            style={{
              background: 'linear-gradient(90deg, #3b82f6 0%, #71717a 50%, #f59e0b 100%)',
            }}
            className="h-1.5 w-full appearance-none rounded-full accent-[#E5A93B] cursor-pointer"
          />
        </div>

        {/* Tint */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span
              onDoubleClick={() => onCommit({ ...state, tint: 0 })}
              className="cursor-pointer select-none"
            >
              色調
            </span>
            <span className="font-mono text-[#71717A] dark:text-[#A1A1AA]">
              {state.tint > 0 ? `+${state.tint}` : state.tint}
            </span>
          </div>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={state.tint}
            onChange={(e) => onCommit({ ...state, tint: Number(e.target.value) })}
            style={{
              background: 'linear-gradient(90deg, #22c55e 0%, #71717a 50%, #ec4899 100%)',
            }}
            className="h-1.5 w-full appearance-none rounded-full accent-[#E5A93B] cursor-pointer"
          />
        </div>

        {/* Brightness / Contrast / Saturation */}
        {(
          [
            { key: 'brightness', label: '亮度' },
            { key: 'contrast', label: '對比' },
            { key: 'saturation', label: '飽和度' },
          ] as const
        ).map((item) => (
          <div key={item.key} className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span
                onDoubleClick={() => onCommit({ ...state, [item.key]: 1 })}
                className="cursor-pointer select-none"
              >
                {item.label}
              </span>
              <span className="font-mono text-[#71717A] dark:text-[#A1A1AA]">
                {Math.round(state[item.key] * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.02}
              value={state[item.key]}
              onChange={(e) => onCommit({ ...state, [item.key]: Number(e.target.value) })}
              className="w-full accent-[#E5A93B] cursor-pointer"
            />
          </div>
        ))}
      </div>

      {/* Collapsible Tone Curve */}
      <div className="border-t border-[#E2E2DC] pt-3 dark:border-[#22222A]">
        <button
          type="button"
          aria-expanded={curveExpanded}
          onClick={() => setCurveExpanded((v) => !v)}
          className="flex w-full items-center justify-between text-[11px] font-medium text-[#71717A] hover:text-[#141417] dark:text-[#8E8E98] dark:hover:text-white cursor-pointer"
        >
          <span>色調曲線</span>
          {curveExpanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>
        {curveExpanded && (
          <div className="mt-2.5">
            <CurveEditor
              curves={state.curves}
              histogram={histogram}
              onChange={(nextCurves) => onCommit({ ...state, curves: nextCurves })}
            />
          </div>
        )}
      </div>

      {/* Aspect Ratio Crop */}
      <div className="space-y-2 border-t border-[#E2E2DC] pt-3 dark:border-[#22222A]">
        <p className="text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">
          置中比例裁切
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {CROP_ASPECT_RATIOS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={state.cropPreset === preset.id}
              onClick={() => handleCropPreset(preset.id)}
              className={`h-7 rounded border text-[11px] font-mono transition-colors cursor-pointer ${
                state.cropPreset === preset.id
                  ? 'border-[#B87A14] bg-[#B87A14]/15 font-medium text-[#9A630C] dark:border-[#E5A93B] dark:bg-[#E5A93B]/15 dark:text-[#F0BA54]'
                  : 'border-[#DCDCD5] bg-white text-[#52525B] hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:text-[#A1A1AA]'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* JSON Presets */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-[#E2E2DC] pt-3 dark:border-[#22222A]">
        <button
          type="button"
          onClick={() => presetInputRef.current?.click()}
          className="inline-flex h-8 items-center justify-center gap-1 rounded border border-[#DCDCD5] bg-white text-[11px] hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:hover:bg-[#20202A] cursor-pointer"
        >
          <Upload className="h-3 w-3" />
          匯入預設
        </button>
        <button
          type="button"
          onClick={handleExportPreset}
          className="inline-flex h-8 items-center justify-center gap-1 rounded border border-[#DCDCD5] bg-white text-[11px] hover:bg-[#F4F4F5] dark:border-[#282832] dark:bg-[#17171E] dark:hover:bg-[#20202A] cursor-pointer"
        >
          <Download className="h-3 w-3" />
          匯出預設
        </button>
      </div>

      {/* Apply & Export Copy */}
      <button
        type="button"
        onClick={onOpenExport}
        className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#141417] px-3 text-xs font-medium text-white transition-colors hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] cursor-pointer"
      >
        <FileOutput className="h-3.5 w-3.5" />
        套用並匯出副本
      </button>
    </div>
  );
};
