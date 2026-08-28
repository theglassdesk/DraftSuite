'use client';

import React, { useState, useEffect } from 'react';
import { AppSidebar } from '@/components/AppSidebar';
import { Workspace } from '@/components/Workspace';
import { SeriesWorkspace } from '@/components/SeriesWorkspace';
import { ChatWorkspace } from '@/components/ChatWorkspace';
import { SettingsModal } from '@/components/SettingsModal';
import { useStore, AppState } from '@/lib/store';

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
            title: 'Save AutoNovel Project',
            defaultPath: `autonovel_project_${dateStr}.json`,
            content: JSON.stringify(state, null, 2),
            filters: [{ name: 'AutoNovel Backup', extensions: ['json'] }],
          });
        }
      } else if (action === 'open-project') {
        if (window.electronAPI?.showOpenDialog) {
          const res = await window.electronAPI.showOpenDialog({
            title: 'Open AutoNovel Project Backup',
            filters: [{ name: 'AutoNovel Backup', extensions: ['json'] }],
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
    <div className="h-screen w-screen overflow-hidden flex flex-col font-sans text-slate-800" style={{ background: 'radial-gradient(circle at top left, #a5b4fc, #e0e7ff 30%, #fef3c7 70%, #fda4af)' }}>
      <div className="flex-1 m-6 bg-white/40 backdrop-blur-3xl rounded-2xl border border-white/40 shadow-2xl flex overflow-hidden min-h-0">
        <AppSidebar onOpenSettings={() => setShowSettings(true)} />
        {state.currentView === 'chat' ? <ChatWorkspace /> : state.currentView === 'series' ? <SeriesWorkspace /> : <Workspace key={state.currentProjectId} />}
      </div>
      
      {showSettings && (
        <SettingsModal onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}
