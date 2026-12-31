import type { Character, ChapterOutline, NovelProject } from './store';
import { CODEX_FORMAT_ID, parseBookCodexJson } from './codex';

export type StoryBibleImportMode = 'full' | 'outline';

export interface ParsedStoryBible {
  sourceTitle?: string;
  story?: {
    premise?: string;
    synopsis?: string;
    previousBooksSummary?: string;
  };
  cast?: Array<Omit<Character, 'id'>>;
  outline?: {
    targetChapterCount?: number;
    povType?: string;
    dualPov?: boolean;
    outlineTemplate?: string;
    chapters?: Array<Omit<ChapterOutline, 'id'>>;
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

export interface StoryBibleMergeOptions {
  includeStory: boolean;
  includeCast: boolean;
  castMode: 'replace' | 'append';
  includeOutline: boolean;
  outlineMode: 'replace' | 'append';
  includeBookSettings: boolean;
}

function emptyCharacter(name = '', role = 'Supporting'): Omit<Character, 'id'> {
  return {
    name,
    role,
    description: '',
    identity: '',
    physicalDescription: '',
    distinctFeatures: '',
    coreValues: '',
    flaws: '',
    fears: '',
    want: '',
    need: '',
    lie: '',
    sentenceCadence: '',
    internalMonologue: '',
    humorStyle: '',
    wordChoice: '',
    voiceSample: '',
  };
}

function cleanLinePrefix(line: string): string {
  return line.replace(/\*\*/g, '').replace(/^\s*[-*•]\s*/, '').trim();
}

function parseMetadataBullet(line: string): { key: string; value: string } | null {
  const cleaned = cleanLinePrefix(line);
  const match = cleaned.match(/^([A-Za-z][A-Za-z0-9\s/()&-]{1,40}):\s*(.+)$/);
  if (!match) return null;
  return {
    key: match[1].trim().toLowerCase(),
    value: match[2].trim(),
  };
}

/**
 * Parses chapter outline entries from free-form Markdown or plain text.
 * Recognizes: "## Chapter 1: Title", "Chapter 1 - Title", "Ch. 1: Title",
 * "Prologue: Title", "Epilogue", or numbered lists "1. Title".
 */
export function parseOutlineChapters(text: string): Array<Omit<ChapterOutline, 'id'>> {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const chapters: Array<Omit<ChapterOutline, 'id'>> = [];

  // Heading-style or line-start chapter markers
  const chapterHeaderRegex =
    /^(?:#{1,4}\s*)?(?:\*\*)?(?:chapter|ch\.?)\s*(\d+)(?:\s*[:.\-–—]\s*(.*?))?(?:\*\*)?\s*$/i;
  const specialHeaderRegex =
    /^(?:#{1,4}\s*)?(?:\*\*)?(prologue|epilogue)(?:\s*[:.\-–—]\s*(.*?))?(?:\*\*)?\s*$/i;
  const numberedHeadingRegex =
    /^(?:#{1,4}\s+)(?:\*\*)?(\d+)\.\s*(.+?)(?:\*\*)?\s*$/;

  let current: Omit<ChapterOutline, 'id'> | null = null;
  let summaryLines: string[] = [];

  const flushCurrent = () => {
    if (!current) return;
    current.summary = summaryLines.join('\n').trim();
    chapters.push(current);
    current = null;
    summaryLines = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    const chMatch = trimmed.match(chapterHeaderRegex);
    if (chMatch) {
      flushCurrent();
      const num = parseInt(chMatch[1], 10);
      let title = (chMatch[2] || '').replace(/\*\*/g, '').trim();
      let pov = '';
      // Extract trailing POV tag like "Wall-to-Wall Trouble *(Josie)*" or "Title (Cole)"
      const trailingPovMatch = title.match(/^(.*?)\s*\*?\(([^)]+)\)\*?\s*$/);
      if (trailingPovMatch && trailingPovMatch[1].trim()) {
        title = trailingPovMatch[1].trim();
        pov = trailingPovMatch[2].trim();
      }
      current = {
        chapterNumber: Number.isFinite(num) ? num : chapters.length + 1,
        title: title || `Chapter ${num}`,
        summary: '',
        pov,
      };
      continue;
    }

    const spMatch = trimmed.match(specialHeaderRegex);
    if (spMatch) {
      flushCurrent();
      const kind = spMatch[1];
      const subtitle = (spMatch[2] || '').replace(/\*\*/g, '').trim();
      const isPrologue = kind.toLowerCase() === 'prologue';
      const nextNum = isPrologue
        ? 0
        : chapters.length > 0
        ? Math.max(...chapters.map((c) => c.chapterNumber)) + 1
        : 1;
      current = {
        chapterNumber: nextNum,
        title: subtitle ? `${kind}: ${subtitle}` : kind,
        summary: '',
        pov: '',
      };
      continue;
    }

    const numHeadMatch = trimmed.match(numberedHeadingRegex);
    if (numHeadMatch) {
      flushCurrent();
      const num = parseInt(numHeadMatch[1], 10);
      current = {
        chapterNumber: Number.isFinite(num) ? num : chapters.length + 1,
        title: numHeadMatch[2].replace(/\*\*/g, '').trim(),
        summary: '',
        pov: '',
      };
      continue;
    }

    if (current) {
      // Check for a POV line right under the chapter header
      const povMatch = cleanLinePrefix(trimmed).match(/^(?:pov|point of view|perspective)\s*:\s*(.+)$/i);
      if (povMatch && !current.pov) {
        current.pov = povMatch[1].trim();
        continue;
      }
      // Strip leading "Summary:" label if present on the first summary line
      const summaryLabelMatch = trimmed.match(/^(?:[-*•]\s*)?(?:\*\*)?(?:summary|plot|beats?|events?)\s*:\s*(?:\*\*)?\s*(.*)$/i);
      if (summaryLabelMatch && summaryLines.length === 0) {
        if (summaryLabelMatch[1].trim()) {
          summaryLines.push(summaryLabelMatch[1].trim());
        }
        continue;
      }
      summaryLines.push(rawLine);
    }
  }

  flushCurrent();

  // Fallback: if no "Chapter N" headers were found, try plain numbered list "1. Title — summary"
  if (chapters.length === 0) {
    const listItemRegex = /^(\d+)[.)]\s+(?:\*\*)?([^:\-–—\n]+?)(?:\*\*)?(?:\s*[:\-–—]\s*(.*))?$/;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      const m = trimmed.match(listItemRegex);
      if (m) {
        flushCurrent();
        const num = parseInt(m[1], 10);
        current = {
          chapterNumber: Number.isFinite(num) ? num : chapters.length + 1,
          title: m[2].trim(),
          summary: '',
          pov: '',
        };
        if (m[3]?.trim()) {
          summaryLines.push(m[3].trim());
        }
      } else if (current && trimmed) {
        const povMatch = cleanLinePrefix(trimmed).match(/^(?:pov|point of view)\s*:\s*(.+)$/i);
        if (povMatch && !current.pov) {
          current.pov = povMatch[1].trim();
        } else {
          summaryLines.push(trimmed);
        }
      }
    }
    flushCurrent();
  }

  // Normalize chapter numbers (if prologue used 0, keep sequential 1..N only if no chapter 0 desired,
  // otherwise sort by chapterNumber)
  return chapters.map((ch, idx) => ({
    ...ch,
    chapterNumber: ch.chapterNumber > 0 ? ch.chapterNumber : idx + 1,
  }));
}

function parseCastSection(sectionText: string): Array<Omit<Character, 'id'>> {
  const lines = sectionText.replace(/\r\n/g, '\n').split('\n');
  const characters: Array<Omit<Character, 'id'>> = [];

  let current: Omit<Character, 'id'> | null = null;
  let descLines: string[] = [];

  const flush = () => {
    if (!current) return;
    if (descLines.length > 0) {
      const joined = descLines.join('\n').trim();
      current.description = current.description
        ? `${current.description}\n${joined}`
        : joined;
    }
    if (current.name.trim() || current.description.trim()) {
      characters.push(current);
    }
    current = null;
    descLines = [];
  };

  const assignTrait = (char: Omit<Character, 'id'>, key: string, value: string): boolean => {
    if (key === 'role' || key === 'archetype') {
      char.role = value;
      return true;
    }
    if (key === 'overview' || key === 'summary' || key === 'description' || key === 'bio') {
      char.description = char.description ? `${char.description}\n${value}` : value;
      return true;
    }
    if (key.includes('identity') || key.includes('background') || key.includes('occupation')) {
      char.identity = char.identity ? `${char.identity}; ${value}` : value;
      return true;
    }
    if (key.includes('physical') || key.includes('appearance') || key === 'looks' || key === 'age') {
      char.physicalDescription = char.physicalDescription ? `${char.physicalDescription}; ${value}` : value;
      return true;
    }
    if (key.includes('distinct') || key.includes('mannerism') || key.includes('quirk') || key.includes('trait')) {
      char.distinctFeatures = char.distinctFeatures ? `${char.distinctFeatures}; ${value}` : value;
      return true;
    }
    if (key.includes('value') || key.includes('belief') || key.includes('moral')) {
      char.coreValues = char.coreValues ? `${char.coreValues}; ${value}` : value;
      return true;
    }
    if (key.includes('flaw') || key.includes('weakness')) {
      char.flaws = char.flaws ? `${char.flaws}; ${value}` : value;
      return true;
    }
    if (key.includes('fear') || key.includes('phobia')) {
      char.fears = char.fears ? `${char.fears}; ${value}` : value;
      return true;
    }
    if (key.includes('want') || key.includes('external goal') || key === 'goal') {
      char.want = char.want ? `${char.want}; ${value}` : value;
      return true;
    }
    if (key.includes('need') || key.includes('internal growth') || key.includes('arc')) {
      char.need = char.need ? `${char.need}; ${value}` : value;
      return true;
    }
    if (key.includes('lie') || key.includes('misbelief') || key.includes('wound')) {
      char.lie = char.lie ? `${char.lie}; ${value}` : value;
      return true;
    }
    if (key.includes('cadence') || key.includes('syntax') || key.includes('rhythm')) {
      char.sentenceCadence = char.sentenceCadence ? `${char.sentenceCadence}; ${value}` : value;
      return true;
    }
    if (
      key.includes('internal monologue') ||
      key.includes('interiority') ||
      key.includes('inner voice') ||
      key.includes('lens')
    ) {
      char.internalMonologue = char.internalMonologue ? `${char.internalMonologue}; ${value}` : value;
      return true;
    }
    if (key.includes('humor') || key.includes('wit') || key.includes('banter')) {
      char.humorStyle = char.humorStyle ? `${char.humorStyle}; ${value}` : value;
      return true;
    }
    if (
      key.includes('word choice') ||
      key.includes('diction') ||
      key.includes('lexicon') ||
      key.includes('vocabulary') ||
      key.includes('taboo') ||
      key.includes('slang')
    ) {
      char.wordChoice = char.wordChoice ? `${char.wordChoice}; ${value}` : value;
      return true;
    }
    if (key.includes('voice sample') || key.includes('voice calibration') || key === 'sample voice') {
      char.voiceSample = char.voiceSample ? `${char.voiceSample}\n${value}` : value;
      return true;
    }
    return false;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Character heading formats:
    // 1. "### Name (Role)" or "### Name - Role"
    // 2. "**Name (28):** Description..." or "**Name (Protagonist):** Description..."
    // 3. "**Name** (Role): Description..." or "- **Name** — Role: Description..."
    const h3Match = trimmed.match(/^#{3,4}\s+(.+)$/);
    const boldWithColonInsideMatch =
      !h3Match &&
      trimmed.match(/^(?:[-*•]\s*)?\*\*([^*:]{2,70}):\*\*\s*(.*)$/);
    const boldHeadingMatch =
      !h3Match &&
      !boldWithColonInsideMatch &&
      trimmed.match(/^(?:[-*•]\s*)?\*\*([^*]{2,60})\*\*(?:\s*\(([^)]+)\)|\s*[-–—]\s*([^:]{2,40}))?\s*:?\s*(.*)$/);

    const buildCharFromLabel = (rawLabel: string, explicitRole?: string): Omit<Character, 'id'> => {
      const parenMatch = rawLabel.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      const dashMatch = !parenMatch && rawLabel.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      if (parenMatch) {
        const name = parenMatch[1].trim();
        const detail = parenMatch[2].trim();
        // If parenthetical is an age (e.g. "28" or "age 28"), store it in physicalDescription
        if (/^(?:age\s*)?\d{1,3}$/i.test(detail)) {
          const c = emptyCharacter(name, explicitRole || 'Supporting');
          c.physicalDescription = `Age ${detail.replace(/^age\s*/i, '')}`;
          return c;
        }
        return emptyCharacter(name, explicitRole || detail);
      }
      if (dashMatch) {
        return emptyCharacter(dashMatch[1].trim(), explicitRole || dashMatch[2].trim());
      }
      return emptyCharacter(rawLabel.trim(), explicitRole || 'Supporting');
    };

    const isTraitLabel = (label: string) =>
      /^(?:role|identity|physical|distinct|core values|flaws|fears|the want|want|the need|need|the lie|lie|sentence cadence|cadence|internal monologue|interiority|humor|word choice|diction|character voice sample|voice sample|overview|description|age|appearance|background|goal|summary|notes?)\b/i.test(
        label.trim()
      );

    if (h3Match) {
      flush();
      const rawTitle = h3Match[1].replace(/\*\*/g, '').trim();
      current = buildCharFromLabel(rawTitle);
      continue;
    }

    if (boldWithColonInsideMatch && !isTraitLabel(boldWithColonInsideMatch[1])) {
      flush();
      current = buildCharFromLabel(boldWithColonInsideMatch[1].trim());
      if (boldWithColonInsideMatch[2]?.trim()) {
        descLines.push(boldWithColonInsideMatch[2].trim());
      }
      continue;
    }

    if (boldHeadingMatch && !isTraitLabel(boldHeadingMatch[1])) {
      flush();
      const explicitRole = (boldHeadingMatch[2] || boldHeadingMatch[3] || '').trim() || undefined;
      current = buildCharFromLabel(boldHeadingMatch[1].trim(), explicitRole);
      if (boldHeadingMatch[4]?.trim()) {
        descLines.push(boldHeadingMatch[4].trim());
      }
      continue;
    }

    if (current) {
      const kv = parseMetadataBullet(trimmed);
      if (kv && assignTrait(current, kv.key, kv.value)) {
        continue;
      }
      descLines.push(trimmed.replace(/^\s*[-*•]\s*/, ''));
    }
  }

  flush();
  return characters;
}

interface SectionBlock {
  level: number;
  heading: string;
  body: string;
}

function splitMarkdownSections(text: string): { preamble: string; sections: SectionBlock[] } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const preambleLines: string[] = [];
  const sections: SectionBlock[] = [];

  let currentHeading: { level: number; heading: string } | null = null;
  let bodyLines: string[] = [];

  const flush = () => {
    if (currentHeading) {
      sections.push({
        level: currentHeading.level,
        heading: currentHeading.heading,
        body: bodyLines.join('\n').trim(),
      });
      bodyLines = [];
    }
  };

  for (const line of lines) {
    const mdHeading = line.match(/^(#{1,3})\s+(.+?)\s*$/);
    // Also recognize plain-text ALL-CAPS section titles like "PREMISE", "CAST", "OUTLINE"
    const capsHeading =
      !mdHeading &&
      line.match(/^(STORY|PREMISE|SYNOPSIS|EXPANDED SYNOPSIS|PREVIOUS BOOKS SUMMARY|CAST|CHARACTERS|OUTLINE|CHAPTER OUTLINE|BOOK SETTINGS|STORY MEMORY)\s*:?\s*$/);

    if (mdHeading) {
      const level = mdHeading[1].length;
      const heading = mdHeading[2].replace(/\*\*/g, '').trim();
      if (level <= 2) {
        flush();
        currentHeading = { level, heading };
      } else if (currentHeading) {
        bodyLines.push(line);
      } else {
        flush();
        currentHeading = { level, heading };
      }
      continue;
    }

    if (capsHeading) {
      flush();
      currentHeading = { level: 2, heading: capsHeading[1].trim() };
      continue;
    }

    if (currentHeading) {
      bodyLines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  flush();
  return {
    preamble: preambleLines.join('\n').trim(),
    sections,
  };
}

function extractSubSections(body: string): Array<{ heading: string; content: string }> {
  const lines = body.split('\n');
  const subs: Array<{ heading: string; content: string }> = [];
  let currentHeading = '';
  let currentLines: string[] = [];

  const flush = () => {
    if (currentHeading || currentLines.length > 0) {
      subs.push({
        heading: currentHeading,
        content: currentLines.join('\n').trim(),
      });
    }
    currentLines = [];
  };

  for (const line of lines) {
    const h3 = line.match(/^#{3,4}\s+(.+?)\s*$/);
    if (h3) {
      flush();
      currentHeading = h3[1].replace(/\*\*/g, '').trim();
    } else {
      currentLines.push(line);
    }
  }
  flush();
  return subs;
}

/**
 * Local, zero-AI parser for DraftSuite .json codices, Markdown/plain-text Story Bibles,
 * and outline-only documents.
 */
export function parseStoryBibleLocal(
  rawText: string,
  mode: StoryBibleImportMode = 'full'
): ParsedStoryBible {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Please upload a file or paste text before parsing.');
  }

  // 1. If JSON, check if it's a DraftSuite Book Codex
  if (trimmed.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(trimmed);
      if (parsedJson && typeof parsedJson === 'object' && parsedJson.format === CODEX_FORMAT_ID) {
        const codexRes = parseBookCodexJson(trimmed);
        const u = codexRes.updates;
        const result: ParsedStoryBible = {
          sourceTitle: codexRes.sourceTitle,
        };
        if (mode === 'full') {
          if (u.premise || u.synopsis || u.previousBooksSummary) {
            result.story = {
              ...(u.premise ? { premise: u.premise } : {}),
              ...(u.synopsis ? { synopsis: u.synopsis } : {}),
              ...(u.previousBooksSummary ? { previousBooksSummary: u.previousBooksSummary } : {}),
            };
          }
          if (u.characters && u.characters.length > 0) {
            result.cast = u.characters.map(({ id: _id, ...rest }) => rest);
          }
          if (
            u.penName ||
            u.genre ||
            u.systemPrompt ||
            u.craftRules ||
            u.antiSlop ||
            u.antiPatterns ||
            u.sampleProse ||
            u.storySoFar ||
            u.reservedLocations
          ) {
            result.bookSettings = {
              ...(u.penName ? { penName: u.penName } : {}),
              ...(u.genre ? { genre: u.genre } : {}),
              ...(u.systemPrompt ? { systemPrompt: u.systemPrompt } : {}),
              ...(u.craftRules ? { craftRules: u.craftRules } : {}),
              ...(u.antiSlop ? { antiSlop: u.antiSlop } : {}),
              ...(u.antiPatterns ? { antiPatterns: u.antiPatterns } : {}),
              ...(u.sampleProse ? { sampleProse: u.sampleProse } : {}),
              ...(u.storySoFar ? { storySoFar: u.storySoFar } : {}),
              ...(u.reservedLocations ? { reservedLocations: u.reservedLocations } : {}),
            };
          }
        }
        if (
          (u.outline && u.outline.length > 0) ||
          u.targetChapterCount ||
          u.povType ||
          u.dualPov ||
          u.outlineTemplate
        ) {
          result.outline = {
            ...(u.targetChapterCount ? { targetChapterCount: u.targetChapterCount } : {}),
            ...(u.povType ? { povType: u.povType } : {}),
            ...(u.dualPov ? { dualPov: u.dualPov } : {}),
            ...(u.outlineTemplate ? { outlineTemplate: u.outlineTemplate } : {}),
            ...(u.outline && u.outline.length > 0
              ? { chapters: u.outline.map(({ id: _id, ...rest }) => rest) }
              : {}),
          };
        }
        return result;
      }
    } catch {
      // Not valid JSON; continue as text
    }
  }

  // 2. Outline-only fast path
  if (mode === 'outline') {
    const chapters = parseOutlineChapters(trimmed);
    const result: ParsedStoryBible = {};
    const outline: NonNullable<ParsedStoryBible['outline']> = {};
    if (chapters.length > 0) {
      outline.chapters = chapters;
      outline.targetChapterCount = chapters.length;
    }
    // Check top metadata lines for POV / Target Chapters
    for (const line of trimmed.split('\n').slice(0, 15)) {
      const kv = parseMetadataBullet(line);
      if (!kv) continue;
      if (kv.key.includes('perspective') || kv.key === 'pov type') {
        outline.povType = kv.value;
      } else if (kv.key.includes('dual pov')) {
        outline.dualPov = /^(yes|true|1)$/i.test(kv.value);
      } else if (kv.key.includes('target chapter')) {
        const n = parseInt(kv.value, 10);
        if (Number.isFinite(n) && n > 0) outline.targetChapterCount = n;
      }
    }
    if (Object.keys(outline).length > 0) {
      result.outline = outline;
    }
    return result;
  }

  // 3. Full Story Bible heuristic parser
  const result: ParsedStoryBible = {};
  const story: NonNullable<ParsedStoryBible['story']> = {};
  const outline: NonNullable<ParsedStoryBible['outline']> = {};
  const bookSettings: NonNullable<ParsedStoryBible['bookSettings']> = {};

  const { preamble, sections } = splitMarkdownSections(trimmed);

  // Extract metadata from preamble and level-1 title section (supports pipe-separated metadata)
  const parseTopMeta = (block: string) => {
    for (const line of block.split('\n')) {
      const segments = line.includes('|') ? line.split('|') : [line];
      for (const seg of segments) {
        const kv = parseMetadataBullet(seg);
        if (!kv) continue;
        if (kv.key === 'pen name' || kv.key === 'author') {
          bookSettings.penName = kv.value;
        } else if (kv.key === 'genre') {
          bookSettings.genre = kv.value;
        } else if (kv.key === 'premise' || kv.key === 'logline' || kv.key === 'hook') {
          story.premise = kv.value;
        } else if (kv.key.includes('perspective') || kv.key === 'pov type' || kv.key === 'pov') {
          const lower = kv.value.toLowerCase();
          if (lower.includes('first-person') || lower.includes('first person')) {
            outline.povType = 'First Person (I/me)';
          } else if (lower.includes('omniscient')) {
            outline.povType = 'Third Person Omniscient';
          } else if (lower.includes('third')) {
            outline.povType = 'Third Person Limited';
          } else {
            outline.povType = kv.value;
          }
          if (lower.includes('dual')) {
            outline.dualPov = true;
          }
        } else if (kv.key.includes('dual pov')) {
          outline.dualPov = /^(yes|true|1)$/i.test(kv.value);
        } else if (kv.key.includes('target chapter') || kv.key.includes('target length')) {
          const chapMatch = kv.value.match(/(\d+)\s*chapters?/i) || kv.value.match(/^(\d+)$/);
          if (chapMatch) {
            const n = parseInt(chapMatch[1], 10);
            if (Number.isFinite(n) && n > 0) outline.targetChapterCount = n;
          }
        }
      }
    }
  };

  if (preamble) parseTopMeta(preamble);

  for (const sec of sections) {
    const h = sec.heading.toLowerCase();

    // Level 1 title (e.g. "# My Novel — Book Codex")
    if (sec.level === 1 && !result.sourceTitle) {
      result.sourceTitle = sec.heading.replace(/\s*[—–-]\s*(book codex|story bible)$/i, '').trim();
      if (sec.body) parseTopMeta(sec.body);
      continue;
    }

    // Story section (may have ### Premise / ### Expanded Synopsis / ### Previous Books Summary)
    if (h === 'story' || h.includes('story overview')) {
      const subs = extractSubSections(sec.body);
      for (const sub of subs) {
        const sh = sub.heading.toLowerCase();
        if (!sub.content) continue;
        if (sh.includes('premise') || sh.includes('logline') || sh.includes('hook')) {
          story.premise = sub.content;
        } else if (sh.includes('previous book')) {
          story.previousBooksSummary = sub.content;
        } else if (sh.includes('synopsis') || sh.includes('summary') || sh.includes('plot')) {
          story.synopsis = sub.content;
        } else if (!sh && !story.premise) {
          story.premise = sub.content;
        }
      }
      continue;
    }

    if (h === 'premise' || h === 'logline' || h === 'hook' || h.includes('core concept')) {
      if (sec.body) story.premise = sec.body;
      continue;
    }

    if (h.includes('synopsis') || h === 'plot summary' || h === 'story summary') {
      if (sec.body) story.synopsis = sec.body;
      continue;
    }

    if (h.includes('previous book')) {
      if (sec.body) story.previousBooksSummary = sec.body;
      continue;
    }

    if (h.includes('cast') || h.includes('character')) {
      const parsedChars = parseCastSection(sec.body);
      if (parsedChars.length > 0) {
        result.cast = [...(result.cast || []), ...parsedChars];
      }
      continue;
    }

    if (h.includes('outline') || h === 'chapters' || h === 'chapter breakdown' || h === 'chapter list') {
      parseTopMeta(sec.body);
      const subs = extractSubSections(sec.body);
      for (const sub of subs) {
        if (sub.heading.toLowerCase().includes('structural template') || sub.heading.toLowerCase().includes('beat sheet')) {
          outline.outlineTemplate = sub.content;
        }
      }
      const chapters = parseOutlineChapters(sec.body);
      if (chapters.length > 0) {
        outline.chapters = [...(outline.chapters || []), ...chapters];
        if (!outline.targetChapterCount) {
          outline.targetChapterCount = outline.chapters.length;
        }
      }
      continue;
    }

    if (h.includes('book settings') || h.includes('style') || h.includes('guardrails') || h.includes('voice')) {
      parseTopMeta(sec.body);
      const subs = extractSubSections(sec.body);
      let matchedAnySub = false;
      for (const sub of subs) {
        const sh = sub.heading.toLowerCase();
        if (!sub.content) continue;
        if (sh.includes('system prompt')) { bookSettings.systemPrompt = sub.content; matchedAnySub = true; }
        else if (sh.includes('craft rules')) { bookSettings.craftRules = sub.content; matchedAnySub = true; }
        else if (sh.includes('anti-slop') || sh.includes('banned words')) { bookSettings.antiSlop = sub.content; matchedAnySub = true; }
        else if (sh.includes('anti-pattern')) { bookSettings.antiPatterns = sub.content; matchedAnySub = true; }
        else if (sh.includes('sample prose')) { bookSettings.sampleProse = sub.content; matchedAnySub = true; }
        else if (sh.includes('story memory') || sh.includes('story so far')) { bookSettings.storySoFar = sub.content; matchedAnySub = true; }
        else if (sh.includes('reserved location')) { bookSettings.reservedLocations = sub.content; matchedAnySub = true; }
      }
      if (!matchedAnySub && h.includes('voice') && sec.body.trim()) {
        bookSettings.craftRules = bookSettings.craftRules
          ? `${bookSettings.craftRules}\n\n${sec.body.trim()}`
          : sec.body.trim();
      }
      continue;
    }

    if (h.includes('story memory') || h.includes('story so far') || h.includes('continuity')) {
      if (sec.body) bookSettings.storySoFar = sec.body;
      continue;
    }

    // If a top-level heading is itself "Chapter 1: ..." (an outline without an ## Outline wrapper)
    if (/^(?:chapter|ch\.?)\s*\d+|^(?:prologue|epilogue)/i.test(sec.heading)) {
      const chBlock = `## ${sec.heading}\n${sec.body}`;
      const chs = parseOutlineChapters(chBlock);
      if (chs.length > 0) {
        outline.chapters = [...(outline.chapters || []), ...chs];
      }
    }
  }

  // Fallback: if no sections matched at all, try scanning the entire text for chapters
  if (
    Object.keys(story).length === 0 &&
    !result.cast?.length &&
    Object.keys(outline).length === 0 &&
    Object.keys(bookSettings).length === 0
  ) {
    const fallbackChapters = parseOutlineChapters(trimmed);
    if (fallbackChapters.length > 0) {
      outline.chapters = fallbackChapters;
      outline.targetChapterCount = fallbackChapters.length;
    }
  }

  if (Object.keys(story).length > 0) result.story = story;
  if (Object.keys(outline).length > 0) result.outline = outline;
  if (Object.keys(bookSettings).length > 0) result.bookSettings = bookSettings;

  return result;
}

export function hasParsedBibleData(parsed: ParsedStoryBible): boolean {
  return Boolean(
    (parsed.story && Object.keys(parsed.story).length > 0) ||
      (parsed.cast && parsed.cast.length > 0) ||
      (parsed.outline && Object.keys(parsed.outline).length > 0) ||
      (parsed.bookSettings && Object.keys(parsed.bookSettings).length > 0)
  );
}

export function buildProjectUpdatesFromParsedBible(
  parsed: ParsedStoryBible,
  options: StoryBibleMergeOptions,
  currentProject: NovelProject
): { updates: Partial<NovelProject>; importedLabels: string[] } {
  const updates: Partial<NovelProject> = {};
  const importedLabels: string[] = [];

  if (options.includeStory && parsed.story) {
    if (parsed.story.premise?.trim()) {
      updates.premise = parsed.story.premise;
      importedLabels.push('Premise');
    }
    if (parsed.story.synopsis?.trim()) {
      updates.synopsis = parsed.story.synopsis;
      importedLabels.push('Synopsis');
    }
    if (parsed.story.previousBooksSummary?.trim()) {
      updates.previousBooksSummary = parsed.story.previousBooksSummary;
      importedLabels.push('Previous Books Summary');
    }
  }

  if (options.includeCast && parsed.cast && parsed.cast.length > 0) {
    const newChars: Character[] = parsed.cast.map((c) => ({
      ...emptyCharacter(),
      ...c,
      id: crypto.randomUUID(),
    }));
    updates.characters =
      options.castMode === 'append'
        ? [...currentProject.characters, ...newChars]
        : newChars;
    importedLabels.push(`${newChars.length} ${newChars.length === 1 ? 'character' : 'characters'}`);
  }

  if (options.includeOutline && parsed.outline) {
    if (parsed.outline.povType?.trim()) updates.povType = parsed.outline.povType;
    if (typeof parsed.outline.dualPov === 'boolean') updates.dualPov = parsed.outline.dualPov;
    if (parsed.outline.outlineTemplate?.trim()) updates.outlineTemplate = parsed.outline.outlineTemplate;

    if (parsed.outline.chapters && parsed.outline.chapters.length > 0) {
      if (options.outlineMode === 'append' && currentProject.outline.length > 0) {
        const maxNum = currentProject.outline.reduce(
          (max, ch) => Math.max(max, ch.chapterNumber),
          0
        );
        const appended: ChapterOutline[] = parsed.outline.chapters.map((ch, idx) => ({
          id: crypto.randomUUID(),
          chapterNumber: maxNum + idx + 1,
          title: ch.title || `Chapter ${maxNum + idx + 1}`,
          summary: ch.summary || '',
          pov: ch.pov || '',
        }));
        updates.outline = [...currentProject.outline, ...appended];
        updates.targetChapterCount = updates.outline.length;
        importedLabels.push(
          `${appended.length} appended outline ${appended.length === 1 ? 'chapter' : 'chapters'}`
        );
      } else {
        const replaced: ChapterOutline[] = parsed.outline.chapters.map((ch, idx) => ({
          id: crypto.randomUUID(),
          chapterNumber: ch.chapterNumber > 0 ? ch.chapterNumber : idx + 1,
          title: ch.title || `Chapter ${idx + 1}`,
          summary: ch.summary || '',
          pov: ch.pov || '',
        }));
        updates.outline = replaced;
        updates.targetChapterCount = parsed.outline.targetChapterCount || replaced.length;
        importedLabels.push(
          `${replaced.length} outline ${replaced.length === 1 ? 'chapter' : 'chapters'}`
        );
      }

      // Ensure every outlined chapter has a corresponding ChapterData entry while keeping existing drafts intact
      const existingByNum = new Set(currentProject.chapters.map((c) => c.chapterNumber));
      const missingChapters = updates.outline
        .filter((o) => !existingByNum.has(o.chapterNumber))
        .map((o) => ({
          id: crypto.randomUUID(),
          chapterNumber: o.chapterNumber,
          content: '',
          status: 'pending' as const,
        }));
      if (missingChapters.length > 0) {
        updates.chapters = [...currentProject.chapters, ...missingChapters];
      }
    } else if (
      parsed.outline.targetChapterCount ||
      parsed.outline.povType ||
      parsed.outline.outlineTemplate
    ) {
      if (parsed.outline.targetChapterCount) {
        updates.targetChapterCount = parsed.outline.targetChapterCount;
      }
      importedLabels.push('Outline settings');
    }
  }

  if (options.includeBookSettings && parsed.bookSettings) {
    const bs = parsed.bookSettings;
    let addedAny = false;
    if (bs.penName?.trim()) { updates.penName = bs.penName; addedAny = true; }
    if (bs.genre?.trim()) { updates.genre = bs.genre; addedAny = true; }
    if (bs.systemPrompt?.trim()) { updates.systemPrompt = bs.systemPrompt; addedAny = true; }
    if (bs.craftRules?.trim()) { updates.craftRules = bs.craftRules; addedAny = true; }
    if (bs.antiSlop?.trim()) { updates.antiSlop = bs.antiSlop; addedAny = true; }
    if (bs.antiPatterns?.trim()) { updates.antiPatterns = bs.antiPatterns; addedAny = true; }
    if (bs.sampleProse?.trim()) { updates.sampleProse = bs.sampleProse; addedAny = true; }
    if (bs.storySoFar?.trim()) { updates.storySoFar = bs.storySoFar; addedAny = true; }
    if (bs.reservedLocations?.trim()) { updates.reservedLocations = bs.reservedLocations; addedAny = true; }
    if (addedAny) importedLabels.push('Book Settings');
  }

  return { updates, importedLabels };
}
