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
import { FoundationTab } from './FoundationTab';
 
export function Workspace({ isSidebarCollapsed = false }: { isSidebarCollapsed?: boolean } = {}) {
  const { state, getCurrentProject, updateProject } = useStore();
  const { canDraft, canEdit } = useAICapabilities();
  const project = getCurrentProject();
  const [loading, setLoading] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<'foundation' | 'drafting' | 'editing'>(project?.lastActiveTab || 'foundation');
  const [selectedChapter, setSelectedChapterState] = useState<number | null>(project?.lastSelectedChapter || null);
  const [error, setError] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [voiceImportNotice, setVoiceImportNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
 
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

  const handleGenerateCharacters = async (): Promise<boolean> => {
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
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleGenerateCharactersFromBible = async (): Promise<boolean> => {
    if (!series || !series.premise) return false;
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
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
    } finally {
      setStreamingChapter(null);
      setLoading(null);
    }
  };

  const handleGenerateOutline = async (): Promise<boolean> => {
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
      return true;
    } catch (e: any) {
      setError(e.message);
      return false;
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
        className="flex-1 min-h-0 flex flex-col overflow-hidden p-6"
      >
        {activeTab === 'foundation' && (
          <FoundationTab
            key={project.id}
            project={project}
            series={series}
            canDraft={canDraft}
            globalSampleProse={state.settings.sampleProse || ''}
            loading={loading}
            streamingSynopsis={streamingSynopsis}
            elapsedSeconds={elapsedSeconds}
            voiceImportNotice={voiceImportNotice}
            setVoiceImportNotice={setVoiceImportNotice}
            onImportVoiceProfile={handleImportBookVoiceProfile}
            onUpdateProject={updateProject}
            onGenerateSynopsis={handleGenerateSynopsis}
            onGenerateCharacters={handleGenerateCharacters}
            onGenerateCharactersFromBible={handleGenerateCharactersFromBible}
            onGenerateOutline={handleGenerateOutline}
            onContinueOutline={handleContinueOutline}
            onAddManualChapter={handleAddManualChapter}
            onProceedToDrafting={() => setActiveTab('drafting')}
          />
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
