import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  AtSign,
  BookMarked,
  Check,
  ChevronDown,
  Clock,
  Database,
  Eye,
  FileText,
  ListChecks,
  ListPlus,
  Paperclip,
  PenLine,
  Play,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  DataSource,
  DataSourceDocument,
  QueuedQuestion,
  ResponseStyle,
  SavedPrompt,
  SuggestedPrompt,
} from '../../shared/types';
import {
  applyMarkdownFormat,
  MarkdownPromptToolbar,
} from '../common/MarkdownPromptEditor';
import { MarkdownContent } from './MarkdownContent';

const STYLE_OPTIONS: Array<{ value: ResponseStyle; label: string; hint: string }> = [
  { value: 'balanced', label: 'Balanced', hint: 'Structured overview' },
  { value: 'concise', label: 'Concise', hint: 'Brief executive bullets' },
  { value: 'technical', label: 'Technical', hint: 'Deep specs & code' },
];

type PopoverItem =
  | {
      kind: 'style';
      id: string;
      label: string;
      description: string;
      styleValue: ResponseStyle;
    }
  | {
      kind: 'prompt';
      id: string;
      label: string;
      description: string;
      promptText: string;
    }
  | {
      kind: 'source';
      id: string;
      label: string;
      description: string;
      sourceId: string;
      active: boolean;
    };

export function MessageComposer({
  inputText,
  onChangeText,
  attachedNote,
  onClearAttachedNote,
  onAttachFile,
  onSend,
  isStreaming,
  queuedQuestions = [],
  queuePaused = false,
  onRemoveQueued,
  onMoveQueuedUp,
  onClearQueue,
  onRunNextQueued,
  sources,
  selectedSourceIds,
  onEnsureSourceSelected,
  prompts,
  savedPrompts = [],
  onOpenPromptLibrary,
  onOpenPlaybooks,
  scopedDocuments = [],
  onClearDocumentScope,
  responseStyle,
  onChangeResponseStyle,
  composerRef,
}: {
  inputText: string;
  onChangeText: (value: string) => void;
  attachedNote: string | null;
  onClearAttachedNote: () => void;
  onAttachFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSend: (text: string) => void;
  isStreaming: boolean;
  queuedQuestions?: QueuedQuestion[];
  queuePaused?: boolean;
  onRemoveQueued?: (id: string) => void;
  onMoveQueuedUp?: (id: string) => void;
  onClearQueue?: () => void;
  onRunNextQueued?: () => void;
  sources: DataSource[];
  selectedSourceIds: string[];
  onEnsureSourceSelected: (sourceId: string) => void;
  prompts: SuggestedPrompt[];
  savedPrompts?: SavedPrompt[];
  onOpenPromptLibrary?: () => void;
  onOpenPlaybooks?: () => void;
  scopedDocuments?: DataSourceDocument[];
  onClearDocumentScope?: () => void;
  responseStyle: ResponseStyle;
  onChangeResponseStyle: (style: ResponseStyle) => void;
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const styleMenuRef = useRef<HTMLDivElement>(null);

  const [activePopoverIdx, setActivePopoverIdx] = useState(0);
  const [dismissedTrigger, setDismissedTrigger] = useState<string | null>(null);
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [markdownBarOpen, setMarkdownBarOpen] = useState(false);
  const [previewMarkdown, setPreviewMarkdown] = useState(false);

  // Auto-grow composer textarea smoothly as content wraps or spans lines
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 192);
    el.style.height = `${nextHeight}px`;
  }, [inputText, composerRef]);

  // Close inline style switcher on outside click or Escape
  useEffect(() => {
    if (!styleMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (styleMenuRef.current && !styleMenuRef.current.contains(e.target as Node)) {
        setStyleMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStyleMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [styleMenuOpen]);

  const triggerMatch = useMemo(() => {
    const slash = inputText.match(/(?:^|\s)\/([a-zA-Z0-9_-]*)$/);
    if (slash) {
      return { type: 'slash' as const, query: slash[1].toLowerCase(), raw: slash[0] };
    }
    const mention = inputText.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    if (mention) {
      return { type: 'mention' as const, query: mention[1].toLowerCase(), raw: mention[0] };
    }
    return null;
  }, [inputText]);

  useEffect(() => {
    setActivePopoverIdx(0);
    if (!triggerMatch) {
      setDismissedTrigger(null);
    }
  }, [triggerMatch?.type, triggerMatch?.query]);

  const popoverItems: PopoverItem[] = useMemo(() => {
    if (!triggerMatch || dismissedTrigger === `${triggerMatch.type}:${triggerMatch.query}`) {
      return [];
    }
    if (triggerMatch.type === 'slash') {
      const q = triggerMatch.query;
      const styleItems: PopoverItem[] = STYLE_OPTIONS.filter(
        (opt) => !q || opt.value.includes(q) || opt.label.toLowerCase().includes(q)
      ).map((opt) => ({
        kind: 'style',
        id: `style-${opt.value}`,
        label: `/${opt.value}`,
        description: `Set mode: ${opt.hint}`,
        styleValue: opt.value,
      }));

      const savedItems: PopoverItem[] = savedPrompts
        .filter(
          (p) =>
            !q ||
            p.title.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            p.promptText.toLowerCase().includes(q)
        )
        .slice(0, 4)
        .map((p) => ({
          kind: 'prompt',
          id: `saved-${p.id}`,
          label: p.title,
          description: `${p.category} · Library`,
          promptText: p.promptText,
        }));

      const promptItems: PopoverItem[] = prompts
        .filter(
          (p) =>
            !q ||
            p.title.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            p.promptText.toLowerCase().includes(q)
        )
        .slice(0, 4)
        .map((p) => ({
          kind: 'prompt',
          id: p.id,
          label: p.title,
          description: p.category,
          promptText: p.promptText,
        }));

      return [...styleItems, ...savedItems, ...promptItems];
    }

    const q = triggerMatch.query;
    return sources
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.type.toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((s) => ({
        kind: 'source',
        id: s.id,
        label: s.name,
        description: `${s.type} · ${s.documentCount} docs`,
        sourceId: s.id,
        active: selectedSourceIds.includes(s.id),
      }));
  }, [triggerMatch, dismissedTrigger, prompts, savedPrompts, sources, selectedSourceIds]);

  const applyPopoverItem = (item: PopoverItem) => {
    if (item.kind === 'style') {
      onChangeResponseStyle(item.styleValue);
      const stripped = inputText.replace(/(?:^|\s)\/[a-zA-Z0-9_-]*$/, '').trimStart();
      onChangeText(stripped);
    } else if (item.kind === 'prompt') {
      onChangeText(item.promptText);
    } else if (item.kind === 'source') {
      onEnsureSourceSelected(item.sourceId);
      const nextText = inputText.replace(/(?:^|\s)@[a-zA-Z0-9_-]*$/, (m) => {
        const leadingSpace = m.startsWith(' ') ? ' ' : '';
        return `${leadingSpace}${item.label}: `;
      });
      onChangeText(nextText);
    }
    composerRef.current?.focus({ preventScroll: true });
  };

  const handleSubmit = () => {
    if (!inputText.trim()) return;
    onSend(inputText);
  };

  return (
    <div className="relative z-10 shrink-0 px-4 pb-4 pt-2 sm:px-6">
      <div className="relative mx-auto w-full max-w-3xl">
        {/* Slash / Mention Command Popover */}
        <AnimatePresence>
          {popoverItems.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.14 }}
              role="listbox"
              aria-label={
                triggerMatch?.type === 'slash' ? 'Prompt and mode commands' : 'Data source mentions'
              }
              className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-2xl shadow-slate-900/15 ring-1 ring-slate-900/[0.04] dark:border-white/[0.14] dark:bg-[#10162B] dark:shadow-black/75"
            >
              <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span>
                  {triggerMatch?.type === 'slash'
                    ? 'Slash commands & prompt templates'
                    : 'Mention & activate data source'}
                </span>
                <span className="font-mono text-[10px]">↑↓ · Enter · Esc</span>
              </div>
              <ul className="max-h-56 overflow-y-auto">
                {popoverItems.map((item, idx) => {
                  const selected = idx === activePopoverIdx;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyPopoverItem(item);
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'bg-indigo-50/90 text-indigo-950 dark:bg-indigo-500/20 dark:text-white'
                            : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {item.kind === 'source' ? (
                            <Database className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                          )}
                          <span className="truncate font-medium">{item.label}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{item.description}</span>
                          {item.kind === 'source' && item.active && (
                            <Check className="h-3.5 w-3.5 text-teal-600 dark:text-cyan-400" />
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Queued Questions Panel */}
        <AnimatePresence>
          {queuedQuestions.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.16 }}
              aria-label="Queued follow-up questions"
              className="mb-2 overflow-hidden rounded-2xl border border-indigo-200/80 bg-white/80 shadow-[0_8px_24px_-8px_rgba(79,70,229,0.18)] backdrop-blur-2xl dark:border-cyan-400/25 dark:bg-[#10162B]/84 dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/65 px-3.5 py-2 text-[11px] dark:border-white/[0.08]">
                <div className="flex items-center gap-2 font-semibold text-indigo-700 dark:text-cyan-300">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-mono tabular-nums">
                    Queued ({queuedQuestions.length})
                  </span>
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    {isStreaming
                      ? '· Running one by one after current answer'
                      : queuePaused
                        ? '· Paused'
                        : '· Ready to run'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!isStreaming && onRunNextQueued && (
                    <button
                      type="button"
                      onClick={onRunNextQueued}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                    >
                      <Play className="h-3 w-3" />
                      Run next
                    </button>
                  )}
                  {onClearQueue && (
                    <button
                      type="button"
                      onClick={onClearQueue}
                      className="whitespace-nowrap font-medium text-slate-500 transition-colors hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>

              <ul className="max-h-36 divide-y divide-slate-200/55 overflow-y-auto dark:divide-white/[0.06]">
                {queuedQuestions.map((item, idx) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="inline-flex h-5 min-w-[22px] shrink-0 items-center justify-center rounded-md bg-indigo-50 px-1 font-mono text-[10px] font-semibold tabular-nums text-indigo-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                        #{idx + 1}
                      </span>
                      <span
                        title={item.prompt}
                        className="truncate text-slate-700 dark:text-slate-200"
                      >
                        {item.prompt}
                      </span>
                      {item.attachedNote && (
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          +file
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {idx > 0 && onMoveQueuedUp && (
                        <button
                          type="button"
                          onClick={() => onMoveQueuedUp(item.id)}
                          title="Move up in queue"
                          aria-label={`Move queued question ${idx + 1} up`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-800 dark:hover:bg-white/[0.08] dark:hover:text-white"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                      )}
                      {onRemoveQueued && (
                        <button
                          type="button"
                          onClick={() => onRemoveQueued(item.id)}
                          title="Remove from queue"
                          aria-label={`Remove queued question ${idx + 1}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Document-Level RAG Scope Banner */}
        {scopedDocuments.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/75 px-3 py-1.5 text-xs text-indigo-900 backdrop-blur-xl dark:border-cyan-400/25 dark:bg-cyan-500/12 dark:text-cyan-200"
          >
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
              <span className="truncate font-medium">
                Scoped to {scopedDocuments.length} file{scopedDocuments.length === 1 ? '' : 's'}:{' '}
                {scopedDocuments
                  .slice(0, 2)
                  .map((d) => d.fileName || d.title)
                  .join(', ')}
                {scopedDocuments.length > 2 ? ` +${scopedDocuments.length - 2} more` : ''}
              </span>
            </div>
            {onClearDocumentScope && (
              <button
                type="button"
                onClick={onClearDocumentScope}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-indigo-700 hover:text-indigo-900 dark:text-cyan-300 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                Clear scope
              </button>
            )}
          </motion.div>
        )}

        {/* Attached Context Note */}
        {attachedNote && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-2 flex items-center justify-between rounded-xl border border-white/75 bg-white/72 px-3 py-1.5 text-xs text-slate-700 shadow-sm backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#10162B]/75 dark:text-slate-200"
          >
            <span className="truncate font-mono">{attachedNote.split('\n')[0]}</span>
            <button
              type="button"
              onClick={onClearAttachedNote}
              className="ml-2 inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Remove
            </button>
          </motion.div>
        )}

        {/* Two-Tier Glassmorphic Command Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className={`group/composer relative overflow-visible rounded-[24px] border bg-white/78 shadow-[0_18px_48px_-14px_rgba(79,70,229,0.2),0_2px_10px_-2px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-2xl transition-all duration-200 dark:bg-[#0E1529]/78 dark:shadow-[0_20px_54px_-14px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.09)] ${
            isStreaming
              ? 'border-indigo-300/80 ring-2 ring-cyan-400/12 dark:border-cyan-400/40 dark:ring-cyan-400/10'
              : 'border-white/85 focus-within:border-indigo-400/75 focus-within:bg-white/92 focus-within:shadow-[0_22px_54px_-14px_rgba(79,70,229,0.28),inset_0_1px_0_rgba(255,255,255,1)] focus-within:ring-4 focus-within:ring-indigo-500/12 dark:border-white/[0.12] dark:focus-within:border-cyan-400/55 dark:focus-within:bg-[#111933]/90 dark:focus-within:ring-cyan-400/12'
          }`}
        >
          {/* Delicate Luminous Top Rim Accent */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-8 top-0 h-px rounded-full bg-gradient-to-r from-transparent via-indigo-500/70 to-transparent transition-opacity duration-300 dark:via-cyan-400/75 ${
              isStreaming
                ? 'opacity-100'
                : 'opacity-35 group-focus-within/composer:opacity-100'
            }`}
          />

          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.md,.json,.csv,.log"
            onChange={onAttachFile}
            className="sr-only"
            aria-label="Attach text context file"
          />

          {/* Optional Collapsible Markdown Formatting Bar */}
          <AnimatePresence initial={false}>
            {markdownBarOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden border-b border-slate-200/65 bg-slate-50/75 dark:border-white/[0.08] dark:bg-white/[0.03]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
                  <MarkdownPromptToolbar
                    textareaRef={composerRef}
                    value={inputText}
                    onChange={onChangeText}
                    compact
                    allowVariables
                    className={previewMarkdown ? 'pointer-events-none opacity-45' : ''}
                  />
                  <div className="inline-flex items-center rounded-lg border border-slate-200/80 bg-white p-0.5 dark:border-white/10 dark:bg-[#0D1326]">
                    <button
                      type="button"
                      onClick={() => setPreviewMarkdown(false)}
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                        !previewMarkdown
                          ? 'bg-indigo-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      <PenLine className="h-3 w-3" />
                      Write
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMarkdown(true)}
                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                        previewMarkdown
                          ? 'bg-indigo-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      Preview
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Tier 1: Full-Width Expressive Writing Canvas */}
          <div className="px-4 pb-2 pt-3.5 sm:px-5">
            <label htmlFor="chat-composer" className="sr-only">
              Ask Kestrel a question
            </label>
            {previewMarkdown && markdownBarOpen ? (
              <div className="max-h-48 min-h-[44px] overflow-y-auto py-0.5">
                {inputText.trim() ? (
                  <MarkdownContent content={inputText} compact highlightVariables />
                ) : (
                  <p className="text-[14px] italic text-slate-400 dark:text-slate-500">
                    Nothing to preview yet — switch to Write to draft your Markdown prompt.
                  </p>
                )}
              </div>
            ) : (
              <textarea
                id="chat-composer"
                ref={composerRef}
                rows={1}
                value={inputText}
                onChange={(e) => onChangeText(e.target.value)}
                onKeyDown={(e) => {
                  if (popoverItems.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setActivePopoverIdx((i) => (i + 1) % popoverItems.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setActivePopoverIdx((i) => (i - 1 + popoverItems.length) % popoverItems.length);
                      return;
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault();
                      const chosen = popoverItems[activePopoverIdx];
                      if (chosen) applyPopoverItem(chosen);
                      return;
                    }
                    if (e.key === 'Escape' && triggerMatch) {
                      e.preventDefault();
                      setDismissedTrigger(`${triggerMatch.type}:${triggerMatch.query}`);
                      return;
                    }
                  }

                  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && composerRef.current) {
                    const key = e.key.toLowerCase();
                    if (key === 'b' || key === 'i' || key === 'k') {
                      e.preventDefault();
                      const el = composerRef.current;
                      const action = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'link';
                      const { nextValue, nextSelectionStart, nextSelectionEnd } =
                        applyMarkdownFormat(el, inputText, action);
                      onChangeText(nextValue);
                      window.requestAnimationFrame(() => {
                        el.setSelectionRange(nextSelectionStart, nextSelectionEnd);
                      });
                      return;
                    }
                  }

                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    setPreviewMarkdown(false);
                    handleSubmit();
                  }
                }}
                placeholder={
                  isStreaming
                    ? 'Answer in progress — type your next question to queue it…'
                    : 'Ask anything across your workspace, type / for commands, or @ to scope a source…'
                }
                className="block max-h-48 min-h-[44px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400/95 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400/80"
              />
            )}
          </div>

          {/* Tier 2: Organized Studio Action Dock */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-200/60 px-2.5 py-2 sm:px-3 dark:border-white/[0.08]">
            {/* Left Tool Cluster */}
            <div className="flex min-w-0 items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach text document (.txt, .md, .json, .csv)"
                aria-label="Attach text document"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-200/55 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                <Paperclip className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setMarkdownBarOpen((open) => {
                    if (open) setPreviewMarkdown(false);
                    return !open;
                  });
                }}
                aria-pressed={markdownBarOpen}
                title="Toggle Markdown formatting toolbar"
                aria-label="Toggle Markdown formatting toolbar"
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                  markdownBarOpen
                    ? 'bg-indigo-100/90 text-indigo-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                    : 'text-slate-500 hover:bg-slate-200/55 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white'
                }`}
              >
                <Type className="h-4 w-4" />
              </button>

              {onOpenPromptLibrary && (
                <button
                  type="button"
                  onClick={onOpenPromptLibrary}
                  title="Open Prompt Library"
                  aria-label="Open Prompt Library"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-indigo-50/85 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 sm:px-2.5 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                >
                  <BookMarked className="h-3.5 w-3.5 shrink-0 text-indigo-500/90 dark:text-cyan-400/90" />
                  <span className="hidden sm:inline">Prompts</span>
                  {savedPrompts.length > 0 && (
                    <span className="hidden font-mono text-[10px] tabular-nums text-slate-400 md:inline dark:text-slate-500">
                      {savedPrompts.length}
                    </span>
                  )}
                </button>
              )}

              {onOpenPlaybooks && (
                <button
                  type="button"
                  onClick={onOpenPlaybooks}
                  title="Multi-step Research Playbooks"
                  aria-label="Open Research Playbooks"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-indigo-50/85 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 sm:px-2.5 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                >
                  <ListChecks className="h-3.5 w-3.5 shrink-0 text-violet-500/90 dark:text-violet-300/90" />
                  <span className="hidden sm:inline">Playbooks</span>
                </button>
              )}

              {/* Subtle Divider & Response Style Switcher */}
              <div
                aria-hidden="true"
                className="mx-1 hidden h-4 w-px bg-slate-200/80 md:block dark:bg-white/[0.1]"
              />

              <div ref={styleMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setStyleMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={styleMenuOpen}
                  aria-label={`Answer style: ${STYLE_OPTIONS.find((s) => s.value === responseStyle)?.label || 'Balanced'}`}
                  title="Switch answer style"
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/55 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 sm:px-2.5 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
                  <span className="hidden md:inline">
                    {STYLE_OPTIONS.find((s) => s.value === responseStyle)?.label || 'Balanced'}
                  </span>
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-65" />
                </button>

                <AnimatePresence>
                  {styleMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      role="menu"
                      aria-label="Select response style"
                      className="absolute bottom-full left-0 z-30 mb-2 w-52 overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-2xl shadow-slate-900/15 ring-1 ring-slate-900/[0.04] dark:border-white/[0.14] dark:bg-[#10162B] dark:shadow-black/75"
                    >
                      <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Response style
                      </div>
                      {STYLE_OPTIONS.map((opt) => {
                        const active = responseStyle === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => {
                              onChangeResponseStyle(opt.value);
                              setStyleMenuOpen(false);
                              composerRef.current?.focus({ preventScroll: true });
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              active
                                ? 'bg-indigo-50/90 text-indigo-950 dark:bg-cyan-500/15 dark:text-white'
                                : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                            }`}
                          >
                            <div>
                              <div className="text-xs font-semibold">{opt.label}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {opt.hint}
                              </div>
                            </div>
                            {active && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
                            )}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Right Primary Action */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="submit"
                disabled={!inputText.trim()}
                title={isStreaming ? 'Add question to queue' : 'Send message'}
                aria-label={isStreaming ? 'Add question to queue' : 'Send message'}
                className={`btn-sheen inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold text-white shadow-md transition-all active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-200/90 disabled:from-slate-200/90 disabled:to-slate-200/90 disabled:text-slate-400 disabled:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:disabled:from-white/[0.08] dark:disabled:to-white/[0.08] dark:disabled:text-slate-600 ${
                  isStreaming
                    ? 'bg-gradient-to-br from-indigo-600 to-cyan-600 shadow-cyan-500/25 hover:brightness-110'
                    : 'bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-600 shadow-indigo-600/25 hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500'
                }`}
              >
                {isStreaming ? (
                  <>
                    <ListPlus className="h-3.5 w-3.5 shrink-0" />
                    <span>Queue</span>
                  </>
                ) : (
                  <>
                    <span className="hidden sm:inline">Ask</span>
                    <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Interactive Quick-Trigger & Shortcut Strip */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const next =
                  inputText.length === 0 || inputText.endsWith(' ')
                    ? `${inputText}/`
                    : `${inputText} /`;
                onChangeText(next);
                composerRef.current?.focus({ preventScroll: true });
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap font-medium transition-colors hover:text-indigo-600 dark:hover:text-cyan-400"
            >
              <span className="font-mono text-indigo-600 dark:text-cyan-400">/</span>
              <span>Commands</span>
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <button
              type="button"
              onClick={() => {
                const next =
                  inputText.length === 0 || inputText.endsWith(' ')
                    ? `${inputText}@`
                    : `${inputText} @`;
                onChangeText(next);
                composerRef.current?.focus({ preventScroll: true });
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap font-medium transition-colors hover:text-indigo-600 dark:hover:text-cyan-400"
            >
              <AtSign className="h-3 w-3 text-indigo-600 dark:text-cyan-400" />
              <span>Mention source</span>
            </button>
          </div>
          <div className="hidden items-center gap-2 font-mono text-[10px] sm:flex">
            <span>{isStreaming ? '↵ Queue' : '↵ Send'}</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
            <span>⇧↵ New line</span>
            {inputText.trim().length > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                <span className="tabular-nums text-slate-400 dark:text-slate-500">
                  {inputText.trim().length} chars
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
