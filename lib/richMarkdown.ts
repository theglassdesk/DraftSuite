export interface InlineSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * Parses inline Markdown bold/italic markers (***, **, *) into structured segments.
 * Preserves standalone scene breaks like "***" or "* * *" as literal text.
 */
export function parseInlineMarkdown(text: string): InlineSegment[] {
  if (!text) return [];

  // Preserve standalone scene-break lines (e.g. "***", "* * *", "---")
  if (/^\s*(\*\s*){3,}$/.test(text)) {
    return [{ text }];
  }

  const segments: InlineSegment[] = [];
  // Match ***bold italic***, **bold**, or *italic* (non-greedy, not starting/ending with space)
  const tokenRegex = /(\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=\S)([^*]+?)(?<=\S)\*)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index) });
    }

    if (match[2] !== undefined) {
      segments.push({ text: match[2], bold: true, italic: true });
    } else if (match[3] !== undefined) {
      // Allow nested *italic* inside **bold**
      const inner = parseInlineMarkdown(match[3]);
      for (const seg of inner) {
        segments.push({ text: seg.text, bold: true, italic: seg.italic });
      }
    } else if (match[4] !== undefined) {
      segments.push({ text: match[4], italic: true });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex) });
  }

  return segments;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function inlineMarkdownToHtml(text: string): string {
  const lines = text.split(/\r?\n/);
  return lines
    .map((line) => {
      const segments = parseInlineMarkdown(line);
      return segments
        .map((seg) => {
          const escaped = escapeHtml(seg.text);
          if (seg.bold && seg.italic) return `<strong><em>${escaped}</em></strong>`;
          if (seg.bold) return `<strong>${escaped}</strong>`;
          if (seg.italic) return `<em>${escaped}</em>`;
          return escaped;
        })
        .join('');
    })
    .join('<br>');
}

/**
 * Converts chapter Markdown prose into clean semantic HTML paragraphs (<p>, <strong>, <em>, <br>)
 * for display in the WYSIWYG chapter editor.
 */
export function markdownToEditorHtml(markdown: string): string {
  if (!markdown || !markdown.trim()) return '';
  const paragraphs = markdown.replace(/\r\n/g, '\n').split(/\n\n+/);
  return paragraphs
    .map((para) => `<p>${inlineMarkdownToHtml(para)}</p>`)
    .join('');
}

/**
 * Strips inline **bold** and *italic* markers for plain-text (.txt) export,
 * while keeping scene breaks like "***" intact.
 */
export function stripInlineMarkdown(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .split(/\r?\n/)
    .map((line) =>
      parseInlineMarkdown(line)
        .map((seg) => seg.text)
        .join('')
    )
    .join('\n');
}

interface FormatState {
  bold: boolean;
  italic: boolean;
}

function wrapWithMarkers(text: string, state: FormatState): string {
  if (!text) return '';
  if (!state.bold && !state.italic) return text;

  // Keep leading/trailing whitespace outside Markdown markers so "**word **" never breaks parsing
  const leadingMatch = text.match(/^\s*/);
  const trailingMatch = text.match(/\s*$/);
  const leading = leadingMatch ? leadingMatch[0] : '';
  const trailing = trailingMatch ? trailingMatch[0] : '';
  const core = text.slice(leading.length, text.length - trailing.length);
  if (!core) return text;

  const marker = state.bold && state.italic ? '***' : state.bold ? '**' : '*';
  return `${leading}${marker}${core}${marker}${trailing}`;
}

function serializeInlineNode(node: Node, state: FormatState): string {
  if (node.nodeType === Node.TEXT_NODE) {
    // Normalize non-breaking spaces that browsers insert in contentEditable
    const raw = (node.textContent || '').replace(/\u00A0/g, ' ');
    return wrapWithMarkers(raw, state);
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    return '\n';
  }

  const nextState: FormatState = {
    bold:
      state.bold ||
      tag === 'strong' ||
      tag === 'b' ||
      el.style.fontWeight === 'bold' ||
      Number(el.style.fontWeight) >= 600,
    italic:
      state.italic ||
      tag === 'em' ||
      tag === 'i' ||
      el.style.fontStyle === 'italic',
  };

  let out = '';
  el.childNodes.forEach((child) => {
    out += serializeInlineNode(child, nextState);
  });
  return out;
}

function mergeAdjacentMarkers(line: string): string {
  // Collapse accidental adjacent identical markers like "**foo****bar**" -> "**foobar**"
  return line
    .replace(/\*\*\*\*\*\*/g, '')
    .replace(/\*\*\*\*/g, '')
    .replace(/([^*])\*\*(\s*)\*\*([^*])/g, '$1$2$3');
}

const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'li']);

/**
 * Serializes a contentEditable DOM subtree back into clean Markdown prose.
 */
export function editorDomToMarkdown(root: HTMLElement): string {
  const paragraphs: string[] = [];
  let inlineBuffer = '';

  const flushInlineBuffer = () => {
    const cleaned = mergeAdjacentMarkers(inlineBuffer).replace(/\n+$/, '');
    if (cleaned.trim() !== '') {
      paragraphs.push(cleaned);
    }
    inlineBuffer = '';
  };

  const walkBlock = (el: HTMLElement) => {
    // Check if this block contains nested block elements (e.g. Chrome sometimes nests <div> inside <div>)
    let hasNestedBlocks = false;
    el.childNodes.forEach((child) => {
      if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName.toLowerCase())) {
        hasNestedBlocks = true;
      }
    });

    if (hasNestedBlocks) {
      el.childNodes.forEach((child) => {
        if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName.toLowerCase())) {
          flushInlineBuffer();
          walkBlock(child as HTMLElement);
        } else {
          inlineBuffer += serializeInlineNode(child, { bold: false, italic: false });
        }
      });
      flushInlineBuffer();
      return;
    }

    let text = '';
    el.childNodes.forEach((child) => {
      text += serializeInlineNode(child, { bold: false, italic: false });
    });
    // A paragraph containing only a single trailing <br> is an empty line; skip extra empty paragraphs
    const cleaned = mergeAdjacentMarkers(text).replace(/\n+$/, '');
    if (cleaned.trim() !== '') {
      paragraphs.push(cleaned);
    }
  };

  root.childNodes.forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName.toLowerCase())) {
      flushInlineBuffer();
      walkBlock(child as HTMLElement);
    } else {
      inlineBuffer += serializeInlineNode(child, { bold: false, italic: false });
    }
  });
  flushInlineBuffer();

  return paragraphs.join('\n\n');
}

/**
 * Serializes a DOM Range (e.g. user selection) to Markdown for AI inline editing.
 */
export function rangeToMarkdown(range: Range): string {
  const container = document.createElement('div');
  container.appendChild(range.cloneContents());
  return editorDomToMarkdown(container);
}
