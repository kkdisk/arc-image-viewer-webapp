# 待辦清單（第一階段與第二階段移植）

## 步驟 0：計畫與相依套件
- [x] 建立 `tasks/plan.md` 與 `tasks/todo.md`
- [x] 安裝 `@tanstack/react-virtual`、`exifr`、`7z-wasm` 並確認 `7z-wasm` 資產與型別

## 第一階段：看圖手感與大圖包效能
- [x] 擴充 `src/types/archive.ts`（`ZoomSamplingMode`、`ArchiveFormat`、`ViewMode`、`SortKey`、`ExifMetadata`）
- [x] 實作 `src/utils/magnifier.ts` 與 `src/components/MagnifierOverlay.tsx`
- [x] 實作 `src/utils/sampling.ts` 並整合進 `SingleViewer`、`SpreadViewer`、`FullscreenSlideshow`
- [x] `SingleViewer` 加入可輸入縮放百分比、取樣模式切換與放大鏡開關
- [x] `ArchiveSidebar` 與 `GridGallery` 導入 `@tanstack/react-virtual` 虛擬滾動
- [x] `App.tsx` 與 `Modals.tsx` 補強快捷鍵（`Home`/`End`、`C`、`Ctrl+C`、`Ctrl+Shift+C`）與剪貼簿 `paste` 貼圖

## 第二階段：EXIF 日期篩選、雙圖比對、匯出副本與 7z 支援
- [x] 實作 `src/utils/exif.ts`，整合背景 EXIF 索引、日期篩選面板與日期排序
- [x] `InspectorPanel` 呈現 EXIF 拍攝資訊與「匯出副本」按鈕
- [x] 實作 `src/utils/compare.ts` 與 `src/components/CompareViewer.tsx`（並排同步＋滑桿捲簾＋外部參考圖）
- [x] 實作 `src/utils/imageExport.ts` 與 `src/components/ExportModal.tsx`（PNG/JPEG/WebP、品質、改尺寸、底色）
- [x] `src/utils/archiveParser.ts` 新增 `7z` / `cb7` 解析與密碼處理，並同步更新介面文案與 `accept` 清單

## 第三步：測試與自動化檢查機制
- [x] 新增 `magnifier`、`sampling`、`exif`、`compare`、`imageExport` 單元測試並擴充 `archiveParser` 測試
- [x] 建立 `scripts/verify.mjs` 並於 `package.json` 新增 `verify` 與 `check` 指令
- [x] 執行 `npm run check`（`lint` + `test` + `build` + `verify`）全部通過

## 第三階段：進階工具（查重去重＋暗房調色）
- [x] 更新 `tasks/plan.md` 與 `tasks/todo.md` 納入第三階段
- [x] 實作 `src/utils/duplicateFinder.ts`（SHA-256、DCT pHash、Hamming、Union-Find、去重匯出 ZIP）
- [x] 實作 `src/components/DuplicateFinderModal.tsx`（掃描控制、進度、保留策略、定位與匯出）
- [x] 實作 `src/utils/darkroom.ts`（快速修復、6 種熱門風格、保形曲線、裁切、JSON 預設集、20 步歷史）
- [x] 實作 `src/components/CurveEditor.tsx` 與 `src/components/DarkroomPanel.tsx`
- [x] 整合至 `InspectorPanel`、`SingleViewer`、`ExportModal`、`App.tsx`、`Modals.tsx`、`README.md`
- [x] 新增 `duplicateFinder.test.ts` 與 `darkroom.test.ts` 並通過 `npm run check`

## Modern Web Guidance 現代化與無障礙強化
- [x] 第 1 批：`color-scheme`、標準 `scrollbar-color`/`scrollbar-width`、IME 安全 `Enter`、`ES2023` + `.toSorted()`、動態 `document.title`
- [x] 第 2 批：新增 `NativeDialog.tsx` 升級 4 個彈窗、無障礙 Live Region Toast、補齊 `<search>` / ARIA 語意與修復 `GridGallery` 巢狀按鈕
- [x] 第 3 批：新增 `scheduler.ts`，實作 `applyDarkroomToRgbaAsync` 與 `clusterByPHashAsync` 長任務切分
- [x] 補齊 `scheduler`、`darkroom` async 與 `duplicateFinder` async 測試並通過 `npm run check` 與 `legacy-scan`

## P0：收尾修正與 UI 回歸測試（v1.0.1）
- [x] `FullscreenSlideshow.tsx` 補上 `Ctrl/Meta/Alt` 組合鍵放行
- [x] `NativeDialog.tsx` 通知容器補上 `role="region" aria-label="系統通知"`
- [x] 安裝 `@testing-library/react` 與 `jsdom` 並新增 `src/components/__tests__/uiRegressions.test.tsx`（7 項 UI 回歸測試）
- [x] 升版至 `1.0.1`、通過 `npm run check` 並建立 tag `v1.0.1`

## P1：PWA 離線安裝、Code Splitting 與 Web Worker（v1.1.0）
- [x] 安裝 `vite-plugin-pwa`，建立 `public/pwa-icon.svg`、`pwa-192x192.png`、`pwa-512x512.png`，更新 `index.html`、`vite.config.ts`、`scripts/verify.mjs`
- [x] 將 7 個非首屏元件改為 `React.lazy` + `<Suspense>`，並將 `jszip`、`fflate`、`exifr` 改為動態 `import()`
- [x] 新增 `imageProcessor.worker.ts`、`imageWorkerClient.ts` 與 `imageWorkerClient.test.ts`，整合至 `darkroom.ts` 與 `duplicateFinder.ts`
- [x] 升版至 `1.1.0`、通過 `npm run check`（主 bundle < 500 kB）並建立 tag `v1.1.0`
