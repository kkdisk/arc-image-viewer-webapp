# 映匣 ArcView — 第一階段與第二階段移植計畫

> 參考專案：`D:\code\cytesi\image-viewer-rust_github`（v0.14.0）  
> 目標：在不破壞既有「純前端本地端運行、免解壓縮直覽」定位的前提下，移植第一階段（看圖手感與大圖包效能）與第二階段（EXIF 日期篩選、雙圖比對、匯出副本、`7z`/`CB7` 支援），並建立完整單元測試與自動化驗證機制。

## 一、相依套件選型

| 套件 | 用途 | 選型理由 |
|---|---|---|
| `@tanstack/react-virtual` | 側邊欄縮圖與網格總覽虛擬滾動 | 輕量、支援 React 19、動態量測與 `scrollToIndex` |
| `exifr` | 瀏覽器端 EXIF 讀取（只讀前 512 KiB） | 支援 JPEG/TIFF/WebP、ESM 與 TypeScript 型別完整 |
| `7z-wasm` | `7z` / `CB7` 瀏覽器端解壓 | 按需動態載入（不拖慢首屏）、WASM `7zz.wasm` 透過 Vite `?url` 打包 |

## 二、第一階段：看圖手感與大圖包效能

1. **虛擬滾動（側邊欄縮圖 + 網格總覽）**
   - [src/components/ArchiveSidebar.tsx](../src/components/ArchiveSidebar.tsx)：以 `useVirtualizer` 虛擬化單欄／雙欄縮圖列，移除個別 `scrollIntoView`，改由外層呼叫 `rowVirtualizer.scrollToIndex`。
   - [src/components/GridGallery.tsx](../src/components/GridGallery.tsx)：搭配 `ResizeObserver` 動態計算欄數與列高，僅渲染可視區列（`overscan: 4`）。
2. **局部放大鏡（Loupe / Magnifier）**
   - 新增 [src/utils/magnifier.ts](../src/utils/magnifier.ts)：座標反算（完整支援 0°/90°/180°/270° 旋轉與水平/垂直翻轉）、視口避讓定位、倍率循環（2×/4×/8×）。
   - 新增 [src/components/MagnifierOverlay.tsx](../src/components/MagnifierOverlay.tsx)：`176×176` Canvas 像素格放大檢視與中心座標/RGB/HEX 色票。
3. **縮放取樣模式、可輸入倍率與首末張導覽**
   - 新增 [src/utils/sampling.ts](../src/utils/sampling.ts)：支援 `smooth`（平滑）、`pixelated`（像素最近鄰）、`sharp`（SVG 銳化濾鏡，於放大 > 1.05× 時啟用）。
   - [src/components/SingleViewer.tsx](../src/components/SingleViewer.tsx)：點擊底部縮放百分比可輸入 10–800% 數值、切換取樣模式、開關放大鏡（`M` / `Shift+M`）。
   - 同步套用 `samplingMode` 至 [SpreadViewer.tsx](../src/components/SpreadViewer.tsx) 與 [FullscreenSlideshow.tsx](../src/components/FullscreenSlideshow.tsx)。
4. **剪貼簿與快捷鍵增強**
   - `Home` / `End` 跳首末張、`C` 切換雙圖比對。
   - `Ctrl+C` / `Cmd+C` 複製目前圖片（保留文字選取時的原生複製行為）。
   - `Ctrl+Shift+C` / `Cmd+Shift+C` 複製來源路徑（`壓縮檔名 :: 內部路徑`）。
   - 全域 `paste` 事件可直接貼上剪貼簿圖片為虛擬相簿開啟檢視。

## 三、第二階段：相簿管理與格式完整度

1. **EXIF 拍攝資訊與日期篩選／排序**
   - 新增 [src/utils/exif.ts](../src/utils/exif.ts)：只讀前 512 KiB 解析拍攝時間、相機品牌型號（去重）、焦段／光圈／快門／ISO；支援日期升降冪排序（未知日期一律置後）、日期篩選與日期分桶統計。
   - [src/App.tsx](../src/App.tsx)：當前圖即時解析 EXIF；開啟日期篩選面板或選取拍攝日期排序時，於背景併發（上限 4）建立索引並以世代 token 隔離。
   - [src/components/InspectorPanel.tsx](../src/components/InspectorPanel.tsx)：有 EXIF 資訊時呈現拍攝時間、相機與曝光參數。
2. **雙圖同步比對模式（Compare View）**
   - 新增 [src/utils/compare.ts](../src/utils/compare.ts) 與 [src/components/CompareViewer.tsx](../src/components/CompareViewer.tsx)。
   - 支援「並排同步（Side-by-Side）」與「滑桿捲簾（Split Curtain）」、同步縮放平移切換、同壓縮檔選圖與外部參考圖載入（結束自動釋放 ObjectURL）。
3. **匯出副本對話框（轉檔／品質／改尺寸）**
   - 新增 [src/utils/imageExport.ts](../src/utils/imageExport.ts) 與 [src/components/ExportModal.tsx](../src/components/ExportModal.tsx)。
   - 支援 PNG / JPEG / WebP、品質滑桿、寬高輸入與鎖定比例、快捷縮放（100%/75%/50%/25%）、JPEG 透明背景色，不改動來源壓縮檔。
4. **`7z` / `CB7` 壓縮檔支援**
   - [src/utils/archiveParser.ts](../src/utils/archiveParser.ts)：擴充 `7z` / `cb7` 支援，動態載入 `7z-wasm`，使用隔離 MEMFS 目錄解壓、整合密碼彈窗、轉存獨立 `Blob` 後立即清理 MEMFS。

## 四、測試與自動化檢查機制

- Vitest 單元測試：
  - `src/utils/__tests__/magnifier.test.ts`
  - `src/utils/__tests__/sampling.test.ts`
  - `src/utils/__tests__/exif.test.ts`
  - `src/utils/__tests__/compare.test.ts`
  - `src/utils/__tests__/imageExport.test.ts`
  - 擴充 `src/utils/__tests__/archiveParser.test.ts`（`7z`/`cb7` 格式偵測與密碼錯誤判斷）
- 自動化驗證腳本：[scripts/verify.mjs](../scripts/verify.mjs)
  - 掃描 `src/` 非測試檔禁止遺留 `debugger;` 或 `console.log(`。
  - 驗證 `tasks/plan.md`、`tasks/todo.md` 存在且無未完成項目。
  - 驗證 `dist/` 必備產物（`index.html`、JS、CSS、`unrar*.wasm`、`7zz*.wasm`）且不存在 `dist/src/assets`。
- 統一指令：`npm run check`（依序執行 `lint` → `test` → `build` → `verify`）。

## 五、第三階段：進階工具（查重去重＋暗房調色）

1. **壓縮檔內重複／相似圖片檢查器**
   - 新增 [src/utils/duplicateFinder.ts](../src/utils/duplicateFinder.ts)：純前端 SHA-256 精確查重（先依檔案大小分組加速）與 32×32 DCT pHash 感知相似分群（`UnionFind` + Hamming 距離）；支援合作式取消（`AbortSignal`）、保留策略（「保留最大檔」「保留首張」）與匯出去重 ZIP。
   - 新增 [src/components/DuplicateFinderModal.tsx](../src/components/DuplicateFinderModal.tsx)：模式切換、門檻滑桿（0–16）、即時進度、逐張排除與定位檢視、批次加入精選與匯出去重 ZIP。
2. **右側「資訊／暗房調色」雙分頁**
   - 新增 [src/utils/darkroom.ts](../src/utils/darkroom.ts)：完整非破壞式調色管線（清晰度預乘 Alpha 強化 → 快速修復含互斥規則 → 6 種熱門風格 → 白平衡 → 細部調整 → 保形平滑／折線色調曲線 LUT → 比例裁切）、20 步 Undo/Redo 歷史管理、相容 Rust 版 Schema v1 的 JSON 預設集匯入／匯出，以及 Canvas 預覽與全解析度輸出。
   - 新增 [src/components/CurveEditor.tsx](../src/components/CurveEditor.tsx) 與 [src/components/DarkroomPanel.tsx](../src/components/DarkroomPanel.tsx)。
   - 整合至 [InspectorPanel.tsx](../src/components/InspectorPanel.tsx)（「資訊／暗房調色」雙分頁）、[SingleViewer.tsx](../src/components/SingleViewer.tsx)（防閃爍預覽與按住對照原圖）、[ExportModal.tsx](../src/components/ExportModal.tsx)（套用調色與裁切全解析度輸出）與 [App.tsx](../src/App.tsx)（debounce 預覽、ObjectURL 釋放、`Ctrl+Z` / `Ctrl+Y` 復原重做）。
3. **測試補充**
   - 新增 `src/utils/__tests__/duplicateFinder.test.ts` 與 `src/utils/__tests__/darkroom.test.ts`。

## 六、Modern Web Guidance 現代化與無障礙強化

1. **第 1 批（快速修補）**：`index.html` 加入 `<meta name="color-scheme">`，`src/index.css` 補齊 `color-scheme`、`accent-color`、標準 `scrollbar-width`/`scrollbar-color`（含 `@supports not` 舊版備援）、`dialog:modal` 滾動隔離與 `.visually-hidden`；`SingleViewer` 縮放輸入框補上 IME 安全 `Enter` 判斷；`tsconfig.json` 升級至 `ES2023` 並改用 `.toSorted()`；動態更新 `document.title`。
2. **第 2 批（無障礙與原生疊層）**：新增 [src/components/NativeDialog.tsx](../src/components/NativeDialog.tsx)（原生 `<dialog>` + `showModal()` + `closedby` 與 pointerdown/up 備援），全面升級 `PasswordModal`、`ShortcutsModal`、`ExportModal`、`DuplicateFinderModal`；Toast 改用 `role="region"` + `role="status"`/`role="alert"` 並提供手動關閉與懸停/聚焦暫停；補齊 `<search>`、`aria-label`、`aria-pressed`、`aria-expanded`、`role="tablist"`、`role="img"`，修復 `GridGallery` 巢狀互動元素並優化 `WelcomeDropzone` 主預覽圖 LCP 屬性。
3. **第 3 批（INP 長任務切分）**：新增 [src/utils/scheduler.ts](../src/utils/scheduler.ts)（`scheduler.yield()` + `setTimeout` 降級），於 `darkroom.ts` 與 `duplicateFinder.ts` 新增依 50ms 預算讓出主執行緒的非同步版本並補齊一致性測試。

## 七、P0 收尾修正與 UI 回歸測試（v1.0.1）

1. [src/components/FullscreenSlideshow.tsx](../src/components/FullscreenSlideshow.tsx)：補上 `Ctrl/Meta/Alt` 組合鍵放行，避免幻燈片攔截瀏覽器原生快捷鍵。
2. [src/components/NativeDialog.tsx](../src/components/NativeDialog.tsx)：對話框內通知容器補上 `role="region" aria-label="系統通知"`，與主畫面無障礙地標一致。
3. 新增 [src/components/__tests__/uiRegressions.test.tsx](../src/components/__tests__/uiRegressions.test.tsx)（`// @vitest-environment jsdom` + `@testing-library/react`），涵蓋快捷鍵隔離、原生組合鍵、密碼視窗聚焦、`NativeDialog` 焦點歸還與通知層級、`GridGallery` 焦點外框與 `App` 快捷鍵視窗行為。

## 八、P1 PWA 離線安裝、Code Splitting 與 Web Worker（v1.1.0）

1. **PWA 離線安裝支援**：導入 `vite-plugin-pwa`，建立 `public/pwa-icon.svg`、`pwa-192x192.png`、`pwa-512x512.png`，更新 `index.html`、`vite.config.ts`（含 `scope: './'`、`start_url: './'` 與 Workbox WASM/資源預快取）與 `scripts/verify.mjs`。
2. **Code Splitting**：於 `App.tsx` 與 `InspectorPanel.tsx` 將 `CompareViewer`、`DuplicateFinderModal`、`ExportModal`、`FullscreenSlideshow`、`SpreadViewer`、`GridGallery`、`DarkroomPanel` 改為 `React.lazy` + `<Suspense>`；將 `jszip`、`fflate`、`exifr` 改為按需動態 `import()`，降低首屏主 bundle 體積。
3. **Web Worker 影像運算**：新增 [src/workers/imageProcessor.worker.ts](../src/workers/imageProcessor.worker.ts) 與 [src/utils/imageWorkerClient.ts](../src/utils/imageWorkerClient.ts)，將暗房渲染與查重 pHash 計算／聚類移入背景 Worker（支援 `OffscreenCanvas`、`AbortSignal` 與自動降級主執行緒），並新增 [src/utils/__tests__/imageWorkerClient.test.ts](../src/utils/__tests__/imageWorkerClient.test.ts)。
