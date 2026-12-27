import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { Citation } from '../../shared/types';
import { InlineCitationBadge } from './CitationCard';

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface InlineOptions {
  citations?: Citation[];
  onInspectCitation?: (citation: Citation) => void;
  highlightVariables?: boolean;
  inverted?: boolean;
}

function renderInline(text: string, opts: InlineOptions): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\)|\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}|\[\d+\])/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={idx}
          className={
            opts.inverted
              ? 'font-semibold text-white'
              : 'font-semibold text-slate-900 dark:text-white'
          }
        >
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
      return (
        <del key={idx} className="opacity-75 line-through">
          {part.slice(2, -2)}
        </del>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className={
            opts.inverted
              ? 'rounded-md bg-white/20 px-1.5 py-0.5 font-mono text-[0.9em] text-white'
              : 'rounded-md bg-indigo-50/90 px-1.5 py-0.5 font-mono text-[0.88em] text-indigo-900 dark:bg-indigo-500/15 dark:text-indigo-200'
          }
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (opts.highlightVariables && /^\{\{\s*[a-zA-Z0-9_.-]+\s*\}\}$/.test(part)) {
      return (
        <span
          key={idx}
          className={
            opts.inverted
              ? 'inline-block rounded-md bg-white/20 px-1.5 py-0.5 font-mono text-[0.88em] font-medium text-white'
              : 'inline-block rounded-md border border-cyan-300/70 bg-cyan-50/90 px-1.5 py-0.5 font-mono text-[0.86em] font-semibold text-cyan-800 dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-200'
          }
        >
          {part}
        </span>
      );
    }

    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (linkMatch) {
      const label = linkMatch[1];
      const href = linkMatch[2];
      if (isSafeHttpUrl(href)) {
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={
              opts.inverted
                ? 'underline decoration-white/70 underline-offset-2 hover:decoration-white'
                : 'font-medium text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-700 hover:decoration-indigo-600 dark:text-cyan-400 dark:decoration-cyan-500/50 dark:hover:text-cyan-300'
            }
          >
            {label}
          </a>
        );
      }
    }

    const citMatch = part.match(/^\[(\d+)\]$/);
    if (citMatch && opts.citations && opts.onInspectCitation) {
      const citIndex = Number(citMatch[1]) - 1;
      const citation = opts.citations[citIndex];
      if (citation) {
        return (
          <InlineCitationBadge
            key={idx}
            citation={citation}
            label={citMatch[1]}
            onInspect={opts.onInspectCitation}
          />
        );
      }
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-slate-200/80 bg-[#0B0E1A] text-slate-100 dark:border-white/[0.08]">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.03] px-3.5 py-1.5 text-xs text-slate-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check className="h-3 w-3 text-teal-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12.5px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Converts Markdown prompt text into clean single-line plain text for compact card previews.
 */
export function stripMarkdownPreview(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (block) => {
      const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
      return inner.trim();
    })
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '• ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function MarkdownContent({
  content,
  citations,
  onInspectCitation,
  highlightVariables = false,
  compact = false,
  inverted = false,
}: {
  content: string;
  citations?: Citation[];
  onInspectCitation?: (citation: Citation) => void;
  highlightVariables?: boolean;
  compact?: boolean;
  inverted?: boolean;
}) {
  const inlineOpts: InlineOptions = {
    citations,
    onInspectCitation,
    highlightVariables,
    inverted,
  };
  const segments = content.split(/(```[\s\S]*?```)/g);

  return (
    <div
      className={
        compact
          ? inverted
            ? 'space-y-1.5 text-[13px] leading-relaxed text-white'
            : 'space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200'
          : inverted
            ? 'space-y-2 text-[15px] leading-relaxed text-white'
            : 'space-y-3 text-[15px] leading-[1.65] text-slate-700 dark:text-slate-200'
      }
    >
      {segments.map((segment, segIdx) => {
        if (segment.startsWith('```') && segment.endsWith('```') && segment.length >= 6) {
          const inner = segment.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const language = firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner;
          return <CodeBlock key={segIdx} code={code.trimEnd()} language={language} />;
        }

        const blocks = segment
          .split(/\n{2,}/)
          .map((b) => b.trim())
          .filter(Boolean);

        return (
          <React.Fragment key={segIdx}>
            {blocks.map((block, bIdx) => {
              const lines = block.split('\n');

              if (/^([-*_]){3,}$/.test(block.trim())) {
                return (
                  <hr
                    key={bIdx}
                    className={
                      inverted
                        ? 'border-white/25'
                        : 'border-slate-200/80 dark:border-white/[0.1]'
                    }
                  />
                );
              }

              const isBulletList = lines.every((l) => /^[-*•]\s+/.test(l.trim()));
              const isNumberedList = lines.every((l) => /^\d+\.\s+/.test(l.trim()));
              const isBlockquote = lines.every((l) => /^>\s?/.test(l.trim()));

              if (isBlockquote) {
                return (
                  <blockquote
                    key={bIdx}
                    className={
                      inverted
                        ? 'border-l-2 border-white/60 pl-3 italic text-white/95'
                        : 'border-l-2 border-indigo-400 bg-indigo-50/40 py-1 pl-3 pr-2 italic text-slate-600 dark:border-cyan-400/70 dark:bg-cyan-500/[0.06] dark:text-slate-300'
                    }
                  >
                    {lines.map((l, lIdx) => (
                      <p key={lIdx}>{renderInline(l.trim().replace(/^>\s?/, ''), inlineOpts)}</p>
                    ))}
                  </blockquote>
                );
              }

              if (isBulletList) {
                return (
                  <ul
                    key={bIdx}
                    className={`list-disc space-y-1 pl-5 ${
                      inverted ? 'marker:text-white/80' : 'marker:text-indigo-500 dark:marker:text-cyan-400'
                    }`}
                  >
                    {lines.map((l, lIdx) => (
                      <li key={lIdx}>
                        {renderInline(l.trim().replace(/^[-*•]\s+/, ''), inlineOpts)}
                      </li>
                    ))}
                  </ul>
                );
              }

              if (isNumberedList) {
                return (
                  <ol
                    key={bIdx}
                    className={`list-decimal space-y-1 pl-5 ${
                      inverted ? 'marker:text-white/80' : 'marker:text-indigo-500 dark:marker:text-cyan-400'
                    }`}
                  >
                    {lines.map((l, lIdx) => (
                      <li key={lIdx}>
                        {renderInline(l.trim().replace(/^\d+\.\s+/, ''), inlineOpts)}
                      </li>
                    ))}
                  </ol>
                );
              }

              if (block.startsWith('### ')) {
                return (
                  <h4
                    key={bIdx}
                    className={`pt-0.5 font-semibold ${
                      compact ? 'text-[12.5px]' : 'text-base'
                    } ${inverted ? 'text-white' : 'text-slate-900 dark:text-white'}`}
                  >
                    {renderInline(block.slice(4), inlineOpts)}
                  </h4>
                );
              }
              if (block.startsWith('## ')) {
                return (
                  <h3
                    key={bIdx}
                    className={`pt-0.5 font-semibold ${
                      compact ? 'text-[13px]' : 'text-lg'
                    } ${inverted ? 'text-white' : 'text-slate-900 dark:text-white'}`}
                  >
                    {renderInline(block.slice(3), inlineOpts)}
                  </h3>
                );
              }
              if (block.startsWith('# ')) {
                return (
                  <h2
                    key={bIdx}
                    className={`pt-0.5 font-bold ${
                      compact ? 'text-sm' : 'text-xl'
                    } ${inverted ? 'text-white' : 'text-slate-900 dark:text-white'}`}
                  >
                    {renderInline(block.slice(2), inlineOpts)}
                  </h2>
                );
              }

              return (
                <p key={bIdx} className="whitespace-pre-wrap">
                  {renderInline(block, inlineOpts)}
                </p>
              );
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
}
