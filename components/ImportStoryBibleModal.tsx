'use client';

import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  FileText,
  Users,
  ListTree,
  SlidersHorizontal,
  Sparkles,
  Zap,
  Check,
  ChevronLeft,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { NovelProject } from '@/lib/store';
import {
  buildProjectUpdatesFromParsedBible,
  hasParsedBibleData,
  ParsedStoryBible,
  parseStoryBibleLocal,
  StoryBibleImportMode,
  StoryBibleMergeOptions,
} from '@/lib/storyBibleParser';
import { base64ToUint8Array, extractTextFromDocxBuffer, extractTextFromDocxBytes } from '@/lib/docxReader';
import { useElapsedTimer, formatElapsedSeconds } from '@/hooks/useElapsedTimer';

interface ImportStoryBibleModalProps {
  project: NovelProject;
  initialMode?: StoryBibleImportMode;
  canDraft: boolean;
  onParseWithAI?: (rawText: string, mode: StoryBibleImportMode) => Promise<ParsedStoryBible>;
  onApplyImport: (updates: Partial<NovelProject>, importedLabels: string[]) => void;
  onClose: () => void;
}

export function ImportStoryBibleModal({
  project,
  initialMode = 'full',
  canDraft,
  onParseWithAI,
  onApplyImport,
  onClose,
}: ImportStoryBibleModalProps) {
  const [mode, setMode] = useState<StoryBibleImportMode>(initialMode);
  const [parserEngine, setParserEngine] = useState<'local' | 'ai'>('local');
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [parsed, setParsed] = useState<ParsedStoryBible | null>(null);
  const [mergeOptions, setMergeOptions] = useState<StoryBibleMergeOptions>({
    includeStory: true,
    includeCast: true,
    castMode: project.characters.length > 0 ? 'append' : 'replace',
    includeOutline: true,
    outlineMode: project.outline.length > 0 ? 'append' : 'replace',
    includeBookSettings: true,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const elapsedSeconds = useElapsedTimer(isParsing);

  const loadBrowserFile = async (file: File) => {
    setError(null);
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.docx')) {
        const buffer = await file.arrayBuffer();
        const extracted = await extractTextFromDocxBuffer(buffer);
        setRawText(extracted);
        setFileName(file.name);
      } else if (
        lower.endsWith('.md') ||
        lower.endsWith('.txt') ||
        lower.endsWith('.json') ||
        lower.endsWith('.markdown')
      ) {
        const text = await file.text();
        setRawText(text);
        setFileName(file.name);
        if (lower.endsWith('.json')) {
          setParserEngine('local');
        }
      } else {
        setError('Please choose a .md, .txt, .docx, or DraftSuite .json file.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the selected file.');
    }
  };

  const handleChooseFileClick = async () => {
    setError(null);
    if (typeof window !== 'undefined' && window.electronAPI?.showOpenDialog) {
      try {
        const res = await window.electronAPI.showOpenDialog({
          title: mode === 'outline' ? 'Import Outline' : 'Import Story Bible / Codex',
          filters: [
            { name: 'Story Bible & Outline Files', extensions: ['md', 'txt', 'docx', 'json'] },
            { name: 'Markdown & Text', extensions: ['md', 'txt'] },
            { name: 'Word Document (.docx)', extensions: ['docx'] },
            { name: 'DraftSuite Book Codex (.json)', extensions: ['json'] },
          ],
        });
        if (!res) return;
        if (res.fileName.toLowerCase().endsWith('.docx') && res.contentBase64) {
          const extracted = await extractTextFromDocxBytes(base64ToUint8Array(res.contentBase64));
          setRawText(extracted);
          setFileName(res.fileName);
        } else if (res.content) {
          setRawText(res.content);
          setFileName(res.fileName);
          if (res.fileName.toLowerCase().endsWith('.json')) {
            setParserEngine('local');
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open the selected file.');
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await loadBrowserFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await loadBrowserFile(file);
  };

  const handleParse = async () => {
    setError(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Upload a file or paste your story bible / outline text first.');
      return;
    }

    // DraftSuite JSON codices always use the instant exact local parser
    const isJson = trimmed.startsWith('{') && fileName?.toLowerCase().endsWith('.json');
    const useAI = parserEngine === 'ai' && canDraft && Boolean(onParseWithAI) && !isJson;

    setIsParsing(true);
    try {
      const result = useAI
        ? await onParseWithAI!(trimmed, mode)
        : parseStoryBibleLocal(trimmed, mode);

      if (!hasParsedBibleData(result)) {
        setError(
          useAI
            ? 'The AI could not find any Foundation sections or outline chapters in this text.'
            : mode === 'outline'
            ? 'No chapter outline entries were detected (expected headings like "Chapter 1: Title" or numbered items). Try "Parse with AI" if your outline is free-form.'
            : 'No structured sections were detected (expected headings like "## Premise", "## Cast", "## Outline", or "Chapter 1:"). Try "Parse with AI" for unstructured notes.'
        );
        return;
      }

      setParsed(result);
      setMergeOptions({
        includeStory: Boolean(result.story && Object.keys(result.story).length > 0),
        includeCast: Boolean(result.cast && result.cast.length > 0),
        castMode: project.characters.length > 0 ? 'append' : 'replace',
        includeOutline: Boolean(result.outline && Object.keys(result.outline).length > 0),
        outlineMode: project.outline.length > 0 ? 'append' : 'replace',
        includeBookSettings: Boolean(result.bookSettings && Object.keys(result.bookSettings).length > 0),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse document.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmImport = () => {
    if (!parsed) return;
    const { updates, importedLabels } = buildProjectUpdatesFromParsedBible(
      parsed,
      mergeOptions,
      project
    );
    if (Object.keys(updates).length === 0) {
      setError('Select at least one section to import.');
      return;
    }
    onApplyImport(updates, importedLabels);
    onClose();
  };

  const hasStory = Boolean(parsed?.story && Object.keys(parsed.story).length > 0);
  const hasCast = Boolean(parsed?.cast && parsed.cast.length > 0);
  const hasOutline = Boolean(parsed?.outline && Object.keys(parsed.outline).length > 0);
  const hasBookSettings = Boolean(parsed?.bookSettings && Object.keys(parsed.bookSettings).length > 0);
  const anySelected =
    (hasStory && mergeOptions.includeStory) ||
    (hasCast && mergeOptions.includeCast) ||
    (hasOutline && mergeOptions.includeOutline) ||
    (hasBookSettings && mergeOptions.includeBookSettings);

  return (
    <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {parsed
                ? 'Preview & Select Sections to Import'
                : mode === 'outline'
                ? 'Import Chapter Outline'
                : 'Import Story Bible / Book Codex'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {parsed
                ? `Choose which detected sections to bring into "${project.title || 'this book'}".`
                : 'Prefill Foundation tabs from an external .md, .txt, .docx, DraftSuite .json, or pasted text.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isParsing}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg transition-colors disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4 custom-scrollbar">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!parsed ? (
            <>
              {/* Import Scope Toggle */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setMode('full')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      mode === 'full'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Full Story Bible
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('outline')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      mode === 'outline'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Outline Only
                  </button>
                </div>

                {/* Parser Mode Selector (when AI is enabled) */}
                {canDraft && onParseWithAI && (
                  <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setParserEngine('local')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        parserEngine === 'local'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="Instant offline parser for structured Markdown, Word headings, outlines, or DraftSuite .json"
                    >
                      <Zap size={12} className="text-amber-500" />
                      Fast Local
                    </button>
                    <button
                      type="button"
                      onClick={() => setParserEngine('ai')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        parserEngine === 'ai'
                          ? 'bg-white text-indigo-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="Use your configured AI model to extract sections from unstructured notes or prose story bibles"
                    >
                      <Sparkles size={12} className="text-indigo-500" />
                      Parse with AI
                    </button>
                  </div>
                )}
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={handleChooseFileClick}
                className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50/60'
                    : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".md,.txt,.docx,.json,text/markdown,text/plain,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-2">
                  <Upload size={18} />
                </div>
                {fileName ? (
                  <p className="text-xs font-semibold text-indigo-700">
                    Loaded: {fileName}{' '}
                    <span className="font-normal text-slate-500">(click to replace)</span>
                  </p>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-slate-800">
                      Drop a file here or click to browse
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Supports Markdown (.md), Word (.docx), Plain Text (.txt), and DraftSuite Codex (.json)
                    </p>
                  </>
                )}
              </div>

              {/* Paste Box */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">
                    Or paste your {mode === 'outline' ? 'outline' : 'story bible'} text
                  </label>
                  {rawText.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText('');
                        setFileName(null);
                      }}
                      className="text-[11px] text-slate-400 hover:text-red-500 transition-colors"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  disabled={isParsing}
                  placeholder={
                    mode === 'outline'
                      ? 'Paste your chapter outline here (e.g., "Chapter 1: The Signal\nPOV: Mara\nMara discovers...")'
                      : 'Paste your story bible, character sheets, synopsis, or outline here...'
                  }
                  className="w-full h-44 p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:bg-white resize-y leading-relaxed"
                />
                {parserEngine === 'ai' && canDraft && (
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    AI mode maps unstructured notes, Notion/Scrivener exports, and prose into DraftSuite&apos;s Story, Cast, Outline, and Book Settings fields.
                  </p>
                )}
              </div>
            </>
          ) : (
            /* Step 2: Selective Preview */
            <div className="space-y-3">
              {/* Story Section */}
              {hasStory && (
                <label className="block p-4 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-50 cursor-pointer transition-colors">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={mergeOptions.includeStory}
                      onChange={(e) =>
                        setMergeOptions((prev) => ({ ...prev, includeStory: e.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <FileText size={14} className="text-blue-600" />
                        <span className="text-xs font-semibold text-slate-900">Story</span>
                        <span className="text-[10px] text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded-full">
                          {[
                            parsed.story?.premise ? 'Premise' : null,
                            parsed.story?.synopsis ? 'Synopsis' : null,
                            parsed.story?.previousBooksSummary ? 'Previous Books' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      {parsed.story?.premise && (
                        <p className="text-xs text-slate-600 line-clamp-2">
                          <span className="font-medium text-slate-700">Premise:</span> {parsed.story.premise}
                        </p>
                      )}
                      {parsed.story?.synopsis && (
                        <p className="text-xs text-slate-600 line-clamp-2 mt-1">
                          <span className="font-medium text-slate-700">Synopsis:</span> {parsed.story.synopsis}
                        </p>
                      )}
                    </div>
                  </div>
                </label>
              )}

              {/* Cast Section */}
              {hasCast && (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={mergeOptions.includeCast}
                      onChange={(e) =>
                        setMergeOptions((prev) => ({ ...prev, includeCast: e.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                        <div className="flex items-center gap-2">
                          <Users size={14} className="text-emerald-600" />
                          <span className="text-xs font-semibold text-slate-900">
                            Cast ({parsed.cast!.length}{' '}
                            {parsed.cast!.length === 1 ? 'character' : 'characters'})
                          </span>
                        </div>
                        {project.characters.length > 0 && mergeOptions.includeCast && (
                          <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setMergeOptions((prev) => ({ ...prev, castMode: 'append' }))}
                              className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                                mergeOptions.castMode === 'append'
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Add to existing ({project.characters.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setMergeOptions((prev) => ({ ...prev, castMode: 'replace' }))}
                              className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                                mergeOptions.castMode === 'replace'
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Replace
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {parsed.cast!.slice(0, 12).map((c, idx) => (
                          <span
                            key={idx}
                            className="text-[11px] px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700"
                          >
                            {c.name || 'Untitled'}
                            {c.role ? <span className="text-slate-400"> ({c.role})</span> : null}
                          </span>
                        ))}
                        {parsed.cast!.length > 12 && (
                          <span className="text-[11px] text-slate-500 px-1 py-0.5">
                            +{parsed.cast!.length - 12} more
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Outline Section */}
              {hasOutline && (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={mergeOptions.includeOutline}
                      onChange={(e) =>
                        setMergeOptions((prev) => ({ ...prev, includeOutline: e.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                        <div className="flex items-center gap-2">
                          <ListTree size={14} className="text-amber-600" />
                          <span className="text-xs font-semibold text-slate-900">
                            Outline
                            {parsed.outline?.chapters?.length
                              ? ` (${parsed.outline.chapters.length} ${
                                  parsed.outline.chapters.length === 1 ? 'chapter' : 'chapters'
                                })`
                              : ' Settings'}
                          </span>
                        </div>
                        {project.outline.length > 0 &&
                          parsed.outline?.chapters &&
                          parsed.outline.chapters.length > 0 &&
                          mergeOptions.includeOutline && (
                            <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200 text-[11px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setMergeOptions((prev) => ({ ...prev, outlineMode: 'append' }))
                                }
                                className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                                  mergeOptions.outlineMode === 'append'
                                    ? 'bg-indigo-600 text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Append after Ch. {project.outline.length}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setMergeOptions((prev) => ({ ...prev, outlineMode: 'replace' }))
                                }
                                className={`px-2 py-0.5 rounded-md font-medium transition-colors ${
                                  mergeOptions.outlineMode === 'replace'
                                    ? 'bg-indigo-600 text-white'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Replace
                              </button>
                            </div>
                          )}
                      </div>
                      {parsed.outline?.chapters && parsed.outline.chapters.length > 0 && (
                        <ul className="space-y-1 text-xs text-slate-600">
                          {parsed.outline.chapters.slice(0, 5).map((ch, idx) => (
                            <li key={idx} className="truncate">
                              <span className="font-semibold text-indigo-700">Ch {ch.chapterNumber}:</span>{' '}
                              {ch.title || 'Untitled'}
                              {ch.pov ? <span className="text-slate-400"> · POV: {ch.pov}</span> : null}
                            </li>
                          ))}
                          {parsed.outline.chapters.length > 5 && (
                            <li className="text-[11px] text-slate-400">
                              +{parsed.outline.chapters.length - 5} more chapters...
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Book Settings Section */}
              {hasBookSettings && (
                <label className="block p-4 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-50 cursor-pointer transition-colors">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={mergeOptions.includeBookSettings}
                      onChange={(e) =>
                        setMergeOptions((prev) => ({
                          ...prev,
                          includeBookSettings: e.target.checked,
                        }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <SlidersHorizontal size={14} className="text-purple-600" />
                        <span className="text-xs font-semibold text-slate-900">Book Settings</span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {[
                          parsed.bookSettings?.penName ? `Pen Name: ${parsed.bookSettings.penName}` : null,
                          parsed.bookSettings?.genre ? `Genre: ${parsed.bookSettings.genre}` : null,
                          parsed.bookSettings?.systemPrompt ? 'System Prompt' : null,
                          parsed.bookSettings?.craftRules ? 'Craft Rules' : null,
                          parsed.bookSettings?.antiSlop ? 'Banned Words' : null,
                          parsed.bookSettings?.antiPatterns ? 'Anti-Patterns' : null,
                          parsed.bookSettings?.sampleProse ? 'Sample Prose' : null,
                          parsed.bookSettings?.storySoFar ? 'Story Memory' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>
                </label>
              )}

              <p className="text-[11px] text-slate-500 pt-1">
                Unchecked sections and your drafted manuscript chapters will not be modified.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
          {parsed ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setParsed(null);
                  setError(null);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
              >
                <ChevronLeft size={14} />
                Back
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={!anySelected}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg shadow-sm transition-colors"
              >
                <Check size={14} />
                Import Selected Sections
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isParsing}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleParse}
                disabled={isParsing || !rawText.trim()}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 rounded-lg shadow-sm transition-colors"
              >
                {isParsing ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Parsing with AI... ({formatElapsedSeconds(elapsedSeconds)})
                  </>
                ) : parserEngine === 'ai' && canDraft && onParseWithAI ? (
                  <>
                    <Sparkles size={14} />
                    Parse with AI &amp; Preview
                  </>
                ) : (
                  <>
                    <Zap size={14} />
                    Parse &amp; Preview
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
