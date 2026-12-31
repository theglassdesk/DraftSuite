'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useStore, AppState, ThemeMode } from '@/lib/store';
import { showAlert } from '@/lib/dialogs';
import { useAICapabilities } from '@/hooks/useAICapabilities';
import { parseVoiceProfileMarkdown } from '@/lib/voiceProfileParser';
import { X, Download, Upload, Key, Eye, EyeOff, ShieldCheck, RotateCw, CheckCircle2, FileText, Sparkles, MessageSquare, PenTool, Wand2, Sun, Moon, Monitor } from 'lucide-react';

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500/30 ${
        checked ? 'bg-indigo-600' : 'bg-slate-300'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { state, updateSettings, importState } = useStore();
  const { aiEnabled, canChat, canDraft, canEdit, anyAIEnabled, settings: aiSettings } = useAICapabilities();

  const [draftingModels, setDraftingModels] = useState<{id: string, label: string}[]>([]);
  const [chatModels, setChatModels] = useState<{id: string, label: string}[]>([]);
  const [editingModels, setEditingModels] = useState<{id: string, label: string}[]>([]);
  const [loadingDrafting, setLoadingDrafting] = useState(false);
  const [voiceImportNotice, setVoiceImportNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const voiceProfileInputRef = useRef<HTMLInputElement>(null);

  const handleImportGlobalVoiceProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseVoiceProfileMarkdown(text);
      const updates: Partial<Pick<AppState['settings'], 'systemPrompt' | 'craftRules' | 'antiSlop' | 'antiPatterns' | 'sampleProse'>> = {};
      const filledFields: string[] = [];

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

      updateSettings(updates);
      const perBookHint = (parsed.penName || parsed.genre)
        ? ' (Pen Name and Genre can also be imported per-book in Book Settings.)'
        : '';
      setVoiceImportNotice({
        type: 'success',
        text: `Imported ${parsed.penName ? `${parsed.penName}'s ` : ''}Voice Profile — filled ${filledFields.join(', ')}.${perBookHint}`
      });
    } catch (err: any) {
      setVoiceImportNotice({
        type: 'error',
        text: err?.message || 'Failed to read Voice Profile file.'
      });
    }
  };
  const [loadingChat, setLoadingChat] = useState(false);
  const [loadingEditing, setLoadingEditing] = useState(false);
  const [isElectron, setIsElectron] = useState(() => typeof window !== 'undefined' && Boolean(window.electronAPI));
  const [platformName, setPlatformName] = useState('Web Browser');
  const [showKeys, setShowKeys] = useState<{ gemini?: boolean; anthropic?: boolean; openai?: boolean; openrouter?: boolean }>({});

  const toggleShowKey = (provider: 'gemini' | 'anthropic' | 'openai' | 'openrouter') => {
    setShowKeys(prev => ({ ...prev, [provider]: !prev[provider] }));
  };

  const handleKeyChange = (provider: 'gemini' | 'anthropic' | 'openai' | 'openrouter', value: string) => {
    updateSettings({
      apiKeys: {
        ...state.settings.apiKeys,
        [provider]: value.trim()
      }
    });
  };

  useEffect(() => {
    async function loadPlatformDetails() {
      if (typeof window !== 'undefined' && window.electronAPI) {
        setIsElectron(true);
        try {
          const info = await window.electronAPI.getPlatformInfo?.();
          if (info) {
            const p = info.platform === 'darwin' ? 'macOS' : info.platform === 'win32' ? 'Windows' : 'Linux';
            setPlatformName(`${p} (${info.arch}) - Electron ${info.version}`);
          }
        } catch {
          setPlatformName('Electron Desktop');
        }
      }
    }
    loadPlatformDetails();
  }, []);

  const fetchDraftingModels = async () => {
    setLoadingDrafting(true);
    try {
      const apiKey = state.settings.apiKeys?.[state.settings.draftingProvider as keyof typeof state.settings.apiKeys] || '';
      const localUrlParam = state.settings.draftingProvider === 'local' ? `&apiUrl=${encodeURIComponent(state.settings.apiUrl || '')}` : '';
      const res = await fetch(`/api/models?provider=${state.settings.draftingProvider}${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}${localUrlParam}`);
      const data = await res.json();
      if (data.data) {
        setDraftingModels(data.data);
        if (state.settings.draftingProvider === 'local' && data.data.length > 0 && data.data[0].id !== 'local-model') {
          if (!state.settings.draftingModel || state.settings.draftingModel === 'local-model') {
            updateSettings({ draftingModel: data.data[0].id });
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch drafting models", e);
    } finally {
      setLoadingDrafting(false);
    }
  };

  const fetchChatModels = async () => {
    setLoadingChat(true);
    try {
      const apiKey = state.settings.apiKeys?.[state.settings.chatProvider as keyof typeof state.settings.apiKeys] || '';
      const localUrlParam = state.settings.chatProvider === 'local' ? `&apiUrl=${encodeURIComponent(state.settings.apiUrl || '')}` : '';
      const res = await fetch(`/api/models?provider=${state.settings.chatProvider}${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}${localUrlParam}`);
      const data = await res.json();
      if (data.data) {
        setChatModels(data.data);
        if (state.settings.chatProvider === 'local' && data.data.length > 0 && data.data[0].id !== 'local-model') {
          if (!state.settings.chatModel || state.settings.chatModel === 'local-model') {
            updateSettings({ chatModel: data.data[0].id });
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch chat models", e);
    } finally {
      setLoadingChat(false);
    }
  };

  const fetchEditingModels = async () => {
    setLoadingEditing(true);
    try {
      const apiKey = state.settings.apiKeys?.[state.settings.editingProvider as keyof typeof state.settings.apiKeys] || '';
      const localUrlParam = state.settings.editingProvider === 'local' ? `&apiUrl=${encodeURIComponent(state.settings.apiUrl || '')}` : '';
      const res = await fetch(`/api/models?provider=${state.settings.editingProvider}${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}${localUrlParam}`);
      const data = await res.json();
      if (data.data) {
        setEditingModels(data.data);
        if (state.settings.editingProvider === 'local' && data.data.length > 0 && data.data[0].id !== 'local-model') {
          if (!state.settings.editingModel || state.settings.editingModel === 'local-model') {
            updateSettings({ editingModel: data.data[0].id });
          }
        }
      }
    } catch (e) {
      console.error("Failed to fetch editing models", e);
    } finally {
      setLoadingEditing(false);
    }
  };

  useEffect(() => {
    if (!canDraft) return;
    fetchDraftingModels();
  }, [canDraft, state.settings.draftingProvider, state.settings.apiUrl, state.settings.apiKeys?.gemini, state.settings.apiKeys?.anthropic, state.settings.apiKeys?.openai, state.settings.apiKeys?.openrouter]);

  useEffect(() => {
    if (!canChat) return;
    fetchChatModels();
  }, [canChat, state.settings.chatProvider, state.settings.apiUrl, state.settings.apiKeys?.gemini, state.settings.apiKeys?.anthropic, state.settings.apiKeys?.openai, state.settings.apiKeys?.openrouter]);

  useEffect(() => {
    if (!canEdit) return;
    fetchEditingModels();
  }, [canEdit, state.settings.editingProvider, state.settings.apiUrl, state.settings.apiKeys?.gemini, state.settings.apiKeys?.anthropic, state.settings.apiKeys?.openai, state.settings.apiKeys?.openrouter]);

  const handleExport = async () => {
    const dateStr = new Date().toISOString().split('T')[0];
    const defaultName = `draftsuite_backup_${dateStr}.json`;
    const jsonStr = JSON.stringify(state, null, 2);

    if (typeof window !== 'undefined' && window.electronAPI?.showSaveDialog) {
      await window.electronAPI.showSaveDialog({
        title: 'Export Project Backup',
        defaultPath: defaultName,
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
        content: jsonStr,
      });
      return;
    }

    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleNativeImport = async () => {
    if (typeof window !== 'undefined' && window.electronAPI?.showOpenDialog) {
      const res = await window.electronAPI.showOpenDialog({
        title: 'Import Project Backup',
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
      });
      if (res?.content) {
        try {
          const parsed = JSON.parse(res.content) as AppState;
          if (parsed && parsed.projects) {
            importState(parsed);
            await showAlert('Project data imported successfully!');
          } else {
            await showAlert('Invalid backup file format.', { type: 'error' });
          }
        } catch (err) {
          await showAlert('Failed to parse backup file.', { type: 'error' });
        }
      }
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const result = event.target?.result;
        if (typeof result === 'string') {
          const parsed = JSON.parse(result) as AppState;
          if (parsed && parsed.projects) {
            importState(parsed);
            await showAlert('Project data imported successfully!');
          } else {
            await showAlert('Invalid backup file format.', { type: 'error' });
          }
        }
      } catch (err) {
        await showAlert('Failed to parse backup file.', { type: 'error' });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm p-4 app-no-drag select-auto">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden border border-gray-200 app-no-drag select-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-gray-50/50 shrink-0 app-no-drag">
          <h2 className="text-sm font-semibold text-gray-700">
            {anyAIEnabled ? 'Settings & Guardrails' : 'Settings'}
          </h2>
          <button onClick={onClose} className="p-1 hover:bg-gray-200 rounded-md text-gray-500 app-no-drag cursor-pointer">
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-6 overflow-y-auto custom-scrollbar flex-1 app-no-drag select-auto">

          {/* Section: Appearance */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-indigo-300/15 pb-2">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <Moon size={13} className="text-indigo-500" /> Appearance
              </h3>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark (Navy)', icon: Moon },
                { id: 'system', label: 'System', icon: Monitor },
              ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>).map(({ id, label, icon: Icon }) => {
                const active = (state.settings.theme ?? 'light') === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateSettings({ theme: id })}
                    className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50/80 dark:bg-[#081024] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-indigo-300/20 hover:border-indigo-400/50'
                    }`}
                  >
                    <Icon size={14} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section: AI Capabilities */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <Sparkles size={13} className="text-indigo-500" /> AI Capabilities
              </h3>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                anyAIEnabled ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'
              }`}>
                {anyAIEnabled ? 'AI Active' : 'Pure Writing Mode'}
              </span>
            </div>

            <div className="p-3.5 bg-slate-50/80 border border-slate-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-800">Enable AI Features</div>
                  <p className="text-[11px] text-slate-500">
                    Turn off to hide all AI tools and block all AI requests. Your projects, chats, and API keys are never deleted.
                  </p>
                </div>
                <ToggleSwitch
                  checked={aiEnabled}
                  onChange={(next) => updateSettings({ ai: { enabled: next } })}
                  label="Enable AI Features"
                />
              </div>

              {aiEnabled && (
                <div className="pt-3 border-t border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <MessageSquare size={14} className="text-slate-400 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-slate-700">Planning Chat</div>
                        <p className="text-[11px] text-slate-500">AI brainstorming and worldbuilding chat sessions in the sidebar.</p>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={aiSettings.planningChat}
                      onChange={(next) => updateSettings({ ai: { planningChat: next } })}
                      label="Enable Planning Chat"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <PenTool size={14} className="text-slate-400 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-slate-700">Drafting &amp; Generation</div>
                        <p className="text-[11px] text-slate-500">AI title, synopsis, character, outline, chapter drafting, and inline edits.</p>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={aiSettings.drafting}
                      onChange={(next) => updateSettings({ ai: { drafting: next } })}
                      label="Enable Drafting and Generation"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-2.5">
                      <Wand2 size={14} className="text-slate-400 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-slate-700">Editing &amp; Analysis</div>
                        <p className="text-[11px] text-slate-500">AI manuscript reports, developmental feedback, and direct line edits. When off, uses local Revision &amp; Stats.</p>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={aiSettings.editing}
                      onChange={(next) => updateSettings({ ai: { editing: next } })}
                      label="Enable Editing and Analysis"
                    />
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-slate-700">Show mode picker on startup</div>
                  <p className="text-[11px] text-slate-500">Ask which writing mode to use each time DraftSuite opens.</p>
                </div>
                <ToggleSwitch
                  checked={!state.settings.hideWelcomeModal}
                  onChange={(next) => updateSettings({ hideWelcomeModal: !next })}
                  label="Show mode picker on startup"
                />
              </div>
            </div>
          </div>

          {/* Section: API Keys */}
          {anyAIEnabled && (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <Key size={13} className="text-indigo-500" /> AI Provider API Keys
              </h3>
              <span className="text-[11px] text-slate-400 flex items-center gap-1">
                <ShieldCheck size={12} className="text-emerald-500" /> Stored locally in your app
              </span>
            </div>

            <p className="text-xs text-gray-500">
              Enter your API keys below to use cloud AI models directly. Keys are stored locally on your device and only sent to the provider you select.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Google Gemini */}
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Google Gemini API Key</label>
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${state.settings.apiKeys?.gemini ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                    {state.settings.apiKeys?.gemini ? 'Configured' : 'Not configured'}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    name="draftsuite-api-key-gemini"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    style={showKeys.gemini ? undefined : ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)}
                    value={state.settings.apiKeys?.gemini || ''}
                    onChange={(e) => handleKeyChange('gemini', e.target.value)}
                    placeholder="AIzaSy..."
                    className="w-full pr-8 pl-2.5 py-1.5 bg-white border border-gray-200 rounded text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShowKey('gemini')}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 transition-colors"
                    title={showKeys.gemini ? "Hide Key" : "Show Key"}
                  >
                    {showKeys.gemini ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>

              {/* Anthropic */}
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Anthropic Claude API Key</label>
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${state.settings.apiKeys?.anthropic ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                    {state.settings.apiKeys?.anthropic ? 'Configured' : 'Not configured'}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    name="draftsuite-api-key-anthropic"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    style={showKeys.anthropic ? undefined : ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)}
                    value={state.settings.apiKeys?.anthropic || ''}
                    onChange={(e) => handleKeyChange('anthropic', e.target.value)}
                    placeholder="sk-ant-api..."
                    className="w-full pr-8 pl-2.5 py-1.5 bg-white border border-gray-200 rounded text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShowKey('anthropic')}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 transition-colors"
                    title={showKeys.anthropic ? "Hide Key" : "Show Key"}
                  >
                    {showKeys.anthropic ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>

              {/* OpenAI */}
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">OpenAI API Key</label>
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${state.settings.apiKeys?.openai ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                    {state.settings.apiKeys?.openai ? 'Configured' : 'Not configured'}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    name="draftsuite-api-key-openai"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    style={showKeys.openai ? undefined : ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)}
                    value={state.settings.apiKeys?.openai || ''}
                    onChange={(e) => handleKeyChange('openai', e.target.value)}
                    placeholder="sk-..."
                    className="w-full pr-8 pl-2.5 py-1.5 bg-white border border-gray-200 rounded text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShowKey('openai')}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 transition-colors"
                    title={showKeys.openai ? "Hide Key" : "Show Key"}
                  >
                    {showKeys.openai ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>

              {/* OpenRouter */}
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">OpenRouter API Key</label>
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${state.settings.apiKeys?.openrouter ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                    {state.settings.apiKeys?.openrouter ? 'Configured' : 'Not configured'}
                  </span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    name="draftsuite-api-key-openrouter"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    style={showKeys.openrouter ? undefined : ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)}
                    value={state.settings.apiKeys?.openrouter || ''}
                    onChange={(e) => handleKeyChange('openrouter', e.target.value)}
                    placeholder="sk-or-v1-..."
                    className="w-full pr-8 pl-2.5 py-1.5 bg-white border border-gray-200 rounded text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => toggleShowKey('openrouter')}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 transition-colors"
                    title={showKeys.openrouter ? "Hide Key" : "Show Key"}
                  >
                    {showKeys.openrouter ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Section: Data Management */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-gray-100 pb-2">Data Management</h3>

            <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-emerald-700 font-semibold text-xs tracking-wide">
                  <CheckCircle2 size={15} className="text-emerald-500" />
                  <span>Automatic Continuous Save Active</span>
                </div>
                <p className="text-xs text-slate-500">
                  All books, chapters, and character bibles are automatically preserved to your computer as you write.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleExport}
                className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 shadow-sm hover:bg-gray-50 text-gray-700 text-xs font-medium rounded-md transition-colors"
              >
                <Download size={14} /> Export Backup (JSON)
              </button>
              {isElectron ? (
                <button
                  onClick={handleNativeImport}
                  className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 shadow-sm hover:bg-gray-50 text-gray-700 text-xs font-medium rounded-md transition-colors"
                >
                  <Upload size={14} /> Import Backup (Native Dialog)
                </button>
              ) : (
                <label className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 shadow-sm hover:bg-gray-50 text-gray-700 text-xs font-medium rounded-md transition-colors cursor-pointer">
                  <Upload size={14} /> Import Backup (JSON)
                  <input type="file" accept=".json" className="hidden" onChange={handleImport} />
                </label>
              )}
              {anyAIEnabled && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await fetch('/api/log');
                      const json = await res.json();
                      if (json.logPath && window.electronAPI?.showItemInFolder) {
                        await window.electronAPI.showItemInFolder(json.logPath);
                      } else if (json.logPath) {
                        await showAlert(`Logs are saved to:\n${json.logPath}`);
                      }
                    } catch (e) {
                      console.error("Failed to open logs", e);
                    }
                  }}
                  className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 shadow-sm hover:bg-gray-50 text-gray-700 text-xs font-medium rounded-md transition-colors"
                  title="Reveal inference_logs.txt in Finder"
                >
                  <FileText size={14} /> View Inference Logs
                </button>
              )}
            </div>
          </div>

          {/* Section: Drafting Engine */}
          {canDraft && (
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-gray-100 pb-2">Drafting Engine (Writing & Outlines)</h3>

            <div className="space-y-3 p-3 bg-white border border-gray-200 rounded-lg">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">AI Provider</label>
                <select
                  value={state.settings.draftingProvider}
                  onChange={(e) => {
                    const newProvider = e.target.value as AppState['settings']['draftingProvider'];
                    let defaultModel = state.settings.draftingModel;
                    if (newProvider === 'gemini') defaultModel = 'gemini-2.5-flash';
                    if (newProvider === 'anthropic') defaultModel = 'claude-3-5-sonnet-20241022';
                    if (newProvider === 'openai') defaultModel = 'gpt-4o';
                    if (newProvider === 'openrouter') defaultModel = 'google/gemma-4-31b-it:free';
                    if (newProvider === 'local') defaultModel = 'local-model';

                    updateSettings({ draftingProvider: newProvider, draftingModel: defaultModel });
                  }}
                  className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="openai">OpenAI (ChatGPT)</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="local">Local Inference (LM Studio, Ollama, etc.)</option>
                </select>
                <p className="text-[11px] text-gray-500 mt-1">Configure your API keys in the Cloud Provider API Keys section to use cloud providers.</p>
              </div>

              {state.settings.draftingProvider === 'local' && (
                <div className="pt-2 border-t border-gray-100">
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-semibold text-gray-500">Local Inference API URL</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiUrl: 'http://127.0.0.1:11434/v1' })}
                        className={`text-[10px] px-2 py-0.5 rounded transition ${state.settings.apiUrl.includes('11434') ? 'bg-blue-100 text-blue-700 font-semibold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        Ollama (11434)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiUrl: 'http://127.0.0.1:1234/v1' })}
                        className={`text-[10px] px-2 py-0.5 rounded transition ${state.settings.apiUrl.includes('1234') ? 'bg-blue-100 text-blue-700 font-semibold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        LM Studio (1234)
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={state.settings.apiUrl}
                    onChange={(e) => updateSettings({ apiUrl: e.target.value })}
                    placeholder="http://127.0.0.1:11434/v1"
                    className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono text-xs"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">OpenAI-compatible endpoint (e.g. Ollama: http://127.0.0.1:11434/v1, LM Studio: http://127.0.0.1:1234/v1)</p>
                </div>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                Tip: Thinking/reasoning models may take a couple of minutes before text appears; Flash models are much faster for planning, characters, and outlines.
              </p>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-semibold text-gray-500">Model Name</label>
                <div className="flex items-center gap-2">
                  {state.settings.draftingProvider === 'local' && (
                    <button
                      type="button"
                      onClick={() => fetchDraftingModels()}
                      title="Scan local server for models"
                      className="text-[10px] text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-medium hover:underline"
                    >
                      <RotateCw size={11} className={loadingDrafting ? 'animate-spin' : ''} />
                      Scan Local Models
                    </button>
                  )}
                  {loadingDrafting && <span className="text-[10px] text-indigo-400 animate-pulse">Fetching...</span>}
                </div>
              </div>
              <input
                type="text"
                list="drafting-model-suggestions"
                value={state.settings.draftingModel}
                onChange={(e) => updateSettings({ draftingModel: e.target.value })}
                placeholder="Model ID or Alias (e.g., creative-writer:latest)"
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <datalist id="drafting-model-suggestions">
                {draftingModels.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </datalist>
              {state.settings.draftingProvider === 'local' && draftingModels.length > 0 && draftingModels[0].id !== 'local-model' && (
                <p className="text-[11px] text-emerald-600 mt-1 flex items-center gap-1">
                  ✓ Detected {draftingModels.length} local model{draftingModels.length > 1 ? 's' : ''}: {draftingModels.map(m => m.id).join(', ')}
                </p>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                Tip: Thinking/reasoning models may take a couple of minutes before text appears; Flash models are much faster for planning, characters, and outlines.
              </p>
            </div>
          </div>
          )}

          {/* Section: Chat Engine */}
          {canChat && (
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-gray-100 pb-2">Chat Engine (Planning Tab)</h3>

            <div className="space-y-3 p-3 bg-white border border-gray-200 rounded-lg">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">AI Provider</label>
                <select
                  value={state.settings.chatProvider}
                  onChange={(e) => {
                    const newProvider = e.target.value as AppState['settings']['chatProvider'];
                    let defaultModel = state.settings.chatModel;
                    if (newProvider === 'gemini') defaultModel = 'gemini-2.5-flash';
                    if (newProvider === 'anthropic') defaultModel = 'claude-3-5-sonnet-20241022';
                    if (newProvider === 'openai') defaultModel = 'gpt-4o';
                    if (newProvider === 'openrouter') defaultModel = 'google/gemma-4-31b-it:free';
                    if (newProvider === 'local') defaultModel = 'local-model';

                    updateSettings({ chatProvider: newProvider, chatModel: defaultModel });
                  }}
                  className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="openai">OpenAI (ChatGPT)</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="local">Local Inference (LM Studio, Ollama, etc.)</option>
                </select>
              </div>

              {state.settings.chatProvider === 'local' && (
                <div className="pt-2 border-t border-gray-100">
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-semibold text-gray-500">Local Inference API URL</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiUrl: 'http://127.0.0.1:11434/v1' })}
                        className={`text-[10px] px-2 py-0.5 rounded transition ${state.settings.apiUrl.includes('11434') ? 'bg-blue-100 text-blue-700 font-semibold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        Ollama (11434)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiUrl: 'http://127.0.0.1:1234/v1' })}
                        className={`text-[10px] px-2 py-0.5 rounded transition ${state.settings.apiUrl.includes('1234') ? 'bg-blue-100 text-blue-700 font-semibold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        LM Studio (1234)
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={state.settings.apiUrl}
                    onChange={(e) => updateSettings({ apiUrl: e.target.value })}
                    placeholder="http://127.0.0.1:11434/v1"
                    className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono text-xs"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">OpenAI-compatible endpoint (e.g. Ollama: http://127.0.0.1:11434/v1, LM Studio: http://127.0.0.1:1234/v1)</p>
                </div>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                Tip: Thinking/reasoning models may take a couple of minutes before text appears; Flash models are much faster for planning, characters, and outlines.
              </p>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-semibold text-gray-500">Model Name</label>
                <div className="flex items-center gap-2">
                  {state.settings.chatProvider === 'local' && (
                    <button
                      type="button"
                      onClick={() => fetchChatModels()}
                      title="Scan local server for models"
                      className="text-[10px] text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-medium hover:underline"
                    >
                      <RotateCw size={11} className={loadingChat ? 'animate-spin' : ''} />
                      Scan Local Models
                    </button>
                  )}
                  {loadingChat && <span className="text-[10px] text-indigo-400 animate-pulse">Fetching...</span>}
                </div>
              </div>
              <input
                type="text"
                list="chat-model-suggestions"
                value={state.settings.chatModel}
                onChange={(e) => updateSettings({ chatModel: e.target.value })}
                placeholder="Model ID or Alias (e.g., creative-writer:latest)"
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <datalist id="chat-model-suggestions">
                {chatModels.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </datalist>
              {state.settings.chatProvider === 'local' && chatModels.length > 0 && chatModels[0].id !== 'local-model' && (
                <p className="text-[11px] text-emerald-600 mt-1 flex items-center gap-1">
                  ✓ Detected {chatModels.length} local model{chatModels.length > 1 ? 's' : ''}: {chatModels.map(m => m.id).join(', ')}
                </p>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                Tip: Thinking/reasoning models may take a couple of minutes before text appears; Flash models are much faster for planning, characters, and outlines.
              </p>
            </div>
          </div>
          )}

          {/* Section: Editing Engine */}
          {canEdit && (
          <div className="space-y-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-gray-100 pb-2">Editing Engine (Analysis Tools)</h3>

            <div className="space-y-3 p-3 bg-white border border-gray-200 rounded-lg">
              <div>
                <label className="block text-xs font-semibold text-gray-800 mb-1">AI Provider</label>
                <select
                  value={state.settings.editingProvider}
                  onChange={(e) => {
                    const newProvider = e.target.value as AppState['settings']['editingProvider'];
                    let defaultModel = state.settings.editingModel;
                    if (newProvider === 'gemini') defaultModel = 'gemini-2.5-flash';
                    if (newProvider === 'anthropic') defaultModel = 'claude-3-5-sonnet-20241022';
                    if (newProvider === 'openai') defaultModel = 'gpt-4o';
                    if (newProvider === 'openrouter') defaultModel = 'google/gemma-4-31b-it:free';
                    if (newProvider === 'local') defaultModel = 'local-model';

                    updateSettings({ editingProvider: newProvider, editingModel: defaultModel });
                  }}
                  className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="openai">OpenAI (ChatGPT)</option>
                  <option value="openrouter">OpenRouter</option>
                  <option value="local">Local Inference (LM Studio, Ollama, etc.)</option>
                </select>
              </div>

              {state.settings.editingProvider === 'local' && (
                <div className="pt-2 border-t border-gray-100">
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-semibold text-gray-500">Local Inference API URL</label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiUrl: 'http://127.0.0.1:11434/v1' })}
                        className={`text-[10px] px-2 py-0.5 rounded transition ${state.settings.apiUrl.includes('11434') ? 'bg-blue-100 text-blue-700 font-semibold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        Ollama (11434)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSettings({ apiUrl: 'http://127.0.0.1:1234/v1' })}
                        className={`text-[10px] px-2 py-0.5 rounded transition ${state.settings.apiUrl.includes('1234') ? 'bg-blue-100 text-blue-700 font-semibold' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        LM Studio (1234)
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={state.settings.apiUrl}
                    onChange={(e) => updateSettings({ apiUrl: e.target.value })}
                    placeholder="http://127.0.0.1:11434/v1"
                    className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono text-xs"
                  />
                  <p className="text-[11px] text-gray-400 mt-1">OpenAI-compatible endpoint (e.g. Ollama: http://127.0.0.1:11434/v1, LM Studio: http://127.0.0.1:1234/v1)</p>
                </div>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                Tip: Thinking/reasoning models may take a couple of minutes before text appears; Flash models are much faster for planning, characters, and outlines.
              </p>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-semibold text-gray-500">Model Name</label>
                <div className="flex items-center gap-2">
                  {state.settings.editingProvider === 'local' && (
                    <button
                      type="button"
                      onClick={() => fetchEditingModels()}
                      title="Scan local server for models"
                      className="text-[10px] text-indigo-600 hover:text-indigo-800 flex items-center gap-1 font-medium hover:underline"
                    >
                      <RotateCw size={11} className={loadingEditing ? 'animate-spin' : ''} />
                      Scan Local Models
                    </button>
                  )}
                  {loadingEditing && <span className="text-[10px] text-indigo-400 animate-pulse">Fetching...</span>}
                </div>
              </div>
              <input
                type="text"
                list="editing-model-suggestions"
                value={state.settings.editingModel}
                onChange={(e) => updateSettings({ editingModel: e.target.value })}
                placeholder="Model ID or Alias (e.g., creative-writer:latest)"
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <datalist id="editing-model-suggestions">
                {editingModels.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </datalist>
              {state.settings.editingProvider === 'local' && editingModels.length > 0 && editingModels[0].id !== 'local-model' && (
                <p className="text-[11px] text-emerald-600 mt-1 flex items-center gap-1">
                  ✓ Detected {editingModels.length} local model{editingModels.length > 1 ? 's' : ''}: {editingModels.map(m => m.id).join(', ')}
                </p>
              )}
              <p className="text-[10px] text-slate-500 mt-1.5">
                Tip: Thinking/reasoning models may take a couple of minutes before text appears; Flash models are much faster for planning, characters, and outlines.
              </p>
            </div>
          </div>
          )}

          {/* Section: Request Timeout */}
          {anyAIEnabled && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-gray-500">Request Timeout Limit (Minutes)</label>
              <input
                type="number"
                min={1}
                max={30}
                value={state.settings.requestTimeoutMinutes ?? 5}
                onChange={(e) => updateSettings({ requestTimeoutMinutes: Math.max(1, Math.min(30, parseInt(e.target.value) || 5)) })}
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white"
              />
              <p className="text-[11px] text-gray-500">Maximum duration allowed for manuscript editing or generation requests before timing out (1–30 minutes). Applies to both local and cloud models.</p>
            </div>
          )}

          {/* Section: Local Model Reasoning / Thinking Toggle */}
          {anyAIEnabled && (
            state.settings.draftingProvider === 'local' ||
            state.settings.chatProvider === 'local' ||
            state.settings.editingProvider === 'local'
          ) && (
            <div className="space-y-2">
              <div className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <label htmlFor="disable-local-thinking" className="block text-xs font-semibold text-slate-700 cursor-pointer">
                    Skip Thinking / Reasoning for Local Models
                  </label>
                  <p className="text-[11px] text-gray-500">
                    Optional speed boost for reasoning models (e.g. Gemma 4, Qwen 3, DeepSeek-R1, Magistral). Sends <code className="font-mono text-[10px] bg-slate-100 px-1 rounded">reasoning_effort: &quot;none&quot;</code> so the model skips hidden chain-of-thought and responds faster. Non-thinking models (like standard Mistral or Llama) are unaffected.
                  </p>
                </div>
                <input
                  id="disable-local-thinking"
                  type="checkbox"
                  checked={Boolean(state.settings.disableLocalThinking)}
                  onChange={(e) => updateSettings({ disableLocalThinking: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                />
              </div>
              <p className="text-[11px] text-gray-500 px-1">
                Tip for Voice Profiles on Ollama/LM Studio: set your local server&apos;s context length (<code className="font-mono text-[10px] bg-slate-100 px-1 rounded">num_ctx</code>) to at least <strong>16,384–32,768</strong> so long story bibles don&apos;t crowd out your Voice Profile.
              </p>
            </div>
          )}

          {/* Section: Base System Prompt & Guardrails */}
          {canDraft && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">Base System Prompt</label>
              <textarea
                value={state.settings.systemPrompt}
                onChange={(e) => updateSettings({ systemPrompt: e.target.value })}
                rows={3}
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y font-mono text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2 pt-2">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Writing Guardrails</h3>
              <button
                type="button"
                onClick={() => voiceProfileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 transition-colors"
              >
                <Upload size={12} />
                Import Voice Profile (.md)
              </button>
              <input
                ref={voiceProfileInputRef}
                type="file"
                accept=".md,.txt,text/markdown,text/plain"
                onChange={handleImportGlobalVoiceProfile}
                className="hidden"
              />
            </div>
            <p className="text-xs text-gray-500 mb-2">
              These act as the &quot;immune system&quot; during drafting, preventing the model from sounding like AI slop. Optionally import a Voice Profile (.md) to prefill your default System Prompt and Guardrails. Don&apos;t have one yet?{' '}
              <a
                href="https://www.draftsuiteapp.com/voice-profile"
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-600 hover:text-indigo-800 underline font-medium"
              >
                Create a Voice DNA Profile →
              </a>
            </p>

            {voiceImportNotice && (
              <div className={`text-xs px-3 py-2 rounded-md flex items-center justify-between gap-2 ${
                voiceImportNotice.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-red-50 text-red-700 border border-red-200'
              }`}>
                <span>{voiceImportNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setVoiceImportNotice(null)}
                  className="opacity-70 hover:opacity-100 shrink-0"
                  aria-label="Dismiss notice"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">1. CRAFT.md Rules</label>
              <textarea
                value={state.settings.craftRules}
                onChange={(e) => updateSettings({ craftRules: e.target.value })}
                rows={3}
                placeholder="Show, don't tell..."
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">2. ANTI-SLOP.md (Banned Words)</label>
              <textarea
                value={state.settings.antiSlop}
                onChange={(e) => updateSettings({ antiSlop: e.target.value })}
                rows={4}
                placeholder="Avoid words like testament, tapestry, delve..."
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">3. ANTI-PATTERNS.md (Structural Bans)</label>
              <textarea
                value={state.settings.antiPatterns}
                onChange={(e) => updateSettings({ antiPatterns: e.target.value })}
                rows={4}
                placeholder="Do not end chapters with rhetorical questions..."
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1">4. Default Sample Prose (Style Reference)</label>
              <textarea
                value={state.settings.sampleProse || ''}
                onChange={(e) => updateSettings({ sampleProse: e.target.value })}
                rows={4}
                placeholder="Optional: Paste a default sample prose passage to match your voice across books (can be overridden per-book in Book Settings)..."
                className="w-full px-3 py-2 border border-gray-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y font-mono text-xs"
              />
            </div>
          </div>
          )}

        </div>

        <div className="px-4 py-3 border-t border-gray-100 bg-gray-50 flex justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-blue-500 text-white text-sm font-medium rounded-md hover:bg-blue-600 shadow-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
