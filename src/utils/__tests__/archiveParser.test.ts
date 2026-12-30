import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  decodeBytesWithEncoding,
  detectArchiveFormat,
  isEncryptedZipBuffer,
  isSevenZipPasswordError,
  isSupportedArchiveName,
  isSupportedImageName,
  normalizeArchivePath,
  parseArchiveFile,
  parsePaxHeaders,
  sortImages,
  splitPath,
} from '../archiveParser';
import type { ArchiveImageEntry } from '../../types/archive';

function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    target[offset + i] = text.charCodeAt(i);
  }
}

function writeOctal(target: Uint8Array, offset: number, length: number, value: number): void {
  const str = value.toString(8).padStart(length - 1, '0');
  writeAscii(target, offset, str);
  target[offset + length - 1] = 0;
}

function buildTarHeader(name: string, size: number, typeFlag: string): Uint8Array {
  const header = new Uint8Array(512);
  const nameBytes = new TextEncoder().encode(name).slice(0, 100);
  header.set(nameBytes, 0);
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, 1700000000);
  header[156] = typeFlag.charCodeAt(0);
  writeAscii(header, 257, 'ustar');
  return header;
}

function concatBlocks(blocks: Uint8Array[]): Uint8Array {
  const total = blocks.reduce((acc, b) => acc + b.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const b of blocks) {
    out.set(b, pos);
    pos += b.length;
  }
  return out;
}

function padTo512(data: Uint8Array): Uint8Array {
  const remainder = data.length % 512;
  if (remainder === 0) return data;
  const out = new Uint8Array(data.length + (512 - remainder));
  out.set(data, 0);
  return out;
}

function createPaxRecord(key: string, value: string): Uint8Array {
  const encoder = new TextEncoder();
  const payload = ` ${key}=${value}\n`;
  let totalLen = encoder.encode(payload).length + 2;
  while (true) {
    const candidate = `${totalLen}${payload}`;
    const len = encoder.encode(candidate).length;
    if (len === totalLen) {
      return encoder.encode(candidate);
    }
    totalLen = len;
  }
}

describe('archiveParser 核心工具與格式解析', () => {
  it('路徑正規化與系統垃圾檔過濾', () => {
    expect(normalizeArchivePath('\\folder\\01.jpg/')).toBe('folder/01.jpg');
    expect(splitPath('a/b/c.png')).toEqual({ folder: 'a/b', name: 'c.png' });
    expect(splitPath('root.webp')).toEqual({ folder: '', name: 'root.webp' });

    expect(isSupportedImageName('album/01.jpg')).toBe(true);
    expect(isSupportedImageName('album/02.AVIF')).toBe(true);
    expect(isSupportedImageName('__MACOSX/._01.jpg')).toBe(false);
    expect(isSupportedImageName('folder/._photo.png')).toBe(false);
    expect(isSupportedImageName('folder/.DS_Store')).toBe(false);
    expect(isSupportedImageName('folder/Thumbs.db')).toBe(false);
    expect(isSupportedImageName('notes.txt')).toBe(false);
  });

  it('UTF-8 與 Big5 編碼解碼', () => {
    const utf8Bytes = new TextEncoder().encode('京都建築/01_涼亭.jpg');
    expect(decodeBytesWithEncoding(utf8Bytes, 'auto')).toBe('京都建築/01_涼亭.jpg');

    // Big5 編碼的「圖」(0xB9CF)
    const big5Bytes = new Uint8Array([0xb9, 0xcf, 0x2e, 0x6a, 0x70, 0x67]);
    expect(decodeBytesWithEncoding(big5Bytes, 'big5')).toBe('圖.jpg');
    expect(decodeBytesWithEncoding(big5Bytes, 'auto')).toBe('圖.jpg');
  });

  it('資料夾樹建立與自然排序', () => {
    const make = (path: string, order: number, size: number, ext: string): ArchiveImageEntry => {
      const { folder, name } = splitPath(path);
      return {
        id: `img-${order}`,
        name,
        path,
        folder,
        ext,
        mimeType: 'image/jpeg',
        archiveOrder: order,
        uncompressedSize: size,
        compressedSize: size,
        lastModified: null,
        loadBlob: async () => new Blob(),
      };
    };

    const items = [
      make('chap1/p10.jpg', 0, 500, 'JPG'),
      make('chap1/p2.jpg', 1, 200, 'JPG'),
      make('cover.png', 2, 800, 'PNG'),
    ];

    expect(sortImages(items, 'name-asc').map((i) => i.name)).toEqual([
      'p2.jpg',
      'p10.jpg',
      'cover.png',
    ]);
    expect(sortImages(items, 'size-desc').map((i) => i.name)).toEqual([
      'cover.png',
      'p10.jpg',
      'p2.jpg',
    ]);

    const tree = buildFolderTree(items);
    expect(tree.totalCount).toBe(3);
    expect(tree.directCount).toBe(1);
    expect(tree.children[0].name).toBe('chap1');
    expect(tree.children[0].totalCount).toBe(2);
  });

  it('正確辨識加密與未加密 ZIP 標頭', async () => {
    const zip = new JSZip();
    zip.file('a.jpg', new Uint8Array([1, 2, 3]));
    const plainBuf = await zip.generateAsync({ type: 'arraybuffer' });
    expect(isEncryptedZipBuffer(plainBuf)).toBe(false);

    // 複製一份並設定 Local File Header general purpose bit flag bit 0
    const encryptedBuf = plainBuf.slice(0);
    const view = new DataView(encryptedBuf);
    const flags = view.getUint16(6, true);
    view.setUint16(6, flags | 0x0001, true);
    expect(isEncryptedZipBuffer(encryptedBuf)).toBe(true);
  });

  it('解析真實 ZIP 並正確讀取圖片與巢狀壓縮檔', async () => {
    const nested = new JSZip();
    nested.file('extra/bonus.png', new Uint8Array([9, 8, 7]));
    const nestedBytes = await nested.generateAsync({ type: 'uint8array' });

    const root = new JSZip();
    root.file('01_風景/page_10.jpg', new Uint8Array([10, 20, 30]));
    root.file('01_風景/page_2.jpg', new Uint8Array([1, 2, 3, 4]));
    root.file('__MACOSX/._page_2.jpg', new Uint8Array([0]));
    root.file('bonus.zip', nestedBytes);

    const zipBlob = await root.generateAsync({ type: 'blob' });
    const file = new File([zipBlob], 'sample.zip', { type: 'application/zip' });
    const parsed = await parseArchiveFile(file);

    expect(parsed.images.map((i) => i.name)).toEqual(['page_2.jpg', 'page_10.jpg']);
    expect(parsed.nestedArchives).toHaveLength(1);
    expect(parsed.nestedArchives[0].name).toBe('bonus.zip');

    const imgBlob = await parsed.images[0].loadBlob();
    expect(Array.from(new Uint8Array(await imgBlob.arrayBuffer()))).toEqual([1, 2, 3, 4]);
  });

  it('解析 PAX 擴充標頭與 TAR（含 USTAR、GNU LongName、PAX UTF-8 中文長檔名）', async () => {
    const paxData = createPaxRecord('path', '中文資料夾/超長名稱測試_京都祇園雨夜石板巷_01.jpg');
    expect(parsePaxHeaders(paxData)).toEqual({
      path: '中文資料夾/超長名稱測試_京都祇園雨夜石板巷_01.jpg',
    });

    const imgA = new Uint8Array([11, 22, 33, 44]);
    const imgB = new Uint8Array([55, 66, 77]);
    const imgC = new Uint8Array([88, 99]);

    const gnuLongNameBytes = new TextEncoder().encode('gnu_folder/very_long_gnu_image_name.png\0');

    const tarBuffer = concatBlocks([
      // 1. 標準 USTAR 項目
      buildTarHeader('plain/01.jpg', imgA.length, '0'),
      padTo512(imgA),
      // 2. GNU LongName ('L') 項目
      buildTarHeader('././@LongLink', gnuLongNameBytes.length, 'L'),
      padTo512(gnuLongNameBytes),
      buildTarHeader('truncated', imgB.length, '0'),
      padTo512(imgB),
      // 3. PAX ('x') UTF-8 中文長檔名項目
      buildTarHeader('PaxHeaders.0/item', paxData.length, 'x'),
      padTo512(paxData),
      buildTarHeader('fallback.jpg', imgC.length, '0'),
      padTo512(imgC),
      // 結束零區塊
      new Uint8Array(1024),
    ]);

    const file = new File([tarBuffer.buffer as ArrayBuffer], 'photos.tar');
    const parsed = await parseArchiveFile(file);

    expect(parsed.images).toHaveLength(3);
    // Intl.Collator('zh-Hant') 排序會將中文排在拉丁字母之前
    expect(parsed.images.map((i) => i.path)).toEqual([
      '中文資料夾/超長名稱測試_京都祇園雨夜石板巷_01.jpg',
      'gnu_folder/very_long_gnu_image_name.png',
      'plain/01.jpg',
    ]);

    const paxImg = parsed.images.find((i) => i.path.includes('中文資料夾'))!;
    const paxBlob = await paxImg.loadBlob();
    expect(Array.from(new Uint8Array(await paxBlob.arrayBuffer()))).toEqual([88, 99]);
  });

  it('支援 7z / cb7 格式偵測與密碼錯誤訊息辨識', () => {
    expect(isSupportedArchiveName('album.7z')).toBe(true);
    expect(isSupportedArchiveName('comic.CB7')).toBe(true);
    expect(detectArchiveFormat('album.7z')).toBe('7z');
    expect(detectArchiveFormat('comic.CB7')).toBe('cb7');

    expect(isSevenZipPasswordError('ERROR: Wrong password : 01.jpg')).toBe(true);
    expect(isSevenZipPasswordError('Can not open encrypted archive. Wrong password?')).toBe(true);
    expect(isSevenZipPasswordError('Data Error in encrypted file')).toBe(true);
    expect(isSevenZipPasswordError('Everything is Ok')).toBe(false);
  });
});
