import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Database,
  FileText,
  FolderTree,
  GitBranch,
  Globe,
  HardDrive,
  Network,
  Search,
  X,
} from 'lucide-react';
import type {
  Citation,
  DataSource,
  DataSourceDocument,
  DataSourceType,
} from '../../shared/types';
import { Drawer, StatusIndicator, formatRelativeTime } from '../common/UIStates';
import { SourceExplorer } from './SourceExplorer';

export function SourceTypeIcon({ type }: { type: DataSourceType }) {
  switch (type) {
    case 'github':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
          <GitBranch className="h-3.5 w-3.5" />
        </span>
      );
    case 'gdrive':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-cyan-500/12 text-cyan-700 dark:bg-cyan-500/20 dark:text-cyan-300">
          <HardDrive className="h-3.5 w-3.5" />
        </span>
      );
    case 'api':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
          <Globe className="h-3.5 w-3.5" />
        </span>
      );
    case 'confluence':
    case 'notion':
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-500/12 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
          <BookOpen className="h-3.5 w-3.5" />
        </span>
      );
    default:
      return (
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
          <Database className="h-3.5 w-3.5" />
        </span>
      );
  }
}

export function LeftSourceSidebar({
  sources,
  selectedSourceIds,
  onToggleSource,
  onSelectAll,
  onClearAll,
  onInspectSourceFiles,
  onOpenGraph,
  collapsed,
  mobileOpen,
  onCloseMobile,
}: {
  sources: DataSource[];
  selectedSourceIds: string[];
  onToggleSource: (id: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
  onInspectSourceFiles?: (source: DataSource) => void;
  onOpenGraph?: () => void;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const filteredSources = sources.filter((s) => {
    const matchesSearch =
      !search.trim() ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.description.toLowerCase().includes(search.toLowerCase());
    const matchesType = typeFilter === 'all' || s.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const totalDocs = sources.reduce((sum, s) => sum + s.documentCount, 0);
  const selectedDocs = sources
    .filter((s) => selectedSourceIds.includes(s.id))
    .reduce((sum, s) => sum + s.documentCount, 0);
  const coveragePct = totalDocs > 0 ? Math.round((selectedDocs / totalDocs) * 100) : 0;

  const panelContent = (
    <div className="flex h-full flex-col bg-white/54 backdrop-blur-2xl dark:bg-[#0B1022]/60">
      <div className="border-b border-white/60 px-3.5 py-3 dark:border-white/[0.09]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-xs font-semibold text-slate-900 dark:text-white">
              Data Sources
            </h2>
            <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {selectedSourceIds.length} of {sources.length} active
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenGraph && (
              <button
                type="button"
                onClick={onOpenGraph}
                title="Open relationship graph"
                aria-label="Open data source relationship graph"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/75 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-cyan-400"
              >
                <Network className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={selectedSourceIds.length === sources.length ? onClearAll : onSelectAll}
              className="text-[11px] font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400 dark:hover:text-cyan-300"
            >
              {selectedSourceIds.length === sources.length ? 'Clear' : 'Select all'}
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close data sources"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white/60 lg:hidden dark:text-slate-400 dark:hover:bg-white/[0.08]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {totalDocs > 0 && (
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
              <span>Scope coverage</span>
              <span>
                {selectedDocs}/{totalDocs} docs ({coveragePct}%)
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/75 dark:bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 transition-all duration-300"
                style={{ width: `${coveragePct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 border-b border-white/55 p-3 dark:border-white/[0.08]">
        <label htmlFor="left-source-search" className="sr-only">
          Filter data sources
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="left-source-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter sources…"
            className="w-full rounded-xl border border-white/75 bg-white/55 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 backdrop-blur-md transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-100 dark:focus:border-cyan-400/60 dark:focus:bg-[#111730]/85"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by source type"
          className="w-full rounded-xl border border-white/75 bg-white/55 px-2.5 py-1.5 text-xs text-slate-700 backdrop-blur-md transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-200 dark:focus:border-cyan-400/60 dark:focus:bg-[#111730]"
        >
          <option value="all">All repository types</option>
          <option value="api">Live API Connector</option>
          <option value="confluence">Confluence</option>
          <option value="notion">Notion</option>
          <option value="gdrive">Google Drive</option>
          <option value="github">GitHub</option>
          <option value="s3">S3 Bucket</option>
        </select>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {filteredSources.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No data sources match your filter.
          </p>
        ) : (
          filteredSources.map((src) => {
            const checked = selectedSourceIds.includes(src.id);
            return (
              <label
                key={src.id}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 backdrop-blur-md transition-all ${
                  checked
                    ? 'border-indigo-500/55 bg-gradient-to-br from-indigo-500/12 via-violet-500/8 to-cyan-500/10 shadow-[0_6px_18px_-8px_rgba(79,70,229,0.28)] dark:border-cyan-400/45 dark:from-indigo-500/20 dark:via-violet-500/14 dark:to-cyan-500/15'
                    : 'border-white/75 bg-white/55 hover:border-indigo-300/60 hover:bg-white/78 dark:border-white/[0.09] dark:bg-white/[0.04] dark:hover:border-white/[0.16] dark:hover:bg-white/[0.08]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleSource(src.id)}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                    checked
                      ? 'border-indigo-600 bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-2xs'
                      : 'border-slate-300/90 bg-white/80 dark:border-slate-600 dark:bg-white/[0.06]'
                  }`}
                >
                  {checked && <Check className="h-3 w-3" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <SourceTypeIcon type={src.type} />
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {src.name}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                    {src.description}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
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
                            ? 'Live API'
                            : 'Synced'
                          : src.status === 'error'
                            ? 'Error'
                            : 'Syncing'
                      }
                    />
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {src.type === 'api' ? 'No embeddings' : `${src.documentCount} docs`}
                      </span>
                      {onInspectSourceFiles && src.type !== 'api' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onInspectSourceFiles(src);
                          }}
                          title={`Browse folder & file tree in ${src.name}`}
                          aria-label={`Browse files in ${src.name}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 transition-colors hover:bg-indigo-50 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-300"
                        >
                          <FolderTree className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <>
      {!collapsed && (
        <aside
          aria-label="Data sources"
          className="hidden h-full min-h-0 w-72 shrink-0 overflow-hidden border-r border-white/60 lg:block dark:border-white/[0.09]"
        >
          {panelContent}
        </aside>
      )}

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-start lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Data sources"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-72 border-r border-white/65 bg-white/75 shadow-2xl backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#0B1022]/82">
            {panelContent}
          </div>
        </div>
      )}
    </>
  );
}

export function SourceDrawer({
  open,
  onClose,
  sources,
  selectedSourceIds,
  onApply,
  inspectedCitation,
  onClearInspection,
  browsingSourceId,
  onChangeBrowsingSource,
  onAskAboutFile,
  onScopeSelection,
}: {
  open: boolean;
  onClose: () => void;
  sources: DataSource[];
  selectedSourceIds: string[];
  onApply: (ids: string[]) => void;
  inspectedCitation: Citation | null;
  onClearInspection: () => void;
  browsingSourceId?: string | null;
  onChangeBrowsingSource?: (sourceId: string | null) => void;
  onAskAboutFile?: (source: DataSource, doc: DataSourceDocument) => void;
  onScopeSelection?: (source: DataSource, docs: DataSourceDocument[]) => void;
}) {
  const [stagedIds, setStagedIds] = useState<string[]>(selectedSourceIds);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [localBrowseId, setLocalBrowseId] = useState<string | null>(null);

  const activeBrowseId =
    browsingSourceId !== undefined ? browsingSourceId : localBrowseId;
  const setBrowseId = (id: string | null) => {
    setLocalBrowseId(id);
    onChangeBrowsingSource?.(id);
  };

  useEffect(() => {
    if (open) {
      setStagedIds(selectedSourceIds);
    }
  }, [open, selectedSourceIds]);

  const toggleId = (id: string) => {
    setStagedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const filteredSources = sources.filter((s) => {
    const matchesSearch =
      !search.trim() ||
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      s.description.toLowerCase().includes(search.toLowerCase());
    const matchesType = typeFilter === 'all' || s.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const inspectedSource = inspectedCitation
    ? sources.find((s) => s.id === inspectedCitation.sourceId)
    : null;

  const browsingSource =
    !inspectedCitation && activeBrowseId
      ? sources.find((s) => s.id === activeBrowseId) || null
      : null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      side="left"
      widthClass="max-w-xl"
      title={
        inspectedCitation
          ? 'Citation & Source Context'
          : browsingSource
            ? browsingSource.name
            : 'Data Sources'
      }
      subtitle={
        inspectedCitation
          ? `${inspectedCitation.sourceName} · ${inspectedCitation.section}`
          : browsingSource
            ? `Source Explorer · ${browsingSource.documents.length} indexed files (${browsingSource.documentCount} total docs)`
            : `${stagedIds.length} of ${sources.length} sources staged for the current question`
      }
      footer={
        inspectedCitation ? (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onClearInspection}
              className="text-xs font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400"
            >
              Browse all sources
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
            >
              Done
            </button>
          </div>
        ) : browsingSource ? (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setBrowseId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All data sources
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
              {stagedIds.length} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/75 bg-white/60 px-3.5 py-2 text-xs font-medium text-slate-700 backdrop-blur-md transition-colors hover:bg-white/85 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/[0.1]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onApply(stagedIds);
                  onClose();
                }}
                className="rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
              >
                Apply selection
              </button>
            </div>
          </div>
        )
      }
    >
      {inspectedCitation ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-white/75 bg-white/60 p-4 shadow-xs backdrop-blur-xl dark:border-white/[0.1] dark:bg-white/[0.05]">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {inspectedCitation.citationType === 'api' ? (
                <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
              )}
              <span>{inspectedCitation.sourceName}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">
                {inspectedCitation.citationType === 'api'
                  ? 'Live API'
                  : inspectedCitation.sourceType}
              </span>
            </div>
            <h3 className="mt-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
              {inspectedCitation.documentTitle}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {inspectedCitation.section}
            </p>
            {inspectedCitation.citationType === 'api' ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                  {typeof inspectedCitation.httpStatus === 'number' && (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      HTTP {inspectedCitation.httpStatus}
                    </span>
                  )}
                  {typeof inspectedCitation.latencyMs === 'number' && (
                    <span>Latency: {inspectedCitation.latencyMs} ms</span>
                  )}
                  {inspectedCitation.fetchedAt && (
                    <span>Fetched: {formatRelativeTime(inspectedCitation.fetchedAt)}</span>
                  )}
                </div>
                <pre className="max-h-80 overflow-auto rounded-xl border border-slate-200/80 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-200 dark:border-white/10">
                  {inspectedCitation.excerpt}
                </pre>
              </div>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {inspectedCitation.excerpt}
              </p>
            )}
          </div>

          {inspectedSource && inspectedSource.type !== 'api' && (
            <div className="space-y-3 border-t border-white/60 pt-4 dark:border-white/[0.09]">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Source Explorer
                </h4>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  Synced {formatRelativeTime(inspectedSource.lastSyncAt)}
                </span>
              </div>
              <SourceExplorer
                source={inspectedSource}
                onAskAboutFile={onAskAboutFile}
                onScopeSelection={onScopeSelection}
              />
            </div>
          )}
        </div>
      ) : browsingSource ? (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {browsingSource.description}
          </p>
          <SourceExplorer
            source={browsingSource}
            onAskAboutFile={onAskAboutFile}
            onScopeSelection={onScopeSelection}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Active data sources ground AI responses in verified internal documentation and produce
            clickable citations. Click <strong>Browse files</strong> on any source to explore its
            folder and file structure.
          </p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter sources…"
                aria-label="Filter data sources"
                className="w-full rounded-xl border border-white/75 bg-white/55 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 backdrop-blur-md transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-100 dark:focus:border-cyan-400/60"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by source type"
              className="rounded-xl border border-white/75 bg-white/55 px-2.5 py-1.5 text-xs text-slate-700 backdrop-blur-md transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-200 dark:focus:border-cyan-400/60 dark:focus:bg-[#111730]"
            >
              <option value="all">All types</option>
              <option value="api">Live API Connector</option>
              <option value="confluence">Confluence</option>
              <option value="notion">Notion</option>
              <option value="gdrive">Google Drive</option>
              <option value="github">GitHub</option>
              <option value="s3">S3 Bucket</option>
            </select>
          </div>

          <div className="space-y-2">
            {filteredSources.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No data sources match your filter.
              </p>
            ) : (
              filteredSources.map((src) => {
                const checked = stagedIds.includes(src.id);
                return (
                  <label
                    key={src.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 backdrop-blur-md transition-all ${
                      checked
                        ? 'border-indigo-500/55 bg-gradient-to-br from-indigo-500/12 via-violet-500/8 to-cyan-500/10 shadow-[0_6px_18px_-8px_rgba(79,70,229,0.28)] dark:border-cyan-400/45 dark:from-indigo-500/20 dark:via-violet-500/14 dark:to-cyan-500/15'
                        : 'border-white/75 bg-white/55 hover:border-indigo-300/60 hover:bg-white/78 dark:border-white/[0.09] dark:bg-white/[0.04] dark:hover:border-white/[0.16] dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(src.id)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        checked
                          ? 'border-indigo-600 bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-2xs'
                          : 'border-slate-300/90 bg-white/80 dark:border-slate-600 dark:bg-white/[0.06]'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <SourceTypeIcon type={src.type} />
                          <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                            {src.name}
                          </span>
                        </div>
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
                                ? 'Live API'
                                : 'Synced'
                              : src.status === 'error'
                                ? 'Sync error'
                                : 'Syncing'
                          }
                        />
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {src.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-2">
                          <span className="capitalize">{src.scope}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {src.type === 'api'
                              ? `${src.apiConfig?.method || 'GET'} · Live`
                              : `${src.documentCount} docs`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {src.type === 'api'
                              ? 'No embeddings'
                              : `Synced ${formatRelativeTime(src.lastSyncAt)}`}
                          </span>
                        </div>
                        {src.type !== 'api' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setBrowseId(src.id);
                            }}
                            className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                          >
                            <FolderTree className="h-3.5 w-3.5" />
                            Browse files ({src.documents.length})
                          </button>
                        )}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
