import fs from 'fs';
import path from 'path';

const rootDir = path.resolve(import.meta.dirname, '..');
const srcDir = path.join(rootDir, 'src');
const distDir = path.join(rootDir, 'dist');
const distAssetsDir = path.join(distDir, 'assets');

const errors = [];

// 1. 掃描 src/ 非測試檔，確保無遺留 debugger; 或 console.log(
function scanSource(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      scanSource(fullPath);
      continue;
    }
    if (!/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    const rel = path.relative(rootDir, fullPath);
    if (/\bdebugger\s*;/.test(content)) {
      errors.push(`[靜態檢查] ${rel} 含有未移除的 debugger;`);
    }
    if (/\bconsole\.log\s*\(/.test(content)) {
      errors.push(`[靜態檢查] ${rel} 含有未移除的 console.log(`);
    }
  }
}

if (fs.existsSync(srcDir)) {
  scanSource(srcDir);
} else {
  errors.push('[靜態檢查] 找不到 src/ 目錄');
}

// 2. 驗證 tasks/plan.md 與 tasks/todo.md 存在且無未勾選項目
const planPath = path.join(rootDir, 'tasks', 'plan.md');
const todoPath = path.join(rootDir, 'tasks', 'todo.md');
if (!fs.existsSync(planPath)) {
  errors.push('[文件檢查] 缺少 tasks/plan.md');
}
if (!fs.existsSync(todoPath)) {
  errors.push('[文件檢查] 缺少 tasks/todo.md');
} else {
  const todoContent = fs.readFileSync(todoPath, 'utf8');
  const unchecked = todoContent.match(/^- \[ \] .+$/gm);
  if (unchecked && unchecked.length > 0) {
    errors.push(`[文件檢查] tasks/todo.md 尚有 ${unchecked.length} 項未完成：\n  - ${unchecked.join('\n  - ')}`);
  }
}

// 3. 驗證 dist/ 建置產物完整性
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  errors.push('[建置檢查] 缺少 dist/index.html');
}
if (fs.existsSync(path.join(distDir, 'src', 'assets'))) {
  errors.push('[建置檢查] 偵測到冗餘的 dist/src/assets 目錄');
}
if (!fs.existsSync(distAssetsDir)) {
  errors.push('[建置檢查] 缺少 dist/assets 目錄');
} else {
  const assets = fs.readdirSync(distAssetsDir);
  if (!assets.some((f) => f.endsWith('.js'))) {
    errors.push('[建置檢查] dist/assets 缺少 JS 產物');
  }
  if (!assets.some((f) => f.endsWith('.css'))) {
    errors.push('[建置檢查] dist/assets 缺少 CSS 產物');
  }
  if (!assets.some((f) => /unrar.*\.wasm$/i.test(f))) {
    errors.push('[建置檢查] dist/assets 缺少 unrar*.wasm');
  }
  if (!assets.some((f) => /7zz.*\.wasm$/i.test(f))) {
    errors.push('[建置檢查] dist/assets 缺少 7zz*.wasm');
  }
}

for (const pwaFile of ['manifest.webmanifest', 'sw.js', 'pwa-icon.svg', 'pwa-192x192.png', 'pwa-512x512.png']) {
  if (!fs.existsSync(path.join(distDir, pwaFile))) {
    errors.push(`[PWA 檢查] 缺少 dist/${pwaFile}`);
  }
}

if (errors.length > 0) {
  console.error('自動化驗證失敗：\n' + errors.map((e) => `  ✗ ${e}`).join('\n'));
  process.exit(1);
}

console.log('✓ 靜態檢查通過（無 debugger / console.log）');
console.log('✓ 計畫與待辦清單檢查通過（tasks/plan.md、tasks/todo.md 全部完成）');
console.log('✓ 建置產物檢查通過（JS / CSS / unrar.wasm / 7zz.wasm / PWA 產物齊全，無冗餘目錄）');
