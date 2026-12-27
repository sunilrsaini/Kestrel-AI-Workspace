import { useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
  Trash2,
} from 'lucide-react';
import type { PinnedBriefItem } from '../../shared/types';
import { Drawer, formatRelativeTime } from '../common/UIStates';

export function ResearchBriefDrawer({
  open,
  onClose,
  items,
  onUpdateNote,
  onRemoveItem,
  onClearAll,
}: {
  open: boolean;
  onClose: () => void;
  items: PinnedBriefItem[];
  onUpdateNote: (id: string, note: string) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const buildBriefMarkdown = () => {
    const lines: string[] = [
      '# Kestrel Research Brief',
      `Compiled: ${new Date().toISOString()}`,
      '',
    ];
    items.forEach((item, idx) => {
      lines.push(`## ${idx + 1}. ${item.title}`);
      lines.push(item.content);
      if (item.note.trim()) {
        lines.push('');
        lines.push(`**Analyst Note:** ${item.note.trim()}`);
      }
      if (item.citations && item.citations.length > 0) {
        lines.push('');
        lines.push('**Sources:**');
        item.citations.forEach((c, cIdx) => {
          lines.push(`- [${cIdx + 1}] ${c.documentTitle} (${c.sourceName} · ${c.section})`);
        });
      }
      lines.push('');
    });
    return lines.join('\n');
  };

  const handleCopyMarkdown = async () => {
    if (items.length === 0) return;
    await navigator.clipboard.writeText(buildBriefMarkdown());
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadMarkdown = () => {
    if (items.length === 0) return;
    const blob = new Blob([buildBriefMarkdown()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kestrel-research-brief-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      widthClass="max-w-lg"
      title="Research Brief"
      subtitle={`${items.length} pinned finding${items.length === 1 ? '' : 's'} · Saved to workspace`}
      footer={
        items.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClearAll}
              className="text-xs font-medium text-slate-500 transition-colors hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
            >
              Clear brief
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-teal-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Markdown'}
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:brightness-110"
              >
                <Download className="h-3.5 w-3.5" />
                Export .md
              </button>
            </div>
          </div>
        ) : undefined
      }
    >
      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 px-6 py-12 text-center dark:border-white/10">
          <Bookmark className="mb-3 h-7 w-7 text-indigo-500 dark:text-cyan-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Your research brief is empty
          </h3>
          <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Click <strong>Pin to brief</strong> on any assistant answer to collect verified findings,
            add analyst notes, and export a single Markdown report.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200/85 bg-white/75 p-4 text-xs shadow-2xs dark:border-white/[0.09] dark:bg-white/[0.04]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold tabular-nums text-indigo-600 dark:text-cyan-400">
                      #{idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  aria-label={`Remove pinned finding ${idx + 1}`}
                  className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <p className="mt-2.5 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200/70 bg-slate-50/75 p-3 leading-relaxed text-slate-700 dark:border-white/[0.07] dark:bg-white/[0.03] dark:text-slate-200">
                {item.content}
              </p>

              {item.citations && item.citations.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {item.citations.map((cit, cIdx) => (
                    <span key={cit.id} className="inline-flex items-center gap-1">
                      <FileText className="h-3 w-3 text-indigo-500 dark:text-cyan-400" />
                      <span className="font-mono">[{cIdx + 1}]</span>
                      <span className="truncate">{cit.documentTitle}</span>
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-3">
                <label
                  htmlFor={`brief-note-${item.id}`}
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Analyst note
                </label>
                <textarea
                  id={`brief-note-${item.id}`}
                  rows={2}
                  value={item.note}
                  onChange={(e) => onUpdateNote(item.id, e.target.value)}
                  placeholder="Add takeaway, action item, or stakeholder note…"
                  className="mt-1 w-full rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-slate-100"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}
