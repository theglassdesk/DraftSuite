'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AppSidebar } from '@/components/AppSidebar';
import { Workspace } from '@/components/Workspace';
import { SeriesWorkspace } from '@/components/SeriesWorkspace';
import { ChatWorkspace } from '@/components/ChatWorkspace';
import { SettingsModal } from '@/components/SettingsModal';
import { WelcomeModeModal } from '@/components/WelcomeModeModal';
import { TitleBar } from '@/components/TitleBar';
import { useStore, AppState } from '@/lib/store';
import { useAICapabilities } from '@/hooks/useAICapabilities';
import { PanelLeftOpen } from 'lucide-react';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('App ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = () => {
    try {
      localStorage.removeItem('autonovel_state');
    } catch { }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex items-center justify-center p-6 ds-app-backdrop">
          <div className="bg-white/80 dark:bg-[#0b142c]/95 backdrop-blur-xl p-8 rounded-2xl border border-white dark:border-indigo-400/25 shadow-2xl max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto text-xl font-bold">
              !
            </div>
            <h2 className="text-xl font-bold text-slate-800">Something went wrong</h2>
            <p className="text-xs text-slate-600 font-mono bg-slate-100 p-3 rounded-lg text-left overflow-x-auto max-h-32 border border-slate-200">
              {this.state.error?.message || 'An unexpected rendering error occurred.'}
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors"
              >
                Reload App
              </button>
              <button
                onClick={this.handleReset}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold rounded-lg transition-colors"
              >
                Reset Local State
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function Page() {
  const [showSettings, setShowSettings] = useState(false);
  const [welcomeDismissedForSession, setWelcomeDismissedForSession] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem('draftsuite_sidebar_collapsed') === 'true';
      } catch { }
    }
    return false;
  });

  const { state, createProject, setCurrentProject, importState } = useStore();
  const { canChat } = useAICapabilities();
  const showWelcomeModal = !state.settings.hideWelcomeModal && !welcomeDismissedForSession;

  const toggleSidebar = useCallback(() => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('draftsuite_sidebar_collapsed', String(next));
      } catch { }
      return next;
    });
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI) return;

    const unsubscribe = window.electronAPI.onMenuAction(async (action: string) => {
      if (action === 'open-settings') {
        setShowSettings(true);
      } else if (action === 'toggle-sidebar') {
        toggleSidebar();
      } else if (action === 'new-project') {
        const proj = createProject('Untitled Novel', '');
        setCurrentProject(proj.id);
      } else if (action === 'save-project') {
        if (window.electronAPI?.showSaveDialog) {
          const dateStr = new Date().toISOString().split('T')[0];
          await window.electronAPI.showSaveDialog({
            title: 'Save DraftSuite Project',
            defaultPath: `draftsuite_project_${dateStr}.json`,
            content: JSON.stringify(state, null, 2),
            filters: [{ name: 'DraftSuite Backup', extensions: ['json'] }],
          });
        }
      } else if (action === 'open-project') {
        if (window.electronAPI?.showOpenDialog) {
          const res = await window.electronAPI.showOpenDialog({
            title: 'Open DraftSuite Project Backup',
            filters: [{ name: 'DraftSuite Backup', extensions: ['json'] }],
          });
          if (res?.content) {
            try {
              const parsed = JSON.parse(res.content) as AppState;
              if (parsed && parsed.projects) {
                importState(parsed);
              }
            } catch (err) {
              console.error('Failed to parse opened file:', err);
            }
          }
        }
      }
    });

    return () => {
      unsubscribe?.();
    };
  }, [state, createProject, setCurrentProject, importState, toggleSidebar]);

  const currentTitle =
    canChat && state.currentView === 'chat'
      ? 'AI Assistant & Worldbuilding Chat'
      : state.currentView === 'series'
        ? state.series.find(s => s.id === state.currentSeriesId)?.title || 'Series Workspace'
        : state.projects.find(p => p.id === state.currentProjectId)?.title || 'DraftSuite';

  return (
    <ErrorBoundary>
          <div
            className="h-screen w-screen overflow-hidden flex flex-col font-sans text-slate-800 dark:text-slate-100 app-drag-region select-none ds-app-backdrop"
          >
            <TitleBar currentTitle={currentTitle} />
            <div className="flex-1 mx-6 mb-6 mt-0 bg-white/40 dark:bg-[#081024]/80 backdrop-blur-3xl rounded-2xl border border-white/40 dark:border-indigo-400/20 shadow-2xl flex overflow-hidden min-h-0 relative app-no-drag">
              <AppSidebar
                onOpenSettings={() => setShowSettings(true)}
                isCollapsed={isSidebarCollapsed}
                onToggleCollapse={toggleSidebar}
              />
              <div className="flex-1 flex flex-col min-w-0 h-full relative">
                {isSidebarCollapsed && (
                    <div className="absolute top-2.5 left-3 z-50 app-no-drag pointer-events-auto">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSidebar();
                        }}
                        className="flex items-center justify-center p-1.5 bg-white/80 dark:bg-[#0d1730]/90 hover:bg-white dark:hover:bg-[#142246] text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 rounded-lg shadow-xs border border-white/60 dark:border-indigo-400/25 backdrop-blur-md transition-all hover:scale-105 active:scale-95 app-no-drag cursor-pointer"
                        title="Expand Sidebar (⌘B)"
                      >
                        <PanelLeftOpen size={18} />
                      </button>
                    </div>
            )}
                    {canChat && state.currentView === 'chat' ? (
                      <ChatWorkspace isSidebarCollapsed={isSidebarCollapsed} />
                    ) : state.currentView === 'series' ? (
                      <SeriesWorkspace isSidebarCollapsed={isSidebarCollapsed} />
                    ) : (
                      <Workspace key={state.currentProjectId} isSidebarCollapsed={isSidebarCollapsed} />
                    )}
                  </div>
        </div>

              {showSettings && (
                <div className="app-no-drag select-auto">
                  <SettingsModal onClose={() => setShowSettings(false)} />
                </div>
              )}

              {showWelcomeModal && !showSettings && (
                <WelcomeModeModal onClose={() => setWelcomeDismissedForSession(true)} />
              )}
            </div>
          </ErrorBoundary>
          );
}
