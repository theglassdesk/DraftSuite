'use client';
 
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useStore } from '@/lib/store';
import { useAICapabilities } from '@/hooks/useAICapabilities';
import { generateSynopsis, generateCharacters, generateOutline, continueOutline, generateChapter, generateChapterBeats, generateTitle, generateInlineEdit, generateStorySoFarUpdate } from '@/lib/inference';
import { parseVoiceProfileMarkdown } from '@/lib/voiceProfileParser';
import { useElapsedTimer, formatElapsedSeconds } from '@/hooks/useElapsedTimer';
import { Loader2, Play, Check, ChevronRight, ChevronDown, FileText, Users, ListTree, BookOpen, PenTool, Wand2, Download, Plus, Trash2, MessageSquare, Layers, User, X, Library, Upload, BarChart3 } from 'lucide-react';
import { EditingTab } from './EditingTab';
import { NonAIEditingTab } from './NonAIEditingTab';
import { ImportManuscriptModal } from './ImportManuscriptModal';
 
export function Workspace({ isSidebarCollapsed = false }: { isSidebarCollapsed?: boolean } = {}) {
  const { state, getCurrentProject, updateProject } = useStore();
  const { canDraft, canEdit } = useAICapabilities();
  const project = getCurrentProject();
  const [loading, setLoading] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<'foundation' | 'drafting' | 'editing'>(project?.lastActiveTab || 'foundation');
  const [selectedChapter, setSelectedChapterState] = useState<number | null>(project?.lastSelectedChapter || null);
  const [error, setError] = useState<string | null>(null);
  const [expandedChars, setExpandedChars] = useState<Record<string, boolean>>({});
  const [isSettingsExpanded, setIsSettingsExpanded] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [voiceImportNotice, setVoiceImportNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const voiceProfileInputRef = useRef<HTMLInputElement>(null);
 
  // Inline editing state
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number; text: string } | null>(null);
  const [inlineInstruction, setInlineInstruction] = useState('');
  const [isInlineEditing, setIsInlineEditing] = useState(false);
  const [pendingRevision, setPendingRevision] = useState<{ start: number; end: number; newText: string } | null>(null);

  // 2-step drafting state
  const [showBeatModal, setShowBeatModal] = useState(false);
  const [beatDraftingChapter, setBeatDraftingChapter] = useState<number | null>(null);
  const [beatsLoading, setBeatsLoading] = useState(false);
  const [generatedBeats, setGeneratedBeats] = useState("");
  const [beatsError, setBeatsError] = useState<string | null>(null);

  // Streaming & elapsed timer state
  const [streamingSynopsis, setStreamingSynopsis] = useState<string | null>(null);
  const [streamingChapter, setStreamingChapter] = useState<{ chapNum: number; content: string } | null>(null);
  const elapsedSeconds = useElapsedTimer(loading !== null || beatsLoading);

  // Download menu dropdown states
  const [showDownloadDraftMenu, setShowDownloadDraftMenu] = useState(false);
  const [showDownloadChapterMenu, setShowDownloadChapterMenu] = useState(false);

  const contentRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  // Sync scroll between textarea and backdrop
  const handleTextareaScroll = () => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
      backdropRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  const setSelectedChapter = useCallback((chapterNum: number | null) => {
    setSelectedChapterState(chapterNum);
    if (project) updateProject(project.id, { lastSelectedChapter: chapterNum });
  }, [project, updateProject]);

  // Scroll main view back to top on tab changes
  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  // Auto-select first chapter when entering drafting mode if none selected yet
  useEffect(() => {
    if (activeTab === 'drafting' && !selectedChapter && project?.outline && project.outline.length > 0) {
      const timer = setTimeout(() => {
        setSelectedChapter(project.outline[0].chapterNumber);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [activeTab, project?.outline, selectedChapter, setSelectedChapter]);

  const toggleCharExpand = (charId: string) => {
    setExpandedChars(prev => ({
      ...prev,
      [charId]: !prev[charId]
    }));
  };

  // Setters that also update the project store so state is remembered
  const setActiveTab = (tab: 'foundation' | 'drafting' | 'editing') => {
    setActiveTabState(tab);
    if (project) updateProject(project.id, { lastActiveTab: tab });
  };

  if (!project) {
    return (
      <div className="flex-1 flex flex-col h-full bg-transparent">
        {/* Workspace Header */}
        <div className={`h-14 border-b border-white/20 flex items-center px-6 shrink-0 bg-white/20 z-30 w-full ${isSidebarCollapsed ? 'pl-14' : 'pl-6'} transition-[padding] duration-300`}>
          <span className="text-sm font-medium text-slate-500/80">DraftSuite Workspace</span>
        </div>
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="text-center max-w-sm">
            <BookOpen className="mx-auto h-12 w-12 text-slate-400 mb-4 opacity-50" />
            <h2 className="text-xl font-medium text-slate-900">No novel selected</h2>
            <p className="text-sm text-slate-600 mt-2">Select a project from the sidebar or create a new one to begin writing.</p>
          </div>
        </div>
      </div>
    );
  }

  const series = project.seriesId ? state.series.find(s => s.id === project.seriesId) : undefined;
  const effectiveSystemPrompt = project.systemPrompt?.trim() ? project.systemPrompt : (series?.systemPrompt?.trim() ? series.systemPrompt : state.settings.systemPrompt);
  const effectiveGuardrails = {
    craft: project.craftRules?.trim() ? project.craftRules : state.settings.craftRules,
    antiSlop: project.antiSlop?.trim() ? project.antiSlop : state.settings.antiSlop,
    antiPatterns: project.antiPatterns?.trim() ? project.antiPatterns : state.settings.antiPatterns,
  };
  const effectiveSampleProse = project.sampleProse?.trim() ? project.sampleProse : (state.settings.sampleProse || '');
  const effectivePenName = project.penName || series?.penName;
  const seriesContext = series ? { premise: series.premise, penName: effectivePenName, previousBooksSummary: project.previousBooksSummary } : { penName: effectivePenName, previousBooksSummary: project.previousBooksSummary };
  const draftingApiKey = state.settings.apiKeys?.[state.settings.draftingProvider as keyof typeof state.settings.apiKeys] || '';

  const handleImportBookVoiceProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !project) return;

    try {
      const text = await file.text();
      const parsed = parseVoiceProfileMarkdown(text);
      const updates: Partial<typeof project> = {};
      const filledFields: string[] = [];

      if (parsed.penName) { updates.penName = parsed.penName; filledFields.push('Pen Name'); }
      if (parsed.genre) { updates.genre = parsed.genre; filledFields.push('Genre'); }
      if (parsed.systemPrompt) { updates.systemPrompt = parsed.systemPrompt; filledFields.push('System Prompt'); }
      if (parsed.craftRules) { updates.craftRules = parsed.craftRules; filledFields.push('Craft Rules'); }
      if (parsed.antiSlop) { updates.antiSlop = parsed.antiSlop; filledFields.push('Banned Words'); }
      if (parsed.antiPatterns) { updates.antiPatterns = parsed.antiPatterns; filledFields.push('Anti-Patterns'); }
      if (parsed.sampleProse) { updates.sampleProse = parsed.sampleProse; filledFields.push('Sample Prose'); }

      if (filledFields.length === 0) {
        setVoiceImportNotice({
          type: 'error',
          text: 'No recognized Voice Profile sections were found in that file.'
        });
        return;
      }

      updateProject(project.id, updates);
      setVoiceImportNotice({
        type: 'success',
        text: `Imported ${parsed.penName ? `${parsed.penName}'s ` : ''}Voice Profile — filled ${filledFields.join(', ')}.`
      });
    } catch (err: any) {
      setVoiceImportNotice({
        type: 'error',
        text: err?.message || 'Failed to read Voice Profile file.'
      });
    }
  };

  const handleGenerateSynopsis = async () => {
    setLoading('synopsis');
    setError(null);
    setStreamingSynopsis('');
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const result = await generateSynopsis(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        project.title,
        project.premise,
        state.settings.draftingProvider,
        seriesContext,
        draftingApiKey,
        (_delta, fullText) => setStreamingSynopsis(fullText),
        effectiveGuardrails
      );
      updateProject(project.id, { synopsis: result });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStreamingSynopsis(null);
      setLoading(null);
    }
  };

  const handleGenerateCharacters = async () => {
    setLoading('characters');
    setError(null);
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const result = await generateCharacters(endpointURL, state.settings.draftingModel, effectiveSystemPrompt, project.synopsis, state.settings.draftingProvider, seriesContext, false, draftingApiKey, effectiveGuardrails);
      const charactersWithIds = result.map((c: any) => ({
        id: c.id || crypto.randomUUID(),
        name: c.name || '',
        role: c.role || '',
        description: c.description || '',
        identity: c.identity || '',
        physicalDescription: c.physicalDescription || '',
        distinctFeatures: c.distinctFeatures || '',
        coreValues: c.coreValues || '',
        flaws: c.flaws || '',
        fears: c.fears || '',
        want: c.want || '',
        need: c.need || '',
        lie: c.lie || '',
      }));
      updateProject(project.id, { characters: charactersWithIds });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleGenerateCharactersFromBible = async () => {
    if (!series || !series.premise) return;
    setLoading('characters');
    setError(null);
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const result = await generateCharacters(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        series.premise,
        state.settings.draftingProvider,
        seriesContext,
        true,
        draftingApiKey,
        effectiveGuardrails
      );
      const charactersWithIds = result.map((c: any) => ({
        id: c.id || crypto.randomUUID(),
        name: c.name || '',
        role: c.role || '',
        description: c.description || '',
        identity: c.identity || '',
        physicalDescription: c.physicalDescription || '',
        distinctFeatures: c.distinctFeatures || '',
        coreValues: c.coreValues || '',
        flaws: c.flaws || '',
        fears: c.fears || '',
        want: c.want || '',
        need: c.need || '',
        lie: c.lie || '',
      }));
      updateProject(project.id, { characters: charactersWithIds });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleGenerateOutline = async () => {
    setLoading('outline');
    setError(null);
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const result = await generateOutline(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        project.synopsis,
        project.characters,
        project.targetChapterCount || 10,
        project.outlineTemplate || '',
        state.settings.draftingProvider,
        project.povType || 'Third Person Limited',
        project.dualPov,
        seriesContext,
        draftingApiKey,
        effectiveGuardrails
      );

      // Initialize chapter data based on outline
      const newChapters = result.map((c: any) => ({
        id: crypto.randomUUID(),
        chapterNumber: c.chapterNumber,
        content: '',
        status: 'pending'
      }));

      updateProject(project.id, { outline: result, chapters: newChapters });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleContinueOutline = async () => {
    setLoading('continue-outline');
    setError(null);
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const newOutlineData = await continueOutline(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        project.synopsis,
        project.characters,
        project.outline,
        project.outlineTemplate || '',
        state.settings.draftingProvider,
        project.povType || 'Third Person Limited',
        project.dualPov,
        seriesContext,
        draftingApiKey,
        effectiveGuardrails
      );

      const combinedOutline = [...project.outline, ...newOutlineData];

      // Initialize chapter data based on new outline items
      const newChapters = newOutlineData.map((c: any) => ({
        id: crypto.randomUUID(),
        chapterNumber: c.chapterNumber,
        content: '',
        status: 'pending'
      }));

      updateProject(project.id, {
        outline: combinedOutline,
        chapters: [...project.chapters, ...newChapters]
      });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleAddManualChapter = () => {
    const nextChapterNumber = project.outline.length > 0
      ? Math.max(...project.outline.map(o => o.chapterNumber)) + 1
      : 1;
    const newOutlineItem = {
      id: crypto.randomUUID(),
      chapterNumber: nextChapterNumber,
      title: '',
      summary: '',
      pov: ''
    };
    const newChapter = {
      id: crypto.randomUUID(),
      chapterNumber: nextChapterNumber,
      content: '',
      status: 'pending' as const
    };
    updateProject(project.id, {
      outline: [...project.outline, newOutlineItem],
      chapters: [...project.chapters, newChapter]
    });
    if (activeTab === 'drafting') {
      setSelectedChapter(nextChapterNumber);
    }
  };

  const handleGenerateBeats = async (chapNum: number) => {
    setBeatDraftingChapter(chapNum);
    setShowBeatModal(true);
    setBeatsLoading(true);
    setGeneratedBeats("");
    setBeatsError(null);

    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const guardrails = effectiveGuardrails;

      let previousChapterData = undefined;
      if (chapNum > 1) {
        const prevOutline = project.outline.find(o => o.chapterNumber === chapNum - 1);
        const prevChapter = project.chapters.find(c => c.chapterNumber === chapNum - 1);
        previousChapterData = {
          title: prevOutline?.title,
          summary: prevOutline?.summary,
          content: prevChapter?.content
        };
      }

      const result = await generateChapterBeats(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        project.synopsis,
        project.outline,
        chapNum,
        state.settings.draftingProvider,
        guardrails,
        project.povType || 'Third Person Limited',
        project.characters,
        previousChapterData,
        seriesContext,
        project.storySoFar,
        effectiveSampleProse,
        project.reservedLocations,
        draftingApiKey,
        (_delta, fullText) => setGeneratedBeats(fullText)
      );

      setGeneratedBeats(result);
    } catch (e: any) {
      setBeatsError(e.message);
    } finally {
      setBeatsLoading(false);
    }
  };

  const handleGenerateChapter = async (chapNum: number, approvedBeats?: string) => {
    setLoading(`chapter-${chapNum}`);
    setError(null);
    setStreamingChapter({ chapNum, content: '' });
    updateProject(project.id, {
      chapters: project.chapters.map(c => c.chapterNumber === chapNum ? { ...c, status: 'generating' } : c)
    });

    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const guardrails = effectiveGuardrails;
      const currentChapter = project.chapters.find(c => c.chapterNumber === chapNum);
      // We explicitly pass undefined for existingContent so the model generates a fresh chapter 
      // instead of attempting to rewrite the existing one.
      const existingContent = undefined;

      let previousChapterData = undefined;
      if (chapNum > 1) {
        const prevOutline = project.outline.find(o => o.chapterNumber === chapNum - 1);
        const prevChapter = project.chapters.find(c => c.chapterNumber === chapNum - 1);
        previousChapterData = {
          title: prevOutline?.title,
          summary: prevOutline?.summary,
          content: prevChapter?.content
        };
      }

      const result = await generateChapter(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        project.synopsis,
        project.outline,
        chapNum,
        state.settings.draftingProvider,
        guardrails,
        existingContent,
        project.povType || 'Third Person Limited',
        project.characters,
        previousChapterData,
        seriesContext,
        project.storySoFar,
        effectiveSampleProse,
        project.reservedLocations,
        approvedBeats,
        undefined,
        undefined,
        draftingApiKey,
        (_delta, fullText) => setStreamingChapter({ chapNum, content: fullText })
      );

      // Automatically update the Story So Far
      let newStorySoFar = project.storySoFar || '';
      try {
        newStorySoFar = await generateStorySoFarUpdate(
          endpointURL,
          state.settings.draftingModel,
          effectiveSystemPrompt,
          project.storySoFar || '',
          result,
          state.settings.draftingProvider,
          seriesContext,
          draftingApiKey
        );
      } catch (err) {
        console.error("Failed to update story so far:", err);
      }

      updateProject(project.id, {
        storySoFar: newStorySoFar,
        chapters: project.chapters.map(c => c.chapterNumber === chapNum ? { ...c, content: result, status: 'drafted' } : c)
      });
    } catch (e: any) {
      setError(e.message);
      updateProject(project.id, {
        chapters: project.chapters.map(c => c.chapterNumber === chapNum ? { ...c, status: 'pending' } : c)
      });
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleGenerateTitle = async () => {
    setLoading('title');
    setError(null);
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';
      const result = await generateTitle(endpointURL, state.settings.draftingModel, effectiveSystemPrompt, project.synopsis, state.settings.draftingProvider, seriesContext, draftingApiKey, effectiveGuardrails);
      updateProject(project.id, { title: result });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleInlineEdit = async () => {
    if (!selectionRange || !inlineInstruction || !selectedChapter) return;
    setIsInlineEditing(true);
    setError(null);
    try {
      const endpointURL = state.settings.draftingProvider === 'local' ? state.settings.apiUrl : '/api';

      const previousChapters = project.chapters
        .filter(c => c.chapterNumber < selectedChapter && c.content && c.content.trim() !== '')
        .map(c => {
          const outDef = project.outline.find(o => o.chapterNumber === c.chapterNumber);
          return {
            chapterNumber: c.chapterNumber,
            title: outDef?.title || '',
            summary: outDef?.summary || '',
            content: c.content
          };
        });

      const currentChapter = project.chapters.find(c => c.chapterNumber === selectedChapter);

      const result = await generateInlineEdit(
        endpointURL,
        state.settings.draftingModel,
        effectiveSystemPrompt,
        selectionRange.text,
        inlineInstruction,
        currentChapter?.content || '',
        previousChapters,
        project.synopsis,
        project.characters,
        state.settings.draftingProvider,
        seriesContext,
        project.storySoFar,
        draftingApiKey,
        effectiveGuardrails,
        effectiveSampleProse
      );

      setPendingRevision({
        start: selectionRange.start,
        end: selectionRange.end,
        newText: result
      });
      setIsInlineEditing(false);
    } catch (e: any) {
      setError(e.message);
      setIsInlineEditing(false);
    }
  };

  const acceptRevision = () => {
    if (!pendingRevision || !selectedChapter) return;
    const currentChapter = project.chapters.find(c => c.chapterNumber === selectedChapter);
    if (!currentChapter || !currentChapter.content) return;

    const newContent = currentChapter.content.substring(0, pendingRevision.start) +
      pendingRevision.newText +
      currentChapter.content.substring(pendingRevision.end);

    updateProject(project.id, {
      chapters: project.chapters.map(c => c.chapterNumber === selectedChapter ? { ...c, content: newContent, status: c.status === 'pending' ? 'drafted' : c.status } : c)
    });
    setPendingRevision(null);
    setSelectionRange(null);
    setInlineInstruction('');
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadManuscript = (format: 'md' | 'doc' | 'txt') => {
    const title = project.title || 'novel-draft';
    const sortedChapters = [...project.chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);

    if (format === 'md') {
      let content = `# ${project.title}\n\n`;
      for (const c of sortedChapters) {
        const outlineInfo = project.outline.find(o => o.chapterNumber === c.chapterNumber);
        content += `## Chapter ${c.chapterNumber}: ${outlineInfo?.title || ''}\n\n`;
        content += `${c.content}\n\n`;
      }
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      triggerBlobDownload(blob, `${title}.md`);
    } else if (format === 'txt') {
      let content = `${title.toUpperCase()}\n\n${'='.repeat(40)}\n\n`;
      for (const c of sortedChapters) {
        const outlineInfo = project.outline.find(o => o.chapterNumber === c.chapterNumber);
        content += `CHAPTER ${c.chapterNumber}: ${(outlineInfo?.title || '').toUpperCase()}\n\n`;
        content += `${c.content}\n\n\n`;
      }
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      triggerBlobDownload(blob, `${title}.txt`);
    } else if (format === 'doc') {
      let chaptersHtml = '';
      for (const c of sortedChapters) {
        const outlineInfo = project.outline.find(o => o.chapterNumber === c.chapterNumber);
        const formattedText = (c.content || '')
          .split(/\r?\n\r?\n/)
          .filter(p => p.trim())
          .map(p => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
          .join('\n');

        chaptersHtml += `<h2 style="page-break-before: always; font-size: 16pt; font-family: 'Georgia', serif; font-weight: bold; margin-top: 24pt; margin-bottom: 12pt;">Chapter ${c.chapterNumber}: ${outlineInfo?.title || ''}</h2>\n${formattedText}\n\n`;
      }

      const docHtml = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset='utf-8'>
<title>${title}</title>
<style>
  body { font-family: 'Georgia', 'Times New Roman', serif; font-size: 12pt; line-height: 1.6; margin: 1in; color: #111; }
  h1 { font-size: 26pt; font-family: 'Georgia', serif; font-weight: bold; text-align: center; margin-top: 36pt; margin-bottom: 36pt; }
  h2 { font-size: 16pt; font-family: 'Georgia', serif; font-weight: bold; margin-top: 24pt; margin-bottom: 12pt; page-break-before: always; }
  p { margin-bottom: 12pt; text-indent: 0.25in; line-height: 1.6; }
</style>
</head>
<body>
<h1>${title}</h1>
${chaptersHtml}
</body>
</html>`;

      const blob = new Blob([docHtml], { type: 'application/msword;charset=utf-8' });
      triggerBlobDownload(blob, `${title}.doc`);
    }
  };

  const downloadChapter = (chapNum: number, title: string, content: string, format: 'md' | 'doc' | 'txt') => {
    const cleanTitle = title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const baseName = `Chapter_${chapNum}_${cleanTitle}`;

    if (format === 'md') {
      const mdContent = `## Chapter ${chapNum}: ${title}\n\n${content}`;
      const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
      triggerBlobDownload(blob, `${baseName}.md`);
    } else if (format === 'txt') {
      const txtContent = `CHAPTER ${chapNum}: ${title.toUpperCase()}\n\n${content}`;
      const blob = new Blob([txtContent], { type: 'text/plain;charset=utf-8' });
      triggerBlobDownload(blob, `${baseName}.txt`);
    } else if (format === 'doc') {
      const formattedText = (content || '')
        .split(/\r?\n\r?\n/)
        .filter(p => p.trim())
        .map(p => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
        .join('\n');

      const docHtml = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset='utf-8'>
<title>Chapter ${chapNum}: ${title}</title>
<style>
  body { font-family: 'Georgia', 'Times New Roman', serif; font-size: 12pt; line-height: 1.6; margin: 1in; color: #111; }
  h2 { font-size: 18pt; font-family: 'Georgia', serif; font-weight: bold; margin-bottom: 16pt; }
  p { margin-bottom: 12pt; text-indent: 0.25in; line-height: 1.6; }
</style>
</head>
<body>
<h2>Chapter ${chapNum}: ${title}</h2>
${formattedText}
</body>
</html>`;

      const blob = new Blob([docHtml], { type: 'application/msword;charset=utf-8' });
      triggerBlobDownload(blob, `${baseName}.doc`);
    }
  };

  const hasChapters = project.chapters.length > 0;

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent relative overflow-hidden">
      {/* Header */}
      <div className={`h-14 border-b border-white/20 flex items-center justify-between px-6 shrink-0 bg-white/20 z-30 w-full ${isSidebarCollapsed ? 'pl-14' : 'pl-6'} transition-[padding] duration-300`}>
        <div className="flex-1 flex max-w-lg items-center relative group app-no-drag">
          <input
            type="text"
            value={project.title}
            onChange={e => updateProject(project.id, { title: e.target.value })}
            className="text-lg font-medium text-slate-900 focus:outline-none placeholder-slate-400 bg-transparent w-full truncate app-no-drag"
            placeholder="Novel Title"
          />
          {canDraft && (
            <button
              onClick={handleGenerateTitle}
              disabled={loading === 'title' || !project.synopsis}
              className={`ml-2 p-1.5 shrink-0 rounded transition-colors app-no-drag ${!project.synopsis || loading === 'title'
                ? 'text-slate-400 cursor-not-allowed opacity-40'
                : 'text-indigo-500 hover:bg-white/40 hover:text-indigo-600'
                }`}
              title={!project.synopsis ? "Generate synopsis first to suggest title" : "Suggest Title"}
            >
              {loading === 'title' ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 app-no-drag">
          <button
            onClick={() => setShowImportModal(true)}
            className="flex items-center gap-2 px-3 py-1.5 bg-white/40 border border-white/60 hover:bg-white/60 text-slate-800 text-xs font-medium rounded-lg transition-colors shadow-sm app-no-drag"
            title="Import Manuscript (.md) into this book or series"
          >
            <Upload size={14} className="text-indigo-600" /> Import Manuscript
          </button>
          {hasChapters && (
            <div className="relative app-no-drag">
              <button
                onClick={() => setShowDownloadDraftMenu(!showDownloadDraftMenu)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg transition-colors shadow-sm app-no-drag"
                title="Download Full Manuscript (.md, .doc, .txt)"
              >
                <Download size={14} />
                <span>Download Manuscript</span>
                <ChevronDown size={12} className={`transition-transform ${showDownloadDraftMenu ? 'rotate-180' : ''}`} />
              </button>

              {showDownloadDraftMenu && (
                <div
                  className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 app-no-drag"
                  onMouseLeave={() => setShowDownloadDraftMenu(false)}
                >
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1">
                    Select Format
                  </div>
                  <button
                    onClick={() => {
                      downloadManuscript('md');
                      setShowDownloadDraftMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between transition-colors app-no-drag"
                  >
                    <span className="font-medium">Markdown (.md)</span>
                    <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded">.md</span>
                  </button>
                  <button
                    onClick={() => {
                      downloadManuscript('doc');
                      setShowDownloadDraftMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between transition-colors app-no-drag"
                  >
                    <span className="font-medium">Word Document (.doc)</span>
                    <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded">.doc</span>
                  </button>
                  <button
                    onClick={() => {
                      downloadManuscript('txt');
                      setShowDownloadDraftMenu(false);
                    }}
                    className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between transition-colors app-no-drag"
                  >
                    <span className="font-medium">Plain Text (.txt)</span>
                    <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded">.txt</span>
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="flex items-center gap-1 bg-white/20 p-1 rounded-lg border border-white/20 app-no-drag">
            <button
              onClick={() => setActiveTab('foundation')}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-all app-no-drag ${activeTab === 'foundation' ? 'bg-white/60 shadow-sm text-slate-900' : 'text-slate-600 hover:text-slate-900 hover:bg-white/20'}`}
            >
              <Layers size={14} /> Foundation
            </button>
            <button
              onClick={() => setActiveTab('drafting')}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-all app-no-drag ${activeTab === 'drafting' ? 'bg-white/60 shadow-sm text-slate-900' : 'text-slate-600 hover:text-slate-900 hover:bg-white/20'}`}
            >
              <PenTool size={14} /> Drafting
            </button>
            <button
              onClick={() => setActiveTab('editing')}
              className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-all app-no-drag ${activeTab === 'editing' ? 'bg-white/60 shadow-sm text-slate-900' : 'text-slate-600 hover:text-slate-900 hover:bg-white/20'}`}
            >
              {canEdit ? (
                <>
                  <Wand2 size={14} /> Editing
                </>
              ) : (
                <>
                  <BarChart3 size={14} /> Revision &amp; Stats
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-100 text-red-600 text-sm rounded-md">
          {error}
        </div>
      )}

      {/* Main Content Area */}
      <div
        ref={contentRef}
        className={`flex-1 min-h-0 flex flex-col ${
          activeTab === 'foundation'
            ? 'overflow-y-auto px-6 py-8'
            : 'overflow-hidden p-6'
        }`}
      >

        {activeTab === 'foundation' && (
          <div className="w-full max-w-3xl mx-auto space-y-12 pb-12">

            {/* Book Settings (Pen Name & Prompt) */}
            <section className="bg-white/40 rounded-xl border border-white/50 shadow-sm transition-all duration-300">
              <button
                onClick={() => setIsSettingsExpanded(!isSettingsExpanded)}
                className="w-full flex items-center justify-between p-4 focus:outline-none text-left"
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded bg-slate-100 text-slate-500 flex items-center justify-center">
                    <User size={14} />
                  </div>
                  <h3 className="font-medium text-slate-900 text-sm">Book Settings</h3>
                  {project.seriesId && (
                    <span className="ml-2 text-xs px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded-full font-medium">
                      Part of a Series
                    </span>
                  )}
                </div>
                <div className="text-slate-400 hover:text-slate-600 transition-colors">
                  {isSettingsExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </div>
              </button>

              {isSettingsExpanded && (
                <div className="px-4 pb-4 pt-2 border-t border-slate-200/30 grid grid-cols-1 md:grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-1 duration-200">
                  {canDraft && (
                    <div className="md:col-span-2 flex flex-col gap-2 bg-indigo-50/50 border border-indigo-200/50 rounded-lg p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-800">Optional: Prefill from Voice Profile Studio</p>
                          <p className="text-[10px] text-slate-500">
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
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-white border border-indigo-200 rounded-md hover:bg-indigo-50 shadow-xs transition-colors shrink-0"
                        >
                          <Upload size={13} />
                          Import Voice Profile (.md)
                        </button>
                        <input
                          ref={voiceProfileInputRef}
                          type="file"
                          accept=".md,.txt,text/markdown,text/plain"
                          onChange={handleImportBookVoiceProfile}
                          className="hidden"
                        />
                      </div>
                      {voiceImportNotice && (
                        <div className={`text-[11px] px-2.5 py-1.5 rounded-md flex items-center justify-between gap-2 ${
                          voiceImportNotice.type === 'success'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}>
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
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Pen Name (Optional override)</label>
                    <input
                      type="text"
                      value={project.penName || ''}
                      onChange={e => updateProject(project.id, { penName: e.target.value })}
                      placeholder={project.seriesId ? "Inheriting from series..." : "e.g. J.K. Rowling"}
                      className="w-full text-sm p-2 border border-white/40 rounded-lg bg-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Genre</label>
                    <input
                      type="text"
                      value={project.genre || ''}
                      onChange={e => updateProject(project.id, { genre: e.target.value })}
                      placeholder="e.g. Cowboy Romance, Sci-Fi, Thriller"
                      className="w-full text-sm p-2 border border-white/40 rounded-lg bg-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                  {canDraft && (
                    <>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">System Prompt Override</label>
                        <textarea
                          value={project.systemPrompt || ''}
                          onChange={e => updateProject(project.id, { systemPrompt: e.target.value })}
                          placeholder={project.seriesId ? "Inheriting from series..." : "Optional: Provide a custom system prompt to override the global defaults for this book."}
                          className="w-full text-sm p-2 border border-white/40 rounded-lg bg-white/30 min-h-[80px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                        />
                      </div>
                      <div className="md:col-span-2 space-y-3 pt-1">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-0.5">Writing Guardrails Overrides (Optional)</label>
                          <p className="text-[10px] text-slate-500">Leave blank to inherit from Settings → Writing Guardrails. Setting any field here overrides that guardrail for this book only.</p>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Craft Rules Override</label>
                          <textarea
                            value={project.craftRules || ''}
                            onChange={e => updateProject(project.id, { craftRules: e.target.value })}
                            placeholder="Inheriting Craft Rules from Settings..."
                            className="w-full text-xs font-mono p-2 border border-white/40 rounded-lg bg-white/30 min-h-[64px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Banned Words / Anti-Slop Override</label>
                          <textarea
                            value={project.antiSlop || ''}
                            onChange={e => updateProject(project.id, { antiSlop: e.target.value })}
                            placeholder="Inheriting Banned Words from Settings..."
                            className="w-full text-xs font-mono p-2 border border-white/40 rounded-lg bg-white/30 min-h-[64px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Anti-Patterns Override</label>
                          <textarea
                            value={project.antiPatterns || ''}
                            onChange={e => updateProject(project.id, { antiPatterns: e.target.value })}
                            placeholder="Inheriting Anti-Patterns from Settings..."
                            className="w-full text-xs font-mono p-2 border border-white/40 rounded-lg bg-white/30 min-h-[64px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </div>
                      </div>
                    </>
                  )}
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Story So Far / Established Facts</label>
                    <p className="text-[10px] text-slate-500 mb-2">
                      {canDraft
                        ? 'Track what the reader already knows to prevent the AI from repeating reveals or re-introducing characters in later chapters.'
                        : 'Track established plot points, reveals, and continuity details across chapters.'}
                    </p>
                    <textarea
                      value={project.storySoFar || ''}
                      onChange={e => updateProject(project.id, { storySoFar: e.target.value })}
                      placeholder="e.g., Wren drives a Subaru. Wyatt fought with his dad. Caleb's face was shown on TV..."
                      className="w-full text-sm p-2 border border-white/40 rounded-lg bg-white/30 min-h-[100px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Reserved Locations / Objects</label>
                    <p className="text-[10px] text-slate-500 mb-2">
                      {canDraft
                        ? 'List specific locations or objects that are reserved for future chapters. The drafting engine will avoid having characters reach or interact with them yet.'
                        : 'List locations or objects you plan to save for later chapters.'}
                    </p>
                    <textarea
                      value={project.reservedLocations || ''}
                      onChange={e => updateProject(project.id, { reservedLocations: e.target.value })}
                      placeholder='e.g., "the Relay Core chamber, the traction substation interior, the fused alien lock" — reserved until Ch12/22'
                      className="w-full text-sm p-2 border border-white/40 rounded-lg bg-white/30 min-h-[80px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                    />
                  </div>
                  {canDraft && (
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Sample Prose (Style Reference)</label>
                      <p className="text-[10px] text-slate-500 mb-2">Paste a paragraph or scene of your own writing. The drafting engine will use this as a reference to match your voice, pacing, and style.</p>
                      <textarea
                        value={project.sampleProse || ''}
                        onChange={e => updateProject(project.id, { sampleProse: e.target.value })}
                        placeholder={state.settings.sampleProse?.trim() ? "Inheriting Sample Prose from Settings (paste here to override for this book)..." : "Paste your sample prose style reference here..."}
                        className="w-full text-sm p-2 border border-white/40 rounded-lg bg-white/30 min-h-[120px] resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                      />
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Step 1: Premise */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-blue-50 text-blue-500 flex items-center justify-center"><FileText size={14} /></div>
                <h3 className="font-medium text-slate-900">1. Premise</h3>
              </div>
              <textarea
                value={project.premise}
                onChange={e => updateProject(project.id, { premise: e.target.value })}
                placeholder="What is your novel about? (e.g. A young programmer discovers her code can alter reality...)"
                className="w-full h-24 p-3 border border-white/40 rounded-lg text-sm bg-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:bg-white/60 shadow-sm resize-none"
              />

              {project.seriesId && (
                <div className="mt-4">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-6 h-6 rounded bg-slate-100 text-slate-500 flex items-center justify-center"><FileText size={14} /></div>
                    <h4 className="font-medium text-slate-700 text-sm">Previous Books Summary (Optional)</h4>
                  </div>
                  <textarea
                    value={project.previousBooksSummary || ''}
                    onChange={e => updateProject(project.id, { previousBooksSummary: e.target.value })}
                    placeholder={canDraft
                      ? "Briefly summarize what happened in the previous books in this series so the AI stays in context..."
                      : "Briefly summarize what happened in the previous books in this series for continuity..."}
                    className="w-full h-20 p-3 border border-white/40 rounded-lg text-sm bg-white/30 focus:outline-none focus:ring-2 focus:ring-slate-500/50 focus:bg-white/60 shadow-sm resize-none"
                  />
                </div>
              )}

              {canDraft && (
                <div className="flex flex-col items-end gap-1 mt-2">
                  <button
                    onClick={handleGenerateSynopsis}
                    disabled={loading === 'synopsis' || !project.premise}
                    className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
                  >
                    {loading === 'synopsis' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                    {loading === 'synopsis'
                      ? (streamingSynopsis ? `Streaming Synopsis... (${formatElapsedSeconds(elapsedSeconds)})` : `Thinking... (${formatElapsedSeconds(elapsedSeconds)})`)
                      : 'Generate Synopsis'}
                  </button>
                  {loading === 'synopsis' && !streamingSynopsis && (
                    <p className="text-[11px] text-slate-500">Thinking/reasoning models may take a couple of minutes before text appears.</p>
                  )}
                </div>
              )}
            </section>

            {/* Step 2: Synopsis */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded bg-purple-50 text-purple-500 flex items-center justify-center"><FileText size={14} /></div>
                <h3 className="font-medium text-slate-900">2. Expanded Synopsis</h3>
              </div>
              <textarea
                value={streamingSynopsis !== null ? streamingSynopsis : project.synopsis}
                onChange={e => updateProject(project.id, { synopsis: e.target.value })}
                readOnly={loading === 'synopsis'}
                placeholder={canDraft
                  ? "Write or paste your expanded synopsis here, or generate one from your premise above..."
                  : "Write or paste your expanded synopsis here..."}
                className="w-full h-48 p-3 border border-white/40 rounded-lg text-sm bg-white/30 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:bg-white/60 shadow-sm resize-none"
              />
              {canDraft && (
                <div className="flex flex-col items-end gap-1">
                  <div className="flex justify-end gap-3 flex-wrap">
                    {series && series.premise && (
                      <button
                        onClick={handleGenerateCharactersFromBible}
                        disabled={loading === 'characters'}
                        className="flex items-center gap-2 px-4 py-2 bg-white/50 hover:bg-white/80 border border-slate-200/50 shadow-sm text-slate-800 text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
                      >
                        {loading === 'characters' ? <Loader2 size={16} className="animate-spin" /> : <Library size={16} />}
                        {loading === 'characters' ? `Generating... (${formatElapsedSeconds(elapsedSeconds)})` : 'Generate Characters from Series Bible'}
                      </button>
                    )}
                    <button
                      onClick={handleGenerateCharacters}
                      disabled={loading === 'characters' || !project.synopsis}
                      className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
                    >
                      {loading === 'characters' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                      {loading === 'characters' ? `Generating Characters... (${formatElapsedSeconds(elapsedSeconds)})` : 'Generate Characters'}
                    </button>
                  </div>
                  {loading === 'characters' && (
                    <p className="text-[11px] text-slate-500">Thinking/reasoning models may take a couple of minutes to finish structured JSON.</p>
                  )}
                </div>
              )}
            </section>

            {/* Step 3: Characters */}
            <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded bg-emerald-50 text-emerald-500 flex items-center justify-center">
                      <Users size={14} />
                    </div>
                    <h3 className="font-medium text-slate-900">3. Cast</h3>
                  </div>
                  {project.characters.length > 0 && (
                    <button
                      onClick={() => {
                        const newChar = [
                          ...project.characters,
                          {
                            id: crypto.randomUUID(),
                            name: '',
                            role: 'Supporting',
                            description: '',
                            identity: '',
                            physicalDescription: '',
                            distinctFeatures: '',
                            coreValues: '',
                            flaws: '',
                            fears: '',
                            want: '',
                            need: '',
                            lie: ''
                          }
                        ];
                        updateProject(project.id, { characters: newChar });
                      }}
                      className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700 transition-colors px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 rounded-lg"
                    >
                      <Plus size={14} /> Add Character
                    </button>
                  )}
                </div>

                {project.characters.length === 0 ? (
                  <div className="p-8 border border-dashed border-white/60 rounded-xl bg-white/10 text-center">
                    <Users className="mx-auto h-8 w-8 text-slate-400 mb-2 opacity-50" />
                    <p className="text-xs text-slate-600 mb-4">No characters defined for this novel yet.</p>
                    <div className="flex justify-center gap-3 flex-wrap">
                      {canDraft && series && series.premise && (
                        <button
                          onClick={handleGenerateCharactersFromBible}
                          disabled={loading === 'characters'}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-white/50 hover:bg-white/80 border border-slate-200/50 text-slate-800 text-xs font-medium rounded-lg disabled:opacity-50 transition-colors shadow-sm"
                        >
                          {loading === 'characters' ? <Loader2 size={12} className="animate-spin" /> : <Library size={12} />}
                          Generate from Series Bible
                        </button>
                      )}
                      {canDraft && (
                        <button
                          onClick={handleGenerateCharacters}
                          disabled={loading === 'characters' || !project.synopsis}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg disabled:opacity-50 transition-colors shadow-sm"
                        >
                          {loading === 'characters' ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                          Generate from Synopsis
                        </button>
                      )}
                      <button
                        onClick={() => {
                          updateProject(project.id, {
                            characters: [{
                              id: crypto.randomUUID(),
                              name: '',
                              role: 'Protagonist',
                              description: '',
                              identity: '',
                              physicalDescription: '',
                              distinctFeatures: '',
                              coreValues: '',
                              flaws: '',
                              fears: '',
                              want: '',
                              need: '',
                              lie: ''
                            }]
                          });
                        }}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors shadow-sm ${
                          canDraft
                            ? 'bg-white/50 hover:bg-white/80 border border-white/60 text-slate-800'
                            : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                        }`}
                      >
                        <Plus size={12} /> {canDraft ? 'Add Manually' : 'Add Character'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3">
                      {project.characters.map((c, i) => (
                        <div key={c.id || i} className="p-4 border border-white/40 rounded-lg bg-white/30 shadow-sm transition-all hover:bg-white/40">
                          <div className="flex justify-between items-center mb-1 gap-4">
                            <div className="flex items-center gap-2 flex-1">
                              <button
                                onClick={() => toggleCharExpand(c.id)}
                                className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-white/40 rounded transition-colors"
                                title={expandedChars[c.id] ? "Collapse Details" : "Expand Details"}
                              >
                                {expandedChars[c.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              </button>
                              <input
                                className="font-semibold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 outline-none w-full px-1 py-0.5 rounded transition-colors"
                                value={c.name}
                                placeholder="Character Name"
                                onChange={(e) => {
                                  const newChar = [...project.characters];
                                  newChar[i] = { ...newChar[i], name: e.target.value };
                                  updateProject(project.id, { characters: newChar });
                                }}
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                className="text-xs font-medium text-indigo-700 bg-indigo-100/80 px-2.5 py-1 rounded uppercase tracking-wider outline-none border border-transparent focus:border-indigo-300 w-28 text-center transition-colors placeholder:text-indigo-400 font-sans"
                                value={c.role}
                                placeholder="ROLE"
                                onChange={(e) => {
                                  const newChar = [...project.characters];
                                  newChar[i] = { ...newChar[i], role: e.target.value };
                                  updateProject(project.id, { characters: newChar });
                                }}
                              />
                              <button
                                onClick={() => {
                                  const newChar = project.characters.filter((_, idx) => idx !== i);
                                  updateProject(project.id, { characters: newChar });
                                }}
                                className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                                title="Delete Character"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                          <textarea
                            className="text-sm text-slate-700 bg-transparent w-full resize-none h-16 outline-none mt-2 border border-transparent hover:border-slate-200 focus:border-indigo-500/30 focus:bg-white/20 p-1 rounded transition-all"
                            value={c.description}
                            placeholder="Brief character summary or role overview..."
                            onChange={(e) => {
                              const newChar = [...project.characters];
                              newChar[i] = { ...newChar[i], description: e.target.value };
                              updateProject(project.id, { characters: newChar });
                            }}
                          />

                          {expandedChars[c.id] && (
                            <div className="mt-4 pt-4 border-t border-white/20 grid grid-cols-1 md:grid-cols-3 gap-4 animate-in fade-in slide-in-from-top-1 duration-200">
                              {/* Profile & Appearance */}
                              <div className="space-y-3 bg-white/10 p-3 rounded-lg border border-white/10">
                                <h4 className="text-xs font-bold text-indigo-800 tracking-wide uppercase flex items-center gap-1">
                                  <Users size={12} className="text-indigo-600" />
                                  Profile & Appearance
                                </h4>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">Identity</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.identity || ''}
                                    placeholder="Occupation, core identity, background..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], identity: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">Physical Description</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.physicalDescription || ''}
                                    placeholder="Age, height, build, style..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], physicalDescription: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">Distinct Features</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.distinctFeatures || ''}
                                    placeholder="Scars, mannerisms, key physical traits..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], distinctFeatures: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>
                              </div>

                              {/* Psychology & Beliefs */}
                              <div className="space-y-3 bg-white/10 p-3 rounded-lg border border-white/10">
                                <h4 className="text-xs font-bold text-teal-800 tracking-wide uppercase flex items-center gap-1">
                                  <PenTool size={12} className="text-teal-600" />
                                  Psychology & Beliefs
                                </h4>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">Core Values</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.coreValues || ''}
                                    placeholder="Guiding principles, beliefs..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], coreValues: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">Flaws</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.flaws || ''}
                                    placeholder="Core flaws, personality weaknesses..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], flaws: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">Fears</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.fears || ''}
                                    placeholder="Deepest fears or phobias..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], fears: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>
                              </div>

                              {/* Character Arc */}
                              <div className="space-y-3 bg-white/10 p-3 rounded-lg border border-white/10">
                                <h4 className="text-xs font-bold text-rose-800 tracking-wide uppercase flex items-center gap-1">
                                  <Layers size={12} className="text-rose-600" />
                                  Character Arc
                                </h4>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">The Want (External Goal)</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.want || ''}
                                    placeholder="What they think they want..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], want: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">The Need (Internal Growth)</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.need || ''}
                                    placeholder="What they actually need to learn..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], need: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">The Lie</label>
                                  <textarea
                                    className="text-xs text-slate-800 bg-white/40 w-full resize-none h-14 outline-none border border-white/20 focus:border-indigo-500 focus:bg-white/80 p-1.5 rounded transition-all"
                                    value={c.lie || ''}
                                    placeholder="The false belief holding them back..."
                                    onChange={(e) => {
                                      const newChar = [...project.characters];
                                      newChar[i] = { ...newChar[i], lie: e.target.value };
                                      updateProject(project.id, { characters: newChar });
                                    }}
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                      <button
                        onClick={() => {
                          const newChar = [
                            ...project.characters,
                            {
                              id: crypto.randomUUID(),
                              name: '',
                              role: 'Supporting',
                              description: '',
                              identity: '',
                              physicalDescription: '',
                              distinctFeatures: '',
                              coreValues: '',
                              flaws: '',
                              fears: '',
                              want: '',
                              need: '',
                              lie: ''
                            }
                          ];
                          updateProject(project.id, { characters: newChar });
                        }}
                        className="flex items-center justify-center gap-2 p-3 border border-dashed border-white/60 rounded-lg hover:bg-white/30 text-slate-600 hover:text-slate-900 text-sm font-medium transition-all mt-2"
                      >
                        <Plus size={16} /> Add Another Character
                      </button>
                    </div>
                  </>
                )}

                    <div className="mt-6 pt-4 border-t border-white/20">
                      <h4 className="font-medium text-slate-900 text-sm mb-2">Outline Configuration</h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div className="flex flex-col gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">Target Chapters</label>
                            <input
                              type="number"
                              min={1}
                              value={project.targetChapterCount || 10}
                              onChange={(e) => updateProject(project.id, { targetChapterCount: parseInt(e.target.value) || 10 })}
                              className="w-full px-3 py-2 border border-white/40 bg-white/50 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                            <p className="text-[10px] text-slate-500 mt-1">How many chapters to outline in total.</p>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">Perspective (POV Type)</label>
                            <select
                              value={project.povType || 'Third Person Limited'}
                              onChange={(e) => updateProject(project.id, { povType: e.target.value })}
                              className="w-full px-3 py-2 border border-white/40 bg-white/50 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            >
                              <option value="First Person (I/me)">First Person (I/me)</option>
                              <option value="Third Person Limited">Third Person Limited (he/she)</option>
                              <option value="Third Person Omniscient">Third Person Omniscient</option>
                            </select>
                            <div className="flex items-center gap-2 mt-2 select-none cursor-pointer">
                              <input
                                type="checkbox"
                                id="dualPov"
                                checked={!!project.dualPov}
                                onChange={(e) => updateProject(project.id, { dualPov: e.target.checked })}
                                className="h-4 w-4 rounded border-white/40 text-indigo-600 bg-white/50 focus:ring-indigo-500/20 cursor-pointer"
                              />
                              <label htmlFor="dualPov" className="text-xs font-medium text-slate-700 cursor-pointer">
                                Dual POV (Protagonist + Love Interest)
                              </label>
                            </div>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Structural Template (Optional)</label>
                          <textarea
                            value={project.outlineTemplate || ''}
                            onChange={(e) => updateProject(project.id, { outlineTemplate: e.target.value })}
                            placeholder="e.g., Save the Cat, Hero's Journey, Romancing the Beat... Paste your beat sheet here."
                            className="w-full px-3 py-2 border border-white/40 bg-white/50 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 h-24 resize-none"
                          />
                          <p className="text-[10px] text-slate-500 mt-1">
                            {canDraft
                              ? 'If provided, the AI will map the chapters to these beats.'
                              : 'Keep your beat sheet or structural notes here for reference.'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <div className="flex justify-end gap-3 flex-wrap">
                          <button
                            onClick={handleAddManualChapter}
                            className={`flex items-center gap-2 px-4 py-2 shadow-sm text-sm font-medium rounded-lg transition-colors ${
                              canDraft
                                ? 'bg-white/50 hover:bg-white/80 border border-white/60 text-slate-800'
                                : 'bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white'
                            }`}
                          >
                            <Plus size={16} />
                            {canDraft ? 'Add Chapter Manually' : 'Add Chapter'}
                          </button>
                          {canDraft && (
                            <button
                              onClick={handleGenerateOutline}
                              disabled={loading === 'outline'}
                              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-200 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
                            >
                              {loading === 'outline' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                              {loading === 'outline' ? `Generating Outline... (${formatElapsedSeconds(elapsedSeconds)})` : 'Generate Outline'}
                            </button>
                          )}
                        </div>
                        {canDraft && loading === 'outline' && (
                          <p className="text-[11px] text-slate-500">Thinking/reasoning models may take a couple of minutes to finish structured JSON.</p>
                        )}
                      </div>
                    </div>
              </section>

            {/* Step 4: Outline */}
            {project.outline.length > 0 && (
              <section className="space-y-3 animate-in fade-in slide-in-from-bottom-2 duration-500">
                <div className="flex items-center gap-2 pb-2">
                  <div className="w-6 h-6 rounded bg-amber-50 text-amber-500 flex items-center justify-center"><ListTree size={14} /></div>
                  <h3 className="font-medium text-slate-900">4. Chapter Outline</h3>
                </div>
                <div className="border-l-2 border-white/40 ml-3 pl-5 space-y-6 relative">
                  {project.outline.map((o, i) => (
                    <div key={i} className="relative">
                      <div className="absolute -left-[27px] top-1 w-3 h-3 rounded-full bg-white border-2 border-indigo-400"></div>
                      <div className="flex justify-between items-start mb-1 gap-4">
                        <div className="font-medium text-slate-900 text-sm flex items-center gap-1 w-full max-w-md">
                          <span className="shrink-0">Ch {o.chapterNumber}:</span>
                          <input
                            className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 outline-none px-1 py-0.5 w-full truncate transition-colors"
                            value={o.title || ''}
                            placeholder="Chapter Title"
                            onChange={(e) => {
                              const newOutline = [...project.outline];
                              newOutline[i].title = e.target.value;
                              updateProject(project.id, { outline: newOutline });
                            }}
                          />
                        </div>
                        <div className="flex items-center gap-1 text-xs shrink-0">
                          <span className="text-slate-500">POV:</span>
                          <input
                            className="font-medium text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded outline-none border border-transparent focus:border-indigo-300 w-24 text-center"
                            value={o.pov || ''}
                            placeholder="Character"
                            onChange={(e) => {
                              const newOutline = [...project.outline];
                              newOutline[i].pov = e.target.value;
                              updateProject(project.id, { outline: newOutline });
                            }}
                          />
                        </div>
                      </div>
                      <textarea
                        className="text-sm text-slate-700 bg-transparent w-full resize-none h-20 outline-none border border-transparent hover:border-slate-200 focus:border-indigo-500/30 focus:bg-white/20 p-1 rounded transition-all leading-relaxed"
                        value={o.summary || ''}
                        placeholder="Chapter summary..."
                        onChange={(e) => {
                          const newOutline = [...project.outline];
                          newOutline[i].summary = e.target.value;
                          updateProject(project.id, { outline: newOutline });
                        }}
                      />
                    </div>
                  ))}
                </div>
                <div className="flex justify-between items-center pt-4 gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={handleAddManualChapter}
                      className="flex items-center gap-2 px-4 py-2 bg-white/40 hover:bg-white/60 border border-white/60 text-slate-800 shadow-sm text-sm font-medium rounded-lg transition-colors"
                    >
                      <Plus size={16} />
                      {canDraft ? 'Add Chapter Manually' : 'Add Chapter'}
                    </button>
                    {canDraft && (
                      <button
                        onClick={handleContinueOutline}
                        disabled={loading === 'continue-outline'}
                        className="flex items-center gap-2 px-4 py-2 bg-white/40 hover:bg-white/60 border border-white/60 text-slate-800 shadow-sm text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
                      >
                        {loading === 'continue-outline' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                        {loading === 'continue-outline' ? `Generating... (${formatElapsedSeconds(elapsedSeconds)})` : 'Generate More Chapters'}
                      </button>
                    )}
                  </div>

                  <button
                    onClick={() => setActiveTab('drafting')}
                    className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-200 text-sm font-medium rounded-lg transition-colors"
                  >
                    Proceed to Drafting
                    <ChevronRight size={16} />
                  </button>
                </div>
              </section>
            )}
          </div>
        )}

        {/* Drafting Tab */}
        {activeTab === 'drafting' && project.outline.length > 0 && (
          <div className="h-full flex-1 min-h-0 flex gap-6 overflow-hidden">

            {/* Outline List (Sidebar within Drafting) */}
            <div className="w-64 shrink-0 flex flex-col gap-2 min-h-0 overflow-hidden">
              <div className="flex items-center justify-between mb-1 shrink-0">
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Chapters</h3>
                <button
                  onClick={handleAddManualChapter}
                  className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-white/40 rounded transition-colors"
                  title="Add Chapter"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1.5 custom-scrollbar">
                {project.outline.map((c) => {
                  const chapData = project.chapters.find(ch => ch.chapterNumber === c.chapterNumber);
                  const status = chapData?.status || 'pending';
                  const isSelected = selectedChapter === c.chapterNumber;

                  return (
                    <button
                      key={c.chapterNumber}
                      onClick={() => setSelectedChapter(c.chapterNumber)}
                      className={`w-full text-left p-3 rounded-xl border text-sm transition-all ${isSelected ? 'bg-white/60 border-white/60 shadow-sm' : 'bg-white/20 border-transparent hover:bg-white/40 hover:border-white/40 text-slate-700'
                        }`}
                    >
                      <div className="flex justify-between items-center mb-1">
                        <span className="font-medium text-slate-900">Chapter {c.chapterNumber}</span>
                        {status === 'pending' && <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>}
                        {status === 'generating' && <Loader2 size={12} className="animate-spin text-indigo-500" />}
                        {status === 'drafted' && <Check size={12} className="text-emerald-500" />}
                      </div>
                      <p className="text-slate-600 text-xs truncate">{c.title}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Chapter Editor / Viewer */}
            <div className="flex-1 min-h-0 bg-white/60 border border-white/60 rounded-2xl shadow-sm flex flex-col overflow-hidden">
              {selectedChapter ? (() => {
                const outDef = project.outline.find(o => o.chapterNumber === selectedChapter);
                const data = project.chapters.find(ch => ch.chapterNumber === selectedChapter);

                return (
                  <>
                    <div className="p-4 border-b border-white/40 flex items-start gap-4 bg-white/20 shrink-0">
                      <div className="min-w-0 flex-1 pr-4">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-medium text-slate-900 shrink-0">Chapter {selectedChapter}:</span>
                          <input
                            className="font-medium text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 outline-none px-1 py-0.5 w-full max-w-md truncate transition-colors"
                            value={outDef?.title || ''}
                            placeholder="Chapter Title"
                            onChange={(e) => {
                              const newOutline = project.outline.map(o => o.chapterNumber === selectedChapter ? { ...o, title: e.target.value } : o);
                              updateProject(project.id, { outline: newOutline });
                            }}
                          />
                          {data?.content && (
                            <span className="text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200 rounded px-2 py-0.5 shrink-0 select-none">
                              {data.content.trim() ? data.content.trim().split(/\s+/).length.toLocaleString() : 0} words
                            </span>
                          )}
                        </div>
                        <textarea
                          className="text-xs text-slate-600 w-full resize-none h-12 outline-none bg-transparent border border-transparent hover:border-slate-200 focus:border-indigo-500/30 focus:bg-white/20 p-1 rounded transition-all leading-relaxed"
                          value={outDef?.summary || ''}
                          placeholder="Chapter summary..."
                          onChange={(e) => {
                            const newOutline = project.outline.map(o => o.chapterNumber === selectedChapter ? { ...o, summary: e.target.value } : o);
                            updateProject(project.id, { outline: newOutline });
                          }}
                        />
                      </div>
                      <div className="flex items-center gap-2 pt-0.5 shrink-0">
                        {data?.content && data.content.trim() !== '' && (
                          <div className="relative shrink-0">
                            <button
                              onClick={() => setShowDownloadChapterMenu(!showDownloadChapterMenu)}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-white/10 border border-white/40 shadow-sm hover:bg-white/30 text-slate-800 text-xs font-medium rounded-lg transition-colors"
                              title="Download Chapter (.md, .doc, .txt)"
                            >
                              <Download size={14} className="text-slate-600" />
                              <span>Download</span>
                              <ChevronDown size={12} className={`text-slate-500 transition-transform ${showDownloadChapterMenu ? 'rotate-180' : ''}`} />
                            </button>

                            {showDownloadChapterMenu && (
                              <div
                                className="absolute right-0 mt-2 w-44 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
                                onMouseLeave={() => setShowDownloadChapterMenu(false)}
                              >
                                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 mb-1">
                                  Chapter Format
                                </div>
                                <button
                                  onClick={() => {
                                    downloadChapter(selectedChapter, outDef?.title || 'Draft', data.content, 'md');
                                    setShowDownloadChapterMenu(false);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between transition-colors"
                                >
                                  <span>Markdown (.md)</span>
                                  <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded">.md</span>
                                </button>
                                <button
                                  onClick={() => {
                                    downloadChapter(selectedChapter, outDef?.title || 'Draft', data.content, 'doc');
                                    setShowDownloadChapterMenu(false);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between transition-colors"
                                >
                                  <span>Word Document (.doc)</span>
                                  <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded">.doc</span>
                                </button>
                                <button
                                  onClick={() => {
                                    downloadChapter(selectedChapter, outDef?.title || 'Draft', data.content, 'txt');
                                    setShowDownloadChapterMenu(false);
                                  }}
                                  className="w-full text-left px-3 py-1.5 text-xs text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 flex items-center justify-between transition-colors"
                                >
                                  <span>Plain Text (.txt)</span>
                                  <span className="text-[10px] text-slate-400 bg-slate-100 px-1 rounded">.txt</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        {canDraft && (
                          <button
                            onClick={() => handleGenerateBeats(selectedChapter)}
                            disabled={loading === `chapter-${selectedChapter}`}
                            className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 bg-white/10 border border-white/40 shadow-sm hover:bg-white/30 text-slate-800 text-xs font-medium rounded-lg disabled:opacity-50 transition-colors"
                          >
                            {loading === `chapter-${selectedChapter}` ? <Loader2 size={14} className="animate-spin" /> : <PenTool size={14} className="text-indigo-500" />}
                            Write Chapter
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-hidden p-6 relative group">
                      {loading === `chapter-${selectedChapter}` && !(streamingChapter?.chapNum === selectedChapter && streamingChapter.content) ? (
                        <div className="absolute inset-0 bg-white/40 backdrop-blur-sm flex flex-col items-center justify-center z-10 px-6 text-center">
                          <Loader2 className="h-8 w-8 text-indigo-500 animate-spin mb-4" />
                          <p className="text-sm font-medium text-slate-700">
                            Generating Chapter {selectedChapter}... ({formatElapsedSeconds(elapsedSeconds)})
                          </p>
                          <p className="text-xs text-slate-500 mt-1.5 max-w-sm">
                            Thinking/reasoning models may take a couple of minutes before text appears.
                          </p>
                        </div>
                      ) : null}

                      {loading === `chapter-${selectedChapter}` && streamingChapter?.chapNum === selectedChapter && streamingChapter.content && (
                        <div className="absolute top-3 right-6 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50/95 border border-indigo-200/70 text-indigo-700 text-xs font-medium shadow-xs">
                          <Loader2 size={12} className="animate-spin" />
                          <span>Streaming... ({formatElapsedSeconds(elapsedSeconds)})</span>
                        </div>
                      )}

                      <div className="relative w-full h-full">
                        {/* Fake Highlight Backdrop */}
                        <div
                          ref={backdropRef}
                          className="absolute inset-0 w-full h-full p-0 font-serif text-lg leading-relaxed whitespace-pre-wrap overflow-hidden text-transparent break-words pointer-events-none"
                        >
                          {selectionRange && data?.content ? (
                            <>
                              {data.content.substring(0, selectionRange.start)}
                              <mark className="bg-indigo-200/70 text-transparent rounded-sm">{data.content.substring(selectionRange.start, selectionRange.end)}</mark>
                              {data.content.substring(selectionRange.end)}
                            </>
                          ) : (streamingChapter?.chapNum === selectedChapter && streamingChapter.content ? streamingChapter.content : data?.content)}
                        </div>

                        <textarea
                          ref={textareaRef}
                          onScroll={handleTextareaScroll}
                          value={streamingChapter?.chapNum === selectedChapter && streamingChapter.content ? streamingChapter.content : (data?.content || '')}
                          readOnly={loading === `chapter-${selectedChapter}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            const status = val.trim() === '' ? 'pending' : (data?.status === 'pending' ? 'drafted' : data?.status || 'drafted');
                            updateProject(project.id, {
                              chapters: project.chapters.map(c => c.chapterNumber === selectedChapter ? { ...c, content: val, status } : c)
                            })
                          }}
                          onSelect={(e) => {
                            if (!canDraft) return;
                            const target = e.currentTarget;
                            const start = target.selectionStart;
                            const end = target.selectionEnd;
                            if (start !== end && data?.content) {
                              const text = data.content.substring(start, end);
                              if (text.trim().length > 0) {
                                setSelectionRange({ start, end, text });
                                return;
                              }
                            }
                            if (!isInlineEditing && !pendingRevision) {
                              setSelectionRange(null);
                            }
                          }}
                          onMouseUp={(e) => {
                            if (!canDraft) return;
                            const target = e.currentTarget;
                            const start = target.selectionStart;
                            const end = target.selectionEnd;
                            if (start !== end && data?.content) {
                              const text = data.content.substring(start, end);
                              if (text.trim().length > 0) {
                                setSelectionRange({ start, end, text });
                                return;
                              }
                            }
                          }}
                          placeholder={canDraft ? "Chapter text will appear here..." : "Start writing your chapter here..."}
                          className="absolute inset-0 w-full h-full p-0 resize-none outline-none font-serif text-slate-800 text-lg leading-relaxed bg-transparent custom-scrollbar whitespace-pre-wrap break-words z-10"
                        />
                      </div>

                      {/* Inline Edit Panel */}
                      {canDraft && selectionRange && !pendingRevision && (
                        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 p-4 animate-in slide-in-from-bottom-4 duration-200 z-20 flex flex-col gap-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                              Inline Edit Selection ({selectionRange.text.length} chars)
                            </span>
                            <button
                              onClick={() => setSelectionRange(null)}
                              className="text-slate-400 hover:text-slate-600 transition-colors"
                              disabled={isInlineEditing}
                            >
                              <X size={16} />
                            </button>
                          </div>
                          <div className="flex gap-2 items-end">
                            <textarea
                              value={inlineInstruction}
                              onChange={e => setInlineInstruction(e.target.value)}
                              placeholder="E.g., Fix inconsistency with chapter 1..."
                              className="flex-1 h-12 text-sm p-2 bg-slate-50 border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              disabled={isInlineEditing}
                            />
                            <button
                              onClick={handleInlineEdit}
                              disabled={isInlineEditing || !inlineInstruction.trim()}
                              className="h-12 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors flex items-center justify-center min-w-[100px]"
                            >
                              {isInlineEditing ? <Loader2 size={16} className="animate-spin" /> : 'Revise'}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Pending Revision Review Panel */}
                      {canDraft && pendingRevision && (
                        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-2xl bg-indigo-50 rounded-xl shadow-2xl border border-indigo-200 p-4 animate-in slide-in-from-bottom-4 duration-200 z-20 flex flex-col gap-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-indigo-600 uppercase tracking-wider flex items-center gap-1">
                              <Wand2 size={14} /> Review Revision
                            </span>
                            <button
                              onClick={() => { setPendingRevision(null); setSelectionRange(null); setInlineInstruction(''); }}
                              className="text-slate-400 hover:text-slate-600 transition-colors"
                            >
                              <X size={16} />
                            </button>
                          </div>

                          <div className="bg-white p-3 rounded-lg text-sm text-slate-800 border border-indigo-100 max-h-40 overflow-y-auto whitespace-pre-wrap font-serif">
                            {pendingRevision.newText}
                          </div>

                          <div className="flex justify-end gap-2 mt-1">
                            <button
                              onClick={() => setPendingRevision(null)}
                              className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors"
                            >
                              Reject
                            </button>
                            <button
                              onClick={acceptRevision}
                              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2"
                            >
                              <Check size={16} /> Accept & Replace
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                );
              })() : (
                <div className="flex-1 flex items-center justify-center text-slate-500 text-sm">
                  {canDraft ? 'Select a chapter to read or generate' : 'Select a chapter to begin writing'}
                </div>
              )}
            </div>

          </div>
        )}

        {activeTab === 'drafting' && project.outline.length === 0 && (
          <div className="h-full flex-1 flex flex-col items-center justify-center text-center p-8 bg-white/40 border border-white/60 rounded-2xl shadow-sm">
            <BookOpen size={40} className="text-indigo-400 mb-3 opacity-60" />
            <h3 className="text-lg font-semibold text-slate-800">No chapters in this manuscript yet</h3>
            <p className="text-xs text-slate-600 max-w-md mt-1 mb-6">
              {canDraft ? (
                <>
                  You can generate an outline from scratch in the Foundation tab, add a chapter manually, or import an existing manuscript file (.md) with level-2 headings (<code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-indigo-700">##</code>) to import chapters into drafting.
                </>
              ) : (
                <>
                  Add your first chapter below, build an outline in the Foundation tab, or import an existing manuscript file (.md) with level-2 headings (<code className="bg-slate-100 px-1 py-0.5 rounded font-mono text-indigo-700">##</code>).
                </>
              )}
            </p>
            <div className="flex items-center gap-3 flex-wrap justify-center">
              <button
                onClick={handleAddManualChapter}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl shadow-md transition-all"
              >
                <Plus size={14} /> Add Chapter
              </button>
              <button
                onClick={() => setShowImportModal(true)}
                className="flex items-center gap-2 px-4 py-2 bg-white/60 hover:bg-white border border-white/60 text-slate-700 text-xs font-semibold rounded-xl transition-all"
              >
                <Upload size={14} /> Import Manuscript (.md)
              </button>
              <button
                onClick={() => setActiveTab('foundation')}
                className="px-4 py-2 bg-white/60 hover:bg-white border border-white/60 text-slate-700 text-xs font-semibold rounded-xl transition-all"
              >
                Go to Foundation
              </button>
            </div>
          </div>
        )}

        {activeTab === 'editing' && (
          canEdit ? (
            <EditingTab project={project} effectiveSystemPrompt={effectiveSystemPrompt} seriesContext={seriesContext} />
          ) : (
            <NonAIEditingTab
              project={project}
              onSelectChapter={(chapNum) => {
                setSelectedChapter(chapNum);
                setActiveTab('drafting');
              }}
            />
          )
        )}
      </div>

      {canDraft && showBeatModal && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div>
                <h3 className="font-semibold text-slate-900 text-sm flex items-center gap-1.5">
                  <PenTool size={16} className="text-indigo-500" />
                  Pre-Draft Beats Verification (Chapter {beatDraftingChapter})
                </h3>
                <p className="text-[10px] text-slate-500">Confirm or refine the beats before generating chapter prose.</p>
              </div>
              <button
                onClick={() => setShowBeatModal(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors"
                disabled={loading !== null}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {beatsLoading && !generatedBeats ? (
                <div className="flex flex-col items-center justify-center py-12 space-y-3 text-center">
                  <Loader2 className="h-8 w-8 text-indigo-500 animate-spin" />
                  <p className="text-sm font-medium text-slate-700">
                    Generating Beat Plan... ({formatElapsedSeconds(elapsedSeconds)})
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm">
                    Thinking/reasoning models may take a couple of minutes before text appears.
                  </p>
                </div>
              ) : beatsError ? (
                <div className="bg-rose-50 border border-rose-100 text-rose-800 rounded-xl p-4 text-sm">
                  <p className="font-semibold mb-1">Failed to generate beats</p>
                  <p className="text-xs text-rose-700">{beatsError}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="bg-slate-50 border border-slate-200/60 rounded-xl p-3 text-xs text-slate-600 space-y-2">
                    <p className="font-semibold text-slate-700">Instructions:</p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Review the AI&apos;s intended beats list below.</li>
                      <li>Double-check that none of the beats cover events from future chapters or enter forbidden areas.</li>
                      <li>You can edit the beats directly in the box below to guide the writing of the prose.</li>
                    </ul>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                        Proposed Beats Plan & Confirmation
                      </label>
                      {beatsLoading && (
                        <span className="flex items-center gap-1.5 text-xs text-indigo-600 font-medium">
                          <Loader2 size={12} className="animate-spin" />
                          Streaming... ({formatElapsedSeconds(elapsedSeconds)})
                        </span>
                      )}
                    </div>
                    <textarea
                      value={generatedBeats}
                      onChange={(e) => setGeneratedBeats(e.target.value)}
                      readOnly={beatsLoading}
                      className="w-full h-80 p-3 text-sm font-mono border border-slate-200 rounded-xl bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all resize-y leading-relaxed animate-none"
                      placeholder="Beats plan..."
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 flex justify-end gap-2 bg-slate-50/50">
              <button
                onClick={() => setShowBeatModal(false)}
                disabled={loading !== null}
                className="px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => beatDraftingChapter !== null && handleGenerateBeats(beatDraftingChapter)}
                disabled={beatsLoading || loading !== null}
                className="px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5"
              >
                {beatsLoading && <Loader2 size={12} className="animate-spin" />}
                Regenerate Beats
              </button>
              <button
                onClick={async () => {
                  if (beatDraftingChapter !== null) {
                    setShowBeatModal(false);
                    await handleGenerateChapter(beatDraftingChapter, generatedBeats);
                  }
                }}
                disabled={beatsLoading || loading !== null || !generatedBeats.trim()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 shadow-lg shadow-indigo-100 text-white text-xs font-semibold rounded-lg disabled:opacity-50 transition-colors flex items-center gap-1.5"
              >
                {loading === `chapter-${beatDraftingChapter}` && <Loader2 size={12} className="animate-spin" />}
                Generate Chapter Prose
              </button>
            </div>
          </div>
        </div>
      )}

      {showImportModal && (
        <ImportManuscriptModal
          initialProjectId={project.id}
          initialSeriesId={project.seriesId}
          onClose={() => setShowImportModal(false)}
        />
      )}
    </div>
  );
}
