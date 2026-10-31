import React, { useState } from 'react';
import { useStore } from '@/lib/store';
import { parseManuscript, ParsedManuscript } from '@/lib/manuscriptParser';
import { X, Upload, FileText, CheckCircle2, AlertTriangle, Book, Library, Plus, HelpCircle, AlertCircle } from 'lucide-react';

interface ImportManuscriptModalProps {
  onClose: () => void;
  initialSeriesId?: string;
  initialProjectId?: string;
}

export function ImportManuscriptModal({ onClose, initialSeriesId, initialProjectId }: ImportManuscriptModalProps) {
  const { state, importManuscript } = useStore();

  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedManuscript | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showFormatGuide, setShowFormatGuide] = useState(false);

  // Form options
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(initialSeriesId || state.currentSeriesId || '');
  const [targetType, setTargetType] = useState<'new' | 'existing'>(initialProjectId ? 'existing' : 'new');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectId || '');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [bookTitle, setBookTitle] = useState<string>('');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    processFile(selected);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const selected = e.dataTransfer.files?.[0];
    if (!selected) return;
    processFile(selected);
  };

  const processFile = (selectedFile: File) => {
    setError(null);
    setFile(selectedFile);

    const filename = selectedFile.name.toLowerCase();
    const isMd = filename.endsWith('.md') || filename.endsWith('.markdown');

    if (!isMd) {
      setShowFormatGuide(true);
      setError('Selected file does not have a .md extension. Manuscripts must be a .md file formatted with ## chapter headings.');
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        if (!text) {
          setError('The selected file appears to be empty.');
          return;
        }

        const result = parseManuscript(text, selectedFile.name);
        setParsed(result);
        setBookTitle(result.bookTitle);

        if (result.chapters.length === 0) {
          setShowFormatGuide(true);
          setError('No "## " chapter headers were found in this file. Imports must be a .md file with ## chapter headings (e.g. ## Chapter 1).');
        }
      } catch (err: any) {
        console.error('Manuscript parse error:', err);
        setError('Failed to parse the file. Please ensure it is a valid markdown (.md) document.');
      }
    };
    reader.readAsText(selectedFile);
  };

  const handleImport = () => {
    if (!parsed || parsed.chapters.length === 0) return;

    try {
      importManuscript({
        title: bookTitle || parsed.bookTitle || 'Imported Novel',
        chapters: parsed.chapters,
        seriesId: selectedSeriesId || undefined,
        targetProjectId: targetType === 'existing' ? selectedProjectId : undefined,
        importMode
      });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to import manuscript.');
    }
  };

  // Filter books by selected series or all books
  const availableBooks = selectedSeriesId
    ? state.projects.filter(p => p.seriesId === selectedSeriesId)
    : state.projects;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 backdrop-blur-md p-4 animate-in fade-in duration-200 app-no-drag select-auto">
      <div className="bg-white/95 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-white/60 app-no-drag select-auto">

        {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 bg-slate-50/50 shrink-0 app-no-drag">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                  <Upload size={18} />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Import Manuscript (.md)</h2>
                  <p className="text-xs text-slate-500">Import markdown chapters into Drafting section</p>
                </div>
              </div>
                <button onClick={onClose} className="p-1.5 hover:bg-slate-200/60 rounded-lg text-slate-400 hover:text-slate-700 transition-colors app-no-drag cursor-pointer">
                  <X size={18} />
                </button>
            </div>

            {/* Content Area */}
            <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar flex-1 app-no-drag select-auto">

              {/* Format Requirement Banner */}
              <div className="p-3.5 bg-amber-50/90 border border-amber-200 rounded-xl flex items-start justify-between gap-3 text-amber-900 text-xs shadow-sm">
                <div className="flex items-start gap-2.5">
                  <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-amber-950">Import Format Requirement:</p>
                    <p className="text-amber-900 mt-0.5">
                      Manuscripts <strong>must have a <code className="bg-amber-100 px-1 py-0.5 rounded font-mono text-amber-950 font-bold">.md</code> extension</strong> and be formatted with <code className="bg-amber-100 px-1 py-0.5 rounded font-mono text-amber-950 font-bold">##</code> headers for each chapter to be parsed correctly.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFormatGuide(true)}
                  className="flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:text-amber-950 underline shrink-0 mt-0.5"
                >
                  <HelpCircle size={13} /> Formatting Guide
                </button>
              </div>

              {/* File Select / Dropzone */}
              {!file ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  className="border-2 border-dashed border-indigo-200 hover:border-indigo-400 bg-indigo-50/30 hover:bg-indigo-50/60 rounded-xl p-8 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 group"
                >
                  <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center group-hover:scale-110 transition-transform">
                    <FileText size={24} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-800">Click to select or drag & drop manuscript file</p>
                    <p className="text-xs text-slate-500 mt-1">Supports Markdown (.md) with <code className="bg-slate-200 px-1 py-0.5 rounded text-indigo-700 font-mono">##</code> chapter headers</p>
                  </div>
                  <label className="mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg shadow-sm cursor-pointer transition-colors">
                    Choose .md File
                    <input type="file" accept=".md,.markdown,.txt" className="hidden" onChange={handleFileChange} />
                  </label>
                </div>
              ) : (
                <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText size={20} className="text-indigo-600 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{file.name}</p>
                      <p className="text-xs text-slate-500">{(file.size / 1024).toFixed(1)} KB</p>
                    </div>
                  </div>
                  <label className="text-xs text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer hover:underline shrink-0">
                    Change File
                    <input type="file" accept=".md,.markdown,.txt" className="hidden" onChange={handleFileChange} />
                  </label>
                </div>
              )}

              {error && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3 text-amber-800 text-xs">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {parsed && parsed.chapters.length > 0 && (
                <>
                  {/* Parsed Summary & Title */}
                  <div className="space-y-4 pt-2 border-t border-slate-200/60">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">Book Title</label>
                        <input
                          type="text"
                          value={bookTitle}
                          onChange={(e) => setBookTitle(e.target.value)}
                          placeholder="Title of Book"
                          className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none font-medium bg-white"
                        />
                      </div>
                      <div className="flex items-center gap-3 bg-slate-100/80 p-3 rounded-lg border border-slate-200 shrink-0">
                        <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-slate-800">{parsed.chapters.length} Chapters Found</p>
                          <p className="text-[11px] text-slate-500">{parsed.totalWordCount.toLocaleString()} words total</p>
                        </div>
                      </div>
                    </div>

                    {/* Chapter List Preview */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1.5">Parsed Chapters Preview</label>
                      <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl bg-slate-50/50 divide-y divide-slate-200/60 custom-scrollbar">
                        {parsed.chapters.map((ch) => (
                          <div key={ch.id} className="p-3 text-xs flex flex-col gap-1 hover:bg-white transition-colors">
                            <div className="flex justify-between items-center">
                              <span className="font-semibold text-slate-900">
                                Chapter {ch.chapterNumber}: {ch.title}
                              </span>
                              <span className="text-slate-500 font-mono text-[11px]">{ch.wordCount.toLocaleString()} words</span>
                            </div>
                            <p className="text-slate-500 line-clamp-1 italic text-[11px]">
                              {ch.content ? ch.content.substring(0, 120) + '...' : '(Empty chapter content)'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Target Configuration */}
                  <div className="space-y-4 pt-4 border-t border-slate-200/60">
                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Import Target & Options</h3>

                    {/* Series Selection */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Target Series</label>
                      <select
                        value={selectedSeriesId}
                        onChange={(e) => {
                          setSelectedSeriesId(e.target.value);
                          setSelectedProjectId('');
                        }}
                        className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white"
                      >
                        <option value="">-- No Series (Standalone Novel) --</option>
                        {state.series.map(s => (
                          <option key={s.id} value={s.id}>{s.title || 'Untitled Series'}</option>
                        ))}
                      </select>
                    </div>

                    {/* Target Book Type: New vs Existing */}
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setTargetType('new')}
                        className={`p-3 rounded-xl border text-left flex items-start gap-3 transition-all ${targetType === 'new'
                            ? 'border-indigo-500 bg-indigo-50/50 text-indigo-900 ring-2 ring-indigo-500/20'
                            : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-white'
                          }`}
                      >
                        <Plus size={18} className={targetType === 'new' ? 'text-indigo-600 mt-0.5' : 'text-slate-400 mt-0.5'} />
                        <div>
                          <p className="text-xs font-bold">Create New Book</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">Creates a new book project in the series</p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTargetType('existing')}
                        disabled={availableBooks.length === 0}
                        className={`p-3 rounded-xl border text-left flex items-start gap-3 transition-all ${targetType === 'existing'
                            ? 'border-indigo-500 bg-indigo-50/50 text-indigo-900 ring-2 ring-indigo-500/20'
                            : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-white disabled:opacity-50'
                          }`}
                      >
                        <Book size={18} className={targetType === 'existing' ? 'text-indigo-600 mt-0.5' : 'text-slate-400 mt-0.5'} />
                        <div>
                          <p className="text-xs font-bold">Import into Existing Book</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {availableBooks.length > 0 ? `Choose from ${availableBooks.length} book(s)` : 'No existing books in selection'}
                          </p>
                        </div>
                      </button>
                    </div>

                    {/* Existing Book Selection */}
                    {targetType === 'existing' && availableBooks.length > 0 && (
                      <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Select Target Book</label>
                          <select
                            value={selectedProjectId}
                            onChange={(e) => setSelectedProjectId(e.target.value)}
                            className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white font-medium"
                          >
                            <option value="" disabled>-- Select a Book --</option>
                            {availableBooks.map(b => (
                              <option key={b.id} value={b.id}>{b.title || 'Untitled Book'} ({b.chapters.length} existing chapters)</option>
                            ))}
                          </select>
                        </div>

                        {/* Import Mode: Replace vs Append */}
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Import Action Mode</label>
                          <div className="flex gap-4">
                            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                              <input
                                type="radio"
                                name="importMode"
                                value="replace"
                                checked={importMode === 'replace'}
                                onChange={() => setImportMode('replace')}
                                className="text-indigo-600 focus:ring-indigo-500"
                              />
                              Replace existing chapters (Recommended)
                            </label>
                            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                              <input
                                type="radio"
                                name="importMode"
                                value="append"
                                checked={importMode === 'append'}
                                onChange={() => setImportMode('append')}
                                className="text-indigo-600 focus:ring-indigo-500"
                              />
                              Append after existing chapters
                            </label>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200/80 bg-slate-50/50 shrink-0">
              <button
                onClick={onClose}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleImport}
                disabled={!parsed || parsed.chapters.length === 0 || (targetType === 'existing' && !selectedProjectId)}
                className="flex items-center gap-2 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-200 text-xs font-medium rounded-lg disabled:opacity-50 transition-all"
              >
                <Upload size={14} />
                Import {parsed?.chapters.length || 0} Chapters to Drafting
              </button>
            </div>

          </div>

          {/* Formatting Guide Popup Modal */}
          {showFormatGuide && (
            <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 animate-in fade-in duration-150 app-no-drag select-auto">
              <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 border border-slate-200 space-y-4 app-no-drag select-auto">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 text-indigo-600">
                    <FileText size={20} />
                    <h3 className="font-bold text-slate-900 text-sm">Markdown (.md) Format Requirement</h3>
                  </div>
                  <button
                    onClick={() => setShowFormatGuide(false)}
                    className="p-1 hover:bg-slate-100 rounded-md text-slate-400 hover:text-slate-600"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5 text-amber-950">
                      <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                      Must be a .md file with ## chapter headings
                    </p>
                    <p className="text-[11px]">
                      To successfully split your manuscript into chapters, the app scans for level-2 headings starting with <code className="bg-amber-100 px-1 py-0.5 rounded font-mono font-bold text-amber-900">##</code>.
                    </p>
                  </div>

                  <p className="font-semibold text-slate-800">Example File Structure:</p>
                  <div className="p-3 bg-slate-900 text-slate-100 rounded-xl font-mono text-[11px] space-y-2 overflow-x-auto">
                    <p className="text-indigo-400"># Book Title (Optional)</p>
                    <br />
                    <p className="text-emerald-400">## Chapter 1: The Beginning</p>
                    <p className="text-slate-400">First chapter paragraph text goes here...</p>
                    <br />
                    <p className="text-emerald-400">## Chapter 2: Into the Wild</p>
                    <p className="text-slate-400">Second chapter paragraph text goes here...</p>
                  </div>

                  <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-500">
                    <li>Headers like <code className="bg-slate-100 px-1 rounded font-mono">## Chapter 1: Title</code> or <code className="bg-slate-100 px-1 rounded font-mono">## 1. Title</code> will extract the chapter number and title.</li>
                    <li>The file extension must be <code className="bg-slate-100 px-1 rounded font-mono text-indigo-600 font-semibold">.md</code> or <code className="bg-slate-100 px-1 rounded font-mono">.markdown</code>.</li>
                  </ul>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    onClick={() => setShowFormatGuide(false)}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors"
                  >
                    Got It
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        );
}
