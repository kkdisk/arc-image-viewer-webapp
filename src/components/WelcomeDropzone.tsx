import React from 'react';
import {
  Archive,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Play,
  Sparkles,
  Upload,
} from 'lucide-react';
import { SAMPLE_PREVIEW_THUMBS } from '../utils/sampleArchive';

interface WelcomeDropzoneProps {
  isDragging: boolean;
  isLoadingSample: boolean;
  onOpenArchivePicker: () => void;
  onOpenFolderPicker: () => void;
  onLoadSampleArchive: () => void;
  onDownloadSampleArchive: () => void;
}

export const WelcomeDropzone: React.FC<WelcomeDropzoneProps> = ({
  isDragging,
  isLoadingSample,
  onOpenArchivePicker,
  onOpenFolderPicker,
  onLoadSampleArchive,
  onDownloadSampleArchive,
}) => {
  return (
    <div className="h-full w-full overflow-y-auto px-6 py-10 lg:px-14 lg:py-12">
      <div className="mx-auto flex max-w-6xl flex-col gap-12">
        {/* Hero Split — Balanced 2-Column Studio Frame */}
        <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
          {/* Left Typographic & Action Column */}
          <div className="flex flex-col justify-between gap-8 lg:col-span-6">
            <div className="space-y-5">
              <p className="text-xs font-medium tracking-wider text-[#B87A14] dark:text-[#E5A93B]">
                免解壓縮 · 瀏覽器本地端零上傳運算
              </p>

              <h1
                className="font-display text-3xl font-semibold tracking-tight text-[#141417] dark:text-[#F4F4F6] sm:text-4xl lg:text-[42px] lg:leading-[1.14]"
                style={{ textWrap: 'balance' }}
              >
                直接打開壓縮檔，像暗房燈箱一樣瀏覽每一幅影像
              </h1>

              <p className="max-w-xl text-[15px] leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                拖曳 ZIP、RAR、7Z、CBZ、CBR、CB7、EPUB 或 TAR.GZ 即可瞬間展開內部目錄與側邊欄高速縮圖。無需在硬碟留下大量暫存解壓檔案，並支援全螢幕淡入淡出幻燈片、雙頁漫畫與雙圖比對。
              </p>
            </div>

            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenArchivePicker}
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#141417] px-5 text-sm font-medium text-white transition-colors hover:bg-[#27272A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B] dark:bg-[#E5A93B] dark:text-[#0B0B0D] dark:hover:bg-[#F0BA54] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Archive className="h-4 w-4" />
                  開啟壓縮檔或圖片
                </button>

                <button
                  type="button"
                  onClick={onOpenFolderPicker}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#D4D4D8] bg-white px-4 text-sm font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B] dark:border-[#2E2E36] dark:bg-[#16161B] dark:text-[#E4E4E7] dark:hover:bg-[#1F1F26] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderOpen className="h-4 w-4" />
                  開啟資料夾
                </button>

                <button
                  type="button"
                  onClick={onLoadSampleArchive}
                  disabled={isLoadingSample}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#E5A93B]/45 bg-[#E5A93B]/10 px-4 text-sm font-medium text-[#9A630C] transition-colors hover:bg-[#E5A93B]/20 disabled:opacity-50 dark:text-[#F0BA54] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {isLoadingSample ? '正在打包範例 ZIP…' : '載入範例壓縮檔'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#71717A] dark:text-[#8E8E98]">
                <span className="font-mono">ZIP · RAR · 7Z · CBZ · CBR · CB7 · EPUB · TAR · TAR.GZ</span>
                <span aria-hidden="true">/</span>
                <button
                  type="button"
                  onClick={onDownloadSampleArchive}
                  className="inline-flex items-center gap-1 text-[#52525B] underline decoration-[#A1A1AA]/50 underline-offset-4 transition-colors hover:text-[#141417] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F6] cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  下載範例 ZIP 測試拖放
                </button>
              </div>
            </div>
          </div>

          {/* Right Interactive Drop Frame & Sample Mosaic */}
          <div className="lg:col-span-6">
            <button
              type="button"
              onClick={onOpenArchivePicker}
              className={`group relative flex h-full min-h-[340px] w-full flex-col justify-between overflow-hidden rounded-xl border p-6 text-left transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E5A93B] cursor-pointer ${
                isDragging
                  ? 'border-[#E5A93B] bg-[#E5A93B]/10 ring-2 ring-[#E5A93B]/40'
                  : 'border-[#E2E2DC] bg-white hover:border-[#C8C8C0] dark:border-[#24242C] dark:bg-[#131317] dark:hover:border-[#3A3A46]'
              }`}
            >
              {/* Curated 3-Image Preview Strip */}
              <div className="grid w-full grid-cols-12 gap-3">
                <div className="col-span-7 aspect-[16/10] overflow-hidden rounded-lg bg-[#1C1C22]">
                  <img
                    src={SAMPLE_PREVIEW_THUMBS[0]}
                    alt="京都禪庭木造涼亭範例預覽"
                    width={800}
                    height={500}
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="col-span-5 grid grid-rows-2 gap-3">
                  <div className="overflow-hidden rounded-lg bg-[#1C1C22]">
                    <img
                      src={SAMPLE_PREVIEW_THUMBS[1]}
                      alt="祇園雨夜石板巷範例預覽"
                      width={400}
                      height={250}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </div>
                  <div className="overflow-hidden rounded-lg bg-[#1C1C22]">
                    <img
                      src={SAMPLE_PREVIEW_THUMBS[4]}
                      alt="手作黑陶茶具組範例預覽"
                      width={400}
                      height={250}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </div>
                </div>
              </div>

              {/* Drop Affordance Footer */}
              <div className="mt-6 flex w-full items-center justify-between gap-4 border-t border-[#E4E4E7] pt-5 dark:border-[#24242C]">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F4F4F5] text-[#18181B] dark:bg-[#1E1E25] dark:text-[#E5A93B]">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-[#18181B] dark:text-[#F4F4F6]">
                      將壓縮檔拖曳至此處，或點擊選取檔案
                    </p>
                    <p className="mt-0.5 text-xs text-[#71717A] dark:text-[#8E8E98]">
                      支援多檔同時載入、巢狀壓縮檔與繁簡日文檔名自動偵測
                    </p>
                  </div>
                </div>
                <span className="hidden font-mono text-xs text-[#71717A] dark:text-[#8E8E98] sm:inline whitespace-nowrap shrink-0">
                  100% 本地讀取
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* Clean 3-Column Feature Strip — Unboxed Editorial Rhythm */}
        <div className="grid grid-cols-1 gap-8 border-t border-[#E2E2DC] pt-8 dark:border-[#22222A] md:grid-cols-3">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-mono text-[#71717A] dark:text-[#8E8E98]">
              <span>01</span>
              <span aria-hidden="true">/</span>
              <Archive className="h-3.5 w-3.5 text-[#B87A14] dark:text-[#E5A93B]" />
            </div>
            <h2 className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]">
              ZIP / RAR / 7Z 原生直讀
            </h2>
            <p className="text-sm leading-relaxed text-[#52525B] dark:text-[#9898A3]">
              內建 ZIP、RAR、7Z、CBZ、CBR、CB7、EPUB 與 TAR.GZ 解析引擎，支援密碼保護 RAR / 7Z、Big5 / Shift-JIS 中文檔名修正，以及壓縮檔內的巢狀壓縮包。
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-mono text-[#71717A] dark:text-[#8E8E98]">
              <span>02</span>
              <span aria-hidden="true">/</span>
              <ImageIcon className="h-3.5 w-3.5 text-[#B87A14] dark:text-[#E5A93B]" />
            </div>
            <h2 className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]">
              側邊欄高速縮圖預覽
            </h2>
            <p className="text-sm leading-relaxed text-[#52525B] dark:text-[#9898A3]">
              開啟壓縮檔後即時以非同步併發佇列產生輕量縮圖，在側邊欄快速預覽所有內部圖片、資料夾結構與壓縮率，點擊瞬間定位。
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-mono text-[#71717A] dark:text-[#8E8E98]">
              <span>03</span>
              <span aria-hidden="true">/</span>
              <Sparkles className="h-3.5 w-3.5 text-[#B87A14] dark:text-[#E5A93B]" />
            </div>
            <h2 className="font-display text-base font-semibold text-[#141417] dark:text-[#F4F4F6]">
              全螢幕淡入淡出幻燈片
            </h2>
            <p className="text-sm leading-relaxed text-[#52525B] dark:text-[#9898A3]">
              一鍵進入全螢幕沉浸播放模式，自由調整切換秒數、雙層平滑淡入淡出或柔焦縮放轉場、隨機與循環播放，滑鼠靜止後自動隱藏控制列。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
