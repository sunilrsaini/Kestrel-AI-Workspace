import { jsPDF } from 'jspdf';
import type { Conversation, DataSource } from '../shared/types';

export interface ChatExportOptions {
  userName?: string;
  sourcesById?: Map<string, DataSource>;
  fileNameBase?: string;
  documentTitle?: string;
}

function slugifyFileName(input: string, fallback: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return slug || fallback;
}

function formatExportTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function stripMarkdownForPdf(markdown: string): string {
  return markdown
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();
}

function resolveSourceNames(
  ids: string[],
  sourcesById?: Map<string, DataSource>
): string[] {
  if (!sourcesById || ids.length === 0) return [];
  return ids
    .map((id) => sourcesById.get(id)?.name)
    .filter((name): name is string => Boolean(name));
}

export function buildConversationsMarkdown(
  conversations: Conversation[],
  options: ChatExportOptions = {}
): string {
  const userName = options.userName?.trim() || 'You';
  const exportedIso = new Date().toISOString();
  const isSingle = conversations.length === 1;
  const heading =
    options.documentTitle ||
    (isSingle ? conversations[0].title : 'Kestrel Chat History Archive');

  const lines: string[] = [
    `# ${heading}`,
    '',
    `- **Exported:** ${formatExportTimestamp(exportedIso)}`,
    `- **Author:** ${userName}`,
    `- **Conversations:** ${conversations.length}`,
    `- **Total Messages:** ${conversations.reduce((acc, c) => acc + c.messages.length, 0)}`,
    '',
  ];

  conversations.forEach((conv, convIdx) => {
    if (!isSingle) {
      lines.push('---');
      lines.push('');
      lines.push(`## ${convIdx + 1}. ${conv.title}`);
      lines.push(`_Updated ${formatExportTimestamp(conv.updatedAt)}_`);
    }

    const activeNames = resolveSourceNames(conv.selectedSourceIds, options.sourcesById);
    if (activeNames.length > 0) {
      lines.push(`**Active Data Sources:** ${activeNames.join(' · ')}`);
    }
    lines.push('');

    if (conv.messages.length === 0) {
      lines.push('_No messages recorded in this conversation._');
      lines.push('');
      return;
    }

    for (const msg of conv.messages) {
      const speaker = msg.role === 'user' ? userName : 'Kestrel Assistant';
      const timeLabel = formatExportTimestamp(msg.createdAt);
      lines.push(`### ${speaker} — ${timeLabel}`);
      lines.push('');
      lines.push(msg.content);

      if (msg.citations && msg.citations.length > 0) {
        lines.push('');
        lines.push('**Sources:**');
        msg.citations.forEach((cit, idx) => {
          lines.push(
            `- [${idx + 1}] ${cit.documentTitle} (${cit.sourceName} · ${cit.section})`
          );
        });
      }
      lines.push('');
    }
  });

  return lines.join('\n');
}

export function exportConversationsToMarkdown(
  conversations: Conversation[],
  options: ChatExportOptions = {}
): void {
  if (conversations.length === 0) return;

  const markdown = buildConversationsMarkdown(conversations, options);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const fallback =
    conversations.length === 1 ? 'kestrel-conversation' : 'kestrel-chat-history';
  const slug = slugifyFileName(
    options.fileNameBase ||
      (conversations.length === 1
        ? conversations[0].title
        : `kestrel-chat-history-${new Date().toISOString().slice(0, 10)}`),
    fallback
  );
  a.href = url;
  a.download = `${slug}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportConversationsToPdf(
  conversations: Conversation[],
  options: ChatExportOptions = {}
): void {
  if (conversations.length === 0) return;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 46;
  const marginTop = 48;
  const marginBottom = 52;
  const maxWidth = pageWidth - marginX * 2;
  const userName = options.userName?.trim() || 'You';
  const isSingle = conversations.length === 1;
  const titleText =
    options.documentTitle ||
    (isSingle ? conversations[0].title : 'Kestrel Chat History Archive');
  const totalMessages = conversations.reduce((acc, c) => acc + c.messages.length, 0);

  let y = marginTop;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  const writeWrappedText = (
    text: string,
    opts: {
      font?: 'helvetica' | 'courier';
      style?: 'normal' | 'bold' | 'italic';
      size: number;
      lineHeight: number;
      color: [number, number, number];
      indent?: number;
    }
  ) => {
    const indent = opts.indent ?? 0;
    doc.setFont(opts.font ?? 'helvetica', opts.style ?? 'normal');
    doc.setFontSize(opts.size);
    doc.setTextColor(...opts.color);

    const paragraphs = text.split('\n');
    for (const para of paragraphs) {
      if (!para.trim()) {
        y += opts.lineHeight * 0.55;
        continue;
      }
      const wrapped = doc.splitTextToSize(para, maxWidth - indent) as string[];
      for (const line of wrapped) {
        ensureSpace(opts.lineHeight);
        doc.text(line, marginX + indent, y);
        y += opts.lineHeight;
      }
    }
  };

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(79, 70, 229);
  doc.text('KESTREL · ENTERPRISE AI WORKSPACE', marginX, y);
  y += 20;

  writeWrappedText(titleText, {
    style: 'bold',
    size: 18,
    lineHeight: 23,
    color: [15, 23, 42],
  });
  y += 4;

  const metaLine = `Exported ${formatExportTimestamp(new Date().toISOString())}  ·  ${userName}  ·  ${conversations.length} conversation${conversations.length === 1 ? '' : 's'}  ·  ${totalMessages} message${totalMessages === 1 ? '' : 's'}`;
  writeWrappedText(metaLine, {
    size: 9.5,
    lineHeight: 14,
    color: [100, 116, 139],
  });
  y += 8;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(1);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 20;

  conversations.forEach((conv, convIdx) => {
    if (!isSingle) {
      if (convIdx > 0) {
        ensureSpace(44);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.8);
        doc.line(marginX, y, pageWidth - marginX, y);
        y += 18;
      }
      writeWrappedText(`${convIdx + 1}. ${conv.title}`, {
        style: 'bold',
        size: 13.5,
        lineHeight: 18,
        color: [30, 41, 59],
      });
      writeWrappedText(`Updated ${formatExportTimestamp(conv.updatedAt)}`, {
        size: 9,
        lineHeight: 13,
        color: [100, 116, 139],
      });
      y += 4;
    }

    const activeNames = resolveSourceNames(conv.selectedSourceIds, options.sourcesById);
    if (activeNames.length > 0) {
      writeWrappedText(`Active sources: ${activeNames.join(' · ')}`, {
        style: 'italic',
        size: 9,
        lineHeight: 13,
        color: [71, 85, 105],
      });
      y += 8;
    }

    if (conv.messages.length === 0) {
      writeWrappedText('No messages recorded in this conversation.', {
        style: 'italic',
        size: 10,
        lineHeight: 14,
        color: [100, 116, 139],
      });
      y += 12;
      return;
    }

    for (const msg of conv.messages) {
      ensureSpace(36);
      const isUser = msg.role === 'user';
      const speaker = isUser ? userName : 'Kestrel Assistant';
      const stamp = formatExportTimestamp(msg.createdAt);

      // Speaker header row
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      if (isUser) {
        doc.setTextColor(79, 70, 229);
      } else {
        doc.setTextColor(15, 118, 110);
      }
      doc.text(speaker, marginX, y);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(148, 163, 184);
      const stampWidth = doc.getTextWidth(stamp);
      doc.text(stamp, pageWidth - marginX - stampWidth, y);
      y += 15;

      // Render fenced code blocks in monospace and prose cleanly
      const segments = msg.content.split(/(```[\s\S]*?```)/g);
      for (const segment of segments) {
        if (!segment.trim()) continue;
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const codeBody = segment
            .replace(/^```[^\n]*\n?/, '')
            .replace(/```$/, '')
            .trimEnd();
          if (codeBody) {
            writeWrappedText(codeBody, {
              font: 'courier',
              size: 8.8,
              lineHeight: 12.5,
              color: [30, 41, 59],
              indent: 10,
            });
            y += 4;
          }
        } else {
          const cleanText = stripMarkdownForPdf(segment);
          if (cleanText) {
            writeWrappedText(cleanText, {
              size: 10,
              lineHeight: 14.5,
              color: [30, 41, 59],
            });
            y += 3;
          }
        }
      }

      if (msg.citations && msg.citations.length > 0) {
        y += 3;
        writeWrappedText('Sources:', {
          style: 'bold',
          size: 8.5,
          lineHeight: 12,
          color: [71, 85, 105],
          indent: 8,
        });
        msg.citations.forEach((cit, idx) => {
          writeWrappedText(
            `[${idx + 1}] ${cit.documentTitle} — ${cit.sourceName} (${cit.section})`,
            {
              size: 8.5,
              lineHeight: 12,
              color: [100, 116, 139],
              indent: 14,
            }
          );
        });
      }

      y += 12;
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.6);
      if (y < pageHeight - marginBottom) {
        doc.line(marginX, y - 5, pageWidth - marginX, y - 5);
      }
      y += 4;
    }
  });

  // Page numbers & footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.6);
    doc.line(marginX, pageHeight - 34, pageWidth - marginX, pageHeight - 34);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text('Kestrel · Grounded Enterprise Intelligence', marginX, pageHeight - 21);

    const pageLabel = `Page ${i} of ${pageCount}`;
    const labelWidth = doc.getTextWidth(pageLabel);
    doc.text(pageLabel, pageWidth - marginX - labelWidth, pageHeight - 21);
  }

  const fallback =
    conversations.length === 1 ? 'kestrel-conversation' : 'kestrel-chat-history';
  const slug = slugifyFileName(
    options.fileNameBase ||
      (conversations.length === 1
        ? conversations[0].title
        : `kestrel-chat-history-${new Date().toISOString().slice(0, 10)}`),
    fallback
  );
  doc.save(`${slug}.pdf`);
}
