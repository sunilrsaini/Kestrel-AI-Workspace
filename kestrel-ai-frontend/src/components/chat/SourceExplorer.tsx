import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { DataSource, DataSourceDocument } from '../../shared/types';
import { formatRelativeTime } from '../common/UIStates';

interface FolderTreeNode {
  name: string;
  path: string;
  folders: Map<string, FolderTreeNode>;
  files: DataSourceDocument[];
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '1.2 KB';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function FileTypeIcon({ fileType }: { fileType?: string }) {
  switch ((fileType || '').toLowerCase()) {
    case 'json':
    case 'yaml':
    case 'yml':
      return <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />;
    case 'csv':
      return <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />;
    case 'tsx':
    case 'ts':
    case 'js':
    case 'jsx':
    case 'css':
      return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />;
    default:
      return <FileText className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />;
  }
}

function buildFolderTree(documents: DataSourceDocument[]): FolderTreeNode {
  const root: FolderTreeNode = {
    name: 'root',
    path: '',
    folders: new Map(),
    files: [],
  };

  for (const doc of documents) {
    const rawPath = (doc.folderPath || 'root').replace(/^\/+|\/+$/g, '');
    const segments = rawPath ? rawPath.split('/').filter(Boolean) : [];
    let current = root;
    let accum = '';

    for (const seg of segments) {
      accum = accum ? `${accum}/${seg}` : seg;
      let child = current.folders.get(seg);
      if (!child) {
        child = {
          name: seg,
          path: accum,
          folders: new Map(),
          files: [],
        };
        current.folders.set(seg, child);
      }
      current = child;
    }

    current.files.push(doc);
  }

  return root;
}

function findFolderNode(root: FolderTreeNode, targetPath: string): FolderTreeNode | null {
  if (!targetPath) return root;
  const segments = targetPath.split('/').filter(Boolean);
  let current: FolderTreeNode | undefined = root;
  for (const seg of segments) {
    current = current?.folders.get(seg);
    if (!current) return null;
  }
  return current;
}

function collectAllFolderPaths(node: FolderTreeNode): string[] {
  const paths: string[] = [];
  if (node.path) paths.push(node.path);
  for (const child of node.folders.values()) {
    paths.push(...collectAllFolderPaths(child));
  }
  return paths;
}

function countFilesInFolder(node: FolderTreeNode): number {
  let total = node.files.length;
  for (const child of node.folders.values()) {
    total += countFilesInFolder(child);
  }
  return total;
}

function collectFolderFileIds(node: FolderTreeNode): string[] {
  const ids = node.files.map((f) => f.id);
  for (const child of node.folders.values()) {
    ids.push(...collectFolderFileIds(child));
  }
  return ids;
}

export function SourceExplorer({
  source,
  sourceId,
  fetchOnMount = false,
  onAskAboutFile,
  onScopeSelection,
  onRetrySync,
  onDeleteFile,
  deletingDocId,
}: {
  source?: DataSource;
  sourceId?: string;
  fetchOnMount?: boolean;
  onAskAboutFile?: (source: DataSource, doc: DataSourceDocument) => void;
  onScopeSelection?: (source: DataSource, docs: DataSourceDocument[]) => void;
  onRetrySync?: (sourceId: string) => void;
  onDeleteFile?: (sourceId: string, docId: string) => Promise<void> | void;
  deletingDocId?: string | null;
}) {
  const targetId = source?.id || sourceId || '';
  const [fetchedSource, setFetchedSource] = useState<DataSource | null>(source ?? null);
  const [loadingTree, setLoadingTree] = useState(!source && Boolean(targetId));
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [focusedFolderPath, setFocusedFolderPath] = useState<string>('');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(
    source?.documents[0]?.id || null
  );
  const [checkedDocIds, setCheckedDocIds] = useState<Set<string>>(new Set());
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (source) {
      setFetchedSource(source);
    }
  }, [source]);

  const loadSourceTree = useCallback(async () => {
    if (!targetId) return;
    setLoadingTree(true);
    setFetchError(null);
    try {
      const res = await apiFetch<{ source: DataSource }>(`/api/sources/${targetId}/tree`);
      setFetchedSource(res.source);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Unable to fetch source hierarchy.');
    } finally {
      setLoadingTree(false);
    }
  }, [targetId]);

  useEffect(() => {
    if ((fetchOnMount || !source) && targetId) {
      void loadSourceTree();
    }
  }, [fetchOnMount, source?.id, targetId, loadSourceTree]);

  const activeSource = fetchedSource || source;
  const documents = activeSource?.documents || [];

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter((doc) => {
      const target = `${doc.folderPath || ''} ${doc.fileName || ''} ${doc.title} ${doc.section} ${doc.excerpt}`.toLowerCase();
      return target.includes(q);
    });
  }, [documents, search]);

  const tree = useMemo(() => buildFolderTree(filteredDocs), [filteredDocs]);
  const allFolderPaths = useMemo(() => collectAllFolderPaths(tree), [tree]);

  useEffect(() => {
    setFocusedFolderPath('');
    setCheckedDocIds(new Set());
    setExpandedFolders(new Set(allFolderPaths));
    if (documents.length > 0 && !documents.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(documents[0].id);
    }
  }, [activeSource?.id, allFolderPaths.join('|')]);

  const activeSubtree = useMemo(() => {
    if (!focusedFolderPath) return tree;
    return findFolderNode(tree, focusedFolderPath) || tree;
  }, [tree, focusedFolderPath]);

  const breadcrumbSegments = useMemo(
    () => (focusedFolderPath ? focusedFolderPath.split('/').filter(Boolean) : []),
    [focusedFolderPath]
  );

  const selectedDoc =
    filteredDocs.find((d) => d.id === selectedDocId) ||
    documents.find((d) => d.id === selectedDocId) ||
    filteredDocs[0] ||
    null;

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleDocChecked = (docId: string) => {
    setCheckedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const toggleFolderChecked = (folder: FolderTreeNode) => {
    const ids = collectFolderFileIds(folder);
    if (ids.length === 0) return;
    setCheckedDocIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const renderFolderNode = (node: FolderTreeNode, depth: number) => {
    const sortedSubfolders = Array.from(node.folders.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    const sortedFiles = [...node.files].sort((a, b) =>
      (a.fileName || a.title).localeCompare(b.fileName || b.title)
    );

    return (
      <div className="space-y-0.5">
        {sortedSubfolders.map((folder) => {
          const isOpen = search.trim().length > 0 || expandedFolders.has(folder.path);
          const fileTotal = countFilesInFolder(folder);
          const isFocused = focusedFolderPath === folder.path;
          const folderFileIds = collectFolderFileIds(folder);
          const allFolderChecked =
            folderFileIds.length > 0 && folderFileIds.every((id) => checkedDocIds.has(id));
          return (
            <div key={folder.path}>
              <div
                style={{ paddingLeft: `${depth * 14 + 8}px` }}
                className={`group flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-left text-xs font-medium transition-colors ${
                  isFocused
                    ? 'bg-indigo-50/70 text-indigo-900 dark:bg-cyan-500/10 dark:text-cyan-200'
                    : 'text-slate-700 hover:bg-white/75 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                }`}
              >
                {onScopeSelection && (
                  <button
                    type="button"
                    onClick={() => toggleFolderChecked(folder)}
                    aria-label={`Select all files in ${folder.name}`}
                    className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors ${
                      allFolderChecked
                        ? 'border-indigo-600 bg-indigo-600 text-white dark:border-cyan-400 dark:bg-cyan-400 dark:text-slate-950'
                        : 'border-slate-300 bg-white/80 hover:border-indigo-400 dark:border-slate-600 dark:bg-white/[0.06]'
                    }`}
                  >
                    {allFolderChecked && <Check className="h-2.5 w-2.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleFolder(folder.path)}
                  aria-label={isOpen ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  {isOpen ? (
                    <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
                  ) : (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
                  )}
                  <span className="truncate font-mono text-[12px]">{folder.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFocusedFolderPath(folder.path)}
                  title={`Open folder ${folder.path}`}
                  className="hidden shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-100/80 group-hover:inline-flex dark:text-cyan-300 dark:hover:bg-cyan-500/20"
                >
                  Open
                </button>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                  {fileTotal}
                </span>
              </div>
              {isOpen && renderFolderNode(folder, depth + 1)}
            </div>
          );
        })}

        {sortedFiles.map((doc) => {
          const active = selectedDoc?.id === doc.id;
          const isChecked = checkedDocIds.has(doc.id);
          const displayName = doc.fileName || `${doc.title}.md`;
          return (
            <div
              key={doc.id}
              style={{ paddingLeft: `${depth * 14 + 22}px` }}
              className={`flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-xs transition-colors ${
                active
                  ? 'bg-indigo-50/95 font-semibold text-indigo-900 dark:bg-cyan-500/15 dark:text-cyan-200'
                  : 'text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white'
              }`}
            >
              {onScopeSelection && (
                <button
                  type="button"
                  onClick={() => toggleDocChecked(doc.id)}
                  aria-label={`Select ${displayName} for scoped chat`}
                  className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors ${
                    isChecked
                      ? 'border-indigo-600 bg-indigo-600 text-white dark:border-cyan-400 dark:bg-cyan-400 dark:text-slate-950'
                      : 'border-slate-300 bg-white/80 hover:border-indigo-400 dark:border-slate-600 dark:bg-white/[0.06]'
                  }`}
                >
                  {isChecked && <Check className="h-2.5 w-2.5" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedDocId(doc.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <FileTypeIcon fileType={doc.fileType} />
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">
                  {displayName}
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                  {formatBytes(doc.sizeBytes)}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  if (loadingTree && !activeSource) {
    return (
      <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white/60 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
        <div className="h-4 w-48 animate-pulse rounded bg-slate-200/80 dark:bg-white/[0.08]" />
        <div className="h-28 animate-pulse rounded-xl bg-slate-200/60 dark:bg-white/[0.05]" />
      </div>
    );
  }

  if (fetchError && !activeSource) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/75 p-4 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300">
        {fetchError}
      </div>
    );
  }

  if (!activeSource) return null;

  const rootSlug = activeSource.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const selectedFileExt = (
    selectedDoc?.fileType ||
    selectedDoc?.fileName?.split('.').pop() ||
    'md'
  ).toUpperCase();

  const checkedDocs = documents.filter((d) => checkedDocIds.has(d.id));

  return (
    <div className="space-y-3">
      {/* Sync Health Diagnostics Banner */}
      {(activeSource.status === 'error' || activeSource.errorMessage) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200/90 bg-rose-50/80 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/35 dark:text-rose-200">
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="min-w-0">
              <span className="font-semibold">Sync diagnostics: </span>
              <span>
                {activeSource.errorMessage ||
                  'Last scheduled sync failed. Existing indexed files remain queryable.'}
              </span>
            </div>
          </div>
          {onRetrySync && (
            <button
              type="button"
              onClick={() => onRetrySync(activeSource.id)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-500/40 dark:bg-[#10162B] dark:text-rose-300"
            >
              <RefreshCw className="h-3 w-3" />
              Retry sync
            </button>
          )}
        </div>
      )}

      {/* Multi-File / Folder Scoped RAG Action Bar */}
      {onScopeSelection && checkedDocs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/75 px-3 py-2 text-xs text-indigo-950 dark:border-cyan-400/25 dark:bg-cyan-500/12 dark:text-cyan-100">
          <span className="font-mono font-medium tabular-nums">
            {checkedDocs.length} file{checkedDocs.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCheckedDocIds(new Set())}
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => onScopeSelection(activeSource, checkedDocs)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 dark:bg-cyan-500 dark:text-slate-950"
            >
              <MessageSquarePlus className="h-3 w-3" />
              Chat with selection
            </button>
          </div>
        </div>
      )}
      {/* Tree Search & Expand/Collapse Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter folders or files…"
            aria-label="Filter files and folders"
            className="w-full rounded-xl border border-slate-200/90 bg-white/80 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100 dark:focus:border-cyan-400/60"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => void loadSourceTree()}
            disabled={loadingTree}
            title="Refresh file tree"
            aria-label="Refresh file tree"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/80 bg-white/70 text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
          >
            <RefreshCw className={`h-3 w-3 ${loadingTree ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setFocusedFolderPath('');
              setExpandedFolders(new Set(allFolderPaths));
            }}
            className="whitespace-nowrap rounded-lg border border-slate-200/80 bg-white/70 px-2 py-1 font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
          >
            Expand all
          </button>
          <button
            type="button"
            onClick={() => setExpandedFolders(new Set())}
            className="whitespace-nowrap rounded-lg border border-slate-200/80 bg-white/70 px-2 py-1 font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
          >
            Collapse
          </button>
        </div>
      </div>

      {/* Folder Breadcrumb & Hierarchy Tree */}
      <div className="rounded-2xl border border-slate-200/90 bg-white/65 p-2.5 backdrop-blur-md dark:border-white/[0.09] dark:bg-white/[0.03]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 px-2 pb-1.5 text-[11px] text-slate-500 dark:border-white/[0.07] dark:text-slate-400">
          <nav aria-label="Folder breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1 font-mono">
            <button
              type="button"
              onClick={() => setFocusedFolderPath('')}
              className={`rounded px-1 py-0.5 transition-colors ${
                focusedFolderPath === ''
                  ? 'font-semibold text-indigo-700 dark:text-cyan-300'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-white/[0.08]'
              }`}
            >
              /{rootSlug}
            </button>
            {breadcrumbSegments.map((seg, idx) => {
              const pathUpToHere = breadcrumbSegments.slice(0, idx + 1).join('/');
              const isLast = idx === breadcrumbSegments.length - 1;
              return (
                <span key={pathUpToHere} className="inline-flex items-center gap-1">
                  <span aria-hidden="true" className="text-slate-400">
                    /
                  </span>
                  <button
                    type="button"
                    onClick={() => setFocusedFolderPath(pathUpToHere)}
                    className={`rounded px-1 py-0.5 transition-colors ${
                      isLast
                        ? 'font-semibold text-indigo-700 dark:text-cyan-300'
                        : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </nav>

          <span className="shrink-0 font-mono tabular-nums">
            {countFilesInFolder(activeSubtree)} file{countFilesInFolder(activeSubtree) === 1 ? '' : 's'}
          </span>
        </div>

        {filteredDocs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No files or folders match your search.
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto pr-1">{renderFolderNode(activeSubtree, 0)}</div>
        )}
      </div>

      {/* Selected File Metadata & Content Inspector */}
      {selectedDoc && (
        <div className="rounded-2xl border border-indigo-200/80 bg-white/78 p-3.5 text-xs backdrop-blur-md dark:border-cyan-400/25 dark:bg-[#0D1326]/78">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-indigo-600 dark:text-cyan-400">
                <Folder className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {selectedDoc.folderPath || 'root'}/{selectedDoc.fileName || selectedDoc.title}
                </span>
              </div>
              <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                {selectedDoc.title}
              </h4>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {onAskAboutFile && (
                <button
                  type="button"
                  onClick={() => onAskAboutFile(activeSource, selectedDoc)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                >
                  <Sparkles className="h-3 w-3" />
                  Ask about file
                </button>
              )}
              {onDeleteFile && (
                <button
                  type="button"
                  disabled={deletingDocId === selectedDoc.id}
                  onClick={() => onDeleteFile(activeSource.id, selectedDoc.id)}
                  title="Remove indexed file"
                  aria-label={`Remove ${selectedDoc.fileName || selectedDoc.title}`}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1.5 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{deletingDocId === selectedDoc.id ? 'Removing…' : 'Remove'}</span>
                </button>
              )}
            </div>
          </div>

          {/* File Metadata Grid */}
          <dl className="mt-3 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/75 bg-slate-50/75 p-2.5 text-[11px] sm:grid-cols-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">File type</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                {selectedFileExt}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Size</dt>
              <dd className="mt-0.5 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {formatBytes(selectedDoc.sizeBytes)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {formatRelativeTime(selectedDoc.updatedAt)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Section</dt>
              <dd className="mt-0.5 truncate font-medium text-slate-800 dark:text-slate-200">
                {selectedDoc.section || 'General'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Vector index</dt>
              <dd className="mt-0.5 inline-flex items-center gap-1 font-medium text-teal-700 dark:text-cyan-300">
                <Database className="h-3 w-3 shrink-0" />
                {selectedDoc.embedding && selectedDoc.embedding.length > 0 ? 'Embedded' : 'Indexed'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Document ID</dt>
              <dd className="mt-0.5 truncate font-mono text-slate-600 dark:text-slate-300">
                {selectedDoc.id}
              </dd>
            </div>
          </dl>

          <p className="mt-2.5 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 leading-relaxed text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-200">
            {selectedDoc.excerpt}
          </p>

          {selectedDoc.url && (
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="truncate font-mono">{selectedDoc.url}</span>
              {selectedDoc.url.startsWith('http') && (
                <a
                  href={selectedDoc.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-600 hover:underline dark:text-cyan-400"
                >
                  <span>Source</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
