import React, { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { HistogramData } from '../types/archive';
import {
  buildCurveLut,
  createDefaultCurvePoints,
  type CurveChannel,
  type CurvePoint,
  type CurveSet,
} from '../utils/darkroom';

interface CurveEditorProps {
  curves: CurveSet;
  histogram: HistogramData | null;
  onChange: (next: CurveSet) => void;
}

const SVG_W = 212;
const SVG_H = 156;
const MAX_POINTS = 16;

const CHANNEL_META: Array<{ id: CurveChannel; label: string; stroke: string }> = [
  { id: 'rgb', label: 'RGB', stroke: '#E5A93B' },
  { id: 'red', label: '紅', stroke: '#EF4444' },
  { id: 'green', label: '綠', stroke: '#22C55E' },
  { id: 'blue', label: '藍', stroke: '#3B82F6' },
];

export const CurveEditor: React.FC<CurveEditorProps> = ({ curves, histogram, onChange }) => {
  const [channel, setChannel] = useState<CurveChannel>('rgb');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const points = curves[channel];
  const activeMeta = CHANNEL_META.find((c) => c.id === channel)!;
  const lut = buildCurveLut(points, curves.interpolation);

  const toSvgX = (input: number) => (input / 255) * SVG_W;
  const toSvgY = (output: number) => SVG_H - (output / 255) * SVG_H;

  const clientToData = (clientX: number, clientY: number): CurvePoint => {
    const el = svgRef.current;
    if (!el) return { input: 0, output: 0 };
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    return { input: Math.round(nx * 255), output: Math.round(ny * 255) };
  };

  const updateChannelPoints = (nextPoints: CurvePoint[]) => {
    onChange({
      ...curves,
      [channel]: nextPoints,
    });
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (points.length >= MAX_POINTS) return;
    const pt = clientToData(e.clientX, e.clientY);
    // 若點擊位置太靠近既有控制點則不新增
    if (points.some((p) => Math.abs(p.input - pt.input) < 8)) return;
    const next = [...points, pt].sort((a, b) => a.input - b.input);
    const addedIdx = next.findIndex((p) => p.input === pt.input && p.output === pt.output);
    updateChannelPoints(next);
    if (addedIdx >= 0) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragIdx(addedIdx);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIdx === null) return;
    const pt = clientToData(e.clientX, e.clientY);
    const next = points.map((p) => ({ ...p }));
    const isFirst = dragIdx === 0;
    const isLast = dragIdx === next.length - 1;
    if (isFirst) {
      next[dragIdx] = { input: 0, output: pt.output };
    } else if (isLast) {
      next[dragIdx] = { input: 255, output: pt.output };
    } else {
      const minX = next[dragIdx - 1].input + 1;
      const maxX = next[dragIdx + 1].input - 1;
      next[dragIdx] = {
        input: Math.max(minX, Math.min(maxX, pt.input)),
        output: pt.output,
      };
    }
    updateChannelPoints(next);
  };

  const handlePointerUp = () => {
    setDragIdx(null);
  };

  const handleRemovePoint = (idx: number) => {
    if (idx === 0 || idx === points.length - 1) return;
    updateChannelPoints(points.filter((_, i) => i !== idx));
  };

  // 建立曲線 polyline 路徑
  const curvePath = (() => {
    const parts: string[] = [];
    for (let x = 0; x < 256; x += 2) {
      const px = toSvgX(x).toFixed(1);
      const py = toSvgY(lut[x]).toFixed(1);
      parts.push(`${x === 0 ? 'M' : 'L'} ${px} ${py}`);
    }
    parts.push(`L ${toSvgX(255).toFixed(1)} ${toSvgY(lut[255]).toFixed(1)}`);
    return parts.join(' ');
  })();

  // 疊加背景亮度直方圖路徑
  const histPath = (() => {
    if (!histogram || histogram.luma.length === 0) return null;
    const step = SVG_W / Math.max(1, histogram.luma.length - 1);
    let d = `M 0 ${SVG_H}`;
    histogram.luma.forEach((v, i) => {
      const x = i * step;
      const y = SVG_H - Math.max(0, Math.min(1, v)) * (SVG_H * 0.72);
      d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    d += ` L ${SVG_W} ${SVG_H} Z`;
    return d;
  })();

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-0.5 rounded bg-[#ECECE8] p-0.5 dark:bg-[#1A1A22]">
          {CHANNEL_META.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChannel(c.id)}
              className={`rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
                channel === c.id
                  ? 'bg-white font-semibold text-[#141417] shadow-xs dark:bg-[#2A2A36] dark:text-white'
                  : 'text-[#71717A] hover:text-[#141417] dark:text-[#9898A3]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              onChange({
                ...curves,
                interpolation: curves.interpolation === 'smooth' ? 'linear' : 'smooth',
              })
            }
            className="rounded border border-[#DCDCD5] px-1.5 py-0.5 text-[10px] text-[#52525B] hover:bg-[#ECECE8] dark:border-[#2A2A34] dark:text-[#A1A1AA] dark:hover:bg-[#1F1F28] cursor-pointer"
          >
            {curves.interpolation === 'smooth' ? '平滑' : '折線'}
          </button>
          <button
            type="button"
            onClick={() => updateChannelPoints(createDefaultCurvePoints())}
            title="重設此通道曲線"
            className="flex h-6 w-6 items-center justify-center rounded border border-[#DCDCD5] text-[#71717A] hover:text-[#141417] dark:border-[#2A2A34] dark:hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="h-[156px] w-full touch-none rounded-lg border border-[#DCDCD5] bg-[#ECECE8] dark:border-[#262630] dark:bg-[#0B0B0E] cursor-crosshair"
        aria-label="色調曲線編輯器"
      >
        {/* 4×4 輔助格線 */}
        {[1, 2, 3].map((i) => (
          <React.Fragment key={i}>
            <line
              x1={(SVG_W * i) / 4}
              y1={0}
              x2={(SVG_W * i) / 4}
              y2={SVG_H}
              stroke="rgba(128,128,140,0.18)"
              strokeWidth={1}
            />
            <line
              x1={0}
              y1={(SVG_H * i) / 4}
              x2={SVG_W}
              y2={(SVG_H * i) / 4}
              stroke="rgba(128,128,140,0.18)"
              strokeWidth={1}
            />
          </React.Fragment>
        ))}

        {/* 背景直方圖 */}
        {histPath && <path d={histPath} fill="rgba(148,148,160,0.18)" />}

        {/* 對角參考線 */}
        <line
          x1={0}
          y1={SVG_H}
          x2={SVG_W}
          y2={0}
          stroke="rgba(160,160,170,0.45)"
          strokeDasharray="3 3"
          strokeWidth={1}
        />

        {/* 主曲線 */}
        <path d={curvePath} fill="none" stroke={activeMeta.stroke} strokeWidth={2} />

        {/* 控制點 */}
        {points.map((pt, idx) => (
          <circle
            key={`${idx}-${pt.input}`}
            cx={toSvgX(pt.input)}
            cy={toSvgY(pt.output)}
            r={dragIdx === idx ? 5.5 : 4.5}
            fill="#141419"
            stroke={activeMeta.stroke}
            strokeWidth={2}
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              e.stopPropagation();
              svgRef.current?.setPointerCapture(e.pointerId);
              setDragIdx(idx);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              handleRemovePoint(idx);
            }}
          />
        ))}
      </svg>

      <p className="text-[10px] text-[#71717A] dark:text-[#8E8E98]">
        點擊空白新增點、拖曳調整、雙擊內點刪除（最多 16 點）
      </p>
    </div>
  );
};
