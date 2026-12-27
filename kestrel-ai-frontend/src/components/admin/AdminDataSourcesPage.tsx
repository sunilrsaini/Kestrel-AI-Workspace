import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Database,
  FolderTree,
  Globe,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { DataSource, DataSourceType } from '../../shared/types';
import { SourceExplorer } from '../chat/SourceExplorer';
import { SourceTypeIcon } from '../chat/SourceDrawer';
import { KnowledgeGraph } from '../common/KnowledgeGraph';
import {
  ConfirmDialog,
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusIndicator,
  formatRelativeTime,
} from '../common/UIStates';
import { AdminLayout } from './AdminLayout';
import { ApiConnectorModal } from './ApiConnectorModal';
import { DataSourceUploadPanel } from './DataSourceUploadPanel';

function previewChunkDocument(content: string, maxChunkChars = 680, overlapChars = 90): string[] {
  const clean = content.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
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
    cursor = Math.max(cursor + 1, end - overlapChars);
  }
  return chunks;
}

export function AdminDataSourcesPage() {
  const [sources, setSources] = useState<DataSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [viewMode, setViewMode] = useState<'list' | 'upload' | 'explorer' | 'graph'>('list');
  const [uploadTargetSourceId, setUploadTargetSourceId] = useState<string>('');
  const [explorerSourceId, setExplorerSourceId] = useState<string>('');
  const [connectOpen, setConnectOpen] = useState(false);
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [editingApiSource, setEditingApiSource] = useState<DataSource | null>(null);
  const [inspectTarget, setInspectTarget] = useState<DataSource | null>(null);
  const [editTarget, setEditTarget] = useState<DataSource | null>(null);
  const [editName, setEditName] = useState('');
  const [editScope, setEditScope] = useState<DataSource['scope']>('organization');
  const [editSchedule, setEditSchedule] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DataSource | null>(null);
  const [deletingSource, setDeletingSource] = useState(false);
  const [reindexingAll, setReindexingAll] = useState(false);

  const [name, setName] = useState('');
  const [type, setType] = useState<DataSourceType>('confluence');
  const [scope, setScope] = useState<DataSource['scope']>('organization');
  const [syncSchedule, setSyncSchedule] = useState('Every 4 hours');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const [docTitle, setDocTitle] = useState('');
  const [docSection, setDocSection] = useState('');
  const [docFolderPath, setDocFolderPath] = useState('');
  const [docFileName, setDocFileName] = useState('');
  const [docContent, setDocContent] = useState('');
  const [chunkSize, setChunkSize] = useState<number>(680);
  const [showChunkPreview, setShowChunkPreview] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [ingestNotice, setIngestNotice] = useState<string | null>(null);
  const [ingestError, setIngestError] = useState<string | null>(null);

  const loadSources = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ sources: DataSource[] }>('/api/admin/sources');
      setSources(res.sources);
      if (res.sources.length > 0) {
        setExplorerSourceId((prev) =>
          prev && res.sources.some((s) => s.id === prev) ? prev : res.sources[0].id
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load data sources.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await apiFetch('/api/admin/sources', {
        method: 'POST',
        body: JSON.stringify({ name, type, scope, syncSchedule, description }),
      });
      setConnectOpen(false);
      setName('');
      setDescription('');
      await loadSources();
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerSync = async (id: string) => {
    await apiFetch(`/api/admin/sources/${id}/sync`, { method: 'POST' });
    setSources((prev) =>
      prev.map((s) => (s.id === id ? { ...s, status: 'syncing', errorMessage: undefined } : s))
    );
    window.setTimeout(loadSources, 1800);
  };

  const handleReindexAll = async () => {
    if (sources.length === 0 || reindexingAll) return;
    setReindexingAll(true);
    try {
      const res = await apiFetch<{ sources: DataSource[] }>('/api/admin/sources/reindex-all', {
        method: 'POST',
      });
      setSources(res.sources);
      window.setTimeout(() => {
        void loadSources();
        setReindexingAll(false);
      }, 1900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start full re-index.');
      setReindexingAll(false);
    }
  };

  const openEditDrawer = (src: DataSource) => {
    if (src.type === 'api') {
      setEditingApiSource(src);
      setApiModalOpen(true);
      return;
    }
    setEditTarget(src);
    setEditName(src.name);
    setEditScope(src.scope);
    setEditSchedule(src.syncSchedule);
    setEditDescription(src.description);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const res = await apiFetch<{ source: DataSource }>(`/api/admin/sources/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          scope: editScope,
          syncSchedule: editSchedule.trim(),
          description: editDescription.trim(),
        }),
      });
      setSources((prev) => prev.map((s) => (s.id === res.source.id ? res.source : s)));
      if (inspectTarget?.id === res.source.id) {
        setInspectTarget(res.source);
      }
      setEditTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update source metadata.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteSource = async () => {
    if (!deleteTarget) return;
    setDeletingSource(true);
    try {
      await apiFetch(`/api/admin/sources/${deleteTarget.id}`, { method: 'DELETE' });
      setSources((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      if (inspectTarget?.id === deleteTarget.id) setInspectTarget(null);
      if (explorerSourceId === deleteTarget.id) setExplorerSourceId('');
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete data source.');
    } finally {
      setDeletingSource(false);
    }
  };

  const loadDroppedOrPickedFile = (file: File) => {
    if (!docTitle.trim()) {
      setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    setDocFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDocContent(reader.result.slice(0, 18_000));
        setShowChunkPreview(true);
      }
    };
    reader.readAsText(file);
  };

  const handleUploadDocFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadDroppedOrPickedFile(file);
    e.target.value = '';
  };

  const previewChunks = useMemo(
    () => previewChunkDocument(docContent, chunkSize, 90),
    [docContent, chunkSize]
  );

  const handleIngestDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget || !docTitle.trim() || !docContent.trim()) return;
    setIngesting(true);
    setIngestError(null);
    setIngestNotice(null);
    try {
      const res = await apiFetch<{ source: DataSource; addedChunks: number }>(
        `/api/admin/sources/${inspectTarget.id}/documents`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: docTitle,
            section: docSection,
            folderPath: docFolderPath.trim() || undefined,
            fileName: docFileName.trim() || undefined,
            content: docContent,
            chunkSize,
          }),
        }
      );
      setSources((prev) => prev.map((s) => (s.id === res.source.id ? res.source : s)));
      setInspectTarget(res.source);
      setDocTitle('');
      setDocSection('');
      setDocFolderPath('');
      setDocFileName('');
      setDocContent('');
      setShowChunkPreview(false);
      setIngestNotice(
        `Indexed ${res.addedChunks} semantic chunk${res.addedChunks === 1 ? '' : 's'} into ${res.source.name}.`
      );
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Unable to ingest document.');
    } finally {
      setIngesting(false);
    }
  };

  const handleDeleteDocument = async (sourceId: string, docId: string) => {
    setDeletingDocId(docId);
    setIngestError(null);
    setIngestNotice(null);
    try {
      const res = await apiFetch<{ source: DataSource }>(
        `/api/admin/sources/${sourceId}/documents/${docId}`,
        { method: 'DELETE' }
      );
      setSources((prev) => prev.map((s) => (s.id === res.source.id ? res.source : s)));
      if (inspectTarget?.id === res.source.id) {
        setInspectTarget(res.source);
      }
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Unable to remove file.');
    } finally {
      setDeletingDocId(null);
    }
  };

  const filtered = sources.filter((s) => {
    const matchesSearch =
      !search.trim() ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.description.toLowerCase().includes(search.toLowerCase());
    const matchesType = typeFilter === 'all' || s.type === typeFilter;
    const matchesStatus = statusFilter === 'all' || s.status === statusFilter;
    return matchesSearch && matchesType && matchesStatus;
  });

  const kpiStats = useMemo(() => {
    const totalDocs = sources.reduce((sum, s) => sum + s.documentCount, 0);
    const totalChunks = sources.reduce((sum, s) => sum + s.documents.length, 0);
    const syncedCount = sources.filter((s) => s.status === 'synced').length;
    const errorCount = sources.filter((s) => s.status === 'error').length;
    const totalBytes = sources.reduce(
      (sum, s) =>
        sum + s.documents.reduce((docSum, d) => docSum + (d.sizeBytes || d.excerpt.length || 0), 0),
      0
    );
    const storageLabel =
      totalBytes >= 1024 * 1024
        ? `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
        : `${Math.max(1, Math.round(totalBytes / 1024))} KB`;
    return {
      totalSources: sources.length,
      totalDocs,
      totalChunks,
      syncedCount,
      errorCount,
      storageLabel,
    };
  }, [sources]);

  return (
    <AdminLayout>
      <PageHeader
        title="Data Sources"
        description="Upload, index, and monitor enterprise document stores and knowledge bases. Credentials remain server-side."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Data source view mode"
              className="inline-flex flex-wrap rounded-xl border border-white/75 bg-white/60 p-0.5 backdrop-blur-xl dark:border-white/[0.1] dark:bg-[#10162B]/65"
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                Connectors
              </button>
              <button
                type="button"
                onClick={() => setViewMode('upload')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'upload'
                    ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload &amp; Index
              </button>
              <button
                type="button"
                onClick={() => setViewMode('explorer')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'explorer'
                    ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <FolderTree className="h-3.5 w-3.5" />
                Source Explorer
              </button>
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  viewMode === 'graph'
                    ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Network className="h-3.5 w-3.5" />
                Relationship Graph
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingApiSource(null);
                setApiModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-500/40 bg-emerald-50/80 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
            >
              <Globe className="h-3.5 w-3.5" />
              Add API Connector
            </button>
            <button
              type="button"
              onClick={() => setConnectOpen(true)}
              className="btn-sheen inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:brightness-110"
            >
              <Plus className="h-4 w-4" />
              Connect source
            </button>
          </div>
        }
      />

      {/* Enterprise Knowledge Base KPI Strip */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rim-accent-top rounded-2xl border border-white/80 bg-white/66 px-4 py-3.5 shadow-[0_8px_24px_-12px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/65">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Knowledge Bases
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpiStats.totalSources}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Enterprise repositories
          </p>
        </div>
        <div className="rim-accent-top rounded-2xl border border-white/80 bg-white/66 px-4 py-3.5 shadow-[0_8px_24px_-12px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/65">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Indexed Documents
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpiStats.totalDocs.toLocaleString()}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-indigo-600 dark:text-cyan-400">
            {kpiStats.totalChunks} embedded chunks
          </p>
        </div>
        <div className="rim-accent-top rounded-2xl border border-white/80 bg-white/66 px-4 py-3.5 shadow-[0_8px_24px_-12px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/65">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Sync Health</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpiStats.syncedCount}/{kpiStats.totalSources}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpiStats.errorCount > 0
              ? `${kpiStats.errorCount} source needing attention`
              : 'All connectors healthy'}
          </p>
        </div>
        <div className="rim-accent-top rounded-2xl border border-white/80 bg-white/66 px-4 py-3.5 shadow-[0_8px_24px_-12px_rgba(67,56,202,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/65">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Indexed Storage
          </p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpiStats.storageLabel}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Active vector footprint
          </p>
        </div>
      </div>

      {viewMode === 'upload' ? (
        <DataSourceUploadPanel
          sources={sources}
          initialSourceId={uploadTargetSourceId || sources[0]?.id}
          onSourceUpdated={(updated, isNew) => {
            setSources((prev) =>
              isNew
                ? [updated, ...prev]
                : prev.map((s) => (s.id === updated.id ? updated : s))
            );
            setExplorerSourceId(updated.id);
          }}
          onOpenExplorer={(sourceId) => {
            setExplorerSourceId(sourceId);
            setViewMode('explorer');
          }}
        />
      ) : viewMode === 'graph' ? (
        <KnowledgeGraph
          heightClass="h-[580px]"
          onSelectSource={(sourceId) => {
            const target = sources.find((s) => s.id === sourceId);
            if (target) {
              setInspectTarget(target);
              setIngestNotice(null);
              setIngestError(null);
            }
          }}
        />
      ) : viewMode === 'explorer' ? (
        loading ? (
          <LoadingSkeleton rows={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={loadSources} />
        ) : sources.length === 0 ? (
          <EmptyState
            title="No data sources found"
            description="Connect a repository to browse its folder and file hierarchy."
          />
        ) : (
          <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
            <aside className="space-y-2 rounded-2xl border border-white/75 bg-white/62 p-3 backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60">
              <div className="px-1.5 pb-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                Indexed Sources ({sources.length})
              </div>
              <div className="space-y-1.5">
                {sources.map((src) => {
                  const active = (explorerSourceId || sources[0]?.id) === src.id;
                  return (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setExplorerSourceId(src.id)}
                      className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left text-xs transition-all ${
                        active
                          ? 'border-indigo-500/60 bg-indigo-50/90 text-indigo-950 shadow-2xs dark:border-cyan-400/45 dark:bg-cyan-500/15 dark:text-white'
                          : 'border-white/70 bg-white/55 text-slate-700 hover:bg-white/85 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <SourceTypeIcon type={src.type} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{src.name}</div>
                        <div className="mt-0.5 flex items-center justify-between font-mono text-[10.5px] tabular-nums text-slate-500 dark:text-slate-400">
                          <span className="capitalize">{src.type}</span>
                          <span>{src.documents.length} files</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="rounded-2xl border border-white/75 bg-white/62 p-5 backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60">
              {(() => {
                const selectedSrc =
                  sources.find((s) => s.id === explorerSourceId) || sources[0];
                if (!selectedSrc) return null;
                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-3 dark:border-white/[0.08]">
                      <div className="flex items-center gap-2.5">
                        <SourceTypeIcon type={selectedSrc.type} />
                        <div>
                          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                            {selectedSrc.name}
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {selectedSrc.description}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectTarget(selectedSrc);
                          setIngestNotice(null);
                          setIngestError(null);
                        }}
                        className="whitespace-nowrap rounded-xl border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
                      >
                        Upload or manage files
                      </button>
                    </div>
                    <SourceExplorer
                      key={selectedSrc.id}
                      sourceId={selectedSrc.id}
                      source={selectedSrc}
                      fetchOnMount
                      onRetrySync={handleTriggerSync}
                      deletingDocId={deletingDocId}
                      onDeleteFile={handleDeleteDocument}
                    />
                  </div>
                );
              })()}
            </section>
          </div>
        )
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search connectors…"
                aria-label="Search data sources"
                className="w-full rounded-xl border border-white/75 bg-white/60 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-100 dark:focus:border-cyan-400/60"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by source type"
              className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
            >
              <option value="all">All types</option>
              <option value="api">Live API Connector</option>
              <option value="confluence">Confluence</option>
              <option value="notion">Notion</option>
              <option value="gdrive">Google Drive</option>
              <option value="github">GitHub</option>
              <option value="s3">S3 Bucket</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by sync status"
              className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
            >
              <option value="all">All statuses</option>
              <option value="synced">Synced</option>
              <option value="syncing">Syncing</option>
              <option value="error">Error</option>
            </select>
            <button
              type="button"
              onClick={() => void handleReindexAll()}
              disabled={reindexingAll || sources.length === 0}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/80 bg-white/75 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs backdrop-blur-xl transition-colors hover:border-indigo-400/70 hover:text-indigo-700 disabled:opacity-50 dark:border-white/[0.12] dark:bg-[#10162B]/75 dark:text-slate-200 dark:hover:border-cyan-400/50 dark:hover:text-cyan-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reindexingAll ? 'animate-spin' : ''}`} />
              <span>{reindexingAll ? 'Re-indexing…' : 'Re-index all'}</span>
            </button>
          </div>

          {loading ? (
            <LoadingSkeleton rows={5} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadSources} />
          ) : filtered.length === 0 ? (
        <EmptyState
          title="No data sources found"
          description="Connect a repository or broaden your search criteria."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Source</th>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium">Scope</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Docs</th>
                  <th className="px-5 py-3 font-medium">Last sync</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                {filtered.map((src) => (
                  <tr key={src.id} className="transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <SourceTypeIcon type={src.type} />
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {src.name}
                          </div>
                          <div className="max-w-xs truncate text-slate-500 dark:text-slate-400">
                            {src.description}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                      {src.type === 'api' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <Globe className="h-3 w-3" />
                          Live API
                        </span>
                      ) : (
                        <span className="capitalize">{src.type}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 capitalize text-slate-600 dark:text-slate-300">
                      {src.scope}
                    </td>
                    <td className="px-5 py-3">
                      <StatusIndicator
                        variant={
                          src.status === 'synced'
                            ? 'success'
                            : src.status === 'error'
                              ? 'error'
                              : 'warning'
                        }
                        label={
                          src.status === 'synced'
                            ? src.type === 'api'
                              ? 'Live'
                              : 'Synced'
                            : src.status === 'error'
                              ? 'Error'
                              : 'Syncing'
                        }
                      />
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {src.type === 'api' ? (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {src.apiConfig?.lastTestLatencyMs
                            ? `${src.apiConfig.lastTestLatencyMs} ms`
                            : 'No embeddings'}
                        </span>
                      ) : (
                        src.documentCount
                      )}
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {src.type === 'api' && src.apiConfig?.lastTestedAt
                        ? formatRelativeTime(src.apiConfig.lastTestedAt)
                        : formatRelativeTime(src.lastSyncAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {src.type === 'api' ? (
                          <button
                            type="button"
                            onClick={() => openEditDrawer(src)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/15"
                          >
                            <Globe className="h-3 w-3" />
                            Configure
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setUploadTargetSourceId(src.id);
                                setViewMode('upload');
                              }}
                              title={`Upload files to ${src.name}`}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-indigo-600 hover:bg-indigo-50 dark:text-cyan-400 dark:hover:bg-cyan-500/15"
                            >
                              <Upload className="h-3 w-3" />
                              Upload
                            </button>
                            <button
                              type="button"
                              onClick={() => handleTriggerSync(src.id)}
                              disabled={src.status === 'syncing'}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${src.status === 'syncing' ? 'animate-spin' : ''}`}
                              />
                              {src.status === 'error' ? 'Retry' : 'Sync'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditDrawer(src)}
                          aria-label={`Edit ${src.name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectTarget(src);
                            setIngestNotice(null);
                            setIngestError(null);
                          }}
                          className="whitespace-nowrap rounded-lg px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(src)}
                          aria-label={`Delete ${src.name}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
          )}
        </>
      )}

      {/* Connect Source Drawer */}
      <Drawer
        open={connectOpen}
        onClose={() => setConnectOpen(false)}
        title="Connect data source"
        subtitle="Configure source metadata and synchronization cadence. Secrets are stored in server vaults."
      >
        <form onSubmit={handleConnect} className="space-y-4">
          <div>
            <label
              htmlFor="src-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Source name
            </label>
            <input
              id="src-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. SRE Incident Runbooks"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="src-type"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Connector type
              </label>
              <select
                id="src-type"
                value={type}
                onChange={(e) => setType(e.target.value as DataSourceType)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="confluence">Confluence</option>
                <option value="notion">Notion</option>
                <option value="gdrive">Google Drive</option>
                <option value="github">GitHub</option>
                <option value="s3">S3 Bucket</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="src-scope"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Access scope
              </label>
              <select
                id="src-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as DataSource['scope'])}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="organization">Organization</option>
                <option value="engineering">Engineering</option>
                <option value="product">Product</option>
                <option value="security">Security</option>
              </select>
            </div>
          </div>
          <div>
            <label
              htmlFor="src-schedule"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Sync cadence
            </label>
            <input
              id="src-schedule"
              type="text"
              value={syncSchedule}
              onChange={(e) => setSyncSchedule(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div>
            <label
              htmlFor="src-desc"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Description
            </label>
            <textarea
              id="src-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Summarize what knowledge this connector indexes…"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConnectOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
            >
              {saving ? 'Connecting…' : 'Connect source'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Inspect Source Drawer */}
      <Drawer
        open={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        title={inspectTarget?.name || 'Source details'}
        subtitle={
          inspectTarget
            ? `${inspectTarget.type} · ${inspectTarget.scope} · ${inspectTarget.syncSchedule}`
            : ''
        }
      >
        {inspectTarget && (
          <div className="space-y-5">
            {inspectTarget.errorMessage && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
                <p className="font-semibold">Last sync failure</p>
                <p className="mt-1">{inspectTarget.errorMessage}</p>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-4 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd className="mt-1 capitalize font-medium text-slate-900 dark:text-slate-100">
                  {inspectTarget.status}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Indexed documents</dt>
                <dd className="mt-1 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                  {inspectTarget.documentCount}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Credential vault</dt>
                <dd className="mt-1 font-mono text-slate-700 dark:text-slate-300">
                  Server-managed (masked)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Last synced</dt>
                <dd className="mt-1 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatRelativeTime(inspectTarget.lastSyncAt)}
                </dd>
              </div>
            </dl>

            {/* Drag-and-Drop Upload & Live Chunking Preview */}
            <form
              onSubmit={handleIngestDocument}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) loadDroppedOrPickedFile(dropped);
              }}
              className={`space-y-3 rounded-2xl border p-4 text-xs transition-colors ${
                dragActive
                  ? 'border-indigo-500 bg-indigo-100/60 dark:border-cyan-400 dark:bg-cyan-500/15'
                  : 'border-indigo-200/70 bg-indigo-50/40 dark:border-cyan-400/20 dark:bg-cyan-500/[0.04]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-white">
                    Upload or ingest document
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Drop a .md, .txt, .json, or .csv file here or paste text to preview semantic chunks.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Load file</span>
                  <input
                    type="file"
                    accept=".txt,.md,.json,.csv,.log"
                    onChange={handleUploadDocFile}
                    className="sr-only"
                  />
                </label>
              </div>

              {ingestError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300">
                  {ingestError}
                </div>
              )}
              {ingestNotice && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-teal-700 dark:border-teal-500/30 dark:bg-teal-950/40 dark:text-teal-300">
                  {ingestNotice}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Document title (e.g. Incident Runbook)"
                  aria-label="Document title"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                />
                <input
                  type="text"
                  value={docSection}
                  onChange={(e) => setDocSection(e.target.value)}
                  placeholder="Section (optional)"
                  aria-label="Document section"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                />
                <input
                  type="text"
                  value={docFolderPath}
                  onChange={(e) => setDocFolderPath(e.target.value)}
                  placeholder="Folder path (e.g. policies/security)"
                  aria-label="Folder path"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                />
                <input
                  type="text"
                  value={docFileName}
                  onChange={(e) => setDocFileName(e.target.value)}
                  placeholder="File name (e.g. runbook.md)"
                  aria-label="File name"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                />
              </div>

              <textarea
                rows={4}
                required
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Paste or drop markdown, runbook notes, or policy text to chunk & embed…"
                aria-label="Document text content"
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="chunk-size-select" className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Chunk window
                  </label>
                  <select
                    id="chunk-size-select"
                    value={chunkSize}
                    onChange={(e) => setChunkSize(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 dark:border-white/10 dark:bg-[#101526] dark:text-slate-200"
                  >
                    <option value={480}>480 chars (Fine)</option>
                    <option value={680}>680 chars (Balanced)</option>
                    <option value={960}>960 chars (Broad)</option>
                  </select>
                  {previewChunks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowChunkPreview((v) => !v)}
                      className="font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                    >
                      {showChunkPreview
                        ? 'Hide chunk preview'
                        : `Preview ${previewChunks.length} chunk${previewChunks.length === 1 ? '' : 's'}`}
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={ingesting || !docTitle.trim() || !docContent.trim()}
                  className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {ingesting ? 'Chunking & indexing…' : 'Index document'}
                </button>
              </div>

              {showChunkPreview && previewChunks.length > 0 && (
                <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-slate-200/80 bg-white/80 p-2.5 dark:border-white/10 dark:bg-[#101526]/80">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <span>Live Chunking Preview ({previewChunks.length} vectors)</span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      ~90-char overlap
                    </span>
                  </div>
                  {previewChunks.map((chunk, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200/70 bg-slate-50/80 p-2 text-[11px] dark:border-white/[0.06] dark:bg-white/[0.03]"
                    >
                      <div className="mb-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-indigo-600 dark:text-cyan-400">
                        <span>Chunk #{idx + 1}</span>
                        <span>
                          {chunk.length} chars · ~{Math.max(12, Math.round(chunk.length / 4))} tokens
                        </span>
                      </div>
                      <p className="line-clamp-2 leading-relaxed text-slate-600 dark:text-slate-300">
                        {chunk}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </form>

            <div>
              <h3 className="mb-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Source Explorer ({inspectTarget.documents.length} files)
              </h3>
              <SourceExplorer
                sourceId={inspectTarget.id}
                source={inspectTarget}
                fetchOnMount
                onRetrySync={handleTriggerSync}
                deletingDocId={deletingDocId}
                onDeleteFile={handleDeleteDocument}
              />
            </div>
          </div>
        )}
      </Drawer>

      {/* Edit Source Metadata Drawer */}
      <Drawer
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit ${editTarget?.name || 'data source'}`}
        subtitle="Update access scope, sync schedule, and repository description."
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label
              htmlFor="edit-src-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Source name
            </label>
            <input
              id="edit-src-name"
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-src-scope"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Access scope
              </label>
              <select
                id="edit-src-scope"
                value={editScope}
                onChange={(e) => setEditScope(e.target.value as DataSource['scope'])}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
              >
                <option value="organization">Organization</option>
                <option value="engineering">Engineering</option>
                <option value="product">Product</option>
                <option value="security">Security</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="edit-src-schedule"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Sync cadence
              </label>
              <input
                id="edit-src-schedule"
                type="text"
                value={editSchedule}
                onChange={(e) => setEditSchedule(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="edit-src-desc"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Description
            </label>
            <textarea
              id="edit-src-desc"
              rows={3}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {savingEdit ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Delete Data Source Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Remove ${deleteTarget?.name || 'data source'}?`}
        description="This permanently removes the repository connector and its indexed document records from Kestrel retrieval. This action is recorded in the audit log."
        confirmLabel="Remove source"
        destructive
        busy={deletingSource}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDeleteSource()}
      />

      {/* Live API Connector Builder Modal */}
      <ApiConnectorModal
        open={apiModalOpen}
        editingSource={editingApiSource}
        onClose={() => {
          setApiModalOpen(false);
          setEditingApiSource(null);
        }}
        onSaved={(saved, isNew) => {
          setSources((prev) =>
            isNew ? [saved, ...prev] : prev.map((s) => (s.id === saved.id ? saved : s))
          );
        }}
      />
    </AdminLayout>
  );
}
