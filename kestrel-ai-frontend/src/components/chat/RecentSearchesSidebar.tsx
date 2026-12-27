import { useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquare,
  Trash2,
  X,
} from 'lucide-react';
import type { RecentSearchEntry } from '../../shared/types';
import { formatRelativeTime } from '../common/UIStates';

export function RecentSearchesSidebar({
  entries,
  filterQuery = '',
  onInsertQuery,
  onRunQuery,
  onOpenConversation,
  onRemoveEntry,
  onClearAll,
}: {
  entries: RecentSearchEntry[];
  filterQuery?: string;
  onInsertQuery: (query: string) => void;
  onRunQuery: (query: string) => void;
  onOpenConversation?: (conversationId: string) => void;
  onRemoveEntry: (id: string) => void;
  onClearAll: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);

  const normalizedFilter = filterQuery.trim().toLowerCase();
  const filteredEntries = normalizedFilter
    ? entries.filter((e) => e.query.toLowerCase().includes(normalizedFilter))
    : entries;

  const visibleEntries = showAll ? filteredEntries : filteredEntries.slice(0, 4);

  return (
    <section
      aria-label="Recent searches"
      className="border-b border-white/60 px-3 py-2.5 dark:border-white/[0.08]"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex min-w-0 items-center gap-1.5 text-left text-[11px] font-semibold text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:text-white"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <Clock className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
          <span className="truncate">Recent Searches</span>
          <span className="font-mono text-[10px] font-medium tabular-nums text-slate-400 dark:text-slate-500">
            {filteredEntries.length}
          </span>
        </button>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            aria-label="Clear recent searches"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {expanded && (
        <div className="mt-2">
          {filteredEntries.length === 0 ? (
            <p className="px-1 py-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {entries.length === 0
                ? 'Your latest queries will appear here for one-click reuse.'
                : 'No recent queries match this filter.'}
            </p>
          ) : (
            <>
              <ul className="space-y-1">
                {visibleEntries.map((entry) => (
                  <li
                    key={entry.id}
                    className="group flex items-start gap-1 rounded-xl border border-transparent px-2 py-1.5 transition-colors hover:border-white/70 hover:bg-white/60 dark:hover:border-white/[0.08] dark:hover:bg-white/[0.05]"
                  >
                    <button
                      type="button"
                      onClick={() => onInsertQuery(entry.query)}
                      title={`Insert into composer: ${entry.query}`}
                      className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-indigo-600"
                    >
                      <p className="line-clamp-2 text-xs font-medium leading-snug text-slate-700 group-hover:text-slate-950 dark:text-slate-200 dark:group-hover:text-white">
                        {entry.query}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">
                          {formatRelativeTime(entry.timestamp)}
                        </span>
                        {entry.sourceCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {entry.sourceCount} src
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5 pt-0.5 opacity-80 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => onRunQuery(entry.query)}
                        title="Run query now"
                        aria-label={`Run query: ${entry.query}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-indigo-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700 dark:text-cyan-400 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-300"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                      {entry.conversationId && onOpenConversation && (
                        <button
                          type="button"
                          onClick={() => onOpenConversation(entry.conversationId!)}
                          title="Jump to conversation"
                          aria-label={`Open conversation for query: ${entry.query}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                        >
                          <MessageSquare className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveEntry(entry.id)}
                        title="Remove from recent searches"
                        aria-label={`Remove query: ${entry.query}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              {filteredEntries.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="mt-1.5 w-full rounded-lg py-1 text-center text-[11px] font-medium text-indigo-600 transition-colors hover:bg-indigo-50/70 dark:text-cyan-400 dark:hover:bg-cyan-500/10"
                >
                  {showAll
                    ? 'Show fewer'
                    : `Show all ${filteredEntries.length} recent queries`}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
