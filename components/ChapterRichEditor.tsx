'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Bold, Italic, Wand2, X, Check, Loader2 } from 'lucide-react';
import {
  editorDomToMarkdown,
  inlineMarkdownToHtml,
  markdownToEditorHtml,
  rangeToMarkdown,
} from '@/lib/richMarkdown';

interface ChapterRichEditorProps {
  value: string;
  onChange: (nextMarkdown: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  canDraft: boolean;
  onRequestInlineEdit?: (selectedText: string, instruction: string) => Promise<string | null>;
}

interface ToolbarPosition {
  top: number;
  left: number;
  placement: 'above' | 'below';
}

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function ChapterRichEditor({
  value,
  onChange,
  readOnly = false,
  placeholder = 'Start writing your chapter here...',
  canDraft,
  onRequestInlineEdit,
}: ChapterRichEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLTextAreaElement>(null);

  // Tracks the last Markdown value serialized from the editor itself so internal edits
  // never overwrite innerHTML and jump the user's cursor.
  const lastSyncedMarkdownRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [toolbarPos, setToolbarPos] = useState<ToolbarPosition | null>(null);
  const [formatState, setFormatState] = useState({ bold: false, italic: false });
  const [selectedText, setSelectedText] = useState<string>('');
  const [highlightRects, setHighlightRects] = useState<HighlightRect[]>([]);

  const [showInlineEdit, setShowInlineEdit] = useState(false);
  const [inlineInstruction, setInlineInstruction] = useState('');
  const [isInlineEditing, setIsInlineEditing] = useState(false);
  const [pendingRevision, setPendingRevision] = useState<string | null>(null);

  // Sync external value changes (e.g. chapter switch, streaming, AI revision) into DOM
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (lastSyncedMarkdownRef.current === value) return;

    editor.innerHTML = markdownToEditorHtml(value);
    lastSyncedMarkdownRef.current = value;
  }, [value]);

  // Clear saved DOM range when entering readOnly (e.g. chapter streaming)
  useEffect(() => {
    if (readOnly) {
      savedRangeRef.current = null;
    }
  }, [readOnly]);

  const syncFromDom = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const md = editorDomToMarkdown(editor);
    lastSyncedMarkdownRef.current = md;
    onChange(md);
  }, [onChange]);

  const computeHighlightRects = useCallback((range: Range): HighlightRect[] => {
    const scrollArea = scrollAreaRef.current;
    if (!scrollArea) return [];
    const scrollRect = scrollArea.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects());
    return clientRects
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({
        top: r.top - scrollRect.top + scrollArea.scrollTop,
        left: r.left - scrollRect.left + scrollArea.scrollLeft,
        width: r.width,
        height: r.height,
      }));
  }, []);

  const updateToolbarFromSelection = useCallback(() => {
    if (readOnly || showInlineEdit || pendingRevision) return;

    const editor = editorRef.current;
    const container = containerRef.current;
    if (!editor || !container) return;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setToolbarPos(null);
      return;
    }

    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) {
      setToolbarPos(null);
      return;
    }

    const rawText = sel.toString();
    if (!rawText.trim()) {
      setToolbarPos(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setToolbarPos(null);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2 - containerRect.left;
    const toolbarHalfWidth = canDraft ? 115 : 52;
    const clampedLeft = Math.max(
      toolbarHalfWidth + 8,
      Math.min(containerRect.width - toolbarHalfWidth - 8, centerX)
    );

    const spaceAbove = rect.top - containerRect.top;
    const placement: 'above' | 'below' = spaceAbove > 54 ? 'above' : 'below';
    const top =
      placement === 'above'
        ? rect.top - containerRect.top - 46
        : rect.bottom - containerRect.top + 8;

    setToolbarPos({ top, left: clampedLeft, placement });
    setFormatState({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
    });
  }, [readOnly, showInlineEdit, pendingRevision, canDraft]);

  useEffect(() => {
    const handleSelectionChange = () => {
      updateToolbarFromSelection();
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [updateToolbarFromSelection]);

  const applyFormat = (command: 'bold' | 'italic') => {
    if (readOnly) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(command, false);
    syncFromDom();
    setFormatState({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
    });
    // Refresh toolbar position after formatting potentially shifts line wrapping
    requestAnimationFrame(() => updateToolbarFromSelection());
  };

  const handleOpenInlineEdit = () => {
    const sel = window.getSelection();
    const editor = editorRef.current;
    if (!sel || sel.rangeCount === 0 || !editor) return;

    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;

    const mdText = rangeToMarkdown(range).trim();
    if (!mdText) return;

    savedRangeRef.current = range.cloneRange();
    setSelectedText(mdText);
    setHighlightRects(computeHighlightRects(range));
    setToolbarPos(null);
    setShowInlineEdit(true);
    setInlineInstruction('');
    requestAnimationFrame(() => inlineInputRef.current?.focus());
  };

  const closeInlineEdit = () => {
    setShowInlineEdit(false);
    setPendingRevision(null);
    setInlineInstruction('');
    setSelectedText('');
    setHighlightRects([]);
    savedRangeRef.current = null;
  };

  const handleSubmitInlineEdit = async () => {
    if (!onRequestInlineEdit || !selectedText || !inlineInstruction.trim() || isInlineEditing) return;
    setIsInlineEditing(true);
    try {
      const revised = await onRequestInlineEdit(selectedText, inlineInstruction.trim());
      if (revised !== null) {
        setPendingRevision(revised);
        setShowInlineEdit(false);
      }
    } finally {
      setIsInlineEditing(false);
    }
  };

  const handleAcceptRevision = () => {
    const editor = editorRef.current;
    const savedRange = savedRangeRef.current;
    if (!editor || !savedRange || pendingRevision === null) {
      closeInlineEdit();
      return;
    }

    try {
      savedRange.deleteContents();
      const temp = document.createElement('div');
      const isMultiParagraph = /\n\s*\n/.test(pendingRevision);
      temp.innerHTML = isMultiParagraph
        ? markdownToEditorHtml(pendingRevision)
        : inlineMarkdownToHtml(pendingRevision);

      const frag = document.createDocumentFragment();
      while (temp.firstChild) {
        frag.appendChild(temp.firstChild);
      }
      savedRange.insertNode(frag);
      syncFromDom();
    } catch (err) {
      console.error('Failed to apply inline revision:', err);
    } finally {
      closeInlineEdit();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const isMod = e.metaKey || e.ctrlKey;
    if (isMod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormat('bold');
    } else if (isMod && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyFormat('italic');
    } else if (e.key === 'Escape') {
      setToolbarPos(null);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.preventDefault();

    const htmlData = e.clipboardData.getData('text/html');
    const plainData = e.clipboardData.getData('text/plain');

    let markdownText = plainData;
    if (htmlData) {
      const temp = document.createElement('div');
      temp.innerHTML = htmlData;
      const converted = editorDomToMarkdown(temp);
      if (converted.trim()) {
        markdownText = converted;
      }
    }

    if (!markdownText) return;

    const isMultiParagraph = /\n\s*\n/.test(markdownText);
    const cleanHtml = isMultiParagraph
      ? markdownToEditorHtml(markdownText)
      : inlineMarkdownToHtml(markdownText);
    document.execCommand('insertHTML', false, cleanHtml);
    syncFromDom();
  };

  const handleScroll = () => {
    if (toolbarPos) {
      updateToolbarFromSelection();
    }
    if (savedRangeRef.current && (showInlineEdit || pendingRevision)) {
      setHighlightRects(computeHighlightRects(savedRangeRef.current));
    }
  };

  const isEmpty = !value || value.trim() === '';

  return (
    <div ref={containerRef} className="relative w-full h-full">
      {/* Scrollable Editor Area */}
      <div
        ref={scrollAreaRef}
        onScroll={handleScroll}
        className="relative w-full h-full overflow-y-auto custom-scrollbar"
      >
        {/* Persistent Selection Highlight Overlay while Inline Edit / Review is open */}
        {!readOnly && highlightRects.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-0">
            {highlightRects.map((rect, idx) => (
              <div
                key={idx}
                style={{
                  top: `${rect.top}px`,
                  left: `${rect.left}px`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                }}
                className="absolute bg-indigo-200/70 dark:bg-indigo-500/35 rounded-sm"
              />
            ))}
          </div>
        )}

        {/* Placeholder */}
        {isEmpty && (
          <div className="pointer-events-none absolute top-0 left-0 font-serif text-lg leading-relaxed text-slate-400 select-none">
            {placeholder}
          </div>
        )}

        {/* Rich Text Surface */}
        <div
          ref={editorRef}
          contentEditable={!readOnly}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Chapter draft editor"
          onInput={syncFromDom}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onMouseUp={updateToolbarFromSelection}
          onKeyUp={updateToolbarFromSelection}
          className="relative z-10 min-h-full w-full outline-none font-serif text-slate-800 text-lg leading-relaxed break-words [&>p]:mb-4 [&>p:last-child]:mb-0 [&>div]:mb-4 [&>div:last-child]:mb-0 [&_strong]:font-bold [&_b]:font-bold [&_em]:italic [&_i]:italic"
        />
      </div>

      {/* Floating Selection Toolbar */}
      {toolbarPos && !readOnly && !showInlineEdit && !pendingRevision && (
        <div
          style={{ top: `${toolbarPos.top}px`, left: `${toolbarPos.left}px` }}
          className="absolute -translate-x-1/2 z-30 flex items-center gap-0.5 px-1.5 py-1 bg-slate-900 dark:bg-slate-800 text-white rounded-xl shadow-xl border border-slate-700/80 animate-in fade-in zoom-in-95 duration-100"
        >
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('bold');
            }}
            title="Bold (Cmd/Ctrl + B)"
            className={`p-1.5 rounded-lg transition-colors ${
              formatState.bold
                ? 'bg-indigo-500 text-white'
                : 'text-slate-200 hover:bg-white/15 hover:text-white'
            }`}
          >
            <Bold size={14} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              applyFormat('italic');
            }}
            title="Italic (Cmd/Ctrl + I)"
            className={`p-1.5 rounded-lg transition-colors ${
              formatState.italic
                ? 'bg-indigo-500 text-white'
                : 'text-slate-200 hover:bg-white/15 hover:text-white'
            }`}
          >
            <Italic size={14} strokeWidth={2.25} />
          </button>

          {canDraft && onRequestInlineEdit && (
            <>
              <div className="w-px h-4 bg-slate-700 mx-1" />
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleOpenInlineEdit();
                }}
                title="Inline Edit with AI"
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-indigo-200 hover:bg-indigo-500/30 hover:text-white transition-colors whitespace-nowrap"
              >
                <Wand2 size={13} />
                <span>Inline Edit</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Inline Edit Instruction Panel */}
      {canDraft && !readOnly && showInlineEdit && !pendingRevision && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-[92%] max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 p-4 animate-in slide-in-from-bottom-4 duration-200 z-30 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
              <Wand2 size={13} className="text-indigo-500" />
              Inline Edit Selection ({selectedText.length} chars)
            </span>
            <button
              type="button"
              onClick={closeInlineEdit}
              className="text-slate-400 hover:text-slate-600 transition-colors"
              disabled={isInlineEditing}
            >
              <X size={16} />
            </button>
          </div>
          <div className="flex gap-2 items-end">
            <textarea
              ref={inlineInputRef}
              value={inlineInstruction}
              onChange={(e) => setInlineInstruction(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmitInlineEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  closeInlineEdit();
                }
              }}
              placeholder="E.g., Tighten this dialogue, add sensory detail, or fix continuity..."
              className="flex-1 h-12 text-sm p-2 bg-slate-50 border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
              disabled={isInlineEditing}
            />
            <button
              type="button"
              onClick={handleSubmitInlineEdit}
              disabled={isInlineEditing || !inlineInstruction.trim()}
              className="h-12 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg disabled:opacity-50 transition-colors flex items-center justify-center min-w-[100px]"
            >
              {isInlineEditing ? <Loader2 size={16} className="animate-spin" /> : 'Revise'}
            </button>
          </div>
        </div>
      )}

      {/* Pending Revision Review Panel */}
      {canDraft && !readOnly && pendingRevision !== null && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-[92%] max-w-2xl bg-indigo-50 rounded-xl shadow-2xl border border-indigo-200 p-4 animate-in slide-in-from-bottom-4 duration-200 z-30 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-600 uppercase tracking-wider flex items-center gap-1">
              <Wand2 size={14} /> Review Revision
            </span>
            <button
              type="button"
              onClick={closeInlineEdit}
              className="text-slate-400 hover:text-slate-600 transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          <div
            className="bg-white p-3 rounded-lg text-sm text-slate-800 border border-indigo-100 max-h-40 overflow-y-auto font-serif leading-relaxed [&>p]:mb-2 [&>p:last-child]:mb-0 [&_strong]:font-bold [&_em]:italic"
            dangerouslySetInnerHTML={{
              __html: /\n\s*\n/.test(pendingRevision)
                ? markdownToEditorHtml(pendingRevision)
                : inlineMarkdownToHtml(pendingRevision),
            }}
          />

          <div className="flex justify-end gap-2 mt-1">
            <button
              type="button"
              onClick={() => setPendingRevision(null)}
              className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors"
            >
              Reject
            </button>
            <button
              type="button"
              onClick={handleAcceptRevision}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2"
            >
              <Check size={16} /> Accept &amp; Replace
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
