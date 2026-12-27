import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  FileText,
  FolderTree,
  LayoutDashboard,
  MessageSquare,
  Network,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import type { GlobalSearchResult } from '../../shared/types';
import { formatRelativeTime } from './UIStates';

interface PaletteAction {
  id: string;
  section: 'Files & Documents' | 'Conversations' | 'Prompts' | 'Workspace Navigation';
  title: string;
  subtitle: string;
  onSelect: () => void;
  kind: 'file' | 'conversation' | 'prompt' | 'nav';
}

export function CommandPaletteModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GlobalSearchResult>({
    files: [],
    conversations: [],
    prompts: [],
  });
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<GlobalSearchResult>(
          `/api/search?q=${encodeURIComponent(query.trim())}`
        );
        if (!cancelled) {
          setResults(res);
          setActiveIndex(0);
        }
      } catch {
        // Keep previous results on transient errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const actions: PaletteAction[] = useMemo(() => {
    const list: PaletteAction[] = [];

    for (const file of results.files) {
      list.push({
        id: `file-${file.docId}`,
        section: 'Files & Documents',
        title: file.fileName || file.title,
        subtitle: `${file.sourceName} · ${file.folderPath} · ${file.title}`,
        kind: 'file',
        onSelect: () => {
          navigate(
            `/chat?scopeSource=${encodeURIComponent(file.sourceId)}&scopeDoc=${encodeURIComponent(file.docId)}`
          );
          onClose();
        },
      });
    }

    for (const conv of results.conversations) {
      list.push({
        id: `conv-${conv.id}`,
        section: 'Conversations',
        title: conv.title,
        subtitle: `${conv.messageCount} messages · ${formatRelativeTime(conv.updatedAt)}`,
        kind: 'conversation',
        onSelect: () => {
          navigate(`/chat/${conv.id}`);
          onClose();
        },
      });
    }

    for (const prompt of results.prompts) {
      list.push({
        id: `prm-${prompt.kind}-${prompt.id}`,
        section: 'Prompts',
        title: prompt.title,
        subtitle: `${prompt.category} · ${prompt.promptText}`,
        kind: 'prompt',
        onSelect: () => {
          navigate(`/chat?draftPrompt=${encodeURIComponent(prompt.promptText)}`);
          onClose();
        },
      });
    }

    const q = query.trim().toLowerCase();
    const navDestinations = [
      {
        id: 'nav-chat',
        title: 'Chat Workspace',
        subtitle: 'Grounded Q&A, playbooks, research brief & message queue',
        path: '/chat',
        visible: true,
      },
      {
        id: 'nav-graph',
        title: 'Knowledge Relationship Graph',
        subtitle: 'Explore interconnected documents across repositories',
        path: '/chat?openGraph=1',
        visible: true,
      },
      {
        id: 'nav-admin-dashboard',
        title: 'Admin Overview Dashboard',
        subtitle: 'WAU, token analytics, and feedback metrics',
        path: '/admin/dashboard',
        visible: hasPermission('admin:dashboard'),
      },
      {
        id: 'nav-admin-sources',
        title: 'Data Sources & Source Explorer',
        subtitle: 'Connectors, folder hierarchies, upload & live chunking',
        path: '/admin/data-sources',
        visible: hasPermission('admin:sources'),
      },
      {
        id: 'nav-admin-users',
        title: 'Users & RBAC Governance',
        subtitle: 'Roles, permissions, quotas, and status controls',
        path: '/admin/users',
        visible: hasPermission('admin:users'),
      },
      {
        id: 'nav-admin-feedback',
        title: 'Feedback Triage Queue',
        subtitle: 'Review user answer ratings and follow-ups',
        path: '/admin/feedback',
        visible: hasPermission('admin:feedback'),
      },
    ];

    for (const nav of navDestinations) {
      if (!nav.visible) continue;
      if (q && !`${nav.title} ${nav.subtitle}`.toLowerCase().includes(q)) continue;
      list.push({
        id: nav.id,
        section: 'Workspace Navigation',
        title: nav.title,
        subtitle: nav.subtitle,
        kind: 'nav',
        onSelect: () => {
          navigate(nav.path);
          onClose();
        },
      });
    }

    return list;
  }, [results, query, navigate, onClose, hasPermission]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (actions.length === 0 ? 0 : (prev + 1) % actions.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          actions.length === 0 ? 0 : (prev - 1 + actions.length) % actions.length
        );
      } else if (e.key === 'Enter' && actions[activeIndex]) {
        e.preventDefault();
        actions[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, actions, activeIndex, onClose]);

  if (!open) return null;

  const renderIcon = (action: PaletteAction) => {
    if (action.kind === 'file') {
      return <FileText className="h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />;
    }
    if (action.kind === 'conversation') {
      return <MessageSquare className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />;
    }
    if (action.kind === 'prompt') {
      return <BookMarked className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />;
    }
    if (action.id === 'nav-graph') {
      return <Network className="h-4 w-4 shrink-0 text-cyan-600 dark:text-cyan-400" />;
    }
    if (action.id === 'nav-admin-sources') {
      return <FolderTree className="h-4 w-4 shrink-0 text-indigo-600 dark:text-cyan-400" />;
    }
    if (action.id === 'nav-admin-users') {
      return <Users className="h-4 w-4 shrink-0 text-indigo-600 dark:text-cyan-400" />;
    }
    if (action.id === 'nav-admin-feedback') {
      return <ShieldCheck className="h-4 w-4 shrink-0 text-indigo-600 dark:text-cyan-400" />;
    }
    return <LayoutDashboard className="h-4 w-4 shrink-0 text-indigo-600 dark:text-cyan-400" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[10vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Global workspace search"
    >
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[76vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/95 shadow-[0_24px_70px_-15px_rgba(15,23,42,0.4)] backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#0D1326]/95">
        <div className="flex items-center gap-3 border-b border-slate-200/75 px-4 py-3 dark:border-white/[0.08]">
          <Search className="h-4 w-4 shrink-0 text-indigo-600 dark:text-cyan-400" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search indexed files, folders, conversations, prompts, or pages…"
            aria-label="Global workspace search input"
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
          />
          {loading && (
            <span className="font-mono text-[11px] text-slate-400">Searching…</span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {actions.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching files, conversations, prompts, or workspace views.
            </p>
          ) : (
            <ul role="listbox" aria-label="Search results" className="space-y-1">
              {actions.map((action, idx) => {
                const selected = idx === activeIndex;
                const prevSection = idx > 0 ? actions[idx - 1].section : null;
                const showSectionHeader = action.section !== prevSection;
                return (
                  <li key={action.id}>
                    {showSectionHeader && (
                      <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {action.section}
                      </div>
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={action.onSelect}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-indigo-50/95 text-indigo-950 dark:bg-cyan-500/15 dark:text-white'
                          : 'text-slate-700 hover:bg-slate-100/75 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {renderIcon(action)}
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{action.title}</div>
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {action.subtitle}
                          </div>
                        </div>
                      </div>
                      <ArrowRight
                        className={`h-3.5 w-3.5 shrink-0 transition-opacity ${
                          selected
                            ? 'text-indigo-600 opacity-100 dark:text-cyan-400'
                            : 'opacity-0'
                        }`}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/75 px-4 py-2 text-[11px] text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
          <span>Selecting a file scopes Kestrel RAG directly to that document</span>
          <span className="font-mono">↑↓ · Enter · Esc</span>
        </div>
      </div>
    </div>
  );
}
