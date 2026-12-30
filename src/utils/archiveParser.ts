import type {
  ArchiveFormat,
  ArchiveImageEntry,
  FilenameEncoding,
  FolderTreeNode,
  LoadedArchive,
  NestedArchiveEntry,
  SortKey,
} from '../types/archive';

const IMAGE_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};

const NESTED_ARCHIVE_EXTS = new Set(['zip', 'cbz', 'rar', 'cbr', '7z', 'cb7', 'epub', 'tar', 'tgz', 'gz']);

const naturalCollator = new Intl.Collator('zh-Hant', {
  numeric: true,
  sensitivity: 'base',
});

let cachedUnrarWasm: ArrayBuffer | null = null;
let cachedSevenZipWasmUrl: string | null = null;

async function loadUnrarEngine() {
  const [{ createExtractorFromData }, wasmMod] = await Promise.all([
    import('node-unrar-js'),
    import('node-unrar-js/esm/js/unrar.wasm?url'),
  ]);
  if (!cachedUnrarWasm) {
    const response = await fetch(wasmMod.default);
    if (!response.ok) {
      throw new Error('無法載入 RAR 解碼引擎（unrar.wasm）');
    }
    cachedUnrarWasm = await response.arrayBuffer();
  }
  return { createExtractorFromData, wasmBinary: cachedUnrarWasm };
}

/**
 * 判斷 7zz 的輸出訊息是否代表需要密碼或密碼錯誤。
 */
export function isSevenZipPasswordError(output: string): boolean {
  return /wrong password|can not open encrypted archive|data error in encrypted file/i.test(output);
}

async function loadSevenZipEngine(onLog: (line: string) => void) {
  const [factoryMod, wasmMod] = await Promise.all([
    import('7z-wasm'),
    import('7z-wasm/7zz.wasm?url'),
  ]);
  if (!cachedSevenZipWasmUrl) {
    cachedSevenZipWasmUrl = wasmMod.default;
  }
  const factory = factoryMod.default;
  return factory({
    locateFile: (filename: string) => {
      if (filename.endsWith('.wasm') && cachedSevenZipWasmUrl) {
        return cachedSevenZipWasmUrl;
      }
      return filename;
    },
    print: onLog,
    printErr: onLog,
  });
}

export class ArchivePasswordRequiredError extends Error {
  public readonly file: File;
  public readonly isWrongPassword: boolean;

  constructor(file: File, isWrongPassword = false) {
    super(isWrongPassword ? '壓縮檔密碼錯誤，請重新輸入' : '此壓縮檔已加密，請輸入密碼');
    this.name = 'ArchivePasswordRequiredError';
    this.file = file;
    this.isWrongPassword = isWrongPassword;
  }
}

export function getExtension(filename: string): string {
  const clean = filename.split('/').pop() || filename;
  const idx = clean.lastIndexOf('.');
  if (idx <= 0) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function isSupportedImageName(path: string): boolean {
  if (isSystemJunk(path)) return false;
  const ext = getExtension(path);
  return ext in IMAGE_MIME_MAP;
}

export function isSupportedArchiveName(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.endsWith('.zip') ||
    lower.endsWith('.cbz') ||
    lower.endsWith('.rar') ||
    lower.endsWith('.cbr') ||
    lower.endsWith('.7z') ||
    lower.endsWith('.cb7') ||
    lower.endsWith('.epub') ||
    lower.endsWith('.tar') ||
    lower.endsWith('.tar.gz') ||
    lower.endsWith('.tgz')
  );
}

function isSystemJunk(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return true;
  const base = segments[segments.length - 1];
  if (segments.includes('__MACOSX')) return true;
  if (base.startsWith('._')) return true;
  const lower = base.toLowerCase();
  if (lower === '.ds_store' || lower === 'thumbs.db' || lower === 'desktop.ini') return true;
  return false;
}

export function normalizeArchivePath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

export function splitPath(path: string): { folder: string; name: string } {
  const clean = normalizeArchivePath(path);
  const idx = clean.lastIndexOf('/');
  if (idx === -1) return { folder: '', name: clean };
  return {
    folder: clean.slice(0, idx),
    name: clean.slice(idx + 1),
  };
}

export function decodeBytesWithEncoding(bytes: Uint8Array, encoding: FilenameEncoding): string {
  if (encoding !== 'auto') {
    try {
      return new TextDecoder(encoding, { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    for (const candidate of ['big5', 'shift-jis', 'gbk'] as const) {
      try {
        const decoded = new TextDecoder(candidate, { fatal: true }).decode(bytes);
        if (!decoded.includes('\uFFFD')) {
          return decoded;
        }
      } catch {
        // try next encoding
      }
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

export function buildFolderTree(images: ArchiveImageEntry[]): FolderTreeNode {
  const root: FolderTreeNode = {
    path: '',
    name: '全部圖片',
    directCount: 0,
    totalCount: images.length,
    children: [],
  };

  const nodeMap = new Map<string, FolderTreeNode>();
  nodeMap.set('', root);

  for (const img of images) {
    if (!img.folder) {
      root.directCount += 1;
      continue;
    }

    const parts = img.folder.split('/');
    let currentPath = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const nextPath = currentPath ? `${currentPath}/${part}` : part;
      let node = nodeMap.get(nextPath);
      if (!node) {
        node = {
          path: nextPath,
          name: part,
          directCount: 0,
          totalCount: 0,
          children: [],
        };
        nodeMap.set(nextPath, node);
        const parent = nodeMap.get(currentPath)!;
        parent.children.push(node);
      }
      node.totalCount += 1;
      if (i === parts.length - 1) {
        node.directCount += 1;
      }
      currentPath = nextPath;
    }
  }

  const sortTree = (node: FolderTreeNode) => {
    node.children.sort((a, b) => naturalCollator.compare(a.name, b.name));
    node.children.forEach(sortTree);
  };
  sortTree(root);

  return root;
}

export function sortImages(images: ArchiveImageEntry[], sortKey: SortKey): ArchiveImageEntry[] {
  switch (sortKey) {
    case 'name-asc':
      return images.toSorted((a, b) => naturalCollator.compare(a.path, b.path));
    case 'name-desc':
      return images.toSorted((a, b) => naturalCollator.compare(b.path, a.path));
    case 'archive-order':
      return images.toSorted((a, b) => a.archiveOrder - b.archiveOrder);
    case 'size-desc':
      return images.toSorted((a, b) => b.uncompressedSize - a.uncompressedSize);
    case 'size-asc':
      return images.toSorted((a, b) => a.uncompressedSize - b.uncompressedSize);
    case 'type':
      return images.toSorted(
        (a, b) => a.ext.localeCompare(b.ext) || naturalCollator.compare(a.path, b.path)
      );
    default:
      return [...images];
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function detectArchiveFormat(filename: string): ArchiveFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.cbz')) return 'cbz';
  if (lower.endsWith('.cbr')) return 'cbr';
  if (lower.endsWith('.rar')) return 'rar';
  if (lower.endsWith('.cb7')) return 'cb7';
  if (lower.endsWith('.7z')) return '7z';
  if (lower.endsWith('.epub')) return 'epub';
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.tar')) return 'tar';
  return 'zip';
}

interface InternalZipData {
  _data?: {
    compressedSize?: number;
    uncompressedSize?: number;
  };
}

/**
 * 檢查 ZIP 檔案緩衝區是否包含加密旗標（General Purpose Bit Flag bit 0）。
 * 會檢查第一個 Local File Header，並嘗試掃描 Central Directory 內的標頭避免僅首個目錄項目未加密。
 */
export function isEncryptedZipBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 30) return false;
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // 檢查 Local File Header（0x04034b50）
  if (view.getUint32(0, true) === 0x04034b50) {
    const flags = view.getUint16(6, true);
    if ((flags & 0x0001) !== 0) return true;
  }

  // 掃描 End of Central Directory（0x06054b50）以確認其他條目是否有加密旗標
  const maxScan = Math.min(bytes.length, 65557);
  const scanStart = bytes.length - maxScan;
  for (let i = bytes.length - 22; i >= scanStart; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      const cdOffset = view.getUint32(i + 16, true);
      const totalEntries = view.getUint16(i + 10, true);
      let pos = cdOffset;
      let checked = 0;
      while (pos + 46 <= bytes.length && checked < totalEntries && checked < 500) {
        if (view.getUint32(pos, true) !== 0x02014b50) break;
        const flags = view.getUint16(pos + 8, true);
        if ((flags & 0x0001) !== 0) return true;
        const nameLen = view.getUint16(pos + 28, true);
        const extraLen = view.getUint16(pos + 30, true);
        const commentLen = view.getUint16(pos + 32, true);
        pos += 46 + nameLen + extraLen + commentLen;
        checked += 1;
      }
      break;
    }
  }

  return false;
}

const ENCRYPTED_ZIP_MESSAGE =
  '此 ZIP 壓縮檔已加密；目前瀏覽器端僅支援 RAR / CBR 密碼解鎖，請先解密或改存為未加密 ZIP。';

async function parseZipLikeArchive(
  file: File,
  format: ArchiveFormat,
  encoding: FilenameEncoding,
  parentArchiveName?: string
): Promise<LoadedArchive> {
  const buffer = await file.arrayBuffer();
  if (isEncryptedZipBuffer(buffer)) {
    throw new Error(ENCRYPTED_ZIP_MESSAGE);
  }

  const { default: JSZip } = await import('jszip');
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(buffer, {
      decodeFileName: (bytes: string[] | Uint8Array | Buffer) => {
        if (bytes instanceof Uint8Array) {
          return decodeBytesWithEncoding(bytes, encoding);
        }
        if (Array.isArray(bytes)) {
          return bytes.join('');
        }
        return String(bytes);
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/encrypted|password/i.test(message)) {
      throw new Error(ENCRYPTED_ZIP_MESSAGE);
    }
    throw err;
  }

  const images: ArchiveImageEntry[] = [];
  const nestedArchives: NestedArchiveEntry[] = [];
  let order = 0;

  const archiveId = `arc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  zip.forEach((relativePath, entry) => {
    if (entry.dir) return;
    const cleanPath = normalizeArchivePath(relativePath);
    if (!cleanPath || isSystemJunk(cleanPath)) return;

    const ext = getExtension(cleanPath);
    const { folder, name } = splitPath(cleanPath);
    const internal = entry as unknown as InternalZipData;
    const uncompressedSize = internal._data?.uncompressedSize ?? 0;
    const compressedSize = internal._data?.compressedSize ?? uncompressedSize;

    if (ext in IMAGE_MIME_MAP) {
      const mimeType = IMAGE_MIME_MAP[ext];
      images.push({
        id: `${archiveId}-img-${order}`,
        name,
        path: cleanPath,
        folder,
        ext: ext.toUpperCase(),
        mimeType,
        archiveOrder: order,
        uncompressedSize,
        compressedSize,
        lastModified: entry.date ? new Date(entry.date) : null,
        loadBlob: async () => {
          try {
            const raw = await entry.async('uint8array');
            // 安全複製 view 的精確範圍，避免非零 byteOffset 導致混入相鄰位元組
            const copy = new Uint8Array(raw.byteLength);
            copy.set(raw);
            return new Blob([copy.buffer], { type: mimeType });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            if (/encrypted|password/i.test(message)) {
              throw new Error(ENCRYPTED_ZIP_MESSAGE);
            }
            throw err;
          }
        },
      });
      order += 1;
    } else if (NESTED_ARCHIVE_EXTS.has(ext) && isSupportedArchiveName(cleanPath)) {
      nestedArchives.push({
        id: `${archiveId}-nested-${nestedArchives.length}`,
        name,
        path: cleanPath,
        folder,
        size: uncompressedSize || compressedSize,
        loadFile: async () => {
          const blob = await entry.async('blob');
          return new File([blob], name, { type: blob.type || 'application/octet-stream' });
        },
      });
    }
  });

  images.sort((a, b) => naturalCollator.compare(a.path, b.path));

  return {
    id: archiveId,
    name: file.name,
    format,
    fileSize: file.size,
    sourceFile: file,
    encoding,
    images,
    nestedArchives,
    folderTree: buildFolderTree(images),
    loadedAt: Date.now(),
    lastSelectedId: images[0]?.id ?? null,
    starredIds: [],
    parentArchiveName,
  };
}

async function parseRarArchive(
  file: File,
  format: 'rar' | 'cbr',
  password?: string,
  parentArchiveName?: string
): Promise<LoadedArchive> {
  const [{ createExtractorFromData, wasmBinary }, data] = await Promise.all([
    loadUnrarEngine(),
    file.arrayBuffer(),
  ]);

  let extractor;
  try {
    extractor = await createExtractorFromData({
      wasmBinary,
      data,
      password,
    });
  } catch (err) {
    const reason = (err as { reason?: string })?.reason;
    if (reason === 'ERAR_MISSING_PASSWORD') {
      throw new ArchivePasswordRequiredError(file, false);
    }
    if (reason === 'ERAR_BAD_PASSWORD') {
      throw new ArchivePasswordRequiredError(file, true);
    }
    throw err;
  }

  let listResult;
  try {
    listResult = extractor.getFileList();
  } catch (err) {
    const reason = (err as { reason?: string })?.reason;
    if (reason === 'ERAR_MISSING_PASSWORD') {
      throw new ArchivePasswordRequiredError(file, false);
    }
    if (reason === 'ERAR_BAD_PASSWORD') {
      throw new ArchivePasswordRequiredError(file, true);
    }
    throw err;
  }

  const isSolid = Boolean(listResult.arcHeader.flags.solid);
  const headers = Array.from(listResult.fileHeaders);

  const hasEncryptedFile = headers.some((h) => !h.flags.directory && h.flags.encrypted);
  if (hasEncryptedFile && !password) {
    throw new ArchivePasswordRequiredError(file, false);
  }

  const archiveId = `arc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const images: ArchiveImageEntry[] = [];
  const nestedArchives: NestedArchiveEntry[] = [];

  // Cache extracted bytes for solid archives (so extracting one by one doesn't rescan from start)
  const solidCache = new Map<string, Uint8Array>();
  let solidPromise: Promise<void> | null = null;

  const ensureSolidExtracted = async (targetNames: Set<string>) => {
    if (solidPromise) return solidPromise;
    solidPromise = (async () => {
      try {
        const extracted = extractor.extract({
          files: (header) => targetNames.has(header.name),
          password,
        });
        for (const item of extracted.files) {
          if (item.extraction) {
            solidCache.set(item.fileHeader.name, item.extraction);
          }
        }
      } catch (err) {
        const reason = (err as { reason?: string })?.reason;
        if (reason === 'ERAR_BAD_PASSWORD' || reason === 'ERAR_MISSING_PASSWORD') {
          throw new ArchivePasswordRequiredError(file, reason === 'ERAR_BAD_PASSWORD');
        }
        throw err;
      }
    })();
    return solidPromise;
  };

  const validRawNames = new Set<string>();
  const validHeaders = headers.filter((h) => {
    if (h.flags.directory) return false;
    const cleanPath = normalizeArchivePath(h.name);
    if (!cleanPath || isSystemJunk(cleanPath)) return false;
    const ext = getExtension(cleanPath);
    if (ext in IMAGE_MIME_MAP || (NESTED_ARCHIVE_EXTS.has(ext) && isSupportedArchiveName(cleanPath))) {
      validRawNames.add(h.name);
      return true;
    }
    return false;
  });

  // 驗證密碼：Solid RAR 直接一次解壓至 solidCache，避免重複掃描；非 Solid 僅解出第一張驗證並於首次讀取後釋放
  let verifiedNonSolidBytes: { name: string; bytes: Uint8Array } | null = null;
  if (hasEncryptedFile && password && validHeaders.length > 0) {
    if (isSolid) {
      await ensureSolidExtracted(validRawNames);
    } else {
      try {
        const testHeader = validHeaders[0];
        const testExtract = extractor.extract({ files: [testHeader.name], password });
        for (const item of testExtract.files) {
          if (item.extraction) {
            verifiedNonSolidBytes = { name: item.fileHeader.name, bytes: item.extraction };
          }
        }
      } catch (err) {
        const reason = (err as { reason?: string })?.reason;
        if (reason === 'ERAR_BAD_PASSWORD' || reason === 'ERAR_MISSING_PASSWORD') {
          throw new ArchivePasswordRequiredError(file, true);
        }
      }
    }
  }

  let order = 0;

  for (const header of validHeaders) {
    const rawName = header.name;
    const cleanPath = normalizeArchivePath(rawName);
    const ext = getExtension(cleanPath);
    const { folder, name } = splitPath(cleanPath);
    const parsedTime = header.time ? new Date(header.time) : null;
    const lastModified = parsedTime && !Number.isNaN(parsedTime.getTime()) ? parsedTime : null;

    const loadBytes = async (): Promise<Uint8Array> => {
      if (isSolid) {
        const cached = solidCache.get(rawName);
        if (cached) return cached;
        await ensureSolidExtracted(validRawNames);
        const bytes = solidCache.get(rawName);
        if (!bytes) throw new Error(`無法從 RAR 讀取 ${name}`);
        return bytes;
      }

      // 非 Solid RAR 若剛好命中密碼驗證暫存，取出後立即釋放，避免永久駐留記憶體
      if (verifiedNonSolidBytes && verifiedNonSolidBytes.name === rawName) {
        const bytes = verifiedNonSolidBytes.bytes;
        verifiedNonSolidBytes = null;
        return bytes;
      }

      const extracted = extractor.extract({ files: [rawName], password });
      for (const item of extracted.files) {
        if (item.extraction) {
          return item.extraction;
        }
      }
      throw new Error(`無法從 RAR 解碼 ${name}`);
    };

    if (ext in IMAGE_MIME_MAP) {
      const mimeType = IMAGE_MIME_MAP[ext];
      images.push({
        id: `${archiveId}-img-${order}`,
        name,
        path: cleanPath,
        folder,
        ext: ext.toUpperCase(),
        mimeType,
        archiveOrder: order,
        uncompressedSize: header.unpSize,
        compressedSize: header.packSize,
        lastModified,
        loadBlob: async () => {
          const bytes = await loadBytes();
          return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
            type: mimeType,
          });
        },
      });
      order += 1;
    } else if (NESTED_ARCHIVE_EXTS.has(ext) && isSupportedArchiveName(cleanPath)) {
      nestedArchives.push({
        id: `${archiveId}-nested-${nestedArchives.length}`,
        name,
        path: cleanPath,
        folder,
        size: header.unpSize || header.packSize,
        loadFile: async () => {
          const bytes = await loadBytes();
          return new File(
            [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
            name
          );
        },
      });
    }
  }

  images.sort((a, b) => naturalCollator.compare(a.path, b.path));

  return {
    id: archiveId,
    name: file.name,
    format,
    fileSize: file.size,
    sourceFile: file,
    encoding: 'auto',
    images,
    nestedArchives,
    folderTree: buildFolderTree(images),
    loadedAt: Date.now(),
    lastSelectedId: images[0]?.id ?? null,
    starredIds: [],
    parentArchiveName,
  };
}

function readTarString(bytes: Uint8Array, offset: number, length: number, encoding: FilenameEncoding): string {
  let end = offset;
  const max = offset + length;
  while (end < max && bytes[end] !== 0) {
    end++;
  }
  return decodeBytesWithEncoding(bytes.subarray(offset, end), encoding).trim();
}

function parseTarOctal(bytes: Uint8Array, offset: number, length: number): number {
  if (length <= 0 || offset >= bytes.length) return 0;

  // 支援 GNU / POSIX base-256 二進位整數編碼（最高位元為 1）
  const first = bytes[offset];
  if ((first & 0x80) !== 0) {
    let val = first & 0x7f;
    for (let i = offset + 1; i < offset + length; i++) {
      val = val * 256 + bytes[i];
    }
    return Number.isSafeInteger(val) && val >= 0 ? val : 0;
  }

  let str = '';
  for (let i = offset; i < offset + length; i++) {
    const ch = bytes[i];
    if (ch === 0) break;
    str += String.fromCharCode(ch);
  }
  const trimmed = str.trim();
  if (!trimmed) return 0;
  return parseInt(trimmed, 8) || 0;
}

/**
 * 解析 TAR PAX 擴充標頭內容（格式為 `<長度> <鍵>=<值>\n`，UTF-8 編碼）。
 */
export function parsePaxHeaders(bytes: Uint8Array): Record<string, string> {
  const result: Record<string, string> = {};
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let pos = 0;

  while (pos < bytes.length) {
    let spaceIdx = pos;
    while (spaceIdx < bytes.length && bytes[spaceIdx] !== 0x20) {
      spaceIdx += 1;
    }
    if (spaceIdx >= bytes.length) break;

    const lenStr = decoder.decode(bytes.subarray(pos, spaceIdx));
    const recordLen = parseInt(lenStr, 10);
    if (!Number.isFinite(recordLen) || recordLen <= spaceIdx - pos + 1) break;

    const recordEnd = pos + recordLen;
    if (recordEnd > bytes.length) break;

    // 移除結尾換行字元 '\n'
    const payloadEnd = bytes[recordEnd - 1] === 0x0a ? recordEnd - 1 : recordEnd;
    const record = decoder.decode(bytes.subarray(spaceIdx + 1, payloadEnd));
    const eqIdx = record.indexOf('=');
    if (eqIdx > 0) {
      const key = record.slice(0, eqIdx);
      const value = record.slice(eqIdx + 1);
      result[key] = value;
    }

    pos = recordEnd;
  }

  return result;
}

async function parseTarArchive(
  file: File,
  format: 'tar' | 'tar.gz',
  encoding: FilenameEncoding,
  parentArchiveName?: string
): Promise<LoadedArchive> {
  const rawBuffer = new Uint8Array(await file.arrayBuffer());
  const tarBytes =
    format === 'tar.gz' ? (await import('fflate')).gunzipSync(rawBuffer) : rawBuffer;

  const images: ArchiveImageEntry[] = [];
  const nestedArchives: NestedArchiveEntry[] = [];
  const archiveId = `arc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let offset = 0;
  let order = 0;
  let pendingLongName: string | null = null;
  let globalPax: Record<string, string> = {};
  let pendingPax: Record<string, string> = {};

  while (offset + 512 <= tarBytes.length) {
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (tarBytes[offset + i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = readTarString(tarBytes, offset, 100, encoding);
    const headerSize = parseTarOctal(tarBytes, offset + 124, 12);
    const mtimeSec = parseTarOctal(tarBytes, offset + 136, 12);
    const typeFlag = String.fromCharCode(tarBytes[offset + 156]);
    const prefix = readTarString(tarBytes, offset + 345, 155, encoding);

    // 若非擴充標頭本身，合併全域與單檔 PAX 屬性
    const isMetaHeader = typeFlag === 'L' || typeFlag === 'x' || typeFlag === 'g';
    const effectivePax: Record<string, string> | null = !isMetaHeader
      ? { ...globalPax, ...pendingPax }
      : null;

    let size = headerSize;
    if (effectivePax?.size) {
      const paxSize = parseInt(effectivePax.size, 10);
      if (Number.isFinite(paxSize) && paxSize >= 0) {
        size = paxSize;
      }
    }

    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    const nextBlock = dataStart + Math.ceil(size / 512) * 512;

    if (typeFlag === 'L' && dataEnd <= tarBytes.length) {
      pendingLongName = readTarString(tarBytes, dataStart, size, encoding);
      offset = nextBlock;
      continue;
    }

    if (typeFlag === 'x' && dataEnd <= tarBytes.length) {
      const parsed = parsePaxHeaders(tarBytes.subarray(dataStart, dataEnd));
      pendingPax = { ...pendingPax, ...parsed };
      offset = nextBlock;
      continue;
    }

    if (typeFlag === 'g' && dataEnd <= tarBytes.length) {
      const parsed = parsePaxHeaders(tarBytes.subarray(dataStart, dataEnd));
      globalPax = { ...globalPax, ...parsed };
      offset = nextBlock;
      continue;
    }

    const fullPath = normalizeArchivePath(
      effectivePax?.path ??
        pendingLongName ??
        (prefix ? `${prefix}/${rawName}` : rawName)
    );
    pendingLongName = null;
    pendingPax = {};

    const isRegularFile = typeFlag === '0' || typeFlag === '\0' || typeFlag === '';
    if (isRegularFile && fullPath && !isSystemJunk(fullPath) && dataEnd <= tarBytes.length) {
      const ext = getExtension(fullPath);
      const { folder, name } = splitPath(fullPath);
      // 僅記錄位移與長度，讀取圖片當下才切片複製，避免解析當下記憶體倍增
      const entryStart = dataStart;
      const entryEnd = dataEnd;

      if (ext in IMAGE_MIME_MAP) {
        const mimeType = IMAGE_MIME_MAP[ext];
        images.push({
          id: `${archiveId}-img-${order}`,
          name,
          path: fullPath,
          folder,
          ext: ext.toUpperCase(),
          mimeType,
          archiveOrder: order,
          uncompressedSize: size,
          compressedSize: size,
          lastModified: mtimeSec > 0 ? new Date(mtimeSec * 1000) : null,
          loadBlob: async () => {
            const slice = tarBytes.slice(entryStart, entryEnd);
            return new Blob([slice.buffer as ArrayBuffer], { type: mimeType });
          },
        });
        order += 1;
      } else if (NESTED_ARCHIVE_EXTS.has(ext) && isSupportedArchiveName(fullPath)) {
        nestedArchives.push({
          id: `${archiveId}-nested-${nestedArchives.length}`,
          name,
          path: fullPath,
          folder,
          size,
          loadFile: async () => {
            const slice = tarBytes.slice(entryStart, entryEnd);
            return new File([slice], name);
          },
        });
      }
    }

    offset = nextBlock;
  }

  images.sort((a, b) => naturalCollator.compare(a.path, b.path));

  return {
    id: archiveId,
    name: file.name,
    format,
    fileSize: file.size,
    sourceFile: file,
    encoding,
    images,
    nestedArchives,
    folderTree: buildFolderTree(images),
    loadedAt: Date.now(),
    lastSelectedId: images[0]?.id ?? null,
    starredIds: [],
    parentArchiveName,
  };
}

interface SevenZipFs {
  mkdir(path: string): unknown;
  writeFile(path: string, data: Uint8Array): void;
  readdir(path: string): string[];
  stat(path: string): { mode: number; size: number; mtime: Date };
  isDir(mode: number): boolean;
  readFile(path: string): Uint8Array;
  unlink(path: string): void;
  rmdir(path: string): void;
}

function removeMemFsTree(fs: SevenZipFs, targetPath: string): void {
  try {
    const attr = fs.stat(targetPath);
    if (fs.isDir(attr.mode)) {
      const entries = fs.readdir(targetPath);
      for (const name of entries) {
        if (name === '.' || name === '..') continue;
        removeMemFsTree(fs, `${targetPath}/${name}`);
      }
      fs.rmdir(targetPath);
    } else {
      fs.unlink(targetPath);
    }
  } catch {
    // 清理失敗不覆蓋原始錯誤
  }
}

async function parseSevenZipArchive(
  file: File,
  format: '7z' | 'cb7',
  password?: string,
  parentArchiveName?: string
): Promise<LoadedArchive> {
  const logs: string[] = [];
  const sevenZip = await loadSevenZipEngine((line) => {
    logs.push(line);
  });
  const fs = sevenZip.FS as unknown as SevenZipFs;

  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const workDir = `/arc_${uid}`;
  const arcPath = `${workDir}/input.${format}`;
  const outDir = `${workDir}/out`;

  const images: ArchiveImageEntry[] = [];
  const nestedArchives: NestedArchiveEntry[] = [];
  const archiveId = `arc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  try {
    fs.mkdir(workDir);
    fs.mkdir(outDir);
    const data = new Uint8Array(await file.arrayBuffer());
    fs.writeFile(arcPath, data);

    const args = ['x', arcPath, `-o${outDir}`, '-y', `-p${password ?? ''}`];
    try {
      sevenZip.callMain(args);
    } catch (err) {
      const combined = `${logs.join('\n')}\n${err instanceof Error ? err.message : String(err)}`;
      if (isSevenZipPasswordError(combined)) {
        throw new ArchivePasswordRequiredError(file, Boolean(password));
      }
      throw new Error(`無法解壓縮 7z 檔案：${logs.slice(-3).join(' ') || '檔案可能已損毀'}`);
    }

    const combinedLogs = logs.join('\n');
    if (isSevenZipPasswordError(combinedLogs)) {
      throw new ArchivePasswordRequiredError(file, Boolean(password));
    }

    let order = 0;
    const walk = (dirPath: string, relPrefix: string) => {
      const items = fs.readdir(dirPath);
      for (const item of items) {
        if (item === '.' || item === '..') continue;
        const fullMemPath = `${dirPath}/${item}`;
        const relPath = normalizeArchivePath(relPrefix ? `${relPrefix}/${item}` : item);
        if (!relPath || isSystemJunk(relPath)) continue;

        const attr = fs.stat(fullMemPath);
        if (fs.isDir(attr.mode)) {
          walk(fullMemPath, relPath);
          continue;
        }

        const ext = getExtension(relPath);
        const { folder, name } = splitPath(relPath);
        const lastModified =
          attr.mtime && !Number.isNaN(attr.mtime.getTime()) ? new Date(attr.mtime) : null;

        if (ext in IMAGE_MIME_MAP) {
          const mimeType = IMAGE_MIME_MAP[ext];
          // 立即轉存獨立 Blob 並脫離 WASM MEMFS，以便 finally 釋放線性記憶體
          const raw = fs.readFile(fullMemPath);
          const copy = new Uint8Array(raw.byteLength);
          copy.set(raw);
          const blob = new Blob([copy.buffer], { type: mimeType });

          images.push({
            id: `${archiveId}-img-${order}`,
            name,
            path: relPath,
            folder,
            ext: ext.toUpperCase(),
            mimeType,
            archiveOrder: order,
            uncompressedSize: attr.size || blob.size,
            compressedSize: attr.size || blob.size,
            lastModified,
            loadBlob: async () => blob,
          });
          order += 1;
        } else if (NESTED_ARCHIVE_EXTS.has(ext) && isSupportedArchiveName(relPath)) {
          const raw = fs.readFile(fullMemPath);
          const copy = new Uint8Array(raw.byteLength);
          copy.set(raw);
          const nestedFile = new File([copy.buffer], name);

          nestedArchives.push({
            id: `${archiveId}-nested-${nestedArchives.length}`,
            name,
            path: relPath,
            folder,
            size: attr.size || nestedFile.size,
            loadFile: async () => nestedFile,
          });
        }
      }
    };

    walk(outDir, '');
  } finally {
    removeMemFsTree(fs, workDir);
  }

  images.sort((a, b) => naturalCollator.compare(a.path, b.path));

  return {
    id: archiveId,
    name: file.name,
    format,
    fileSize: file.size,
    sourceFile: file,
    encoding: 'utf-8',
    images,
    nestedArchives,
    folderTree: buildFolderTree(images),
    loadedAt: Date.now(),
    lastSelectedId: images[0]?.id ?? null,
    starredIds: [],
    parentArchiveName,
  };
}

export async function parseArchiveFile(
  file: File,
  encoding: FilenameEncoding = 'auto',
  parentArchiveName?: string,
  password?: string
): Promise<LoadedArchive> {
  const format = detectArchiveFormat(file.name);
  if (format === 'rar' || format === 'cbr') {
    return parseRarArchive(file, format, password, parentArchiveName);
  }
  if (format === '7z' || format === 'cb7') {
    return parseSevenZipArchive(file, format, password, parentArchiveName);
  }
  if (format === 'tar' || format === 'tar.gz') {
    return parseTarArchive(file, format, encoding, parentArchiveName);
  }
  return parseZipLikeArchive(file, format, encoding, parentArchiveName);
}

export function createArchiveFromLooseFiles(files: File[], label?: string): LoadedArchive {
  const archiveId = `loose-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const images: ArchiveImageEntry[] = [];
  let totalSize = 0;

  files.forEach((file, idx) => {
    const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const cleanPath = normalizeArchivePath(rawRel);
    if (!isSupportedImageName(cleanPath)) return;

    const ext = getExtension(cleanPath);
    const { folder, name } = splitPath(cleanPath);
    const mimeType = file.type || IMAGE_MIME_MAP[ext] || 'image/jpeg';
    totalSize += file.size;

    images.push({
      id: `${archiveId}-img-${idx}`,
      name,
      path: cleanPath,
      folder,
      ext: ext.toUpperCase(),
      mimeType,
      archiveOrder: idx,
      uncompressedSize: file.size,
      compressedSize: file.size,
      lastModified: file.lastModified ? new Date(file.lastModified) : null,
      loadBlob: async () => file,
    });
  });

  images.sort((a, b) => naturalCollator.compare(a.path, b.path));

  const firstFolder = images[0]?.folder?.split('/')[0];
  const archiveName = label || (firstFolder ? `${firstFolder} (本機資料夾)` : `本機圖片集合 (${images.length})`);

  return {
    id: archiveId,
    name: archiveName,
    format: firstFolder ? 'folder' : 'files',
    fileSize: totalSize,
    sourceFile: null,
    encoding: 'utf-8',
    images,
    nestedArchives: [],
    folderTree: buildFolderTree(images),
    loadedAt: Date.now(),
    lastSelectedId: images[0]?.id ?? null,
    starredIds: [],
  };
}

export async function exportStarredAsZip(
  archive: LoadedArchive,
  onProgress?: (pct: number) => void
): Promise<void> {
  const starredSet = new Set(archive.starredIds);
  const targets = archive.images.filter((img) => starredSet.has(img.id));
  if (targets.length === 0) return;

  const { default: JSZip } = await import('jszip');
  const outZip = new JSZip();
  for (let i = 0; i < targets.length; i++) {
    const img = targets[i];
    const blob = await img.loadBlob();
    outZip.file(img.path, blob);
    onProgress?.(Math.round(((i + 1) / targets.length) * 80));
  }

  const zipBlob = await outZip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
    (meta) => onProgress?.(80 + Math.round(meta.percent * 0.2))
  );

  const baseName = archive.name.replace(/\.(zip|cbz|rar|cbr|7z|cb7|epub|tar\.gz|tgz|tar)$/i, '');
  triggerDownload(zipBlob, `${baseName}_精選_${targets.length}張.zip`);
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
