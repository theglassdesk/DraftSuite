'use client';

import React, { useState } from 'react';
import { useStore } from '@/lib/store';
import { showConfirm } from '@/lib/dialogs';
import { useAICapabilities } from '@/hooks/useAICapabilities';
import { Settings, Plus, Book, ChevronRight, ChevronDown, Trash2, Library, Folder, MessageSquare, Upload, PanelLeftClose, Sun, Moon } from 'lucide-react';
import { ImportManuscriptModal } from './ImportManuscriptModal';

interface AppSidebarProps {
  onOpenSettings: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function AppSidebar({ onOpenSettings, isCollapsed = false, onToggleCollapse }: AppSidebarProps) {
  const { state, setCurrentProject, setCurrentSeries, createProject, createSeries, deleteProject, deleteSeries, createChatSession, deleteChatSession, setCurrentChatSession, updateSettings } = useStore();
  const { canChat } = useAICapabilities();
  const isDarkTheme = state.settings.theme === 'dark' || (
    state.settings.theme === 'system' &&
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const handleToggleTheme = () => {
    updateSettings({ theme: isDarkTheme ? 'light' : 'dark' });
  };
  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>({});
  const [showImportModal, setShowImportModal] = useState(false);
  const [importSeriesTarget, setImportSeriesTarget] = useState<string | undefined>(undefined);
  const [sectionsCollapsed, setSectionsCollapsed] = useState({
    series: false,
    standalone: false,
    chats: false,
  });

  const handleNewProject = () => {
    const title = 'Untitled Novel';
    const proj = createProject(title, '');
    setCurrentProject(proj.id);
  };

  const handleNewSeries = () => {
    const title = 'New Series';
    const series = createSeries(title, '');
    setCurrentSeries(series.id);
  };

  const handleNewBookInSeries = (seriesId: string) => {
    const title = 'Untitled Book';
    const proj = createProject(title, '', seriesId);
    setCurrentProject(proj.id);
    setExpandedSeries(prev => ({ ...prev, [seriesId]: true }));
  };

  const toggleSeries = (seriesId: string) => {
    setExpandedSeries(prev => ({ ...prev, [seriesId]: !prev[seriesId] }));
  };

  const toggleSection = (key: 'series' | 'standalone' | 'chats') => {
    setSectionsCollapsed(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const standaloneProjects = state.projects.filter(p => !p.seriesId);

  return (
    <div
      className={`bg-slate-900/10 dark:bg-[#050b1c]/90 backdrop-blur-md flex flex-col h-full overflow-hidden select-none transition-all duration-300 ease-in-out shrink-0 ${
        isCollapsed ? 'w-0 opacity-0 border-r-0 pointer-events-none' : 'w-64 opacity-100 border-r border-white/20 dark:border-indigo-400/15'
      }`}
    >
      <div className="w-64 flex flex-col h-full">
        {/* App Header */}
        <div className="h-14 flex items-center justify-between px-4 gap-2.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 shadow-sm border border-purple-500/20">
              <img src="/logo.png" alt="DraftSuite Logo" className="w-full h-full object-cover" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-semibold text-sm text-slate-800 tracking-tight leading-tight truncate">DraftSuite</span>
              <span className="text-[10px] text-slate-500 font-medium tracking-wide uppercase truncate">Workspace</span>
            </div>
          </div>

          {onToggleCollapse && (
            <button
              onClick={onToggleCollapse}
              className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-white/40 rounded-lg transition-colors app-no-drag shrink-0"
              title="Collapse Sidebar (⌘B)"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-4 space-y-6">
          
          {/* SERIES SECTION */}
          <div>
            <div className="px-2 flex items-center justify-between mb-2">
              <button
                onClick={() => toggleSection('series')}
                className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 uppercase tracking-wider transition-colors"
                title={sectionsCollapsed.series ? "Expand Series" : "Collapse Series"}
              >
                {sectionsCollapsed.series ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                <span>Series</span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => {
                    setImportSeriesTarget(undefined);
                    setShowImportModal(true);
                  }}
                  className="text-slate-400 hover:text-indigo-600 transition-colors"
                  title="Import Manuscript (.md)"
                >
                  <Upload size={14} />
                </button>
                <button onClick={handleNewSeries} className="text-slate-400 hover:text-slate-900 transition-colors" title="New Series">
                  <Plus size={14} />
                </button>
              </div>
            </div>
            {!sectionsCollapsed.series && (
              <div className="space-y-1">
                {state.series.length === 0 && (
                  <div className="px-2 py-1 text-xs text-slate-500 italic">No series yet.</div>
                )}
                {state.series.map(s => {
                  const isExpanded = expandedSeries[s.id] !== false; // default true
                  const seriesBooks = state.projects.filter(p => p.seriesId === s.id);
                  
                  return (
                    <div key={s.id} className="w-full">
                      <div className="group flex items-center gap-1 w-full">
                        <button
                          onClick={() => toggleSeries(s.id)}
                          className="p-1 text-slate-500 hover:text-slate-800 transition-colors"
                        >
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                        <button
                          onClick={() => setCurrentSeries(s.id)}
                          className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors ${
                            state.currentView === 'series' && state.currentSeriesId === s.id 
                              ? 'bg-white/30 text-slate-900 shadow-sm' 
                              : 'text-slate-600 hover:bg-white/20'
                          }`}
                        >
                          <Library size={14} className={state.currentView === 'series' && state.currentSeriesId === s.id ? 'text-indigo-600 shrink-0' : 'text-slate-500 shrink-0'} />
                          <span className="truncate text-left font-medium">{s.title || 'Untitled Series'}</span>
                        </button>
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (await showConfirm('Delete this series? Books inside will become standalone novels.', { type: 'warning' })) {
                              deleteSeries(s.id);
                            }
                          }}
                          className="p-1.5 text-slate-400/50 hover:text-red-500 hover:bg-white/30 rounded-md transition-all shrink-0 opacity-0 group-hover:opacity-100"
                          title="Delete Series"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="ml-6 mt-1 space-y-1 border-l-2 border-slate-300/30 pl-2">
                          {seriesBooks.map(p => (
                            <div key={p.id} className="group flex items-center gap-1 w-full">
                              <button
                                onClick={() => setCurrentProject(p.id)}
                                className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1 rounded-md text-sm transition-colors ${
                                  state.currentView === 'project' && state.currentProjectId === p.id 
                                    ? 'bg-white/30 text-slate-900 shadow-sm' 
                                    : 'text-slate-600 hover:bg-white/20'
                                }`}
                              >
                                <Book size={12} className={state.currentView === 'project' && state.currentProjectId === p.id ? 'text-indigo-600 shrink-0' : 'text-slate-400 shrink-0'} />
                                <span className="truncate text-left text-xs">{p.title || 'Untitled'}</span>
                              </button>
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (await showConfirm('Delete this book?', { type: 'warning' })) deleteProject(p.id);
                                }}
                                className="p-1 text-slate-400/50 hover:text-red-500 hover:bg-white/30 rounded-md transition-all shrink-0 opacity-0 group-hover:opacity-100"
                                title="Delete Book"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                          <button
                            onClick={() => handleNewBookInSeries(s.id)}
                            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-xs text-slate-400 hover:text-slate-800 hover:bg-white/20 transition-colors"
                          >
                            <Plus size={12} />
                            <span>Add Book</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* STANDALONE NOVELS SECTION */}
          <div>
            <div className="px-2 flex items-center justify-between mb-2">
              <button
                onClick={() => toggleSection('standalone')}
                className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 uppercase tracking-wider transition-colors"
                title={sectionsCollapsed.standalone ? "Expand Standalone Novels" : "Collapse Standalone Novels"}
              >
                {sectionsCollapsed.standalone ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                <span>Standalone Novels</span>
              </button>
              <button onClick={handleNewProject} className="text-slate-400 hover:text-slate-900 transition-colors" title="New Standalone Novel">
                <Plus size={14} />
              </button>
            </div>
            {!sectionsCollapsed.standalone && (
              <div className="space-y-1">
                {standaloneProjects.length === 0 && (
                  <div className="px-2 py-1 text-xs text-slate-500 italic">No standalone novels.</div>
                )}
                {standaloneProjects.map(p => (
                  <div key={p.id} className="group flex items-center gap-1 w-full">
                    <button
                      onClick={() => setCurrentProject(p.id)}
                      className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors ${
                        state.currentView === 'project' && state.currentProjectId === p.id 
                          ? 'bg-white/30 text-slate-900 shadow-sm' 
                          : 'text-slate-600 hover:bg-white/20'
                      }`}
                    >
                      <Book size={14} className={state.currentView === 'project' && state.currentProjectId === p.id ? 'text-indigo-600 shrink-0' : 'text-slate-500 shrink-0'} />
                      <span className="truncate text-left">{p.title || 'Untitled'}</span>
                    </button>
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (await showConfirm("Are you sure? This can't be undone.", { type: 'warning' })) {
                          deleteProject(p.id);
                        }
                      }}
                      className="p-1.5 text-slate-400/50 hover:text-red-500 hover:bg-white/30 rounded-md transition-all shrink-0 opacity-0 group-hover:opacity-100"
                      title="Delete Novel"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* PLANNING CHATS SECTION */}
          {canChat && (
          <div>
            <div className="px-2 flex items-center justify-between mb-2">
              <button
                onClick={() => toggleSection('chats')}
                className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 uppercase tracking-wider transition-colors"
                title={sectionsCollapsed.chats ? "Expand Planning Chats" : "Collapse Planning Chats"}
              >
                {sectionsCollapsed.chats ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                <span>Planning Chats</span>
              </button>
              <button onClick={createChatSession} className="text-slate-400 hover:text-slate-900 transition-colors" title="New Chat Session">
                <Plus size={14} />
              </button>
            </div>
            {!sectionsCollapsed.chats && (
              <div className="space-y-1">
                {state.chatSessions.length === 0 && (
                  <div className="px-2 py-1 text-xs text-slate-500 italic">No chat sessions.</div>
                )}
                {state.chatSessions.map(c => (
                  <div key={c.id} className="group flex items-center gap-1 w-full">
                    <button
                      onClick={() => setCurrentChatSession(c.id)}
                      className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors ${
                        state.currentView === 'chat' && state.currentChatId === c.id 
                          ? 'bg-white/30 text-slate-900 shadow-sm' 
                          : 'text-slate-600 hover:bg-white/20'
                      }`}
                    >
                      <MessageSquare size={14} className={state.currentView === 'chat' && state.currentChatId === c.id ? 'text-indigo-600 shrink-0' : 'text-slate-500 shrink-0'} />
                      <span className="truncate text-left">{c.title || 'Untitled Chat'}</span>
                    </button>
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (await showConfirm('Delete this chat session?', { type: 'warning' })) {
                          deleteChatSession(c.id);
                        }
                      }}
                      className="p-1.5 text-slate-400/50 hover:text-red-500 hover:bg-white/30 rounded-md transition-all shrink-0 opacity-0 group-hover:opacity-100"
                      title="Delete Chat"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

        </div>

        <div className="mt-auto p-3 border-t border-white/20 dark:border-indigo-300/15 shrink-0 flex items-center gap-1.5">
          <button
            onClick={onOpenSettings}
            className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-slate-600 dark:text-slate-300 hover:bg-white/20 dark:hover:bg-[#132042] transition-colors cursor-pointer"
          >
            <Settings size={14} />
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={handleToggleTheme}
            className="p-2 rounded-lg text-slate-600 dark:text-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-200 hover:bg-white/30 dark:hover:bg-[#132042] transition-colors shrink-0 cursor-pointer"
            title={isDarkTheme ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={isDarkTheme ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {isDarkTheme ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>

        {showImportModal && (
          <ImportManuscriptModal
            initialSeriesId={importSeriesTarget}
            onClose={() => setShowImportModal(false)}
          />
        )}
      </div>
    </div>
  );
}
