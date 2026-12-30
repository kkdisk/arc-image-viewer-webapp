import sampleKyotoUrl from '../assets/images/sample_kyoto_architecture_1798595521810.jpg';
import sampleRainyAlleyUrl from '../assets/images/sample_rainy_alley_1798595522398.jpg';
import sampleCoastalCliffsUrl from '../assets/images/sample_coastal_cliffs_1798595522020.jpg';
import sampleCedarForestUrl from '../assets/images/sample_cedar_forest_1798595521936.jpg';
import sampleCeramicCraftUrl from '../assets/images/sample_ceramic_craft_1798595521932.jpg';

interface SampleAssetSpec {
  archivePath: string;
  assetUrl: string;
}

const SAMPLE_SPECS: SampleAssetSpec[] = [
  {
    archivePath: '01_京都建築/01_禪庭木造涼亭.jpg',
    assetUrl: sampleKyotoUrl,
  },
  {
    archivePath: '01_京都建築/02_祇園雨夜石板巷.jpg',
    assetUrl: sampleRainyAlleyUrl,
  },
  {
    archivePath: '02_山海風景/03_太平洋玄武岩海岸.jpg',
    assetUrl: sampleCoastalCliffsUrl,
  },
  {
    archivePath: '02_山海風景/04_古杉迷霧林道.jpg',
    assetUrl: sampleCedarForestUrl,
  },
  {
    archivePath: '03_靜物工藝/05_手作黑陶茶具組.jpg',
    assetUrl: sampleCeramicCraftUrl,
  },
];

let cachedSampleFile: File | null = null;

/**
 * 在記憶體中動態建立真實的 ZIP 壓縮檔，內含 5 張高解析範例照片與 3 個子資料夾。
 * 因為輸出的是標準二進位 `.zip` File，會完整經過與使用者拖入檔案相同的解析管線。
 */
export async function buildSampleZipFile(): Promise<File> {
  if (cachedSampleFile) return cachedSampleFile;

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const baseTime = new Date('2026-10-18T09:30:00');

  const buffers = await Promise.all(
    SAMPLE_SPECS.map(async (spec, idx) => {
      const response = await fetch(spec.assetUrl);
      if (!response.ok) {
        throw new Error(`無法載入範例圖片：${spec.archivePath}`);
      }
      const buffer = await response.arrayBuffer();
      const timestamp = new Date(baseTime.getTime() + idx * 3600 * 1000);
      zip.file(spec.archivePath, buffer, {
        date: timestamp,
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      return buffer;
    })
  );

  // 額外放入一個內嵌 ZIP，用以展示巢狀壓縮檔瀏覽功能
  const nestedZip = new JSZip();
  nestedZip.file('加贈桌布/寬螢幕_京都晨霧.jpg', buffers[0]);
  nestedZip.file('加贈桌布/靜物_器皿光影.jpg', buffers[4]);
  const nestedBuffer = await nestedZip.generateAsync({ type: 'uint8array' });
  zip.file('03_靜物工藝/附錄_精選桌布包.zip', nestedBuffer, {
    date: baseTime,
  });

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  cachedSampleFile = new File([blob], '日本光影紀行_範例相簿.zip', {
    type: 'application/zip',
    lastModified: baseTime.getTime(),
  });
  return cachedSampleFile;
}

export const SAMPLE_PREVIEW_THUMBS = SAMPLE_SPECS.map((s) => s.assetUrl);
