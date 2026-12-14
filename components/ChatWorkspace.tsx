import React, { useState, useRef, useEffect } from 'react';
import { useStore, ChatAttachment } from '@/lib/store';
import { showConfirm } from '@/lib/dialogs';
import { generateChatCompletion } from '@/lib/inference';
import { useElapsedTimer, formatElapsedSeconds } from '@/hooks/useElapsedTimer';
import { Loader2, Send, Book, Bot, User, Copy, Download, Trash2, Check, MessageSquare, Square, Paperclip, FileText, X, Eye } from 'lucide-react';

interface Token {
  type: 'text' | 'bold' | 'italic' | 'code' | 'link';
  content: string;
  href?: string;
}

function parseInline(text: string): React.ReactNode[] {
  let parts: Token[] = [
    { type: 'text', content: text }
  ];

  // 1. Bold (**text**)
  parts = parts.flatMap((p): Token[] => {
    if (p.type !== 'text') return [p];
    const regex = /\*\*([^*]+)\*\*/g;
    const subParts: Token[] = [];
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(p.content)) !== null) {
      if (match.index > lastIndex) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
      }
      subParts.push({ type: 'bold', content: match[1] });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < p.content.length) {
      subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
    }
    return subParts;
  });

  // 2. Italic (*text*)
  parts = parts.flatMap((p): Token[] => {
    if (p.type !== 'text') return [p];
    const regex = /\*([^*]+)\*/g;
    const subParts: Token[] = [];
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(p.content)) !== null) {
      if (match.index > lastIndex) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
      }
      subParts.push({ type: 'italic', content: match[1] });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < p.content.length) {
      subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
    }
    return subParts;
  });

  // 3. Italic (_text_)
  parts = parts.flatMap((p): Token[] => {
    if (p.type !== 'text') return [p];
    const regex = /_([^_]+)_/g;
    const subParts: Token[] = [];
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(p.content)) !== null) {
      if (match.index > lastIndex) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
      }
      subParts.push({ type: 'italic', content: match[1] });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < p.content.length) {
      subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
    }
    return subParts;
  });

  // 4. Code (`code`)
  parts = parts.flatMap((p): Token[] => {
    if (p.type !== 'text') return [p];
    const regex = /`([^`]+)`/g;
    const subParts: Token[] = [];
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(p.content)) !== null) {
      if (match.index > lastIndex) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
      }
      subParts.push({ type: 'code', content: match[1] });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < p.content.length) {
      subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
    }
    return subParts;
  });

  // 5. Links ([label](url))
  parts = parts.flatMap((p): Token[] => {
    if (p.type !== 'text') return [p];
    const regex = /\[([^\]]+)\]\(([^)]+)\)/g;
    const subParts: Token[] = [];
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(p.content)) !== null) {
      if (match.index > lastIndex) {
        subParts.push({ type: 'text', content: p.content.slice(lastIndex, match.index) });
      }
      subParts.push({ type: 'link', content: match[1], href: match[2] });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < p.content.length) {
      subParts.push({ type: 'text', content: p.content.slice(lastIndex) });
    }
    return subParts;
  });

  return parts.map((p, idx) => {
    switch (p.type) {
      case 'bold':
        return <strong key={idx} className="font-semibold text-slate-950">{p.content}</strong>;
      case 'italic':
        return <em key={idx} className="italic text-slate-800">{p.content}</em>;
      case 'code':
        return <code key={idx} className="bg-slate-100/80 px-1.5 py-0.5 rounded font-mono text-xs text-indigo-600 border border-slate-200/50">{p.content}</code>;
      case 'link':
        return <a key={idx} href={p.href} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">{p.content}</a>;
      default:
        return <React.Fragment key={idx}>{p.content}</React.Fragment>;
    }
  });
}

function renderMarkdown(text: string): React.ReactNode {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let currentList: { type: 'ul' | 'ol'; items: string[] } | null = null;
  let currentParagraph: string[] = [];

  const flushParagraph = (key: number) => {
    if (currentParagraph.length > 0) {
      elements.push(
        <p key={`p-${key}`} className="mb-3 last:mb-0">
          {parseInline(currentParagraph.join(' '))}
        </p>
      );
      currentParagraph = [];
    }
  };

  const flushList = (key: number) => {
    if (currentList) {
      const ListTag = currentList.type === 'ol' ? 'ol' : 'ul';
      const listClass = currentList.type === 'ol' ? 'list-decimal pl-6 mb-3' : 'list-disc pl-6 mb-3';
      elements.push(
        <ListTag key={`list-${key}`} className={listClass}>
          {currentList.items.map((item, idx) => (
            <li key={idx} className="mb-1">
              {parseInline(item)}
            </li>
          ))}
        </ListTag>
      );
      currentList = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Empty lines
    if (trimmed === '') {
      flushParagraph(i);
      flushList(i);
      continue;
    }

    // 2. Horizontal Rule
    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      flushParagraph(i);
      flushList(i);
      elements.push(<hr key={`hr-${i}`} className="my-4 border-t border-slate-200/80" />);
      continue;
    }

    // 3. Headers
    if (trimmed.startsWith('#')) {
      flushParagraph(i);
      flushList(i);

      const match = trimmed.match(/^(#{1,6})\s+(.*)$/);
      if (match) {
        const level = match[1].length;
        const content = match[2];
        const headingClass = level === 1 ? 'text-2xl font-bold mt-4 mb-2 text-slate-900' :
                             level === 2 ? 'text-xl font-semibold mt-4 mb-2 text-slate-900' :
                             level === 3 ? 'text-lg font-semibold mt-3 mb-2 text-slate-900' :
                             'text-base font-semibold mt-2 mb-1 text-slate-900';
        const HeadingTag = `h${level}` as any;
        elements.push(
          <HeadingTag key={`h-${i}`} className={headingClass}>
            {parseInline(content)}
          </HeadingTag>
        );
        continue;
      }
    }

    // 4. Unordered lists
    const ulMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (ulMatch) {
      flushParagraph(i);
      const content = ulMatch[2];
      if (currentList && currentList.type === 'ul') {
        currentList.items.push(content);
      } else {
        flushList(i);
        currentList = { type: 'ul', items: [content] };
      }
      continue;
    }

    // 5. Ordered lists
    const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (olMatch) {
      flushParagraph(i);
      const content = olMatch[2];
      if (currentList && currentList.type === 'ol') {
        currentList.items.push(content);
      } else {
        flushList(i);
        currentList = { type: 'ol', items: [content] };
      }
      continue;
    }

    // 6. Blockquote
    if (trimmed.startsWith('>')) {
      flushParagraph(i);
      flushList(i);
      const content = trimmed.replace(/^>\s*/, '');
      elements.push(
        <blockquote key={`bq-${i}`} className="border-l-4 border-indigo-200 pl-4 italic text-slate-600 mb-3 bg-indigo-50/20 py-1 rounded-r">
          {parseInline(content)}
        </blockquote>
      );
      continue;
    }

    // 7. Normal text lines
    if (currentList) {
      flushList(i);
    }
    currentParagraph.push(line);
  }

  flushParagraph(lines.length);
  flushList(lines.length);

  return <>{elements}</>;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatWorkspace({ isSidebarCollapsed = false }: { isSidebarCollapsed?: boolean } = {}) {
  const { state, updateChatSession, createChatSession } = useStore();
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const elapsedSeconds = useElapsedTimer(isLoading);
  const [copied, setCopied] = useState(false);
  const [copiedMessageIdx, setCopiedMessageIdx] = useState<number | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<ChatAttachment | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
  };

  const currentSession = state.chatSessions.find(c => c.id === state.currentChatId);
  const messages = React.useMemo(() => currentSession?.messages || [], [currentSession]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !currentSession) return;

    const newAttachments: ChatAttachment[] = [];
    let readCount = 0;
    const fileList = Array.from(files);

    fileList.forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = (event.target?.result as string) || '';
        newAttachments.push({
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          type: file.type || 'text/plain',
          content,
          uploadedAt: Date.now()
        });
        readCount++;
        if (readCount === fileList.length) {
          const existing = currentSession.attachments || [];
          updateChatSession(currentSession.id, {
            attachments: [...existing, ...newAttachments]
          });
        }
      };
      reader.readAsText(file);
    });

    if (e.target) {
      e.target.value = '';
    }
  };

  const handleRemoveAttachment = (attachmentId: string) => {
    if (!currentSession) return;
    const updated = (currentSession.attachments || []).filter(a => a.id !== attachmentId);
    updateChatSession(currentSession.id, { attachments: updated });
  };

  const [availableModels, setAvailableModels] = useState<{id: string, label: string}[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    async function fetchModels() {
      setLoadingModels(true);
      try {
        const apiKey = state.settings.apiKeys?.[state.settings.chatProvider as keyof typeof state.settings.apiKeys] || '';
        const localUrlParam = state.settings.chatProvider === 'local' ? `&apiUrl=${encodeURIComponent(state.settings.apiUrl || '')}` : '';
        const res = await fetch(`/api/models?provider=${state.settings.chatProvider}${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}${localUrlParam}`);
        const data = await res.json();
        if (data.data) {
          setAvailableModels(data.data);
        }
      } catch (e) {
        console.error("Failed to fetch chat models", e);
      } finally {
        setLoadingModels(false);
      }
    }
    fetchModels();
  }, [state.settings.chatProvider, state.settings.apiUrl, state.settings.apiKeys?.gemini, state.settings.apiKeys?.anthropic, state.settings.apiKeys?.openai, state.settings.apiKeys?.openrouter]);

  const [selectedModel, setSelectedModel] = useState(state.settings.chatModel || '');
  const currentModel = selectedModel || state.settings.chatModel || '';
  const selectedContextId = currentSession?.contextId || '';

  // Auto-scroll to bottom of messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Auto-resize chat textarea based on content length/lines
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [input]);

  const handleSend = async () => {
    if (!input.trim() || isLoading || !currentSession) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Auto-title if it's the first message
    let title = currentSession.title;
    if (messages.length === 0) {
      title = input.trim().substring(0, 30) + (input.trim().length > 30 ? '...' : '');
      updateChatSession(currentSession.id, { title });
    }

    const userMessage = { role: 'user' as const, content: input.trim() };
    const newMessages = [...messages, userMessage];
    updateChatSession(currentSession.id, { messages: newMessages });
    setInput('');
    setIsLoading(true);

    try {
      const endpointURL = state.settings.chatProvider === 'local' ? state.settings.apiUrl : '/api';

      let systemPrompt = "You are a friendly helper that knows the book industry. Any questions or concerns the user has about any part of the book planning or writing process, you know about it and provide expert advice.";

      // Inject context if a project or series is selected
      if (selectedContextId) {
        let project = state.projects.find(p => p.id === selectedContextId);
        let series = state.series.find(s => s.id === selectedContextId);
        
        if (project) {
          systemPrompt += `\n\nThe user has selected to discuss their novel titled "${project.title}". Here is the novel's context:\n`;
          
          if (project.seriesId) {
            const series = state.series.find(s => s.id === project.seriesId);
            if (series && series.premise) {
              systemPrompt += `\nSeries Context: This book is part of a series. Series Premise: ${series.premise}\n`;
            }
            const effectivePenName = project.penName || series?.penName;
            if (effectivePenName) {
              systemPrompt += `\nThe author's pen name is ${effectivePenName}.\n`;
            }
          } else if (project.penName) {
            systemPrompt += `\nThe author's pen name is ${project.penName}.\n`;
          }

          if (project.premise) systemPrompt += `\nPremise: ${project.premise}`;
          if (project.previousBooksSummary) systemPrompt += `\nPrevious Books Summary: ${project.previousBooksSummary}`;
          if (project.synopsis) systemPrompt += `\nSynopsis: ${project.synopsis}`;
          if (project.characters && project.characters.length > 0) {
            systemPrompt += `\nCharacters: ${JSON.stringify(project.characters)}`;
          }
          if (project.outline && project.outline.length > 0) {
            systemPrompt += `\nOutline: ${JSON.stringify(project.outline)}`;
          }
          if (project.chapters && project.chapters.length > 0) {
            const draftedChapters = project.chapters.filter(c => c.content && c.content.trim() !== '');
            if (draftedChapters.length > 0) {
              systemPrompt += `\n\nDrafted Chapters (injected directly into your system instructions):\n`;
              systemPrompt += `IMPORTANT: You have full access to these drafted chapters in your system prompt. If the user asks if you can see them, edit them, or reference them, acknowledge that you have them in your system prompt context and proceed with the request.\n`;
              draftedChapters.forEach(ch => {
                const outlineItem = project.outline.find(o => o.chapterNumber === ch.chapterNumber);
                const title = outlineItem ? outlineItem.title : `Chapter ${ch.chapterNumber}`;
                systemPrompt += `\n--- ${title} ---\n${ch.content}\n`;
              });
            }
          }
        } else if (series) {
          systemPrompt += `\n\nThe user has selected to discuss their series titled "${series.title}". Here is the series context:\n`;
          if (series.premise) systemPrompt += `\nSeries Premise: ${series.premise}\n`;
          if (series.penName) systemPrompt += `\nThe author's pen name is ${series.penName}.\n`;
          const seriesBooks = state.projects.filter(p => p.seriesId === series.id);
          if (seriesBooks.length > 0) {
            systemPrompt += `\nBooks in this series:\n` + seriesBooks.map(b => `- ${b.title}: ${b.premise}`).join('\n');
          }
        }
      }

      // Inject context from custom attached files
      if (currentSession.attachments && currentSession.attachments.length > 0) {
        systemPrompt += `\n\n--- ADDITIONAL ATTACHED REFERENCE FILES ---`;
        systemPrompt += `\nThe user has attached the following reference file(s) for extra context in this chat session. Use them to answer questions or fulfill requests:\n`;
        currentSession.attachments.forEach(att => {
          systemPrompt += `\n--- Attached File: ${att.name} (${formatFileSize(att.size)}) ---\n${att.content}\n`;
        });
      }

      // Format messages for the API (which expects { role: 'system'|'user'|'assistant', content })
      const apiMessages = [
        { role: 'system' as const, content: systemPrompt },
        ...newMessages
      ];

      const chatApiKey = state.settings.apiKeys?.[state.settings.chatProvider as keyof typeof state.settings.apiKeys] || '';
      const chatTimeoutMs = (state.settings.requestTimeoutMinutes || 10) * 60 * 1000;
      setStreamingContent('');

      const response = await generateChatCompletion(
        endpointURL,
        currentModel,
        apiMessages,
        0.7,
        undefined,
        state.settings.chatProvider,
        controller.signal,
        chatTimeoutMs,
        chatApiKey,
        (_delta, fullText) => setStreamingContent(fullText)
      );

      updateChatSession(currentSession.id, { messages: [
        ...newMessages,
        { role: 'assistant', content: response }
      ]});
    } catch (error: any) {
      if (error.name === 'AbortError' || error.message === 'Request cancelled by user.') {
        console.log("Chat response generation cancelled by user.");
      } else {
        console.error("Chat Error:", error);
        updateChatSession(currentSession.id, { messages: [
          ...newMessages,
          { role: 'assistant', content: `**Error:** ${error.message || "Something went wrong."}` }
        ]});
      }
    } finally {
      setIsLoading(false);
      setStreamingContent('');
      abortControllerRef.current = null;
    }
  };

  const handleCopyChat = () => {
    const text = messages.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}:\n${m.content}`).join('\n\n---\n\n');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
        .catch(err => {
          console.error('Failed to copy text: ', err);
          fallbackCopyText(text);
        });
    } else {
      fallbackCopyText(text);
    }
  };

  const handleCopyMessage = (text: string, idx: number) => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => {
          setCopiedMessageIdx(idx);
          setTimeout(() => setCopiedMessageIdx(null), 2000);
        })
        .catch(() => {
          fallbackCopyText(text);
          setCopiedMessageIdx(idx);
          setTimeout(() => setCopiedMessageIdx(null), 2000);
        });
    } else {
      fallbackCopyText(text);
      setCopiedMessageIdx(idx);
      setTimeout(() => setCopiedMessageIdx(null), 2000);
    }
  };

  const fallbackCopyText = (text: string) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.top = "0";
    textArea.style.left = "0";
    textArea.style.position = "fixed";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      const successful = document.execCommand('copy');
      if (successful) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        console.error('Fallback copy failed');
      }
    } catch (err) {
      console.error('Fallback copy failed', err);
    }
    document.body.removeChild(textArea);
  };

  const handleDownloadChat = () => {
    const title = currentSession?.title || 'Planning Chat';
    const markdownContent = `# ${title}\n\n` + messages.map(m => `### ${m.role === 'user' ? 'User' : 'Assistant'}\n\n${m.content}`).join('\n\n---\n\n');
    const blob = new Blob([markdownContent], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const sanitizedTitle = (currentSession?.title || 'planning-chat')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const filename = `${sanitizedTitle || 'planning-chat'}.md`;
    
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClearChat = async () => {
    if (await showConfirm('Are you sure you want to clear the chat history?', { type: 'warning' })) {
      if (currentSession) {
        updateChatSession(currentSession.id, { messages: [] });
      }
    }
  };

  if (!currentSession) {
    return (
      <div className="flex-1 flex items-center justify-center bg-transparent h-full">
        <div className="text-center max-w-sm">
          <MessageSquare className="mx-auto h-12 w-12 text-slate-400 mb-4 opacity-50" />
          <h2 className="text-xl font-medium text-slate-900">No chat selected</h2>
          <p className="text-sm text-slate-600 mt-2">Select a planning chat from the sidebar or create a new one to begin.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent overflow-hidden relative">
      <div className={`h-10 w-full shrink-0 flex items-center justify-end px-6 ${isSidebarCollapsed ? 'pl-14' : 'pl-6'} transition-[padding] duration-300`}>
        {messages.length > 0 && (
          <div className="flex items-center gap-2 z-10 app-no-drag">
            <button onClick={handleCopyChat} className="p-1.5 px-2.5 bg-white/80 backdrop-blur-sm border border-white/60 text-slate-600 hover:bg-white text-xs font-medium rounded-lg shadow-sm transition-all flex items-center gap-1.5 app-no-drag" title="Copy Chat">
              {copied ? (
                <>
                  <Check size={14} className="text-emerald-500" />
                  <span className="text-emerald-600 font-semibold">Copied!</span>
                </>
              ) : (
                <>
                  <Copy size={14} /> Copy
                </>
              )}
            </button>
            <button onClick={handleDownloadChat} className="p-1.5 px-2.5 bg-white/80 backdrop-blur-sm border border-white/60 text-slate-600 hover:bg-white text-xs font-medium rounded-lg shadow-sm transition-all flex items-center gap-1.5 app-no-drag" title="Download Chat">
              <Download size={14} /> Download
            </button>
            <button onClick={handleClearChat} className="p-1.5 px-2.5 bg-white/80 backdrop-blur-sm border border-red-100 text-red-500 hover:bg-red-50 hover:border-red-200 text-xs font-medium rounded-lg shadow-sm transition-all flex items-center gap-1.5 app-no-drag" title="Clear Chat">
              <Trash2 size={14} /> Clear
            </button>
          </div>
        )}
      </div>

      {messages.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8">
          <h2 className="text-4xl font-semibold text-slate-800 tracking-tight mb-8">Ask away!</h2>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-6 pb-6 pt-2 space-y-6 custom-scrollbar">
          {messages.map((msg, i) => (
            <div key={i} className={`flex gap-4 max-w-3xl mx-auto ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {msg.role === 'assistant' && (
                <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center shrink-0">
                  <Bot size={16} className="text-indigo-600" />
                </div>
              )}
              <div className={`px-5 py-3.5 rounded-2xl text-sm leading-relaxed ${msg.role === 'user'
                ? 'bg-indigo-600 text-white rounded-br-sm'
                : 'bg-white/60 border border-white/60 text-slate-800 rounded-bl-sm shadow-sm'
                }`}>
                {msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap select-text">{msg.content}</div>
                ) : (
                  <div className="text-slate-800 select-text">
                    {renderMarkdown(msg.content)}
                    <div className="mt-2.5 pt-2 border-t border-slate-200/50 flex justify-end select-none">
                      <button
                        onClick={() => handleCopyMessage(msg.content, i)}
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-indigo-600 transition-colors py-1 px-2 rounded-md hover:bg-slate-100/80 cursor-pointer"
                        title="Copy response text"
                      >
                        {copiedMessageIdx === i ? (
                          <>
                            <Check size={13} className="text-emerald-500" />
                            <span className="text-emerald-600 font-semibold">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={13} />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {msg.role === 'user' && (
                <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center shrink-0">
                  <User size={16} className="text-slate-600" />
                </div>
              )}
            </div>
          ))}
          {isLoading && (
            <div className="flex gap-4 max-w-3xl mx-auto justify-start items-start">
              <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center shrink-0">
                <Bot size={16} className="text-indigo-600" />
              </div>
              {streamingContent ? (
                <div className="px-5 py-3.5 rounded-2xl text-sm leading-relaxed bg-white/60 border border-white/60 text-slate-800 rounded-bl-sm shadow-sm">
                  <div className="text-slate-800 select-text">
                    {renderMarkdown(streamingContent)}
                    <div className="mt-2.5 pt-2 border-t border-slate-200/50 flex items-center justify-between gap-3 select-none">
                      <span className="flex items-center gap-1.5 text-xs text-slate-400">
                        <Loader2 size={12} className="animate-spin text-indigo-500" />
                        Streaming... ({formatElapsedSeconds(elapsedSeconds)})
                      </span>
                      <button
                        onClick={handleCancel}
                        className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-red-600 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                        title="Cancel chat response (Esc)"
                      >
                        <Square size={10} className="fill-current text-slate-500" />
                        <span>Stop</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="px-5 py-3.5 rounded-2xl bg-white/60 border border-white/60 text-slate-800 rounded-bl-sm shadow-sm flex flex-col gap-1.5">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <Loader2 size={14} className="animate-spin text-indigo-500" />
                      <span className="text-sm text-slate-600">
                        Thinking... ({formatElapsedSeconds(elapsedSeconds)})
                      </span>
                    </div>
                    <button
                      onClick={handleCancel}
                      className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-red-600 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer ml-1"
                      title="Cancel chat response (Esc)"
                    >
                      <Square size={10} className="fill-current text-slate-500" />
                      <span>Stop</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Thinking/reasoning models may take a couple of minutes before text appears.
                  </p>
                </div>
              )}
            </div>
          )}
          <div ref={messagesEndRef} className="h-4" />
        </div>
      )}

      {/* Input Area */}
      <div className="p-4 bg-white/40 border-t border-white/40 shrink-0">
        <div className="max-w-3xl mx-auto">
          <div className="flex flex-wrap items-center gap-2 mb-2 px-2">
            <div className="flex items-center gap-1 text-xs text-slate-500 font-medium">
              <Book size={14} />
              <span>Attach Context:</span>
            </div>
            <select
              value={selectedContextId}
              onChange={(e) => updateChatSession(currentSession.id, { contextId: e.target.value })}
              className="text-xs bg-white/50 border border-white/60 rounded px-2 py-1 outline-none focus:ring-1 focus:ring-indigo-300 text-slate-700 cursor-pointer"
            >
              <option value="">None (General Chat)</option>
              <optgroup label="Series">
                {state.series.map(s => (
                  <option key={s.id} value={s.id}>{s.title || 'Untitled Series'}</option>
                ))}
              </optgroup>
              <optgroup label="Books">
                {state.projects.map(p => (
                  <option key={p.id} value={p.id}>{p.title || 'Untitled Book'}</option>
                ))}
              </optgroup>
            </select>

            <div className="h-4 w-px bg-slate-300 mx-1 hidden sm:block" />

            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".txt,.md,.markdown,.json,.csv,.log,.yaml"
              multiple
              className="hidden"
            />

            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100/80 border border-indigo-200/80 rounded-md transition-colors cursor-pointer"
              title="Upload text file context (.txt, .md, .json, .csv)"
            >
              <Paperclip size={13} />
              <span>Attach File</span>
            </button>
          </div>

          {/* Attached Files Badges */}
          {currentSession.attachments && currentSession.attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2.5 px-2">
              {currentSession.attachments.map(att => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/90 border border-indigo-200/80 text-indigo-700 text-xs font-medium shadow-xs"
                >
                  <FileText size={13} className="text-indigo-500 shrink-0" />
                  <span className="max-w-[150px] truncate" title={att.name}>{att.name}</span>
                  <span className="text-[10px] text-indigo-400 font-normal shrink-0">({formatFileSize(att.size)})</span>
                  <button
                    onClick={() => setPreviewAttachment(att)}
                    title="Preview Attached File"
                    className="p-0.5 hover:bg-indigo-100 rounded text-indigo-500 hover:text-indigo-800 transition-colors ml-0.5 cursor-pointer"
                  >
                    <Eye size={12} />
                  </button>
                  <button
                    onClick={() => handleRemoveAttachment(att.id)}
                    title="Remove Attachment"
                    className="p-0.5 hover:bg-red-100 rounded text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="relative flex items-end bg-white rounded-2xl p-2.5 shadow-sm border border-slate-200 focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-400 transition-all">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && isLoading) {
                  e.preventDefault();
                  handleCancel();
                } else if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (!isLoading) {
                    handleSend();
                  }
                }
              }}
              placeholder="Ask me anything about planning your novel..."
              className="flex-1 bg-transparent border-none outline-none pl-4 pr-2 py-1.5 text-slate-800 placeholder-slate-400 text-sm resize-none max-h-48 custom-scrollbar leading-relaxed"
            />

            <div className="flex items-center gap-2 shrink-0 pb-0.5 pl-2">
              <div className="relative">
                <input
                  type="text"
                  list="planning-chat-models"
                  value={currentModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  placeholder={loadingModels ? "Loading..." : "Model ID"}
                  className="w-32 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium py-1.5 px-3 rounded-full outline-none transition-colors border border-transparent placeholder-slate-400"
                />
                <datalist id="planning-chat-models">
                  {availableModels.map(m => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </datalist>
              </div>

              {isLoading ? (
                <button
                  onClick={handleCancel}
                  className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-900 text-white flex items-center justify-center transition-all shrink-0 cursor-pointer shadow-sm active:scale-95"
                  title="Cancel generation (Esc)"
                >
                  <Square size={13} className="fill-current" />
                </button>
              ) : (
                <button
                  onClick={handleSend}
                  disabled={!input.trim()}
                  className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center disabled:opacity-50 disabled:bg-slate-400 transition-colors shrink-0 cursor-pointer"
                  title="Send message (Enter)"
                >
                  <Send size={15} className="ml-0.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* File Attachment Preview Modal */}
      {previewAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 app-no-drag select-auto">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 app-no-drag select-auto">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0 text-indigo-600">
                  <FileText size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 truncate">{previewAttachment.name}</h3>
                  <p className="text-xs text-slate-500">{formatFileSize(previewAttachment.size)} • File Attachment Context</p>
                </div>
              </div>
              <button
                onClick={() => setPreviewAttachment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 flex-1 overflow-y-auto bg-slate-900 text-slate-100 font-mono text-xs leading-relaxed whitespace-pre-wrap selection:bg-indigo-500 selection:text-white custom-scrollbar">
              {previewAttachment.content || <span className="text-slate-500 italic">Empty file content</span>}
            </div>
            <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
              <button
                onClick={() => setPreviewAttachment(null)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
