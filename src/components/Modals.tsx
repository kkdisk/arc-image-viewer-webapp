import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Lock, X } from 'lucide-react';

interface PasswordModalProps {
  filename: string;
  isWrongPassword: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({
  filename,
  isWrongPassword,
  onSubmit,
  onCancel,
}) => {
  const [password, setPassword] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    onSubmit(password);
  };

  return (
    <div
      onClick={onCancel}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-[#E2E2DC] bg-white p-6 shadow-2xl dark:border-[#262630] dark:bg-[#141419]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#E5A93B]/15 text-[#B87A14] dark:text-[#E5A93B]">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="password-modal-title"
                className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]"
              >
                輸入壓縮檔密碼
              </h2>
              <p className="mt-0.5 truncate max-w-[210px] text-xs text-[#71717A] dark:text-[#8E8E98]">
                {filename}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="關閉密碼輸入視窗"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#71717A] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="請輸入解壓密碼"
              aria-label="解壓密碼"
              className="h-10 w-full rounded-lg border border-[#D4D4D8] bg-white px-3 text-sm text-[#141417] focus:border-[#E5A93B] focus:outline-none dark:border-[#2C2C36] dark:bg-[#0D0D11] dark:text-[#F4F4F6]"
            />
            {isWrongPassword && (
              <p className="mt-1.5 text-xs text-red-500">密碼不正確，請再試一次。</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-9 rounded-lg border border-[#DCDCD5] px-4 text-xs font-medium text-[#3F3F46] hover:bg-[#F4F4F5] dark:border-[#2A2A34] dark:text-[#C4C4CC] dark:hover:bg-[#1E1E26] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              className="h-9 rounded-lg bg-[#141417] px-4 text-xs font-medium text-white hover:bg-[#27272A] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] cursor-pointer"
            >
              解鎖並開啟
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUT_ITEMS: Array<{ keys: string; desc: string }> = [
  { keys: '← / → 或 A / D', desc: '切換上一張 / 下一張圖片' },
  { keys: 'Home / End', desc: '跳至第一張 / 最後一張' },
  { keys: 'P 或 F5', desc: '一鍵進入全螢幕幻燈片播放' },
  { keys: 'Space（幻燈片中）', desc: '暫停 / 繼續自動播放' },
  { keys: '↑ / ↓（幻燈片中）', desc: '增加 / 縮短每張停留秒數' },
  { keys: '+ / - / 滾輪', desc: '放大 / 縮小影像' },
  { keys: '0 / 1 / 雙擊圖片', desc: '符合視窗 / 100% 原圖尺寸' },
  { keys: 'M / Shift+M', desc: '開關局部放大鏡 / 切換 2×·4×·8×' },
  { keys: 'R / Shift+R', desc: '順時針 / 逆時針旋轉 90°' },
  { keys: 'V / B / C / G', desc: '單頁 / 雙頁漫畫 / 雙圖比對 / 網格總覽' },
  { keys: 'Ctrl+C / Ctrl+V', desc: '複製目前圖片 / 貼上剪貼簿圖片檢視' },
  { keys: 'Ctrl+Shift+C', desc: '複製壓縮檔內來源路徑' },
  { keys: 'Ctrl+Z / Ctrl+Y', desc: '暗房調色復原 / 重做' },
  { keys: 'S', desc: '標記或取消精選星號' },
  { keys: '[ / I', desc: '開關左側縮圖側邊欄 / 右側資訊面板' },
  { keys: 'Esc', desc: '退出幻燈片或關閉視窗' },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-[#E2E2DC] bg-white p-6 shadow-2xl dark:border-[#262630] dark:bg-[#141419]"
      >
        <div className="flex items-center justify-between border-b border-[#E2E2DC] pb-3 dark:border-[#22222A]">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[#B87A14] dark:text-[#E5A93B]" />
            <h2
              id="shortcuts-modal-title"
              className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]"
            >
              鍵盤快捷鍵
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="關閉快捷鍵視窗"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#71717A] hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#E5A93B] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 divide-y divide-[#ECECE8] dark:divide-[#1F1F27]">
          {SHORTCUT_ITEMS.map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-4 py-2 text-xs">
              <span className="text-[#52525B] dark:text-[#A1A1AA]">{item.desc}</span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F4] px-2 py-0.5 font-mono text-[11px] text-[#18181B] dark:border-[#2C2C36] dark:bg-[#1B1B22] dark:text-[#EDEDEF] whitespace-nowrap shrink-0">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
