'use client';

import { useStore, AISettings } from '@/lib/store';

export interface AICapabilities {
  aiEnabled: boolean;
  canChat: boolean;
  canDraft: boolean;
  canEdit: boolean;
  anyAIEnabled: boolean;
  settings: AISettings;
}

export function useAICapabilities(): AICapabilities {
  const { state } = useStore();
  const ai: AISettings = state.settings.ai ?? {
    enabled: true,
    planningChat: true,
    drafting: true,
    editing: true,
  };

  const aiEnabled = ai.enabled;
  const canChat = aiEnabled && ai.planningChat;
  const canDraft = aiEnabled && ai.drafting;
  const canEdit = aiEnabled && ai.editing;
  const anyAIEnabled = canChat || canDraft || canEdit;

  return {
    aiEnabled,
    canChat,
    canDraft,
    canEdit,
    anyAIEnabled,
    settings: ai,
  };
}
