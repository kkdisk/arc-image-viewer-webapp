// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../../App';
import { FullscreenSlideshow } from '../FullscreenSlideshow';
import { GridGallery } from '../GridGallery';
import { PasswordModal } from '../Modals';
import { DialogToastContext, NativeDialog } from '../NativeDialog';
import { SingleViewer } from '../SingleViewer';
import type { ArchiveImageEntry, SlideshowSettings } from '../../types/archive';
import { ArchiveImageCache } from '../../utils/thumbnailEngine';

function createMockEntry(id: string, name = `${id}.png`): ArchiveImageEntry {
  return {
    id,
    name,
    path: `folder/${name}`,
    folder: 'folder',
    ext: 'PNG',
    mimeType: 'image/png',
    uncompressedSize: 1024,
    compressedSize: 512,
    lastModified: new Date(0),
    archiveOrder: 0,
    loadBlob: async () => new Blob(['mock'], { type: 'image/png' }),
  };
}

function createMockCache(): ArchiveImageCache {
  return {
    getCachedThumbUrl: () => 'blob:mock-thumb',
    getThumbUrl: async () => 'blob:mock-thumb',
    subscribeThumbById: () => () => {},
    getCachedFullUrl: () => 'blob:mock-full',
    getFullUrl: async () => 'blob:mock-full',
    prefetchFull: () => {},
    setProtectedFullIds: () => {},
    revokeAll: () => {},
  } as unknown as ArchiveImageCache;
}

const dialogReturnFocusMap = new WeakMap<HTMLDialogElement, HTMLElement | null>();

beforeAll(() => {
  // jsdom 尚未完整實作 HTMLDialogElement.showModal / close，補齊最小可用行為與焦點歸還
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    dialogReturnFocusMap.set(
      this,
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    );
    this.open = true;
    this.setAttribute('open', '');
  };

  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.removeAttribute('open');
    const prev = dialogReturnFocusMap.get(this);
    dialogReturnFocusMap.delete(this);
    this.dispatchEvent(new Event('close'));
    if (prev && prev.isConnected) {
      prev.focus();
    }
  };

  if (!window.matchMedia) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb(
          [
            {
              target,
              contentRect: {
                x: 0,
                y: 0,
                top: 0,
                left: 0,
                right: 960,
                bottom: 640,
                width: 960,
                height: 640,
                toJSON: () => ({}),
              },
              borderBoxSize: [],
              contentBoxSize: [],
              devicePixelContentBoxSize: [],
            } as ResizeObserverEntry,
          ],
          this
        );
      }
      unobserve() {}
      disconnect() {}
    };
  }

  if (!URL.createObjectURL) {
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
  }
  if (!URL.revokeObjectURL) {
    URL.revokeObjectURL = vi.fn();
  }
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = vi.fn();
  }

  // jsdom 預設所有元素寬高為 0，提供固定可視尺寸讓虛擬滾動渲染卡片
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 960;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 640;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return 640;
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('UI 回歸測試', () => {
  it('FullscreenSlideshow 忽略 Ctrl/Cmd/Alt 組合鍵，單鍵仍有效', () => {
    const images = [createMockEntry('img-1', '1.png'), createMockEntry('img-2', '2.png')];
    const onIndexChange = vi.fn();
    const onClose = vi.fn();
    const settings: SlideshowSettings = {
      intervalSec: 5,
      transition: 'fade',
      shuffle: false,
      loop: true,
    };

    render(
      <FullscreenSlideshow
        images={images}
        startIndex={0}
        archiveName="test.zip"
        cache={createMockCache()}
        settings={settings}
        samplingMode="smooth"
        onUpdateSettings={vi.fn()}
        onIndexChange={onIndexChange}
        onClose={onClose}
      />
    );

    // 忽略初次掛載時的 onIndexChange(startIndex) 通知
    onIndexChange.mockClear();

    const ctrlD = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, cancelable: true });
    const ctrlA = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true });
    const altLeft = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      altKey: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlD);
    window.dispatchEvent(ctrlA);
    window.dispatchEvent(altLeft);

    expect(ctrlD.defaultPrevented).toBe(false);
    expect(ctrlA.defaultPrevented).toBe(false);
    expect(altLeft.defaultPrevented).toBe(false);
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    const arrowRight = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
    act(() => {
      window.dispatchEvent(arrowRight);
    });
    expect(arrowRight.defaultPrevented).toBe(true);
    expect(onIndexChange).toHaveBeenCalledWith(1);

    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    act(() => {
      window.dispatchEvent(escape);
    });
    expect(escape.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('SingleViewer 保留 Ctrl+R / Ctrl+0 / Ctrl+= 原生組合鍵，單鍵 R / 0 仍有效', () => {
    const entry = createMockEntry('single-1');
    render(
      <SingleViewer
        entry={entry}
        currentIndex={0}
        totalCount={1}
        cache={createMockCache()}
        isStarred={false}
        samplingMode="smooth"
        onChangeSamplingMode={vi.fn()}
        onOpenExport={vi.fn()}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onToggleStar={vi.fn()}
        onDownloadCurrent={vi.fn()}
        onStartSlideshow={vi.fn()}
      />
    );

    const ctrlR = new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, cancelable: true });
    const ctrl0 = new KeyboardEvent('keydown', { key: '0', ctrlKey: true, cancelable: true });
    const ctrlEq = new KeyboardEvent('keydown', { key: '=', ctrlKey: true, cancelable: true });
    window.dispatchEvent(ctrlR);
    window.dispatchEvent(ctrl0);
    window.dispatchEvent(ctrlEq);

    expect(ctrlR.defaultPrevented).toBe(false);
    expect(ctrl0.defaultPrevented).toBe(false);
    expect(ctrlEq.defaultPrevented).toBe(false);

    const keyR = new KeyboardEvent('keydown', { key: 'r', cancelable: true });
    const key0 = new KeyboardEvent('keydown', { key: '0', cancelable: true });
    window.dispatchEvent(keyR);
    window.dispatchEvent(key0);

    expect(keyR.defaultPrevented).toBe(true);
    expect(key0.defaultPrevented).toBe(true);
  });

  it('PasswordModal 開啟後焦點落在密碼輸入框', () => {
    render(
      <PasswordModal
        filename="secret.rar"
        isWrongPassword={false}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const input = document.getElementById('archive-password-input');
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it('NativeDialog 卸載時先呼叫 close() 並將焦點歸還給觸發按鈕', () => {
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, 'close');

    const TestHarness: React.FC<{ open: boolean }> = ({ open }) => (
      <div>
        <button type="button">開啟視窗</button>
        {open && (
          <NativeDialog labelledBy="dlg-title" onClose={vi.fn()}>
            <h2 id="dlg-title">測試對話框</h2>
          </NativeDialog>
        )}
      </div>
    );

    const { rerender } = render(<TestHarness open={false} />);
    const trigger = screen.getByRole('button', { name: '開啟視窗' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(<TestHarness open />);
    const dialog = document.querySelector('dialog');
    expect(dialog?.open).toBe(true);

    rerender(<TestHarness open={false} />);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it('NativeDialog 內通知容器具備 region 地標且點擊關閉不會關掉對話框', () => {
    const onDialogClose = vi.fn();
    const onDismissToast = vi.fn();

    render(
      <DialogToastContext.Provider
        value={
          <div role="status">
            <span>測試通知</span>
            <button type="button" onClick={onDismissToast}>
              關閉通知
            </button>
          </div>
        }
      >
        <NativeDialog labelledBy="toast-dlg-title" onClose={onDialogClose}>
          <h2 id="toast-dlg-title">含通知對話框</h2>
        </NativeDialog>
      </DialogToastContext.Provider>
    );

    const dialog = document.querySelector('dialog');
    expect(dialog).not.toBeNull();
    const region = dialog!.querySelector('[role="region"][aria-label="系統通知"]');
    expect(region).not.toBeNull();
    expect(region?.textContent).toContain('測試通知');

    const dismissBtn = screen.getByRole('button', { name: '關閉通知' });
    fireEvent.click(dismissBtn);
    expect(onDismissToast).toHaveBeenCalledTimes(1);
    expect(onDialogClose).not.toHaveBeenCalled();
  });

  it('GridGallery 卡片主按鈕使用內縮焦點外框（-outline-offset-2）', () => {
    const images = [createMockEntry('grid-1', 'cover.png')];
    const { container } = render(
      <GridGallery
        images={images}
        selectedId={null}
        starredSet={new Set()}
        density="standard"
        cache={createMockCache()}
        onSelectAndOpen={vi.fn()}
        onToggleStar={vi.fn()}
        onDownloadImage={vi.fn()}
      />
    );

    const mainBtn = container.querySelector('article button');
    expect(mainBtn).not.toBeNull();
    const cls = mainBtn?.className ?? '';
    expect(cls).toContain('focus-visible:-outline-offset-2');
    expect(cls).not.toContain('focus-visible:outline-inset');
  });

  it('App 在快捷鍵視窗開啟時隔離 G/P 並保留 ?，關閉後不攔截 Ctrl+V/Ctrl+S', () => {
    render(<App />);

    // 開啟快捷鍵說明視窗
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByText('鍵盤快捷鍵')).toBeTruthy();

    // 開啟期間按 G 與 P 不應觸發切換或關閉視窗
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.getByText('鍵盤快捷鍵')).toBeTruthy();

    // 再按 ? 關閉快捷鍵視窗
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByText('鍵盤快捷鍵')).toBeNull();

    // 驗證原生組合鍵不被攔截
    const ctrlV = new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, cancelable: true });
    const ctrlS = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
    window.dispatchEvent(ctrlV);
    window.dispatchEvent(ctrlS);
    expect(ctrlV.defaultPrevented).toBe(false);
    expect(ctrlS.defaultPrevented).toBe(false);
  });
});
