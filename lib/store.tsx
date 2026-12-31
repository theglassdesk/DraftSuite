'use client';

import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { setInferenceAllowed, setInferenceOptions } from './inference';

export type AISettings = {
  enabled: boolean;
  planningChat: boolean;
  drafting: boolean;
  editing: boolean;
};

export type ThemeMode = 'light' | 'dark' | 'system';

// --- Types ---
export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type ChatAttachment = {
  id: string;
  name: string;
  size: number;
  type: string;
  content: string;
  uploadedAt: number;
};

export type ChatSession = {
  id: string;
  title: string;
  messages: ChatMessage[];
  contextId?: string; // seriesId or projectId
  attachments?: ChatAttachment[];
  updatedAt: number;
};
export type Character = {
  id: string;
  name: string;
  description: string;
  role: string;
  identity: string;
  physicalDescription: string;
  distinctFeatures: string;
  coreValues: string;
  flaws: string;
  fears: string;
  want: string;
  need: string;
  lie: string;
  sentenceCadence: string;
  internalMonologue: string;
  humorStyle: string;
  wordChoice: string;
  voiceSample: string;
};

export type ChapterOutline = {
  id: string;
  chapterNumber: number;
  title: string;
  summary: string;
  pov: string;
};

export type ChapterData = {
  id: string;
  chapterNumber: number;
  content: string; // The generated text
  status: 'pending' | 'generating' | 'drafted';
  beats?: string; // Saved pre-draft scene beats for this chapter
};

export type SeriesProject = {
  id: string;
  title: string;
  premise: string;
  penName?: string;
  systemPrompt?: string;
  bookIds: string[];
};

export type NovelProject = {
  id: string;
  title: string;
  premise: string;
  synopsis: string;
  characters: Character[];
  outline: ChapterOutline[];
  chapters: ChapterData[];
  outlineTemplate?: string;
  targetChapterCount?: number;
  povType?: string;
  dualPov?: boolean;
  seriesId?: string;
  penName?: string;
  systemPrompt?: string;
  craftRules?: string;
  antiSlop?: string;
  antiPatterns?: string;
  previousBooksSummary?: string;
  storySoFar?: string;
  genre?: string;
  lastActiveTab?: 'foundation' | 'drafting' | 'editing';
  lastSelectedChapter?: number | null;
  lastFoundationSubTab?: 'story' | 'cast' | 'outline' | 'settings';
  lastSelectedCharacterId?: string | null;
  sampleProse?: string;
  reservedLocations?: string;
};

export type AppState = {
  series: SeriesProject[];
  projects: NovelProject[];
  currentProjectId: string | null;
  currentSeriesId: string | null;
  currentChatId: string | null;
  currentView: 'project' | 'series' | 'chat';
  chatSessions: ChatSession[];
  settings: {
    ai: AISettings;
    hideWelcomeModal: boolean;
    theme: ThemeMode;
    draftingProvider: 'local' | 'gemini' | 'anthropic' | 'openrouter' | 'openai';
    draftingModel: string;
    chatProvider: 'local' | 'gemini' | 'anthropic' | 'openrouter' | 'openai';
    chatModel: string;
    editingProvider: 'local' | 'gemini' | 'anthropic' | 'openrouter' | 'openai';
    editingModel: string;
    apiUrl: string;
    systemPrompt: string;
    craftRules: string;
    antiSlop: string;
    antiPatterns: string;
    sampleProse: string;
    autoSaveToDisk: boolean;
    requestTimeoutMinutes: number;
    disableLocalThinking: boolean;
    apiKeys: {
      gemini?: string;
      anthropic?: string;
      openai?: string;
      openrouter?: string;
    };
  };
};

type StoreContextType = {
  state: AppState;
  createSeries: (title: string, premise: string) => SeriesProject;
  deleteSeries: (id: string) => void;
  setCurrentSeries: (id: string) => void;
  updateSeries: (id: string, updates: Partial<SeriesProject>) => void;
  createProject: (title: string, premise: string, seriesId?: string) => NovelProject;
  deleteProject: (id: string) => void;
  setCurrentProject: (id: string) => void;
  updateProject: (id: string, updates: Partial<NovelProject>) => void;
  createChatSession: () => ChatSession;
  deleteChatSession: (id: string) => void;
  setCurrentChatSession: (id: string) => void;
  updateChatSession: (id: string, updates: Partial<ChatSession>) => void;
  updateSettings: (
    updates: Partial<Omit<AppState['settings'], 'ai' | 'apiKeys'>> & {
      ai?: Partial<AISettings>;
      apiKeys?: Partial<AppState['settings']['apiKeys']>;
    }
  ) => void;
  getCurrentProject: () => NovelProject | undefined;
  getCurrentSeries: () => SeriesProject | undefined;
  importState: (newState: AppState) => void;
  importManuscript: (params: {
    title: string;
    chapters: Array<{ chapterNumber: number; title: string; content: string }>;
    seriesId?: string;
    targetProjectId?: string;
    importMode?: 'replace' | 'append';
  }) => NovelProject;
};

const defaultSettings = {
  ai: {
    enabled: true,
    planningChat: true,
    drafting: true,
    editing: true,
  },
  hideWelcomeModal: false,
  theme: 'light' as ThemeMode,
  draftingProvider: 'gemini' as const,
  draftingModel: 'gemini-2.5-flash',
  chatProvider: 'gemini' as const,
  chatModel: 'gemini-2.5-flash',
  editingProvider: 'gemini' as const,
  editingModel: 'gemini-2.5-flash',
  apiUrl: 'http://127.0.0.1:1234/v1', // LM Studio default
  systemPrompt: 'You are an award-winning novelist writing a gripping book. Respond thoughtfully and adhere closely to the instructions.',
  craftRules: 'Show, don\'t tell. Prioritize sensory details (sensory: sight, sound, smell, touch, taste). Ground the reader in the physical space before jumping into dialogue. Ensure character voices are distinct and authentic.',
  antiSlop: 'AVOID these overused AI words and phrases: "tapestry", "testament", "symphony", "labyrinth", "shivers down spine", "let out a breath they didn\'t know they were holding", "eyes flashed", "needless to say", "in a world where", "a dance of", "delve".',
  antiPatterns: 'AVOID structural AI patterns:\n- Do not end chapters with moralizing summaries, rhetorical questions, or neat wrap-ups.\n- Avoid overly balanced dialogue where everyone speaks in complete, polite paragraphs.\n- Avoid sudden, unearned emotional shifts or overly therapeutic language ("I see you", "your feelings are valid").\n- CONTINUITY: Do NOT re-introduce characters or re-describe their physical traits if they were established in previous chapters.\n- POV CONSTRAINTS: Characters must NOT know things that happened in other POV chapters unless they were explicitly told or it is detailed in the outline.',
  sampleProse: '',
  autoSaveToDisk: false,
  requestTimeoutMinutes: 5,
  disableLocalThinking: false,
  apiKeys: {
    gemini: '',
    anthropic: '',
    openai: '',
    openrouter: '',
  },
};

const StoreContext = createContext<StoreContextType | null>(null);

export function sanitizeLoadedState(parsed: any): AppState {
  if (!parsed || typeof parsed !== 'object') {
    return { series: [], projects: [], chatSessions: [], currentChatId: null, currentProjectId: null, currentSeriesId: null, currentView: 'project', settings: defaultSettings };
  }

  if (!parsed.settings) {
    parsed.settings = defaultSettings;
  } else {
    parsed.settings = {
      ...defaultSettings,
      ...parsed.settings,
      ai: { ...defaultSettings.ai, ...(parsed.settings.ai || {}) },
      apiKeys: { ...defaultSettings.apiKeys, ...(parsed.settings.apiKeys || {}) }
    };
  }

  // Migrate from useGemini boolean to provider string
  if (typeof (parsed.settings as any).useGemini === 'boolean') {
    parsed.settings.draftingProvider = (parsed.settings as any).useGemini ? 'gemini' : 'local';
    parsed.settings.chatProvider = parsed.settings.draftingProvider;
    delete (parsed.settings as any).useGemini;
  }
  
  // Migrate from single provider to drafting/chat providers
  if ((parsed.settings as any).provider && !parsed.settings.draftingProvider) {
    parsed.settings.draftingProvider = (parsed.settings as any).provider;
    parsed.settings.chatProvider = (parsed.settings as any).provider;
    delete (parsed.settings as any).provider;
  }
  if ((parsed.settings as any).model && !parsed.settings.draftingModel) {
    parsed.settings.draftingModel = (parsed.settings as any).model;
    parsed.settings.chatModel = (parsed.settings as any).model;
    delete (parsed.settings as any).model;
  }

  if (typeof parsed.settings.draftingProvider === 'undefined') parsed.settings.draftingProvider = defaultSettings.draftingProvider;
  if (typeof parsed.settings.draftingModel === 'undefined') parsed.settings.draftingModel = defaultSettings.draftingModel;
  if (typeof parsed.settings.chatProvider === 'undefined') parsed.settings.chatProvider = defaultSettings.chatProvider;
  if (typeof parsed.settings.chatModel === 'undefined') parsed.settings.chatModel = defaultSettings.chatModel;
  if (typeof parsed.settings.editingProvider === 'undefined') parsed.settings.editingProvider = defaultSettings.editingProvider;
  if (typeof parsed.settings.editingModel === 'undefined') parsed.settings.editingModel = defaultSettings.editingModel;
  if (typeof parsed.settings.craftRules === 'undefined') parsed.settings.craftRules = defaultSettings.craftRules;
  if (typeof parsed.settings.antiSlop === 'undefined') parsed.settings.antiSlop = defaultSettings.antiSlop;
  if (typeof parsed.settings.antiPatterns === 'undefined') parsed.settings.antiPatterns = defaultSettings.antiPatterns;
  if (typeof parsed.settings.autoSaveToDisk === 'undefined') parsed.settings.autoSaveToDisk = defaultSettings.autoSaveToDisk;
  if (typeof parsed.settings.requestTimeoutMinutes === 'undefined') parsed.settings.requestTimeoutMinutes = defaultSettings.requestTimeoutMinutes;
  if (typeof parsed.settings.disableLocalThinking === 'undefined') parsed.settings.disableLocalThinking = defaultSettings.disableLocalThinking;
  if (typeof parsed.settings.apiKeys === 'undefined') parsed.settings.apiKeys = defaultSettings.apiKeys;
  if (typeof parsed.settings.ai === 'undefined') parsed.settings.ai = defaultSettings.ai;
  if (typeof parsed.settings.hideWelcomeModal === 'undefined') parsed.settings.hideWelcomeModal = defaultSettings.hideWelcomeModal;
  if (typeof parsed.settings.theme === 'undefined') parsed.settings.theme = defaultSettings.theme;

  if (!parsed.series) parsed.series = [];
  if (!parsed.projects) parsed.projects = [];
  if (!parsed.chatSessions) parsed.chatSessions = [];
  
  // Migrate old planningChat to a ChatSession
  if (parsed.planningChat && parsed.planningChat.length > 0) {
    const oldChatId = crypto.randomUUID();
    parsed.chatSessions.push({
      id: oldChatId,
      title: 'Legacy Chat',
      messages: parsed.planningChat,
      updatedAt: Date.now()
    });
    delete parsed.planningChat;
  }

  if (!parsed.currentView) parsed.currentView = parsed.currentSeriesId ? 'series' : 'project';
  
  parsed.projects = parsed.projects.map((p: any) => ({
    ...p,
    characters: (p.characters || []).map((c: any) => ({
      id: c.id || crypto.randomUUID(),
      name: c.name || '',
      description: c.description || '',
      role: c.role || '',
      identity: c.identity || '',
      physicalDescription: c.physicalDescription || '',
      distinctFeatures: c.distinctFeatures || '',
      coreValues: c.coreValues || '',
      flaws: c.flaws || '',
      fears: c.fears || '',
      want: c.want || '',
      need: c.need || '',
      lie: c.lie || '',
      sentenceCadence: c.sentenceCadence || '',
      internalMonologue: c.internalMonologue || '',
      humorStyle: c.humorStyle || '',
      wordChoice: c.wordChoice || '',
      voiceSample: c.voiceSample || '',
    })),
    chapters: (p.chapters || []).map((ch: any) => ({
      ...ch,
      status: ch.status === 'revised' ? 'drafted' : ch.status
    })),
    sampleProse: p.sampleProse || '',
    reservedLocations: p.reservedLocations || ''
  }));

  return parsed;
}

function loadState(): AppState {
  if (typeof window === 'undefined') return { series: [], projects: [], chatSessions: [], currentChatId: null, currentProjectId: null, currentSeriesId: null, currentView: 'project', settings: defaultSettings };
  try {
    const saved = localStorage.getItem('autonovel_state');
    if (saved) {
      return sanitizeLoadedState(JSON.parse(saved));
    }
  } catch (e) {
    console.error('Failed to load state from localStorage', e);
  }
  return { series: [], projects: [], chatSessions: [], currentChatId: null, currentProjectId: null, currentSeriesId: null, currentView: 'project', settings: defaultSettings };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => {
    return loadState();
  });
  
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function initializeStore() {
      // 1. In Electron desktop environment, load persistent state from userData/draftsuite_state.json
      if (typeof window !== 'undefined' && window.electronAPI?.loadAppState) {
        try {
          const diskData = await window.electronAPI.loadAppState();
          if (diskData && typeof diskData === 'object') {
            const sanitized = sanitizeLoadedState(diskData);
            if (isMounted) {
              setState(sanitized);
              setIsLoaded(true);
            }
            return;
          }
        } catch (e) {
          console.error('[Store] Failed to load state from Electron disk:', e);
        }
      }

      // 2. If not desktop or desktop state was empty, fallback to localStorage
      if (typeof window !== 'undefined') {
        try {
          const localState = loadState();
          if (isMounted) {
            setState(localState);
            setIsLoaded(true);
          }
          // If loaded from localStorage into Electron, save to disk immediately
          if (window.electronAPI?.saveAppState && localState.projects.length > 0) {
            window.electronAPI.saveAppState(localState).catch(() => {});
          }
          return;
        } catch (e) {
          console.error('[Store] Failed to load state from localStorage:', e);
        }
      }

      if (isMounted) {
        setIsLoaded(true);
      }
    }

    initializeStore();

    return () => {
      isMounted = false;
    };
  }, []);

  // Sync runtime inference guard with current AI settings
  useEffect(() => {
    const ai = state.settings.ai ?? defaultSettings.ai;
    const anyAllowed = ai.enabled && (ai.planningChat || ai.drafting || ai.editing);
    setInferenceAllowed(anyAllowed);
  }, [state.settings.ai]);

  // Sync runtime timeout and local thinking options
  useEffect(() => {
    const timeoutMinutes = state.settings.requestTimeoutMinutes ?? defaultSettings.requestTimeoutMinutes;
    setInferenceOptions({
      defaultTimeoutMs: Math.max(1, timeoutMinutes) * 60 * 1000,
      disableLocalThinking: Boolean(state.settings.disableLocalThinking),
    });
  }, [state.settings.requestTimeoutMinutes, state.settings.disableLocalThinking]);

  // Sync theme class (.dark) and color-scheme on <html>
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mode: ThemeMode = state.settings.theme ?? 'light';
    const root = document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark = mode === 'dark' || (mode === 'system' && mediaQuery.matches);
      root.classList.toggle('dark', isDark);
      root.style.colorScheme = isDark ? 'dark' : 'light';
    };

    applyTheme();
    if (mode === 'system') {
      mediaQuery.addEventListener('change', applyTheme);
      return () => mediaQuery.removeEventListener('change', applyTheme);
    }
  }, [state.settings.theme]);

  useEffect(() => {
    if (!isLoaded) return;

    // Fast localStorage save
    try {
      localStorage.setItem('autonovel_state', JSON.stringify(state));
    } catch (err) {
      console.warn('[Store] LocalStorage setItem warning (quota limit?):', err);
    }

    // Debounced disk save (400ms) to avoid filesystem thrashing during rapid keystrokes
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined' && window.electronAPI?.saveAppState) {
        window.electronAPI.saveAppState(state).catch(err => {
          console.error('[Store] Auto-save to Electron disk failed:', err);
        });
      }

      if (state.settings.autoSaveToDisk) {
        fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state)
        }).catch(err => console.error('Auto-save to disk failed:', err));
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [state, isLoaded]);

  // Immediate flush before window closes or reloads to guarantee zero data loss
  // Sync runtime inference guard with current AI settings
  useEffect(() => {
    const ai = state.settings.ai ?? defaultSettings.ai;
    const anyAllowed = ai.enabled && (ai.planningChat || ai.drafting || ai.editing);
    setInferenceAllowed(anyAllowed);
  }, [state.settings.ai]);

  // Sync theme class (.dark) and color-scheme on <html>
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mode: ThemeMode = state.settings.theme ?? 'light';
    const root = document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark = mode === 'dark' || (mode === 'system' && mediaQuery.matches);
      root.classList.toggle('dark', isDark);
      root.style.colorScheme = isDark ? 'dark' : 'light';
    };

    applyTheme();
    if (mode === 'system') {
      mediaQuery.addEventListener('change', applyTheme);
      return () => mediaQuery.removeEventListener('change', applyTheme);
    }
  }, [state.settings.theme]);

  useEffect(() => {
    if (!isLoaded) return;

    const handleBeforeUnload = () => {
      if (typeof window !== 'undefined' && window.electronAPI?.saveAppState) {
        window.electronAPI.saveAppState(state);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [state, isLoaded]);

  const createSeries = (title: string, premise: string) => {
    const newSeries: SeriesProject = {
      id: crypto.randomUUID(),
      title,
      premise,
      bookIds: [],
    };
    setState(prev => ({
      ...prev,
      series: [...prev.series, newSeries],
      currentSeriesId: newSeries.id,
      currentProjectId: null,
      currentView: 'series'
    }));
    return newSeries;
  };

  const deleteSeries = (id: string) => {
    setState(prev => ({
      ...prev,
      series: prev.series.filter(s => s.id !== id),
      currentSeriesId: prev.currentSeriesId === id ? null : prev.currentSeriesId,
      currentView: prev.currentSeriesId === id ? 'project' : prev.currentView
    }));
  };

  const setCurrentSeries = (id: string) => {
    setState(prev => ({ ...prev, currentSeriesId: id, currentProjectId: null, currentView: 'series' }));
  };

  const updateSeries = (id: string, updates: Partial<SeriesProject>) => {
    setState(prev => ({
      ...prev,
      series: prev.series.map(s => s.id === id ? { ...s, ...updates } : s)
    }));
  };

  const createProject = (title: string, premise: string, seriesId?: string) => {
    const newProject: NovelProject = {
      id: crypto.randomUUID(),
      title,
      premise,
      synopsis: '',
      characters: [],
      outline: [],
      chapters: [],
      outlineTemplate: '',
      targetChapterCount: 10,
      povType: 'Third Person Limited',
      seriesId,
      genre: '',
      lastActiveTab: 'foundation',
      lastSelectedChapter: null,
      sampleProse: '',
      reservedLocations: ''
    };
    
    setState(prev => {
      const nextState = {
        ...prev,
        projects: [...prev.projects, newProject],
        currentProjectId: newProject.id,
        currentSeriesId: null,
        currentView: 'project' as const
      };
      
      // If adding to a series, update the series' bookIds
      if (seriesId) {
        nextState.series = nextState.series.map(s => 
          s.id === seriesId ? { ...s, bookIds: [...s.bookIds, newProject.id] } : s
        );
      }
      
      return nextState;
    });
    
    return newProject;
  };

  const deleteProject = (id: string) => {
    setState(prev => {
      const nextState = {
        ...prev,
        projects: prev.projects.filter(p => p.id !== id),
        currentProjectId: prev.currentProjectId === id ? null : prev.currentProjectId
      };
      // Also remove from any series that references it
      nextState.series = nextState.series.map(s => ({
        ...s,
        bookIds: s.bookIds.filter(bid => bid !== id)
      }));
      return nextState;
    });
  };

  const setCurrentProject = (id: string) => {
    setState(prev => ({ ...prev, currentProjectId: id, currentSeriesId: null, currentView: 'project' }));
  };

  const updateProject = (id: string, updates: Partial<NovelProject>) => {
    setState(prev => ({
      ...prev,
      projects: prev.projects.map(p => p.id === id ? { ...p, ...updates } : p)
    }));
  };

  const updateSettings = (
    updates: Partial<Omit<AppState['settings'], 'ai' | 'apiKeys'>> & {
      ai?: Partial<AISettings>;
      apiKeys?: Partial<AppState['settings']['apiKeys']>;
    }
  ) => {
    setState(prev => {
      const nextAI: AISettings = {
        ...defaultSettings.ai,
        ...prev.settings?.ai,
        ...(updates.ai || {})
      };
      const chatEnabled = nextAI.enabled && nextAI.planningChat;
      const shouldLeaveChat = !chatEnabled && prev.currentView === 'chat';

      return {
        ...prev,
        ...(shouldLeaveChat
          ? {
              currentView: prev.currentProjectId
                ? ('project' as const)
                : prev.currentSeriesId
                  ? ('series' as const)
                  : ('project' as const),
            }
          : {}),
        settings: {
          ...prev.settings,
          ...updates,
          ai: nextAI,
          apiKeys: {
            ...prev.settings?.apiKeys,
            ...(updates.apiKeys || {})
          }
        }
      };
    });
  };

  const createChatSession = () => {
    const newChat: ChatSession = {
      id: crypto.randomUUID(),
      title: 'New Chat',
      messages: [],
      updatedAt: Date.now()
    };
    setState(prev => ({
      ...prev,
      chatSessions: [...prev.chatSessions, newChat],
      currentChatId: newChat.id,
      currentProjectId: null,
      currentSeriesId: null,
      currentView: 'chat'
    }));
    return newChat;
  };

  const deleteChatSession = (id: string) => {
    setState(prev => ({
      ...prev,
      chatSessions: prev.chatSessions.filter(c => c.id !== id),
      currentChatId: prev.currentChatId === id ? null : prev.currentChatId,
      currentView: prev.currentChatId === id ? (prev.currentProjectId ? 'project' : (prev.currentSeriesId ? 'series' : 'project')) : prev.currentView
    }));
  };

  const setCurrentChatSession = (id: string) => {
    setState(prev => ({ ...prev, currentChatId: id, currentProjectId: null, currentSeriesId: null, currentView: 'chat' }));
  };

  const updateChatSession = (id: string, updates: Partial<ChatSession>) => {
    setState(prev => ({
      ...prev,
      chatSessions: prev.chatSessions.map(c => c.id === id ? { ...c, ...updates, updatedAt: Date.now() } : c)
    }));
  };

  const getCurrentProject = () => {
    return state.projects.find(p => p.id === state.currentProjectId);
  };

  const getCurrentSeries = () => {
    return state.series.find(s => s.id === state.currentSeriesId);
  };

  const importState = (newState: AppState) => {
    setState(newState);
  };

  const importManuscript = ({
    title,
    chapters,
    seriesId,
    targetProjectId,
    importMode = 'replace'
  }: {
    title: string;
    chapters: Array<{ chapterNumber: number; title: string; content: string }>;
    seriesId?: string;
    targetProjectId?: string;
    importMode?: 'replace' | 'append';
  }): NovelProject => {
    let resultProject: NovelProject;

    if (targetProjectId) {
      const existing = state.projects.find(p => p.id === targetProjectId);
      if (!existing) {
        throw new Error(`Target project ${targetProjectId} not found.`);
      }

      let newOutline: ChapterOutline[] = [];
      let newChapters: ChapterData[] = [];

      if (importMode === 'append') {
        const maxNum = existing.outline.reduce((max, o) => Math.max(max, o.chapterNumber), 0);
        const appendedOutline: ChapterOutline[] = chapters.map((c, i) => ({
          id: crypto.randomUUID(),
          chapterNumber: maxNum + i + 1,
          title: c.title || `Chapter ${maxNum + i + 1}`,
          summary: '',
          pov: ''
        }));
        const appendedChapters: ChapterData[] = chapters.map((c, i) => ({
          id: crypto.randomUUID(),
          chapterNumber: maxNum + i + 1,
          content: c.content,
          status: 'drafted'
        }));

        newOutline = [...existing.outline, ...appendedOutline];
        newChapters = [...existing.chapters, ...appendedChapters];
      } else {
        // Replace mode
        newOutline = chapters.map((c, i) => ({
          id: crypto.randomUUID(),
          chapterNumber: c.chapterNumber || i + 1,
          title: c.title || `Chapter ${c.chapterNumber || i + 1}`,
          summary: '',
          pov: ''
        }));
        newChapters = chapters.map((c, i) => ({
          id: crypto.randomUUID(),
          chapterNumber: c.chapterNumber || i + 1,
          content: c.content,
          status: 'drafted'
        }));
      }

      resultProject = {
        ...existing,
        title: title || existing.title,
        outline: newOutline,
        chapters: newChapters,
        targetChapterCount: newOutline.length,
        lastActiveTab: 'drafting',
        lastSelectedChapter: newOutline[0]?.chapterNumber || null
      };

      setState(prev => ({
        ...prev,
        projects: prev.projects.map(p => p.id === targetProjectId ? resultProject : p),
        currentProjectId: resultProject.id,
        currentSeriesId: null,
        currentView: 'project'
      }));
    } else {
      // Create New Book
      const newBookId = crypto.randomUUID();
      const newOutline: ChapterOutline[] = chapters.map((c, i) => ({
        id: crypto.randomUUID(),
        chapterNumber: c.chapterNumber || i + 1,
        title: c.title || `Chapter ${c.chapterNumber || i + 1}`,
        summary: '',
        pov: ''
      }));
      const newChapters: ChapterData[] = chapters.map((c, i) => ({
        id: crypto.randomUUID(),
        chapterNumber: c.chapterNumber || i + 1,
        content: c.content,
        status: 'drafted'
      }));

      resultProject = {
        id: newBookId,
        title: title || 'Imported Novel',
        premise: '',
        synopsis: '',
        characters: [],
        outline: newOutline,
        chapters: newChapters,
        outlineTemplate: '',
        targetChapterCount: Math.max(10, newOutline.length),
        povType: 'Third Person Limited',
        seriesId: seriesId || undefined,
        genre: '',
        lastActiveTab: 'drafting',
        lastSelectedChapter: newOutline[0]?.chapterNumber || null,
        sampleProse: '',
        reservedLocations: ''
      };

      setState(prev => {
        const nextState = {
          ...prev,
          projects: [...prev.projects, resultProject],
          currentProjectId: resultProject.id,
          currentSeriesId: null,
          currentView: 'project' as const
        };
        if (seriesId) {
          nextState.series = nextState.series.map(s =>
            s.id === seriesId ? { ...s, bookIds: [...s.bookIds, resultProject.id] } : s
          );
        }
        return nextState;
      });
    }

    return resultProject;
  };

  if (!isLoaded) return null; // Prevent hydration mismatch

  return (
    <StoreContext.Provider value={{ 
      state, 
      createSeries, deleteSeries, setCurrentSeries, updateSeries,
      createProject, deleteProject, setCurrentProject, updateProject,
      createChatSession,
      deleteChatSession,
      setCurrentChatSession,
      updateChatSession,
      updateSettings,
      getCurrentProject, getCurrentSeries, importState,
      importManuscript
    }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useStore must be used within StoreProvider');
  return context;
}
