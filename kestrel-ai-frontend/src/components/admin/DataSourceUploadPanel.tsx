import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  FolderPlus,
  FolderTree,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { DataSource, DataSourceType } from '../../shared/types';
import { SourceTypeIcon } from '../chat/SourceDrawer';

const ALLOWED_EXTENSIONS = new Set([
  'md',
  'txt',
  'json',
  'csv',
  'log',
  'yml',
  'yaml',
  'xml',
  'rst',
  'tsv',
]);
const MAX_BATCH_FILES = 12;
const MAX_FILE_CHARS = 250_000;

interface QueuedFile {
  id: string;
  fileName: string;
  title: string;
  sizeBytes: number;
  content: string;
  error?: string;
}

interface BulkFileResult {
  fileName: string;
  title: string;
  chunksAdded: number;
  sizeBytes: number;
  status: 'indexed' | 'error';
  error?: string;
}

function previewChunkText(content: string, maxChunkChars = 680, overlapChars = 90): string[] {
  const clean = content.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const safeOverlap = Math.min(Math.floor(maxChunkChars * 0.35), Math.max(0, overlapChars));
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < clean.length && chunks.length < 24) {
    let end = Math.min(clean.length, cursor + maxChunkChars);
    if (end < clean.length) {
      const breakIdx = Math.max(clean.lastIndexOf('\n', end), clean.lastIndexOf('. ', end));
      if (breakIdx > cursor + maxChunkChars * 0.45) {
        end = breakIdx + 1;
      }
    }
    const piece = clean.slice(cursor, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    cursor = Math.max(cursor + 1, end - safeOverlap);
  }
  return chunks;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DataSourceUploadPanel({
  sources,
  initialSourceId,
  onSourceUpdated,
  onOpenExplorer,
}: {
  sources: DataSource[];
  initialSourceId?: string;
  onSourceUpdated: (source: DataSource, isNew: boolean) => void;
  onOpenExplorer: (sourceId: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [targetMode, setTargetMode] = useState<'existing' | 'new'>(
    sources.length > 0 ? 'existing' : 'new'
  );
  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    initialSourceId && sources.some((s) => s.id === initialSourceId)
      ? initialSourceId
      : sources[0]?.id || ''
  );

  // New knowledge base metadata
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<DataSourceType>('gdrive');
  const [newScope, setNewScope] = useState<DataSource['scope']>('organization');
  const [newSchedule, setNewSchedule] = useState('Manual & on-upload');
  const [newDescription, setNewDescription] = useState('');

  // Upload mode & queue
  const [inputMode, setInputMode] = useState<'files' | 'paste'>('files');
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Paste single document fields
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteFileName, setPasteFileName] = useState('');
  const [pasteSection, setPasteSection] = useState('');
  const [pasteContent, setPasteContent] = useState('');

  // Indexing parameters
  const [folderPath, setFolderPath] = useState('knowledge-base');
  const [chunkSize, setChunkSize] = useState<number>(680);
  const [chunkOverlap, setChunkOverlap] = useState<number>(90);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [stageLabel, setStageLabel] = useState<string>('');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<{
    source: DataSource;
    totalChunksAdded: number;
    results: BulkFileResult[];
  } | null>(null);

  const activeSource = useMemo(
    () => sources.find((s) => s.id === selectedSourceId) || sources[0] || null,
    [sources, selectedSourceId]
  );

  const readFilesIntoQueue = async (fileList: FileList | File[]) => {
    setPanelError(null);
    setBatchResult(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = Math.max(0, MAX_BATCH_FILES - queuedFiles.length);
    if (remainingSlots === 0) {
      setPanelError(`Batch limit reached (${MAX_BATCH_FILES} files). Remove a file to add another.`);
      return;
    }

    const slice = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setPanelError(
        `Added first ${remainingSlots} file${remainingSlots === 1 ? '' : 's'} (max ${MAX_BATCH_FILES} per batch).`
      );
    }

    const parsed: QueuedFile[] = await Promise.all(
      slice.map(async (file) => {
        const extMatch = file.name.match(/\.([a-z0-9]+)$/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : '';
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        if (!ALLOWED_EXTENSIONS.has(ext)) {
          return {
            id,
            fileName: file.name,
            title: cleanTitle || file.name,
            sizeBytes: file.size,
            content: '',
            error: `Unsupported type .${ext || 'unknown'} (use .md, .txt, .json, .csv, .log, .yml, .xml)`,
          };
        }

        try {
          const text = await file.text();
          if (!text.trim()) {
            return {
              id,
              fileName: file.name,
              title: cleanTitle || file.name,
              sizeBytes: file.size,
              content: '',
              error: 'File appears to be empty.',
            };
          }
          return {
            id,
            fileName: file.name,
            title: cleanTitle || file.name,
            sizeBytes: file.size,
            content: text.slice(0, MAX_FILE_CHARS),
          };
        } catch {
          return {
            id,
            fileName: file.name,
            title: cleanTitle || file.name,
            sizeBytes: file.size,
            content: '',
            error: 'Could not read file as UTF-8 text.',
          };
        }
      })
    );

    setQueuedFiles((prev) => {
      const next = [...prev, ...parsed];
      if (!previewFileId) {
        const firstValid = next.find((f) => !f.error && f.content.trim());
        if (firstValid) setPreviewFileId(firstValid.id);
      }
      return next;
    });
  };

  const validFiles = useMemo(
    () => queuedFiles.filter((f) => !f.error && f.content.trim().length > 0),
    [queuedFiles]
  );

  const previewSource = useMemo(() => {
    if (inputMode === 'paste') {
      return {
        label: pasteFileName.trim() || pasteTitle.trim() || 'Pasted document',
        content: pasteContent,
      };
    }
    const target =
      validFiles.find((f) => f.id === previewFileId) || validFiles[0] || null;
    return target ? { label: target.fileName, content: target.content } : null;
  }, [inputMode, pasteContent, pasteFileName, pasteTitle, validFiles, previewFileId]);

  const previewChunks = useMemo(
    () => (previewSource ? previewChunkText(previewSource.content, chunkSize, chunkOverlap) : []),
    [previewSource, chunkSize, chunkOverlap]
  );

  const estimateStats = useMemo(() => {
    if (inputMode === 'paste') {
      const chunks = previewChunkText(pasteContent, chunkSize, chunkOverlap);
      const bytes = new Blob([pasteContent]).size;
      const tokens = chunks.reduce((sum, c) => sum + Math.max(12, Math.round(c.length / 4)), 0);
      return { files: pasteContent.trim() ? 1 : 0, chunks: chunks.length, bytes, tokens };
    }
    let chunks = 0;
    let bytes = 0;
    let tokens = 0;
    for (const f of validFiles) {
      const c = previewChunkText(f.content, chunkSize, chunkOverlap);
      chunks += c.length;
      bytes += f.sizeBytes;
      tokens += c.reduce((sum, part) => sum + Math.max(12, Math.round(part.length / 4)), 0);
    }
    return { files: validFiles.length, chunks, bytes, tokens };
  }, [inputMode, pasteContent, validFiles, chunkSize, chunkOverlap]);

  const canSubmit =
    !submitting &&
    (targetMode === 'new' ? newName.trim().length > 0 : Boolean(activeSource)) &&
    (inputMode === 'files'
      ? validFiles.length > 0
      : pasteTitle.trim().length > 0 && pasteContent.trim().length > 0);

  const handleIndexBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setPanelError(null);
    setBatchResult(null);

    try {
      let targetId = activeSource?.id || '';
      let createdNew = false;

      if (targetMode === 'new') {
        setStageLabel('Creating knowledge base…');
        const createdRes = await apiFetch<{ source: DataSource }>('/api/admin/sources', {
          method: 'POST',
          body: JSON.stringify({
            name: newName.trim(),
            type: newType,
            scope: newScope,
            syncSchedule: newSchedule.trim() || 'Manual & on-upload',
            description: newDescription.trim(),
          }),
        });
        targetId = createdRes.source.id;
        createdNew = true;
        onSourceUpdated(createdRes.source, true);
        setSelectedSourceId(targetId);
      }

      setStageLabel('Chunking & generating embeddings…');
      const filesPayload =
        inputMode === 'files'
          ? validFiles.map((f) => ({
              title: f.title,
              fileName: f.fileName,
              content: f.content,
            }))
          : [
              {
                title: pasteTitle.trim(),
                fileName:
                  pasteFileName.trim() ||
                  `${pasteTitle
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '') || 'document'}.md`,
                section: pasteSection.trim() || undefined,
                content: pasteContent,
              },
            ];

      const res = await apiFetch<{
        source: DataSource;
        totalChunksAdded: number;
        results: BulkFileResult[];
      }>(`/api/admin/sources/${targetId}/documents/bulk`, {
        method: 'POST',
        body: JSON.stringify({
          files: filesPayload,
          folderPath: folderPath.trim() || 'knowledge-base',
          chunkSize,
          chunkOverlap,
        }),
      });

      onSourceUpdated(res.source, false);
      setBatchResult(res);

      if (inputMode === 'files') {
        setQueuedFiles([]);
        setPreviewFileId(null);
      } else {
        setPasteTitle('');
        setPasteFileName('');
        setPasteSection('');
        setPasteContent('');
      }
      if (createdNew) {
        setNewName('');
        setNewDescription('');
        setTargetMode('existing');
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Unable to upload and index documents.');
    } finally {
      setSubmitting(false);
      setStageLabel('');
    }
  };

  return (
    <form onSubmit={handleIndexBatch} className="grid gap-5 lg:grid-cols-[1.3fr_0.9fr]">
      {/* Left: Target Store + Upload Dropzone / Editor */}
      <div className="space-y-5">
        {/* Step 1: Target Knowledge Base */}
        <section className="rim-accent-top rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-14px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.92)] backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#10162B]/68">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                1. Target knowledge base
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Append documents to an existing repository or create a new store inline.
              </p>
            </div>
            <div
              role="group"
              aria-label="Target repository mode"
              className="inline-flex rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-white/[0.1] dark:bg-white/[0.05]"
            >
              <button
                type="button"
                disabled={sources.length === 0}
                onClick={() => setTargetMode('existing')}
                className={`whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
                  targetMode === 'existing'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#1B2444] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Existing store
              </button>
              <button
                type="button"
                onClick={() => setTargetMode('new')}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  targetMode === 'new'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#1B2444] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <FolderPlus className="h-3 w-3" />
                New store
              </button>
            </div>
          </div>

          {targetMode === 'existing' ? (
            <div className="mt-4 space-y-3">
              <select
                value={selectedSourceId || sources[0]?.id || ''}
                onChange={(e) => setSelectedSourceId(e.target.value)}
                aria-label="Select target knowledge base"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100 dark:focus:border-cyan-400"
              >
                {sources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name} ({src.type} · {src.scope} · {src.documentCount} docs)
                  </option>
                ))}
              </select>
              {activeSource && (
                <div className="flex items-center gap-3 rounded-xl border border-slate-200/70 bg-slate-50/75 px-3.5 py-2.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]">
                  <SourceTypeIcon type={activeSource.type} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900 dark:text-white">
                      {activeSource.description}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Scope: {activeSource.scope} · {activeSource.syncSchedule} ·{' '}
                      <span className="font-mono tabular-nums">
                        {activeSource.documents.length} indexed chunks
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="new-kb-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Knowledge base name
                </label>
                <input
                  id="new-kb-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Enterprise Security Policies"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="new-kb-type"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Connector type
                </label>
                <select
                  id="new-kb-type"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as DataSourceType)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                >
                  <option value="gdrive">Google Drive</option>
                  <option value="confluence">Confluence</option>
                  <option value="notion">Notion</option>
                  <option value="github">GitHub</option>
                  <option value="s3">S3 Bucket</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="new-kb-scope"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Access scope
                </label>
                <select
                  id="new-kb-scope"
                  value={newScope}
                  onChange={(e) => setNewScope(e.target.value as DataSource['scope'])}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                >
                  <option value="organization">Organization</option>
                  <option value="engineering">Engineering</option>
                  <option value="product">Product</option>
                  <option value="security">Security</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="new-kb-schedule"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Sync schedule
                </label>
                <input
                  id="new-kb-schedule"
                  type="text"
                  value={newSchedule}
                  onChange={(e) => setNewSchedule(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="new-kb-desc"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Description
                </label>
                <input
                  id="new-kb-desc"
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Short summary for chat users"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                />
              </div>
            </div>
          )}
        </section>

        {/* Step 2: Upload Documents */}
        <section className="rim-accent-top rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-14px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.92)] backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#10162B]/68">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                2. Upload documents
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Up to {MAX_BATCH_FILES} files per batch (.md, .txt, .json, .csv, .log, .yml, .xml).
              </p>
            </div>
            <div
              role="group"
              aria-label="Document input method"
              className="inline-flex rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-white/[0.1] dark:bg-white/[0.05]"
            >
              <button
                type="button"
                onClick={() => setInputMode('files')}
                className={`whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  inputMode === 'files'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#1B2444] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Batch files
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  inputMode === 'paste'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#1B2444] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Paste text
              </button>
            </div>
          </div>

          {panelError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{panelError}</span>
            </div>
          )}

          {inputMode === 'files' ? (
            <div className="mt-4 space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  void readFilesIntoQueue(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-all ${
                  dragActive
                    ? 'border-indigo-500 bg-indigo-50/80 dark:border-cyan-400 dark:bg-cyan-500/12'
                    : 'border-slate-300/90 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-white/[0.15] dark:bg-white/[0.02] dark:hover:border-cyan-400/50 dark:hover:bg-white/[0.05]'
                }`}
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/15 via-violet-500/15 to-cyan-500/15 text-indigo-600 dark:from-indigo-500/25 dark:to-cyan-500/25 dark:text-cyan-300">
                  <Upload className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  Drop enterprise documents here, or click to browse
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Markdown, plain text, JSON, CSV, YAML, XML, or log files · max 250 KB per file
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".md,.txt,.json,.csv,.log,.yml,.yaml,.xml,.rst,.tsv"
                  onChange={(e) => {
                    if (e.target.files) {
                      void readFilesIntoQueue(e.target.files);
                    }
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </div>

              {queuedFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Upload queue ({validFiles.length} ready of {queuedFiles.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setQueuedFiles([]);
                        setPreviewFileId(null);
                      }}
                      className="text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                    >
                      Clear queue
                    </button>
                  </div>
                  <div className="max-h-60 divide-y divide-slate-200/70 overflow-y-auto rounded-xl border border-slate-200/80 bg-white/80 dark:divide-white/[0.07] dark:border-white/[0.1] dark:bg-[#0B1022]/80">
                    {queuedFiles.map((f) => {
                      const chunksCount = f.error
                        ? 0
                        : previewChunkText(f.content, chunkSize, chunkOverlap).length;
                      const isPreviewed = f.id === previewFileId;
                      return (
                        <div
                          key={f.id}
                          className="flex items-center gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <FileText
                            className={`h-4 w-4 shrink-0 ${
                              f.error
                                ? 'text-rose-500'
                                : 'text-indigo-600 dark:text-cyan-400'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {f.fileName}
                            </p>
                            {f.error ? (
                              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                                {f.error}
                              </p>
                            ) : (
                              <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                {formatBytes(f.sizeBytes)} · ~{chunksCount}{' '}
                                {chunksCount === 1 ? 'chunk' : 'chunks'}
                              </p>
                            )}
                          </div>
                          {!f.error && (
                            <button
                              type="button"
                              onClick={() => setPreviewFileId(f.id)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                                isPreviewed
                                  ? 'bg-indigo-600/12 text-indigo-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white'
                              }`}
                            >
                              <Eye className="h-3 w-3" />
                              <span>Preview</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setQueuedFiles((prev) => prev.filter((item) => item.id !== f.id))
                            }
                            aria-label={`Remove ${f.fileName}`}
                            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="Document title (e.g. Incident SLA Policy)"
                  aria-label="Document title"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                />
                <input
                  type="text"
                  value={pasteFileName}
                  onChange={(e) => setPasteFileName(e.target.value)}
                  placeholder="File name (e.g. incident-sla.md)"
                  aria-label="File name"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                />
              </div>
              <input
                type="text"
                value={pasteSection}
                onChange={(e) => setPasteSection(e.target.value)}
                placeholder="Section label (optional)"
                aria-label="Section label"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
              />
              <textarea
                rows={7}
                required
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                placeholder="Paste Markdown documentation, policy text, runbook steps, or JSON specs to chunk and index…"
                aria-label="Document text content"
                className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
              />
            </div>
          )}

          {/* Primary Action Bar */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4 dark:border-white/[0.08]">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {submitting ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-indigo-600 dark:text-cyan-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {stageLabel || 'Indexing documents…'}
                </span>
              ) : estimateStats.files > 0 ? (
                <span className="font-mono tabular-nums">
                  Ready: {estimateStats.files} {estimateStats.files === 1 ? 'file' : 'files'} · ~
                  {estimateStats.chunks} semantic chunks
                </span>
              ) : (
                'Add at least one document to begin indexing.'
              )}
            </p>
            <button
              type="submit"
              disabled={!canSubmit}
              className="btn-sheen inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-5 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:brightness-110 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : targetMode === 'new' ? (
                <Plus className="h-3.5 w-3.5" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>
                {targetMode === 'new'
                  ? `Create store & index ${estimateStats.files || ''} ${estimateStats.files === 1 ? 'file' : 'files'}`.trim()
                  : `Upload & index ${estimateStats.files || ''} ${estimateStats.files === 1 ? 'file' : 'files'}`.trim()}
              </span>
            </button>
          </div>
        </section>

        {/* Per-File Indexing Result Summary */}
        {batchResult && (
          <section className="rounded-2xl border border-teal-200/90 bg-teal-50/75 p-5 dark:border-teal-500/30 dark:bg-teal-950/30">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-600 dark:text-teal-400" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Indexing complete · {batchResult.totalChunksAdded}{' '}
                    {batchResult.totalChunksAdded === 1 ? 'chunk' : 'chunks'} added to{' '}
                    {batchResult.source.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Documents are now searchable in chat with source citations and knowledge graph links.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenExplorer(batchResult.source.id)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-teal-300/80 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:border-teal-500/40 dark:bg-[#0E142B] dark:text-teal-300"
              >
                <FolderTree className="h-3.5 w-3.5" />
                <span>Inspect in Explorer</span>
              </button>
            </div>
            <div className="mt-3 divide-y divide-teal-200/60 rounded-xl border border-teal-200/70 bg-white/80 dark:divide-white/[0.06] dark:border-white/[0.08] dark:bg-[#0B1022]/75">
              {batchResult.results.map((r, i) => (
                <div
                  key={`${r.fileName}-${i}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                >
                  <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                    {r.fileName}
                  </span>
                  {r.status === 'indexed' ? (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-teal-700 dark:text-teal-400">
                      Indexed · {r.chunksAdded} {r.chunksAdded === 1 ? 'chunk' : 'chunks'} ·{' '}
                      {formatBytes(r.sizeBytes)}
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] text-rose-600 dark:text-rose-400">
                      {r.error || 'Failed'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Right: Indexing Configuration & Live Chunk Inspector */}
      <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <div className="rim-accent-top rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-14px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.92)] backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#10162B]/68">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Indexing pipeline settings
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Tune folder hierarchy and semantic chunking windows before embedding.
          </p>

          <div className="mt-4 space-y-3.5">
            <div>
              <label
                htmlFor="bulk-folder-path"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Destination folder path
              </label>
              <input
                id="bulk-folder-path"
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="e.g. policies/security"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="bulk-chunk-size"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Chunk window
                </label>
                <select
                  id="bulk-chunk-size"
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                >
                  <option value={480}>480 chars (Fine)</option>
                  <option value={680}>680 chars (Balanced)</option>
                  <option value={960}>960 chars (Broad)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="bulk-chunk-overlap"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Overlap
                </label>
                <select
                  id="bulk-chunk-overlap"
                  value={chunkOverlap}
                  onChange={(e) => setChunkOverlap(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100"
                >
                  <option value={60}>60 chars</option>
                  <option value={90}>90 chars</option>
                  <option value={140}>140 chars</option>
                </select>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/70 bg-slate-50/75 p-3 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]">
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Queued files</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {estimateStats.files}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Est. chunks</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-indigo-600 dark:text-cyan-400">
                  {estimateStats.chunks}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Est. tokens</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {estimateStats.tokens.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-slate-500 dark:text-slate-400">Payload size</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatBytes(estimateStats.bytes)}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Live Semantic Chunk Preview */}
        <div className="rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-14px_rgba(67,56,202,0.14),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#10162B]/68">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-xs font-semibold text-slate-900 dark:text-white">
              Live chunk preview
            </h3>
            {previewSource && (
              <span className="truncate font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                {previewSource.label}
              </span>
            )}
          </div>

          {previewChunks.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-200/90 px-3.5 py-6 text-center text-xs text-slate-500 dark:border-white/[0.1] dark:text-slate-400">
              Drop a file or paste text to inspect how content splits into embedded vector chunks.
            </p>
          ) : (
            <div className="mt-3 max-h-[300px] space-y-2 overflow-y-auto pr-1">
              {previewChunks.slice(0, 8).map((chunk, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200/75 bg-white/80 p-2.5 text-[11px] dark:border-white/[0.08] dark:bg-[#0B1022]/80"
                >
                  <div className="mb-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-indigo-600 dark:text-cyan-400">
                    <span>Chunk #{idx + 1}</span>
                    <span>
                      {chunk.length} chars · ~{Math.max(12, Math.round(chunk.length / 4))} tok
                    </span>
                  </div>
                  <p className="line-clamp-3 leading-relaxed text-slate-600 dark:text-slate-300">
                    {chunk}
                  </p>
                </div>
              ))}
              {previewChunks.length > 8 && (
                <p className="pt-1 text-center font-mono text-[10.5px] tabular-nums text-slate-400">
                  + {previewChunks.length - 8} more chunks
                </p>
              )}
            </div>
          )}
        </div>
      </aside>
    </form>
  );
}
