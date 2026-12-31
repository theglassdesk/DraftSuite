'use client';

import React, { useState, useRef, useEffect } from 'react';
import { NovelProject, SeriesProject, Character } from '@/lib/store';
import { formatElapsedSeconds } from '@/hooks/useElapsedTimer';
import {
  CodexExportFormat,
  exportBookCodex,
  hasCodexContent,
  parseBookCodexJson,
} from '@/lib/codex';
import { showAlert, showConfirm } from '@/lib/dialogs';
import type { ParsedStoryBible, StoryBibleImportMode } from '@/lib/storyBibleParser';
import { ImportStoryBibleModal } from './ImportStoryBibleModal';
import { isSamePovCharacter } from '@/lib/inference';
import {
  Loader2,
  Play,
  Check,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  FileText,
  Users,
  ListTree,
  PenTool,
  Plus,
  Trash2,
  Layers,
  User,
  X,
  Library,
  Upload,
  Download,
  SlidersHorizontal,
  BookOpen,
  Mic,
  Sparkles,
} from 'lucide-react';

export type FoundationSubTab = 'story' | 'cast' | 'outline' | 'settings';

interface FoundationTabProps {
  project: NovelProject;
  series?: SeriesProject;
  canDraft: boolean;
  globalSampleProse: string;
  loading: string | null;
  streamingSynopsis: string | null;
  elapsedSeconds: number;
  voiceImportNotice: { type: 'success' | 'error'; text: string } | null;
  setVoiceImportNotice: (notice: { type: 'success' | 'error'; text: string } | null) => void;
  onImportVoiceProfile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onUpdateProject: (id: string, updates: Partial<NovelProject>) => void;
  onGenerateSynopsis: () => void;
  onGenerateCharacters: () => Promise<boolean>;
  onGenerateCharactersFromBible: () => Promise<boolean>;
  onGenerateCharacterVoice?: (characterId: string) => Promise<boolean>;
  onExtractCharacterVoiceFromChapter?: (characterId: string, chapterNumber: number) => Promise<boolean>;
  onGenerateOutline: () => Promise<boolean>;
  onContinueOutline: () => void;
  onAddManualChapter: () => void;
  onProceedToDrafting: () => void;
  onParseStoryBibleWithAI?: (rawText: string, mode: StoryBibleImportMode) => Promise<ParsedStoryBible>;
}

function createBlankCharacter(role = 'Supporting'): Character {
  return {
    id: crypto.randomUUID(),
    name: '',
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

export function FoundationTab({
  project,
  series,
  canDraft,
  globalSampleProse,
  loading,
  streamingSynopsis,
  elapsedSeconds,
  voiceImportNotice,
  setVoiceImportNotice,
  onImportVoiceProfile,
  onUpdateProject,
  onGenerateSynopsis,
  onGenerateCharacters,
  onGenerateCharactersFromBible,
  onGenerateCharacterVoice,
  onExtractCharacterVoiceFromChapter,
  onGenerateOutline,
  onContinueOutline,
  onAddManualChapter,
  onProceedToDrafting,
  onParseStoryBibleWithAI,
}: FoundationTabProps) {
  const initialSubTab: FoundationSubTab = project.lastFoundationSubTab || 'story';
  const [subTab, setSubTabState] = useState<FoundationSubTab>(initialSubTab);
  const [lastStepTab, setLastStepTab] = useState<'story' | 'cast' | 'outline'>(
    initialSubTab !== 'settings' ? initialSubTab : 'story'
  );
  const [selectedCharId, setSelectedCharIdState] = useState<string | null>(
    project.lastSelectedCharacterId ?? null
  );

  const setSubTab = (tab: FoundationSubTab) => {
    setSubTabState(tab);
    onUpdateProject(project.id, { lastFoundationSubTab: tab });
  };

  const setSelectedCharId = (charId: string | null) => {
    setSelectedCharIdState(charId);
    onUpdateProject(project.id, { lastSelectedCharacterId: charId });
  };
  const [isStoryMemoryExpanded, setIsStoryMemoryExpanded] = useState(false);
  const [showCodexMenu, setShowCodexMenu] = useState(false);
  const [storyBibleModalMode, setStoryBibleModalMode] = useState<StoryBibleImportMode | null>(null);
  const [codexNotice, setCodexNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showExtractVoiceMenu, setShowExtractVoiceMenu] = useState(false);
  const [voiceGuideNotice, setVoiceGuideNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const voiceProfileInputRef = useRef<HTMLInputElement>(null);
  const codexImportInputRef = useRef<HTMLInputElement>(null);
  const codexMenuRef = useRef<HTMLDivElement>(null);
  const extractVoiceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showCodexMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (codexMenuRef.current && !codexMenuRef.current.contains(e.target as Node)) {
        setShowCodexMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCodexMenu(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showCodexMenu]);

  useEffect(() => {
    if (!codexNotice) return;
    const timer = setTimeout(() => setCodexNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [codexNotice]);

  useEffect(() => {
    if (!showExtractVoiceMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (extractVoiceMenuRef.current && !extractVoiceMenuRef.current.contains(e.target as Node)) {
        setShowExtractVoiceMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowExtractVoiceMenu(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showExtractVoiceMenu]);

  useEffect(() => {
    if (!voiceGuideNotice) return;
    const timer = setTimeout(() => setVoiceGuideNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [voiceGuideNotice]);

  const handleExportCodex = async (format: CodexExportFormat) => {
    setShowCodexMenu(false);
    if (!hasCodexContent(project)) {
      await showAlert(
        'Add some Story, Cast, Outline, or Book Settings content before exporting the Book Codex.',
        { title: 'Nothing to Export', type: 'info' }
      );
      return;
    }
    try {
      const saved = await exportBookCodex(project, format, series);
      if (saved) {
        const extLabel = format.toUpperCase();
        setCodexNotice({ type: 'success', text: `Book Codex exported as .${format} (${extLabel}).` });
      }
    } catch (err) {
      console.error('Codex export failed:', err);
      await showAlert('Failed to export Book Codex.', { title: 'Export Error', type: 'error' });
    }
  };

  const applyCodexImportContent = async (rawContent: string) => {
    try {
      const parsed = parseBookCodexJson(rawContent);
      const sourceLabel = parsed.sourceTitle ? ` from "${parsed.sourceTitle}"` : '';
      const confirmed = await showConfirm(
        `Import Book Codex${sourceLabel} into "${project.title || 'this book'}"?\n\n` +
          `Sections to import: ${parsed.summaryItems.join(', ')}.\n\n` +
          `Existing Foundation fields included in this codex will be replaced. Your drafted chapters will not be affected.`,
        {
          title: 'Import Book Codex',
          confirmLabel: 'Import Codex',
          cancelLabel: 'Cancel',
          type: 'question',
        }
      );
      if (!confirmed) return;
      const updatesWithChapters = { ...parsed.updates };
      if (updatesWithChapters.outline && updatesWithChapters.outline.length > 0) {
        const existingNums = new Set(project.chapters.map((c) => c.chapterNumber));
        const missingChapters = updatesWithChapters.outline
          .filter((o) => !existingNums.has(o.chapterNumber))
          .map((o) => ({
            id: crypto.randomUUID(),
            chapterNumber: o.chapterNumber,
            content: '',
            status: 'pending' as const,
          }));
        if (missingChapters.length > 0) {
          updatesWithChapters.chapters = [...project.chapters, ...missingChapters];
        }
      }
      onUpdateProject(project.id, updatesWithChapters);
      setCodexNotice({
        type: 'success',
        text: `Imported Book Codex (${parsed.summaryItems.join(', ')}).`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import Book Codex.';
      await showAlert(message, { title: 'Import Error', type: 'error' });
    }
  };

  const handleImportCodexClick = async () => {
    setShowCodexMenu(false);
    if (typeof window !== 'undefined' && window.electronAPI?.showOpenDialog) {
      const res = await window.electronAPI.showOpenDialog({
        title: 'Import Book Codex (.json)',
        filters: [{ name: 'DraftSuite Book Codex (JSON)', extensions: ['json'] }],
      });
      if (res?.content) {
        await applyCodexImportContent(res.content);
      }
      return;
    }
    codexImportInputRef.current?.click();
  };

  const handleCodexFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      await applyCodexImportContent(text);
    } catch {
      await showAlert('Could not read the selected file.', { title: 'Import Error', type: 'error' });
    }
  };

  const selectStepTab = (tab: 'story' | 'cast' | 'outline') => {
    setLastStepTab(tab);
    setSubTab(tab);
  };

  const toggleBookSettings = () => {
    if (subTab === 'settings') {
      setSubTab(lastStepTab);
    } else {
      setSubTab('settings');
    }
  };

  const lastStepLabel = lastStepTab === 'story' ? 'Story' : lastStepTab === 'cast' ? 'Cast' : 'Outline';

  // Resolve selected character safely (auto-fallback to first character)
  const effectiveSelectedCharId =
    project.characters.some((c) => c.id === selectedCharId)
      ? selectedCharId
      : project.characters[0]?.id ?? null;

  const selectedCharIndex = project.characters.findIndex((c) => c.id === effectiveSelectedCharId);
  const selectedChar = selectedCharIndex >= 0 ? project.characters[selectedCharIndex] : null;

  // Completion / badge indicators
  const hasStory = Boolean(project.synopsis?.trim());
  const castCount = project.characters.length;
  const outlineCount = project.outline.length;
  const hasCustomBookSettings = Boolean(
    project.penName?.trim() ||
      project.genre?.trim() ||
      project.systemPrompt?.trim() ||
      project.craftRules?.trim() ||
      project.antiSlop?.trim() ||
      project.antiPatterns?.trim() ||
      project.sampleProse?.trim()
  );

  const storyMemoryWordCount = project.storySoFar?.trim()
    ? project.storySoFar.trim().split(/\s+/).length
    : 0;

  const synopsisText = streamingSynopsis !== null ? streamingSynopsis : project.synopsis;
  const synopsisWordCount = synopsisText?.trim() ? synopsisText.trim().split(/\s+/).length : 0;

  const handleUpdateCharacter = (index: number, patch: Partial<Character>) => {
    const next = [...project.characters];
    next[index] = { ...next[index], ...patch };
    onUpdateProject(project.id, { characters: next });
  };

  const handleAddCharacter = (role = 'Supporting') => {
    const newChar = createBlankCharacter(role);
    onUpdateProject(project.id, { characters: [...project.characters, newChar] });
    setSelectedCharId(newChar.id);
  };

  const handleDeleteCharacter = (index: number) => {
    const deletedId = project.characters[index]?.id;
    const next = project.characters.filter((_, idx) => idx !== index);
    onUpdateProject(project.id, { characters: next });
    if (deletedId === effectiveSelectedCharId) {
      const fallback = next[Math.min(index, next.length - 1)]?.id ?? null;
      setSelectedCharId(fallback);
    }
  };

  const handleGenerateCharsClick = async () => {
    const ok = await onGenerateCharacters();
    if (ok) {
      setSubTab('cast');
    }
  };

  const handleGenerateCharsFromBibleClick = async () => {
    const ok = await onGenerateCharactersFromBible();
    if (ok) {
      setSubTab('cast');
    }
  };

  const handleGenerateOutlineClick = async () => {
    await onGenerateOutline();
  };

  const draftedChaptersForVoice = project.chapters
    .filter((ch) => ch.content && ch.content.trim() !== '')
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const handleGenerateCharVoiceClick = async (char: Character) => {
    if (!onGenerateCharacterVoice) return;
    setVoiceGuideNotice(null);
    const ok = await onGenerateCharacterVoice(char.id);
    if (ok) {
      setVoiceGuideNotice({
        type: 'success',
        text: `Generated ${char.name?.trim() || 'character'}'s contrasting Voice Guide & calibration sample.`,
      });
    }
  };

  const handleExtractCharVoiceClick = async (char: Character, chapNum: number) => {
    setShowExtractVoiceMenu(false);
    if (!onExtractCharacterVoiceFromChapter) return;
    setVoiceGuideNotice(null);
    const ok = await onExtractCharacterVoiceFromChapter(char.id, chapNum);
    if (ok) {
      setVoiceGuideNotice({
        type: 'success',
        text: `Extracted ${char.name?.trim() || 'character'}'s Voice Guide & calibration sample from Chapter ${chapNum}.`,
      });
    }
  };

  const steps: {
    id: 'story' | 'cast' | 'outline';
    num: number;
    label: string;
    done: boolean;
    badge?: number;
  }[] = [
    { id: 'story', num: 1, label: 'Story', done: hasStory },
    { id: 'cast', num: 2, label: 'Cast', done: castCount > 0, badge: castCount > 0 ? castCount : undefined },
    { id: 'outline', num: 3, label: 'Outline', done: outlineCount > 0, badge: outlineCount > 0 ? outlineCount : undefined },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Horizontal Stepper & Book Settings Bar */}
      <div className="shrink-0 mb-5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1 bg-white/30 p-1 rounded-xl border border-white/40 shadow-sm">
          {steps.map((step, idx) => {
            const isActive = subTab === step.id;
            return (
              <React.Fragment key={step.id}>
                <button
                  type="button"
                  onClick={() => selectStepTab(step.id)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    isActive
                      ? 'bg-white/80 text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/30'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors ${
                      isActive
                        ? 'bg-indigo-600 text-white'
                        : step.done
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {step.done && !isActive ? <Check size={11} strokeWidth={2.75} /> : step.num}
                  </span>
                  <span>{step.label}</span>
                  {step.badge !== undefined && (
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-white/50 text-slate-600'
                      }`}
                    >
                      {step.badge}
                    </span>
                  )}
                </button>
                {idx < steps.length - 1 && (
                  <ChevronRight size={13} className="text-slate-400/70 shrink-0 mx-0.5" />
                )}
              </React.Fragment>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {/* Book Codex Export / Import Dropdown */}
          <div className="relative" ref={codexMenuRef}>
            <button
              type="button"
              onClick={() => setShowCodexMenu((prev) => !prev)}
              title="Export or import this book's Foundation (Book Codex)"
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
                showCodexMenu
                  ? 'bg-white/80 border-white/60 text-slate-900 shadow-sm'
                  : 'bg-white/30 border-white/40 text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Download size={14} className={showCodexMenu ? 'text-indigo-600' : 'text-slate-500'} />
              <span>Book Codex</span>
              <ChevronDown
                size={12}
                className={`text-slate-400 transition-transform ${showCodexMenu ? 'rotate-180' : ''}`}
              />
            </button>

            <input
              ref={codexImportInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleCodexFileChange}
              className="hidden"
            />

            {showCodexMenu && (
              <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1">
                  Export Book Codex
                </div>
                <button
                  type="button"
                  onClick={() => handleExportCodex('json')}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between gap-2 transition-colors"
                >
                  <div>
                    <div className="font-medium">DraftSuite Codex (.json)</div>
                    <div className="text-[10px] text-slate-400">Re-importable into another book</div>
                  </div>
                  <span className="text-[10px] font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded shrink-0">
                    .json
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCodex('md')}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between gap-2 transition-colors"
                >
                  <div>
                    <div className="font-medium">Markdown (.md)</div>
                    <div className="text-[10px] text-slate-400">Portable for notes &amp; other apps</div>
                  </div>
                  <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                    .md
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCodex('docx')}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between gap-2 transition-colors"
                >
                  <div>
                    <div className="font-medium">Word Document (.docx)</div>
                    <div className="text-[10px] text-slate-400">Pages, Word &amp; Google Docs</div>
                  </div>
                  <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                    .docx
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCodex('txt')}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between gap-2 transition-colors"
                >
                  <div>
                    <div className="font-medium">Plain Text (.txt)</div>
                    <div className="text-[10px] text-slate-400">Universal plain text</div>
                  </div>
                  <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                    .txt
                  </span>
                </button>

                <div className="my-1.5 border-t border-slate-100" />
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Import into Foundation
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowCodexMenu(false);
                    setStoryBibleModalMode('full');
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center gap-2 transition-colors"
                >
                  <Upload size={13} className="text-indigo-500 shrink-0" />
                  <div>
                    <div className="font-medium">Import Story Bible / Outline...</div>
                    <div className="text-[10px] text-slate-400">.md, .docx, .txt, .json, or paste</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleImportCodexClick}
                  className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center gap-2 transition-colors"
                >
                  <FileText size={13} className="text-slate-400 shrink-0" />
                  <div>
                    <div className="font-medium">Quick Import Codex (.json)...</div>
                    <div className="text-[10px] text-slate-400">Instant load from DraftSuite .json</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleBookSettings}
            title={subTab === 'settings' ? `Close Book Settings (return to ${lastStepLabel})` : 'Open Book Settings'}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition-all ${
              subTab === 'settings'
                ? 'bg-white/80 border-white/60 text-slate-900 shadow-sm hover:bg-white/95'
                : 'bg-white/30 border-white/40 text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <SlidersHorizontal size={14} className={subTab === 'settings' ? 'text-indigo-600' : 'text-slate-500'} />
            <span>Book Settings</span>
            {project.seriesId && (
              <span className="text-[10px] px-1.5 py-0.5 bg-indigo-100 text-indigo-700 rounded-full font-semibold">
                Series
              </span>
            )}
            {subTab === 'settings' ? (
              <X size={13} className="text-slate-500 ml-0.5" />
            ) : (
              hasCustomBookSettings && (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title="Custom book settings configured" />
              )
            )}
          </button>
        </div>
      </div>

      {codexNotice && (
        <div
          className={`shrink-0 mb-3 text-xs px-3.5 py-2 rounded-xl flex items-center justify-between gap-2 border ${
            codexNotice.type === 'success'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          <span>{codexNotice.text}</span>
          <button
            type="button"
            onClick={() => setCodexNotice(null)}
            className="opacity-70 hover:opacity-100 shrink-0"
            aria-label="Dismiss notice"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* SUB-TAB 1: STORY (Premise + Expanded Synopsis) */}
      {subTab === 'story' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto pr-1 custom-scrollbar">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full min-h-[460px]">
              {/* Left Column: Premise (+ Series Context) */}
              <div className="lg:col-span-5 flex flex-col gap-4 min-h-0">
                <div className="bg-white/50 border border-white/60 rounded-2xl p-5 shadow-sm flex flex-col flex-1 min-h-[240px]">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center">
                        <FileText size={14} />
                      </div>
                      <h3 className="font-semibold text-slate-900 text-sm">Premise</h3>
                    </div>
                    <span className="text-[11px] text-slate-500">Core concept &amp; hook</span>
                  </div>
                  <textarea
                    value={project.premise}
                    onChange={(e) => onUpdateProject(project.id, { premise: e.target.value })}
                    placeholder="What is your novel about? (e.g. A young programmer discovers her code can alter reality...)"
                    className="w-full flex-1 min-h-[140px] p-3 border border-white/50 rounded-xl text-sm bg-white/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:bg-white/70 resize-none leading-relaxed"
                  />

                  {canDraft && (
                    <div className="flex flex-col items-end gap-1.5 mt-4 pt-3 border-t border-white/30">
                      <button
                        type="button"
                        onClick={onGenerateSynopsis}
                        disabled={loading === 'synopsis' || !project.premise}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors"
                      >
                        {loading === 'synopsis' ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Play size={14} />
                        )}
                        {loading === 'synopsis'
                          ? streamingSynopsis
                            ? `Streaming Synopsis... (${formatElapsedSeconds(elapsedSeconds)})`
                            : `Thinking... (${formatElapsedSeconds(elapsedSeconds)})`
                          : 'Generate Synopsis'}
                      </button>
                      {loading === 'synopsis' && !streamingSynopsis && (
                        <p className="text-[11px] text-slate-500 text-right">
                          Thinking/reasoning models may take a couple of minutes before text appears.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {project.seriesId && (
                  <div className="bg-white/50 border border-white/60 rounded-2xl p-5 shadow-sm flex flex-col shrink-0">
                    <div className="flex items-center gap-2 mb-2.5">
                      <div className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center">
                        <Library size={14} />
                      </div>
                      <h4 className="font-semibold text-slate-800 text-sm">Previous Books Summary</h4>
                      <span className="text-[10px] text-slate-500 ml-auto">Optional</span>
                    </div>
                    <textarea
                      value={project.previousBooksSummary || ''}
                      onChange={(e) => onUpdateProject(project.id, { previousBooksSummary: e.target.value })}
                      placeholder={
                        canDraft
                          ? 'Briefly summarize what happened in the previous books in this series so the AI stays in context...'
                          : 'Briefly summarize what happened in the previous books in this series for continuity...'
                      }
                      className="w-full h-28 p-3 border border-white/50 rounded-xl text-sm bg-white/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:bg-white/70 resize-none leading-relaxed"
                    />
                  </div>
                )}
              </div>

              {/* Right Column: Expanded Synopsis */}
              <div className="lg:col-span-7 flex flex-col min-h-[340px]">
                <div className="bg-white/60 border border-white/60 rounded-2xl p-5 shadow-sm flex flex-col flex-1 min-h-0">
                  <div className="flex items-center justify-between mb-3 shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md bg-purple-50 text-purple-600 flex items-center justify-center">
                        <BookOpen size={14} />
                      </div>
                      <h3 className="font-semibold text-slate-900 text-sm">Expanded Synopsis</h3>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 bg-white/50 border border-white/50 px-2 py-0.5 rounded-md">
                      {synopsisWordCount.toLocaleString()} words
                    </span>
                  </div>
                  <textarea
                    value={synopsisText}
                    onChange={(e) => onUpdateProject(project.id, { synopsis: e.target.value })}
                    readOnly={loading === 'synopsis'}
                    placeholder={
                      canDraft
                        ? 'Write or paste your expanded synopsis here, or generate one from your premise on the left...'
                        : 'Write or paste your expanded synopsis here...'
                    }
                    className="w-full flex-1 min-h-[260px] p-3.5 border border-white/50 rounded-xl text-sm bg-white/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:bg-white/70 resize-none leading-relaxed"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Story Footer Bar */}
          <div className="shrink-0 pt-4 mt-2 border-t border-white/30 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => selectStepTab('cast')}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-200 text-xs font-semibold rounded-lg transition-colors"
            >
              Next: Cast
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: CAST (Master-Detail Character Sheet) */}
      {subTab === 'cast' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {project.characters.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="max-w-md w-full p-8 border border-dashed border-white/60 rounded-2xl bg-white/30 text-center shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                  <Users size={24} />
                </div>
                <h3 className="text-base font-semibold text-slate-900 mb-1">Build Your Cast</h3>
                <p className="text-xs text-slate-600 mb-5 leading-relaxed">
                  {canDraft
                    ? 'Generate detailed character profiles from your synopsis or series bible, or add characters manually.'
                    : 'Add your characters to track their appearance, psychology, and character arcs.'}
                </p>
                <div className="flex justify-center gap-2.5 flex-wrap">
                  {canDraft && series && series.premise && (
                    <button
                      type="button"
                      onClick={handleGenerateCharsFromBibleClick}
                      disabled={loading === 'characters'}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-white/60 hover:bg-white/90 border border-white/60 text-slate-800 text-xs font-medium rounded-lg disabled:opacity-50 transition-colors shadow-sm"
                    >
                      {loading === 'characters' ? <Loader2 size={13} className="animate-spin" /> : <Library size={13} />}
                      From Series Bible
                    </button>
                  )}
                  {canDraft && (
                    <button
                      type="button"
                      onClick={handleGenerateCharsClick}
                      disabled={loading === 'characters' || !project.synopsis}
                      className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors shadow-sm"
                    >
                      {loading === 'characters' ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                      {loading === 'characters'
                        ? `Generating... (${formatElapsedSeconds(elapsedSeconds)})`
                        : 'Generate from Synopsis'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleAddCharacter('Protagonist')}
                    className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors shadow-sm ${
                      canDraft
                        ? 'bg-white/60 hover:bg-white/90 border border-white/60 text-slate-800'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                  >
                    <Plus size={13} /> {canDraft ? 'Add Manually' : 'Add Character'}
                  </button>
                </div>
                {loading === 'characters' && (
                  <p className="text-[11px] text-slate-500 mt-3">
                    Thinking/reasoning models may take a couple of minutes to finish structured JSON.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex gap-5 overflow-hidden">
              {/* Left Master List */}
              <div className="w-64 shrink-0 flex flex-col gap-2 min-h-0 overflow-hidden">
                <div className="flex items-center justify-between mb-1 shrink-0">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">
                    Cast ({project.characters.length})
                  </h3>
                  <div className="flex items-center gap-1">
                    {canDraft && (
                      <button
                        type="button"
                        onClick={handleGenerateCharsClick}
                        disabled={loading === 'characters' || !project.synopsis}
                        className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-white/40 rounded-lg transition-colors disabled:opacity-40"
                        title={!project.synopsis ? 'Add a synopsis first to regenerate cast' : 'Regenerate cast from synopsis'}
                      >
                        {loading === 'characters' ? (
                          <Loader2 size={13} className="animate-spin text-indigo-500" />
                        ) : (
                          <Play size={13} />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleAddCharacter('Supporting')}
                      className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors"
                      title="Add Character"
                    >
                      <Plus size={13} /> Add
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1.5 custom-scrollbar">
                  {project.characters.map((c) => {
                    const isSelected = c.id === effectiveSelectedCharId;
                    const hasVoice = Boolean(
                      c.sentenceCadence?.trim() ||
                        c.internalMonologue?.trim() ||
                        c.humorStyle?.trim() ||
                        c.wordChoice?.trim() ||
                        c.voiceSample?.trim()
                    );
                    return (
                      <button
                        type="button"
                        key={c.id}
                        onClick={() => {
                          setSelectedCharId(c.id);
                          setShowExtractVoiceMenu(false);
                          setVoiceGuideNotice(null);
                        }}
                        className={`w-full text-left p-3 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-white/60 border-white/60 shadow-sm'
                            : 'bg-white/20 border-transparent hover:bg-white/40 hover:border-white/40 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-semibold text-sm text-slate-900 truncate">
                            {c.name?.trim() || 'Untitled Character'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                          {c.role?.trim() && (
                            <span className="inline-block text-[10px] font-semibold uppercase tracking-wider text-indigo-700 bg-indigo-100/80 px-1.5 py-0.5 rounded">
                              {c.role}
                            </span>
                          )}
                          {hasVoice && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded"
                              title="Character Voice Style Guide configured"
                            >
                              <Mic size={9} /> Voice
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {c.description?.trim() || 'No summary yet...'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Detail Sheet */}
              <div className="flex-1 min-h-0 bg-white/60 border border-white/60 rounded-2xl shadow-sm flex flex-col overflow-hidden">
                {selectedChar && selectedCharIndex >= 0 && (
                  <>
                    {/* Character Header */}
                    <div className="px-5 py-4 border-b border-white/40 bg-white/20 flex items-center justify-between gap-4 shrink-0">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-sm shrink-0">
                          {(selectedChar.name?.trim()?.[0] || '?').toUpperCase()}
                        </div>
                        <input
                          className="text-base font-semibold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 outline-none w-full px-1 py-0.5 transition-colors"
                          value={selectedChar.name}
                          placeholder="Character Name"
                          onChange={(e) => handleUpdateCharacter(selectedCharIndex, { name: e.target.value })}
                        />
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          className="text-xs font-semibold text-indigo-700 bg-indigo-100/80 px-2.5 py-1.5 rounded-lg uppercase tracking-wider outline-none border border-transparent focus:border-indigo-300 w-32 text-center transition-colors placeholder:text-indigo-400"
                          value={selectedChar.role}
                          placeholder="ROLE"
                          onChange={(e) => handleUpdateCharacter(selectedCharIndex, { role: e.target.value })}
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteCharacter(selectedCharIndex)}
                          className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                          title="Delete Character"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {/* Character Sheet Body */}
                    <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 custom-scrollbar">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">
                          Overview &amp; Role Summary
                        </label>
                        <textarea
                          className="text-sm text-slate-800 bg-white/40 w-full resize-none h-20 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-3 rounded-xl transition-all leading-relaxed"
                          value={selectedChar.description}
                          placeholder="Brief character summary or role overview..."
                          onChange={(e) => handleUpdateCharacter(selectedCharIndex, { description: e.target.value })}
                        />
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        {/* Profile & Appearance */}
                        <div className="space-y-3 bg-white/30 p-4 rounded-xl border border-white/40">
                          <h4 className="text-xs font-bold text-indigo-800 tracking-wide uppercase flex items-center gap-1.5">
                            <Users size={13} className="text-indigo-600" />
                            Profile &amp; Appearance
                          </h4>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              Identity
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.identity || ''}
                              placeholder="Occupation, core identity, background..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { identity: e.target.value })}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              Physical Description
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.physicalDescription || ''}
                              placeholder="Age, height, build, style..."
                              onChange={(e) =>
                                handleUpdateCharacter(selectedCharIndex, { physicalDescription: e.target.value })
                              }
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              Distinct Features
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.distinctFeatures || ''}
                              placeholder="Scars, mannerisms, key physical traits..."
                              onChange={(e) =>
                                handleUpdateCharacter(selectedCharIndex, { distinctFeatures: e.target.value })
                              }
                            />
                          </div>
                        </div>

                        {/* Psychology & Beliefs */}
                        <div className="space-y-3 bg-white/30 p-4 rounded-xl border border-white/40">
                          <h4 className="text-xs font-bold text-teal-800 tracking-wide uppercase flex items-center gap-1.5">
                            <PenTool size={13} className="text-teal-600" />
                            Psychology &amp; Beliefs
                          </h4>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              Core Values
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.coreValues || ''}
                              placeholder="Guiding principles, beliefs..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { coreValues: e.target.value })}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              Flaws
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.flaws || ''}
                              placeholder="Core flaws, personality weaknesses..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { flaws: e.target.value })}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              Fears
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.fears || ''}
                              placeholder="Deepest fears or phobias..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { fears: e.target.value })}
                            />
                          </div>
                        </div>

                        {/* Character Arc */}
                        <div className="space-y-3 bg-white/30 p-4 rounded-xl border border-white/40">
                          <h4 className="text-xs font-bold text-rose-800 tracking-wide uppercase flex items-center gap-1.5">
                            <Layers size={13} className="text-rose-600" />
                            Character Arc
                          </h4>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              The Want (External Goal)
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.want || ''}
                              placeholder="What they think they want..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { want: e.target.value })}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              The Need (Internal Growth)
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.need || ''}
                              placeholder="What they actually need to learn..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { need: e.target.value })}
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                              The Lie
                            </label>
                            <textarea
                              className="text-xs text-slate-800 bg-white/50 w-full resize-none h-16 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2 rounded-lg transition-all"
                              value={selectedChar.lie || ''}
                              placeholder="The false belief holding them back..."
                              onChange={(e) => handleUpdateCharacter(selectedCharIndex, { lie: e.target.value })}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Character Voice Style Guide */}
                      <section
                        aria-labelledby={`char-voice-heading-${selectedChar.id}`}
                        className="space-y-4 bg-white/30 p-4 rounded-xl border border-white/40"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h4
                              id={`char-voice-heading-${selectedChar.id}`}
                              className="text-xs font-bold text-indigo-800 tracking-wide uppercase flex items-center gap-1.5"
                            >
                              <Mic size={13} className="text-indigo-600" />
                              Character Voice Style Guide
                            </h4>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Defines how {selectedChar.name?.trim() || 'this character'} thinks, jokes, and speaks—layered over your Pen Name&apos;s author voice.
                            </p>
                          </div>

                          {canDraft && (
                            <div className="flex items-center gap-2 flex-wrap">
                              {/* Extract from Chapter Dropdown */}
                              <div className="relative" ref={extractVoiceMenuRef}>
                                <button
                                  type="button"
                                  aria-expanded={showExtractVoiceMenu}
                                  aria-controls={`extract-voice-menu-${selectedChar.id}`}
                                  disabled={
                                    draftedChaptersForVoice.length === 0 ||
                                    loading === `extract-voice-${selectedChar.id}` ||
                                    loading === `char-voice-${selectedChar.id}`
                                  }
                                  onClick={() => setShowExtractVoiceMenu((prev) => !prev)}
                                  title={
                                    draftedChaptersForVoice.length === 0
                                      ? 'Draft or import at least one chapter first to extract a character voice from prose'
                                      : 'Reverse-engineer this character’s voice guide and sample from a drafted chapter'
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white/60 hover:bg-white border border-white/60 rounded-lg shadow-xs disabled:opacity-45 transition-colors"
                                >
                                  {loading === `extract-voice-${selectedChar.id}` ? (
                                    <Loader2 size={12} className="animate-spin text-indigo-600" />
                                  ) : (
                                    <BookOpen size={12} className="text-indigo-600" />
                                  )}
                                  <span>
                                    {loading === `extract-voice-${selectedChar.id}`
                                      ? `Extracting... (${formatElapsedSeconds(elapsedSeconds)})`
                                      : 'Extract from Chapter'}
                                  </span>
                                  <ChevronDown
                                    size={12}
                                    className={`text-slate-400 transition-transform ${showExtractVoiceMenu ? 'rotate-180' : ''}`}
                                  />
                                </button>

                                {showExtractVoiceMenu && draftedChaptersForVoice.length > 0 && (
                                  <div
                                    id={`extract-voice-menu-${selectedChar.id}`}
                                    className="absolute right-0 mt-1.5 w-72 max-h-64 overflow-y-auto custom-scrollbar bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
                                  >
                                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1">
                                      Learn Voice from Drafted Chapter
                                    </div>
                                    {draftedChaptersForVoice.map((ch) => {
                                      const out = project.outline.find((o) => o.chapterNumber === ch.chapterNumber);
                                      const isPovMatch = Boolean(
                                        out?.pov?.trim() &&
                                          selectedChar.name?.trim() &&
                                          isSamePovCharacter(selectedChar.name, out.pov, project.characters)
                                      );
                                      return (
                                        <button
                                          key={ch.chapterNumber}
                                          type="button"
                                          onClick={() => handleExtractCharVoiceClick(selectedChar, ch.chapterNumber)}
                                          className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 flex items-center justify-between gap-2 transition-colors"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-medium truncate">
                                              Ch {ch.chapterNumber}
                                              {out?.title?.trim() ? `: ${out.title.trim()}` : ''}
                                            </div>
                                            {out?.pov?.trim() && (
                                              <div className="text-[10px] text-slate-400 truncate">
                                                POV: {out.pov.trim()}
                                              </div>
                                            )}
                                          </div>
                                          {isPovMatch && (
                                            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded shrink-0">
                                              POV Match
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Generate Contrasting Voice Guide Button */}
                              <button
                                type="button"
                                disabled={
                                  loading === `char-voice-${selectedChar.id}` ||
                                  loading === `extract-voice-${selectedChar.id}`
                                }
                                onClick={() => handleGenerateCharVoiceClick(selectedChar)}
                                title="Generate a contrasting Character Voice Guide & calibration sample tailored to your Pen Name style"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs disabled:opacity-50 transition-colors"
                              >
                                {loading === `char-voice-${selectedChar.id}` ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Sparkles size={12} />
                                )}
                                <span>
                                  {loading === `char-voice-${selectedChar.id}`
                                    ? `Generating... (${formatElapsedSeconds(elapsedSeconds)})`
                                    : 'Generate Voice Guide'}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>

                        {voiceGuideNotice && (
                          <div
                            role="status"
                            aria-live="polite"
                            className={`text-xs px-3 py-2 rounded-lg flex items-center justify-between gap-2 border ${
                              voiceGuideNotice.type === 'success'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }`}
                          >
                            <span>{voiceGuideNotice.text}</span>
                            <button
                              type="button"
                              onClick={() => setVoiceGuideNotice(null)}
                              className="opacity-70 hover:opacity-100 shrink-0"
                              aria-label="Dismiss voice guide notice"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          <div className="space-y-1">
                            <label
                              htmlFor={`char-cadence-${selectedChar.id}`}
                              className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block"
                            >
                              Sentence Cadence &amp; Rhythm
                            </label>
                            <textarea
                              id={`char-cadence-${selectedChar.id}`}
                              name="sentenceCadence"
                              className="text-xs text-slate-800 bg-white/50 w-full resize-y min-h-[4.5rem] h-20 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2.5 rounded-lg transition-all leading-relaxed"
                              value={selectedChar.sentenceCadence || ''}
                              placeholder="e.g., Clipped 6–10 word declaratives at rest; drops to blunt fragments when angry or cornered..."
                              onChange={(e) =>
                                handleUpdateCharacter(selectedCharIndex, { sentenceCadence: e.target.value })
                              }
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`char-monologue-${selectedChar.id}`}
                              className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block"
                            >
                              Internal Monologue &amp; Perceptual Lens
                            </label>
                            <textarea
                              id={`char-monologue-${selectedChar.id}`}
                              name="internalMonologue"
                              className="text-xs text-slate-800 bg-white/50 w-full resize-y min-h-[4.5rem] h-20 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2.5 rounded-lg transition-all leading-relaxed"
                              value={selectedChar.internalMonologue || ''}
                              placeholder="e.g., Suppresses emotion into physical tasks; notices exits, hands, and weather before feelings..."
                              onChange={(e) =>
                                handleUpdateCharacter(selectedCharIndex, { internalMonologue: e.target.value })
                              }
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`char-humor-${selectedChar.id}`}
                              className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block"
                            >
                              Humor &amp; Deflection Style
                            </label>
                            <textarea
                              id={`char-humor-${selectedChar.id}`}
                              name="humorStyle"
                              className="text-xs text-slate-800 bg-white/50 w-full resize-y min-h-[4.5rem] h-20 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2.5 rounded-lg transition-all leading-relaxed"
                              value={selectedChar.humorStyle || ''}
                              placeholder="e.g., Bone-dry deadpan understatement with a straight face; never teases just to fill silence..."
                              onChange={(e) =>
                                handleUpdateCharacter(selectedCharIndex, { humorStyle: e.target.value })
                              }
                            />
                          </div>

                          <div className="space-y-1">
                            <label
                              htmlFor={`char-wordchoice-${selectedChar.id}`}
                              className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block"
                            >
                              Word Choice, Metaphors &amp; Taboos
                            </label>
                            <textarea
                              id={`char-wordchoice-${selectedChar.id}`}
                              name="wordChoice"
                              className="text-xs text-slate-800 bg-white/50 w-full resize-y min-h-[4.5rem] h-20 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-2.5 rounded-lg transition-all leading-relaxed"
                              value={selectedChar.wordChoice || ''}
                              placeholder="e.g., Plainspoken ranch/mechanical nouns, mild curses ('hell', 'damn'); NEVER uses therapy-speak or flowery adjectives..."
                              onChange={(e) =>
                                handleUpdateCharacter(selectedCharIndex, { wordChoice: e.target.value })
                              }
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`char-voicesample-${selectedChar.id}`}
                              className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block"
                            >
                              Character Voice Calibration Sample
                            </label>
                            <span className="text-[10px] font-medium text-slate-500">
                              {selectedChar.voiceSample?.trim()
                                ? `${selectedChar.voiceSample.trim().split(/\s+/).length.toLocaleString()} words`
                                : '0 words'}
                            </span>
                          </div>
                          <p
                            id={`char-voicesample-help-${selectedChar.id}`}
                            className="text-[11px] text-slate-500"
                          >
                            100–200 word in-character snippet (interiority + dialogue for POV leads, or signature spoken lines for supporting cast). Used directly to lock both cloud and local models into this character&apos;s voice.
                          </p>
                          <textarea
                            id={`char-voicesample-${selectedChar.id}`}
                            name="voiceSample"
                            aria-describedby={`char-voicesample-help-${selectedChar.id}`}
                            className="text-xs text-slate-800 bg-white/50 w-full resize-y min-h-[6.5rem] h-28 outline-none border border-white/40 focus:border-indigo-500 focus:bg-white/80 p-3 rounded-lg transition-all leading-relaxed"
                            value={selectedChar.voiceSample || ''}
                            placeholder="Paste a passage written in this character's exact voice, or click Generate Voice Guide / Extract from Chapter above..."
                            onChange={(e) =>
                              handleUpdateCharacter(selectedCharIndex, { voiceSample: e.target.value })
                            }
                          />
                        </div>
                      </section>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Cast Footer Bar */}
          <div className="shrink-0 pt-4 mt-3 border-t border-white/30 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => selectStepTab('story')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/40 hover:bg-white/70 border border-white/50 text-slate-700 text-xs font-medium rounded-lg transition-colors"
            >
              <ChevronLeft size={14} />
              Back to Story
            </button>
            <button
              type="button"
              onClick={() => selectStepTab('outline')}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-200 text-xs font-semibold rounded-lg transition-colors"
            >
              Next: Outline
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: OUTLINE (Side-by-Side Configuration + Chapter Outline) */}
      {subTab === 'outline' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-hidden">
            {/* Left Column: Outline Configuration */}
            <div className="lg:col-span-4 min-h-0 flex flex-col overflow-hidden">
              <div className="bg-white/50 border border-white/60 rounded-2xl p-5 shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex items-center gap-2 mb-4 shrink-0">
                  <div className="w-6 h-6 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                    <ListTree size={14} />
                  </div>
                  <h3 className="font-semibold text-slate-900 text-sm">Outline Configuration</h3>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto pr-1 custom-scrollbar flex flex-col gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Target Chapters</label>
                    <input
                      type="number"
                      min={1}
                      value={project.targetChapterCount || 10}
                      onChange={(e) =>
                        onUpdateProject(project.id, { targetChapterCount: parseInt(e.target.value) || 10 })
                      }
                      className="w-full px-3 py-2 border border-white/50 bg-white/50 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">How many chapters to outline in total.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Perspective (POV Type)</label>
                    <select
                      value={project.povType || 'Third Person Limited'}
                      onChange={(e) => onUpdateProject(project.id, { povType: e.target.value })}
                      className="w-full px-3 py-2 border border-white/50 bg-white/50 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    >
                      <option value="First Person (I/me)">First Person (I/me)</option>
                      <option value="Third Person Limited">Third Person Limited (he/she)</option>
                      <option value="Third Person Omniscient">Third Person Omniscient</option>
                    </select>
                    <div className="flex items-center gap-2 mt-2.5 select-none cursor-pointer">
                      <input
                        type="checkbox"
                        id="dualPov"
                        checked={!!project.dualPov}
                        onChange={(e) => onUpdateProject(project.id, { dualPov: e.target.checked })}
                        className="h-4 w-4 rounded border-white/40 text-indigo-600 bg-white/50 focus:ring-indigo-500/20 cursor-pointer"
                      />
                      <label htmlFor="dualPov" className="text-xs font-medium text-slate-700 cursor-pointer">
                        Dual POV (Protagonist + Love Interest)
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-col flex-1 min-h-[140px]">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Structural Template (Optional)
                    </label>
                    <textarea
                      value={project.outlineTemplate || ''}
                      onChange={(e) => onUpdateProject(project.id, { outlineTemplate: e.target.value })}
                      placeholder="e.g., Save the Cat, Hero's Journey, Romancing the Beat... Paste your beat sheet here."
                      className="w-full flex-1 min-h-[100px] px-3 py-2 border border-white/50 bg-white/50 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-none leading-relaxed"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      {canDraft
                        ? 'If provided, the AI will map the chapters to these beats.'
                        : 'Keep your beat sheet or structural notes here for reference.'}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 pt-4 mt-3 border-t border-white/30 flex flex-col gap-2">
                  {canDraft && (
                    <button
                      type="button"
                      onClick={handleGenerateOutlineClick}
                      disabled={loading === 'outline'}
                      className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors"
                    >
                      {loading === 'outline' ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Play size={14} />
                      )}
                      {loading === 'outline'
                        ? `Generating Outline... (${formatElapsedSeconds(elapsedSeconds)})`
                        : project.outline.length > 0
                        ? 'Regenerate Outline'
                        : 'Generate Outline'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onAddManualChapter}
                    className={`w-full flex items-center justify-center gap-1.5 px-3.5 py-2 shadow-sm text-xs font-semibold rounded-lg transition-colors ${
                      canDraft
                        ? 'bg-white/60 hover:bg-white/90 border border-white/60 text-slate-800'
                        : 'bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white'
                    }`}
                  >
                    <Plus size={14} />
                    {canDraft ? 'Add Chapter Manually' : 'Add Chapter'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoryBibleModalMode('outline')}
                    className="w-full flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white/50 hover:bg-white/80 border border-white/60 text-slate-700 text-xs font-medium rounded-lg transition-colors"
                  >
                    <Upload size={13} className="text-indigo-500" />
                    Import Outline
                  </button>
                  {canDraft && loading === 'outline' && (
                    <p className="text-[11px] text-slate-500 text-center">
                      Thinking/reasoning models may take a couple of minutes to finish structured JSON.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Chapter Outline */}
            <div className="lg:col-span-8 min-h-0 bg-white/60 border border-white/60 rounded-2xl shadow-sm flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/40 bg-white/20 flex items-center justify-between shrink-0 gap-3">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Chapter Outline ({project.outline.length} {project.outline.length === 1 ? 'chapter' : 'chapters'})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStoryBibleModalMode('outline')}
                    className="flex items-center gap-1 px-2.5 py-1 bg-white/50 hover:bg-white/80 border border-white/60 text-slate-700 text-xs font-medium rounded-lg transition-colors"
                    title="Import an existing chapter outline (.md, .docx, .txt, or pasted text)"
                  >
                    <Upload size={12} className="text-indigo-500" />
                    Import Outline
                  </button>
                  {project.outline.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={onAddManualChapter}
                        className="flex items-center gap-1 px-2.5 py-1 bg-white/50 hover:bg-white/80 border border-white/60 text-slate-700 text-xs font-medium rounded-lg transition-colors"
                      >
                        <Plus size={13} />
                        Add Chapter
                      </button>
                      {canDraft && (
                        <button
                          type="button"
                          onClick={onContinueOutline}
                          disabled={loading === 'continue-outline'}
                          className="flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors"
                        >
                          {loading === 'continue-outline' ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Play size={13} />
                          )}
                          {loading === 'continue-outline'
                            ? `Generating... (${formatElapsedSeconds(elapsedSeconds)})`
                            : 'Generate More'}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {project.outline.length === 0 ? (
                <div className="flex-1 flex items-center justify-center p-8">
                  <div className="text-center max-w-sm">
                    <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-3">
                      <ListTree size={22} />
                    </div>
                    <p className="text-sm font-semibold text-slate-800 mb-1">No chapters outlined yet</p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {canDraft
                        ? 'Set your target chapters, POV, and optional beat sheet on the left, then click Generate Outline or add chapters manually.'
                        : 'Click Add Chapter on the left to start building your chapter outline.'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto p-5 custom-scrollbar">
                  <div className="border-l-2 border-white/50 ml-2.5 pl-5 space-y-4 relative">
                    {project.outline.map((o, i) => (
                      <div key={o.id || i} className="relative bg-white/40 border border-white/50 rounded-xl p-3.5 shadow-xs">
                        <div className="absolute -left-[28px] top-4 w-3 h-3 rounded-full bg-white border-2 border-indigo-400" />
                        <div className="flex justify-between items-center mb-1.5 gap-3">
                          <div className="font-semibold text-slate-900 text-sm flex items-center gap-1.5 flex-1 min-w-0">
                            <span className="shrink-0 text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md text-xs">
                              Ch {o.chapterNumber}
                            </span>
                            <input
                              className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 outline-none px-1 py-0.5 w-full truncate transition-colors"
                              value={o.title || ''}
                              placeholder="Chapter Title"
                              onChange={(e) => {
                                const newOutline = [...project.outline];
                                newOutline[i] = { ...newOutline[i], title: e.target.value };
                                onUpdateProject(project.id, { outline: newOutline });
                              }}
                            />
                          </div>
                          <div className="flex items-center gap-1.5 text-xs shrink-0">
                            <span className="text-slate-500">POV:</span>
                            <input
                              className="font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md outline-none border border-transparent focus:border-indigo-300 w-28 text-center"
                              value={o.pov || ''}
                              placeholder="Character"
                              onChange={(e) => {
                                const newOutline = [...project.outline];
                                newOutline[i] = { ...newOutline[i], pov: e.target.value };
                                onUpdateProject(project.id, { outline: newOutline });
                              }}
                            />
                          </div>
                        </div>
                        <textarea
                          className="text-sm text-slate-700 bg-transparent w-full resize-none h-20 outline-none border border-transparent hover:border-slate-200 focus:border-indigo-500/30 focus:bg-white/40 p-1.5 rounded-lg transition-all leading-relaxed"
                          value={o.summary || ''}
                          placeholder="Chapter summary..."
                          onChange={(e) => {
                            const newOutline = [...project.outline];
                            newOutline[i] = { ...newOutline[i], summary: e.target.value };
                            onUpdateProject(project.id, { outline: newOutline });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Outline Footer Bar */}
          <div className="shrink-0 pt-4 mt-3 border-t border-white/30 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => selectStepTab('cast')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white/40 hover:bg-white/70 border border-white/50 text-slate-700 text-xs font-medium rounded-lg transition-colors"
            >
              <ChevronLeft size={14} />
              Back to Cast
            </button>
            <button
              type="button"
              onClick={onProceedToDrafting}
              disabled={project.outline.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white shadow-lg shadow-indigo-200 text-xs font-semibold rounded-lg transition-colors"
            >
              Proceed to Drafting
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: BOOK SETTINGS */}
      {subTab === 'settings' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto pr-1 custom-scrollbar">
            <div className="max-w-4xl mx-auto space-y-5 pb-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Book Settings</h2>
                  <p className="text-xs text-slate-500">Changes save automatically to this novel.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab(lastStepTab)}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-white/60 hover:bg-white/90 border border-white/60 text-slate-700 text-xs font-medium rounded-lg shadow-xs transition-colors"
                >
                  <ChevronLeft size={14} />
                  Back to {lastStepLabel}
                </button>
              </div>
            {/* Voice Profile Import Banner */}
            {canDraft && (
              <div className="bg-indigo-50/50 border border-indigo-200/50 rounded-2xl p-4 shadow-sm flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">Optional: Prefill from Voice Profile Studio</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Import a Voice Profile (.md) to auto-fill Pen Name, Genre, System Prompt, Guardrails, and Sample Prose for this book. Don&apos;t have one?{' '}
                      <a
                        href="https://www.draftsuiteapp.com/voice-profile"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-indigo-600 hover:text-indigo-800 underline font-medium"
                      >
                        Create a Voice DNA Profile →
                      </a>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => voiceProfileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50 shadow-xs transition-colors shrink-0"
                  >
                    <Upload size={13} />
                    Import Voice Profile (.md)
                  </button>
                  <input
                    ref={voiceProfileInputRef}
                    type="file"
                    accept=".md,.txt,text/markdown,text/plain"
                    onChange={onImportVoiceProfile}
                    className="hidden"
                  />
                </div>
                {voiceImportNotice && (
                  <div
                    className={`text-[11px] px-3 py-2 rounded-lg flex items-center justify-between gap-2 ${
                      voiceImportNotice.type === 'success'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-red-50 text-red-700 border border-red-200'
                    }`}
                  >
                    <span>{voiceImportNotice.text}</span>
                    <button
                      type="button"
                      onClick={() => setVoiceImportNotice(null)}
                      className="opacity-70 hover:opacity-100 shrink-0"
                      aria-label="Dismiss notice"
                    >
                      <X size={12} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Book Identity */}
            <section className="bg-white/50 border border-white/60 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center">
                    <User size={14} />
                  </div>
                  <h3 className="font-semibold text-slate-900 text-sm">Book Identity</h3>
                </div>
                {project.seriesId && (
                  <span className="text-xs px-2.5 py-0.5 bg-indigo-100 text-indigo-700 rounded-full font-medium">
                    Part of a Series
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pen Name (Optional override)</label>
                  <input
                    type="text"
                    value={project.penName || ''}
                    onChange={(e) => onUpdateProject(project.id, { penName: e.target.value })}
                    placeholder={project.seriesId ? 'Inheriting from series...' : 'e.g. J.K. Rowling'}
                    className="w-full text-sm p-2.5 border border-white/50 rounded-lg bg-white/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Genre</label>
                  <input
                    type="text"
                    value={project.genre || ''}
                    onChange={(e) => onUpdateProject(project.id, { genre: e.target.value })}
                    placeholder="e.g. Cowboy Romance, Sci-Fi, Thriller"
                    className="w-full text-sm p-2.5 border border-white/50 rounded-lg bg-white/40 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              </div>
            </section>

            {/* AI Prompt, Guardrails & Sample Prose Overrides */}
            {canDraft && (
              <section className="bg-white/50 border border-white/60 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-purple-50 text-purple-600 flex items-center justify-center">
                    <SlidersHorizontal size={14} />
                  </div>
                  <h3 className="font-semibold text-slate-900 text-sm">AI Prompt &amp; Guardrails Overrides</h3>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">System Prompt Override</label>
                  <textarea
                    value={project.systemPrompt || ''}
                    onChange={(e) => onUpdateProject(project.id, { systemPrompt: e.target.value })}
                    placeholder={
                      project.seriesId
                        ? 'Inheriting from series...'
                        : 'Optional: Provide a custom system prompt to override the global defaults for this book.'
                    }
                    className="w-full text-sm p-2.5 border border-white/50 rounded-lg bg-white/40 min-h-[80px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-0.5">
                      Writing Guardrails Overrides (Optional)
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Leave blank to inherit from Settings → Writing Guardrails. Setting any field here overrides that guardrail for this book only.
                    </p>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Craft Rules Override</label>
                    <textarea
                      value={project.craftRules || ''}
                      onChange={(e) => onUpdateProject(project.id, { craftRules: e.target.value })}
                      placeholder="Inheriting Craft Rules from Settings..."
                      className="w-full text-xs font-mono p-2.5 border border-white/50 rounded-lg bg-white/40 min-h-[68px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Banned Words / Anti-Slop Override
                    </label>
                    <textarea
                      value={project.antiSlop || ''}
                      onChange={(e) => onUpdateProject(project.id, { antiSlop: e.target.value })}
                      placeholder="Inheriting Banned Words from Settings..."
                      className="w-full text-xs font-mono p-2.5 border border-white/50 rounded-lg bg-white/40 min-h-[68px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">Anti-Patterns Override</label>
                    <textarea
                      value={project.antiPatterns || ''}
                      onChange={(e) => onUpdateProject(project.id, { antiPatterns: e.target.value })}
                      placeholder="Inheriting Anti-Patterns from Settings..."
                      className="w-full text-xs font-mono p-2.5 border border-white/50 rounded-lg bg-white/40 min-h-[68px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sample Prose (Style Reference)</label>
                  <p className="text-[11px] text-slate-500 mb-2">
                    Paste a paragraph or scene of your own writing. The drafting engine will use this as a reference to match your voice, pacing, and style.
                  </p>
                  <textarea
                    value={project.sampleProse || ''}
                    onChange={(e) => onUpdateProject(project.id, { sampleProse: e.target.value })}
                    placeholder={
                      globalSampleProse.trim()
                        ? 'Inheriting Sample Prose from Settings (paste here to override for this book)...'
                        : 'Paste your sample prose style reference here...'
                    }
                    className="w-full text-sm p-2.5 border border-white/50 rounded-lg bg-white/40 min-h-[120px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              </section>
            )}

            {/* Story Memory (Auto-managed, collapsed by default) */}
            <section className="bg-white/40 border border-white/50 rounded-2xl shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setIsStoryMemoryExpanded(!isStoryMemoryExpanded)}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/20 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                  <div className="w-6 h-6 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <FileText size={14} />
                  </div>
                  <h3 className="font-semibold text-slate-900 text-sm">Story Memory</h3>
                  {canDraft && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                      Auto-updated
                    </span>
                  )}
                  <span className="text-xs text-slate-500">
                    {storyMemoryWordCount > 0
                      ? `· ${storyMemoryWordCount.toLocaleString()} words tracked`
                      : canDraft
                      ? '· Populates automatically as you draft chapters'
                      : '· Optional continuity notes'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 shrink-0">
                  <span>{isStoryMemoryExpanded ? 'Hide' : 'Inspect'}</span>
                  {isStoryMemoryExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </div>
              </button>

              {isStoryMemoryExpanded && (
                <div className="px-5 pb-5 pt-2 border-t border-white/40 space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-500">
                      {canDraft
                        ? 'Updated automatically after each drafted chapter so the AI remembers established facts. You do not need to fill this in manually — edit only if you need to fix a continuity detail.'
                        : 'Track established plot points, reveals, and continuity details across chapters.'}
                    </p>
                    {storyMemoryWordCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateProject(project.id, { storySoFar: '' })}
                        className="text-[11px] font-medium text-slate-500 hover:text-red-600 shrink-0 transition-colors"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <textarea
                    value={project.storySoFar || ''}
                    onChange={(e) => onUpdateProject(project.id, { storySoFar: e.target.value })}
                    placeholder={
                      canDraft
                        ? 'No facts logged yet — this fills in automatically once you draft Chapter 1.'
                        : 'e.g., Wren drives a Subaru. Wyatt fought with his dad...'
                    }
                    className="w-full text-sm p-2.5 border border-white/50 rounded-lg bg-white/40 min-h-[110px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}
            </section>
            </div>
          </div>
        </div>
      )}

      {storyBibleModalMode && (
        <ImportStoryBibleModal
          project={project}
          initialMode={storyBibleModalMode}
          canDraft={canDraft}
          onParseWithAI={onParseStoryBibleWithAI}
          onApplyImport={(updates, importedLabels) => {
            onUpdateProject(project.id, updates);
            setCodexNotice({
              type: 'success',
              text: `Imported into Foundation: ${importedLabels.join(', ')}.`,
            });
          }}
          onClose={() => setStoryBibleModalMode(null)}
        />
      )}
    </div>
  );
}
