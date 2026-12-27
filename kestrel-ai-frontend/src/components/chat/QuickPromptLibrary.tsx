import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  ChevronDown,
  ChevronUp,
  Play,
  Search,
  Settings2,
  Star,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../services/api';
import type { PromptLibraryCategory, SavedPrompt } from '../../shared/types';
import { extractTemplateVariables, interpolateTemplate } from './PromptLibraryModal';
import { MarkdownContent, stripMarkdownPreview } from './MarkdownContent';

const STORAGE_KEY = 'kestrel_quick_prompt_library_open';
const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function QuickPromptLibrary({
  prompts,
  onPromptsChange,
  onInsertPrompt,
  onRunPrompt,
  onOpenManageModal,
  isStreaming = false,
}: {
  prompts: SavedPrompt[];
  onPromptsChange: (next: SavedPrompt[]) => void;
  onInsertPrompt: (text: string) => void;
  onRunPrompt: (text: string) => void;
  onOpenManageModal: () => void;
  isStreaming?: boolean;
}) {
  const [expanded, setExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [selectedFilter, setSelectedFilter] = useState<
    'all' | 'system' | 'mine' | 'favorites' | PromptLibraryCategory
  >('all');
  const [search, setSearch] = useState('');
  const [fillingTemplate, setFillingTemplate] = useState<SavedPrompt | null>(null);
  const [fillingAction, setFillingAction] = useState<'insert' | 'run'>('insert');
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});

  const toggleExpanded = () => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      if (!next) {
        setFillingTemplate(null);
      }
      return next;
    });
  };

  const categories = useMemo(() => {
    const present = new Set<PromptLibraryCategory>();
    for (const p of prompts) {
      present.add(p.category === 'Technical Analysis' ? 'Technical' : p.category);
    }
    return Array.from(present);
  }, [prompts]);

  const favoriteCount = useMemo(() => prompts.filter((p) => p.isFavorite).length, [prompts]);

  const quickPicks = useMemo(() => {
    return [...prompts]
      .sort((a, b) => {
        if (Boolean(b.isFavorite) !== Boolean(a.isFavorite)) {
          return b.isFavorite ? 1 : -1;
        }
        return (b.usageCount || 0) - (a.usageCount || 0);
      })
      .slice(0, 3);
  }, [prompts]);

  const filteredPrompts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prompts
      .filter((p) => {
        const normalizedCategory = p.category === 'Technical Analysis' ? 'Technical' : p.category;
        if (selectedFilter === 'system' && p.scope !== 'system') return false;
        if (selectedFilter === 'mine' && p.scope !== 'user') return false;
        if (selectedFilter === 'favorites' && !p.isFavorite) return false;
        if (
          selectedFilter !== 'all' &&
          selectedFilter !== 'system' &&
          selectedFilter !== 'mine' &&
          selectedFilter !== 'favorites' &&
          normalizedCategory !== selectedFilter
        ) {
          return false;
        }
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          p.promptText.toLowerCase().includes(q) ||
          normalizedCategory.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (Boolean(b.isFavorite) !== Boolean(a.isFavorite)) {
          return b.isFavorite ? 1 : -1;
        }
        return (b.usageCount || 0) - (a.usageCount || 0);
      });
  }, [prompts, selectedFilter, search]);

  const recordUsage = async (item: SavedPrompt) => {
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

  const handleToggleFavorite = async (item: SavedPrompt) => {
    const nextFav = !item.isFavorite;
    const optimistic = prompts.map((p) => (p.id === item.id ? { ...p, isFavorite: nextFav } : p));
    onPromptsChange(optimistic);
    try {
      const res = await apiFetch<{ prompt: SavedPrompt }>(`/api/prompt-library/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isFavorite: nextFav }),
      });
      onPromptsChange(prompts.map((p) => (p.id === item.id ? res.prompt : p)));
    } catch {
      onPromptsChange(prompts);
    }
  };

  const handleSelectTemplate = (item: SavedPrompt, action: 'insert' | 'run') => {
    const vars = extractTemplateVariables(item.promptText);
    if (vars.length > 0) {
      const initial: Record<string, string> = {};
      vars.forEach((v) => {
        initial[v] = '';
      });
      setVariableValues(initial);
      setFillingAction(action);
      setFillingTemplate(item);
      if (!expanded) {
        setExpanded(true);
        try {
          window.localStorage.setItem(STORAGE_KEY, 'true');
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }

    void recordUsage(item);
    if (action === 'run' && !isStreaming) {
      onRunPrompt(item.promptText);
    } else {
      onInsertPrompt(item.promptText);
    }
  };

  const handleConfirmVariables = (e: React.FormEvent, useRaw = false) => {
    e.preventDefault();
    if (!fillingTemplate) return;
    const finalText = useRaw
      ? fillingTemplate.promptText
      : interpolateTemplate(fillingTemplate.promptText, variableValues);
    const targetItem = fillingTemplate;
    const action = fillingAction;
    setFillingTemplate(null);
    void recordUsage(targetItem);
    if (action === 'run' && !isStreaming) {
      onRunPrompt(finalText);
    } else {
      onInsertPrompt(finalText);
    }
  };

  if (prompts.length === 0) return null;

  const activeVars = fillingTemplate ? extractTemplateVariables(fillingTemplate.promptText) : [];

  return (
    <section
      aria-label="Quick Prompt Library"
      className="relative z-20 mx-auto w-full max-w-3xl shrink-0 px-4 pb-2 sm:px-6"
    >
      <div className="overflow-hidden rounded-2xl border border-white/80 bg-white/68 shadow-[0_10px_28px_-14px_rgba(67,56,202,0.18),inset_0_1px_0_rgba(255,255,255,0.92)] backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#0E142B]/72 dark:shadow-[0_12px_30px_-14px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.06)]">
        {/* Compact Collapsible Header Strip */}
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={toggleExpanded}
              aria-expanded={expanded}
              aria-controls="quick-prompt-library-panel"
              className="group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-indigo-500/8 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:bg-white/[0.06]"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
              <span className="font-display text-xs font-semibold text-slate-900 dark:text-white">
                Quick Prompts
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-white/20">
                ·
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {prompts.length}
              </span>
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-500 transition-transform dark:text-slate-400" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-slate-500 transition-transform dark:text-slate-400" />
              )}
            </button>

            {/* Quick-pick enterprise templates when collapsed */}
            {!expanded && (
              <div className="hidden min-w-0 flex-1 items-center gap-1.5 overflow-x-auto sm:flex">
                {quickPicks.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTemplate(item, 'insert')}
                    title={item.promptText}
                    className="inline-flex max-w-[200px] shrink-0 items-center gap-1.5 truncate whitespace-nowrap rounded-lg border border-slate-200/80 bg-white/75 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-all hover:border-indigo-400/70 hover:bg-indigo-50/70 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-white/[0.09] dark:bg-white/[0.04] dark:text-slate-200 dark:hover:border-cyan-400/45 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                  >
                    {item.isFavorite && (
                      <Star className="h-2.5 w-2.5 shrink-0 fill-amber-400 text-amber-400" />
                    )}
                    <span className="truncate">{item.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenManageModal}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100/80 hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:bg-white/[0.07] dark:hover:text-cyan-300"
          >
            <Settings2 className="h-3 w-3 shrink-0" />
            <span>Manage</span>
          </button>
        </div>

        {/* Expandable Panel */}
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              id="quick-prompt-library-panel"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className="overflow-hidden border-t border-slate-200/70 dark:border-white/[0.08]"
            >
              {fillingTemplate ? (
                <form
                  onSubmit={(e) => handleConfirmVariables(e, false)}
                  className="space-y-3 p-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-white">
                        Fill template variables · {fillingTemplate.title}
                      </h4>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Customize placeholders below or insert the template as-is.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFillingTemplate(null)}
                      aria-label="Cancel variable fill"
                      className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.08] dark:hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {activeVars.map((varName) => (
                      <div key={varName}>
                        <label
                          htmlFor={`quick-var-${varName}`}
                          className="block font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          {`{{${varName}}}`}
                        </label>
                        <input
                          id={`quick-var-${varName}`}
                          type="text"
                          value={variableValues[varName] || ''}
                          onChange={(e) =>
                            setVariableValues((prev) => ({ ...prev, [varName]: e.target.value }))
                          }
                          placeholder={`Enter ${varName.replace(/_/g, ' ')}`}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/[0.12] dark:bg-[#0B1022] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg border border-slate-200/80 bg-white/85 p-2.5 dark:border-white/[0.08] dark:bg-[#0B1022]/80">
                    <MarkdownContent
                      content={interpolateTemplate(fillingTemplate.promptText, variableValues)}
                      compact
                      highlightVariables
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/70 pt-2.5 dark:border-white/[0.08]">
                    <button
                      type="button"
                      onClick={(e) => handleConfirmVariables(e, true)}
                      className="whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                    >
                      Insert raw
                    </button>
                    <button
                      type="submit"
                      disabled={fillingAction === 'run' && isStreaming}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-xs transition-all hover:brightness-110 disabled:opacity-50"
                    >
                      {fillingAction === 'run' ? (
                        <>
                          <Play className="h-3 w-3" />
                          <span>Run template</span>
                        </>
                      ) : (
                        <>
                          <span>Insert into composer</span>
                          <ArrowRight className="h-3 w-3" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-3">
                  {/* Search & Category Filter Toolbar */}
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative sm:w-56">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filter templates…"
                        aria-label="Filter enterprise prompt templates"
                        className="w-full rounded-lg border border-slate-200/90 bg-white/90 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/[0.1] dark:bg-[#0B1022]/90 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                      />
                    </div>

                    <div
                      role="tablist"
                      aria-label="Template categories"
                      className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedFilter === 'all'}
                        onClick={() => setSelectedFilter('all')}
                        className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selectedFilter === 'all'
                            ? 'bg-indigo-600 text-white dark:bg-cyan-500/25 dark:text-cyan-200'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                        }`}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedFilter === 'system'}
                        onClick={() => setSelectedFilter('system')}
                        className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selectedFilter === 'system'
                            ? 'bg-indigo-600 text-white dark:bg-cyan-500/25 dark:text-cyan-200'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                        }`}
                      >
                        System
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedFilter === 'mine'}
                        onClick={() => setSelectedFilter('mine')}
                        className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selectedFilter === 'mine'
                            ? 'bg-indigo-600 text-white dark:bg-cyan-500/25 dark:text-cyan-200'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                        }`}
                      >
                        Mine
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedFilter === 'favorites'}
                        onClick={() => setSelectedFilter('favorites')}
                        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selectedFilter === 'favorites'
                            ? 'bg-indigo-600 text-white dark:bg-cyan-500/25 dark:text-cyan-200'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                        }`}
                      >
                        <Star className="h-2.5 w-2.5" />
                        <span>Favorites</span>
                        <span className="font-mono tabular-nums opacity-75">{favoriteCount}</span>
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          role="tab"
                          aria-selected={selectedFilter === cat}
                          onClick={() => setSelectedFilter(cat)}
                          className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            selectedFilter === cat
                              ? 'bg-indigo-600 text-white dark:bg-cyan-500/25 dark:text-cyan-200'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Scrollable Template Grid */}
                  {filteredPrompts.length === 0 ? (
                    <div className="mt-3 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200/90 py-6 text-center dark:border-white/[0.1]">
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        No enterprise templates match this filter.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setSelectedFilter('all');
                        }}
                        className="mt-1.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 grid max-h-[250px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                      {filteredPrompts.map((item) => {
                        const vars = extractTemplateVariables(item.promptText);
                        const normalizedCategory =
                          item.category === 'Technical Analysis' ? 'Technical' : item.category;

                        return (
                          <div
                            key={item.id}
                            className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white/80 p-3 transition-all hover:border-indigo-300/85 hover:shadow-xs dark:border-white/[0.09] dark:bg-[#111831]/75 dark:hover:border-cyan-400/35"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h4 className="truncate font-display text-xs font-semibold text-slate-900 dark:text-white">
                                    {item.title}
                                  </h4>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span className="font-medium text-indigo-600 dark:text-cyan-400">
                                      {item.scope === 'system' ? 'System' : 'Private'}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{normalizedCategory}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {item.usageCount} {item.usageCount === 1 ? 'use' : 'uses'}
                                    </span>
                                    {vars.length > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono text-indigo-600 dark:text-cyan-400">
                                          {vars.length} {vars.length === 1 ? 'var' : 'vars'}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleFavorite(item)}
                                  aria-label={
                                    item.isFavorite
                                      ? `Remove ${item.title} from favorites`
                                      : `Add ${item.title} to favorites`
                                  }
                                  className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-white/[0.08]"
                                >
                                  <Star
                                    className={`h-3.5 w-3.5 ${
                                      item.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                                    }`}
                                  />
                                </button>
                              </div>
                              <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                                {stripMarkdownPreview(item.promptText)}
                              </p>
                            </div>

                            <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t border-slate-100 pt-2 dark:border-white/[0.07]">
                              <button
                                type="button"
                                onClick={() => handleSelectTemplate(item, 'insert')}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-200 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                              >
                                <span>Insert</span>
                              </button>
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => handleSelectTemplate(item, 'run')}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-indigo-600/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-600 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-45 dark:bg-cyan-500/15 dark:text-cyan-300 dark:hover:bg-cyan-500 dark:hover:text-slate-950"
                              >
                                <Play className="h-2.5 w-2.5" />
                                <span>Run</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
