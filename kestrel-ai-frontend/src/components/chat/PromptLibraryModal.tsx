import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  Check,
  Clock,
  Lock,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  Undo2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { PromptLibraryCategory, PromptScope, SavedPrompt } from '../../shared/types';
import { apiFetch } from '../../services/api';
import { MarkdownPromptEditor } from '../common/MarkdownPromptEditor';
import { MarkdownContent, stripMarkdownPreview } from './MarkdownContent';

const CATEGORIES: PromptLibraryCategory[] = [
  'Technical',
  'Research',
  'Data Summary',
  'Architecture',
  'Security & Compliance',
  'Operations',
  'General',
];

type LibraryFilter = 'all' | 'system' | 'mine' | 'favorites' | PromptLibraryCategory;

export function extractTemplateVariables(text: string): string[] {
  const found: string[] = [];
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (!found.includes(match[1])) {
      found.push(match[1]);
    }
  }
  return found;
}

export function interpolateTemplate(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_full, key: string) => {
    const val = values[key]?.trim();
    return val ? val : `{{${key}}}`;
  });
}

export function PromptLibraryModal({
  open,
  onClose,
  prompts,
  onPromptsChange,
  onInsertPrompt,
  currentDraftText,
}: {
  open: boolean;
  onClose: () => void;
  prompts: SavedPrompt[];
  onPromptsChange: (next: SavedPrompt[]) => void;
  onInsertPrompt: (promptText: string) => void;
  currentDraftText?: string;
}) {
  const { user, hasPermission } = useAuth();
  const isSystemAdmin = Boolean(user && (user.role === 'admin' || hasPermission('admin:prompts')));

  const [selectedFilter, setSelectedFilter] = useState<LibraryFilter>('all');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState<SavedPrompt | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PromptLibraryCategory>('Technical');
  const [promptText, setPromptText] = useState('');
  const [promptScope, setPromptScope] = useState<PromptScope>('user');
  const [isFavorite, setIsFavorite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fillingTemplate, setFillingTemplate] = useState<SavedPrompt | null>(null);
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const filterCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: prompts.length,
      system: prompts.filter((p) => p.scope === 'system').length,
      mine: prompts.filter((p) => p.scope === 'user').length,
      favorites: prompts.filter((p) => p.isFavorite).length,
    };
    for (const cat of CATEGORIES) {
      counts[cat] = prompts.filter((p) => p.category === cat).length;
    }
    return counts;
  }, [prompts]);

  const filteredPrompts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prompts.filter((p) => {
      if (selectedFilter === 'system' && p.scope !== 'system') return false;
      if (selectedFilter === 'mine' && p.scope !== 'user') return false;
      if (selectedFilter === 'favorites' && !p.isFavorite) return false;
      if (
        selectedFilter !== 'all' &&
        selectedFilter !== 'system' &&
        selectedFilter !== 'mine' &&
        selectedFilter !== 'favorites' &&
        p.category !== selectedFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.promptText.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [prompts, selectedFilter, search]);

  if (!open) return null;

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4500);
  };

  const canEditPrompt = (item: SavedPrompt): boolean => {
    if (item.scope === 'system') return isSystemAdmin;
    return Boolean(user && item.userId === user.id);
  };

  const canDeletePrompt = (item: SavedPrompt): boolean => {
    if (item.scope === 'system') return isSystemAdmin;
    return Boolean(user && item.userId === user.id);
  };

  const openCreateForm = (prefillText = '') => {
    setEditingPrompt(null);
    setTitle('');
    setCategory(
      selectedFilter !== 'all' &&
        selectedFilter !== 'system' &&
        selectedFilter !== 'mine' &&
        selectedFilter !== 'favorites'
        ? selectedFilter
        : 'Technical'
    );
    setPromptText(prefillText);
    setPromptScope(isSystemAdmin && selectedFilter === 'system' ? 'system' : 'user');
    setIsFavorite(false);
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (item: SavedPrompt) => {
    if (!canEditPrompt(item)) return;
    setEditingPrompt(item);
    setTitle(item.title);
    setCategory(item.category === 'Technical Analysis' ? 'Technical' : item.category);
    setPromptText(item.promptText);
    setPromptScope(item.scope);
    setIsFavorite(Boolean(item.isFavorite));
    setError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !promptText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      if (editingPrompt) {
        const res = await apiFetch<{ prompt: SavedPrompt }>(
          `/api/prompt-library/${editingPrompt.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ title, promptText, category, isFavorite }),
          }
        );
        onPromptsChange(prompts.map((p) => (p.id === editingPrompt.id ? res.prompt : p)));
        showNotice(
          res.prompt.scope === 'system'
            ? 'System prompt updated for all users.'
            : 'Private prompt saved.'
        );
      } else {
        const res = await apiFetch<{ prompt: SavedPrompt }>('/api/prompt-library', {
          method: 'POST',
          body: JSON.stringify({
            title,
            promptText,
            category,
            isFavorite,
            scope: isSystemAdmin ? promptScope : 'user',
          }),
        });
        onPromptsChange([res.prompt, ...prompts]);
        showNotice(
          res.prompt.scope === 'system'
            ? 'Published directly to the System Prompt Library.'
            : 'Saved to My Prompts. Submit an approval request when ready to share with everyone.'
        );
      }
      setFormOpen(false);
      setEditingPrompt(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save prompt.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFavorite = async (item: SavedPrompt) => {
    const nextFav = !item.isFavorite;
    onPromptsChange(prompts.map((p) => (p.id === item.id ? { ...p, isFavorite: nextFav } : p)));
    try {
      const res = await apiFetch<{ prompt: SavedPrompt }>(`/api/prompt-library/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isFavorite: nextFav }),
      });
      onPromptsChange(prompts.map((p) => (p.id === item.id ? res.prompt : p)));
    } catch {
      // Revert silently if offline
      onPromptsChange(prompts.map((p) => (p.id === item.id ? { ...p, isFavorite: !nextFav } : p)));
    }
  };

  const handleDelete = async (item: SavedPrompt) => {
    if (!canDeletePrompt(item)) return;
    setError(null);
    setActionBusyId(item.id);
    try {
      await apiFetch(`/api/prompt-library/${item.id}`, { method: 'DELETE' });
      onPromptsChange(prompts.filter((p) => p.id !== item.id));
      if (editingPrompt?.id === item.id) {
        setFormOpen(false);
        setEditingPrompt(null);
      }
      showNotice(item.scope === 'system' ? 'System prompt removed.' : 'Private prompt deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete prompt.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRequestApproval = async (item: SavedPrompt) => {
    setError(null);
    setActionBusyId(item.id);
    try {
      const res = await apiFetch<{ prompt: SavedPrompt }>(
        `/api/prompt-library/${item.id}/request-approval`,
        { method: 'POST' }
      );
      onPromptsChange(prompts.map((p) => (p.id === item.id ? res.prompt : p)));
      showNotice('Approval request sent to System Admins.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit approval request.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleWithdrawRequest = async (item: SavedPrompt) => {
    setError(null);
    setActionBusyId(item.id);
    try {
      const res = await apiFetch<{ prompt: SavedPrompt }>(
        `/api/prompt-library/${item.id}/withdraw-request`,
        { method: 'POST' }
      );
      onPromptsChange(prompts.map((p) => (p.id === item.id ? res.prompt : p)));
      showNotice('Approval request withdrawn. Prompt remains private.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to withdraw approval request.');
    } finally {
      setActionBusyId(null);
    }
  };

  const recordPromptUsage = async (item: SavedPrompt) => {
    try {
      const res = await apiFetch<{ prompt: SavedPrompt }>(`/api/prompt-library/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ incrementUsage: true }),
      });
      onPromptsChange(prompts.map((p) => (p.id === item.id ? res.prompt : p)));
    } catch {
      // Usage count update is non-blocking
    }
  };

  const handleUsePrompt = async (item: SavedPrompt) => {
    const vars = extractTemplateVariables(item.promptText);
    if (vars.length > 0) {
      const initial: Record<string, string> = {};
      vars.forEach((v) => {
        initial[v] = '';
      });
      setVariableValues(initial);
      setFillingTemplate(item);
      return;
    }

    onInsertPrompt(item.promptText);
    onClose();
    await recordPromptUsage(item);
  };

  const handleInsertFilledTemplate = async (useRaw = false) => {
    if (!fillingTemplate) return;
    const finalText = useRaw
      ? fillingTemplate.promptText
      : interpolateTemplate(fillingTemplate.promptText, variableValues);
    const target = fillingTemplate;
    setFillingTemplate(null);
    onInsertPrompt(finalText);
    onClose();
    await recordPromptUsage(target);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prompt-library-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/92 shadow-[0_24px_70px_-15px_rgba(15,23,42,0.35)] backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#0D1326]/95 dark:shadow-[0_28px_80px_-15px_rgba(0,0,0,0.8)]">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-6 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-xs">
              <BookMarked className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="prompt-library-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Prompt Library
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Use curated System Library prompts directly, or create private prompts and request admin approval to share them.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentDraftText && currentDraftText.trim().length > 0 && !formOpen && (
              <button
                type="button"
                onClick={() => openCreateForm(currentDraftText.trim())}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-cyan-400/30 dark:bg-cyan-500/15 dark:text-cyan-300"
              >
                <Plus className="h-3.5 w-3.5" />
                Save draft
              </button>
            )}
            <button
              type="button"
              onClick={() => (formOpen ? setFormOpen(false) : openCreateForm(''))}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110"
            >
              {formOpen ? (
                <>
                  <X className="h-3.5 w-3.5" />
                  Close editor
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  New prompt
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close prompt library"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body Split: Scope & Category Sidebar + Library Content */}
        <div className="grid min-h-0 flex-1 md:grid-cols-[225px_1fr]">
          <aside className="border-b border-slate-200/70 bg-slate-50/60 p-3 md:border-b-0 md:border-r dark:border-white/[0.08] dark:bg-white/[0.02]">
            <div className="flex gap-1.5 overflow-x-auto md:flex-col">
              {[
                { id: 'all' as const, label: 'All Visible' },
                { id: 'system' as const, label: 'System Library' },
                { id: 'mine' as const, label: 'My Prompts' },
                { id: 'favorites' as const, label: 'Favorites' },
              ].map((item) => {
                const active = selectedFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedFilter(item.id)}
                    className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                        : 'text-slate-600 hover:bg-white/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white'
                    }`}
                  >
                    <span className="truncate whitespace-nowrap">{item.label}</span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'text-white/90 dark:text-slate-900/80' : 'text-slate-400'
                      }`}
                    >
                      {filterCounts[item.id] ?? 0}
                    </span>
                  </button>
                );
              })}

              <div
                aria-hidden="true"
                className="my-1.5 hidden h-px bg-slate-200/75 md:block dark:bg-white/[0.08]"
              />
              <div className="hidden px-3 pb-1 text-[10.5px] font-semibold text-slate-400 md:block dark:text-slate-500">
                Categories
              </div>

              {CATEGORIES.map((cat) => {
                const active = selectedFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedFilter(cat)}
                    className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                        : 'text-slate-600 hover:bg-white/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white'
                    }`}
                  >
                    <span className="truncate whitespace-nowrap">{cat}</span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'text-white/90 dark:text-slate-900/80' : 'text-slate-400'
                      }`}
                    >
                      {filterCounts[cat] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Prompt List / Form */}
          <div className="flex min-h-0 flex-col overflow-y-auto p-5">
            {notice && (
              <div
                role="status"
                className="mb-3 rounded-xl border border-teal-300/70 bg-teal-50/90 px-3 py-2 text-xs font-medium text-teal-800 dark:border-teal-400/30 dark:bg-teal-500/15 dark:text-teal-200"
              >
                {notice}
              </div>
            )}

            {error && !formOpen && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {formOpen && (
              <form
                onSubmit={handleSave}
                className="mb-5 space-y-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/45 p-4 text-xs dark:border-cyan-400/25 dark:bg-cyan-500/[0.05]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {editingPrompt
                        ? editingPrompt.scope === 'system'
                          ? 'Edit system prompt'
                          : 'Edit private prompt'
                        : 'Create new prompt'}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {editingPrompt?.scope === 'system'
                        ? 'Changes update this template globally for all users.'
                        : isSystemAdmin && promptScope === 'system'
                          ? 'Publishing directly to the System Prompt Library (read-only for regular users).'
                          : 'Private to your account until a System Admin approves sharing it.'}
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={isFavorite}
                      onChange={(e) => setIsFavorite(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Pin to favorites</span>
                  </label>
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300">
                    {error}
                  </div>
                )}

                {!editingPrompt && isSystemAdmin && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 p-2 dark:border-white/10 dark:bg-[#10162B]/70">
                    <span className="px-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Visibility:
                    </span>
                    <button
                      type="button"
                      onClick={() => setPromptScope('user')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        promptScope === 'user'
                          ? 'bg-indigo-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <UserIcon className="h-3 w-3" />
                      My private prompt
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromptScope('system')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        promptScope === 'system'
                          ? 'bg-indigo-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      <ShieldCheck className="h-3 w-3" />
                      System Library (all users)
                    </button>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="lib-title"
                      className="block font-medium text-slate-700 dark:text-slate-300"
                    >
                      Prompt title
                    </label>
                    <input
                      id="lib-title"
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. API Latency & Error Budget Breakdown"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="lib-category"
                      className="block font-medium text-slate-700 dark:text-slate-300"
                    >
                      Category
                    </label>
                    <select
                      id="lib-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as PromptLibraryCategory)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-slate-100"
                    >
                      {CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="lib-text"
                    className="mb-1.5 block font-medium text-slate-700 dark:text-slate-300"
                  >
                    Prompt text (Markdown &amp; {'{{variable}}'} placeholders)
                  </label>
                  <MarkdownPromptEditor
                    id="lib-text"
                    rows={5}
                    required
                    value={promptText}
                    onChange={setPromptText}
                    defaultMode="split"
                    allowVariables
                    placeholder="e.g. ## Analysis Request&#10;Analyze **{{service_name}}** failure modes over `{{time_window}}` and list mitigations."
                    ariaLabel="Prompt text editor"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFormOpen(false);
                      setEditingPrompt(null);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || !title.trim() || !promptText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {saving
                      ? 'Saving…'
                      : editingPrompt
                        ? 'Save changes'
                        : isSystemAdmin && promptScope === 'system'
                          ? 'Publish to system library'
                          : 'Save private prompt'}
                  </button>
                </div>
              </form>
            )}

            {fillingTemplate && (
              <div className="mb-5 space-y-3 rounded-2xl border border-cyan-300/80 bg-cyan-50/45 p-4 text-xs dark:border-cyan-400/30 dark:bg-cyan-500/[0.06]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Fill template variables · {fillingTemplate.title}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Provide values for each placeholder below or insert the raw template.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFillingTemplate(null)}
                    aria-label="Close variable filler"
                    className="rounded-md p-1 text-slate-400 hover:bg-white/70 hover:text-slate-700 dark:hover:bg-white/[0.08]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {extractTemplateVariables(fillingTemplate.promptText).map((varName) => (
                    <div key={varName}>
                      <label
                        htmlFor={`tpl-var-${varName}`}
                        className="block font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300"
                      >
                        {varName}
                      </label>
                      <input
                        id={`tpl-var-${varName}`}
                        type="text"
                        value={variableValues[varName] || ''}
                        onChange={(e) =>
                          setVariableValues((prev) => ({ ...prev, [varName]: e.target.value }))
                        }
                        placeholder={`Enter ${varName.replace(/_/g, ' ')}…`}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-slate-100"
                      />
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-white/85 p-3 dark:border-white/10 dark:bg-[#10162B]/80">
                  <MarkdownContent
                    content={interpolateTemplate(fillingTemplate.promptText, variableValues)}
                    compact
                    highlightVariables
                  />
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void handleInsertFilledTemplate(true)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
                  >
                    Insert raw template
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInsertFilledTemplate(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 dark:bg-cyan-500 dark:text-slate-950"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Insert filled prompt
                  </button>
                </div>
              </div>
            )}

            {/* Quick Scope Tabs */}
            <div
              role="tablist"
              aria-label="Prompt library scope filter"
              className="mb-3 flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { id: 'all' as const, label: 'All Visible' },
                  { id: 'system' as const, label: 'System Library' },
                  { id: 'mine' as const, label: 'My Prompts' },
                  { id: 'favorites' as const, label: 'Favorites' },
                ] as const
              ).map((tab) => {
                const active = selectedFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedFilter(tab.id)}
                    className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white shadow-2xs dark:bg-cyan-500 dark:text-slate-950'
                        : 'border border-slate-200/80 bg-white/70 text-slate-600 hover:bg-white hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Search */}
            <div className="relative mb-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search system and personal prompts…"
                aria-label="Search prompt library"
                className="w-full rounded-xl border border-slate-200/90 bg-white/80 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100 dark:focus:border-cyan-400/60"
              />
            </div>

            {filteredPrompts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                {selectedFilter === 'mine' ? (
                  <>
                    You haven&apos;t created any private prompts yet. Click{' '}
                    <strong>New prompt</strong> to create one.
                  </>
                ) : (
                  <>
                    No prompts match this filter. Click <strong>New prompt</strong> to create one.
                  </>
                )}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {filteredPrompts.map((item) => {
                  const isSystem = item.scope === 'system';
                  const editable = canEditPrompt(item);
                  const deletable = canDeletePrompt(item);
                  const busy = actionBusyId === item.id;
                  const varCount = extractTemplateVariables(item.promptText).length;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white/75 p-4 text-xs shadow-2xs transition-all hover:border-indigo-300 dark:border-white/[0.09] dark:bg-white/[0.04] dark:hover:border-cyan-400/40"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-semibold text-indigo-600 dark:text-cyan-400">
                              {item.category}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            {isSystem ? (
                              <span
                                className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400"
                                title={
                                  isSystemAdmin
                                    ? 'System Prompt Library (global)'
                                    : 'System Prompt Library (read-only)'
                                }
                              >
                                {isSystemAdmin ? (
                                  <ShieldCheck className="h-3 w-3 text-indigo-500 dark:text-cyan-400" />
                                ) : (
                                  <Lock className="h-3 w-3 text-slate-400" />
                                )}
                                System
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 font-medium ${
                                  item.approvalStatus === 'pending'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : item.approvalStatus === 'rejected'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {item.approvalStatus === 'pending' ? (
                                  <>
                                    <Clock className="h-3 w-3" />
                                    Pending approval
                                  </>
                                ) : item.approvalStatus === 'rejected' ? (
                                  'Needs changes'
                                ) : (
                                  <>
                                    <UserIcon className="h-3 w-3" />
                                    Private
                                  </>
                                )}
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleToggleFavorite(item)}
                              aria-label={
                                item.isFavorite ? 'Remove from favorites' : 'Pin to favorites'
                              }
                              className={`rounded-md p-1 transition-colors ${
                                item.isFavorite
                                  ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-500/10'
                                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.06]'
                              }`}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`}
                              />
                            </button>
                            {editable && (
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                aria-label={`Edit ${item.title}`}
                                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.06] dark:hover:text-white"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {deletable && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDelete(item)}
                                aria-label={`Delete ${item.title}`}
                                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                          {item.title}
                        </h4>
                        <p className="mt-1.5 line-clamp-3 leading-relaxed text-slate-600 dark:text-slate-300">
                          {stripMarkdownPreview(item.promptText)}
                        </p>

                        {!isSystem && item.approvalStatus === 'rejected' && item.reviewNote && (
                          <div className="mt-2 rounded-lg border border-rose-200/80 bg-rose-50/70 px-2.5 py-1.5 text-[11px] text-rose-700 dark:border-rose-500/25 dark:bg-rose-950/35 dark:text-rose-300">
                            <span className="font-semibold">Admin note:</span> {item.reviewNote}
                          </div>
                        )}
                      </div>

                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 dark:border-white/[0.07]">
                        <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                          Used {item.usageCount}×
                          {varCount > 0 ? ` · ${varCount} var${varCount === 1 ? '' : 's'}` : ''}
                        </span>

                        <div className="flex items-center gap-2">
                          {!isSystem &&
                            (item.approvalStatus === 'private' ||
                              item.approvalStatus === 'rejected') && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRequestApproval(item)}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-2 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:border-cyan-400/30 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:bg-cyan-500/20"
                              >
                                <Send className="h-3 w-3" />
                                <span>
                                  {item.approvalStatus === 'rejected'
                                    ? 'Resubmit'
                                    : 'Request approval'}
                                </span>
                              </button>
                            )}

                          {!isSystem && item.approvalStatus === 'pending' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleWithdrawRequest(item)}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/[0.08]"
                            >
                              <Undo2 className="h-3 w-3" />
                              <span>Withdraw</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleUsePrompt(item)}
                            className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-indigo-600 transition-colors hover:text-indigo-700 dark:text-cyan-400 dark:hover:text-cyan-300"
                          >
                            <span>{varCount > 0 ? 'Fill & use' : 'Use'}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
