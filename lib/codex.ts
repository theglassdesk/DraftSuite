import type { Character, ChapterOutline, NovelProject, SeriesProject } from './store';
import {
  buildDocxBlob,
  buildDocxBytes,
  DocxBlock,
  splitParagraphBlocks,
  uint8ArrayToBase64,
} from './docx';

export const CODEX_FORMAT_ID = 'draftsuite-book-codex' as const;
export const CODEX_SCHEMA_VERSION = 1;
export const CODEX_APP_VERSION = '0.2.4';

export type CodexExportFormat = 'json' | 'md' | 'docx' | 'txt';

export interface CodexCharacterExport {
  name?: string;
  role?: string;
  description?: string;
  identity?: string;
  physicalDescription?: string;
  distinctFeatures?: string;
  coreValues?: string;
  flaws?: string;
  fears?: string;
  want?: string;
  need?: string;
  lie?: string;
  sentenceCadence?: string;
  internalMonologue?: string;
  humorStyle?: string;
  wordChoice?: string;
  voiceSample?: string;
}

export interface CodexChapterOutlineExport {
  chapterNumber: number;
  title?: string;
  pov?: string;
  summary?: string;
}

export interface BookCodexFile {
  format: typeof CODEX_FORMAT_ID;
  version: number;
  exportedAt: string;
  appVersion: string;
  bookTitle: string;
  seriesTitle?: string;
  story?: {
    premise?: string;
    synopsis?: string;
    previousBooksSummary?: string;
  };
  cast?: CodexCharacterExport[];
  outline?: {
    targetChapterCount?: number;
    povType?: string;
    dualPov?: boolean;
    outlineTemplate?: string;
    chapters?: CodexChapterOutlineExport[];
  };
  bookSettings?: {
    penName?: string;
    genre?: string;
    systemPrompt?: string;
    craftRules?: string;
    antiSlop?: string;
    antiPatterns?: string;
    sampleProse?: string;
    storySoFar?: string;
    reservedLocations?: string;
  };
}

export interface ParsedCodexResult {
  updates: Partial<NovelProject>;
  summaryItems: string[];
  sourceTitle?: string;
}

function nonEmpty(val?: string | null): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? val : undefined;
}

function sanitizeFilename(title: string): string {
  const cleaned = (title || 'untitled-book')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '_');
  return cleaned || 'untitled-book';
}

export function hasCodexContent(project: NovelProject): boolean {
  return Boolean(
    nonEmpty(project.premise) ||
      nonEmpty(project.synopsis) ||
      nonEmpty(project.previousBooksSummary) ||
      project.characters.length > 0 ||
      project.outline.length > 0 ||
      nonEmpty(project.outlineTemplate) ||
      nonEmpty(project.penName) ||
      nonEmpty(project.genre) ||
      nonEmpty(project.systemPrompt) ||
      nonEmpty(project.craftRules) ||
      nonEmpty(project.antiSlop) ||
      nonEmpty(project.antiPatterns) ||
      nonEmpty(project.sampleProse) ||
      nonEmpty(project.storySoFar) ||
      nonEmpty(project.reservedLocations)
  );
}

export function buildCodexJson(project: NovelProject, series?: SeriesProject): BookCodexFile {
  const codex: BookCodexFile = {
    format: CODEX_FORMAT_ID,
    version: CODEX_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: CODEX_APP_VERSION,
    bookTitle: project.title || 'Untitled Novel',
  };

  if (series?.title?.trim()) {
    codex.seriesTitle = series.title.trim();
  }

  // Story
  const story: NonNullable<BookCodexFile['story']> = {};
  if (nonEmpty(project.premise)) story.premise = project.premise;
  if (nonEmpty(project.synopsis)) story.synopsis = project.synopsis;
  if (nonEmpty(project.previousBooksSummary)) {
    story.previousBooksSummary = project.previousBooksSummary;
  }
  if (Object.keys(story).length > 0) {
    codex.story = story;
  }

  // Cast
  const cast: CodexCharacterExport[] = [];
  for (const c of project.characters) {
    const entry: CodexCharacterExport = {};
    if (nonEmpty(c.name)) entry.name = c.name;
    if (nonEmpty(c.role)) entry.role = c.role;
    if (nonEmpty(c.description)) entry.description = c.description;
    if (nonEmpty(c.identity)) entry.identity = c.identity;
    if (nonEmpty(c.physicalDescription)) entry.physicalDescription = c.physicalDescription;
    if (nonEmpty(c.distinctFeatures)) entry.distinctFeatures = c.distinctFeatures;
    if (nonEmpty(c.coreValues)) entry.coreValues = c.coreValues;
    if (nonEmpty(c.flaws)) entry.flaws = c.flaws;
    if (nonEmpty(c.fears)) entry.fears = c.fears;
    if (nonEmpty(c.want)) entry.want = c.want;
    if (nonEmpty(c.need)) entry.need = c.need;
    if (nonEmpty(c.lie)) entry.lie = c.lie;
    if (nonEmpty(c.sentenceCadence)) entry.sentenceCadence = c.sentenceCadence;
    if (nonEmpty(c.internalMonologue)) entry.internalMonologue = c.internalMonologue;
    if (nonEmpty(c.humorStyle)) entry.humorStyle = c.humorStyle;
    if (nonEmpty(c.wordChoice)) entry.wordChoice = c.wordChoice;
    if (nonEmpty(c.voiceSample)) entry.voiceSample = c.voiceSample;
    if (Object.keys(entry).length > 0) {
      cast.push(entry);
    }
  }
  if (cast.length > 0) {
    codex.cast = cast;
  }

  // Outline
  const outline: NonNullable<BookCodexFile['outline']> = {};
  if (typeof project.targetChapterCount === 'number' && project.targetChapterCount > 0) {
    outline.targetChapterCount = project.targetChapterCount;
  }
  if (nonEmpty(project.povType)) outline.povType = project.povType;
  if (project.dualPov) outline.dualPov = true;
  if (nonEmpty(project.outlineTemplate)) outline.outlineTemplate = project.outlineTemplate;
  if (project.outline.length > 0) {
    const sorted = [...project.outline].sort((a, b) => a.chapterNumber - b.chapterNumber);
    outline.chapters = sorted.map((ch) => {
      const item: CodexChapterOutlineExport = { chapterNumber: ch.chapterNumber };
      if (nonEmpty(ch.title)) item.title = ch.title;
      if (nonEmpty(ch.pov)) item.pov = ch.pov;
      if (nonEmpty(ch.summary)) item.summary = ch.summary;
      return item;
    });
  }
  if (Object.keys(outline).length > 0) {
    codex.outline = outline;
  }

  // Book Settings
  const bookSettings: NonNullable<BookCodexFile['bookSettings']> = {};
  if (nonEmpty(project.penName)) bookSettings.penName = project.penName;
  if (nonEmpty(project.genre)) bookSettings.genre = project.genre;
  if (nonEmpty(project.systemPrompt)) bookSettings.systemPrompt = project.systemPrompt;
  if (nonEmpty(project.craftRules)) bookSettings.craftRules = project.craftRules;
  if (nonEmpty(project.antiSlop)) bookSettings.antiSlop = project.antiSlop;
  if (nonEmpty(project.antiPatterns)) bookSettings.antiPatterns = project.antiPatterns;
  if (nonEmpty(project.sampleProse)) bookSettings.sampleProse = project.sampleProse;
  if (nonEmpty(project.storySoFar)) bookSettings.storySoFar = project.storySoFar;
  if (nonEmpty(project.reservedLocations)) bookSettings.reservedLocations = project.reservedLocations;
  if (Object.keys(bookSettings).length > 0) {
    codex.bookSettings = bookSettings;
  }

  return codex;
}

const CHARACTER_FIELDS: Array<{ key: keyof CodexCharacterExport; label: string }> = [
  { key: 'identity', label: 'Identity' },
  { key: 'physicalDescription', label: 'Physical Description' },
  { key: 'distinctFeatures', label: 'Distinct Features' },
  { key: 'coreValues', label: 'Core Values' },
  { key: 'flaws', label: 'Flaws' },
  { key: 'fears', label: 'Fears' },
  { key: 'want', label: 'The Want (External Goal)' },
  { key: 'need', label: 'The Need (Internal Growth)' },
  { key: 'lie', label: 'The Lie' },
  { key: 'sentenceCadence', label: 'Sentence Cadence' },
  { key: 'internalMonologue', label: 'Internal Monologue & Lens' },
  { key: 'humorStyle', label: 'Humor Style' },
  { key: 'wordChoice', label: 'Word Choice & Taboos' },
  { key: 'voiceSample', label: 'Character Voice Sample' },
];

export function formatCodexMarkdown(project: NovelProject, series?: SeriesProject): string {
  const codex = buildCodexJson(project, series);
  const lines: string[] = [];

  lines.push(`# ${codex.bookTitle} — Book Codex`);
  lines.push('');

  const metaLines: string[] = [];
  if (codex.seriesTitle) metaLines.push(`- **Series:** ${codex.seriesTitle}`);
  if (codex.bookSettings?.penName) metaLines.push(`- **Pen Name:** ${codex.bookSettings.penName}`);
  if (codex.bookSettings?.genre) metaLines.push(`- **Genre:** ${codex.bookSettings.genre}`);
  if (metaLines.length > 0) {
    lines.push(...metaLines, '');
  }

  // Story
  if (codex.story) {
    lines.push('## Story', '');
    if (codex.story.premise) {
      lines.push('### Premise', '', codex.story.premise.trim(), '');
    }
    if (codex.story.synopsis) {
      lines.push('### Expanded Synopsis', '', codex.story.synopsis.trim(), '');
    }
    if (codex.story.previousBooksSummary) {
      lines.push('### Previous Books Summary', '', codex.story.previousBooksSummary.trim(), '');
    }
  }

  // Cast
  if (codex.cast && codex.cast.length > 0) {
    lines.push('## Cast', '');
    for (const c of codex.cast) {
      const heading = c.name?.trim() || 'Untitled Character';
      const roleSuffix = c.role?.trim() ? ` (${c.role.trim()})` : '';
      lines.push(`### ${heading}${roleSuffix}`, '');
      if (c.description) {
        lines.push(c.description.trim(), '');
      }
      const detailLines: string[] = [];
      for (const { key, label } of CHARACTER_FIELDS) {
        const value = c[key];
        if (value && value.trim()) {
          detailLines.push(`- **${label}:** ${value.trim()}`);
        }
      }
      if (detailLines.length > 0) {
        lines.push(...detailLines, '');
      }
    }
  }

  // Outline
  if (codex.outline) {
    lines.push('## Outline', '');
    const configLines: string[] = [];
    if (codex.outline.targetChapterCount) {
      configLines.push(`- **Target Chapters:** ${codex.outline.targetChapterCount}`);
    }
    if (codex.outline.povType) {
      configLines.push(`- **Perspective (POV):** ${codex.outline.povType}`);
    }
    if (codex.outline.dualPov) {
      configLines.push(`- **Dual POV:** Yes`);
    }
    if (configLines.length > 0) {
      lines.push(...configLines, '');
    }
    if (codex.outline.outlineTemplate) {
      lines.push('### Structural Template', '', codex.outline.outlineTemplate.trim(), '');
    }
    if (codex.outline.chapters && codex.outline.chapters.length > 0) {
      for (const ch of codex.outline.chapters) {
        const titlePart = ch.title?.trim() ? `: ${ch.title.trim()}` : '';
        lines.push(`### Chapter ${ch.chapterNumber}${titlePart}`, '');
        if (ch.pov?.trim()) {
          lines.push(`**POV:** ${ch.pov.trim()}`, '');
        }
        if (ch.summary?.trim()) {
          lines.push(ch.summary.trim(), '');
        }
      }
    }
  }

  // Book Settings (non-identity fields)
  const settings = codex.bookSettings;
  const hasExtendedSettings = Boolean(
    settings?.systemPrompt ||
      settings?.craftRules ||
      settings?.antiSlop ||
      settings?.antiPatterns ||
      settings?.sampleProse ||
      settings?.storySoFar ||
      settings?.reservedLocations
  );
  if (settings && hasExtendedSettings) {
    lines.push('## Book Settings', '');
    if (settings.systemPrompt) {
      lines.push('### System Prompt Override', '', settings.systemPrompt.trim(), '');
    }
    if (settings.craftRules) {
      lines.push('### Craft Rules Override', '', settings.craftRules.trim(), '');
    }
    if (settings.antiSlop) {
      lines.push('### Banned Words / Anti-Slop Override', '', settings.antiSlop.trim(), '');
    }
    if (settings.antiPatterns) {
      lines.push('### Anti-Patterns Override', '', settings.antiPatterns.trim(), '');
    }
    if (settings.sampleProse) {
      lines.push('### Sample Prose (Style Reference)', '', settings.sampleProse.trim(), '');
    }
    if (settings.storySoFar) {
      lines.push('### Story Memory', '', settings.storySoFar.trim(), '');
    }
    if (settings.reservedLocations) {
      lines.push('### Reserved Locations', '', settings.reservedLocations.trim(), '');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function formatCodexText(project: NovelProject, series?: SeriesProject): string {
  const codex = buildCodexJson(project, series);
  const lines: string[] = [];

  lines.push(`${codex.bookTitle.toUpperCase()} — BOOK CODEX`);
  lines.push('='.repeat(48));
  lines.push('');

  if (codex.seriesTitle) lines.push(`Series: ${codex.seriesTitle}`);
  if (codex.bookSettings?.penName) lines.push(`Pen Name: ${codex.bookSettings.penName}`);
  if (codex.bookSettings?.genre) lines.push(`Genre: ${codex.bookSettings.genre}`);
  if (codex.seriesTitle || codex.bookSettings?.penName || codex.bookSettings?.genre) {
    lines.push('');
  }

  if (codex.story) {
    lines.push('STORY', '-'.repeat(24), '');
    if (codex.story.premise) {
      lines.push('PREMISE', codex.story.premise.trim(), '');
    }
    if (codex.story.synopsis) {
      lines.push('EXPANDED SYNOPSIS', codex.story.synopsis.trim(), '');
    }
    if (codex.story.previousBooksSummary) {
      lines.push('PREVIOUS BOOKS SUMMARY', codex.story.previousBooksSummary.trim(), '');
    }
  }

  if (codex.cast && codex.cast.length > 0) {
    lines.push('CAST', '-'.repeat(24), '');
    for (const c of codex.cast) {
      const heading = c.name?.trim() || 'Untitled Character';
      const roleSuffix = c.role?.trim() ? ` (${c.role.trim()})` : '';
      lines.push(`${heading}${roleSuffix}`);
      if (c.description) lines.push(c.description.trim());
      for (const { key, label } of CHARACTER_FIELDS) {
        const value = c[key];
        if (value && value.trim()) {
          lines.push(`  ${label}: ${value.trim()}`);
        }
      }
      lines.push('');
    }
  }

  if (codex.outline) {
    lines.push('OUTLINE', '-'.repeat(24), '');
    if (codex.outline.targetChapterCount) {
      lines.push(`Target Chapters: ${codex.outline.targetChapterCount}`);
    }
    if (codex.outline.povType) lines.push(`Perspective (POV): ${codex.outline.povType}`);
    if (codex.outline.dualPov) lines.push('Dual POV: Yes');
    if (codex.outline.targetChapterCount || codex.outline.povType || codex.outline.dualPov) {
      lines.push('');
    }
    if (codex.outline.outlineTemplate) {
      lines.push('STRUCTURAL TEMPLATE', codex.outline.outlineTemplate.trim(), '');
    }
    if (codex.outline.chapters && codex.outline.chapters.length > 0) {
      for (const ch of codex.outline.chapters) {
        const titlePart = ch.title?.trim() ? `: ${ch.title.trim()}` : '';
        lines.push(`CHAPTER ${ch.chapterNumber}${titlePart}`);
        if (ch.pov?.trim()) lines.push(`POV: ${ch.pov.trim()}`);
        if (ch.summary?.trim()) lines.push(ch.summary.trim());
        lines.push('');
      }
    }
  }

  const settings = codex.bookSettings;
  const hasExtendedSettings = Boolean(
    settings?.systemPrompt ||
      settings?.craftRules ||
      settings?.antiSlop ||
      settings?.antiPatterns ||
      settings?.sampleProse ||
      settings?.storySoFar ||
      settings?.reservedLocations
  );
  if (settings && hasExtendedSettings) {
    lines.push('BOOK SETTINGS', '-'.repeat(24), '');
    if (settings.systemPrompt) {
      lines.push('SYSTEM PROMPT OVERRIDE', settings.systemPrompt.trim(), '');
    }
    if (settings.craftRules) {
      lines.push('CRAFT RULES OVERRIDE', settings.craftRules.trim(), '');
    }
    if (settings.antiSlop) {
      lines.push('BANNED WORDS / ANTI-SLOP OVERRIDE', settings.antiSlop.trim(), '');
    }
    if (settings.antiPatterns) {
      lines.push('ANTI-PATTERNS OVERRIDE', settings.antiPatterns.trim(), '');
    }
    if (settings.sampleProse) {
      lines.push('SAMPLE PROSE (STYLE REFERENCE)', settings.sampleProse.trim(), '');
    }
    if (settings.storySoFar) {
      lines.push('STORY MEMORY', settings.storySoFar.trim(), '');
    }
    if (settings.reservedLocations) {
      lines.push('RESERVED LOCATIONS', settings.reservedLocations.trim(), '');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function buildCodexDocxBlocks(project: NovelProject, series?: SeriesProject): DocxBlock[] {
  const codex = buildCodexJson(project, series);
  const blocks: DocxBlock[] = [
    { type: 'title', text: `${codex.bookTitle} — Book Codex` },
  ];

  // Metadata
  const metaItems: Array<{ label: string; value: string }> = [];
  if (codex.seriesTitle) metaItems.push({ label: 'Series', value: codex.seriesTitle });
  if (codex.bookSettings?.penName) metaItems.push({ label: 'Pen Name', value: codex.bookSettings.penName });
  if (codex.bookSettings?.genre) metaItems.push({ label: 'Genre', value: codex.bookSettings.genre });
  if (metaItems.length > 0) {
    blocks.push({ type: 'meta', items: metaItems });
  }

  // Story
  if (codex.story) {
    blocks.push({ type: 'h2', text: 'Story' });
    if (codex.story.premise) {
      blocks.push({ type: 'h3', text: 'Premise' }, ...splitParagraphBlocks(codex.story.premise));
    }
    if (codex.story.synopsis) {
      blocks.push({ type: 'h3', text: 'Expanded Synopsis' }, ...splitParagraphBlocks(codex.story.synopsis));
    }
    if (codex.story.previousBooksSummary) {
      blocks.push(
        { type: 'h3', text: 'Previous Books Summary' },
        ...splitParagraphBlocks(codex.story.previousBooksSummary)
      );
    }
  }

  // Cast
  if (codex.cast && codex.cast.length > 0) {
    blocks.push({ type: 'h2', text: 'Cast' });
    for (const c of codex.cast) {
      const heading = c.name?.trim() || 'Untitled Character';
      const roleSuffix = c.role?.trim() ? ` (${c.role.trim()})` : '';
      blocks.push({ type: 'h3', text: `${heading}${roleSuffix}` });
      if (c.description) {
        blocks.push(...splitParagraphBlocks(c.description));
      }
      for (const { key, label } of CHARACTER_FIELDS) {
        const value = c[key];
        if (value && value.trim()) {
          blocks.push({ type: 'bullet', label, text: value.trim() });
        }
      }
    }
  }

  // Outline
  if (codex.outline) {
    blocks.push({ type: 'h2', text: 'Outline' });
    if (codex.outline.targetChapterCount) {
      blocks.push({ type: 'bullet', label: 'Target Chapters', text: String(codex.outline.targetChapterCount) });
    }
    if (codex.outline.povType) {
      blocks.push({ type: 'bullet', label: 'Perspective (POV)', text: codex.outline.povType });
    }
    if (codex.outline.dualPov) {
      blocks.push({ type: 'bullet', label: 'Dual POV', text: 'Yes' });
    }
    if (codex.outline.outlineTemplate) {
      blocks.push({ type: 'h3', text: 'Structural Template' }, ...splitParagraphBlocks(codex.outline.outlineTemplate));
    }
    if (codex.outline.chapters && codex.outline.chapters.length > 0) {
      for (const ch of codex.outline.chapters) {
        const titlePart = ch.title?.trim() ? `: ${ch.title.trim()}` : '';
        blocks.push({ type: 'h3', text: `Chapter ${ch.chapterNumber}${titlePart}` });
        if (ch.pov?.trim()) {
          blocks.push({ type: 'paragraph', label: 'POV', text: ch.pov.trim(), muted: true });
        }
        if (ch.summary?.trim()) {
          blocks.push(...splitParagraphBlocks(ch.summary));
        }
      }
    }
  }

  // Book Settings
  const settings = codex.bookSettings;
  const hasExtendedSettings = Boolean(
    settings?.systemPrompt ||
      settings?.craftRules ||
      settings?.antiSlop ||
      settings?.antiPatterns ||
      settings?.sampleProse ||
      settings?.storySoFar ||
      settings?.reservedLocations
  );
  if (settings && hasExtendedSettings) {
    blocks.push({ type: 'h2', text: 'Book Settings' });
    if (settings.systemPrompt) {
      blocks.push({ type: 'h3', text: 'System Prompt Override' }, ...splitParagraphBlocks(settings.systemPrompt));
    }
    if (settings.craftRules) {
      blocks.push({ type: 'h3', text: 'Craft Rules Override' }, ...splitParagraphBlocks(settings.craftRules));
    }
    if (settings.antiSlop) {
      blocks.push({ type: 'h3', text: 'Banned Words / Anti-Slop Override' }, ...splitParagraphBlocks(settings.antiSlop));
    }
    if (settings.antiPatterns) {
      blocks.push({ type: 'h3', text: 'Anti-Patterns Override' }, ...splitParagraphBlocks(settings.antiPatterns));
    }
    if (settings.sampleProse) {
      blocks.push({ type: 'h3', text: 'Sample Prose (Style Reference)' }, ...splitParagraphBlocks(settings.sampleProse));
    }
    if (settings.storySoFar) {
      blocks.push({ type: 'h3', text: 'Story Memory' }, ...splitParagraphBlocks(settings.storySoFar));
    }
    if (settings.reservedLocations) {
      blocks.push({ type: 'h3', text: 'Reserved Locations' }, ...splitParagraphBlocks(settings.reservedLocations));
    }
  }

  return blocks;
}

export async function exportBookCodex(
  project: NovelProject,
  format: CodexExportFormat,
  series?: SeriesProject
): Promise<boolean> {
  const baseName = `${sanitizeFilename(project.title)}_codex`;

  if (format === 'docx') {
    const blocks = buildCodexDocxBlocks(project, series);
    const filename = `${baseName}.docx`;

    if (typeof window !== 'undefined' && window.electronAPI?.showSaveDialog) {
      const bytes = buildDocxBytes(blocks);
      const result = await window.electronAPI.showSaveDialog({
        title: 'Export Book Codex',
        defaultPath: filename,
        filters: [{ name: 'Word Document', extensions: ['docx'] }],
        contentBase64: uint8ArrayToBase64(bytes),
      });
      return Boolean(result?.filePath);
    }

    const blob = buildDocxBlob(blocks);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return true;
  }

  let content: string;
  let extension: string;
  let mimeType: string;
  let filterName: string;

  switch (format) {
    case 'json':
      content = JSON.stringify(buildCodexJson(project, series), null, 2);
      extension = 'json';
      mimeType = 'application/json;charset=utf-8';
      filterName = 'DraftSuite Book Codex (JSON)';
      break;
    case 'md':
      content = formatCodexMarkdown(project, series);
      extension = 'md';
      mimeType = 'text/markdown;charset=utf-8';
      filterName = 'Markdown';
      break;
    case 'txt':
      content = formatCodexText(project, series);
      extension = 'txt';
      mimeType = 'text/plain;charset=utf-8';
      filterName = 'Plain Text';
      break;
  }

  const filename = `${baseName}.${extension}`;

  if (typeof window !== 'undefined' && window.electronAPI?.showSaveDialog) {
    const result = await window.electronAPI.showSaveDialog({
      title: 'Export Book Codex',
      defaultPath: filename,
      filters: [{ name: filterName, extensions: [extension] }],
      content,
    });
    return Boolean(result?.filePath);
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

export function parseBookCodexJson(raw: string): ParsedCodexResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Could not parse file as JSON. Please select a valid DraftSuite Book Codex (.json) file.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid Book Codex file format.');
  }

  const data = parsed as Record<string, unknown>;
  if (data.format !== CODEX_FORMAT_ID) {
    throw new Error(
      'This JSON file is not a DraftSuite Book Codex. To restore a full workspace backup, use Settings → Data & Backup.'
    );
  }

  const updates: Partial<NovelProject> = {};
  const summaryItems: string[] = [];

  // Story
  if (data.story && typeof data.story === 'object' && !Array.isArray(data.story)) {
    const story = data.story as Record<string, unknown>;
    if (typeof story.premise === 'string') {
      updates.premise = story.premise;
      if (story.premise.trim()) summaryItems.push('Premise');
    }
    if (typeof story.synopsis === 'string') {
      updates.synopsis = story.synopsis;
      if (story.synopsis.trim()) summaryItems.push('Expanded Synopsis');
    }
    if (typeof story.previousBooksSummary === 'string') {
      updates.previousBooksSummary = story.previousBooksSummary;
      if (story.previousBooksSummary.trim()) summaryItems.push('Previous Books Summary');
    }
  }

  // Cast
  if (Array.isArray(data.cast) && data.cast.length > 0) {
    const characters: Character[] = data.cast
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((c) => ({
        id: crypto.randomUUID(),
        name: asString(c.name),
        role: asString(c.role),
        description: asString(c.description),
        identity: asString(c.identity),
        physicalDescription: asString(c.physicalDescription),
        distinctFeatures: asString(c.distinctFeatures),
        coreValues: asString(c.coreValues),
        flaws: asString(c.flaws),
        fears: asString(c.fears),
        want: asString(c.want),
        need: asString(c.need),
        lie: asString(c.lie),
        sentenceCadence: asString(c.sentenceCadence),
        internalMonologue: asString(c.internalMonologue),
        humorStyle: asString(c.humorStyle),
        wordChoice: asString(c.wordChoice),
        voiceSample: asString(c.voiceSample),
      }));
    if (characters.length > 0) {
      updates.characters = characters;
      summaryItems.push(`${characters.length} ${characters.length === 1 ? 'character' : 'characters'}`);
    }
  }

  // Outline
  if (data.outline && typeof data.outline === 'object' && !Array.isArray(data.outline)) {
    const outline = data.outline as Record<string, unknown>;
    if (typeof outline.targetChapterCount === 'number' && Number.isFinite(outline.targetChapterCount) && outline.targetChapterCount > 0) {
      updates.targetChapterCount = Math.round(outline.targetChapterCount);
    }
    if (typeof outline.povType === 'string') {
      updates.povType = outline.povType;
    }
    if (typeof outline.dualPov === 'boolean') {
      updates.dualPov = outline.dualPov;
    }
    if (typeof outline.outlineTemplate === 'string') {
      updates.outlineTemplate = outline.outlineTemplate;
    }
    if (Array.isArray(outline.chapters) && outline.chapters.length > 0) {
      const chapters: ChapterOutline[] = outline.chapters
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((ch, idx) => ({
          id: crypto.randomUUID(),
          chapterNumber:
            typeof ch.chapterNumber === 'number' && Number.isFinite(ch.chapterNumber)
              ? ch.chapterNumber
              : idx + 1,
          title: asString(ch.title),
          summary: asString(ch.summary),
          pov: asString(ch.pov),
        }));
      if (chapters.length > 0) {
        updates.outline = chapters;
        summaryItems.push(`${chapters.length} outline ${chapters.length === 1 ? 'chapter' : 'chapters'}`);
      }
    } else if (
      updates.targetChapterCount !== undefined ||
      updates.povType !== undefined ||
      updates.dualPov !== undefined ||
      updates.outlineTemplate !== undefined
    ) {
      summaryItems.push('Outline settings');
    }
  }

  // Book Settings
  if (data.bookSettings && typeof data.bookSettings === 'object' && !Array.isArray(data.bookSettings)) {
    const bs = data.bookSettings as Record<string, unknown>;
    let hasAnySetting = false;
    const stringFields: Array<
      keyof Pick<
        NovelProject,
        | 'penName'
        | 'genre'
        | 'systemPrompt'
        | 'craftRules'
        | 'antiSlop'
        | 'antiPatterns'
        | 'sampleProse'
        | 'storySoFar'
        | 'reservedLocations'
      >
    > = [
      'penName',
      'genre',
      'systemPrompt',
      'craftRules',
      'antiSlop',
      'antiPatterns',
      'sampleProse',
      'storySoFar',
      'reservedLocations',
    ];
    for (const key of stringFields) {
      if (typeof bs[key] === 'string') {
        updates[key] = bs[key];
        if ((bs[key] as string).trim()) {
          hasAnySetting = true;
        }
      }
    }
    if (hasAnySetting) {
      summaryItems.push('Book Settings');
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new Error('This Book Codex file does not contain any Foundation data to import.');
  }

  return {
    updates,
    summaryItems,
    sourceTitle: typeof data.bookTitle === 'string' && data.bookTitle.trim() ? data.bookTitle.trim() : undefined,
  };
}
