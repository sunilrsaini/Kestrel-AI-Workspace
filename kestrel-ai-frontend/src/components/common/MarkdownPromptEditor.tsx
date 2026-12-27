import React, { useMemo, useRef, useState } from 'react';
import {
  Bold,
  Braces,
  Code,
  Columns2,
  Eye,
  FileCode2,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  PenLine,
  Quote,
} from 'lucide-react';
import { MarkdownContent } from '../chat/MarkdownContent';

export type MarkdownEditorMode = 'write' | 'split' | 'preview';

export interface MarkdownPromptEditorProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  rows?: number;
  required?: boolean;
  autoFocus?: boolean;
  compact?: boolean;
  allowVariables?: boolean;
  defaultMode?: MarkdownEditorMode;
  className?: string;
}

type FormatAction =
  | 'bold'
  | 'italic'
  | 'heading'
  | 'bullet'
  | 'numbered'
  | 'quote'
  | 'code'
  | 'codeblock'
  | 'link'
  | 'hr'
  | 'variable';

function extractVariables(text: string): string[] {
  const found: string[] = [];
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (!found.includes(match[1])) {
      found.push(match[1]);
    }
  }
  return found;
}

export function applyMarkdownFormat(
  textarea: HTMLTextAreaElement,
  value: string,
  action: FormatAction
): { nextValue: string; nextSelectionStart: number; nextSelectionEnd: number } {
  const start = textarea.selectionStart ?? value.length;
  const end = textarea.selectionEnd ?? value.length;
  const selected = value.slice(start, end);
  const before = value.slice(0, start);
  const after = value.slice(end);

  const wrap = (prefix: string, suffix: string, fallback: string) => {
    const body = selected || fallback;
    const nextValue = `${before}${prefix}${body}${suffix}${after}`;
    return {
      nextValue,
      nextSelectionStart: start + prefix.length,
      nextSelectionEnd: start + prefix.length + body.length,
    };
  };

  const prefixLines = (prefixFn: (line: string, index: number) => string, fallback: string) => {
    if (!selected) {
      const needsNewline = before.length > 0 && !before.endsWith('\n');
      const lead = needsNewline ? '\n' : '';
      const token = prefixFn(fallback, 0);
      const nextValue = `${before}${lead}${token}${after}`;
      const cursorStart = before.length + lead.length + token.indexOf(fallback);
      return {
        nextValue,
        nextSelectionStart: cursorStart,
        nextSelectionEnd: cursorStart + fallback.length,
      };
    }

    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEndRaw = value.indexOf('\n', end);
    const lineEnd = lineEndRaw === -1 ? value.length : lineEndRaw;
    const block = value.slice(lineStart, lineEnd);
    const formatted = block
      .split('\n')
      .map((line, i) => prefixFn(line, i))
      .join('\n');
    const nextValue = `${value.slice(0, lineStart)}${formatted}${value.slice(lineEnd)}`;
    return {
      nextValue,
      nextSelectionStart: lineStart,
      nextSelectionEnd: lineStart + formatted.length,
    };
  };

  switch (action) {
    case 'bold':
      return wrap('**', '**', 'bold text');
    case 'italic':
      return wrap('*', '*', 'italic text');
    case 'code':
      return wrap('`', '`', 'code');
    case 'variable':
      return wrap('{{', '}}', 'variable_name');
    case 'heading':
      return prefixLines((line) => (line.startsWith('## ') ? line : `## ${line}`), 'Section heading');
    case 'bullet':
      return prefixLines((line) => (/^[-*]\s+/.test(line) ? line : `- ${line}`), 'Bullet point');
    case 'numbered':
      return prefixLines(
        (line, idx) => (/^\d+\.\s+/.test(line) ? line : `${idx + 1}. ${line}`),
        'First step'
      );
    case 'quote':
      return prefixLines((line) => (line.startsWith('> ') ? line : `> ${line}`), 'Key instruction');
    case 'codeblock': {
      const body = selected || 'paste snippet or JSON schema here';
      const needsLead = before.length > 0 && !before.endsWith('\n');
      const needsTrail = after.length > 0 && !after.startsWith('\n');
      const prefix = `${needsLead ? '\n' : ''}\`\`\`text\n`;
      const suffix = `\n\`\`\`${needsTrail ? '\n' : ''}`;
      const nextValue = `${before}${prefix}${body}${suffix}${after}`;
      return {
        nextValue,
        nextSelectionStart: before.length + prefix.length,
        nextSelectionEnd: before.length + prefix.length + body.length,
      };
    }
    case 'link': {
      const label = selected || 'link text';
      const urlPlaceholder = 'https://example.com';
      const inserted = `[${label}](${urlPlaceholder})`;
      const nextValue = `${before}${inserted}${after}`;
      const urlStart = start + label.length + 3;
      return {
        nextValue,
        nextSelectionStart: urlStart,
        nextSelectionEnd: urlStart + urlPlaceholder.length,
      };
    }
    case 'hr': {
      const needsLead = before.length > 0 && !before.endsWith('\n');
      const token = `${needsLead ? '\n\n' : ''}---\n\n`;
      const nextValue = `${before}${token}${after}`;
      const pos = before.length + token.length;
      return { nextValue, nextSelectionStart: pos, nextSelectionEnd: pos };
    }
  }
}

export function MarkdownPromptToolbar({
  textareaRef,
  value,
  onChange,
  compact = false,
  allowVariables = true,
  className = '',
}: {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
  allowVariables?: boolean;
  className?: string;
}) {
  const triggerFormat = (action: FormatAction) => {
    const el = textareaRef.current;
    if (!el) return;
    const { nextValue, nextSelectionStart, nextSelectionEnd } = applyMarkdownFormat(
      el,
      value,
      action
    );
    onChange(nextValue);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextSelectionStart, nextSelectionEnd);
    });
  };

  const fullTools: Array<{
    action: FormatAction;
    label: string;
    shortcut?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { action: 'bold', label: 'Bold', shortcut: 'Ctrl/⌘+B', icon: Bold },
    { action: 'italic', label: 'Italic', shortcut: 'Ctrl/⌘+I', icon: Italic },
    { action: 'heading', label: 'Heading', icon: Heading2 },
    { action: 'bullet', label: 'Bullet list', icon: List },
    { action: 'numbered', label: 'Numbered list', icon: ListOrdered },
    { action: 'quote', label: 'Blockquote', icon: Quote },
    { action: 'code', label: 'Inline code', icon: Code },
    { action: 'codeblock', label: 'Code block', icon: FileCode2 },
    { action: 'link', label: 'Insert link', shortcut: 'Ctrl/⌘+K', icon: Link2 },
    { action: 'hr', label: 'Divider', icon: Minus },
  ];

  const compactTools: typeof fullTools = [
    { action: 'bold', label: 'Bold', shortcut: 'Ctrl/⌘+B', icon: Bold },
    { action: 'italic', label: 'Italic', shortcut: 'Ctrl/⌘+I', icon: Italic },
    { action: 'bullet', label: 'Bullet list', icon: List },
    { action: 'numbered', label: 'Numbered list', icon: ListOrdered },
    { action: 'code', label: 'Inline code', icon: Code },
    { action: 'link', label: 'Insert link', shortcut: 'Ctrl/⌘+K', icon: Link2 },
  ];

  const tools = compact ? compactTools : fullTools;

  return (
    <div className={`flex flex-wrap items-center gap-0.5 ${className}`} role="toolbar" aria-label="Markdown formatting">
      {tools.map((tool) => {
        const Icon = tool.icon;
        return (
          <button
            key={tool.action}
            type="button"
            title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
            aria-label={tool.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => triggerFormat(tool.action)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-indigo-100/80 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-slate-300 dark:hover:bg-white/[0.1] dark:hover:text-cyan-300"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}

      {allowVariables && (
        <>
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-200 dark:bg-white/10" />
          <button
            type="button"
            title="Insert {{variable}} placeholder"
            aria-label="Insert variable placeholder"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => triggerFormat('variable')}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-cyan-300/70 bg-cyan-50/80 px-1.5 font-mono text-[10.5px] font-semibold text-cyan-800 transition-colors hover:bg-cyan-100 dark:border-cyan-400/35 dark:bg-cyan-500/15 dark:text-cyan-200 dark:hover:bg-cyan-500/25"
          >
            <Braces className="h-3 w-3" />
            <span>{'{{var}}'}</span>
          </button>
        </>
      )}
    </div>
  );
}

export function MarkdownPromptEditor({
  id,
  value,
  onChange,
  placeholder = 'Write your prompt using Markdown (**bold**, lists, code blocks, {{variable}})…',
  ariaLabel = 'Prompt text editor (Markdown)',
  rows = 5,
  required = false,
  autoFocus = false,
  compact = false,
  allowVariables = true,
  defaultMode = 'write',
  className = '',
}: MarkdownPromptEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mode, setMode] = useState<MarkdownEditorMode>(
    compact && defaultMode === 'split' ? 'write' : defaultMode
  );

  const detectedVars = useMemo(
    () => (allowVariables ? extractVariables(value) : []),
    [allowVariables, value]
  );
  const wordCount = useMemo(() => {
    const trimmed = value.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = textareaRef.current;
    if (!el) return;

    if ((e.metaKey || e.ctrlKey) && !e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'b' || key === 'i' || key === 'k') {
        e.preventDefault();
        const action: FormatAction = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'link';
        const { nextValue, nextSelectionStart, nextSelectionEnd } = applyMarkdownFormat(
          el,
          value,
          action
        );
        onChange(nextValue);
        window.requestAnimationFrame(() => {
          el.setSelectionRange(nextSelectionStart, nextSelectionEnd);
        });
        return;
      }
    }

    if (e.key === 'Tab' && !e.shiftKey && !compact) {
      e.preventDefault();
      const start = el.selectionStart ?? value.length;
      const end = el.selectionEnd ?? value.length;
      const nextValue = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(nextValue);
      window.requestAnimationFrame(() => {
        el.setSelectionRange(start + 2, start + 2);
      });
    }
  };

  const modes: Array<{
    id: MarkdownEditorMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = compact
    ? [
        { id: 'write', label: 'Write', icon: PenLine },
        { id: 'preview', label: 'Preview', icon: Eye },
      ]
    : [
        { id: 'write', label: 'Write', icon: PenLine },
        { id: 'split', label: 'Split', icon: Columns2 },
        { id: 'preview', label: 'Preview', icon: Eye },
      ];

  const minHeightClass = compact ? 'min-h-[68px]' : 'min-h-[126px]';

  return (
    <div
      className={`overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-white/12 dark:bg-[#10162B] dark:focus-within:border-cyan-400/65 dark:focus-within:ring-cyan-400/15 ${className}`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-200/75 bg-slate-50/85 px-2 py-1.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
        <MarkdownPromptToolbar
          textareaRef={textareaRef}
          value={value}
          onChange={onChange}
          compact={compact}
          allowVariables={allowVariables}
          className={mode === 'preview' ? 'pointer-events-none opacity-45' : ''}
        />

        <div
          role="tablist"
          aria-label="Editor view mode"
          className="inline-flex shrink-0 items-center rounded-lg border border-slate-200/80 bg-white p-0.5 dark:border-white/10 dark:bg-[#0D1326]"
        >
          {modes.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(m.id)}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white shadow-2xs dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span className={compact ? 'sr-only sm:not-sr-only' : ''}>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Editor / Split / Preview Body */}
      <div
        className={
          mode === 'split'
            ? 'grid divide-y divide-slate-200/70 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-white/[0.08]'
            : ''
        }
      >
        {mode !== 'preview' && (
          <textarea
            ref={textareaRef}
            id={id}
            rows={rows}
            required={required}
            autoFocus={autoFocus}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label={ariaLabel}
            className={`block w-full resize-y bg-transparent p-3 font-mono text-[12.5px] leading-relaxed text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 ${minHeightClass}`}
          />
        )}

        {mode !== 'write' && (
          <div
            className={`overflow-y-auto bg-slate-50/45 p-3 dark:bg-white/[0.015] ${minHeightClass} ${
              mode === 'split' ? 'max-h-[260px]' : ''
            }`}
          >
            {value.trim() ? (
              <MarkdownContent
                content={value}
                compact
                highlightVariables={allowVariables}
              />
            ) : (
              <p className="text-xs italic text-slate-400 dark:text-slate-500">
                Live Markdown preview appears here…
              </p>
            )}
          </div>
        )}
      </div>

      {/* Status Footer */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/65 bg-slate-50/60 px-3 py-1.5 text-[10.5px] text-slate-500 dark:border-white/[0.06] dark:bg-white/[0.02] dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-indigo-600 dark:text-cyan-400">Markdown enabled</span>
            {allowVariables && detectedVars.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-cyan-700 dark:text-cyan-300">
                  {detectedVars.length} var{detectedVars.length === 1 ? '' : 's'}:{' '}
                  {detectedVars.slice(0, 3).map((v) => `{{${v}}}`).join(', ')}
                  {detectedVars.length > 3 ? ` +${detectedVars.length - 3}` : ''}
                </span>
              </>
            )}
          </div>
          <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
            {wordCount} words · {value.length} chars
          </span>
        </div>
      )}
    </div>
  );
}
