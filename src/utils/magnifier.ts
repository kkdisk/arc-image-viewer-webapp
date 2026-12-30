export type MagnifierZoom = 2 | 4 | 8;

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MagnifierSample {
  px: number;
  py: number;
  inside: boolean;
}

export interface MagnifierBoxPos {
  left: number;
  top: number;
}

/**
 * 依序循環切換放大鏡倍率：2× → 4× → 8× → 2×。
 */
export function nextMagnifierZoom(current: MagnifierZoom): MagnifierZoom {
  if (current === 2) return 4;
  if (current === 4) return 8;
  return 2;
}

/**
 * 依倍率決定局部像素取樣半徑（網格邊長為 radius * 2 + 1）。
 */
export function getMagnifierRadius(zoom: MagnifierZoom): number {
  if (zoom === 2) return 11;
  if (zoom === 8) return 4;
  return 7;
}

/**
 * 將螢幕游標座標反算回原始影像像素座標，並完整處理旋轉（0/90/180/270°）與水平／垂直翻轉。
 */
export function computeMagnifierSample(
  cursorX: number,
  cursorY: number,
  imageRect: RectLike,
  naturalW: number,
  naturalH: number,
  rotation: number,
  flipH: boolean,
  flipV: boolean
): MagnifierSample {
  if (
    imageRect.width <= 0 ||
    imageRect.height <= 0 ||
    naturalW <= 0 ||
    naturalH <= 0
  ) {
    return { px: 0, py: 0, inside: false };
  }

  const u = (cursorX - imageRect.left) / imageRect.width;
  const v = (cursorY - imageRect.top) / imageRect.height;

  if (u < 0 || u >= 1 || v < 0 || v >= 1) {
    return { px: 0, py: 0, inside: false };
  }

  // 以影像中心為原點進行逆變換：rotate(-rotation) 後再逆翻轉
  let srcU = u;
  let srcV = v;
  const normRot = ((rotation % 360) + 360) % 360;

  if (normRot !== 0 || flipH || flipV) {
    const cx = u - 0.5;
    const cy = v - 0.5;

    let lx = cx;
    let ly = cy;
    if (normRot === 90) {
      lx = cy;
      ly = -cx;
    } else if (normRot === 180) {
      lx = -cx;
      ly = -cy;
    } else if (normRot === 270) {
      lx = -cy;
      ly = cx;
    }

    if (flipH) lx = -lx;
    if (flipV) ly = -ly;

    srcU = lx + 0.5;
    srcV = ly + 0.5;
  }

  // 加上極小容差避免 IEEE 754 減加 0.5 後的 0.09999999999999998 導致 floor 少 1 像素
  const px = Math.max(0, Math.min(naturalW - 1, Math.floor(srcU * naturalW + 1e-9)));
  const py = Math.max(0, Math.min(naturalH - 1, Math.floor(srcV * naturalH + 1e-9)));

  return { px, py, inside: true };
}

/**
 * 計算放大鏡浮動視窗相對於 viewport 的定位，自動避讓右邊與下邊並限制於視口範圍內。
 */
export function computeMagnifierPosition(
  cursorX: number,
  cursorY: number,
  viewportRect: RectLike,
  boxW: number,
  boxH: number,
  offset = 22
): MagnifierBoxPos {
  const relX = cursorX - viewportRect.left;
  const relY = cursorY - viewportRect.top;

  let left = relX + offset;
  let top = relY + offset;

  if (left + boxW > viewportRect.width - 8) {
    left = relX - boxW - offset;
  }
  if (top + boxH > viewportRect.height - 8) {
    top = relY - boxH - offset;
  }

  const maxLeft = Math.max(8, viewportRect.width - boxW - 8);
  const maxTop = Math.max(8, viewportRect.height - boxH - 8);

  return {
    left: Math.round(Math.max(8, Math.min(maxLeft, left))),
    top: Math.round(Math.max(8, Math.min(maxTop, top))),
  };
}
