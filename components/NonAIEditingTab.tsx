'use client';

import React, { useState, useMemo } from 'react';
import { NovelProject, ChapterData, useStore } from '@/lib/store';
import {
  BarChart3,
  Search,
  Repeat,
  BookOpen,
  Clock,
  FileText,
  AlignLeft,
  ArrowUpRight,
  Plus,
  X,
  RotateCcw,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';

interface NonAIEditingTabProps {
  project: NovelProject;
  onSelectChapter: (chapterNumber: number) => void;
}

type SubTab = 'stats' | 'find-replace' | 'crutch-words' | 'guardrails';

const DEFAULT_CRUTCH_WORDS = [
  'just',
  'really',
  'very',
  'suddenly',
  'actually',
  'literally',
  'seemed',
  'felt',
  'began to',
  'started to',
  'looked',
  'turned',
  'nodded',
  'shrugged',
  'almost',
  'somehow',
  'quite',
  'maybe',
];

const STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'they', 'them', 'their', 'there', 'then',
  'than', 'were', 'been', 'have', 'into', 'your', 'about', 'what', 'when',
  'where', 'which', 'while', 'would', 'could', 'should', 'will', 'just',
  'like', 'more', 'some', 'only', 'over', 'such', 'even', 'most', 'also',
  'back', 'down', 'here', 'just', 'know', 'made', 'make', 'much', 'must',
  'said', 'says', 'same', 'still', 'take', 'tell', 'than', 'through',
  'time', 'very', 'well', 'were', 'what', 'without', 'before', 'after',
  'again', 'around', 'because', 'between', 'didn', 'doesn', 'don', 'wasn',
  'weren', 'wouldn', 'couldn', 'himself', 'herself', 'themselves', 'myself',
  'yourself', 'herself', 'other', 'every', 'never', 'always', 'being',
  'going', 'having', 'doing', 'those', 'these', 'under', 'until', 'against',
  'across', 'behind', 'beside', 'inside', 'outside', 'toward', 'towards',
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?]["”']?)\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 0 && /[a-zA-Z0-9]/.test(s));
}

function formatReadingTime(words: number): string {
  const totalMinutes = Math.max(1, Math.round(words / 250));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function extractBannedTermsFromGuardrails(antiSlop?: string, antiPatterns?: string): Array<{ label: string; pattern: RegExp; query: string }> {
  const rawTerms = new Set<string>();

  const addTerm = (raw: string) => {
    const cleaned = raw
      .replace(/^[\s"'‘’“”•*-]+|[\s"'‘’“”.,;:!?]+$/g, '')
      .trim();
    if (!cleaned || cleaned.length < 2 || cleaned.length > 60) return;
    // Skip instructional prose fragments
    if (/^(?:never|avoid|do not|strictly|including|banned|clich|words|phrases|or|and|e\.g\.)$/i.test(cleaned)) return;
    rawTerms.add(cleaned);
  };

  // 1. Extract quoted terms from both antiSlop and antiPatterns (e.g., 'smells like', 'testament')
  const combined = [antiSlop || '', antiPatterns || ''].join('\n');
  for (const m of combined.matchAll(/['‘"“]([^'’"”\n]{2,55})['’"”]/g)) {
    if (m[1]) addTerm(m[1]);
  }

  // 2. Extract parenthesized comma-separated lists (e.g., "(space-, cyber-, quantum, laser, sector)")
  for (const m of combined.matchAll(/\(([^()\n]{4,350})\)/g)) {
    const inside = m[1];
    if (inside && inside.includes(',')) {
      for (const part of inside.split(',')) {
        const p = part.replace(/^(?:e\.g\.|like|such as|or|and)\s+/i, '').trim();
        if (p && p.split(/\s+/).length <= 4) addTerm(p);
      }
    }
  }

  // 3. Extract plain comma/newline lists from antiSlop directly (when user enters simple comma-separated banned words)
  if (antiSlop) {
    for (const line of antiSlop.split('\n')) {
      const stripped = line.replace(/^[-*•]\s*(?:\*\*NEVER:\*\*\s*)?/i, '').trim();
      const afterColon = stripped.includes(':') ? stripped.split(':').slice(1).join(':') : stripped;
      if (afterColon.includes(',')) {
        for (const part of afterColon.split(',')) {
          const p = part.replace(/^(?:or|and|including)\s+/i, '').trim();
          if (p && p.split(/\s+/).length <= 5) addTerm(p);
        }
      }
    }
  }

  const results: Array<{ label: string; pattern: RegExp; query: string }> = [];
  const seen = new Set<string>();

  for (const term of rawTerms) {
    const lower = term.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    try {
      if (term.endsWith('-') && term.length >= 3) {
        // Prefix ban (e.g. "astro-" matches "astrogator", "astro-nav")
        const stem = term.slice(0, -1);
        results.push({
          label: term,
          pattern: new RegExp(`\\b${escapeRegExp(stem)}[a-z-]+\\b`, 'gi'),
          query: stem,
        });
      } else if (term.startsWith('-') && term.length >= 3) {
        // Suffix ban (e.g. "-ium") — skip overly broad 3-letter suffixes unless followed by word boundary
        const suffix = term.slice(1);
        results.push({
          label: term,
          pattern: new RegExp(`\\b[a-z]{3,}${escapeRegExp(suffix)}\\b`, 'gi'),
          query: suffix,
        });
      } else if (/^smells\s+like$/i.test(term)) {
        results.push({
          label: term,
          pattern: /\bsmell(?:s|ed|ing)?\s+like\b/gi,
          query: 'smell',
        });
      } else {
        results.push({
          label: term,
          pattern: new RegExp(`\\b${escapeRegExp(term)}\\b`, 'gi'),
          query: term,
        });
      }
    } catch {
      // Skip invalid regexes
    }
  }

  return results;
}

export function NonAIEditingTab({ project, onSelectChapter }: NonAIEditingTabProps) {
  const { state, updateProject } = useStore();
  const [subTab, setSubTab] = useState<SubTab>('stats');

  // Find & Replace state
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [scopeChapter, setScopeChapter] = useState<'all' | number>('all');
  const [replaceFeedback, setReplaceFeedback] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<ChapterData[] | null>(null);

  // Crutch words state
  const [crutchWords, setCrutchWords] = useState<string[]>(DEFAULT_CRUTCH_WORDS);
  const [newCrutchWord, setNewCrutchWord] = useState('');
  const [crutchScope, setCrutchScope] = useState<'all' | number>('all');

  const chaptersWithMeta = useMemo(() => {
    const outlineMap = new Map(project.outline.map(o => [o.chapterNumber, o]));
    return [...project.chapters]
      .sort((a, b) => a.chapterNumber - b.chapterNumber)
      .map(ch => {
        const outline = outlineMap.get(ch.chapterNumber);
        const content = ch.content || '';
        const words = countWords(content);
        const sentences = splitSentences(content);
        const avgSentenceLength =
          sentences.length > 0 ? Math.round((words / sentences.length) * 10) / 10 : 0;
        const paragraphs = content
          .split(/\n\s*\n/)
          .map(p => p.trim())
          .filter(Boolean).length;
        const dialogueMatches = content.match(/["“][^"”\n]+["”]/g) || [];
        const dialogueWords = dialogueMatches.reduce((sum, m) => sum + countWords(m), 0);
        const dialoguePct = words > 0 ? Math.min(100, Math.round((dialogueWords / words) * 100)) : 0;

        return {
          ...ch,
          title: outline?.title || `Chapter ${ch.chapterNumber}`,
          words,
          sentences,
          avgSentenceLength,
          paragraphs,
          dialoguePct,
        };
      });
  }, [project.chapters, project.outline]);

  const manuscriptStats = useMemo(() => {
    const totalWords = chaptersWithMeta.reduce((sum, c) => sum + c.words, 0);
    const totalParagraphs = chaptersWithMeta.reduce((sum, c) => sum + c.paragraphs, 0);
    const draftedCount = chaptersWithMeta.filter(c => c.words > 0).length;
    const allSentences = chaptersWithMeta.flatMap(c => c.sentences);
    const avgSentenceLength =
      allSentences.length > 0 ? Math.round((totalWords / allSentences.length) * 10) / 10 : 0;

    let shortCount = 0;
    let mediumCount = 0;
    let longCount = 0;
    for (const s of allSentences) {
      const w = countWords(s);
      if (w <= 10) shortCount++;
      else if (w <= 25) mediumCount++;
      else longCount++;
    }

    const totalSentences = allSentences.length || 1;
    const maxChapterWords = Math.max(1, ...chaptersWithMeta.map(c => c.words));

    return {
      totalWords,
      totalParagraphs,
      draftedCount,
      totalChapters: Math.max(project.outline.length, chaptersWithMeta.length),
      avgSentenceLength,
      totalSentences: allSentences.length,
      shortPct: Math.round((shortCount / totalSentences) * 100),
      mediumPct: Math.round((mediumCount / totalSentences) * 100),
      longPct: Math.round((longCount / totalSentences) * 100),
      shortCount,
      mediumCount,
      longCount,
      maxChapterWords,
    };
  }, [chaptersWithMeta, project.outline.length]);

  // Build regex for Find & Replace
  const searchRegex = useMemo(() => {
    if (!searchQuery) return null;
    const escaped = escapeRegExp(searchQuery);
    const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
    try {
      return new RegExp(pattern, caseSensitive ? 'g' : 'gi');
    } catch {
      return null;
    }
  }, [searchQuery, caseSensitive, wholeWord]);

  const findResults = useMemo(() => {
    if (!searchRegex) return { totalMatches: 0, byChapter: [] as Array<{ chapterNumber: number; title: string; count: number; snippets: Array<{ before: string; match: string; after: string }> }> };

    const targetChapters =
      scopeChapter === 'all'
        ? chaptersWithMeta
        : chaptersWithMeta.filter(c => c.chapterNumber === scopeChapter);

    let totalMatches = 0;
    const byChapter: Array<{
      chapterNumber: number;
      title: string;
      count: number;
      snippets: Array<{ before: string; match: string; after: string }>;
    }> = [];

    for (const ch of targetChapters) {
      if (!ch.content) continue;
      const re = new RegExp(searchRegex.source, searchRegex.flags);
      let match: RegExpExecArray | null;
      let count = 0;
      const snippets: Array<{ before: string; match: string; after: string }> = [];

      while ((match = re.exec(ch.content)) !== null) {
        count++;
        if (snippets.length < 5) {
          const start = Math.max(0, match.index - 45);
          const end = Math.min(ch.content.length, match.index + match[0].length + 45);
          snippets.push({
            before: (start > 0 ? '…' : '') + ch.content.slice(start, match.index).replace(/\n/g, ' '),
            match: match[0],
            after: ch.content.slice(match.index + match[0].length, end).replace(/\n/g, ' ') + (end < ch.content.length ? '…' : ''),
          });
        }
        if (match[0].length === 0) re.lastIndex++;
      }

      if (count > 0) {
        totalMatches += count;
        byChapter.push({ chapterNumber: ch.chapterNumber, title: ch.title, count, snippets });
      }
    }

    return { totalMatches, byChapter };
  }, [searchRegex, scopeChapter, chaptersWithMeta]);

  const handleReplaceAll = () => {
    if (!searchRegex || findResults.totalMatches === 0) return;
    setUndoSnapshot(project.chapters.map(c => ({ ...c })));

    let replacedCount = 0;
    let affectedChapters = 0;

    const updatedChapters = project.chapters.map(ch => {
      if (scopeChapter !== 'all' && ch.chapterNumber !== scopeChapter) return ch;
      if (!ch.content) return ch;

      const re = new RegExp(searchRegex.source, searchRegex.flags);
      const matches = ch.content.match(re);
      if (!matches || matches.length === 0) return ch;

      replacedCount += matches.length;
      affectedChapters++;
      return {
        ...ch,
        content: ch.content.replace(re, () => replaceText),
      };
    });

    updateProject(project.id, { chapters: updatedChapters });
    setReplaceFeedback(
      `Replaced ${replacedCount} ${replacedCount === 1 ? 'occurrence' : 'occurrences'} across ${affectedChapters} ${affectedChapters === 1 ? 'chapter' : 'chapters'}.`
    );
  };

  const handleUndoReplace = () => {
    if (!undoSnapshot) return;
    updateProject(project.id, { chapters: undoSnapshot });
    setUndoSnapshot(null);
    setReplaceFeedback('Undid last Replace All.');
  };

  // Crutch words & repetition analysis
  const repetitionAnalysis = useMemo(() => {
    const targetChapters =
      crutchScope === 'all'
        ? chaptersWithMeta
        : chaptersWithMeta.filter(c => c.chapterNumber === crutchScope);

    const combinedText = targetChapters.map(c => c.content || '').join('\n\n');
    const totalWords = countWords(combinedText);

    // 1. Crutch words
    const crutchStats = crutchWords
      .map(term => {
        const re = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'gi');
        const matches = combinedText.match(re);
        const count = matches ? matches.length : 0;
        const perThousand = totalWords > 0 ? Math.round((count / totalWords) * 10000) / 10 : 0;
        return { term, count, perThousand };
      })
      .sort((a, b) => b.count - a.count);

    // 2. Top repeated words (4+ letters, excluding stopwords)
    const tokens = (combinedText.toLowerCase().match(/\b[a-z]{4,}\b/g) || []);
    const wordCounts = new Map<string, number>();
    for (const w of tokens) {
      if (STOPWORDS.has(w)) continue;
      wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
    }
    const topWords = [...wordCounts.entries()]
      .filter(([, count]) => count >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([word, count]) => ({ word, count }));

    // 3. Repeated 2-word phrases (non-stopword pairs)
    const allWords = (combinedText.toLowerCase().match(/\b[a-z']+\b/g) || []);
    const bigramCounts = new Map<string, number>();
    for (let i = 0; i < allWords.length - 1; i++) {
      const a = allWords[i];
      const b = allWords[i + 1];
      if (a.length < 3 || b.length < 3) continue;
      if (STOPWORDS.has(a) && STOPWORDS.has(b)) continue;
      const phrase = `${a} ${b}`;
      bigramCounts.set(phrase, (bigramCounts.get(phrase) || 0) + 1);
    }
    const topPhrases = [...bigramCounts.entries()]
      .filter(([, count]) => count >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 16)
      .map(([phrase, count]) => ({ phrase, count }));

    return { totalWords, crutchStats, topWords, topPhrases };
  }, [chaptersWithMeta, crutchScope, crutchWords]);

  // Guardrail & Banned-Term Scan (100% local, zero AI)
  const guardrailScan = useMemo(() => {
    const effectiveAntiSlop = project.antiSlop?.trim() ? project.antiSlop : (state.settings.antiSlop || '');
    const effectiveAntiPatterns = project.antiPatterns?.trim() ? project.antiPatterns : (state.settings.antiPatterns || '');
    const rules = extractBannedTermsFromGuardrails(effectiveAntiSlop, effectiveAntiPatterns);

    const hits: Array<{
      label: string;
      query: string;
      totalCount: number;
      chapters: Array<{ chapterNumber: number; title: string; count: number; snippet: string }>;
    }> = [];

    for (const rule of rules) {
      let totalCount = 0;
      const chapters: Array<{ chapterNumber: number; title: string; count: number; snippet: string }> = [];
      for (const ch of chaptersWithMeta) {
        if (!ch.content) continue;
        const re = new RegExp(rule.pattern.source, rule.pattern.flags);
        const matches = [...ch.content.matchAll(re)];
        if (matches.length > 0) {
          totalCount += matches.length;
          const first = matches[0];
          const idx = first.index ?? 0;
          const start = Math.max(0, idx - 35);
          const end = Math.min(ch.content.length, idx + first[0].length + 35);
          const snippet = `${start > 0 ? '…' : ''}${ch.content.slice(start, end).replace(/\n/g, ' ')}${end < ch.content.length ? '…' : ''}`;
          chapters.push({ chapterNumber: ch.chapterNumber, title: ch.title, count: matches.length, snippet });
        }
      }
      if (totalCount > 0) {
        hits.push({ label: rule.label, query: rule.query, totalCount, chapters });
      }
    }
    hits.sort((a, b) => b.totalCount - a.totalCount);

    // Detect very short non-dialogue sentences (<= 4 words) to spot accidental staccato / fragments
    const shortFragments: Array<{ chapterNumber: number; title: string; sentence: string }> = [];
    for (const ch of chaptersWithMeta) {
      if (!ch.content) continue;
      for (const s of ch.sentences) {
        const cleaned = s.trim();
        if (!cleaned || /^["“'‘#*]/.test(cleaned)) continue;
        const w = countWords(cleaned);
        if (w >= 1 && w <= 4) {
          shortFragments.push({ chapterNumber: ch.chapterNumber, title: ch.title, sentence: cleaned });
        }
      }
    }

    const totalHits = hits.reduce((sum, h) => sum + h.totalCount, 0);
    return {
      rulesChecked: rules.length,
      totalHits,
      hits,
      shortFragments: shortFragments.slice(0, 30),
      totalShortFragments: shortFragments.length,
    };
  }, [chaptersWithMeta, project.antiSlop, project.antiPatterns, state.settings.antiSlop, state.settings.antiPatterns]);

  const jumpToFind = (term: string) => {
    setSearchQuery(term);
    setWholeWord(true);
    setCaseSensitive(false);
    setScopeChapter(crutchScope);
    setReplaceFeedback(null);
    setSubTab('find-replace');
  };

  const handleAddCrutchWord = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCrutchWord.trim().toLowerCase();
    if (!cleaned || crutchWords.includes(cleaned)) {
      setNewCrutchWord('');
      return;
    }
    setCrutchWords(prev => [cleaned, ...prev]);
    setNewCrutchWord('');
  };

  if (manuscriptStats.totalWords === 0) {
    return (
      <div className="h-full flex-1 flex flex-col items-center justify-center text-center p-8 bg-white/40 border border-white/60 rounded-2xl shadow-sm">
        <BarChart3 size={40} className="text-indigo-400 mb-3 opacity-60" />
        <h3 className="text-lg font-semibold text-slate-800">No manuscript text to analyze yet</h3>
        <p className="text-xs text-slate-600 max-w-md mt-1 mb-5">
          Once you draft or import chapters, this tab will show chapter word counts, pacing metrics, cross-chapter find &amp; replace, and crutch-word analysis—100% locally with no AI.
        </p>
        {project.outline.length > 0 && (
          <button
            onClick={() => onSelectChapter(project.outline[0].chapterNumber)}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl shadow-sm transition-colors"
          >
            Go to Chapter {project.outline[0].chapterNumber}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex-1 min-h-0 flex flex-col gap-4 overflow-hidden">
      {/* Top Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white/60 border border-white/70 rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            <FileText size={13} className="text-indigo-500" /> Total Words
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{manuscriptStats.totalWords.toLocaleString()}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{manuscriptStats.totalParagraphs.toLocaleString()} paragraphs</div>
        </div>

        <div className="bg-white/60 border border-white/70 rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            <Clock size={13} className="text-emerald-500" /> Est. Read Time
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{formatReadingTime(manuscriptStats.totalWords)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">at 250 words / min</div>
        </div>

        <div className="bg-white/60 border border-white/70 rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            <BookOpen size={13} className="text-amber-500" /> Chapters Drafted
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {manuscriptStats.draftedCount} <span className="text-sm font-medium text-slate-400">/ {manuscriptStats.totalChapters}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Avg. {manuscriptStats.draftedCount > 0 ? Math.round(manuscriptStats.totalWords / manuscriptStats.draftedCount).toLocaleString() : 0} words / ch
          </div>
        </div>

        <div className="bg-white/60 border border-white/70 rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            <AlignLeft size={13} className="text-purple-500" /> Avg. Sentence
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {manuscriptStats.avgSentenceLength} <span className="text-sm font-medium text-slate-400">words</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {manuscriptStats.avgSentenceLength <= 13
              ? 'Crisp, fast pacing'
              : manuscriptStats.avgSentenceLength <= 20
                ? 'Balanced prose rhythm'
                : 'Longer, literary sentences'}
          </div>
        </div>
      </div>

      {/* Sub-tab Navigation */}
      <div className="flex items-center justify-between gap-3 shrink-0 flex-wrap">
        <div className="flex items-center gap-1 bg-white/40 p-1 rounded-xl border border-white/60">
          <button
            onClick={() => setSubTab('stats')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              subTab === 'stats' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 size={14} /> Stats &amp; Pacing
          </button>
          <button
            onClick={() => setSubTab('find-replace')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              subTab === 'find-replace' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Search size={14} /> Find &amp; Replace
          </button>
          <button
            onClick={() => setSubTab('crutch-words')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              subTab === 'crutch-words' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Repeat size={14} /> Crutch Words &amp; Echoes
          </button>
          <button
            onClick={() => setSubTab('guardrails')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              subTab === 'guardrails' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldAlert size={14} /> Guardrail Scan
            {guardrailScan.totalHits > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 bg-rose-100 text-rose-700 rounded-full text-[10px] font-bold">
                {guardrailScan.totalHits}
              </span>
            )}
          </button>
        </div>

        <span className="text-[11px] font-medium text-slate-500 bg-white/40 border border-white/60 px-2.5 py-1 rounded-full">
          100% Local Analysis · No AI
        </span>
      </div>

      {/* Sub-tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar bg-white/60 border border-white/60 rounded-2xl shadow-sm p-5">
        {/* 1. STATS & PACING */}
        {subTab === 'stats' && (
          <div className="space-y-6">
            {/* Sentence Length Distribution */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">Sentence Length Distribution</h4>
                <span className="text-xs text-slate-500">{manuscriptStats.totalSentences.toLocaleString()} sentences</span>
              </div>
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
                <div
                  style={{ width: `${manuscriptStats.shortPct}%` }}
                  className="bg-emerald-400 transition-all"
                  title={`Short (≤10 words): ${manuscriptStats.shortPct}%`}
                />
                <div
                  style={{ width: `${manuscriptStats.mediumPct}%` }}
                  className="bg-indigo-500 transition-all"
                  title={`Medium (11–25 words): ${manuscriptStats.mediumPct}%`}
                />
                <div
                  style={{ width: `${manuscriptStats.longPct}%` }}
                  className="bg-amber-400 transition-all"
                  title={`Long (26+ words): ${manuscriptStats.longPct}%`}
                />
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-600 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                  Short (1–10w): <strong>{manuscriptStats.shortPct}%</strong> ({manuscriptStats.shortCount})
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" />
                  Medium (11–25w): <strong>{manuscriptStats.mediumPct}%</strong> ({manuscriptStats.mediumCount})
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                  Long (26+w): <strong>{manuscriptStats.longPct}%</strong> ({manuscriptStats.longCount})
                </span>
              </div>
            </div>

            {/* Chapter-by-Chapter Breakdown */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">Chapter Breakdown</h4>
              <div className="space-y-2">
                {chaptersWithMeta.map(ch => {
                  const barPct = Math.round((ch.words / manuscriptStats.maxChapterWords) * 100);
                  return (
                    <div
                      key={ch.id}
                      className="p-3 bg-white/80 border border-slate-200/70 rounded-xl flex flex-col gap-2 hover:border-indigo-300/70 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded shrink-0">
                            Ch {ch.chapterNumber}
                          </span>
                          <span className="text-sm font-medium text-slate-800 truncate">{ch.title}</span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
                          <span className="font-semibold text-slate-800">{ch.words.toLocaleString()} words</span>
                          <span className="text-slate-400">·</span>
                          <span>{ch.avgSentenceLength} w/sent</span>
                          <span className="text-slate-400">·</span>
                          <span>{ch.dialoguePct}% dialogue</span>
                          <button
                            onClick={() => onSelectChapter(ch.chapterNumber)}
                            className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors"
                            title="Open in Drafting"
                          >
                            Edit <ArrowUpRight size={12} />
                          </button>
                        </div>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${barPct}%` }}
                          className="h-full bg-indigo-500/80 rounded-full transition-all"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 2. FIND & REPLACE */}
        {subTab === 'find-replace' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Find</label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => {
                    setSearchQuery(e.target.value);
                    setReplaceFeedback(null);
                  }}
                  placeholder="Word or phrase to search..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Replace with</label>
                <input
                  type="text"
                  value={replaceText}
                  onChange={e => setReplaceText(e.target.value)}
                  placeholder="Replacement text..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-4 flex-wrap">
                <select
                  value={scopeChapter === 'all' ? 'all' : String(scopeChapter)}
                  onChange={e => setScopeChapter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  <option value="all">All Chapters</option>
                  {chaptersWithMeta.map(ch => (
                    <option key={ch.id} value={ch.chapterNumber}>
                      Chapter {ch.chapterNumber}: {ch.title}
                    </option>
                  ))}
                </select>

                <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={caseSensitive}
                    onChange={e => setCaseSensitive(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Case sensitive
                </label>

                <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={wholeWord}
                    onChange={e => setWholeWord(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Whole word
                </label>
              </div>

              <div className="flex items-center gap-2">
                {undoSnapshot && (
                  <button
                    type="button"
                    onClick={handleUndoReplace}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors"
                  >
                    <RotateCcw size={13} /> Undo Replace
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReplaceAll}
                  disabled={!searchQuery || findResults.totalMatches === 0}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg shadow-xs transition-colors"
                >
                  Replace All ({findResults.totalMatches})
                </button>
              </div>
            </div>

            {replaceFeedback && (
              <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-lg">
                <CheckCircle2 size={14} className="shrink-0" />
                <span>{replaceFeedback}</span>
              </div>
            )}

            {searchQuery && (
              <div className="space-y-3 pt-2 border-t border-slate-200/60">
                <div className="text-xs font-semibold text-slate-600">
                  {findResults.totalMatches === 0
                    ? 'No matches found.'
                    : `Found ${findResults.totalMatches} ${findResults.totalMatches === 1 ? 'match' : 'matches'} across ${findResults.byChapter.length} ${findResults.byChapter.length === 1 ? 'chapter' : 'chapters'}:`}
                </div>

                {findResults.byChapter.map(group => (
                  <div key={group.chapterNumber} className="p-3 bg-white/85 border border-slate-200/70 rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Chapter {group.chapterNumber}: {group.title}{' '}
                        <span className="text-indigo-600">({group.count})</span>
                      </span>
                      <button
                        onClick={() => onSelectChapter(group.chapterNumber)}
                        className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        Open Chapter <ArrowUpRight size={12} />
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {group.snippets.map((s, idx) => (
                        <div key={idx} className="text-xs font-serif text-slate-600 bg-slate-50/80 px-2.5 py-1.5 rounded-lg">
                          {s.before}
                          <mark className="bg-amber-200/80 dark:bg-amber-400/30 text-slate-900 dark:text-amber-100 px-0.5 rounded">{s.match}</mark>
                          {s.after}
                        </div>
                      ))}
                      {group.count > group.snippets.length && (
                        <div className="text-[11px] text-slate-400 italic">
                          +{group.count - group.snippets.length} more in this chapter
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. CRUTCH WORDS & ECHOES */}
        {subTab === 'crutch-words' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-slate-600">
                Click any word or phrase to inspect or replace it across your manuscript.
              </p>
              <select
                value={crutchScope === 'all' ? 'all' : String(crutchScope)}
                onChange={e => setCrutchScope(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              >
                <option value="all">All Chapters ({manuscriptStats.totalWords.toLocaleString()} words)</option>
                {chaptersWithMeta.map(ch => (
                  <option key={ch.id} value={ch.chapterNumber}>
                    Chapter {ch.chapterNumber}: {ch.title} ({ch.words.toLocaleString()} words)
                  </option>
                ))}
              </select>
            </div>

            {/* Watchlist / Crutch Words */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">Crutch &amp; Filter Words</h4>
                <form onSubmit={handleAddCrutchWord} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newCrutchWord}
                    onChange={e => setNewCrutchWord(e.target.value)}
                    placeholder="Add watch word..."
                    className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 w-40"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-colors"
                  >
                    <Plus size={12} /> Add
                  </button>
                </form>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {repetitionAnalysis.crutchStats.map(item => (
                  <div
                    key={item.term}
                    className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl border transition-colors ${
                      item.count > 0
                        ? 'bg-white border-slate-200 hover:border-indigo-300'
                        : 'bg-slate-50/60 border-slate-100 text-slate-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => item.count > 0 && jumpToFind(item.term)}
                      disabled={item.count === 0}
                      className="flex-1 text-left min-w-0 disabled:cursor-default cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-800 truncate">{item.term}</div>
                      <div className="text-[10px] text-slate-500">
                        {item.count} {item.count === 1 ? 'hit' : 'hits'}
                        {item.count > 0 && ` · ${item.perThousand}/1k`}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCrutchWords(prev => prev.filter(w => w !== item.term))}
                      className="p-0.5 text-slate-300 hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Remove from watchlist"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Most Frequent Words & Repeated Phrases */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200/60">
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">Top Repeated Words (4+ letters)</h4>
                {repetitionAnalysis.topWords.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">Not enough text yet to detect frequent words.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {repetitionAnalysis.topWords.map(item => (
                      <button
                        key={item.word}
                        type="button"
                        onClick={() => jumpToFind(item.word)}
                        className="px-2.5 py-1 text-xs bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-full text-slate-700 transition-colors cursor-pointer"
                      >
                        <span className="font-medium">{item.word}</span>{' '}
                        <span className="text-indigo-600 font-semibold">{item.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">Repeated 2-Word Phrases</h4>
                {repetitionAnalysis.topPhrases.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No repeated 2-word phrases found (3+ hits).</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {repetitionAnalysis.topPhrases.map(item => (
                      <button
                        key={item.phrase}
                        type="button"
                        onClick={() => jumpToFind(item.phrase)}
                        className="px-2.5 py-1 text-xs bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-full text-slate-700 transition-colors cursor-pointer"
                      >
                        <span className="font-medium">&ldquo;{item.phrase}&rdquo;</span>{' '}
                        <span className="text-indigo-600 font-semibold">{item.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 4. GUARDRAIL SCAN */}
        {subTab === 'guardrails' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-800">Instant Banned-Word &amp; Anti-Pattern Scan</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically checks your drafted chapters against {guardrailScan.rulesChecked} banned words, phrases, and prefixes parsed from your Book/Global Anti-Slop &amp; Anti-Patterns.
                </p>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  guardrailScan.totalHits === 0
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {guardrailScan.totalHits === 0
                  ? '0 Banned Hits Found'
                  : `${guardrailScan.totalHits} Banned ${guardrailScan.totalHits === 1 ? 'Hit' : 'Hits'} Found`}
              </span>
            </div>

            {guardrailScan.rulesChecked === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50/70 border border-slate-200/70 text-xs text-slate-500">
                No banned words or prefixes detected in your Anti-Slop / Anti-Patterns settings yet. Import a Voice Profile or add banned terms in Foundation &rarr; Book Settings.
              </div>
            ) : guardrailScan.hits.length === 0 ? (
              <div className="p-5 rounded-xl bg-emerald-50/60 border border-emerald-200/70 flex items-center gap-2.5 text-xs text-emerald-800 font-medium">
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                Clean sweep! None of your {guardrailScan.rulesChecked} configured banned words, clichés, or prefixes appear in your drafted chapters.
              </div>
            ) : (
              <div className="space-y-3">
                {guardrailScan.hits.map(hit => (
                  <div key={hit.label} className="p-3.5 rounded-xl bg-white/80 border border-rose-200/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 text-xs font-bold bg-rose-100 text-rose-800 rounded-md">
                          {hit.label}
                        </span>
                        <span className="text-xs text-slate-500">
                          {hit.totalCount} {hit.totalCount === 1 ? 'occurrence' : 'occurrences'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery(hit.query);
                          setWholeWord(false);
                          setCaseSensitive(false);
                          setScopeChapter('all');
                          setReplaceFeedback(null);
                          setSubTab('find-replace');
                        }}
                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                      >
                        Find &amp; Replace <ArrowUpRight size={12} />
                      </button>
                    </div>
                    <div className="space-y-1">
                      {hit.chapters.map(ch => (
                        <div key={ch.chapterNumber} className="text-xs text-slate-600 flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectChapter(ch.chapterNumber)}
                            className="font-semibold text-slate-800 hover:text-indigo-600 shrink-0 cursor-pointer"
                          >
                            Ch {ch.chapterNumber} ({ch.count}&times;):
                          </button>
                          <span className="text-slate-500 truncate">{ch.snippet}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Short Non-Dialogue Sentences / Potential Fragments */}
            <div className="pt-4 border-t border-slate-200/60 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Short Narration Sentences (&le; 4 words) &mdash; Potential Staccato / Fragments
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Handy check if your Author Voice forbids choppy fragments or staccato pacing.
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-600">
                  {guardrailScan.totalShortFragments} total
                </span>
              </div>
              {guardrailScan.shortFragments.length === 0 ? (
                <p className="text-xs text-emerald-700 font-medium">No ultra-short narration sentences detected.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {guardrailScan.shortFragments.map((item, idx) => (
                    <button
                      key={`${item.chapterNumber}-${idx}`}
                      type="button"
                      onClick={() => onSelectChapter(item.chapterNumber)}
                      className="px-2.5 py-1 text-xs bg-amber-50/80 hover:bg-amber-100 border border-amber-200/80 rounded-lg text-slate-700 transition-colors cursor-pointer"
                      title={`Jump to Chapter ${item.chapterNumber}`}
                    >
                      <span className="font-semibold text-amber-800 mr-1">Ch {item.chapterNumber}:</span>
                      &ldquo;{item.sentence}&rdquo;
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
