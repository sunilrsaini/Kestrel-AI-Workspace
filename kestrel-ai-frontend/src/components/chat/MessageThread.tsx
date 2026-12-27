import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  Columns2,
  Copy,
  Pencil,
  RefreshCw,
  Square,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  AgentExecutionStep,
  ChatMessage,
  Citation,
  FeedbackRating,
  QueuedQuestion,
  ResponseStyle,
} from '../../shared/types';
import { formatRelativeTime } from '../common/UIStates';
import { MarkdownPromptEditor } from '../common/MarkdownPromptEditor';
import { AgentExecutionVisualizer } from './AgentExecutionVisualizer';
import { CitationCard } from './CitationCard';
import { MarkdownContent } from './MarkdownContent';

const SLIDE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function AssistantMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 text-white shadow-[0_4px_12px_-2px_rgba(79,70,229,0.4),inset_0_1px_0_rgba(255,255,255,0.4)]"
    >
      <svg width="13" height="13" viewBox="0 0 28 28" fill="none">
        <path
          d="M7 8L14 14L7 20M15 20H21"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function MessageThread({
  messages,
  streamingText,
  isStreaming,
  liveAgentTrace = [],
  streamError,
  onStopStreaming,
  onRetry,
  onRegenerate,
  onEditMessage,
  onSelectFollowUp,
  onInspectCitation,
  onSubmitFeedback,
  onPinToBrief,
  pinnedMessageIds,
  onCompareStyle,
  queuedQuestions = [],
  onRemoveQueued,
}: {
  messages: ChatMessage[];
  streamingText: string;
  isStreaming: boolean;
  liveAgentTrace?: AgentExecutionStep[];
  streamError: string | null;
  onStopStreaming: () => void;
  onRetry: () => void;
  onRegenerate: (messageId: string) => void;
  onEditMessage: (messageId: string, newContent: string) => void;
  onSelectFollowUp: (question: string) => void;
  onInspectCitation: (citation: Citation) => void;
  onSubmitFeedback: (
    messageId: string,
    rating: FeedbackRating,
    comment?: string
  ) => Promise<void>;
  onPinToBrief?: (msg: ChatMessage, precedingUserPrompt?: string) => void;
  pinnedMessageIds?: Set<string>;
  onCompareStyle?: (
    userPrompt: string,
    targetStyle: ResponseStyle
  ) => Promise<{ style: ResponseStyle; content: string; citations: Citation[]; tokenCount: number }>;
  queuedQuestions?: QueuedQuestion[];
  onRemoveQueued?: (id: string) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [commentTarget, setCommentTarget] = useState<{
    messageId: string;
    rating: FeedbackRating;
  } | null>(null);
  const [commentText, setCommentText] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [comparisonByMsg, setComparisonByMsg] = useState<
    Record<
      string,
      {
        loading: boolean;
        style: ResponseStyle;
        content: string;
        citations: Citation[];
        tokenCount: number;
        error?: string;
      }
    >
  >({});

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const handleRatingClick = async (msg: ChatMessage, rating: FeedbackRating) => {
    if (rating === 'not_helpful' || msg.feedback?.rating !== rating) {
      setCommentTarget({ messageId: msg.id, rating });
      setCommentText(msg.feedback?.comment || '');
    } else {
      await onSubmitFeedback(msg.id, rating);
    }
  };

  const handleSendFeedback = async () => {
    if (!commentTarget) return;
    setSubmittingFeedback(true);
    try {
      await onSubmitFeedback(commentTarget.messageId, commentTarget.rating, commentText);
      setCommentTarget(null);
      setCommentText('');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleRunCompare = async (
    msgId: string,
    userPrompt: string,
    targetStyle: ResponseStyle
  ) => {
    if (!onCompareStyle || !userPrompt.trim()) return;
    setComparisonByMsg((prev) => ({
      ...prev,
      [msgId]: {
        loading: true,
        style: targetStyle,
        content: prev[msgId]?.content || '',
        citations: prev[msgId]?.citations || [],
        tokenCount: prev[msgId]?.tokenCount || 0,
      },
    }));
    try {
      const res = await onCompareStyle(userPrompt, targetStyle);
      setComparisonByMsg((prev) => ({
        ...prev,
        [msgId]: {
          loading: false,
          style: res.style,
          content: res.content,
          citations: res.citations,
          tokenCount: res.tokenCount,
        },
      }));
    } catch (err) {
      setComparisonByMsg((prev) => ({
        ...prev,
        [msgId]: {
          loading: false,
          style: targetStyle,
          content: '',
          citations: [],
          tokenCount: 0,
          error: err instanceof Error ? err.message : 'Unable to generate style comparison.',
        },
      }));
    }
  };

  return (
    <div className="space-y-6">
      <AnimatePresence initial={false}>
        {messages.map((msg, msgIndex) => {
          const isLatestAssistant =
            msg.role === 'assistant' && msgIndex === messages.length - 1 && !isStreaming;

          if (msg.role === 'user') {
            const isEditing = editingMsgId === msg.id;
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, x: 22, y: 8 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={{ duration: 0.24, ease: SLIDE_EASE }}
                className="group flex flex-col items-end gap-1"
              >
                {isEditing ? (
                  <div className="w-full max-w-[85%] rounded-2xl border border-indigo-400/70 bg-white/90 p-3 shadow-lg backdrop-blur-xl sm:max-w-[75%] dark:border-cyan-400/50 dark:bg-[#10162B]/92">
                    <MarkdownPromptEditor
                      rows={3}
                      compact
                      autoFocus
                      allowVariables={false}
                      value={editingText}
                      onChange={setEditingText}
                      ariaLabel="Edit message"
                      placeholder="Edit your prompt (supports Markdown)…"
                    />
                    <div className="mt-2 flex items-center justify-end gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="rounded-lg px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!editingText.trim() || isStreaming}
                        onClick={() => {
                          const next = editingText.trim();
                          setEditingMsgId(null);
                          if (next) onEditMessage(msg.id, next);
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                      >
                        Save &amp; re-run
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-white/25 bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-600 px-4 py-3 text-[15px] leading-relaxed text-white shadow-[0_12px_30px_-8px_rgba(79,70,229,0.48),inset_0_1px_0_rgba(255,255,255,0.3)] sm:max-w-[75%] dark:border-white/15 dark:from-indigo-500 dark:via-violet-600 dark:to-cyan-600">
                      <MarkdownContent content={msg.content} inverted />
                    </div>
                    <div className="flex items-center gap-2 px-1">
                      {!isStreaming && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditingText(msg.content);
                          }}
                          aria-label="Edit message and branch"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 opacity-0 transition-opacity hover:bg-white/70 hover:text-indigo-600 focus-visible:opacity-100 group-hover:opacity-100 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-cyan-400"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                      )}
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        You · {formatRelativeTime(msg.createdAt)}
                      </span>
                    </div>
                  </>
                )}
              </motion.div>
            );
          }

          const isCommenting = commentTarget?.messageId === msg.id;
          const precedingUser =
            msgIndex > 0 && messages[msgIndex - 1]?.role === 'user'
              ? messages[msgIndex - 1]
              : undefined;
          const comparison = comparisonByMsg[msg.id];
          const isPinned = pinnedMessageIds?.has(msg.id) ?? false;

          return (
            <motion.article
              key={msg.id}
              initial={{ opacity: 0, x: -20, y: 10 }}
              animate={{ opacity: 1, x: 0, y: 0 }}
              transition={{ duration: 0.28, ease: SLIDE_EASE }}
              className="rim-accent-top rounded-2xl rounded-tl-sm border border-white/80 bg-white/76 p-5 shadow-[0_10px_34px_-10px_rgba(30,41,59,0.1),inset_0_1px_0_rgba(255,255,255,0.88)] backdrop-blur-xl sm:p-6 dark:border-white/[0.11] dark:bg-[#10162B]/74 dark:shadow-[0_12px_36px_-10px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.08)]"
            >
              <div className="mb-3.5 flex items-center justify-between gap-3 border-b border-slate-200/60 pb-3 text-xs text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                <div className="flex items-center gap-2.5">
                  <AssistantMark />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Kestrel Assistant
                  </span>
                </div>
                <span className="font-mono text-[11px] tabular-nums">
                  {formatRelativeTime(msg.createdAt)}
                  {msg.tokenCount ? ` · ${msg.tokenCount} tokens` : ''}
                </span>
              </div>

              {msg.agentTrace && msg.agentTrace.length > 0 && (
                <AgentExecutionVisualizer steps={msg.agentTrace} />
              )}

              <MarkdownContent
                content={msg.content}
                citations={msg.citations}
                onInspectCitation={onInspectCitation}
              />

              {/* Source Citations */}
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-5 border-t border-slate-200/60 pt-3.5 dark:border-white/[0.08]">
                  <div className="mb-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Referenced sources ({msg.citations.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {msg.citations.map((cit, citIdx) => (
                      <CitationCard
                        key={cit.id}
                        citation={cit}
                        index={citIdx + 1}
                        onInspect={onInspectCitation}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Contextual Follow-Up Suggestions */}
              {isLatestAssistant && msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && (
                <div className="mt-4 border-t border-slate-200/60 pt-3.5 dark:border-white/[0.08]">
                  <div className="mb-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Suggested follow-ups
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {msg.followUpSuggestions.map((question) => (
                      <button
                        key={question}
                        type="button"
                        onClick={() => onSelectFollowUp(question)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3 py-1.5 text-left text-xs font-medium text-indigo-800 transition-all hover:border-indigo-400 hover:bg-indigo-100/80 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-cyan-400/25 dark:bg-cyan-500/10 dark:text-cyan-200 dark:hover:border-cyan-400/60 dark:hover:bg-cyan-500/20"
                      >
                        <span>{question}</span>
                        <ArrowRight className="h-3 w-3 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Answer-Scoped Action Controls */}
              <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-slate-200/60 pt-3 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => handleCopy(msg.id, msg.content)}
                  aria-label="Copy answer"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  {copiedId === msg.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-teal-600 dark:text-cyan-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onRegenerate(msg.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Regenerate
                </button>

                {onCompareStyle && precedingUser && (
                  <button
                    type="button"
                    onClick={() => {
                      if (comparison) {
                        setComparisonByMsg((prev) => {
                          const next = { ...prev };
                          delete next[msg.id];
                          return next;
                        });
                      } else {
                        void handleRunCompare(msg.id, precedingUser.content, 'technical');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                      comparison
                        ? 'bg-indigo-500/15 text-indigo-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                        : 'text-slate-600 hover:bg-white/75 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    <span>{comparison ? 'Hide compare' : 'Compare style'}</span>
                  </button>
                )}

                {onPinToBrief && (
                  <button
                    type="button"
                    onClick={() => onPinToBrief(msg, precedingUser?.content)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                      isPinned
                        ? 'bg-indigo-500/15 text-indigo-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                        : 'text-slate-600 hover:bg-white/75 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white'
                    }`}
                  >
                    <Bookmark className={`h-3.5 w-3.5 ${isPinned ? 'fill-current' : ''}`} />
                    <span>{isPinned ? 'Pinned' : 'Pin to brief'}</span>
                  </button>
                )}

                <div className="mx-1 h-3.5 w-px bg-slate-300/60 dark:bg-white/10" aria-hidden="true" />

                <button
                  type="button"
                  aria-label="Mark answer helpful"
                  onClick={() => handleRatingClick(msg, 'helpful')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                    msg.feedback?.rating === 'helpful'
                      ? 'bg-teal-500/15 text-teal-700 dark:bg-cyan-500/20 dark:text-cyan-300'
                      : 'text-slate-600 hover:bg-white/75 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span>Helpful</span>
                </button>

                <button
                  type="button"
                  aria-label="Mark answer not helpful"
                  onClick={() => handleRatingClick(msg, 'not_helpful')}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                    msg.feedback?.rating === 'not_helpful'
                      ? 'bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                      : 'text-slate-600 hover:bg-white/75 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <ThumbsDown className="h-3.5 w-3.5" />
                  <span>Not helpful</span>
                </button>
              </div>

              {comparison && precedingUser && (
                <div className="mt-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 text-xs dark:border-cyan-400/25 dark:bg-cyan-500/[0.05]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2.5 dark:border-white/[0.08]">
                    <div className="flex items-center gap-2">
                      <Columns2 className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Style Comparison Variant
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {(['balanced', 'concise', 'technical'] as ResponseStyle[]).map((styleOpt) => (
                        <button
                          key={styleOpt}
                          type="button"
                          onClick={() =>
                            void handleRunCompare(msg.id, precedingUser.content, styleOpt)
                          }
                          className={`rounded-lg px-2 py-1 text-[11px] font-medium capitalize transition-colors ${
                            comparison.style === styleOpt
                              ? 'bg-indigo-600 text-white dark:bg-cyan-500 dark:text-slate-950'
                              : 'text-slate-600 hover:bg-white/80 dark:text-slate-300 dark:hover:bg-white/[0.08]'
                          }`}
                        >
                          {styleOpt}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          setComparisonByMsg((prev) => {
                            const next = { ...prev };
                            delete next[msg.id];
                            return next;
                          })
                        }
                        aria-label="Close comparison"
                        className="ml-1 rounded p-1 text-slate-400 hover:bg-white/70 hover:text-slate-700 dark:hover:bg-white/[0.08]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {comparison.loading ? (
                    <div className="space-y-2 py-2">
                      <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-white/10" />
                      <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-white/10" />
                    </div>
                  ) : comparison.error ? (
                    <p className="text-rose-600 dark:text-rose-400">{comparison.error}</p>
                  ) : (
                    <div>
                      <MarkdownContent
                        content={comparison.content}
                        citations={comparison.citations}
                        onInspectCitation={onInspectCitation}
                      />
                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">
                          {comparison.style} · ~{comparison.tokenCount} tokens
                        </span>
                        {onPinToBrief && (
                          <button
                            type="button"
                            onClick={() =>
                              onPinToBrief(
                                {
                                  ...msg,
                                  id: `${msg.id}-${comparison.style}`,
                                  content: comparison.content,
                                  citations: comparison.citations,
                                },
                                `${precedingUser.content} (${comparison.style})`
                              )
                            }
                            className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                          >
                            <Bookmark className="h-3 w-3" />
                            Pin variant to brief
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isCommenting && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: SLIDE_EASE }}
                  className="mt-3 rounded-xl border border-white/70 bg-white/55 p-3.5 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#080C18]/65"
                >
                  <label
                    htmlFor={`feedback-comment-${msg.id}`}
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {commentTarget.rating === 'not_helpful'
                      ? 'What could be improved in this answer?'
                      : 'Optional note about what worked well'}
                  </label>
                  <textarea
                    id={`feedback-comment-${msg.id}`}
                    rows={2}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Share context for workspace administrators…"
                    className="mt-2 w-full rounded-lg border border-slate-200/90 bg-white/85 p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B]/80 dark:text-slate-100"
                  />
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCommentTarget(null)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white/80 dark:text-slate-300 dark:hover:bg-white/[0.08]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={submittingFeedback}
                      onClick={handleSendFeedback}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {submittingFeedback ? 'Saving…' : 'Submit feedback'}
                    </button>
                  </div>
                </motion.div>
              )}
            </motion.article>
          );
        })}

        {/* Live Streaming Assistant Response */}
        {isStreaming && (
          <motion.article
            key="streaming-message"
            initial={{ opacity: 0, x: -18, y: 8 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: SLIDE_EASE }}
            aria-live="polite"
            className="rim-accent-top rounded-2xl rounded-tl-sm border border-indigo-400/55 bg-white/72 p-5 shadow-[0_12px_36px_-10px_rgba(79,70,229,0.22)] backdrop-blur-2xl sm:p-6 dark:border-cyan-400/40 dark:bg-[#10162B]/72"
          >
            <div className="mb-3.5 flex items-center justify-between border-b border-slate-200/60 pb-3 text-xs text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
              <div className="flex items-center gap-2.5">
                <AssistantMark />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Kestrel Assistant
                </span>
                <span className="font-medium text-indigo-600 dark:text-cyan-400">Synthesizing…</span>
              </div>
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/75 bg-white/75 px-2.5 py-1 text-xs font-medium text-slate-700 backdrop-blur-md transition-colors hover:bg-white dark:border-white/10 dark:bg-white/[0.08] dark:text-slate-200"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop generating
              </button>
            </div>
            {liveAgentTrace.length > 0 && (
              <AgentExecutionVisualizer steps={liveAgentTrace} isLive />
            )}
            {streamingText ? (
              <MarkdownContent content={streamingText} />
            ) : (
              <div className="space-y-2.5 pt-1">
                <div className="shimmer-bar h-3.5 w-4/5 rounded-full bg-indigo-500/12 dark:bg-cyan-400/12" />
                <div className="shimmer-bar h-3.5 w-3/5 rounded-full bg-violet-500/12 dark:bg-indigo-400/12" />
                <div className="shimmer-bar h-3.5 w-2/5 rounded-full bg-cyan-500/12 dark:bg-violet-400/12" />
              </div>
            )}
          </motion.article>
        )}

        {/* Pending Queued Messages */}
        {queuedQuestions.map((item, idx) => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, x: 18, y: 6 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: SLIDE_EASE }}
            className="flex flex-col items-end gap-1.5"
          >
            <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-dashed border-indigo-400/70 bg-indigo-50/75 px-4 py-3 text-[15px] leading-relaxed text-indigo-950 backdrop-blur-md sm:max-w-[75%] dark:border-cyan-400/45 dark:bg-cyan-500/10 dark:text-slate-100">
              <p className="whitespace-pre-wrap">{item.prompt}</p>
            </div>
            <div className="flex items-center gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-cyan-400">
                <Clock className="h-3 w-3" />
                <span className="font-mono tabular-nums">Queued #{idx + 1}</span>
                <span>· Waiting for previous answer</span>
              </span>
              {onRemoveQueued && (
                <button
                  type="button"
                  onClick={() => onRemoveQueued(item.id)}
                  aria-label={`Cancel queued question ${idx + 1}`}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                >
                  <X className="h-3 w-3" />
                  Cancel
                </button>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* Plain-language Error State with Retry */}
      {streamError && !isStreaming && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: SLIDE_EASE }}
          role="alert"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/75 p-4 sm:flex-row sm:items-center dark:border-rose-500/30 dark:bg-rose-950/30"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Could not complete response
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{streamError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-[#101526] dark:text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </motion.div>
      )}
    </div>
  );
}
