'use client';

import React, { useState, useRef } from 'react';
import { NovelProject, useStore } from '@/lib/store';
import { Loader2, BookOpen, Activity, MessageSquare, Zap, Repeat, Search, CheckCircle, Wand2, Check, CheckCheck, X, Download, UserCheck, Cpu, FileText, Eye, Copy, Sparkles, Users } from 'lucide-react';
import { generateManuscriptReport, generateEditsFromReport, generateDirectLineEdits } from '@/lib/inference';

interface Token {
  type: 'text' | 'bold' | 'italic' | 'code' | 'link';
  content: string;
  href?: string;
}

function parseInline(text: string): React.ReactNode[] {
  if (!text || typeof text !== 'string') return [];

  let parts: Token[] = [
    { type: 'text', content: text }
  ];

  try {
    // 1. Bold (**text**)
    parts = parts.flatMap((p): Token[] => {
      if (p.type !== 'text' || !p.content) return [p];
      const regex = /\*\*([^*]+)\*\*/g;
      const subParts: Token[] = [];
      let lastIndex = 0;
      let match;
      while ((match = regex.exec(p.content)) !== null) {
        if (match.index > lastIndex) {
          subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
        }
        subParts.push({ type: 'bold', content: match[1] || '' });
        lastIndex = regex.lastIndex;
      }
      if (lastIndex < p.content.length) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
      }
      return subParts;
    });

    // 2. Italic (*text*)
    parts = parts.flatMap((p): Token[] => {
      if (p.type !== 'text' || !p.content) return [p];
      const regex = /\*([^*]+)\*/g;
      const subParts: Token[] = [];
      let lastIndex = 0;
      let match;
      while ((match = regex.exec(p.content)) !== null) {
        if (match.index > lastIndex) {
          subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
        }
        subParts.push({ type: 'italic', content: match[1] || '' });
        lastIndex = regex.lastIndex;
      }
      if (lastIndex < p.content.length) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
      }
      return subParts;
    });

    // 3. Italic (_text_)
    parts = parts.flatMap((p): Token[] => {
      if (p.type !== 'text' || !p.content) return [p];
      const regex = /_([^_]+)_/g;
      const subParts: Token[] = [];
      let lastIndex = 0;
      let match;
      while ((match = regex.exec(p.content)) !== null) {
        if (match.index > lastIndex) {
          subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
        }
        subParts.push({ type: 'italic', content: match[1] || '' });
        lastIndex = regex.lastIndex;
      }
      if (lastIndex < p.content.length) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
      }
      return subParts;
    });

    // 4. Code (`code`)
    parts = parts.flatMap((p): Token[] => {
      if (p.type !== 'text' || !p.content) return [p];
      const regex = /`([^`]+)`/g;
      const subParts: Token[] = [];
      let lastIndex = 0;
      let match;
      while ((match = regex.exec(p.content)) !== null) {
        if (match.index > lastIndex) {
          subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
        }
        subParts.push({ type: 'code', content: match[1] || '' });
        lastIndex = regex.lastIndex;
      }
      if (lastIndex < p.content.length) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
      }
      return subParts;
    });

    // 5. Links ([label](url))
    parts = parts.flatMap((p): Token[] => {
      if (p.type !== 'text' || !p.content) return [p];
      const regex = /\[([^\]]+)\]\(([^)]+)\)/g;
      const subParts: Token[] = [];
      let lastIndex = 0;
      let match;
      while ((match = regex.exec(p.content)) !== null) {
        if (match.index > lastIndex) {
          subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
        }
        subParts.push({ type: 'link', content: match[1] || '', href: match[2] || '#' });
        lastIndex = regex.lastIndex;
      }
      if (lastIndex < p.content.length) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
      }
      return subParts;
    });

    return parts.map((p, idx) => {
      switch (p.type) {
        case 'bold':
          return <strong key={idx} className="font-semibold text-slate-950">{p.content}</strong>;
        case 'italic':
          return <em key={idx} className="italic text-slate-800">{p.content}</em>;
        case 'code':
          return <code key={idx} className="bg-slate-100/80 px-1.5 py-0.5 rounded font-mono text-xs text-indigo-600 border border-slate-200/50">{p.content}</code>;
        case 'link':
          return <a key={idx} href={p.href} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">{p.content}</a>;
        default:
          return <React.Fragment key={idx}>{p.content}</React.Fragment>;
      }
    });
  } catch (err) {
    console.error("Error in parseInline:", err);
    return [text];
  }
}

function renderMarkdown(text: string): React.ReactNode {
  if (!text || typeof text !== 'string') return null;

  try {
    const lines = text.split('\n');
    const elements: React.ReactNode[] = [];
    let currentList: { type: 'ul' | 'ol'; items: string[] } | null = null;
    let currentParagraph: string[] = [];

    const flushParagraph = (key: number) => {
      if (currentParagraph.length > 0) {
        elements.push(
          <p key={`p-${key}`} className="mb-3 last:mb-0">
            {parseInline(currentParagraph.join(' '))}
          </p>
        );
        currentParagraph = [];
      }
    };

    const flushList = (key: number) => {
      if (currentList) {
        const ListTag = currentList.type === 'ol' ? 'ol' : 'ul';
        const listClass = currentList.type === 'ol' ? 'list-decimal pl-6 mb-3' : 'list-disc pl-6 mb-3';
        elements.push(
          <ListTag key={`list-${key}`} className={listClass}>
            {currentList.items.map((item, idx) => (
              <li key={idx} className="mb-1">
                {parseInline(item)}
              </li>
            ))}
          </ListTag>
        );
        currentList = null;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // 1. Empty lines
      if (trimmed === '') {
        flushParagraph(i);
        flushList(i);
        continue;
      }

      // 2. Horizontal Rule
      if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
        flushParagraph(i);
        flushList(i);
        elements.push(<hr key={`hr-${i}`} className="my-4 border-t border-slate-200/80" />);
        continue;
      }

      // 3. Headers
      if (trimmed.startsWith('#')) {
        flushParagraph(i);
        flushList(i);

        const match = trimmed.match(/^(#{1,6})\s+(.*)$/);
        if (match) {
          const level = Math.min(Math.max(match[1].length, 1), 6);
          const content = match[2] || '';
          const headingClass = level === 1 ? 'text-2xl font-bold mt-4 mb-2 text-slate-900' :
                               level === 2 ? 'text-xl font-semibold mt-4 mb-2 text-slate-900' :
                               level === 3 ? 'text-lg font-semibold mt-3 mb-2 text-slate-900' :
                               'text-base font-semibold mt-2 mb-1 text-slate-900';
          const HeadingTag = `h${level}` as any;
          elements.push(
            <HeadingTag key={`h-${i}`} className={headingClass}>
              {parseInline(content)}
            </HeadingTag>
          );
          continue;
        }
      }

      // 4. Unordered lists
      const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
      if (ulMatch) {
        flushParagraph(i);
        const content = ulMatch[2] || '';
        if (currentList && currentList.type === 'ul') {
          currentList.items.push(content);
        } else {
          flushList(i);
          currentList = { type: 'ul', items: [content] };
        }
        continue;
      }

      // 5. Ordered lists
      const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
      if (olMatch) {
        flushParagraph(i);
        const content = olMatch[2] || '';
        if (currentList && currentList.type === 'ol') {
          currentList.items.push(content);
        } else {
          flushList(i);
          currentList = { type: 'ol', items: [content] };
        }
        continue;
      }

      // 6. Blockquote
      if (trimmed.startsWith('>')) {
        flushParagraph(i);
        flushList(i);
        const content = trimmed.replace(/^>\s*/, '');
        elements.push(
          <blockquote key={`bq-${i}`} className="border-l-4 border-indigo-200 pl-4 italic text-slate-600 mb-3 bg-indigo-50/20 py-1 rounded-r">
            {parseInline(content)}
          </blockquote>
        );
        continue;
      }

      // 7. Normal text lines
      if (currentList) {
        flushList(i);
      }
      currentParagraph.push(line);
    }

    flushParagraph(lines.length);
    flushList(lines.length);

    return <>{elements}</>;
  } catch (err) {
    console.error("Error rendering report markdown:", err);
    return <div className="whitespace-pre-wrap leading-relaxed text-slate-700">{text}</div>;
  }
}

function findFuzzyMatchRange(source: string, search: string): { start: number; end: number } | null {
  if (!source || !search || !search.trim()) return null;

  // Stage 1: Exact match
  const exactIndex = source.indexOf(search);
  if (exactIndex !== -1) {
    return { start: exactIndex, end: exactIndex + search.length };
  }

  const cleanSearch = search.trim();
  const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Stage 2: Flexible Whitespace, Quotes, & Dash Regex Match
  try {
    const pattern = escapeRegExp(cleanSearch)
      .replace(/\\\s+/g, '\\s+')
      .replace(/\s+/g, '\\s+')
      .replace(/['’]/g, "['’]")
      .replace(/["“”]/g, '["“”]')
      .replace(/(?:—|–|--|-)/g, '(?:—|–|--|-)')
      .replace(/(?:\\\.{3}|…)/g, '(?:\\.{3}|…)');

    const flexRegex = new RegExp(pattern, 'i');
    const match = source.match(flexRegex);
    if (match && match.index !== undefined) {
      return { start: match.index, end: match.index + match[0].length };
    }
  } catch (e) {
    // Ignore regex syntax errors
  }

  // Stage 3: Word Sequence Matching (ignoring intermediate punctuation & newline differences)
  try {
    const words = cleanSearch.match(/[\p{L}\p{N}]+/gu);
    if (words && words.length >= 2) {
      const wordPattern = words.map(w => escapeRegExp(w)).join('[\\s\\p{P}\\v]+');
      const wordRegex = new RegExp(wordPattern, 'iu');
      const match = source.match(wordRegex);
      if (match && match.index !== undefined) {
        return { start: match.index, end: match.index + match[0].length };
      }
    }
  } catch (e) {
    // Ignore regex syntax errors
  }

  // Stage 4: Trim leading/trailing quotes or punctuation added by AI and retry
  const trimmedSearch = cleanSearch.replace(/^["'’“”\s.,;:!?—–-]+|["'’“”\s.,;:!?—–-]+$/g, '');
  if (trimmedSearch && trimmedSearch !== cleanSearch && trimmedSearch.length > 3) {
    const range = findFuzzyMatchRange(source, trimmedSearch);
    if (range) return range;
  }

  // Stage 5: Sub-phrase matching (if AI included extra surrounding words or slight variations)
  try {
    const words = cleanSearch.match(/[\p{L}\p{N}]+/gu);
    if (words && words.length >= 5) {
      const subWords = words.slice(0, Math.ceil(words.length * 0.7));
      const subPattern = subWords.map(w => escapeRegExp(w)).join('[\\s\\p{P}\\v]+');
      const subRegex = new RegExp(subPattern, 'iu');
      const match = source.match(subRegex);
      if (match && match.index !== undefined) {
        return { start: match.index, end: match.index + match[0].length };
      }
    }
  } catch (e) {
    // Ignore
  }

  return null;
}

function replaceFuzzy(source: string, search: string, replacement: string): string | null {
  const range = findFuzzyMatchRange(source, search);
  if (!range) return null;

  return source.slice(0, range.start) + replacement + source.slice(range.end);
}

function findFuzzyMatchIndices(source: string, search: string): { start: number; end: number } | null {
  return findFuzzyMatchRange(source, search);
}

type EditingTabProps = {
  project: NovelProject;
  effectiveSystemPrompt: string;
  seriesContext: any;
};

type ToolType = 'readability' | 'pacing' | 'dialogue' | 'cliches' | 'aiIsms' | 'repetitiveness' | 'inconsistencies' | 'proseMatch' | 'showTell' | 'characterVoice' | 'grammar' | 'betaReader' | 'full';

export function EditingTab({ project, effectiveSystemPrompt, seriesContext }: EditingTabProps) {
  const { state, updateProject } = useStore();
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingEdits, setLoadingEdits] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [suggestedEdits, setSuggestedEdits] = useState<{ id: string; originalText: string; newText: string; chapterNumber: number; explanation: string; applied: boolean }[]>([]);
  const [currentTool, setCurrentTool] = useState<ToolType | null>(null);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [selectedChapterNumber, setSelectedChapterNumber] = useState<number | 'all'>('all');
  const [isReportModalOpen, setIsReportModalOpen] = useState<boolean>(false);
  const [isChoiceModalOpen, setIsChoiceModalOpen] = useState<boolean>(false);
  const [pendingTool, setPendingTool] = useState<ToolType | null>(null);
  const [isLineEditsModalOpen, setIsLineEditsModalOpen] = useState<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const effectiveCraftRules = project.craftRules?.trim() ? project.craftRules : (state.settings.craftRules || '');
  const effectiveAntiPatterns = project.antiPatterns?.trim() ? project.antiPatterns : (state.settings.antiPatterns || '');
  const effectiveAntiSlop = project.antiSlop?.trim() ? project.antiSlop : (state.settings.antiSlop || '');
  const effectiveSampleProse = project.sampleProse?.trim() ? project.sampleProse : (state.settings.sampleProse || '');
  const effectiveProject = {
    ...project,
    sampleProse: effectiveSampleProse,
    craftRules: effectiveCraftRules,
    antiPatterns: effectiveAntiPatterns,
    antiSlop: effectiveAntiSlop,
  };

  const draftedChapters = project.chapters.filter(c => c.content && c.content.trim() !== '');

  const displayedChapters = selectedChapterNumber === 'all'
    ? draftedChapters
    : draftedChapters.filter(c => Number(c.chapterNumber) === Number(selectedChapterNumber));

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    setLoading(false);
    setLoadingEdits(false);
    setError("Request cancelled by user.");
  };

  const openToolChoice = (tool: ToolType) => {
    setPendingTool(tool);
    setIsChoiceModalOpen(true);
  };

  const handleGenerateDirectEdits = async (tool: ToolType) => {
    setIsChoiceModalOpen(false);
    setCurrentTool(tool);
    setError(null);
    setSuggestedEdits([]);
    setIsLineEditsModalOpen(true);

    if (displayedChapters.length === 0) {
      setError("Please select a drafted chapter with content to analyze.");
      setLoadingEdits(false);
      return;
    }

    if (tool === 'proseMatch' && !effectiveSampleProse.trim()) {
      setError("Please add Sample Prose in Settings or Book Settings (Foundation tab) before running the Prose Style Match analysis.");
      setLoadingEdits(false);
      return;
    }

    if (tool === 'characterVoice' && (!project.characters || project.characters.length === 0)) {
      setError("Please add Character Profiles in the Book Settings (Foundation tab) before running the Character Voice analysis.");
      setLoadingEdits(false);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setElapsedSeconds(0);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);

    setLoadingEdits(true);

    try {
      const endpointURL = state.settings.editingProvider === 'local' ? state.settings.apiUrl : '/api';
      const timeoutMs = (state.settings.requestTimeoutMinutes || 5) * 60 * 1000;
      const editingApiKey = state.settings.apiKeys?.[state.settings.editingProvider as keyof typeof state.settings.apiKeys] || '';

      const rawEdits = await generateDirectLineEdits(
        endpointURL,
        state.settings.editingModel,
        effectiveSystemPrompt,
        effectiveProject,
        displayedChapters,
        tool,
        state.settings.editingProvider,
        seriesContext,
        project.genre,
        effectiveAntiSlop,
        controller.signal,
        timeoutMs,
        editingApiKey
      );

      setSuggestedEdits(rawEdits.map((edit: any, idx: number) => ({
        ...edit,
        id: `edit-${Date.now()}-${idx}`,
        applied: false
      })));
    } catch (e: any) {
      setError(e.message);
    } finally {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortControllerRef.current = null;
      setLoadingEdits(false);
    }
  };

  const handleAnalyzeAndEdits = async (tool: ToolType) => {
    setIsChoiceModalOpen(false);
    setCurrentTool(tool);
    setError(null);
    setReport(null);
    setSuggestedEdits([]);
    setIsReportModalOpen(true);

    if (displayedChapters.length === 0) {
      setError("Please select a drafted chapter with content to analyze.");
      setLoading(false);
      return;
    }

    if (tool === 'proseMatch' && !effectiveSampleProse.trim()) {
      setError("Please add Sample Prose in Settings or Book Settings (Foundation tab) before running the Prose Style Match analysis.");
      setLoading(false);
      return;
    }

    if (tool === 'characterVoice' && (!project.characters || project.characters.length === 0)) {
      setError("Please add Character Profiles in the Book Settings (Foundation tab) before running the Character Voice analysis.");
      setLoading(false);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setElapsedSeconds(0);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);

    setLoading(true);

    let reportContent = '';
    const editingApiKey = state.settings.apiKeys?.[state.settings.editingProvider as keyof typeof state.settings.apiKeys] || '';
    try {
      const endpointURL = state.settings.editingProvider === 'local' ? state.settings.apiUrl : '/api';
      const timeoutMs = (state.settings.requestTimeoutMinutes || 5) * 60 * 1000;

      reportContent = await generateManuscriptReport(
        endpointURL,
        state.settings.editingModel,
        effectiveSystemPrompt,
        effectiveProject,
        displayedChapters,
        tool,
        state.settings.editingProvider,
        seriesContext,
        project.genre,
        effectiveAntiSlop,
        controller.signal,
        timeoutMs,
        editingApiKey
      );

      setReport(reportContent);
    } catch (e: any) {
      setError(e.message);
      setLoading(false);
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortControllerRef.current = null;
      return;
    }

    setLoading(false);

    setLoadingEdits(true);
    try {
      const endpointURL = state.settings.editingProvider === 'local' ? state.settings.apiUrl : '/api';
      const timeoutMs = (state.settings.requestTimeoutMinutes || 5) * 60 * 1000;

      const rawEdits = await generateEditsFromReport(
        endpointURL,
        state.settings.editingModel,
        effectiveSystemPrompt,
        displayedChapters,
        reportContent,
        state.settings.editingProvider,
        controller.signal,
        timeoutMs,
        editingApiKey,
        effectiveSampleProse,
        effectiveProject
      );

      setSuggestedEdits(rawEdits.map((edit: any, idx: number) => ({
        ...edit,
        id: `edit-${Date.now()}-${idx}`,
        applied: false
      })));
    } catch (e: any) {
      setError(e.message);
    } finally {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortControllerRef.current = null;
      setLoadingEdits(false);
    }
  };

  const handleAnalyze = async (tool: ToolType) => {
    setCurrentTool(tool);
    setError(null);
    setReport(null);
    setSuggestedEdits([]);
    setIsReportModalOpen(true);

    if (displayedChapters.length === 0) {
      setError("Please select a drafted chapter with content to analyze.");
      setLoading(false);
      return;
    }

    if (tool === 'proseMatch' && !effectiveSampleProse.trim()) {
      setError("Please add Sample Prose in Settings or Book Settings (Foundation tab) before running the Prose Style Match analysis.");
      setLoading(false);
      return;
    }

    if (tool === 'characterVoice' && (!project.characters || project.characters.length === 0)) {
      setError("Please add Character Profiles in the Book Settings (Foundation tab) before running the Character Voice analysis.");
      setLoading(false);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setElapsedSeconds(0);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);

    setLoading(true);

    try {
      const endpointURL = state.settings.editingProvider === 'local' ? state.settings.apiUrl : '/api';
      const timeoutMs = (state.settings.requestTimeoutMinutes || 5) * 60 * 1000;
      const editingApiKey = state.settings.apiKeys?.[state.settings.editingProvider as keyof typeof state.settings.apiKeys] || '';

      const reportContent = await generateManuscriptReport(
        endpointURL,
        state.settings.editingModel,
        effectiveSystemPrompt,
        effectiveProject,
        displayedChapters,
        tool,
        state.settings.editingProvider,
        seriesContext,
        project.genre,
        effectiveAntiSlop,
        controller.signal,
        timeoutMs,
        editingApiKey
      );

      setReport(reportContent);
    } catch (e: any) {
      setError(e.message);
    } finally {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortControllerRef.current = null;
      setLoading(false);
    }
  };

  const handleGenerateEdits = async () => {
    if (!report || displayedChapters.length === 0) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setElapsedSeconds(0);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);

    setLoadingEdits(true);
    setError(null);

    try {
      const endpointURL = state.settings.editingProvider === 'local' ? state.settings.apiUrl : '/api';
      const timeoutMs = (state.settings.requestTimeoutMinutes || 5) * 60 * 1000;
      const editingApiKey = state.settings.apiKeys?.[state.settings.editingProvider as keyof typeof state.settings.apiKeys] || '';

      const rawEdits = await generateEditsFromReport(
        endpointURL,
        state.settings.editingModel,
        effectiveSystemPrompt,
        displayedChapters,
        report,
        state.settings.editingProvider,
        controller.signal,
        timeoutMs,
        editingApiKey,
        effectiveSampleProse,
        effectiveProject
      );

      setSuggestedEdits(rawEdits.map((edit: any, idx: number) => ({
        ...edit,
        id: `edit-${Date.now()}-${idx}`,
        applied: false
      })));
    } catch (e: any) {
      setError(e.message);
    } finally {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortControllerRef.current = null;
      setLoadingEdits(false);
    }
  };

  const applyEdit = (editId: string) => {
    const edit = suggestedEdits.find(e => e.id === editId);
    if (!edit || edit.applied) return;

    const chapterToUpdate = project.chapters.find(c => c.chapterNumber === edit.chapterNumber);
    if (!chapterToUpdate || !chapterToUpdate.content) {
        setEditErrors(prev => ({ ...prev, [editId]: `Could not find chapter ${edit.chapterNumber} to apply the edit.` }));
        return;
    }

    const matchIndices = findFuzzyMatchIndices(chapterToUpdate.content, edit.originalText);

    const replaced = replaceFuzzy(chapterToUpdate.content, edit.originalText, edit.newText);
    if (replaced === null) {
        setEditErrors(prev => ({ ...prev, [editId]: `Could not find the original text in Chapter ${edit.chapterNumber}. It may have been modified.` }));
        return;
    }

    updateProject(project.id, {
        chapters: project.chapters.map(c => c.chapterNumber === edit.chapterNumber ? { ...c, content: replaced } : c)
    });

    setSuggestedEdits(prev => prev.map(e => e.id === editId ? { ...e, applied: true } : e));
    setEditErrors(prev => {
        const copy = { ...prev };
        delete copy[editId];
        return copy;
    });

    // Scroll parent view to show the replaced text, focus it, and highlight/select the new text
    setTimeout(() => {
        const chapEl = document.getElementById(`chap-${edit.chapterNumber}`);
        if (chapEl) {
            const textarea = chapEl.querySelector('textarea') as HTMLTextAreaElement | null;
            if (textarea && matchIndices) {
                textarea.focus();
                // Select the new replacement text
                const newLength = edit.newText.length;
                textarea.setSelectionRange(matchIndices.start, matchIndices.start + newLength);

                const scrollContainer = chapEl.closest('.overflow-y-auto');
                if (scrollContainer) {
                    const relativeOffset = matchIndices.start / (textarea.value.length || 1);
                    const targetYInsideTextarea = textarea.scrollHeight * relativeOffset;
                    
                    const textareaRect = textarea.getBoundingClientRect();
                    const containerRect = scrollContainer.getBoundingClientRect();
                    const textareaTopRelativeToContainer = textareaRect.top - containerRect.top + scrollContainer.scrollTop;
                    
                    const absoluteTargetY = textareaTopRelativeToContainer + targetYInsideTextarea;
                    
                    scrollContainer.scrollTo({
                        top: absoluteTargetY - (containerRect.height / 2),
                        behavior: 'smooth'
                    });
                }
            } else {
                chapEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }, 100);
  };

  const applyAllEdits = () => {
    const unappliedEdits = suggestedEdits.filter(e => !e.applied);
    if (unappliedEdits.length === 0) return;

    let currentChapters = [...project.chapters];
    const newlyAppliedIds = new Set<string>();
    const newErrors: Record<string, string> = { ...editErrors };

    for (const edit of unappliedEdits) {
      const chapterIndex = currentChapters.findIndex(c => c.chapterNumber === edit.chapterNumber);
      if (chapterIndex === -1 || !currentChapters[chapterIndex].content) {
        newErrors[edit.id] = `Could not find chapter ${edit.chapterNumber} to apply the edit.`;
        continue;
      }

      const chapter = currentChapters[chapterIndex];
      const replaced = replaceFuzzy(chapter.content, edit.originalText, edit.newText);

      if (replaced === null) {
        newErrors[edit.id] = `Could not find the original text in Chapter ${edit.chapterNumber}. It may have been modified.`;
      } else {
        currentChapters[chapterIndex] = {
          ...chapter,
          content: replaced
        };
        newlyAppliedIds.add(edit.id);
        delete newErrors[edit.id];
      }
    }

    if (newlyAppliedIds.size > 0) {
      updateProject(project.id, { chapters: currentChapters });
      setSuggestedEdits(prev => prev.map(e => newlyAppliedIds.has(e.id) ? { ...e, applied: true } : e));
    }

    setEditErrors(newErrors);
  };

  const handleDownloadReport = () => {
    if (!report) return;
    
    const blob = new Blob([report], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    
    const sanitizedTitle = (project.title || 'untitled-manuscript')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const toolName = currentTool || 'full';
    const filename = `${sanitizedTitle}-analysis-${toolName}.md`;
    
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    // Auto-save download metadata to the project or trigger cleanups if needed
  };

  const tools = [
    { id: 'readability', label: 'Readability', icon: BookOpen, desc: 'Analyze reading level and flow.' },
    { id: 'pacing', label: 'Pacing', icon: Activity, desc: 'Check scene length and narrative speed.' },
    { id: 'dialogue', label: 'Dialogue vs. Narrative', icon: MessageSquare, desc: 'Check the balance of dialogue to action.' },
    { id: 'cliches', label: 'Cliches', icon: Zap, desc: 'Find and rewrite overused tropes.' },
    { id: 'aiIsms', label: 'AI-isms', icon: Cpu, desc: 'Detect and rewrite formulaic AI patterns, em-dash misuse, and repetitive descriptions.' },
    { id: 'repetitiveness', label: 'Repetitiveness', icon: Repeat, desc: 'Find repeated words and reveals.' },
    { id: 'inconsistencies', label: 'Inconsistencies', icon: Search, desc: 'Find plot holes, timeline errors, and character logic breaks across chapters.' },
    { id: 'proseMatch', label: 'Prose Style Match', icon: FileText, desc: 'Compare text structure and voice to the sample prose.' },
    { id: 'showTell', label: 'Show vs. Tell', icon: Eye, desc: 'Identify telling over showing and suggest immersive, sensory rewrites.' },
    { id: 'characterVoice', label: 'Character Voice', icon: Users, desc: 'Ensure character dialogue, mannerisms, tone, and actions strictly match character profiles.' },
    { id: 'grammar', label: 'Spelling & Grammar', icon: CheckCircle, desc: 'Fix mechanical errors.' },
    { id: 'betaReader', label: 'Beta Reader', icon: UserCheck, desc: 'Get genre-specific audience feedback and identify drop-off risks.' }
  ] as const;

  if (draftedChapters.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-slate-500 h-full">
        <Wand2 className="w-12 h-12 mb-4 opacity-20 mx-auto" />
        <h2 className="text-xl font-medium text-slate-700 mb-2">No Manuscript to Edit</h2>
        <p>Draft at least one chapter in the Drafting tab before running the editor.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full flex-1 min-h-0 overflow-hidden bg-white/40 border border-white/60 rounded-2xl shadow-sm relative">
      
      {/* Continuous Manuscript View */}
      <div className="flex-1 overflow-y-auto bg-white/60 shadow-sm relative custom-scrollbar flex flex-col">
        
        {/* Manuscript Header & Editing Tools Bar */}
        <div className="px-6 py-3 bg-white/80 border-b border-white/40 flex flex-wrap items-center justify-between gap-3 shrink-0 sticky top-0 z-10 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Editing Scope:</span>
            <select
              value={selectedChapterNumber}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedChapterNumber(val === 'all' ? 'all' : Number(val));
              }}
              className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-slate-800 font-medium"
            >
              <option value="all">Full Manuscript ({draftedChapters.length} chapters)</option>
              {draftedChapters.map(c => {
                const outlineDef = project.outline.find(o => Number(o.chapterNumber) === Number(c.chapterNumber));
                return (
                  <option key={c.id} value={c.chapterNumber}>
                    Chapter {c.chapterNumber}: {outlineDef?.title || 'Untitled'}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Analysis Tools Palette & Report / Line Edits Triggers */}
          <div className="flex items-center gap-2 flex-wrap">
            {(report || loading) && (
              <button
                onClick={() => setIsReportModalOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs font-semibold rounded-lg shadow-sm transition-all cursor-pointer relative group"
              >
                <FileText size={14} />
                {loading ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin" /> Analyzing...
                  </span>
                ) : (
                  <span>View Analysis Report</span>
                )}
                <div className="absolute top-full mt-2.5 left-0 opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-150 scale-95 group-hover:scale-100 flex flex-col gap-0.5 px-3 py-1.5 bg-slate-900/95 text-white text-xs rounded-xl shadow-xl border border-slate-700/50 backdrop-blur-md z-50 w-max max-w-[200px] text-left">
                  <span className="font-semibold text-indigo-300 text-xs">View Analysis Report</span>
                  <span className="text-[11px] text-slate-300 font-normal leading-snug whitespace-normal">Open the detailed report panel and AI suggested inline edits.</span>
                  <div className="absolute bottom-full left-4 -mb-px border-4 border-transparent border-b-slate-900/95" />
                </div>
              </button>
            )}

            {(suggestedEdits.length > 0 || loadingEdits) && (
              <button
                onClick={() => setIsLineEditsModalOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-semibold rounded-lg shadow-sm transition-all cursor-pointer relative group"
              >
                <Sparkles size={14} />
                {loadingEdits ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin" /> Generating Edits...
                  </span>
                ) : (
                  <span>View Line Edits ({suggestedEdits.filter(e => e.applied).length}/{suggestedEdits.length})</span>
                )}
                <div className="absolute top-full mt-2.5 left-0 opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-150 scale-95 group-hover:scale-100 flex flex-col gap-0.5 px-3 py-1.5 bg-slate-900/95 text-white text-xs rounded-xl shadow-xl border border-slate-700/50 backdrop-blur-md z-50 w-max max-w-[200px] text-left">
                  <span className="font-semibold text-emerald-300 text-xs">View Line Edits</span>
                  <span className="text-[11px] text-slate-300 font-normal leading-snug whitespace-normal">Open the dedicated panel with actionable inline edits to accept into your manuscript.</span>
                  <div className="absolute bottom-full left-4 -mb-px border-4 border-transparent border-b-slate-900/95" />
                </div>
              </button>
            )}

            <div className="h-4 w-[1px] bg-slate-200 mx-1 hidden sm:block" />

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => openToolChoice('full')}
                disabled={loading || loadingEdits}
                className={`px-3 py-1.5 flex items-center gap-1.5 text-xs font-semibold rounded-lg border transition-all disabled:opacity-50 relative group cursor-pointer ${
                  currentTool === 'full' && (loading || loadingEdits || report)
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-slate-800 hover:bg-slate-900 text-white border-slate-900'
                }`}
              >
                {(loading || loadingEdits) && currentTool === 'full' ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
                <span>Full Analysis</span>
                <div className="absolute top-full mt-2.5 left-0 opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-150 scale-95 group-hover:scale-100 flex flex-col gap-0.5 px-3 py-1.5 bg-slate-900/95 text-white text-xs rounded-xl shadow-xl border border-slate-700/50 backdrop-blur-md z-50 w-max max-w-[220px] text-left">
                  <span className="font-semibold text-indigo-300 text-xs">Full Developmental Analysis</span>
                  <span className="text-[11px] text-slate-300 font-normal leading-snug whitespace-normal font-sans">Run an all-in-one developmental audit covering pacing, dialogue, prose style, character consistency, and plot logic.</span>
                  <div className="absolute bottom-full left-4 -mb-px border-4 border-transparent border-b-slate-900/95" />
                </div>
              </button>

              {tools.map((t, idx) => {
                const ToolIcon = t.icon;
                const isSelected = currentTool === t.id;
                const isLoadingThis = (loading || loadingEdits) && currentTool === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => openToolChoice(t.id)}
                    disabled={loading || loadingEdits}
                    className={`p-1.5 rounded-lg border transition-all disabled:opacity-50 relative group cursor-pointer ${
                      isSelected && (loading || loadingEdits || report)
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-600 shadow-sm'
                        : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-slate-600 hover:text-indigo-600'
                    }`}
                  >
                    {isLoadingThis ? <Loader2 size={16} className="animate-spin text-indigo-600" /> : <ToolIcon size={16} />}

                    <div className={`absolute top-full mt-2.5 opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-150 scale-95 group-hover:scale-100 flex flex-col gap-0.5 px-3 py-1.5 bg-slate-900/95 text-white text-xs rounded-xl shadow-xl border border-slate-700/50 backdrop-blur-md z-50 w-max max-w-[210px] text-center ${
                      idx >= tools.length - 2 ? 'right-0 translate-x-0' : idx <= 1 ? 'left-0 translate-x-0' : 'left-1/2 -translate-x-1/2'
                    }`}>
                      <span className="font-semibold text-indigo-300 text-xs">{t.label}</span>
                      <span className="text-[11px] text-slate-300 font-normal leading-snug whitespace-normal font-sans">{t.desc}</span>
                      <div className={`absolute bottom-full -mb-px border-4 border-transparent border-b-slate-900/95 ${
                        idx >= tools.length - 2 ? 'right-3' : idx <= 1 ? 'left-3' : 'left-1/2 -translate-x-1/2'
                      }`} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Manuscript Document */}
        <div className="max-w-3xl mx-auto py-12 px-8 space-y-12 flex-1 w-full">
            {selectedChapterNumber === 'all' && (
                <div className="p-3 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-800 flex items-start gap-2.5 shadow-sm">
                    <span className="font-bold shrink-0 text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded text-[10px]">TIP</span>
                    <span>Analyzing the full manuscript sends all chapters to the model. If requests take too long or hit timeouts, try selecting an individual chapter from the <strong>Editing Scope</strong> dropdown above.</span>
                </div>
            )}

            <div className="text-center mb-8">
                <h1 className="text-3xl font-serif font-bold text-slate-800">{project.title || 'Untitled Manuscript'}</h1>
            </div>
            
            {displayedChapters.map((chapter) => {
                const outlineDef = project.outline.find(o => Number(o.chapterNumber) === Number(chapter.chapterNumber));
                return (
                    <div key={chapter.id} className="relative group scroll-mt-8" id={`chap-${chapter.chapterNumber}`}>
                        <div className="absolute -left-12 top-0 text-slate-300 font-medium text-xl opacity-0 group-hover:opacity-100 transition-opacity select-none">
                            {chapter.chapterNumber}
                        </div>
                        <h2 className="text-xl font-serif font-semibold text-slate-800 mb-4">{outlineDef?.title || `Chapter ${chapter.chapterNumber}`}</h2>
                        
                        <textarea
                            className="w-full resize-none outline-none bg-transparent font-serif text-lg leading-relaxed text-slate-700 overflow-hidden"
                            value={chapter.content}
                            onChange={(e) => {
                                updateProject(project.id, {
                                    chapters: project.chapters.map(c => c.chapterNumber === chapter.chapterNumber ? { ...c, content: e.target.value } : c)
                                })
                            }}
                            onInput={(e) => {
                                const target = e.target as HTMLTextAreaElement;
                                target.style.height = 'auto';
                                target.style.height = target.scrollHeight + 'px';
                            }}
                            ref={(el) => {
                                if (el) {
                                    el.style.height = 'auto';
                                    el.style.height = el.scrollHeight + 'px';
                                }
                            }}
                        />
                    </div>
                );
            })}
        </div>
      </div>

      {/* Analysis Report & Line Edits Popup Modal */}
      {isReportModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 lg:p-6 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget && !loading && !loadingEdits) {
              setIsReportModalOpen(false);
            }
          }}
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                  {(() => {
                    const toolObj = tools.find(t => t.id === currentTool);
                    const IconComp = currentTool === 'full' ? Wand2 : (toolObj?.icon || FileText);
                    return <IconComp size={20} />;
                  })()}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    {currentTool === 'full' ? 'Full Manuscript Analysis Report' : `${tools.find(t => t.id === currentTool)?.label || 'Analysis'} Report`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Editing Scope: <span className="font-medium text-slate-700">{selectedChapterNumber === 'all' ? `Full Manuscript (${draftedChapters.length} chapters)` : `Chapter ${selectedChapterNumber}`}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {report && (
                  <button
                    onClick={handleDownloadReport}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    <Download size={14} className="text-slate-500" />
                    Download Report
                  </button>
                )}
                <button
                  onClick={() => setIsReportModalOpen(false)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-200/70 text-slate-400 hover:text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-slate-50/30">
              
              {/* Left Side: Markdown Analysis Report */}
              <div className="flex-1 overflow-y-auto p-6 lg:p-8 custom-scrollbar border-b lg:border-b-0 lg:border-r border-slate-200 bg-white">
                {error && (
                  <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl whitespace-pre-wrap leading-relaxed shadow-xs">
                    <p className="font-bold mb-1 flex items-center gap-1.5"><X size={16} /> Analysis Error</p>
                    {error}
                  </div>
                )}

                {loading && !error && (
                  <div className="flex flex-col items-center justify-center h-full min-h-[300px] text-center px-4">
                    <div className="relative mb-4">
                      <div className="w-16 h-16 rounded-full bg-indigo-50 border border-indigo-100 flex items-center justify-center">
                        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                      </div>
                    </div>
                    <p className="text-base font-semibold text-slate-800">Analyzing Manuscript...</p>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm">
                      Evaluating text using selected model. Please wait...
                    </p>
                    <div className="mt-3 px-3 py-1 bg-slate-100 rounded-full border border-slate-200 text-xs font-mono text-slate-600">
                      Elapsed time: <span className="font-bold text-slate-800">{Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}</span> (Timeout: {state.settings.requestTimeoutMinutes || 5}m)
                    </div>
                    <button
                      onClick={handleCancel}
                      className="mt-6 flex items-center gap-1.5 px-4 py-2 bg-red-50 hover:bg-red-100 active:scale-95 text-red-600 border border-red-200 text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer"
                    >
                      <X size={14} /> Cancel Request
                    </button>
                  </div>
                )}

                {!loading && report && (
                  <div className="animate-in fade-in duration-200">
                    <div className="prose prose-slate max-w-none leading-relaxed text-slate-700">
                      {renderMarkdown(report)}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Side: Applicable Line Edits Panel */}
              <div className="w-full lg:w-[380px] shrink-0 bg-slate-50/70 p-6 overflow-y-auto custom-scrollbar flex flex-col">
                <div className="mb-4 pb-3 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles size={14} className="text-indigo-600" />
                    Applicable Line Edits
                  </h4>
                  {suggestedEdits.length > 0 && (
                    <span className="text-xs font-medium text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200 shadow-2xs">
                      {suggestedEdits.filter(e => e.applied).length} / {suggestedEdits.length} applied
                    </span>
                  )}
                </div>

                {!loading && report && !loadingEdits && suggestedEdits.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-8 text-center px-2 my-auto">
                    <div className="w-12 h-12 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mb-3">
                      <Sparkles size={24} />
                    </div>
                    <h5 className="text-sm font-semibold text-slate-800 mb-1">Generate Line-by-Line Edits</h5>
                    <p className="text-xs text-slate-500 mb-5 leading-normal max-w-xs">
                      Convert this editorial report into concrete, applicable line edits directly in your manuscript.
                    </p>
                    <button
                      onClick={handleGenerateEdits}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-semibold rounded-xl transition-all shadow-md hover:shadow-indigo-200 cursor-pointer"
                    >
                      <Sparkles size={15} />
                      Extract Applicable Line Edits
                    </button>
                  </div>
                )}

                {loadingEdits && (
                  <div className="flex flex-col items-center justify-center py-12 px-4 bg-white border border-indigo-100 rounded-xl text-center shadow-2xs my-auto">
                    <Loader2 className="h-7 w-7 animate-spin mb-3 text-indigo-600" />
                    <p className="text-sm font-semibold text-slate-800">Extracting line edits...</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Elapsed time: <span className="font-mono font-semibold text-slate-700">{Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}</span>
                    </p>
                    <button
                      onClick={handleCancel}
                      className="mt-4 flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-semibold rounded-lg transition-all shadow-xs cursor-pointer"
                    >
                      <X size={14} /> Cancel Request
                    </button>
                  </div>
                )}

                {suggestedEdits.length > 0 && (
                  <div className="space-y-3.5 flex-1">
                    {suggestedEdits.map((edit) => (
                      <div key={edit.id} className={`p-3.5 rounded-xl border shadow-2xs transition-all ${edit.applied ? 'bg-emerald-50/80 border-emerald-200' : 'bg-white border-slate-200/90'}`}>
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">Chapter {edit.chapterNumber}</span>
                          {edit.applied && <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1 bg-emerald-100/60 px-2 py-0.5 rounded-full"><Check size={12}/> Applied</span>}
                        </div>
                        <p className="text-xs text-slate-600 mb-2 italic bg-slate-50 p-2 rounded border border-slate-100 line-through decoration-slate-400">{edit.originalText}</p>
                        <p className="text-xs font-serif text-slate-800 mb-2.5 font-medium bg-indigo-50/40 p-2 rounded border border-indigo-100/80">{edit.newText}</p>
                        <p className="text-[11px] text-slate-500 mb-3 leading-normal">{edit.explanation}</p>
                        
                        {!edit.applied && (
                          <button
                            onClick={() => applyEdit(edit.id)}
                            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-all active:scale-[0.98] shadow-2xs cursor-pointer"
                          >
                            <Check size={14} /> Accept & Replace
                          </button>
                        )}

                        {editErrors[edit.id] && (
                          <div className="mt-2 bg-red-50 p-2.5 rounded-lg border border-red-100 animate-in fade-in duration-200 flex flex-col gap-2">
                            <p className="text-[11px] text-red-600 font-medium leading-relaxed">
                              {editErrors[edit.id]}
                            </p>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(edit.newText);
                              }}
                              className="flex items-center justify-center gap-1.5 px-2.5 py-1 bg-white hover:bg-red-100/50 text-red-700 border border-red-200 text-xs font-medium rounded-md transition-colors shadow-2xs self-start cursor-pointer"
                            >
                              <Copy size={12} /> Copy Replacement Text
                            </button>
                          </div>
                        )}
                      </div>
                    ))}

                    {/* Apply All Edits Button */}
                    {suggestedEdits.some(e => !e.applied) ? (
                      <button
                        onClick={applyAllEdits}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 mt-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-semibold rounded-xl transition-all shadow-md hover:shadow-indigo-200 cursor-pointer"
                      >
                        <CheckCheck size={16} />
                        Apply All Edits ({suggestedEdits.filter(e => !e.applied).length} remaining)
                      </button>
                    ) : (
                      <div className="w-full flex items-center justify-center gap-2 px-4 py-2.5 mt-4 bg-emerald-100/70 border border-emerald-200 text-emerald-700 text-xs font-semibold rounded-xl">
                        <CheckCheck size={16} />
                        All Edits Applied
                      </div>
                    )}
                  </div>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Editing Action Choice Pop-up Modal */}
      {isChoiceModalOpen && pendingTool && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsChoiceModalOpen(false);
            }
          }}
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150 p-6">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                  {(() => {
                    const toolObj = tools.find(t => t.id === pendingTool);
                    const IconComp = pendingTool === 'full' ? Wand2 : (toolObj?.icon || FileText);
                    return <IconComp size={22} />;
                  })()}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {pendingTool === 'full' ? 'Full Developmental Analysis' : tools.find(t => t.id === pendingTool)?.label}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Scope: <span className="font-medium text-slate-700">{selectedChapterNumber === 'all' ? `Full Manuscript (${draftedChapters.length} chapters)` : `Chapter ${selectedChapterNumber}`}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsChoiceModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-5 leading-relaxed">
              How would you like to process this selection with the editing tool? Select an action below:
            </p>

            <div className="space-y-3">
              {/* Option 1: Create Analysis Report */}
              <button
                onClick={() => {
                  const tool = pendingTool;
                  setIsChoiceModalOpen(false);
                  handleAnalyze(tool);
                }}
                className="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 transition-all flex items-start gap-3.5 group cursor-pointer shadow-2xs"
              >
                <div className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                  <FileText size={18} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-indigo-950">Create Analysis Report</span>
                    <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded uppercase tracking-wider">Report View</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                    Generates a full Markdown editorial report with in-depth feedback, plus optional line-by-line edit extraction.
                  </p>
                </div>
              </button>

              {/* Option 2: Generate Line-by-Line Edits */}
              <button
                onClick={() => handleGenerateDirectEdits(pendingTool)}
                className="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 transition-all flex items-start gap-3.5 group cursor-pointer shadow-2xs"
              >
                <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                  <Sparkles size={18} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-indigo-950">Generate Line-by-Line Edits</span>
                    <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded uppercase tracking-wider">Line Edits View</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                    Skips report creation and directly extracts applicable line edits into a dedicated window to accept & apply immediately.
                  </p>
                </div>
              </button>

              {/* Option 3: Generate Both */}
              <button
                onClick={() => handleAnalyzeAndEdits(pendingTool)}
                className="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 transition-all flex items-start gap-3.5 group cursor-pointer shadow-2xs"
              >
                <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0 group-hover:bg-amber-600 group-hover:text-white transition-colors">
                  <Wand2 size={18} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-indigo-950">Generate Both (Report & Line Edits)</span>
                    <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded uppercase tracking-wider">Full Workflow</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                    Runs the editorial analysis report and line edit extraction in sequence, populating the full report view.
                  </p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Line-by-Line Edits Modal */}
      {isLineEditsModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-4 lg:p-6 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget && !loadingEdits) {
              setIsLineEditsModalOpen(false);
            }
          }}
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-2xl w-full max-w-2xl h-[80vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    Line-by-Line Edits
                    {currentTool && (
                      <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 font-sans">
                        {currentTool === 'full' ? 'Full Analysis' : tools.find(t => t.id === currentTool)?.label}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Editing Scope: <span className="font-medium text-slate-700">{selectedChapterNumber === 'all' ? `Full Manuscript (${draftedChapters.length} chapters)` : `Chapter ${selectedChapterNumber}`}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {report && (
                  <button
                    onClick={() => {
                      setIsLineEditsModalOpen(false);
                      setIsReportModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 shadow-xs transition-all cursor-pointer"
                  >
                    <FileText size={14} className="text-indigo-600" />
                    View Analysis Report
                  </button>
                )}
                <button
                  onClick={() => setIsLineEditsModalOpen(false)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-200/70 text-slate-400 hover:text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-slate-50/40">
              {error && (
                <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl whitespace-pre-wrap leading-relaxed shadow-xs mb-4">
                  <p className="font-bold mb-1 flex items-center gap-1.5"><X size={16} /> Edit Generation Error</p>
                  {error}
                </div>
              )}

              {loadingEdits && (
                <div className="flex flex-col items-center justify-center py-16 px-4 bg-white border border-indigo-100 rounded-2xl text-center shadow-xs my-auto">
                  <Loader2 className="h-9 w-9 animate-spin mb-3 text-indigo-600" />
                  <p className="text-base font-semibold text-slate-800">Generating Line-by-Line Edits...</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm">
                    Analyzing text and drafting precise inline replacements.
                  </p>
                  <div className="mt-3 px-3 py-1 bg-slate-100 rounded-full border border-slate-200 text-xs font-mono text-slate-600">
                    Elapsed time: <span className="font-bold text-slate-800">{Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, '0')}</span> (Timeout: {state.settings.requestTimeoutMinutes || 5}m)
                  </div>
                  <button
                    onClick={handleCancel}
                    className="mt-6 flex items-center gap-1.5 px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer"
                  >
                    <X size={14} /> Cancel Request
                  </button>
                </div>
              )}

              {!loadingEdits && suggestedEdits.length === 0 && !error && (
                <div className="flex flex-col items-center justify-center py-12 text-center text-slate-500">
                  <Sparkles size={32} className="text-slate-300 mb-3" />
                  <p className="text-sm font-medium text-slate-700">No line edits generated yet.</p>
                  <p className="text-xs text-slate-400 mt-1">Select an editing tool to generate edits for your manuscript.</p>
                </div>
              )}

              {!loadingEdits && suggestedEdits.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200/80">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Suggested Replacements ({suggestedEdits.length})
                    </span>
                    <span className="text-xs font-medium text-slate-600 bg-white px-2.5 py-1 rounded-full border border-slate-200 shadow-2xs">
                      {suggestedEdits.filter(e => e.applied).length} / {suggestedEdits.length} applied
                    </span>
                  </div>

                  {suggestedEdits.map((edit) => (
                    <div key={edit.id} className={`p-4 rounded-xl border shadow-2xs transition-all ${edit.applied ? 'bg-emerald-50/80 border-emerald-200' : 'bg-white border-slate-200/90'}`}>
                      <div className="flex justify-between items-start mb-2">
                        <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">Chapter {edit.chapterNumber}</span>
                        {edit.applied && <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1 bg-emerald-100/60 px-2 py-0.5 rounded-full"><Check size={12}/> Applied</span>}
                      </div>
                      <p className="text-xs text-slate-600 mb-2 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100 line-through decoration-slate-400">{edit.originalText}</p>
                      <p className="text-xs font-serif text-slate-800 mb-2.5 font-medium bg-indigo-50/40 p-2.5 rounded-lg border border-indigo-100/80">{edit.newText}</p>
                      <p className="text-xs text-slate-500 mb-3 leading-normal">{edit.explanation}</p>
                      
                      {!edit.applied && (
                        <button
                          onClick={() => applyEdit(edit.id)}
                          className="w-full flex items-center justify-center gap-2 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-all active:scale-[0.98] shadow-2xs cursor-pointer"
                        >
                          <Check size={14} /> Accept & Replace
                        </button>
                      )}

                      {editErrors[edit.id] && (
                        <div className="mt-2 bg-red-50 p-2.5 rounded-lg border border-red-100 animate-in fade-in duration-200 flex flex-col gap-2">
                          <p className="text-[11px] text-red-600 font-medium leading-relaxed">
                            {editErrors[edit.id]}
                          </p>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(edit.newText);
                            }}
                            className="flex items-center justify-center gap-1.5 px-2.5 py-1 bg-white hover:bg-red-100/50 text-red-700 border border-red-200 text-xs font-medium rounded-md transition-colors shadow-2xs self-start cursor-pointer"
                          >
                            <Copy size={12} /> Copy Replacement Text
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Apply All Edits Button */}
                  {suggestedEdits.some(e => !e.applied) ? (
                    <button
                      onClick={applyAllEdits}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 mt-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-semibold rounded-xl transition-all shadow-md hover:shadow-indigo-200 cursor-pointer"
                    >
                      <CheckCheck size={16} />
                      Apply All Edits ({suggestedEdits.filter(e => !e.applied).length} remaining)
                    </button>
                  ) : (
                    <div className="w-full flex items-center justify-center gap-2 px-4 py-3 mt-4 bg-emerald-100/70 border border-emerald-200 text-emerald-700 text-xs font-semibold rounded-xl">
                      <CheckCheck size={16} />
                      All Edits Applied
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

