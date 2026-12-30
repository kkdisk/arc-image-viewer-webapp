export type ArchiveFormat =
  | 'zip'
  | 'cbz'
  | 'rar'
  | 'cbr'
  | '7z'
  | 'cb7'
  | 'epub'
  | 'tar'
  | 'tar.gz'
  | 'folder'
  | 'files';

export type FilenameEncoding = 'auto' | 'utf-8' | 'big5' | 'shift-jis' | 'gbk';

export type ViewMode = 'single' | 'spread' | 'compare' | 'grid';

export type SortKey =
  | 'name-asc'
  | 'name-desc'
  | 'date-desc'
  | 'date-asc'
  | 'archive-order'
  | 'size-desc'
  | 'size-asc'
  | 'type';

export type FitMode = 'contain' | 'width' | 'actual' | 'custom';

export type ZoomSamplingMode = 'smooth' | 'pixelated' | 'sharp';

export type GridDensity = 'compact' | 'standard' | 'large';

export type SlideshowTransition = 'fade' | 'zoom-fade' | 'none';

export interface SlideshowSettings {
  intervalSec: number;
  transition: SlideshowTransition;
  loop: boolean;
  shuffle: boolean;
}

export interface ExifMetadata {
  /** 拍攝時間（優先取 DateTimeOriginal / CreateDate，採相機本地時間） */
  dateTaken: Date | null;
  /** 用於篩選分桶的日期字串 YYYY-MM-DD */
  dateKey: string | null;
  /** 相機品牌與型號（已清理空白與去重） */
  camera?: string;
  /** 鏡頭型號 */
  lens?: string;
  /** 焦段（例如 35mm） */
  focalLength?: string;
  /** 光圈（例如 f/2.0） */
  aperture?: string;
  /** 快門（例如 1/250s） */
  exposureTime?: string;
  /** 感光度 ISO */
  iso?: number;
}

export interface ArchiveImageEntry {
  id: string;
  name: string;
  path: string;
  folder: string; // '' for root, or '01_京都建築'
  ext: string;
  mimeType: string;
  archiveOrder: number;
  uncompressedSize: number;
  compressedSize: number;
  lastModified: Date | null;
  loadBlob: () => Promise<Blob>;
}

export interface NestedArchiveEntry {
  id: string;
  name: string;
  path: string;
  folder: string;
  size: number;
  loadFile: () => Promise<File>;
}

export interface FolderTreeNode {
  path: string; // '' for root
  name: string;
  directCount: number;
  totalCount: number;
  children: FolderTreeNode[];
}

export interface LoadedArchive {
  id: string;
  name: string;
  format: ArchiveFormat;
  fileSize: number;
  sourceFile: File | null;
  encoding: FilenameEncoding;
  images: ArchiveImageEntry[];
  nestedArchives: NestedArchiveEntry[];
  folderTree: FolderTreeNode;
  loadedAt: number;
  lastSelectedId: string | null;
  starredIds: string[];
  parentArchiveName?: string;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface HistogramData {
  r: number[];
  g: number[];
  b: number[];
  luma: number[];
  avgLuma: number;
  dominantHex: string;
}
