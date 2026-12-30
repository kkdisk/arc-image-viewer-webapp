import { describe, expect, it, vi } from 'vitest';
import {
  applyDarkroomToRgba,
  applyDarkroomToRgbaAsync,
  buildCurveLut,
  commitDarkroomState,
  computeCenteredCropRect,
  createDarkroomHistory,
  createDefaultDarkroomState,
  isDarkroomIdentity,
  MAX_DARKROOM_HISTORY,
  parseToningPreset,
  redoDarkroomState,
  serializeToningPreset,
  STYLE_PRESETS,
  toggleQuickFix,
  undoDarkroomState,
} from '../darkroom';

describe('darkroom 暗房調色與曲線引擎', () => {
  it('toggleQuickFix 維持 autoEnhance 與自動對比／自動白平衡互斥，clarity 可並用', () => {
    let q = createDefaultDarkroomState().quickFix;
    q = toggleQuickFix(q, 'autoContrast');
    q = toggleQuickFix(q, 'clarity');
    expect(q).toEqual({
      autoEnhance: false,
      autoContrast: true,
      autoWhiteBalance: false,
      clarity: true,
    });

    q = toggleQuickFix(q, 'autoEnhance');
    expect(q).toEqual({
      autoEnhance: true,
      autoContrast: false,
      autoWhiteBalance: false,
      clarity: true,
    });

    q = toggleQuickFix(q, 'autoWhiteBalance');
    expect(q).toEqual({
      autoEnhance: false,
      autoContrast: false,
      autoWhiteBalance: true,
      clarity: true,
    });
  });

  it('buildCurveLut 平滑與折線模式端點準確且值域位於 0–255', () => {
    const pts = [
      { input: 0, output: 10 },
      { input: 64, output: 80 },
      { input: 192, output: 200 },
      { input: 255, output: 250 },
    ];
    const smooth = buildCurveLut(pts, 'smooth');
    const linear = buildCurveLut(pts, 'linear');
    expect(smooth[0]).toBe(10);
    expect(smooth[64]).toBe(80);
    expect(smooth[192]).toBe(200);
    expect(smooth[255]).toBe(250);
    expect(linear[128]).toBe(140);
    expect(smooth.every((v) => v >= 0 && v <= 255)).toBe(true);
  });

  it('applyDarkroomToRgba 在初始狀態下逐位元組不變，套用風格時保留 Alpha', () => {
    const rgba = new Uint8ClampedArray([
      120, 80, 60, 128,
      200, 190, 180, 255,
      10, 20, 30, 0,
    ]);
    const idle = createDefaultDarkroomState();
    expect(isDarkroomIdentity(idle)).toBe(true);
    expect(Array.from(applyDarkroomToRgba(rgba, 3, 1, idle))).toEqual(Array.from(rgba));

    expect(STYLE_PRESETS).toHaveLength(6);
    const bwState = {
      ...idle,
      style: { id: 'chic-bw' as const, strength: 100 },
    };
    const out = applyDarkroomToRgba(rgba, 3, 1, bwState);
    // Alpha 通道完全不變
    expect(out[3]).toBe(128);
    expect(out[7]).toBe(255);
    expect(out[11]).toBe(0);
    // 像素值已產生變化且不超出範圍
    expect(out[0]).not.toBe(rgba[0]);
  });

  it('computeCenteredCropRect 計算置中比例裁切框', () => {
    expect(computeCenteredCropRect(1600, 900, 'none')).toBeNull();
    const square = computeCenteredCropRect(2000, 1000, '1:1')!;
    expect(square.x).toBeCloseTo(0.25, 5);
    expect(square.y).toBe(0);
    expect(square.width).toBeCloseTo(0.5, 5);
    expect(square.height).toBe(1);

    const tall = computeCenteredCropRect(1000, 2000, '1:1')!;
    expect(tall.x).toBe(0);
    expect(tall.y).toBeCloseTo(0.25, 5);
    expect(tall.width).toBe(1);
    expect(tall.height).toBeCloseTo(0.5, 5);
  });

  it('JSON 預設集序列化與反序列化相容 Rust 版 Schema v1 並驗證非法值', () => {
    const state = {
      ...createDefaultDarkroomState(),
      temperature: 25,
      tint: -10,
      brightness: 1.12,
      contrast: 1.08,
      saturation: 0.9,
    };
    const json = serializeToningPreset('京都底片', state);
    const parsed = parseToningPreset(json);
    expect(parsed.name).toBe('京都底片');
    expect(parsed.patch.temperature).toBe(25);
    expect(parsed.patch.tint).toBe(-10);
    expect(parsed.patch.brightness).toBeCloseTo(1.12, 3);
    expect(parsed.patch.curves.interpolation).toBe('smooth');

    expect(() => parseToningPreset('{bad json')).toThrow();
    expect(() => parseToningPreset(JSON.stringify({ version: 2, algorithm: 2 }))).toThrow();
  });

  it('Undo / Redo 歷史管理遵守 20 步上限', () => {
    let history = createDarkroomHistory();
    for (let i = 1; i <= 25; i++) {
      history = commitDarkroomState(history, {
        ...history.present,
        temperature: i,
      });
    }
    expect(history.past).toHaveLength(MAX_DARKROOM_HISTORY);
    expect(history.present.temperature).toBe(25);

    history = undoDarkroomState(history);
    expect(history.present.temperature).toBe(24);
    expect(history.future).toHaveLength(1);

    history = redoDarkroomState(history);
    expect(history.present.temperature).toBe(25);
    expect(history.future).toHaveLength(0);
  });

  it('applyDarkroomToRgbaAsync 與同步版逐位元組完全一致', async () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = (i * 7) % 256;
      rgba[i + 1] = (i * 13) % 256;
      rgba[i + 2] = (i * 19) % 256;
      rgba[i + 3] = i % 8 === 0 ? 128 : 255;
    }
    const state = {
      ...createDefaultDarkroomState(),
      quickFix: { autoEnhance: true, autoContrast: false, autoWhiteBalance: false, clarity: true },
      style: { id: 'teal-orange' as const, strength: 75 },
      temperature: 15,
      contrast: 1.1,
    };
    const syncOut = applyDarkroomToRgba(rgba, 4, 4, state);
    const asyncOut = await applyDarkroomToRgbaAsync(rgba, 4, 4, state);
    expect(Array.from(asyncOut)).toEqual(Array.from(syncOut));
  });

  it('applyDarkroomToRgbaAsync 於處理途中中止時停止運算並拋出 AbortError', async () => {
    // 每次讀取時鐘皆前進 100ms，使管線於每個檢查點都交還主執行緒
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 100));
    try {
      for (const clarity of [true, false]) {
        const controller = new AbortController();
        const state = {
          ...createDefaultDarkroomState(),
          temperature: 15,
          quickFix: { autoEnhance: false, autoContrast: false, autoWhiteBalance: false, clarity },
        };
        const task = applyDarkroomToRgbaAsync(
          new Uint8ClampedArray(256 * 256 * 4).fill(128), 256, 256, state, controller.signal
        );
        controller.abort();
        await expect(task).rejects.toMatchObject({ name: 'AbortError' });
      }
    } finally {
      clock.mockRestore();
    }
  });
});
