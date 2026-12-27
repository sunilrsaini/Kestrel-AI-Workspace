import React, { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  Check,
  Clock,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import type {
  PromptLibraryCategory,
  SavedPrompt,
  SuggestedPrompt,
} from '../../shared/types';
import {
  ConfirmDialog,
  Drawer,
  EmptyState,
  ErrorState,
  formatRelativeTime,
  LoadingSkeleton,
  PageHeader,
  StatusIndicator,
} from '../common/UIStates';
import { MarkdownPromptEditor } from '../common/MarkdownPromptEditor';
import { MarkdownContent, stripMarkdownPreview } from '../chat/MarkdownContent';
import { AdminLayout } from './AdminLayout';

type AdminPromptTab = 'library' | 'requests' | 'starters';

const LIBRARY_CATEGORIES: PromptLibraryCategory[] = [
  'Technical',
  'Research',
  'Data Summary',
  'Architecture',
  'Security & Compliance',
  'Operations',
  'General',
];

export function AdminPromptsPage() {
  const [activeTab, setActiveTab] = useState<AdminPromptTab>('library');

  // Starter cards (SuggestedPrompt)
  const [prompts, setPrompts] = useState<SuggestedPrompt[]>([]);
  // Two-tier Prompt Library (System + Pending Approval Requests)
  const [systemPrompts, setSystemPrompts] = useState<SavedPrompt[]>([]);
  const [approvalRequests, setApprovalRequests] = useState<SavedPrompt[]>([]);
  const [reviewedRequests, setReviewedRequests] = useState<SavedPrompt[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [enabledFilter, setEnabledFilter] = useState('all');

  // Starter Card editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState<SuggestedPrompt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SuggestedPrompt | null>(null);
  const [title, setTitle] = useState('');
  const [promptText, setPromptText] = useState('');
  const [category, setCategory] = useState<SuggestedPrompt['category']>('Architecture');
  const [visibility, setVisibility] = useState<SuggestedPrompt['visibility']>('all');
  const [enabled, setEnabled] = useState(true);
  const [displayOrder, setDisplayOrder] = useState(1);
  const [saving, setSaving] = useState(false);

  // System Prompt Library editor state
  const [sysEditorOpen, setSysEditorOpen] = useState(false);
  const [editingSysPrompt, setEditingSysPrompt] = useState<SavedPrompt | null>(null);
  const [deleteSysTarget, setDeleteSysTarget] = useState<SavedPrompt | null>(null);
  const [sysTitle, setSysTitle] = useState('');
  const [sysText, setSysText] = useState('');
  const [sysCategory, setSysCategory] = useState<PromptLibraryCategory>('Technical');
  const [sysSaving, setSysSaving] = useState(false);

  // Review state
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setSaveNotice(msg);
    window.setTimeout(() => setSaveNotice((curr) => (curr === msg ? null : curr)), 4500);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [starterRes, libRes] = await Promise.all([
        apiFetch<{ prompts: SuggestedPrompt[] }>('/api/admin/prompts'),
        apiFetch<{
          systemPrompts: SavedPrompt[];
          approvalRequests: SavedPrompt[];
          reviewedRequests: SavedPrompt[];
        }>('/api/admin/prompt-library'),
      ]);
      setPrompts(starterRes.prompts);
      setSystemPrompts(libRes.systemPrompts);
      setApprovalRequests(libRes.approvalRequests);
      setReviewedRequests(libRes.reviewedRequests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load prompt management data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // --- Starter Card handlers ---
  const openCreateStarter = () => {
    setEditingPrompt(null);
    setTitle('');
    setPromptText('');
    setCategory('Product');
    setVisibility('all');
    setEnabled(true);
    setDisplayOrder(prompts.length + 1);
    setEditorOpen(true);
  };

  const openEditStarter = (p: SuggestedPrompt) => {
    setEditingPrompt(p);
    setTitle(p.title);
    setPromptText(p.promptText);
    setCategory(p.category);
    setVisibility(p.visibility);
    setEnabled(p.enabled);
    setDisplayOrder(p.displayOrder);
    setEditorOpen(true);
  };

  const handleSaveStarter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !promptText.trim()) return;
    setSaving(true);
    try {
      if (editingPrompt) {
        await apiFetch(`/api/admin/prompts/${editingPrompt.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title,
            promptText,
            category,
            visibility,
            enabled,
            displayOrder,
          }),
        });
      } else {
        await apiFetch('/api/admin/prompts', {
          method: 'POST',
          body: JSON.stringify({
            title,
            promptText,
            category,
            visibility,
            enabled,
            displayOrder,
          }),
        });
      }
      setEditorOpen(false);
      showNotice('Starter card saved and synced to the chat empty state.');
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (p: SuggestedPrompt) => {
    const res = await apiFetch<{ prompt: SuggestedPrompt }>(`/api/admin/prompts/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled: !p.enabled }),
    });
    setPrompts((prev) => prev.map((item) => (item.id === p.id ? res.prompt : item)));
  };

  // --- System Prompt Library handlers ---
  const openCreateSys = () => {
    setEditingSysPrompt(null);
    setSysTitle('');
    setSysText('');
    setSysCategory('Technical');
    setSysEditorOpen(true);
  };

  const openEditSys = (p: SavedPrompt) => {
    setEditingSysPrompt(p);
    setSysTitle(p.title);
    setSysText(p.promptText);
    setSysCategory(p.category === 'Technical Analysis' ? 'Technical' : p.category);
    setSysEditorOpen(true);
  };

  const handleSaveSys = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sysTitle.trim() || !sysText.trim()) return;
    setSysSaving(true);
    setError(null);
    try {
      if (editingSysPrompt) {
        await apiFetch(`/api/admin/prompt-library/${editingSysPrompt.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: sysTitle,
            promptText: sysText,
            category: sysCategory,
          }),
        });
        showNotice('System prompt updated for all workspace users.');
      } else {
        await apiFetch('/api/admin/prompt-library', {
          method: 'POST',
          body: JSON.stringify({
            title: sysTitle,
            promptText: sysText,
            category: sysCategory,
          }),
        });
        showNotice('New prompt published to the global System Prompt Library.');
      }
      setSysEditorOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save system prompt.');
    } finally {
      setSysSaving(false);
    }
  };

  const handleReviewRequest = async (reqItem: SavedPrompt, decision: 'approve' | 'reject') => {
    setReviewingId(reqItem.id);
    setError(null);
    try {
      await apiFetch(`/api/admin/prompt-library/${reqItem.id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNote: reviewNotes[reqItem.id] || '',
        }),
      });
      setReviewNotes((prev) => {
        const next = { ...prev };
        delete next[reqItem.id];
        return next;
      });
      showNotice(
        decision === 'approve'
          ? `"${reqItem.title}" approved and added to the System Prompt Library.`
          : `"${reqItem.title}" returned to ${reqItem.createdByName || 'creator'} for updates.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit review decision.');
    } finally {
      setReviewingId(null);
    }
  };

  const filteredSystemPrompts = systemPrompts.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.promptText.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q);
    const matchesCat = categoryFilter === 'all' || p.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const filteredStarters = prompts.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.promptText.toLowerCase().includes(q);
    const matchesCat = categoryFilter === 'all' || p.category === categoryFilter;
    const matchesEnabled =
      enabledFilter === 'all' || (enabledFilter === 'enabled' ? p.enabled : !p.enabled);
    return matchesSearch && matchesCat && matchesEnabled;
  });

  return (
    <AdminLayout>
      <PageHeader
        title="Prompts & Library"
        description="Manage global System Library prompts (read-only for users), review user approval requests, and configure chat starter cards."
        actions={
          activeTab === 'starters' ? (
            <button
              type="button"
              onClick={openCreateStarter}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
            >
              <Plus className="h-4 w-4" />
              Create starter card
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateSys}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
            >
              <Plus className="h-4 w-4" />
              Add system prompt
            </button>
          )
        }
      />

      {/* Section Tabs */}
      <div
        role="tablist"
        aria-label="Prompt administration sections"
        className="flex flex-wrap items-center gap-2 border-b border-slate-200/75 pb-3 dark:border-white/[0.09]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'library'}
          onClick={() => {
            setActiveTab('library');
            setCategoryFilter('all');
          }}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'library'
              ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
              : 'border border-white/75 bg-white/60 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>System Prompt Library</span>
          <span className="font-mono text-[10.5px] tabular-nums opacity-80">
            {systemPrompts.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'requests'}
          onClick={() => setActiveTab('requests')}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'requests'
              ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
              : 'border border-white/75 bg-white/60 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>Approval Requests</span>
          <span
            className={`font-mono text-[10.5px] tabular-nums ${
              approvalRequests.length > 0 && activeTab !== 'requests'
                ? 'rounded-md bg-amber-500/20 px-1.5 py-0.5 text-amber-700 dark:text-amber-300'
                : 'opacity-80'
            }`}
          >
            {approvalRequests.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'starters'}
          onClick={() => {
            setActiveTab('starters');
            setCategoryFilter('all');
          }}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'starters'
              ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
              : 'border border-white/75 bg-white/60 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]'
          }`}
        >
          <BookMarked className="h-3.5 w-3.5" />
          <span>Starter Cards</span>
          <span className="font-mono text-[10.5px] tabular-nums opacity-80">{prompts.length}</span>
        </button>
      </div>

      {saveNotice && (
        <div
          role="status"
          className="rounded-2xl border border-cyan-400/40 bg-cyan-500/10 px-4 py-3 text-xs font-medium text-cyan-800 backdrop-blur-xl dark:border-cyan-400/30 dark:bg-cyan-500/15 dark:text-cyan-200"
        >
          {saveNotice}
        </div>
      )}

      {error && (
        <ErrorState message={error} onRetry={loadAll} />
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : activeTab === 'library' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search system library prompts…"
                aria-label="Search system library prompts"
                className="w-full rounded-xl border border-white/75 bg-white/60 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-100 dark:focus:border-cyan-400/60"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter system prompts by category"
              className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200"
            >
              <option value="all">All categories</option>
              {LIBRARY_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {filteredSystemPrompts.length === 0 ? (
            <EmptyState
              title="No system prompts found"
              description="Add a prompt to make it globally available and read-only for all workspace users."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3 font-medium">Prompt</th>
                      <th className="px-5 py-3 font-medium">Category</th>
                      <th className="px-5 py-3 font-medium">Author</th>
                      <th className="px-5 py-3 font-medium">Usage</th>
                      <th className="px-5 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                    {filteredSystemPrompts.map((p) => (
                      <tr
                        key={p.id}
                        className="transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]"
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.title}
                          </div>
                          <div className="mt-0.5 max-w-lg truncate text-slate-500 dark:text-slate-400">
                            {stripMarkdownPreview(p.promptText)}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                          {p.category}
                        </td>
                        <td className="px-5 py-3 text-slate-600 dark:text-slate-400">
                          {p.createdByName || 'System Admin'}
                        </td>
                        <td className="px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {p.usageCount}×
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditSys(p)}
                              aria-label={`Edit ${p.title}`}
                              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteSysTarget(p)}
                              aria-label={`Delete ${p.title}`}
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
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
      ) : activeTab === 'requests' ? (
        <div className="space-y-5">
          {approvalRequests.length === 0 ? (
            <EmptyState
              title="No pending approval requests"
              description="When users submit private prompts to share with everyone, they appear here for review."
            />
          ) : (
            <div className="space-y-4">
              {approvalRequests.map((reqItem) => {
                const busy = reviewingId === reqItem.id;
                return (
                  <div
                    key={reqItem.id}
                    className="rounded-2xl border border-amber-300/60 bg-white/75 p-5 shadow-sm backdrop-blur-2xl dark:border-amber-400/25 dark:bg-[#10162B]/70"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-indigo-600 dark:text-cyan-400">
                            {reqItem.category}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span className="font-medium text-amber-700 dark:text-amber-300">
                            Pending approval
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Submitted by{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {reqItem.createdByName || 'Workspace User'}
                            </strong>{' '}
                            {reqItem.requestedAt ? formatRelativeTime(reqItem.requestedAt) : ''}
                          </span>
                        </div>
                        <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                          {reqItem.title}
                        </h3>
                      </div>
                    </div>

                    <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/75 p-3.5 dark:border-white/[0.08] dark:bg-[#0B1022]/80">
                      <MarkdownContent content={reqItem.promptText} compact highlightVariables />
                    </div>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <label
                          htmlFor={`review-note-${reqItem.id}`}
                          className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                        >
                          Review note (optional, visible to creator if rejected)
                        </label>
                        <input
                          id={`review-note-${reqItem.id}`}
                          type="text"
                          value={reviewNotes[reqItem.id] || ''}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({
                              ...prev,
                              [reqItem.id]: e.target.value,
                            }))
                          }
                          placeholder="e.g. Approved for team-wide use, or please clarify {{time_window}}…"
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#0D1326] dark:text-slate-100"
                        />
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewRequest(reqItem, 'reject')}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewRequest(reqItem, 'approve')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve &amp; publish
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {reviewedRequests.length > 0 && (
            <div className="pt-2">
              <h4 className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                Recent review history
              </h4>
              <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/60 backdrop-blur-2xl dark:border-white/[0.09] dark:bg-[#10162B]/55">
                <div className="divide-y divide-white/45 dark:divide-white/[0.06]">
                  {reviewedRequests.slice(0, 6).map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          by {item.createdByName || 'Workspace User'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusIndicator
                          variant={item.scope === 'system' ? 'success' : 'error'}
                          label={item.scope === 'system' ? 'Approved' : 'Rejected'}
                        />
                        <span className="text-[11px] text-slate-400">
                          {item.reviewedAt ? formatRelativeTime(item.reviewedAt) : ''}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search starter card titles or text…"
                aria-label="Search suggested prompts"
                className="w-full rounded-xl border border-white/75 bg-white/60 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-100 dark:focus:border-cyan-400/60"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200"
            >
              <option value="all">All categories</option>
              <option value="Architecture">Architecture</option>
              <option value="Security">Security</option>
              <option value="Analytics">Analytics</option>
              <option value="Product">Product</option>
            </select>
            <select
              value={enabledFilter}
              onChange={(e) => setEnabledFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200"
            >
              <option value="all">All states</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>

          {filteredStarters.length === 0 ? (
            <EmptyState
              title="No starter cards found"
              description="Create a starter prompt or clear your active filters."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3 font-medium">Order</th>
                      <th className="px-5 py-3 font-medium">Prompt</th>
                      <th className="px-5 py-3 font-medium">Category</th>
                      <th className="px-5 py-3 font-medium">Visibility</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                    {filteredStarters.map((p) => (
                      <tr
                        key={p.id}
                        className="transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]"
                      >
                        <td className="px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {p.displayOrder}
                        </td>
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.title}
                          </div>
                          <div className="mt-0.5 max-w-md truncate text-slate-500 dark:text-slate-400">
                            {stripMarkdownPreview(p.promptText)}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-slate-700 dark:text-slate-300">
                          {p.category}
                        </td>
                        <td className="px-5 py-3 capitalize text-slate-600 dark:text-slate-400">
                          {p.visibility}
                        </td>
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => toggleEnabled(p)}
                            className="rounded-lg px-1 py-0.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                          >
                            <StatusIndicator
                              variant={p.enabled ? 'success' : 'neutral'}
                              label={p.enabled ? 'Enabled' : 'Disabled'}
                            />
                          </button>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditStarter(p)}
                              aria-label={`Edit ${p.title}`}
                              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              aria-label={`Delete ${p.title}`}
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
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

      {/* System Prompt Library Create/Edit Drawer */}
      <Drawer
        open={sysEditorOpen}
        onClose={() => setSysEditorOpen(false)}
        title={editingSysPrompt ? 'Edit system prompt' : 'Add system prompt'}
        subtitle="Global library prompt visible to all users. Only System Admins can edit or delete it."
      >
        <form onSubmit={handleSaveSys} className="space-y-4">
          <div>
            <label
              htmlFor="sys-prm-title"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Prompt title
            </label>
            <input
              id="sys-prm-title"
              type="text"
              required
              value={sysTitle}
              onChange={(e) => setSysTitle(e.target.value)}
              placeholder="e.g. Architecture Review Checklist"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>

          <div>
            <label
              htmlFor="sys-prm-cat"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Category
            </label>
            <select
              id="sys-prm-cat"
              value={sysCategory}
              onChange={(e) => setSysCategory(e.target.value as PromptLibraryCategory)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            >
              {LIBRARY_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sys-prm-text"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Prompt text (Markdown &amp; {'{{variable}}'} placeholders)
            </label>
            <MarkdownPromptEditor
              id="sys-prm-text"
              rows={7}
              required
              value={sysText}
              onChange={setSysText}
              defaultMode="write"
              allowVariables
              placeholder="Write a structured Markdown prompt template for all users…"
              ariaLabel="System prompt text editor"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSysEditorOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sysSaving || !sysTitle.trim() || !sysText.trim()}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {sysSaving
                ? 'Saving…'
                : editingSysPrompt
                  ? 'Save changes'
                  : 'Publish to system library'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Starter Card Editor + Live Empty-State Preview Drawer */}
      <Drawer
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingPrompt ? 'Edit starter card' : 'Create starter card'}
        subtitle="Preview how this prompt card renders in the user chat empty state."
      >
        <form onSubmit={handleSaveStarter} className="space-y-4">
          <div>
            <label
              htmlFor="prm-title"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Card title
            </label>
            <input
              id="prm-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Security incident escalation steps"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>

          <div>
            <label
              htmlFor="prm-text"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Prompt text (Markdown supported, inserted into user composer)
            </label>
            <MarkdownPromptEditor
              id="prm-text"
              rows={5}
              required
              value={promptText}
              onChange={setPromptText}
              defaultMode="write"
              allowVariables
              placeholder="Write the exact Markdown question this starter card populates…"
              ariaLabel="Suggested prompt text editor"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="prm-cat"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Category
              </label>
              <select
                id="prm-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as SuggestedPrompt['category'])}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="Architecture">Architecture</option>
                <option value="Security">Security</option>
                <option value="Analytics">Analytics</option>
                <option value="Product">Product</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="prm-vis"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Visibility
              </label>
              <select
                id="prm-vis"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as SuggestedPrompt['visibility'])}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="all">All users</option>
                <option value="engineering">Engineering</option>
                <option value="analysts">Analysts &amp; admins</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="prm-order"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Order
              </label>
              <input
                id="prm-order"
                type="number"
                min={1}
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value) || 1)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs tabular-nums focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Show in chat empty state
          </label>

          {/* Live Chat Empty-State Card Preview */}
          <div className="border-t border-slate-200/80 pt-4 dark:border-white/[0.08]">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Chat empty-state preview
            </div>
            <div className="mt-2 rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
              <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                {category}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {title.trim() || 'Prompt card title'}
              </div>
              <div className="mt-1.5">
                {promptText.trim() ? (
                  <MarkdownContent content={promptText} compact highlightVariables />
                ) : (
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Starter prompt text appears here when selected by a user.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save starter card'}
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleteSysTarget)}
        title="Delete system prompt"
        description={`Remove "${deleteSysTarget?.title || ''}" from the global System Prompt Library for all users?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteSysTarget(null)}
        onConfirm={async () => {
          if (deleteSysTarget) {
            await apiFetch(`/api/admin/prompt-library/${deleteSysTarget.id}`, {
              method: 'DELETE',
            });
            setDeleteSysTarget(null);
            showNotice('System prompt deleted.');
            await loadAll();
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete starter card"
        description={`Remove "${deleteTarget?.title || ''}" from the chat workspace?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await apiFetch(`/api/admin/prompts/${deleteTarget.id}`, { method: 'DELETE' });
            setDeleteTarget(null);
            await loadAll();
          }
        }}
      />
    </AdminLayout>
  );
}
