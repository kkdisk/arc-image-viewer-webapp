import React, { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Columns2,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Languages,
  List,
  PackageOpen,
  Star,
  X,
} from 'lucide-react';
import type {
  ArchiveImageEntry,
  FilenameEncoding,
  FolderTreeNode,
  LoadedArchive,
  NestedArchiveEntry,
} from '../types/archive';
import { formatBytes } from '../utils/archiveParser';
import type { ArchiveImageCache } from '../utils/thumbnailEngine';

interface ArchiveSidebarProps {
  archives: LoadedArchive[];
  activeArchive: LoadedArchive;
  filteredImages: ArchiveImageEntry[];
  selectedId: string | null;
  selectedFolder: string;
  starredSet: Set<string>;
  cache: ArchiveImageCache;
  thumbReadyCount: number;
  thumbTargetCount: number;
  thumbCols: 1 | 2;
  onChangeThumbCols: (cols: 1 | 2) => void;
  onSwitchArchive: (archiveId: string) => void;
  onCloseArchive: (archiveId: string) => void;
  onSelectFolder: (folderPath: string) => void;
  onSelectImage: (entry: ArchiveImageEntry) => void;
  onOpenNestedArchive: (nested: NestedArchiveEntry) => void;
  onChangeEncoding: (encoding: FilenameEncoding) => void;
}

interface SidebarThumbItemProps {
  entry: ArchiveImageEntry;
  index: number;
  isSelected: boolean;
  isStarred: boolean;
  cols: 1 | 2;
  cache: ArchiveImageCache;
  onSelect: (entry: ArchiveImageEntry) => void;
}

const SidebarThumbItem: React.FC<SidebarThumbItemProps> = ({
  entry,
  index,
  isSelected,
  isStarred,
  cols,
  cache,
  onSelect,
}) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => cache.getCachedThumbUrl(entry.id) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const cached = cache.getCachedThumbUrl(entry.id);
    if (cached) {
      setThumbUrl(cached);
      setFailed(false);
      return;
    }
    setThumbUrl(null);
    setFailed(false);

    const unsub = cache.subscribeThumbById(entry.id, (url) => {
      setThumbUrl(url);
    });
    // 因已採用虛擬滾動，掛載即代表接近可視區，直接優先排程產生縮圖
    cache
      .getThumbUrl(entry, true)
      .then((url) => setThumbUrl(url))
      .catch(() => setFailed(true));

    return unsub;
  }, [entry, cache]);

  if (cols === 1) {
    return (
      <button
        type="button"
        onClick={() => onSelect(entry)}
        className={`group flex w-full items-center gap-2.5 rounded-lg border p-1.5 text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#E5A93B] ${
          isSelected
            ? 'border-[#B87A14] bg-[#B87A14]/10 dark:border-[#E5A93B] dark:bg-[#E5A93B]/12'
            : 'border-transparent hover:bg-[#ECECE8] dark:hover:bg-[#1C1C23]'
        }`}
      >
        <div className="relative h-14 w-16 shrink-0 overflow-hidden rounded bg-[#E4E4E0] dark:bg-[#0D0D11]">
          {thumbUrl && !failed ? (
            <img
              src={thumbUrl}
              alt={entry.name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={() => setFailed(true)}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#E4E4E0] dark:bg-[#18181F]">
              <ImageIcon className="h-4 w-4 text-[#A1A1AA]" />
            </div>
          )}
          {isStarred && (
            <span className="absolute right-1 top-1 text-[#E5A93B] drop-shadow">
              <Star className="h-3 w-3 fill-current" />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-xs ${
              isSelected
                ? 'font-semibold text-[#141417] dark:text-[#F4F4F6]'
                : 'font-medium text-[#27272A] dark:text-[#D4D4D8]'
            }`}
            title={entry.path}
          >
            {entry.name}
          </p>
          <p className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-[#71717A] dark:text-[#8E8E98]">
            <span>{String(index + 1).padStart(2, '0')}</span>
            <span aria-hidden="true">·</span>
            <span>{entry.ext}</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(entry.uncompressedSize)}</span>
          </p>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(entry)}
      className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#E5A93B] ${
        isSelected
          ? 'border-[#B87A14] bg-white ring-1 ring-[#B87A14]/40 dark:border-[#E5A93B] dark:bg-[#1A1A22] dark:ring-[#E5A93B]/35'
          : 'border-[#E2E2DC] bg-white hover:border-[#C2C2BA] dark:border-[#22222A] dark:bg-[#141419] dark:hover:border-[#343440]'
      }`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#E4E4E0] dark:bg-[#0D0D11]">
        {thumbUrl && !failed ? (
          <img
            src={thumbUrl}
            alt={entry.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="flex h-full w-full animate-pulse items-center justify-center bg-[#E4E4E0] dark:bg-[#191920]">
            <ImageIcon className="h-4 w-4 text-[#A1A1AA]/50" />
          </div>
        )}
        <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white/90">
          {String(index + 1).padStart(2, '0')}
        </span>
        {isStarred && (
          <span className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-[#E5A93B]">
            <Star className="h-3 w-3 fill-current" />
          </span>
        )}
      </div>
      <div className="px-2 py-1.5">
        <p
          className={`truncate text-[11px] ${
            isSelected
              ? 'font-semibold text-[#141417] dark:text-[#F4F4F6]'
              : 'text-[#3F3F46] dark:text-[#B4B4BE]'
          }`}
          title={entry.path}
        >
          {entry.name}
        </p>
      </div>
    </button>
  );
};

interface FolderNodeRowProps {
  node: FolderTreeNode;
  depth: number;
  selectedFolder: string;
  onSelectFolder: (path: string) => void;
}

const FolderNodeRow: React.FC<FolderNodeRowProps> = ({
  node,
  depth,
  selectedFolder,
  onSelectFolder,
}) => {
  const [expanded, setExpanded] = useState(true);
  const isSelected = selectedFolder === node.path;
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div
        className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition-colors ${
          isSelected
            ? 'bg-[#B87A14]/12 font-medium text-[#9A630C] dark:bg-[#E5A93B]/15 dark:text-[#F0BA54]'
            : 'text-[#3F3F46] hover:bg-[#ECECE8] dark:text-[#C4C4CC] dark:hover:bg-[#1B1B22]'
        }`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-label={expanded ? '收合資料夾' : '展開資料夾'}
            className="flex h-4 w-4 shrink-0 items-center justify-center text-[#71717A] hover:text-inherit cursor-pointer"
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        ) : (
          <span className="h-4 w-4 shrink-0" />
        )}

        <button
          type="button"
          onClick={() => onSelectFolder(node.path)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
        >
          {isSelected ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 opacity-75" />
          )}
          <span className="truncate">{node.name}</span>
          <span className="ml-auto font-mono text-[11px] opacity-65 shrink-0">
            {node.totalCount}
          </span>
        </button>
      </div>

      {hasChildren && expanded && (
        <div>
          {node.children.map((child) => (
            <FolderNodeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedFolder={selectedFolder}
              onSelectFolder={onSelectFolder}
            />
          ))}
        </div>
      )}
    </div>
  );
};

function flattenFolders(node: FolderTreeNode, list: Array<{ path: string; label: string; count: number }> = []) {
  list.push({
    path: node.path,
    label: node.path === '' ? `全部資料夾 (${node.totalCount})` : `${node.path} (${node.totalCount})`,
    count: node.totalCount,
  });
  node.children.forEach((child) => flattenFolders(child, list));
  return list;
}

export const ArchiveSidebar: React.FC<ArchiveSidebarProps> = ({
  archives,
  activeArchive,
  filteredImages,
  selectedId,
  selectedFolder,
  starredSet,
  cache,
  thumbReadyCount,
  thumbTargetCount,
  thumbCols,
  onChangeThumbCols,
  onSwitchArchive,
  onCloseArchive,
  onSelectFolder,
  onSelectImage,
  onOpenNestedArchive,
  onChangeEncoding,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'thumbs' | 'folders'>('thumbs');
  const thumbScrollRef = useRef<HTMLDivElement>(null);
  const flatFolders = flattenFolders(activeArchive.folderTree);
  const effectiveTarget = thumbTargetCount;
  const thumbPct =
    effectiveTarget > 0
      ? Math.min(100, Math.round((thumbReadyCount / effectiveTarget) * 100))
      : 100;

  const rowCount = Math.ceil(filteredImages.length / thumbCols);
  const rowEstimate = thumbCols === 2 ? 140 : 76;
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => thumbScrollRef.current,
    estimateSize: () => rowEstimate,
    overscan: 6,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [thumbCols, rowVirtualizer]);

  useEffect(() => {
    if (sidebarTab !== 'thumbs' || !selectedId) return;
    const idx = filteredImages.findIndex((i) => i.id === selectedId);
    if (idx < 0) return;
    const rowIdx = Math.floor(idx / thumbCols);
    rowVirtualizer.scrollToIndex(rowIdx, { align: 'auto' });
  }, [selectedId, filteredImages, thumbCols, sidebarTab, rowVirtualizer]);

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col border-r border-[#E2E2DC] bg-[#F7F7F4] dark:border-[#22222A] dark:bg-[#111115]">
      {/* Open Archives Switcher */}
      <div className="border-b border-[#E2E2DC] p-3 dark:border-[#22222A]">
        <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">
          <span>已開啟壓縮檔</span>
          <span className="font-mono">{archives.length}</span>
        </div>

        <div className="max-h-28 space-y-1 overflow-y-auto">
          {archives.map((arc) => {
            const isActive = arc.id === activeArchive.id;
            return (
              <div
                key={arc.id}
                className={`group flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                  isActive
                    ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#1B1B22] dark:text-[#F4F4F6]'
                    : 'text-[#52525B] hover:bg-[#ECECE8] dark:text-[#A1A1AA] dark:hover:bg-[#18181F]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSwitchArchive(arc.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                >
                  <Archive
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isActive ? 'text-[#B87A14] dark:text-[#E5A93B]' : 'opacity-65'
                    }`}
                  />
                  <span className="truncate" title={arc.name}>
                    {arc.name}
                  </span>
                  <span className="ml-auto font-mono text-[10px] opacity-60 shrink-0">
                    {arc.format.toUpperCase()}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onCloseArchive(arc.id)}
                  title="關閉此壓縮檔"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#71717A] opacity-0 transition-opacity hover:bg-black/5 hover:text-[#141417] group-hover:opacity-100 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sidebar Mode Tabs: Fast Thumbnails vs Folder Tree */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E2DC] px-3 py-2 dark:border-[#22222A]">
        <div className="flex items-center gap-1 rounded-md bg-[#ECECE8] p-0.5 dark:bg-[#18181F]">
          <button
            type="button"
            onClick={() => setSidebarTab('thumbs')}
            className={`rounded px-2.5 py-1 text-xs transition-colors whitespace-nowrap cursor-pointer ${
              sidebarTab === 'thumbs'
                ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#262630] dark:text-[#F4F4F6]'
                : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
            }`}
          >
            縮圖預覽
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('folders')}
            className={`rounded px-2.5 py-1 text-xs transition-colors whitespace-nowrap cursor-pointer ${
              sidebarTab === 'folders'
                ? 'bg-white font-medium text-[#141417] shadow-xs dark:bg-[#262630] dark:text-[#F4F4F6]'
                : 'text-[#52525B] hover:text-[#141417] dark:text-[#9898A3] dark:hover:text-[#F4F4F6]'
            }`}
          >
            目錄結構
          </button>
        </div>

        {sidebarTab === 'thumbs' && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onChangeThumbCols(2)}
              title="雙欄縮圖"
              className={`flex h-7 w-7 items-center justify-center rounded transition-colors cursor-pointer ${
                thumbCols === 2
                  ? 'bg-[#141417]/8 text-[#141417] dark:bg-white/10 dark:text-white'
                  : 'text-[#71717A] hover:text-[#141417] dark:text-[#8E8E98] dark:hover:text-white'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeThumbCols(1)}
              title="清單縮圖"
              className={`flex h-7 w-7 items-center justify-center rounded transition-colors cursor-pointer ${
                thumbCols === 1
                  ? 'bg-[#141417]/8 text-[#141417] dark:bg-white/10 dark:text-white'
                  : 'text-[#71717A] hover:text-[#141417] dark:text-[#8E8E98] dark:hover:text-white'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Fast Sidebar Thumbnail Strip / Grid */}
      {sidebarTab === 'thumbs' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Quick Folder Filter when archive contains subfolders */}
          {flatFolders.length > 1 && (
            <div className="border-b border-[#E2E2DC] px-3 py-2 dark:border-[#22222A]">
              <select
                value={selectedFolder}
                onChange={(e) => onSelectFolder(e.target.value)}
                aria-label="篩選壓縮檔內部資料夾"
                className="h-8 w-full rounded-md border border-[#DCDCD5] bg-white px-2 text-xs text-[#18181B] focus:border-[#E5A93B] focus:outline-none dark:border-[#282832] dark:bg-[#17171E] dark:text-[#E4E4E7] cursor-pointer"
              >
                {flatFolders.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Subtle progress bar while generating thumbnails */}
          {thumbPct < 100 && effectiveTarget > 0 && (
            <div className="border-b border-[#E2E2DC] px-3 py-1.5 dark:border-[#22222A]">
              <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-[#8E8E98]">
                <span>快速產生縮圖</span>
                <span className="font-mono">
                  {Math.min(thumbReadyCount, effectiveTarget)} / {effectiveTarget}
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#E4E4E0] dark:bg-[#1F1F27]">
                <div
                  className="h-full bg-[#B87A14] transition-all duration-150 dark:bg-[#E5A93B]"
                  style={{ width: `${thumbPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Virtualized Scrollable Thumbnail Collection */}
          <div ref={thumbScrollRef} className="min-h-0 flex-1 overflow-y-auto p-2.5">
            {filteredImages.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#71717A] dark:text-[#8E8E98]">
                目前條件下無圖片
              </p>
            ) : (
              <div
                className="relative w-full"
                style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const startIdx = virtualRow.index * thumbCols;
                  const rowItems = filteredImages.slice(startIdx, startIdx + thumbCols);
                  return (
                    <div
                      key={virtualRow.key}
                      className={
                        thumbCols === 2
                          ? 'absolute left-0 right-0 grid grid-cols-2 gap-2 pb-2'
                          : 'absolute left-0 right-0 flex flex-col pb-1.5'
                      }
                      style={{
                        top: 0,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      {rowItems.map((entry, offset) => (
                        <SidebarThumbItem
                          key={entry.id}
                          entry={entry}
                          index={startIdx + offset}
                          isSelected={entry.id === selectedId}
                          isStarred={starredSet.has(entry.id)}
                          cols={thumbCols}
                          cache={cache}
                          onSelect={onSelectImage}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Tab 2: Internal Folder Tree, Nested Archives & Encoding Switcher */
        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto p-3">
          <div className="space-y-5">
            <div>
              <p className="mb-1.5 px-1 text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">
                壓縮檔內部資料夾
              </p>
              <FolderNodeRow
                node={activeArchive.folderTree}
                depth={0}
                selectedFolder={selectedFolder}
                onSelectFolder={(path) => {
                  onSelectFolder(path);
                  setSidebarTab('thumbs');
                }}
              />
            </div>

            {activeArchive.nestedArchives.length > 0 && (
              <div className="border-t border-[#E2E2DC] pt-4 dark:border-[#22222A]">
                <p className="mb-2 px-1 text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">
                  內嵌壓縮檔 ({activeArchive.nestedArchives.length})
                </p>
                <div className="space-y-1">
                  {activeArchive.nestedArchives.map((nested) => (
                    <button
                      key={nested.id}
                      type="button"
                      onClick={() => onOpenNestedArchive(nested)}
                      className="flex w-full items-center gap-2 rounded-md border border-[#E2E2DC] bg-white px-2.5 py-2 text-left text-xs text-[#18181B] transition-colors hover:border-[#B87A14] dark:border-[#25252F] dark:bg-[#16161D] dark:text-[#E4E4E7] dark:hover:border-[#E5A93B] cursor-pointer"
                    >
                      <PackageOpen className="h-4 w-4 shrink-0 text-[#B87A14] dark:text-[#E5A93B]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium" title={nested.path}>
                          {nested.name}
                        </p>
                        <p className="font-mono text-[10px] text-[#71717A] dark:text-[#8E8E98]">
                          點擊展開 · {formatBytes(nested.size)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Filename Encoding Selector for ZIP / TAR archives */}
          {(activeArchive.format === 'zip' ||
            activeArchive.format === 'cbz' ||
            activeArchive.format === 'tar' ||
            activeArchive.format === 'tar.gz') &&
            activeArchive.sourceFile && (
              <div className="mt-5 border-t border-[#E2E2DC] pt-4 dark:border-[#22222A]">
                <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#71717A] dark:text-[#8E8E98]">
                  <Languages className="h-3.5 w-3.5" />
                  檔名編碼修正
                </label>
                <select
                  value={activeArchive.encoding}
                  onChange={(e) => onChangeEncoding(e.target.value as FilenameEncoding)}
                  className="h-8 w-full rounded-md border border-[#DCDCD5] bg-white px-2 text-xs text-[#18181B] focus:border-[#E5A93B] focus:outline-none dark:border-[#282832] dark:bg-[#17171E] dark:text-[#E4E4E7] cursor-pointer"
                >
                  <option value="auto">自動偵測（UTF-8 / Big5 / 日文）</option>
                  <option value="utf-8">UTF-8</option>
                  <option value="big5">Big5（繁體中文 Windows）</option>
                  <option value="shift-jis">Shift-JIS（日文壓縮檔）</option>
                  <option value="gbk">GBK（簡體中文）</option>
                </select>
              </div>
            )}
        </div>
      )}
    </aside>
  );
};
