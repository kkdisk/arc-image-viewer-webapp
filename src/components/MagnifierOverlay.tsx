import React, { useEffect, useRef, useState } from 'react';
import {
  computeMagnifierPosition,
  computeMagnifierSample,
  getMagnifierRadius,
  type MagnifierZoom,
  type RectLike,
} from '../utils/magnifier';

interface MagnifierOverlayProps {
  imgEl: HTMLImageElement | null;
  viewportRect: RectLike | null;
  imageRect: RectLike | null;
  cursorPos: { x: number; y: number } | null;
  zoom: MagnifierZoom;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
}

const CANVAS_SIZE = 176;
const BOX_W = 196;
const BOX_H = 248;

interface PixelReadout {
  px: number;
  py: number;
  r: number;
  g: number;
  b: number;
  hex: string;
}

function toHex(n: number): string {
  return n.toString(16).padStart(2, '0').toUpperCase();
}

/**
 * 局部放大鏡浮動檢視器：擷取游標周圍原圖像素並繪製像素網格與準星，顯示 RGB / HEX 色票。
 */
export const MagnifierOverlay: React.FC<MagnifierOverlayProps> = ({
  imgEl,
  viewportRect,
  imageRect,
  cursorPos,
  zoom,
  rotation,
  flipH,
  flipV,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [readout, setReadout] = useState<PixelReadout | null>(null);

  const naturalW = imgEl?.naturalWidth ?? 0;
  const naturalH = imgEl?.naturalHeight ?? 0;

  const sample =
    cursorPos && imageRect && naturalW > 0 && naturalH > 0
      ? computeMagnifierSample(
          cursorPos.x,
          cursorPos.y,
          imageRect,
          naturalW,
          naturalH,
          rotation,
          flipH,
          flipV
        )
      : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl || !sample || !sample.inside) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const radius = getMagnifierRadius(zoom);
    const gridCount = radius * 2 + 1;
    const cellSize = CANVAS_SIZE / gridCount;

    if (!scratchCanvasRef.current) {
      scratchCanvasRef.current = document.createElement('canvas');
    }
    const scratch = scratchCanvasRef.current;
    if (scratch.width !== gridCount || scratch.height !== gridCount) {
      scratch.width = gridCount;
      scratch.height = gridCount;
    }
    const sCtx = scratch.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return;

    sCtx.clearRect(0, 0, gridCount, gridCount);
    const sx = sample.px - radius;
    const sy = sample.py - radius;

    // 計算有效來源區域（防止超出邊界）
    const srcX0 = Math.max(0, sx);
    const srcY0 = Math.max(0, sy);
    const srcX1 = Math.min(naturalW, sx + gridCount);
    const srcY1 = Math.min(naturalH, sy + gridCount);

    if (srcX1 > srcX0 && srcY1 > srcY0) {
      sCtx.imageSmoothingEnabled = false;
      sCtx.drawImage(
        imgEl,
        srcX0,
        srcY0,
        srcX1 - srcX0,
        srcY1 - srcY0,
        srcX0 - sx,
        srcY0 - sy,
        srcX1 - srcX0,
        srcY1 - srcY0
      );
    }

    // 繪製底色與放大像素格
    ctx.fillStyle = '#18181E';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scratch, 0, 0, gridCount, gridCount, 0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // 網格線（格子夠大時繪製）
    if (cellSize >= 10) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      for (let i = 1; i < gridCount; i++) {
        const pos = i * cellSize;
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, CANVAS_SIZE);
        ctx.moveTo(0, pos);
        ctx.lineTo(CANVAS_SIZE, pos);
      }
      ctx.stroke();
    }

    // 中心像素準星
    const centerPos = radius * cellSize;
    ctx.strokeStyle = '#E5A93B';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(centerPos, centerPos, cellSize, cellSize);

    // 讀取中心像素色彩
    try {
      const pixel = sCtx.getImageData(radius, radius, 1, 1).data;
      const r = pixel[0];
      const g = pixel[1];
      const b = pixel[2];
      setReadout({
        px: sample.px,
        py: sample.py,
        r,
        g,
        b,
        hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
      });
    } catch {
      setReadout({ px: sample.px, py: sample.py, r: 0, g: 0, b: 0, hex: '#000000' });
    }
  }, [imgEl, sample?.px, sample?.py, sample?.inside, zoom, naturalW, naturalH]);

  if (!imgEl || !viewportRect || !cursorPos || !sample || !sample.inside) {
    return null;
  }

  const pos = computeMagnifierPosition(
    cursorPos.x,
    cursorPos.y,
    viewportRect,
    BOX_W,
    BOX_H
  );

  return (
    <div
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        width: `${BOX_W}px`,
      }}
      className="pointer-events-none absolute z-30 rounded-lg border border-[#E5A93B]/70 bg-[#0F0F13]/92 p-2.5 text-[#F4F4F6] shadow-2xl backdrop-blur-md"
    >
      <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
        <span className="font-semibold text-[#E5A93B]">放大鏡 {zoom}×</span>
        <span className="text-white/75">
          ({sample.px}, {sample.py})
        </span>
      </div>

      <canvas
        ref={canvasRef}
        width={CANVAS_SIZE}
        height={CANVAS_SIZE}
        className="block h-[176px] w-[176px] rounded border border-white/15 bg-[#18181E]"
      />

      {readout && (
        <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[10px]">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 shrink-0 rounded-xs border border-white/25"
              style={{ backgroundColor: readout.hex }}
            />
            <span className="text-white/90">{readout.hex}</span>
          </div>
          <span className="text-white/60">
            {readout.r},{readout.g},{readout.b}
          </span>
        </div>
      )}
    </div>
  );
};
