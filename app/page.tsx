'use client';

import React, { useState, useEffect } from 'react';
import { AppSidebar } from '@/components/AppSidebar';
import { Workspace } from '@/components/Workspace';
import { SeriesWorkspace } from '@/components/SeriesWorkspace';
import { ChatWorkspace } from '@/components/ChatWorkspace';
import { SettingsModal } from '@/components/SettingsModal';
import { useStore, AppState } from '@/lib/store';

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
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen flex items-center justify-center p-6" style={{ background: 'radial-gradient(circle at top left, #a5b4fc, #e0e7ff 30%, #fef3c7 70%, #fda4af)' }}>
          <div className="bg-white/80 backdrop-blur-xl p-8 rounded-2xl border border-white shadow-2xl max-w-md w-full text-center space-y-4">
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
  const { state, createProject, setCurrentProject, importState } = useStore();

  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI) return;

    const unsubscribe = window.electronAPI.onMenuAction(async (action: string) => {
      if (action === 'open-settings') {
        setShowSettings(true);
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
  }, [state, createProject, setCurrentProject, importState]);

  return (
    <ErrorBoundary>
      <div className="h-screen w-screen overflow-hidden flex flex-col font-sans text-slate-800" style={{ background: 'radial-gradient(circle at top left, #a5b4fc, #e0e7ff 30%, #fef3c7 70%, #fda4af)' }}>
        <div className="flex-1 m-6 bg-white/40 backdrop-blur-3xl rounded-2xl border border-white/40 shadow-2xl flex overflow-hidden min-h-0">
          <AppSidebar onOpenSettings={() => setShowSettings(true)} />
          {state.currentView === 'chat' ? <ChatWorkspace /> : state.currentView === 'series' ? <SeriesWorkspace /> : <Workspace key={state.currentProjectId} />}
        </div>
        
        {showSettings && (
          <SettingsModal onClose={() => setShowSettings(false)} />
        )}
      </div>
    </ErrorBoundary>
  );
}
