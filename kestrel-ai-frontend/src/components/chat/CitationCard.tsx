import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, FileText, Globe } from 'lucide-react';
import type { Citation } from '../../shared/types';
import { SourceTypeIcon } from './SourceDrawer';

interface PopoverCoords {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
}

const POPOVER_WIDTH = 336;
const VIEWPORT_MARGIN = 14;
const VERTICAL_GAP = 10;

function computePopoverCoords(triggerEl: HTMLElement): PopoverCoords {
  const rect = triggerEl.getBoundingClientRect();
  const estimatedHeight = 204;
  const placeAbove = rect.top > estimatedHeight + VIEWPORT_MARGIN + VERTICAL_GAP;

  const rawLeft = rect.left + rect.width / 2 - POPOVER_WIDTH / 2;
  const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(VIEWPORT_MARGIN, rawLeft), maxLeft);

  const top = placeAbove ? rect.top - VERTICAL_GAP : rect.bottom + VERTICAL_GAP;
  return {
    top,
    left,
    placement: placeAbove ? 'top' : 'bottom',
  };
}

function QuickPeekPopover({
  id,
  citation,
  index,
  coords,
  onMouseEnter,
  onMouseLeave,
  onInspect,
}: {
  id: string;
  citation: Citation;
  index?: number;
  coords: PopoverCoords;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onInspect: (citation: Citation) => void;
}) {
  return createPortal(
    <div
      id={id}
      role="tooltip"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        position: 'fixed',
        top: coords.top,
        left: coords.left,
        width: `min(${POPOVER_WIDTH}px, calc(100vw - ${VIEWPORT_MARGIN * 2}px))`,
        transform: coords.placement === 'top' ? 'translateY(-100%)' : 'translateY(0)',
      }}
      className="z-50 rounded-2xl border border-white/85 bg-white/95 p-3.5 text-left shadow-[0_20px_48px_-12px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl dark:border-white/[0.14] dark:bg-[#0D1326]/95 dark:shadow-[0_24px_54px_-12px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]"
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex min-w-0 items-center gap-1.5">
          <SourceTypeIcon type={citation.sourceType} />
          <span className="truncate font-medium text-slate-700 dark:text-slate-200">
            {citation.sourceName}
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{citation.section}</span>
        </div>
        {typeof index === 'number' && (
          <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded bg-indigo-50 px-1 font-mono text-[10px] font-semibold tabular-nums text-indigo-700 dark:bg-cyan-500/20 dark:text-cyan-300">
            {index}
          </span>
        )}
      </div>

      <h4 className="mt-1.5 line-clamp-1 text-xs font-semibold text-slate-900 dark:text-white">
        {citation.documentTitle}
      </h4>

      <blockquote className="mt-2 border-l-2 border-indigo-500/75 pl-2.5 text-xs leading-relaxed text-slate-600 dark:border-cyan-400/75 dark:text-slate-300">
        <p className="line-clamp-4">{citation.excerpt}</p>
      </blockquote>

      <div className="mt-2.5 flex items-center justify-between border-t border-slate-200/70 pt-2 dark:border-white/[0.08]">
        <span className="text-[11px] text-slate-400 dark:text-slate-500">Quick peek</span>
        <button
          type="button"
          onClick={() => onInspect(citation)}
          className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-indigo-600 transition-colors hover:text-indigo-700 dark:text-cyan-400 dark:hover:text-cyan-300"
        >
          <span>Open full source</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>
    </div>,
    document.body
  );
}

function useQuickPeek(triggerRef: React.RefObject<HTMLButtonElement | null>) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const updateCoords = () => {
    if (!triggerRef.current) return;
    setCoords(computePopoverCoords(triggerRef.current));
  };

  const handleOpenSoon = (immediate = false) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (immediate) {
      updateCoords();
      setOpen(true);
      return;
    }
    if (open) {
      updateCoords();
      return;
    }
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
    }
    openTimerRef.current = window.setTimeout(() => {
      updateCoords();
      setOpen(true);
    }, 110);
  };

  const handleCloseSoon = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 150);
  };

  const handleCloseImmediate = () => {
    clearTimers();
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => updateCoords();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseImmediate();
      }
    };
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => clearTimers, []);

  return {
    open,
    coords,
    handleOpenSoon,
    handleCloseSoon,
    handleCloseImmediate,
  };
}

export function CitationCard({
  citation,
  index,
  onInspect,
}: {
  citation: Citation;
  index: number;
  onInspect: (citation: Citation) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const { open, coords, handleOpenSoon, handleCloseSoon, handleCloseImmediate } =
    useQuickPeek(triggerRef);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-describedby={open ? popoverId : undefined}
        onMouseEnter={() => handleOpenSoon(false)}
        onMouseLeave={handleCloseSoon}
        onFocus={() => handleOpenSoon(true)}
        onBlur={handleCloseSoon}
        onClick={() => {
          handleCloseImmediate();
          onInspect(citation);
        }}
        className="group inline-flex max-w-full items-center gap-2 rounded-xl border border-white/75 bg-white/55 px-3 py-1.5 text-left text-xs backdrop-blur-md transition-all hover:border-indigo-400/70 hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-white/[0.1] dark:bg-white/[0.05] dark:hover:border-cyan-400/50 dark:hover:bg-cyan-500/10"
      >
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-indigo-50 px-1 font-mono text-[10px] font-semibold tabular-nums text-indigo-700 dark:bg-cyan-500/20 dark:text-cyan-300">
          {index}
        </span>
        {citation.citationType === 'api' ? (
          <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-cyan-400" />
        )}
        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
          {citation.documentTitle}
        </span>
        <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
          · {citation.sourceName}
        </span>
        <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-indigo-600 dark:group-hover:text-cyan-400" />
      </button>

      {open && coords && (
        <QuickPeekPopover
          id={popoverId}
          citation={citation}
          index={index}
          coords={coords}
          onMouseEnter={() => handleOpenSoon(true)}
          onMouseLeave={handleCloseSoon}
          onInspect={(c) => {
            handleCloseImmediate();
            onInspect(c);
          }}
        />
      )}
    </>
  );
}

export function InlineCitationBadge({
  citation,
  label,
  onInspect,
}: {
  citation: Citation;
  label: string;
  onInspect: (citation: Citation) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const { open, coords, handleOpenSoon, handleCloseSoon, handleCloseImmediate } =
    useQuickPeek(triggerRef);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-describedby={open ? popoverId : undefined}
        aria-label={`Inspect citation ${label}: ${citation.documentTitle}`}
        onMouseEnter={() => handleOpenSoon(false)}
        onMouseLeave={handleCloseSoon}
        onFocus={() => handleOpenSoon(true)}
        onBlur={handleCloseSoon}
        onClick={() => {
          handleCloseImmediate();
          onInspect(citation);
        }}
        className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-0.5 items-center justify-center rounded-md border border-indigo-300/80 bg-indigo-50/90 px-1 font-mono text-[11px] font-semibold tabular-nums text-indigo-700 transition-colors hover:border-indigo-500 hover:bg-indigo-600 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-300 dark:hover:bg-cyan-400 dark:hover:text-slate-950"
      >
        {label}
      </button>

      {open && coords && (
        <QuickPeekPopover
          id={popoverId}
          citation={citation}
          index={Number(label) || undefined}
          coords={coords}
          onMouseEnter={() => handleOpenSoon(true)}
          onMouseLeave={handleCloseSoon}
          onInspect={(c) => {
            handleCloseImmediate();
            onInspect(c);
          }}
        />
      )}
    </>
  );
}
