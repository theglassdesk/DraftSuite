'use client';

import React, { useState } from 'react';
import { useStore, AISettings } from '@/lib/store';
import { Sparkles, Feather, Sliders, MessageSquare, PenTool, Wand2, Check } from 'lucide-react';

type ModePreset = 'full' | 'none' | 'custom';

function detectInitialPreset(ai: AISettings): ModePreset {
  if (!ai.enabled || (!ai.planningChat && !ai.drafting && !ai.editing)) {
    return 'none';
  }
  if (ai.planningChat && ai.drafting && ai.editing) {
    return 'full';
  }
  return 'custom';
}

export function WelcomeModeModal({ onClose }: { onClose: () => void }) {
  const { state, updateSettings } = useStore();
  const currentAI: AISettings = state.settings.ai ?? {
    enabled: true,
    planningChat: true,
    drafting: true,
    editing: true,
  };

  const [preset, setPreset] = useState<ModePreset>(() => detectInitialPreset(currentAI));
  const [customModules, setCustomModules] = useState({
    planningChat: currentAI.planningChat,
    drafting: currentAI.drafting,
    editing: currentAI.editing,
  });

  const buildAISettings = (): AISettings => {
    if (preset === 'full') {
      return { enabled: true, planningChat: true, drafting: true, editing: true };
    }
    if (preset === 'none') {
      return { enabled: false, planningChat: false, drafting: false, editing: false };
    }
    const anyOn = customModules.planningChat || customModules.drafting || customModules.editing;
    return {
      enabled: anyOn,
      planningChat: customModules.planningChat,
      drafting: customModules.drafting,
      editing: customModules.editing,
    };
  };

  const handleContinue = (dontShowAgain: boolean) => {
    updateSettings({
      ai: buildAISettings(),
      ...(dontShowAgain ? { hideWelcomeModal: true } : {}),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-[#020512]/70 backdrop-blur-sm p-4 app-no-drag select-auto">
      <div className="bg-white dark:bg-[#0b142c] rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden border border-slate-200 dark:border-indigo-400/25 animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-slate-100 dark:border-indigo-400/15 bg-gradient-to-br from-indigo-50/60 via-white to-amber-50/40 dark:from-[#101c3d] dark:via-[#0b142c] dark:to-[#13173a]">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 shadow-sm border border-purple-500/20">
              <img src="/logo.png" alt="DraftSuite Logo" className="w-full h-full object-cover" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 tracking-tight">Welcome to DraftSuite</h2>
              <p className="text-xs text-slate-500">Choose how you want to write today. You can change this anytime in Settings.</p>
            </div>
          </div>
        </div>

        {/* Mode Cards */}
        <div className="p-6 space-y-3">
          {/* Preset 1: Pure Writing Mode (No AI) */}
          <button
            type="button"
            onClick={() => setPreset('none')}
            className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-start gap-3.5 cursor-pointer ${
              preset === 'none'
                ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-500/15 shadow-sm'
                : 'border-slate-200 dark:border-indigo-400/15 hover:border-slate-300 dark:hover:border-indigo-400/35 bg-white dark:bg-[#081024]'
            }`}
          >
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              preset === 'none' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
            }`}>
              <Feather size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">Pure Writing Mode (No AI)</span>
                {preset === 'none' && <Check size={16} className="text-indigo-600 shrink-0" />}
              </div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Distraction-free human writing with local manuscript stats, find &amp; replace, and crutch-word analysis. All AI tools are hidden and zero AI requests are made.
              </p>
            </div>
          </button>

          {/* Preset 2: Full AI Assistance */}
          <button
            type="button"
            onClick={() => setPreset('full')}
            className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-start gap-3.5 cursor-pointer ${
              preset === 'full'
                ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-500/15 shadow-sm'
                : 'border-slate-200 dark:border-indigo-400/15 hover:border-slate-300 dark:hover:border-indigo-400/35 bg-white dark:bg-[#081024]'
            }`}
          >
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              preset === 'full' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
            }`}>
              <Sparkles size={18} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">Full AI Assistance</span>
                {preset === 'full' && <Check size={16} className="text-indigo-600 shrink-0" />}
              </div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Enable Planning Chat, AI Drafting &amp; Outlining, and AI Editing &amp; Manuscript Reports using cloud APIs or local models (Ollama / LM Studio).
              </p>
            </div>
          </button>

          {/* Preset 3: Custom Modular Mix */}
          <div
            onClick={() => setPreset('custom')}
            className={`w-full text-left p-4 rounded-xl border-2 transition-all cursor-pointer ${
              preset === 'custom'
                ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-500/15 shadow-sm'
                : 'border-slate-200 dark:border-indigo-400/15 hover:border-slate-300 dark:hover:border-indigo-400/35 bg-white dark:bg-[#081024]'
            }`}
          >
            <div className="flex items-start gap-3.5">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                preset === 'custom' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                <Sliders size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">Custom Mix</span>
                  {preset === 'custom' && <Check size={16} className="text-indigo-600 shrink-0" />}
                </div>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Pick and choose which AI capabilities to keep enabled—for example, human drafting with AI editing only.
                </p>
              </div>
            </div>

            {preset === 'custom' && (
              <div
                className="mt-3 pt-3 border-t border-indigo-200/60 grid grid-cols-1 sm:grid-cols-3 gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <label className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  customModules.planningChat ? 'bg-white border-indigo-300 text-slate-900' : 'bg-white/60 border-slate-200 text-slate-500'
                }`}>
                  <input
                    type="checkbox"
                    checked={customModules.planningChat}
                    onChange={(e) => setCustomModules(prev => ({ ...prev, planningChat: e.target.checked }))}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
                  />
                  <MessageSquare size={13} className="text-indigo-500 shrink-0" />
                  <span>Planning Chat</span>
                </label>

                <label className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  customModules.drafting ? 'bg-white border-indigo-300 text-slate-900' : 'bg-white/60 border-slate-200 text-slate-500'
                }`}>
                  <input
                    type="checkbox"
                    checked={customModules.drafting}
                    onChange={(e) => setCustomModules(prev => ({ ...prev, drafting: e.target.checked }))}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
                  />
                  <PenTool size={13} className="text-indigo-500 shrink-0" />
                  <span>AI Drafting</span>
                </label>

                <label className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                  customModules.editing ? 'bg-white border-indigo-300 text-slate-900' : 'bg-white/60 border-slate-200 text-slate-500'
                }`}>
                  <input
                    type="checkbox"
                    checked={customModules.editing}
                    onChange={(e) => setCustomModules(prev => ({ ...prev, editing: e.target.checked }))}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
                  />
                  <Wand2 size={13} className="text-indigo-500 shrink-0" />
                  <span>AI Editing</span>
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 dark:border-indigo-400/15 bg-slate-50/70 dark:bg-[#070e20] flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => handleContinue(true)}
            className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            Don&apos;t show this again
          </button>
          <button
            type="button"
            onClick={() => handleContinue(false)}
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
