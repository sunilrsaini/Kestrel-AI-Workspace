import { useMemo, useState } from 'react';
import {
  Check,
  FileDown,
  FileText,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation, RecentSearchEntry } from '../../shared/types';
import { ConfirmDialog, LoadingSkeleton } from '../common/UIStates';
import { RecentSearchesSidebar } from './RecentSearchesSidebar';

function getTimeBucket(iso: string): 'Today' | 'Previous 7 Days' | 'Older' {
  const diffDays = (Date.now() - new Date(iso).getTime()) / 86_400_000;
  if (diffDays < 1) return 'Today';
  if (diffDays < 7) return 'Previous 7 Days';
  return 'Older';
}

export function ConversationHistory({
  conversations,
  activeId,
  loading,
  onSelect,
  onNewChat,
  onRename,
  onTogglePin,
  onDelete,
  onExportConversation,
  recentSearches = [],
  onInsertRecentSearch,
  onRunRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  mobileOpen,
  onCloseMobile,
  collapsed,
}: {
  conversations: Conversation[];
  activeId?: string;
  loading: boolean;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (id: string, newTitle: string) => Promise<void>;
  onTogglePin: (id: string, nextPinned: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onExportConversation?: (conv: Conversation, format: 'pdf' | 'markdown') => void;
  recentSearches?: RecentSearchEntry[];
  onInsertRecentSearch?: (query: string) => void;
  onRunRecentSearch?: (query: string) => void;
  onRemoveRecentSearch?: (id: string) => void;
  onClearRecentSearches?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed: boolean;
}) {
  const [search, setSearch] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, search]);

  const grouped = useMemo(() => {
    const groups: Record<'Pinned' | 'Today' | 'Previous 7 Days' | 'Older', Conversation[]> = {
      Pinned: [],
      Today: [],
      'Previous 7 Days': [],
      Older: [],
    };
    for (const conv of filtered) {
      if (conv.pinned) {
        groups.Pinned.push(conv);
      } else {
        groups[getTimeBucket(conv.updatedAt)].push(conv);
      }
    }
    return groups;
  }, [filtered]);

  const submitRename = async (id: string) => {
    if (editingTitle.trim()) {
      await onRename(id, editingTitle.trim());
    }
    setEditingId(null);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white/52 backdrop-blur-2xl dark:bg-[#0C1021]/58">
      <div className="flex items-center justify-between gap-2 border-b border-white/60 p-3 dark:border-white/[0.09]">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="btn-sheen flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-3 py-2.5 text-xs font-semibold text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500"
        >
          <Plus className="h-4 w-4" />
          New chat
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close conversation history"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-white/60 lg:hidden dark:text-slate-400 dark:hover:bg-white/[0.08]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-white/55 p-3 dark:border-white/[0.08]">
        <label htmlFor="conversation-search" className="sr-only">
          Search conversations and recent queries
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="conversation-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats & recent queries…"
            className="w-full rounded-xl border border-white/75 bg-white/55 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 backdrop-blur-md transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-100 dark:focus:border-cyan-400/60 dark:focus:bg-[#111730]/85"
          />
        </div>
      </div>

      {onInsertRecentSearch && onRunRecentSearch && onRemoveRecentSearch && onClearRecentSearches && (
        <RecentSearchesSidebar
          entries={recentSearches}
          filterQuery={search}
          onInsertQuery={(q) => {
            onInsertRecentSearch(q);
            onCloseMobile();
          }}
          onRunQuery={(q) => {
            onRunRecentSearch(q);
            onCloseMobile();
          }}
          onOpenConversation={(convId) => {
            if (conversations.some((c) => c.id === convId)) {
              onSelect(convId);
              onCloseMobile();
            }
          }}
          onRemoveEntry={onRemoveRecentSearch}
          onClearAll={onClearRecentSearches}
        />
      )}

      <div className="flex-1 overflow-y-auto px-2 pb-4 pt-2">
        {loading ? (
          <div className="px-2 pt-2">
            <LoadingSkeleton rows={4} />
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <MessageSquare className="mx-auto mb-2 h-5 w-5 text-slate-300 dark:text-slate-600" />
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              No conversations yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Start a new chat or choose a suggested prompt.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              No matching conversations
            </p>
            <button
              type="button"
              onClick={() => setSearch('')}
              className="mt-2 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Clear search
            </button>
          </div>
        ) : (
          (['Pinned', 'Today', 'Previous 7 Days', 'Older'] as const).map((bucket) => {
            const items = grouped[bucket];
            if (items.length === 0) return null;
            return (
              <div key={bucket} className="mt-3 first:mt-0">
                <h2 className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {bucket === 'Pinned' && <Pin className="h-3 w-3 text-indigo-500 dark:text-cyan-400" />}
                  {bucket}
                </h2>
                <ul className="space-y-0.5">
                  {items.map((conv) => {
                    const isActive = conv.id === activeId;
                    const isEditing = editingId === conv.id;
                    return (
                      <li key={conv.id} className="group relative">
                        {isEditing ? (
                          <div className="flex items-center gap-1 rounded-xl border border-indigo-500/70 bg-white/85 px-2 py-1 backdrop-blur-md dark:border-cyan-400/60 dark:bg-[#111730]/90">
                            <input
                              type="text"
                              autoFocus
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') submitRename(conv.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              aria-label="Conversation title"
                              className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 focus:outline-none dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => submitRename(conv.id)}
                              aria-label="Save title"
                              className="rounded p-1 text-cyan-600 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-cyan-950/60"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div
                            className={`flex items-center justify-between rounded-xl border transition-all ${
                              isActive
                                ? 'border-indigo-400/35 bg-gradient-to-r from-indigo-500/14 via-violet-500/10 to-cyan-500/12 text-indigo-950 shadow-2xs dark:border-cyan-400/35 dark:from-indigo-500/22 dark:via-violet-500/16 dark:to-cyan-500/15 dark:text-white'
                                : 'border-transparent text-slate-700 hover:border-white/60 hover:bg-white/45 dark:text-slate-300 dark:hover:border-white/[0.08] dark:hover:bg-white/[0.05]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelect(conv.id);
                                onCloseMobile();
                              }}
                              className="min-w-0 flex-1 rounded-xl px-2.5 py-2 text-left text-xs font-medium truncate focus-visible:outline-2 focus-visible:outline-indigo-600"
                            >
                              {conv.title}
                            </button>
                            <button
                              type="button"
                              aria-label={`Conversation actions for ${conv.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setMenuOpenId((prev) => (prev === conv.id ? null : conv.id));
                              }}
                              className={`mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-opacity hover:bg-white/70 hover:text-slate-700 focus-visible:opacity-100 dark:hover:bg-white/10 dark:hover:text-slate-200 ${
                                isActive || menuOpenId === conv.id
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {menuOpenId === conv.id && (
                          <div className="absolute right-2 top-8 z-30 w-40 rounded-xl border border-slate-200/90 bg-white p-1 shadow-xl shadow-slate-900/12 ring-1 ring-slate-900/[0.04] dark:border-white/[0.14] dark:bg-[#10152B] dark:shadow-black/75">
                            <button
                              type="button"
                              onClick={async () => {
                                setMenuOpenId(null);
                                await onTogglePin(conv.id, !conv.pinned);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                            >
                              {conv.pinned ? (
                                <>
                                  <PinOff className="h-3.5 w-3.5" />
                                  Unpin chat
                                </>
                              ) : (
                                <>
                                  <Pin className="h-3.5 w-3.5" />
                                  Pin chat
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(conv.id);
                                setEditingTitle(conv.title);
                                setMenuOpenId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Rename
                            </button>
                            {onExportConversation && conv.messages.length > 0 && (
                              <>
                                <div className="my-1 border-t border-slate-200/70 dark:border-white/[0.08]" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuOpenId(null);
                                    onExportConversation(conv, 'pdf');
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                                >
                                  <FileDown className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
                                  Export PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuOpenId(null);
                                    onExportConversation(conv, 'markdown');
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                                >
                                  <FileText className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                                  Export Markdown
                                </button>
                                <div className="my-1 border-t border-slate-200/70 dark:border-white/[0.08]" />
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTarget(conv);
                                setMenuOpenId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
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
          aria-label="Conversation history"
          className="hidden h-full min-h-0 w-72 shrink-0 overflow-hidden border-l border-white/60 lg:block dark:border-white/[0.09]"
        >
          {sidebarContent}
        </aside>
      )}

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Conversation history"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-72 border-l border-white/65 bg-white/75 shadow-2xl backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#0B1022]/82">
            {sidebarContent}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete conversation"
        description={`Remove "${deleteTarget?.title || ''}" permanently from your conversation history?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await onDelete(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />
    </>
  );
}
