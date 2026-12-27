import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ListChecks,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ResearchPlaybook } from '../../shared/types';
import { MarkdownPromptEditor } from '../common/MarkdownPromptEditor';

export const BUILT_IN_PLAYBOOKS: ResearchPlaybook[] = [
  {
    id: 'pb-arch-resilience',
    title: 'Architecture & Resilience Audit',
    description:
      'Runs a 3-step sequential investigation across real-time WebSocket delivery, gateway circuit breakers, and streaming SLOs.',
    category: 'Technical',
    steps: [
      'Summarize our WebSocket notification delivery lifecycle, including reconnection backoff and duplicate event IDs.',
      'Explain upstream API failure modes, rate limits, and circuit-breaker cooldown policies across the edge gateway.',
      'List all accessibility rules for notification toasts, drawers, and keyboard focus management.',
    ],
  },
  {
    id: 'pb-security-rbac',
    title: 'Security & RBAC Readiness Review',
    description:
      'Audits server-side permission gates, secret vault boundaries, and immutable audit trail requirements.',
    category: 'Security',
    steps: [
      'What are the server-side authorization boundaries and audit rules for administrative routes?',
      'How are data source credentials, OAuth tokens, and DSNs isolated from browser sessions?',
      'Which recurring customer support tickets relate to SAML metadata rotation and workspace source permissions?',
    ],
  },
  {
    id: 'pb-telemetry-ops',
    title: 'Telemetry KPI & Triage Briefing',
    description:
      'Synthesizes Weekly Active Users, token accounting, role quotas, and the 48-hour negative feedback triage SLA.',
    category: 'Operations',
    steps: [
      'Explain how Weekly Active Users (WAU) and total token usage are calculated across reporting windows.',
      'How does the 48-hour negative feedback triage workflow operate and connect to support escalations?',
      'Research and synthesize overlapping dependencies across Platform Architecture Wiki, Security Handbook, and Product Telemetry.',
    ],
  },
];

export function ResearchPlaybooksModal({
  open,
  onClose,
  onRunPlaybook,
}: {
  open: boolean;
  onClose: () => void;
  onRunPlaybook: (steps: string[], title: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(BUILT_IN_PLAYBOOKS[0].id);
  const [editableSteps, setEditableSteps] = useState<string[]>(BUILT_IN_PLAYBOOKS[0].steps);
  const [customTitle, setCustomTitle] = useState(BUILT_IN_PLAYBOOKS[0].title);
  const [newStepText, setNewStepText] = useState('');

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const selectPlaybook = (pb: ResearchPlaybook) => {
    setSelectedId(pb.id);
    setCustomTitle(pb.title);
    setEditableSteps([...pb.steps]);
  };

  const startCustomPlaybook = () => {
    setSelectedId('custom');
    setCustomTitle('Custom Research Queue');
    setEditableSteps(['']);
  };

  const handleAddStep = () => {
    const trimmed = newStepText.trim();
    if (!trimmed) {
      setEditableSteps((prev) => [...prev, '']);
      return;
    }
    setEditableSteps((prev) => [...prev, trimmed]);
    setNewStepText('');
  };

  const validSteps = editableSteps.map((s) => s.trim()).filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playbooks-modal-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/92 shadow-[0_24px_70px_-15px_rgba(15,23,42,0.35)] backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#0D1326]/95">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 px-6 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-xs">
              <ListChecks className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="playbooks-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Multi-Step Research Playbooks
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Queue structured multi-question investigations and run them sequentially without collisions.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close research playbooks"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 md:grid-cols-[260px_1fr]">
          {/* Playbook Selector */}
          <aside className="space-y-2 border-b border-slate-200/70 bg-slate-50/65 p-3.5 md:border-b-0 md:border-r dark:border-white/[0.08] dark:bg-white/[0.02]">
            {BUILT_IN_PLAYBOOKS.map((pb) => {
              const active = selectedId === pb.id;
              return (
                <button
                  key={pb.id}
                  type="button"
                  onClick={() => selectPlaybook(pb)}
                  className={`w-full rounded-xl border p-3 text-left text-xs transition-all ${
                    active
                      ? 'border-indigo-500/60 bg-indigo-50/90 text-indigo-950 shadow-2xs dark:border-cyan-400/45 dark:bg-cyan-500/15 dark:text-white'
                      : 'border-slate-200/80 bg-white/75 text-slate-700 hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-indigo-600 dark:text-cyan-400">
                      {pb.category}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {pb.steps.length} steps
                    </span>
                  </div>
                  <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {pb.title}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {pb.description}
                  </p>
                </button>
              );
            })}

            <button
              type="button"
              onClick={startCustomPlaybook}
              className={`flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2.5 text-xs font-semibold transition-colors ${
                selectedId === 'custom'
                  ? 'border-indigo-500 bg-indigo-50/80 text-indigo-700 dark:border-cyan-400 dark:bg-cyan-500/15 dark:text-cyan-300'
                  : 'border-slate-300 text-slate-600 hover:border-indigo-400 hover:text-indigo-600 dark:border-white/15 dark:text-slate-300 dark:hover:border-cyan-400/50 dark:hover:text-cyan-300'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Build custom sequence
            </button>
          </aside>

          {/* Editable Queue Steps */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {customTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Edit or add prompts below. Step 1 starts right away; remaining steps wait in the queue.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {validSteps.length} step{validSteps.length === 1 ? '' : 's'} ready
              </span>
            </div>

            <div className="space-y-2.5">
              {editableSteps.map((step, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200/85 bg-white/80 p-2.5 dark:border-white/[0.09] dark:bg-white/[0.04]"
                >
                  <span className="mt-1.5 inline-flex h-5 min-w-[24px] shrink-0 items-center justify-center rounded-md bg-indigo-50 font-mono text-[11px] font-semibold tabular-nums text-indigo-700 dark:bg-cyan-500/15 dark:text-cyan-300">
                    {idx + 1}
                  </span>
                  <MarkdownPromptEditor
                    rows={2}
                    compact
                    allowVariables
                    value={step}
                    onChange={(val) =>
                      setEditableSteps((prev) => prev.map((s, i) => (i === idx ? val : s)))
                    }
                    placeholder={`Step ${idx + 1} question (supports Markdown)…`}
                    ariaLabel={`Playbook step ${idx + 1}`}
                    className="min-w-0 flex-1"
                  />
                  {editableSteps.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditableSteps((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove step ${idx + 1}`}
                      className="mt-1 rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={newStepText}
                onChange={(e) => setNewStepText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddStep();
                  }
                }}
                placeholder="Add another queued follow-up question…"
                aria-label="Add step to playbook"
                className="min-w-0 flex-1 rounded-xl border border-slate-200/90 bg-white/85 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddStep}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                Add step
              </button>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-200/70 pt-4 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={validSteps.length === 0}
                onClick={() => {
                  onRunPlaybook(validSteps, customTitle);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                Queue &amp; run {validSteps.length} step{validSteps.length === 1 ? '' : 's'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
