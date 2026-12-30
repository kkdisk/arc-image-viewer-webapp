import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';

/**
 * 目前的通知內容。Modal 開啟時對話框以外的內容皆為 `inert` 且位於背景之下，
 * 因此通知必須渲染在 `<dialog>` 內部才看得見、點得到並可被輔助科技讀取。
 */
export const DialogToastContext = createContext<React.ReactNode>(null);

interface NativeDialogProps {
  labelledBy: string;
  /** 是否允許點擊背景與按 Esc 關閉（例如匯出／打包進行中時設為 false） */
  dismissible?: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * 基於原生 `<dialog>` + `showModal()` 的共用 Modal 容器：
 * - 自動提供 Top Layer、背景 `inert`、焦點限制、Esc 關閉與焦點歸還。
 * - 透過 `closedby="any"` 提供點擊背景關閉，並於不支援 `closedBy` 的瀏覽器啟用 pointerdown/up 座標備援。
 */
export const NativeDialog: React.FC<NativeDialogProps> = ({
  labelledBy,
  dismissible = true,
  onClose,
  children,
  className = '',
}) => {
  const toast = useContext(DialogToastContext);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;

  // 必須使用 layout effect：其清理函式於節點移出 DOM 前執行，close() 才能將焦點歸還給開啟者
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open && typeof dialog.showModal === 'function') {
      dialog.showModal();
    }

    const handleClose = () => {
      onCloseRef.current();
    };
    const handleCancel = (e: Event) => {
      if (!dismissibleRef.current) {
        e.preventDefault();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    // 針對不支援 HTMLDialogElement.prototype.closedBy 的瀏覽器提供點擊背景關閉備援
    let cleanupLightDismiss: (() => void) | undefined;
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent): boolean => {
        // 對話框內的通知可能顯示在對話框邊界之外，不視為點擊背景
        if (e.target !== dialog) return false;
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (dismissibleRef.current && pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupLightDismiss = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      cleanupLightDismiss?.();
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={labelledBy}
      {...({ closedby: dismissible ? 'any' : 'none' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      className={`m-auto max-h-[calc(100vh-2rem)] max-w-[calc(100vw-2rem)] overflow-visible bg-transparent p-0 text-inherit backdrop:bg-black/65 backdrop:backdrop-blur-xs ${className}`}
    >
      {children}
      <div
        role="region"
        aria-label="系統通知"
        className="pointer-events-none fixed bottom-16 left-1/2 z-50 -translate-x-1/2"
      >
        {toast}
      </div>
    </dialog>
  );
};
