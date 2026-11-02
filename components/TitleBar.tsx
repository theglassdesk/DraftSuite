'use client';

import React, { useState, useEffect } from 'react';
import { Monitor } from 'lucide-react';

interface TitleBarProps {
  currentTitle?: string;
}

export function TitleBar({ currentTitle }: TitleBarProps) {
  const [isMac, setIsMac] = useState(false);
  const [displayCount, setDisplayCount] = useState(1);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI) return;

    setIsMac(window.electronAPI.platform === 'darwin');

    async function checkDisplays() {
      try {
        const info = await window.electronAPI?.getDisplays?.();
        if (info?.displays) {
          setDisplayCount(info.displays.length);
        }
      } catch {}
    }

    checkDisplays();
    const unsub = window.electronAPI.onDisplaysChanged?.(() => {
      checkDisplays();
    });

    return () => {
      unsub?.();
    };
  }, []);

  const handleDoubleClick = () => {
    if (typeof window !== 'undefined' && window.electronAPI?.maximizeWindow) {
      window.electronAPI.maximizeWindow();
    }
  };

  const handleMoveToNextDisplay = async () => {
    if (typeof window !== 'undefined' && window.electronAPI?.moveToNextDisplay) {
      await window.electronAPI.moveToNextDisplay();
    }
  };

  const displayTitle = currentTitle && currentTitle !== 'DraftSuite'
    ? `${currentTitle} — DraftSuite`
    : 'DraftSuite';

  return (
    <div
      onDoubleClick={handleDoubleClick}
      className={`h-9 w-full flex items-center justify-between px-3 select-none app-drag-region shrink-0 z-40 ${
        isMac ? 'pl-20' : 'pl-3'
      }`}
    >
      {/* Left spacing/balancer */}
      <div className="w-28 shrink-0 flex items-center app-no-drag" />

      {/* Center: Title / Window Drag Area */}
      <div className="flex-1 flex items-center justify-center text-xs font-medium text-slate-700/80 pointer-events-none truncate px-4">
        <span className="truncate">{displayTitle}</span>
      </div>

      {/* Right: Display Switcher (if secondary display detected) */}
      <div className="w-28 shrink-0 flex items-center justify-end app-no-drag pr-1">
        {displayCount > 1 && (
          <button
            onClick={handleMoveToNextDisplay}
            className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:text-indigo-600 bg-white/75 hover:bg-white rounded border border-white/80 hover:border-slate-200/80 shadow-2xs transition-all whitespace-nowrap app-no-drag cursor-pointer"
            title="Move Window to Secondary Screen (⌘⌥→)"
          >
            <Monitor size={11} className="text-indigo-600" />
            <span className="whitespace-nowrap">Move Screen</span>
          </button>
        )}
      </div>
    </div>
  );
}

