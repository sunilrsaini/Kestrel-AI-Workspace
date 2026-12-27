import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  BookMarked,
  Check,
  ChevronDown,
  Database,
  Download,
  FileDown,
  FileText,
  History,
  ListChecks,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  SlidersHorizontal,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PIXABAY_MEDIA } from '../../shared/media';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { apiClient, ApiError, apiFetch } from '../../services/api';
import type {
  AgentExecutionStep,
  ChatMessage,
  Citation,
  Conversation,
  DataSource,
  DataSourceDocument,
  FeedbackRating,
  KnowledgeGraphNode,
  PinnedBriefItem,
  QueuedQuestion,
  RecentSearchEntry,
  ResponseStyle,
  SavedPrompt,
  SuggestedPrompt,
  UserQuotaUsage,
} from '../../shared/types';
import {
  exportConversationsToMarkdown,
  exportConversationsToPdf,
} from '../../utils/chatExport';
import { KnowledgeGraphModal } from '../common/KnowledgeGraph';
import { AppShell } from '../layout/AppShell';
import { ConversationHistory } from './ConversationHistory';
import { stripMarkdownPreview } from './MarkdownContent';
import { MessageComposer } from './MessageComposer';
import { MessageThread } from './MessageThread';
import { PromptLibraryModal } from './PromptLibraryModal';
import { QuickPromptLibrary } from './QuickPromptLibrary';
import { ResearchBriefDrawer } from './ResearchBriefDrawer';
import { ResearchPlaybooksModal } from './ResearchPlaybooksModal';
import { LeftSourceSidebar, SourceDrawer } from './SourceDrawer';

const SLIDE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function ChatPage() {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, hasPermission, setQuotaUsage } = useAuth();
  const { subscribeAgentStatus } = useNotifications();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [sources, setSources] = useState<DataSource[]>([]);
  const [prompts, setPrompts] = useState<SuggestedPrompt[]>([]);
  const [savedPrompts, setSavedPrompts] = useState<SavedPrompt[]>([]);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>(['src-arch', 'src-sec']);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>('balanced');

  const [sourcesCollapsed, setSourcesCollapsed] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [mobileSourcesOpen, setMobileSourcesOpen] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false);
  const [inspectedCitation, setInspectedCitation] = useState<Citation | null>(null);
  const [browsingSourceId, setBrowsingSourceId] = useState<string | null>(null);
  const [promptLibraryOpen, setPromptLibraryOpen] = useState(false);
  const [playbooksOpen, setPlaybooksOpen] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefItems, setBriefItems] = useState<PinnedBriefItem[]>([]);
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>([]);
  const [recentSearchesHydrated, setRecentSearchesHydrated] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [knowledgeGraphOpen, setKnowledgeGraphOpen] = useState(false);
  const [heroArtFailed, setHeroArtFailed] = useState(false);

  const [inputText, setInputText] = useState('');
  const [attachedNote, setAttachedNote] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [liveAgentTrace, setLiveAgentTrace] = useState<AgentExecutionStep[]>([]);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [lastSubmittedPrompt, setLastSubmittedPrompt] = useState<string | null>(null);
  const [questionQueue, setQuestionQueue] = useState<QueuedQuestion[]>([]);
  const [queuePaused, setQueuePaused] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const isStreamingRef = useRef(false);
  const questionQueueRef = useRef<QueuedQuestion[]>([]);
  const activeConversationIdRef = useRef<string | undefined>(conversationId);
  const queueTimerRef = useRef<number | null>(null);
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (!user) return;
    setLoadingConversations(true);
    try {
      const [convRes, srcRes, prmRes, libRes] = await Promise.all([
        apiFetch<{ conversations: Conversation[] }>('/api/conversations'),
        apiFetch<{ sources: DataSource[] }>('/api/sources'),
        apiFetch<{ prompts: SuggestedPrompt[] }>('/api/prompts'),
        apiFetch<{ prompts: SavedPrompt[] }>('/api/prompt-library').catch(() => ({
          prompts: [] as SavedPrompt[],
        })),
      ]);
      setConversations(convRes.conversations);
      setSources(srcRes.sources);
      setPrompts(prmRes.prompts);
      setSavedPrompts(libRes.prompts);
    } finally {
      setLoadingConversations(false);
    }
  }, [user]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const activeConversation = conversations.find((c) => c.id === conversationId) || null;

  useEffect(() => {
    activeConversationIdRef.current = activeConversation?.id || conversationId;
  }, [activeConversation?.id, conversationId]);

  useEffect(() => {
    return subscribeAgentStatus((update) => {
      if (
        update.conversationId &&
        activeConversationIdRef.current &&
        update.conversationId !== activeConversationIdRef.current
      ) {
        return;
      }
      if (update.steps && update.steps.length > 0) {
        setLiveAgentTrace(update.steps);
        return;
      }
      if (update.step) {
        const incomingStep = update.step;
        setLiveAgentTrace((prev) => {
          const idx = prev.findIndex((s) => s.id === incomingStep.id);
          if (idx !== -1) {
            const next = [...prev];
            next[idx] = incomingStep;
            return next;
          }
          return [...prev, incomingStep];
        });
      }
    });
  }, [subscribeAgentStatus]);

  useEffect(() => {
    return () => {
      if (queueTimerRef.current !== null) {
        window.clearTimeout(queueTimerRef.current);
      }
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (activeConversation) {
      setSelectedSourceIds(activeConversation.selectedSourceIds);
    }
  }, [activeConversation?.id]);

  useEffect(() => {
    const el = threadScrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: isStreaming ? 'auto' : 'smooth',
    });
  }, [activeConversation?.messages.length, streamingText, isStreaming, streamError]);

  const briefStorageKey = `kestrel_brief_${user?.id || 'guest'}`;
  const recentSearchesStorageKey = `kestrel_recent_searches_${user?.id || 'guest'}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(briefStorageKey);
      if (!raw) {
        setBriefItems([]);
        return;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setBriefItems(parsed);
      }
    } catch {
      setBriefItems([]);
    }
  }, [briefStorageKey]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(recentSearchesStorageKey);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        setRecentSearches(Array.isArray(parsed) ? parsed : []);
        setRecentSearchesHydrated(true);
        return;
      }
    } catch {
      // Fallback to seeding from conversations below
    }
    setRecentSearches([]);
    setRecentSearchesHydrated(false);
  }, [recentSearchesStorageKey]);

  const persistRecentSearches = useCallback(
    (updater: (prev: RecentSearchEntry[]) => RecentSearchEntry[]) => {
      setRecentSearches((prev) => {
        const next = updater(prev).slice(0, 20);
        try {
          window.localStorage.setItem(recentSearchesStorageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [recentSearchesStorageKey]
  );

  // Seed recent searches from existing conversation queries on first visit
  useEffect(() => {
    if (recentSearchesHydrated || loadingConversations || conversations.length === 0) return;
    const seen = new Set<string>();
    const seeded: RecentSearchEntry[] = [];
    const userTurns: Array<{
      query: string;
      timestamp: string;
      conversationId: string;
      sourceCount: number;
    }> = [];

    for (const conv of conversations) {
      for (const msg of conv.messages) {
        if (msg.role === 'user' && msg.content.trim()) {
          userTurns.push({
            query: msg.content.trim(),
            timestamp: msg.createdAt,
            conversationId: conv.id,
            sourceCount: conv.selectedSourceIds.length,
          });
        }
      }
    }

    userTurns.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    for (const turn of userTurns) {
      const key = turn.query.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      seeded.push({
        id: `rs-seed-${seeded.length}-${turn.conversationId}`,
        query: turn.query,
        timestamp: turn.timestamp,
        conversationId: turn.conversationId,
        sourceCount: turn.sourceCount,
      });
      if (seeded.length >= 12) break;
    }

    setRecentSearches(seeded);
    setRecentSearchesHydrated(true);
    try {
      window.localStorage.setItem(recentSearchesStorageKey, JSON.stringify(seeded));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentSearchesHydrated, loadingConversations, conversations, recentSearchesStorageKey]);

  const recordRecentSearch = useCallback(
    (query: string, sourceCount: number, convId?: string) => {
      const clean = query.trim();
      if (!clean) return;
      const normalized = clean.toLowerCase();
      const nowIso = new Date().toISOString();
      persistRecentSearches((prev) => {
        const filtered = prev.filter((item) => item.query.trim().toLowerCase() !== normalized);
        const entry: RecentSearchEntry = {
          id: `rs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          query: clean,
          timestamp: nowIso,
          conversationId: convId,
          sourceCount,
        };
        return [entry, ...filtered];
      });
    },
    [persistRecentSearches]
  );

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  const persistBriefItems = useCallback(
    (updater: (prev: PinnedBriefItem[]) => PinnedBriefItem[]) => {
      setBriefItems((prev) => {
        const next = updater(prev);
        try {
          window.localStorage.setItem(briefStorageKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [briefStorageKey]
  );

  useEffect(() => {
    const scopeSource = searchParams.get('scopeSource');
    const scopeDoc = searchParams.get('scopeDoc');
    const draftPrompt = searchParams.get('draftPrompt');
    const openGraph = searchParams.get('openGraph');

    if (!scopeSource && !scopeDoc && !draftPrompt && !openGraph) return;

    if ((scopeSource || scopeDoc) && sources.length === 0) {
      return;
    }

    if (scopeSource) {
      setSelectedSourceIds((prev) => (prev.includes(scopeSource) ? prev : [...prev, scopeSource]));
    }
    if (scopeDoc) {
      setSelectedDocIds([scopeDoc]);
    }
    if (draftPrompt) {
      setInputText(draftPrompt);
      window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 40);
    }
    if (openGraph === '1') {
      setKnowledgeGraphOpen(true);
    }

    setSearchParams({}, { replace: true });
    if (scopeSource || scopeDoc) {
      window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 40);
    }
  }, [searchParams, setSearchParams, sources.length]);

  const handleApplySources = async (ids: string[]) => {
    setSelectedSourceIds(ids);
    if (selectedDocIds.length > 0) {
      const validDocIds = new Set(
        sources.filter((s) => ids.includes(s.id)).flatMap((s) => s.documents.map((d) => d.id))
      );
      setSelectedDocIds((prev) => prev.filter((id) => validDocIds.has(id)));
    }
    if (activeConversation) {
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversation.id ? { ...c, selectedSourceIds: ids } : c))
      );
      await apiFetch(`/api/conversations/${activeConversation.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ selectedSourceIds: ids }),
      });
    }
  };

  const handleToggleSource = (id: string) => {
    const next = selectedSourceIds.includes(id)
      ? selectedSourceIds.filter((item) => item !== id)
      : [...selectedSourceIds, id];
    handleApplySources(next);
  };

  const handleRenameConversation = async (id: string, title: string) => {
    const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)));
  };

  const handleTogglePin = async (id: string, nextPinned: boolean) => {
    const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ pinned: nextPinned }),
    });
    setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)));
  };

  const handleDeleteConversation = async (id: string) => {
    await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (conversationId === id) {
      navigate('/chat');
    }
  };

  const sourcesById = useMemo(
    () => new Map(sources.map((s) => [s.id, s])),
    [sources]
  );

  const showExportToast = (label: string) => {
    setExportFeedback(label);
    window.setTimeout(() => {
      setExportFeedback((prev) => (prev === label ? null : prev));
    }, 1800);
  };

  const handleExportSingleConversation = (
    conv: Conversation,
    format: 'pdf' | 'markdown'
  ) => {
    if (conv.messages.length === 0) return;
    const exportOpts = {
      userName: user?.name || 'You',
      sourcesById,
      fileNameBase: conv.title,
      documentTitle: conv.title,
    };
    if (format === 'pdf') {
      exportConversationsToPdf([conv], exportOpts);
      showExportToast('PDF saved');
    } else {
      exportConversationsToMarkdown([conv], exportOpts);
      showExportToast('Markdown saved');
    }
    setExportMenuOpen(false);
  };

  const handleExportAllHistory = (format: 'pdf' | 'markdown') => {
    const withMessages = conversations.filter((c) => c.messages.length > 0);
    if (withMessages.length === 0) return;
    const exportOpts = {
      userName: user?.name || 'You',
      sourcesById,
      documentTitle: 'Kestrel Chat History Archive',
    };
    if (format === 'pdf') {
      exportConversationsToPdf(withMessages, exportOpts);
      showExportToast('History PDF saved');
    } else {
      exportConversationsToMarkdown(withMessages, exportOpts);
      showExportToast('History .md saved');
    }
    setExportMenuOpen(false);
  };

  const updateQueue = useCallback(
    (updater: (prev: QueuedQuestion[]) => QueuedQuestion[]) => {
      const next = updater(questionQueueRef.current);
      questionQueueRef.current = next;
      setQuestionQueue(next);
      return next;
    },
    []
  );

  const executeQuestion = async (
    rawPrompt: string,
    options?: {
      regenerateMessageId?: string;
      editFromMessageId?: string;
      retryLastUserMessage?: boolean;
      attachedNoteOverride?: string | null;
      conversationIdOverride?: string;
      selectedSourceIdsOverride?: string[];
      selectedDocIdsOverride?: string[];
      responseStyleOverride?: ResponseStyle;
    }
  ) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed) return;

    const noteToUse =
      options && 'attachedNoteOverride' in options
        ? options.attachedNoteOverride
        : attachedNote;
    const fullPrompt = noteToUse ? `${trimmed}\n\n[Attached context]\n${noteToUse}` : trimmed;
    const targetConvId =
      options?.conversationIdOverride ?? activeConversationIdRef.current ?? activeConversation?.id;
    const sourcesToUse = options?.selectedSourceIdsOverride ?? selectedSourceIds;
    const docIdsToUse = options?.selectedDocIdsOverride ?? selectedDocIds;
    const styleToUse = options?.responseStyleOverride ?? responseStyle;

    setStreamError(null);
    setQueuePaused(false);
    setLastSubmittedPrompt(trimmed);
    if (!options?.regenerateMessageId && !options?.retryLastUserMessage) {
      recordRecentSearch(trimmed, sourcesToUse.length, targetConvId);
    }
    isStreamingRef.current = true;
    setIsStreaming(true);
    setStreamingText('');
    setLiveAgentTrace([]);

    const controller = new AbortController();
    abortRef.current = controller;

    let resolvedConvId = targetConvId;
    let runSucceeded = false;

    try {
      const response = await apiClient.stream(
        '/api/chat/stream',
        {
          conversationId: targetConvId,
          prompt: fullPrompt,
          selectedSourceIds: sourcesToUse,
          selectedDocIds: docIdsToUse,
          regenerateMessageId: options?.regenerateMessageId,
          editFromMessageId: options?.editFromMessageId,
          retryLastUserMessage: options?.retryLastUserMessage,
          responseStyle: styleToUse,
        },
        {
          signal: controller.signal,
        }
      );

      if (!response.body) {
        throw new Error(`Streaming response body missing (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;

          const eventName = eventMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]);

          if (eventName === 'meta') {
            resolvedConvId = payload.conversationId;
            activeConversationIdRef.current = resolvedConvId;
            const userMsg = payload.userMessage as ChatMessage;
            const convTitle = payload.conversationTitle as string;
            const reusedTrailingUserMsg = Boolean(payload.reusedTrailingUserMsg);
            if (resolvedConvId && !options?.regenerateMessageId) {
              const normalized = trimmed.toLowerCase();
              persistRecentSearches((prev) =>
                prev.map((entry, idx) =>
                  idx === 0 && entry.query.trim().toLowerCase() === normalized && !entry.conversationId
                    ? { ...entry, conversationId: resolvedConvId }
                    : entry
                )
              );
            }

            setConversations((prev) => {
              const exists = prev.some((c) => c.id === resolvedConvId);
              if (exists) {
                return prev.map((c) => {
                  if (c.id !== resolvedConvId) return c;
                  const alreadyHasUserMsg = c.messages.some((m) => m.id === userMsg.id);
                  let baseMessages = c.messages;
                  if (options?.editFromMessageId) {
                    const editIdx = c.messages.findIndex((m) => m.id === options.editFromMessageId);
                    baseMessages =
                      editIdx !== -1
                        ? [...c.messages.slice(0, editIdx), userMsg]
                        : [...c.messages, userMsg];
                  } else if (options?.regenerateMessageId) {
                    baseMessages = c.messages.slice(
                      0,
                      c.messages.findIndex((m) => m.id === options.regenerateMessageId)
                    );
                  } else if (!reusedTrailingUserMsg && !alreadyHasUserMsg) {
                    baseMessages = [...c.messages, userMsg];
                  }
                  return {
                    ...c,
                    title: convTitle,
                    updatedAt: userMsg.createdAt,
                    messages: baseMessages,
                  };
                });
              }
              const newConv: Conversation = {
                id: resolvedConvId!,
                workspaceId: 'default',
                userId: user?.id || 'usr-elena',
                title: convTitle,
                createdAt: userMsg.createdAt,
                updatedAt: userMsg.createdAt,
                selectedSourceIds: sourcesToUse,
                messages: [userMsg],
              };
              return [newConv, ...prev];
            });

            if (resolvedConvId && resolvedConvId !== conversationId) {
              navigate(`/chat/${resolvedConvId}`, { replace: true });
            }
          } else if (eventName === 'agent_step') {
            const incomingStep = payload.step as AgentExecutionStep | undefined;
            if (incomingStep) {
              setLiveAgentTrace((prev) => {
                const idx = prev.findIndex((s) => s.id === incomingStep.id);
                if (idx !== -1) {
                  const next = [...prev];
                  next[idx] = incomingStep;
                  return next;
                }
                return [...prev, incomingStep];
              });
            }
          } else if (eventName === 'chunk') {
            setStreamingText((prev) => prev + (payload.text || ''));
          } else if (eventName === 'done') {
            const assistantMsg = payload.message as ChatMessage;
            const targetId = payload.conversationId as string;
            if (payload.quotaUsage) {
              setQuotaUsage(payload.quotaUsage as UserQuotaUsage);
            }
            setConversations((prev) =>
              prev.map((c) =>
                c.id === targetId
                  ? {
                      ...c,
                      updatedAt: assistantMsg.createdAt,
                      messages: [...c.messages, assistantMsg],
                    }
                  : c
              )
            );
            setStreamingText('');
            setLiveAgentTrace([]);
            runSucceeded = true;
          } else if (eventName === 'error') {
            setStreamError(payload.error || 'Unable to generate answer.');
          }
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.quotaUsage) {
          setQuotaUsage(err.quotaUsage);
        }
        if (!err.isAborted) {
          setStreamError(err.message);
        }
      } else if ((err as Error).name !== 'AbortError') {
        setStreamError(
          err instanceof Error ? err.message : 'Network interruption while generating response.'
        );
      }
    } finally {
      abortRef.current = null;

      if (runSucceeded && questionQueueRef.current.length > 0) {
        const [nextItem, ...rest] = questionQueueRef.current;
        questionQueueRef.current = rest;
        setQuestionQueue(rest);
        setStreamingText('');

        queueTimerRef.current = window.setTimeout(() => {
          queueTimerRef.current = null;
          void executeQuestion(nextItem.prompt, {
            attachedNoteOverride: nextItem.attachedNote,
            conversationIdOverride: nextItem.conversationId ?? activeConversationIdRef.current,
            selectedSourceIdsOverride: nextItem.selectedSourceIds,
            selectedDocIdsOverride: nextItem.selectedDocIds,
            responseStyleOverride: nextItem.responseStyle,
          });
        }, 70);
      } else {
        isStreamingRef.current = false;
        setIsStreaming(false);
        if (!runSucceeded && questionQueueRef.current.length > 0) {
          setQueuePaused(true);
        }
      }
    }
  };

  const sendMessage = async (
    rawPrompt: string,
    options?: {
      regenerateMessageId?: string;
      editFromMessageId?: string;
      retryLastUserMessage?: boolean;
    }
  ) => {
    const trimmed = rawPrompt.trim();
    if (!trimmed) return;

    const isMutationAction = Boolean(
      options?.regenerateMessageId || options?.editFromMessageId || options?.retryLastUserMessage
    );

    if (isStreamingRef.current) {
      if (isMutationAction) return;

      const queuedItem: QueuedQuestion = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt: trimmed,
        attachedNote,
        conversationId: activeConversationIdRef.current ?? activeConversation?.id,
        selectedSourceIds: [...selectedSourceIds],
        selectedDocIds: selectedDocIds.length > 0 ? [...selectedDocIds] : undefined,
        responseStyle,
        createdAt: new Date().toISOString(),
      };
      updateQueue((prev) => [...prev, queuedItem]);
      setInputText('');
      setAttachedNote(null);
      setQueuePaused(false);
      return;
    }

    const noteSnapshot = attachedNote;
    setInputText('');
    setAttachedNote(null);
    await executeQuestion(trimmed, {
      ...options,
      attachedNoteOverride: noteSnapshot,
    });
  };

  const handleRunPlaybook = (steps: string[], _title: string) => {
    const cleaned = steps.map((s) => s.trim()).filter(Boolean);
    if (cleaned.length === 0) return;

    const convIdSnapshot = activeConversationIdRef.current ?? activeConversation?.id;
    const sourcesSnapshot = [...selectedSourceIds];
    const docIdsSnapshot = selectedDocIds.length > 0 ? [...selectedDocIds] : undefined;

    const buildQueued = (prompt: string, idx: number): QueuedQuestion => ({
      id: `q-pb-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      prompt,
      attachedNote: null,
      conversationId: convIdSnapshot,
      selectedSourceIds: sourcesSnapshot,
      selectedDocIds: docIdsSnapshot,
      responseStyle,
      createdAt: new Date().toISOString(),
    });

    if (isStreamingRef.current) {
      updateQueue((prev) => [...prev, ...cleaned.map((s, idx) => buildQueued(s, idx))]);
      setQueuePaused(false);
      return;
    }

    const [firstStep, ...restSteps] = cleaned;
    if (restSteps.length > 0) {
      updateQueue((prev) => [...prev, ...restSteps.map((s, idx) => buildQueued(s, idx + 1))]);
    }
    setQueuePaused(false);
    void executeQuestion(firstStep, {
      attachedNoteOverride: null,
      conversationIdOverride: convIdSnapshot,
      selectedSourceIdsOverride: sourcesSnapshot,
      selectedDocIdsOverride: docIdsSnapshot,
      responseStyleOverride: responseStyle,
    });
  };

  const handleRunNextQueued = () => {
    if (isStreamingRef.current || questionQueueRef.current.length === 0) return;
    const [nextItem, ...rest] = questionQueueRef.current;
    questionQueueRef.current = rest;
    setQuestionQueue(rest);
    setQueuePaused(false);
    void executeQuestion(nextItem.prompt, {
      attachedNoteOverride: nextItem.attachedNote,
      conversationIdOverride: nextItem.conversationId ?? activeConversationIdRef.current,
      selectedSourceIdsOverride: nextItem.selectedSourceIds,
      selectedDocIdsOverride: nextItem.selectedDocIds,
      responseStyleOverride: nextItem.responseStyle,
    });
  };

  const handleRemoveQueuedQuestion = (id: string) => {
    const next = updateQueue((prev) => prev.filter((item) => item.id !== id));
    if (next.length === 0) {
      setQueuePaused(false);
    }
  };

  const handleMoveQueuedUp = (id: string) => {
    updateQueue((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx <= 0) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(idx - 1, 0, item);
      return copy;
    });
  };

  const handleClearQueue = () => {
    updateQueue(() => []);
    setQueuePaused(false);
  };

  const handleRegenerate = (assistantMessageId: string) => {
    if (!activeConversation) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const precedingUser = activeConversation.messages[idx - 1];
    sendMessage(precedingUser.content, { regenerateMessageId: assistantMessageId });
  };

  const handleEditMessage = (messageId: string, newContent: string) => {
    sendMessage(newContent, { editFromMessageId: messageId });
  };

  const handleSubmitFeedback = async (
    messageId: string,
    rating: FeedbackRating,
    comment?: string
  ) => {
    if (!activeConversation) return;
    const res = await apiFetch<{
      feedback: ChatMessage['feedback'];
    }>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({
        conversationId: activeConversation.id,
        messageId,
        rating,
        comment,
      }),
    });

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, feedback: res.feedback } : m
              ),
            }
          : c
      )
    );
  };

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result.slice(0, 2500) : '';
      setAttachedNote(`File: ${file.name}\n${content}`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handlePinToBrief = (msg: ChatMessage, precedingUserPrompt?: string) => {
    persistBriefItems((prev) => {
      if (prev.some((item) => item.id === msg.id)) {
        return prev.filter((item) => item.id !== msg.id);
      }
      const nextItem: PinnedBriefItem = {
        id: msg.id,
        conversationId: activeConversation?.id || 'draft',
        title:
          precedingUserPrompt?.trim().slice(0, 96) ||
          activeConversation?.title ||
          'Pinned finding',
        content: msg.content,
        citations: msg.citations,
        note: '',
        createdAt: new Date().toISOString(),
      };
      return [nextItem, ...prev];
    });
  };

  const handleCompareStyle = async (userPrompt: string, targetStyle: ResponseStyle) => {
    return apiFetch<{
      style: ResponseStyle;
      content: string;
      citations: Citation[];
      tokenCount: number;
    }>('/api/chat/compare', {
      method: 'POST',
      body: JSON.stringify({
        prompt: userPrompt,
        selectedSourceIds,
        selectedDocIds,
        targetStyle,
      }),
    });
  };

  const activeSources = sources.filter((s) => selectedSourceIds.includes(s.id));

  const scopedDocuments = useMemo(() => {
    if (selectedDocIds.length === 0) return [];
    const docSet = new Set(selectedDocIds);
    return sources.flatMap((s) => s.documents).filter((d) => docSet.has(d.id));
  }, [sources, selectedDocIds]);

  const pinnedMessageIds = useMemo(
    () => new Set(briefItems.map((item) => item.id)),
    [briefItems]
  );

  return (
    <AppShell
      showMobileNavTrigger
      onOpenMobileNav={() => setMobileSourcesOpen(true)}
    >
      {/* Left Side: Data Sources Sidebar */}
      <LeftSourceSidebar
        sources={sources}
        selectedSourceIds={selectedSourceIds}
        onToggleSource={handleToggleSource}
        onSelectAll={() => handleApplySources(sources.map((s) => s.id))}
        onClearAll={() => handleApplySources([])}
        onInspectSourceFiles={(src) => {
          setInspectedCitation(null);
          setBrowsingSourceId(src.id);
          setSourceDrawerOpen(true);
          setMobileSourcesOpen(false);
        }}
        onOpenGraph={() => setKnowledgeGraphOpen(true)}
        collapsed={sourcesCollapsed}
        mobileOpen={mobileSourcesOpen}
        onCloseMobile={() => setMobileSourcesOpen(false)}
      />

      {/* Center: Conversation Workspace */}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
        <div className="bg-studio-grid pointer-events-none absolute inset-0 opacity-55" aria-hidden="true" />

        {/* Sticky Glassmorphic Workspace Sub-Header */}
        <div className="header-prism-line sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/60 bg-white/58 px-4 backdrop-blur-2xl dark:border-white/[0.08] dark:bg-[#0B1022]/64">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSourcesCollapsed((v) => !v)}
              aria-label={sourcesCollapsed ? 'Show data sources panel' : 'Hide data sources panel'}
              className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 lg:inline-flex dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-slate-100"
            >
              {sourcesCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileSourcesOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/70 bg-white/65 px-2.5 py-1 text-xs font-medium text-slate-700 backdrop-blur-md lg:hidden dark:border-white/10 dark:bg-white/[0.07] dark:text-slate-200"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
              <span>Sources ({selectedSourceIds.length})</span>
            </button>
            <h1 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {activeConversation ? activeConversation.title : 'New conversation'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBriefOpen(true)}
              aria-label="Open research brief"
              title="Open pinned findings & research brief"
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium backdrop-blur-md transition-colors ${
                briefItems.length > 0
                  ? 'border-indigo-400/60 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100/80 dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-300'
                  : 'border-white/70 bg-white/65 text-slate-700 hover:bg-white/90 hover:text-indigo-600 dark:border-white/10 dark:bg-white/[0.07] dark:text-slate-200 dark:hover:text-cyan-400'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${briefItems.length > 0 ? 'fill-current' : ''}`} />
              <span className="hidden sm:inline">Brief</span>
              {briefItems.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums">({briefItems.length})</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setKnowledgeGraphOpen(true)}
              aria-label="Open knowledge relationship graph"
              title="View D3 relationship graph"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/70 bg-white/65 px-2.5 py-1 text-xs font-medium text-slate-700 backdrop-blur-md transition-colors hover:bg-white/90 hover:text-indigo-600 dark:border-white/10 dark:bg-white/[0.07] dark:text-slate-200 dark:hover:text-cyan-400"
            >
              <Network className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Graph</span>
            </button>
            {(activeConversation && activeConversation.messages.length > 0) ||
            conversations.some((c) => c.messages.length > 0) ? (
              <div ref={exportMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={exportMenuOpen}
                  aria-label="Export chat history as PDF or Markdown"
                  title="Export chat history (PDF or Markdown)"
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium backdrop-blur-md transition-colors ${
                    exportFeedback
                      ? 'border-teal-400/60 bg-teal-50/85 text-teal-700 dark:border-cyan-400/45 dark:bg-cyan-500/15 dark:text-cyan-300'
                      : 'border-white/70 bg-white/65 text-slate-700 hover:bg-white/90 hover:text-indigo-600 dark:border-white/10 dark:bg-white/[0.07] dark:text-slate-200 dark:hover:text-cyan-400'
                  }`}
                >
                  {exportFeedback ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{exportFeedback}</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Export</span>
                      <ChevronDown className="h-3 w-3 opacity-70" />
                    </>
                  )}
                </button>

                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export format options"
                    className="absolute right-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-xl shadow-slate-900/12 ring-1 ring-slate-900/[0.04] dark:border-white/[0.14] dark:bg-[#0F152B] dark:shadow-black/75"
                  >
                    {activeConversation && activeConversation.messages.length > 0 && (
                      <div className="pb-1">
                        <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Current conversation
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() =>
                            handleExportSingleConversation(activeConversation, 'pdf')
                          }
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-indigo-50/80 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                        >
                          <span className="inline-flex items-center gap-2">
                            <FileDown className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
                            Export as PDF
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">.pdf</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() =>
                            handleExportSingleConversation(activeConversation, 'markdown')
                          }
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-indigo-50/80 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                        >
                          <span className="inline-flex items-center gap-2">
                            <FileText className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                            Export as Markdown
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">.md</span>
                        </button>
                      </div>
                    )}

                    {conversations.some((c) => c.messages.length > 0) && (
                      <div
                        className={
                          activeConversation && activeConversation.messages.length > 0
                            ? 'mt-1 border-t border-slate-200/75 pt-1 dark:border-white/[0.08]'
                            : ''
                        }
                      >
                        <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <span>All chat history</span>
                          <span className="font-mono text-[10px] tabular-nums text-slate-400">
                            {conversations.filter((c) => c.messages.length > 0).length} chats
                          </span>
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => handleExportAllHistory('pdf')}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-indigo-50/80 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                        >
                          <span className="inline-flex items-center gap-2">
                            <FileDown className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
                            Full history as PDF
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">.pdf</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => handleExportAllHistory('markdown')}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-indigo-50/80 hover:text-indigo-700 dark:text-slate-200 dark:hover:bg-white/[0.08] dark:hover:text-cyan-300"
                        >
                          <span className="inline-flex items-center gap-2">
                            <FileText className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                            Full history as Markdown
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">.md</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              aria-label="Open conversation history"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/70 bg-white/65 px-2.5 py-1 text-xs font-medium text-slate-700 backdrop-blur-md lg:hidden dark:border-white/10 dark:bg-white/[0.07] dark:text-slate-200"
            >
              <History className="h-3.5 w-3.5" />
              <span>History</span>
            </button>
            <button
              type="button"
              onClick={() => setHistoryCollapsed((v) => !v)}
              aria-label={historyCollapsed ? 'Show conversation history' : 'Hide conversation history'}
              className="hidden h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 lg:inline-flex dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-slate-100"
            >
              {historyCollapsed ? (
                <PanelRightOpen className="h-4 w-4" />
              ) : (
                <PanelRightClose className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Thread Scroll Container */}
        <div
          ref={threadScrollRef}
          className="relative z-10 min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6"
        >
          <div className="mx-auto w-full max-w-3xl">
            {(!activeConversation || activeConversation.messages.length === 0) &&
            !isStreaming &&
            questionQueue.length === 0 ? (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.34, ease: SLIDE_EASE }}
                className="py-4 sm:py-6"
              >
                {/* Art-Directed Optical Glass Hero Card */}
                <div className="relative overflow-hidden rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_22px_56px_-22px_rgba(67,56,202,0.28),inset_0_1px_0_rgba(255,255,255,0.95)] sm:p-8 dark:border-white/[0.12] dark:bg-[#0E142B]/80 dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.08)]">
                  {!heroArtFailed && (
                    <img
                      src={PIXABAY_MEDIA.chatHero}
                      alt="Minimalist desk workspace with laptop and library binders in soft natural light"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroArtFailed(true)}
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-75 transition-opacity dark:opacity-30"
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#f8faff] via-[#f4f6ff]/92 to-[#f4f6ff]/20 dark:from-[#0C1226] dark:via-[#0E142B]/90 dark:to-[#0E142B]/45"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/60 to-cyan-400/60"
                  />

                  <div className="relative z-10 max-w-xl">
                    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-indigo-700 dark:text-cyan-300">
                        Kestrel Intelligence Studio
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {selectedSourceIds.length} active {selectedSourceIds.length === 1 ? 'source' : 'sources'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {activeSources.reduce((sum, s) => sum + s.documentCount, 0)} docs in scope
                      </span>
                    </div>

                    <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance sm:text-[2.35rem] sm:leading-[1.12] dark:text-white">
                      Ask across your{' '}
                      <span className="text-kestrel-gradient">verified knowledge</span>
                    </h2>

                    <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      Synthesize architecture specs, security policies, and runbooks into
                      citation-backed answers — every claim linked straight to the source excerpt.
                    </p>

                    <div className="mt-5 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPlaybooksOpen(true)}
                        className="btn-sheen inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_8px_22px_-6px_rgba(79,70,229,0.45)] transition-all hover:brightness-110 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                      >
                        <ListChecks className="h-3.5 w-3.5" />
                        Run Playbook
                      </button>
                      <button
                        type="button"
                        onClick={() => setKnowledgeGraphOpen(true)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300/80 bg-white/80 px-3.5 py-2 text-xs font-semibold text-slate-800 backdrop-blur-md transition-all hover:border-indigo-400/70 hover:bg-white hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-slate-100 dark:hover:border-cyan-400/50 dark:hover:bg-white/[0.14] dark:hover:text-cyan-300"
                      >
                        <Network className="h-3.5 w-3.5" />
                        Explore Graph
                      </button>
                      <button
                        type="button"
                        onClick={() => setPromptLibraryOpen(true)}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300/70 bg-white/65 px-3.5 py-2 text-xs font-medium text-slate-700 backdrop-blur-md transition-all hover:border-indigo-300 hover:bg-white/90 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-white/[0.12] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/[0.1]"
                      >
                        <BookMarked className="h-3.5 w-3.5" />
                        Prompt Library
                      </button>
                    </div>
                  </div>
                </div>

                {/* Active Scope Bar */}
                <div className="mt-4 flex flex-col justify-between gap-2 rounded-2xl border border-white/75 bg-white/60 px-4 py-3 text-xs shadow-[0_6px_22px_-12px_rgba(67,56,202,0.14)] backdrop-blur-xl sm:flex-row sm:items-center dark:border-white/[0.1] dark:bg-[#10162B]/60">
                  {sources.length === 0 ? (
                    <div className="flex w-full flex-col justify-between gap-2 sm:flex-row sm:items-center">
                      <p className="text-slate-600 dark:text-slate-400">
                        No data sources are currently indexed.
                      </p>
                      {hasPermission('admin:sources') ? (
                        <Link
                          to="/admin/data-sources"
                          className="font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                        >
                          Open source settings
                        </Link>
                      ) : (
                        <span className="text-slate-500">
                          Contact an administrator to connect sources.
                        </span>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-2.5 text-slate-700 dark:text-slate-200">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500/15 via-violet-500/15 to-cyan-500/15 text-indigo-600 dark:from-indigo-500/25 dark:to-cyan-500/25 dark:text-cyan-300">
                          <Database className="h-3.5 w-3.5" />
                        </span>
                        <span className="truncate">
                          {activeSources.length > 0
                            ? activeSources.map((s) => s.name).join(' · ')
                            : 'No sources selected — answering from general model knowledge'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInspectedCitation(null);
                          setBrowsingSourceId(null);
                          setSourceDrawerOpen(true);
                        }}
                        className="shrink-0 whitespace-nowrap text-left font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400"
                      >
                        Manage scope →
                      </button>
                    </>
                  )}
                </div>

                {/* Art-Directed Asymmetric Bento Suggested Prompts */}
                {prompts.length > 0 && (
                  <div className="mt-7">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Start with a curated prompt
                      </h3>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {prompts.length} templates
                      </span>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-6">
                      {prompts.map((p, idx) => {
                        const isWide = idx === 0 || idx === 3;
                        const spanClass = isWide ? 'sm:col-span-4' : 'sm:col-span-2';
                        const accentPalette = [
                          {
                            text: 'text-indigo-600 dark:text-indigo-300',
                            rim: 'via-indigo-500/60',
                            glow: 'hover:border-indigo-400/75 dark:hover:border-indigo-400/50 hover:shadow-[0_14px_34px_-10px_rgba(79,70,229,0.24)]',
                            tint: 'from-indigo-500/12 to-transparent',
                          },
                          {
                            text: 'text-cyan-700 dark:text-cyan-300',
                            rim: 'via-cyan-400/65',
                            glow: 'hover:border-cyan-400/75 dark:hover:border-cyan-400/50 hover:shadow-[0_14px_34px_-10px_rgba(6,182,212,0.24)]',
                            tint: 'from-cyan-500/12 to-transparent',
                          },
                          {
                            text: 'text-violet-700 dark:text-violet-300',
                            rim: 'via-violet-500/65',
                            glow: 'hover:border-violet-400/75 dark:hover:border-violet-400/50 hover:shadow-[0_14px_34px_-10px_rgba(124,58,237,0.24)]',
                            tint: 'from-violet-500/12 to-transparent',
                          },
                          {
                            text: 'text-teal-700 dark:text-teal-300',
                            rim: 'via-teal-400/65',
                            glow: 'hover:border-teal-400/75 dark:hover:border-teal-400/50 hover:shadow-[0_14px_34px_-10px_rgba(20,184,166,0.24)]',
                            tint: 'from-teal-500/12 to-transparent',
                          },
                        ][idx % 4];

                        return (
                          <motion.button
                            key={p.id}
                            type="button"
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.3,
                              delay: idx * 0.05,
                              ease: SLIDE_EASE,
                            }}
                            whileHover={{ y: -2 }}
                            whileTap={{ scale: 0.99 }}
                            onClick={() => {
                              setInputText(p.promptText);
                              composerRef.current?.focus({ preventScroll: true });
                            }}
                            className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-white/80 bg-white/65 p-4 text-left shadow-[0_8px_26px_-12px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl transition-all hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-white/[0.1] dark:bg-[#10162B]/62 dark:shadow-[0_8px_26px_-12px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.06)] dark:hover:bg-[#151D38]/80 ${spanClass} ${accentPalette.glow}`}
                          >
                            {/* Subtle optical corner tint & geometric motif */}
                            <div
                              aria-hidden="true"
                              className={`pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-gradient-to-br ${accentPalette.tint} blur-xl transition-opacity duration-200 group-hover:opacity-100 opacity-70`}
                            />
                            <div
                              aria-hidden="true"
                              className={`pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent ${accentPalette.rim} to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100`}
                            />
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 64 64"
                              className="pointer-events-none absolute bottom-1 right-1 h-14 w-14 text-slate-900/[0.04] transition-transform duration-300 group-hover:scale-110 dark:text-white/[0.05]"
                              fill="none"
                            >
                              {idx % 4 === 0 && (
                                <>
                                  <circle cx="44" cy="44" r="16" stroke="currentColor" strokeWidth="1.5" />
                                  <circle cx="44" cy="44" r="8" stroke="currentColor" strokeWidth="1.5" />
                                </>
                              )}
                              {idx % 4 === 1 && (
                                <>
                                  <polygon points="40,18 58,50 22,50" stroke="currentColor" strokeWidth="1.5" />
                                </>
                              )}
                              {idx % 4 === 2 && (
                                <>
                                  <rect x="24" y="24" width="28" height="28" rx="6" stroke="currentColor" strokeWidth="1.5" />
                                  <rect x="32" y="16" width="24" height="24" rx="6" stroke="currentColor" strokeWidth="1.5" />
                                </>
                              )}
                              {idx % 4 === 3 && (
                                <>
                                  <path d="M18 52L34 26L46 40L58 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                </>
                              )}
                            </svg>

                            <div className="relative z-10">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className={`font-semibold ${accentPalette.text}`}>
                                  {p.category}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                              </div>
                              <div className="mt-2 flex items-start justify-between gap-2">
                                <span className="font-display text-[15px] font-semibold leading-snug text-slate-900 dark:text-white">
                                  {p.title}
                                </span>
                                <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-indigo-600 dark:text-slate-500 dark:group-hover:text-cyan-400" />
                              </div>
                              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                                {stripMarkdownPreview(p.promptText)}
                              </p>
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </motion.div>
            ) : (
              <MessageThread
                messages={activeConversation?.messages || []}
                streamingText={streamingText}
                isStreaming={isStreaming}
                liveAgentTrace={liveAgentTrace}
                streamError={streamError}
                queuedQuestions={questionQueue}
                onRemoveQueued={handleRemoveQueuedQuestion}
                onStopStreaming={() => abortRef.current?.abort()}
                onRetry={() => {
                  const msgs = activeConversation?.messages || [];
                  const lastMsg = msgs[msgs.length - 1];
                  const retryPrompt =
                    lastSubmittedPrompt ||
                    (lastMsg?.role === 'user' ? lastMsg.content : '');
                  if (retryPrompt) {
                    sendMessage(retryPrompt, {
                      retryLastUserMessage: lastMsg?.role === 'user',
                    });
                  }
                }}
                onRegenerate={handleRegenerate}
                onEditMessage={handleEditMessage}
                onSelectFollowUp={(question) => sendMessage(question)}
                onInspectCitation={(cit) => {
                  setBrowsingSourceId(null);
                  setInspectedCitation(cit);
                  setSourceDrawerOpen(true);
                }}
                onSubmitFeedback={handleSubmitFeedback}
                onPinToBrief={handlePinToBrief}
                pinnedMessageIds={pinnedMessageIds}
                onCompareStyle={handleCompareStyle}
              />
            )}
          </div>
        </div>

        {/* Collapsible Quick Prompt Library */}
        <QuickPromptLibrary
          prompts={savedPrompts}
          onPromptsChange={setSavedPrompts}
          onInsertPrompt={(text) => {
            setInputText(text);
            composerRef.current?.focus({ preventScroll: true });
          }}
          onRunPrompt={(text) => {
            void sendMessage(text);
          }}
          onOpenManageModal={() => setPromptLibraryOpen(true)}
          isStreaming={isStreaming}
        />

        {/* Elevated Glassmorphic Floating Bottom Message Composer */}
        <MessageComposer
          inputText={inputText}
          onChangeText={setInputText}
          attachedNote={attachedNote}
          onClearAttachedNote={() => setAttachedNote(null)}
          onAttachFile={handleFileAttach}
          onSend={(text) => sendMessage(text)}
          isStreaming={isStreaming}
          queuedQuestions={questionQueue}
          queuePaused={queuePaused}
          onRemoveQueued={handleRemoveQueuedQuestion}
          onMoveQueuedUp={handleMoveQueuedUp}
          onClearQueue={handleClearQueue}
          onRunNextQueued={handleRunNextQueued}
          sources={sources}
          selectedSourceIds={selectedSourceIds}
          onEnsureSourceSelected={(sourceId) => {
            if (!selectedSourceIds.includes(sourceId)) {
              handleApplySources([...selectedSourceIds, sourceId]);
            }
          }}
          prompts={prompts}
          savedPrompts={savedPrompts}
          onOpenPromptLibrary={() => setPromptLibraryOpen(true)}
          onOpenPlaybooks={() => setPlaybooksOpen(true)}
          scopedDocuments={scopedDocuments}
          onClearDocumentScope={() => setSelectedDocIds([])}
          responseStyle={responseStyle}
          onChangeResponseStyle={setResponseStyle}
          composerRef={composerRef}
        />
      </main>

      {/* Right Side: Conversation History Sidebar */}
      <ConversationHistory
        conversations={conversations}
        activeId={activeConversation?.id}
        loading={loadingConversations}
        onSelect={(id) => {
          if (id !== activeConversation?.id) {
            handleClearQueue();
            abortRef.current?.abort();
          }
          setStreamError(null);
          navigate(`/chat/${id}`);
        }}
        onNewChat={() => {
          handleClearQueue();
          abortRef.current?.abort();
          setStreamError(null);
          navigate('/chat');
          composerRef.current?.focus({ preventScroll: true });
        }}
        onRename={handleRenameConversation}
        onTogglePin={handleTogglePin}
        onDelete={handleDeleteConversation}
        onExportConversation={handleExportSingleConversation}
        recentSearches={recentSearches}
        onInsertRecentSearch={(query) => {
          setInputText(query);
          composerRef.current?.focus({ preventScroll: true });
        }}
        onRunRecentSearch={(query) => {
          void sendMessage(query);
        }}
        onRemoveRecentSearch={(id) => {
          persistRecentSearches((prev) => prev.filter((item) => item.id !== id));
        }}
        onClearRecentSearches={() => {
          persistRecentSearches(() => []);
        }}
        mobileOpen={mobileHistoryOpen}
        onCloseMobile={() => setMobileHistoryOpen(false)}
        collapsed={historyCollapsed}
      />

      {/* Left-Anchored Citation & Source File Explorer Drawer */}
      <SourceDrawer
        open={sourceDrawerOpen}
        onClose={() => setSourceDrawerOpen(false)}
        sources={sources}
        selectedSourceIds={selectedSourceIds}
        onApply={handleApplySources}
        inspectedCitation={inspectedCitation}
        onClearInspection={() => setInspectedCitation(null)}
        browsingSourceId={browsingSourceId}
        onChangeBrowsingSource={setBrowsingSourceId}
        onAskAboutFile={(src: DataSource, doc: DataSourceDocument) => {
          if (!selectedSourceIds.includes(src.id)) {
            handleApplySources([...selectedSourceIds, src.id]);
          }
          const filePath = doc.folderPath
            ? `${doc.folderPath}/${doc.fileName || doc.title}`
            : doc.fileName || doc.title;
          setInputText(`Explain ${src.name} (${filePath}): `);
          setSourceDrawerOpen(false);
          composerRef.current?.focus({ preventScroll: true });
        }}
        onScopeSelection={(src: DataSource, docs: DataSourceDocument[]) => {
          if (!selectedSourceIds.includes(src.id)) {
            void handleApplySources([...selectedSourceIds, src.id]);
          }
          setSelectedDocIds(docs.map((d) => d.id));
          setSourceDrawerOpen(false);
          composerRef.current?.focus({ preventScroll: true });
        }}
      />

      {/* Prompt Library Modal */}
      <PromptLibraryModal
        open={promptLibraryOpen}
        onClose={() => setPromptLibraryOpen(false)}
        prompts={savedPrompts}
        onPromptsChange={setSavedPrompts}
        currentDraftText={inputText}
        onInsertPrompt={(text) => {
          setInputText(text);
          setPromptLibraryOpen(false);
          composerRef.current?.focus({ preventScroll: true });
        }}
      />

      {/* Multi-Step Research Playbooks Modal */}
      <ResearchPlaybooksModal
        open={playbooksOpen}
        onClose={() => setPlaybooksOpen(false)}
        onRunPlaybook={handleRunPlaybook}
      />

      {/* Pinned Research Brief Drawer */}
      <ResearchBriefDrawer
        open={briefOpen}
        onClose={() => setBriefOpen(false)}
        items={briefItems}
        onUpdateNote={(id, note) =>
          persistBriefItems((prev) =>
            prev.map((item) => (item.id === id ? { ...item, note } : item))
          )
        }
        onRemoveItem={(id) =>
          persistBriefItems((prev) => prev.filter((item) => item.id !== id))
        }
        onClearAll={() => persistBriefItems(() => [])}
      />

      {/* Interactive D3.js Knowledge Relationship Graph Modal */}
      <KnowledgeGraphModal
        open={knowledgeGraphOpen}
        onClose={() => setKnowledgeGraphOpen(false)}
        onSelectSource={(sourceId) => {
          setInspectedCitation(null);
          setBrowsingSourceId(sourceId);
          setSourceDrawerOpen(true);
        }}
        onSelectDocument={(node: KnowledgeGraphNode) => {
          const src = sources.find((s) => s.id === node.sourceId);
          const rawDocId = node.id.startsWith('doc:') ? node.id.slice(4) : node.id;
          const doc = src?.documents.find(
            (d) => d.id === rawDocId || d.id === node.id || d.title === node.label
          );
          if (src && doc) {
            setBrowsingSourceId(null);
            setInspectedCitation({
              id: `cit-${doc.id}`,
              sourceId: src.id,
              sourceName: src.name,
              sourceType: src.type,
              documentTitle: doc.title,
              section: doc.section,
              excerpt: doc.excerpt,
              url: doc.url,
            });
            setSourceDrawerOpen(true);
          } else {
            setInspectedCitation(null);
            setBrowsingSourceId(node.sourceId);
            setSourceDrawerOpen(true);
          }
        }}
        onScopeInChat={(node: KnowledgeGraphNode) => {
          if (!selectedSourceIds.includes(node.sourceId)) {
            void handleApplySources([...selectedSourceIds, node.sourceId]);
          }
          if (node.kind === 'document') {
            const rawDocId = node.id.startsWith('doc:') ? node.id.slice(4) : node.id;
            setSelectedDocIds([rawDocId]);
          } else {
            setSelectedDocIds([]);
          }
          composerRef.current?.focus({ preventScroll: true });
        }}
        onAskRelation={(srcNode: KnowledgeGraphNode, peerNode: KnowledgeGraphNode, reason: string) => {
          const neededSources = Array.from(
            new Set([...selectedSourceIds, srcNode.sourceId, peerNode.sourceId])
          );
          if (neededSources.length !== selectedSourceIds.length) {
            void handleApplySources(neededSources);
          }
          if (srcNode.kind === 'document' && peerNode.kind === 'document') {
            const id1 = srcNode.id.startsWith('doc:') ? srcNode.id.slice(4) : srcNode.id;
            const id2 = peerNode.id.startsWith('doc:') ? peerNode.id.slice(4) : peerNode.id;
            setSelectedDocIds([id1, id2]);
          } else {
            setSelectedDocIds([]);
          }
          setInputText(
            `Explain how "${srcNode.label}" and "${peerNode.label}" connect (${reason}).`
          );
          composerRef.current?.focus({ preventScroll: true });
        }}
      />
    </AppShell>
  );
}
