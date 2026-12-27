import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  GitBranch,
  Globe,
  Loader2,
  MinusCircle,
  Sparkles,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { AgentExecutionStep, AgentStepStatus } from '../../shared/types';

function StepStatusIcon({ status }: { status: AgentStepStatus }) {
  switch (status) {
    case 'running':
      return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-600 dark:text-cyan-400" />;
    case 'completed':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />;
    case 'error':
      return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />;
    case 'skipped':
      return <MinusCircle className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />;
    default:
      return <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-300 dark:bg-slate-600" />;
  }
}

function StepKindIcon({ kind }: { kind: AgentExecutionStep['kind'] }) {
  switch (kind) {
    case 'router':
      return <GitBranch className="h-3 w-3 text-violet-600 dark:text-violet-400" />;
    case 'rag':
      return <Database className="h-3 w-3 text-indigo-600 dark:text-cyan-400" />;
    case 'api':
      return <Globe className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />;
    case 'synthesis':
      return <Sparkles className="h-3 w-3 text-cyan-600 dark:text-cyan-300" />;
  }
}

function laneBorderClass(status: AgentStepStatus) {
  switch (status) {
    case 'running':
      return 'border-indigo-400/65 bg-indigo-50/70 dark:border-cyan-400/45 dark:bg-cyan-500/[0.08]';
    case 'completed':
      return 'border-emerald-300/70 bg-white/75 dark:border-emerald-500/25 dark:bg-white/[0.04]';
    case 'error':
      return 'border-rose-300/80 bg-rose-50/75 dark:border-rose-500/35 dark:bg-rose-950/30';
    case 'skipped':
      return 'border-slate-200/75 bg-slate-50/60 opacity-75 dark:border-white/[0.07] dark:bg-white/[0.02]';
    default:
      return 'border-slate-200/75 bg-white/55 dark:border-white/[0.08] dark:bg-white/[0.02]';
  }
}

export function AgentExecutionVisualizer({
  steps,
  isLive = false,
}: {
  steps: AgentExecutionStep[];
  isLive?: boolean;
}) {
  const [expanded, setExpanded] = useState(isLive);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (isLive) {
      setExpanded(true);
    }
  }, [isLive]);

  useEffect(() => {
    if (!isLive) return;
    const start = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 80);
    return () => window.clearInterval(id);
  }, [isLive]);

  if (!steps || steps.length === 0) return null;

  const routerStep = steps.find((s) => s.kind === 'router');
  const parallelSteps = steps.filter((s) => s.kind === 'rag' || s.kind === 'api');
  const synthesisStep = steps.find((s) => s.kind === 'synthesis');

  const apiSteps = steps.filter((s) => s.kind === 'api');
  const errorCount = steps.filter((s) => s.status === 'error').length;
  const runningCount = steps.filter((s) => s.status === 'running').length;
  const completedParallelMs = parallelSteps.reduce(
    (max, s) => (typeof s.latencyMs === 'number' && s.latencyMs > max ? s.latencyMs : max),
    0
  );
  const totalSummaryMs = isLive
    ? elapsedMs
    : completedParallelMs + (synthesisStep?.latencyMs || 0);

  return (
    <div
      className={`mb-4 overflow-hidden rounded-xl border transition-colors ${
        isLive
          ? 'border-indigo-400/50 bg-gradient-to-br from-indigo-50/75 via-white/75 to-emerald-50/55 dark:border-cyan-400/35 dark:from-indigo-500/[0.08] dark:via-[#0D1326]/70 dark:to-emerald-500/[0.06]'
          : 'border-slate-200/80 bg-slate-50/65 dark:border-white/[0.08] dark:bg-white/[0.03]'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-[11.5px] transition-colors hover:bg-white/40 dark:hover:bg-white/[0.04]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
          )}
          <Cpu
            className={`h-3.5 w-3.5 shrink-0 ${
              isLive ? 'text-indigo-600 dark:text-cyan-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          />
          <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
            {isLive ? 'Parallel Agent Execution' : 'Agent execution trace'}
          </span>
          {apiSteps.length > 0 && (
            <span className="whitespace-nowrap font-mono text-[10.5px] text-emerald-700 dark:text-emerald-400">
              · {apiSteps.length} live API{apiSteps.length === 1 ? '' : 's'}
            </span>
          )}
          {runningCount > 0 && (
            <span className="whitespace-nowrap text-[10.5px] font-medium text-indigo-600 dark:text-cyan-400">
              · {runningCount} active
            </span>
          )}
          {errorCount > 0 && (
            <span className="whitespace-nowrap text-[10.5px] font-medium text-rose-600 dark:text-rose-400">
              · {errorCount} error{errorCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          {totalSummaryMs > 0 ? `${totalSummaryMs} ms` : '…'}
        </span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-slate-200/70 dark:border-white/[0.07]"
          >
            <div className="space-y-2.5 p-3">
              {/* Router Step */}
              {routerStep && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-white/70 px-3 py-1.5 text-[11px] dark:border-white/[0.08] dark:bg-white/[0.03]">
                  <div className="flex min-w-0 items-center gap-2">
                    <StepStatusIcon status={routerStep.status} />
                    <StepKindIcon kind={routerStep.kind} />
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {routerStep.label}
                    </span>
                    {routerStep.detail && (
                      <span className="truncate text-slate-500 dark:text-slate-400">
                        {routerStep.detail}
                      </span>
                    )}
                  </div>
                  {typeof routerStep.latencyMs === 'number' && (
                    <span className="shrink-0 font-mono tabular-nums text-slate-400">
                      {routerStep.latencyMs} ms
                    </span>
                  )}
                </div>
              )}

              {/* Parallel Retrieval Lanes */}
              {parallelSteps.length > 0 && (
                <div className="relative pl-4">
                  <div
                    aria-hidden="true"
                    className="absolute bottom-2 left-1.5 top-2 w-px bg-gradient-to-b from-indigo-400/60 via-emerald-400/60 to-cyan-400/60 dark:from-cyan-400/45 dark:via-emerald-400/45 dark:to-indigo-400/45"
                  />
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {parallelSteps.map((step) => (
                      <div
                        key={step.id}
                        className={`flex flex-col justify-between gap-1 rounded-lg border px-3 py-2 text-[11px] transition-colors ${laneBorderClass(
                          step.status
                        )}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <StepStatusIcon status={step.status} />
                            <StepKindIcon kind={step.kind} />
                            <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                              {step.label}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums">
                            {step.cached && (
                              <span className="text-cyan-700 dark:text-cyan-300">cached</span>
                            )}
                            {typeof step.httpStatus === 'number' && (
                              <span
                                className={
                                  step.httpStatus >= 200 && step.httpStatus < 300
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }
                              >
                                {step.httpStatus}
                              </span>
                            )}
                            {typeof step.latencyMs === 'number' && (
                              <span className="text-slate-500 dark:text-slate-400">
                                {step.latencyMs}ms
                              </span>
                            )}
                          </div>
                        </div>
                        {step.error ? (
                          <p className="truncate text-[10.5px] text-rose-600 dark:text-rose-300" title={step.error}>
                            {step.error}
                          </p>
                        ) : step.detail ? (
                          <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400" title={step.detail}>
                            {step.detail}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Synthesis Step */}
              {synthesisStep && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px] ${laneBorderClass(
                    synthesisStep.status
                  )}`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <StepStatusIcon status={synthesisStep.status} />
                    <StepKindIcon kind={synthesisStep.kind} />
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {synthesisStep.label}
                    </span>
                    {synthesisStep.detail && (
                      <span className="truncate text-slate-500 dark:text-slate-400">
                        {synthesisStep.detail}
                      </span>
                    )}
                  </div>
                  {typeof synthesisStep.latencyMs === 'number' && (
                    <span className="shrink-0 font-mono tabular-nums text-slate-400">
                      {synthesisStep.latencyMs} ms
                    </span>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
