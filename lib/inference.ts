import JSON5 from 'json5';
import type { ParsedStoryBible, StoryBibleImportMode } from './storyBibleParser';

export type Message = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

let inferenceAllowed = true;
let defaultRequestTimeoutMs = 5 * 60 * 1000;
let disableLocalThinking = false;

export function setInferenceAllowed(allowed: boolean) {
  inferenceAllowed = allowed;
}

export function isInferenceAllowed() {
  return inferenceAllowed;
}

export function setInferenceOptions(options: {
  defaultTimeoutMs?: number;
  disableLocalThinking?: boolean;
}) {
  if (typeof options.defaultTimeoutMs === 'number' && Number.isFinite(options.defaultTimeoutMs) && options.defaultTimeoutMs > 0) {
    defaultRequestTimeoutMs = options.defaultTimeoutMs;
  }
  if (typeof options.disableLocalThinking === 'boolean') {
    disableLocalThinking = options.disableLocalThinking;
  }
}

export async function generateChatCompletion(
  apiUrl: string,
  model: string,
  messages: Message[],
  temperature = 0.7,
  max_tokens?: number,
  provider?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  apiKey?: string,
  onChunk?: (delta: string, fullText: string) => void
) {
  if (!inferenceAllowed) {
    throw new Error('AI capabilities are currently disabled in Settings.');
  }
  let timerId: NodeJS.Timeout | null = null;
  let maxTotalTimerId: NodeJS.Timeout | null = null;
  let isTimedOut = false;
  const controller = new AbortController();

  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', () => controller.abort());
    }
  }

  const effectiveTimeoutMs = (timeoutMs && timeoutMs > 0) ? timeoutMs : defaultRequestTimeoutMs;
  const maxTotalTimeoutMs = Math.max(effectiveTimeoutMs, 30 * 60 * 1000);

  const resetInactivityTimer = () => {
    if (effectiveTimeoutMs <= 0) return;
    if (timerId) clearTimeout(timerId);
    timerId = setTimeout(() => {
      isTimedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);
  };

  if (effectiveTimeoutMs > 0) {
    resetInactivityTimer();
    if (onChunk) {
      maxTotalTimerId = setTimeout(() => {
        isTimedOut = true;
        controller.abort();
      }, maxTotalTimeoutMs);
    }
  }

  try {
    // When calling a local server, route via /api/chat/completions so Node.js handles it without browser CORS restrictions
    const isDirectLocal = provider === 'local' && (apiUrl.startsWith('http://') || apiUrl.startsWith('https://'));
    const targetEndpoint = isDirectLocal ? '/api/chat/completions' : `${apiUrl}/chat/completions`;
    const localApiUrl = (apiUrl && apiUrl !== '/api' && !apiUrl.endsWith('/api')) ? apiUrl : undefined;

    const res = await fetch(targetEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {})
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        ...(max_tokens && { max_tokens }),
        ...(provider && { provider }),
        ...(apiKey && { apiKey }),
        ...(localApiUrl ? { apiUrl: localApiUrl } : {}),
        ...(onChunk ? { stream: true } : {}),
        ...(effectiveTimeoutMs > 0 ? { timeoutMs: effectiveTimeoutMs } : {}),
        ...(provider === 'local' && disableLocalThinking ? { disableLocalThinking: true } : {})
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text();
      let parsedErr = errText;
      try {
        const jsonErr = JSON.parse(errText);
        if (jsonErr.error) {
          parsedErr = typeof jsonErr.error === 'string' ? jsonErr.error : JSON.stringify(jsonErr.error);
        }
      } catch (e) {
        // use raw text
      }
      throw new Error(`API Error (${res.status}): ${parsedErr}`);
    }

    let content = '';

    if (onChunk && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (payloadStr === '[DONE]') continue;
            let parsed: any;
            try {
              parsed = JSON.parse(payloadStr);
            } catch {
              continue;
            }
            if (parsed.error) {
              throw new Error(`API Error: ${parsed.error}`);
            }
            if (parsed.thinking) {
              resetInactivityTimer();
            }
            if (parsed.delta) {
              resetInactivityTimer();
              content += parsed.delta;
              onChunk(parsed.delta, content);
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
    } else {
      const data = await res.json();
      if (data.error) {
        const errDetail = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
        throw new Error(`API Error: ${errDetail}`);
      }

      content = data.choices?.[0]?.message?.content || '';
    }

    if (timerId) clearTimeout(timerId);
    if (maxTotalTimerId) clearTimeout(maxTotalTimerId);

    if (!content || !content.trim()) {
      throw new Error(`The AI model (${model}) returned an empty response. This can happen if the provider filters the output, encounters an internal error, or runs out of tokens.`);
    }

    // Log request & response together
    fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timestamp: new Date().toISOString(),
        model,
        provider,
        messages,
        response: content
      })
    }).catch(e => console.error("Logging error", e));

    return content;
  } catch (error: any) {
    if (timerId) clearTimeout(timerId);
    if (maxTotalTimerId) clearTimeout(maxTotalTimerId);

    let errorMessage = error.message || error.toString();

    if (isTimedOut) {
      const timeoutMin = effectiveTimeoutMs ? Math.round(effectiveTimeoutMs / 60000) : 5;
      const isLocal = provider === 'local';
      errorMessage = isLocal
        ? `Request timed out after ${timeoutMin} minute(s).\n\n` +
          `• Analyzing a full manuscript or running a large local/reasoning model can take several minutes to process.\n` +
          `• Solution: Increase the Request Timeout Limit in Settings, enable "Skip thinking/reasoning for local models" for faster local output, or analyze one chapter at a time.`
        : `Request timed out after ${timeoutMin} minute(s) of inactivity.\n\n` +
          `• Deep reasoning models (like Astra) or large attached contexts can take several minutes before outputting text.\n` +
          `• Solution: Increase the Request Timeout Limit in Settings (up to 30 minutes), try a faster model, or reduce the attached context.`;
    } else if (error.name === 'AbortError') {
      console.log("Chat completion request aborted by user.");
      errorMessage = "Request cancelled by user.";
    } else if (error.name === 'TypeError' && error.message === 'Failed to fetch') {
      errorMessage = `Failed to connect to AI server at ${apiUrl}. Please check that your network connection and server are running.`;
    }

    // Log error to /api/log so inference_logs.txt records failure reason
    fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timestamp: new Date().toISOString(),
        model,
        provider,
        messages,
        response: `[ERROR] ${errorMessage}`
      })
    }).catch(e => console.error("Logging error", e));

    console.error("Inference Error:", error);
    throw new Error(errorMessage);
  }
}

// Helpers for specific tasks

function unescapeRawString(str: string): string {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function cleanEndQuotesAndBraces(str: string): string {
  let s = str.trim();
  if (s.endsWith('}')) {
    s = s.substring(0, s.length - 1).trim();
  }
  if (s.endsWith('"') || s.endsWith("'")) {
    s = s.substring(0, s.length - 1);
  }
  return s;
}

function recoverManuscriptAnalysis(jsonStr: string) {
  const reportStartPattern = /"report"\s*:\s*"/;
  const matchStart = jsonStr.match(reportStartPattern);
  if (!matchStart) {
    throw new Error("Could not find 'report' field");
  }
  const startIdx = matchStart.index! + matchStart[0].length;

  const suggestedEditsIdx = jsonStr.indexOf('suggestedEdits');
  if (suggestedEditsIdx === -1) {
    let rawReport = jsonStr.substring(startIdx);
    rawReport = cleanEndQuotesAndBraces(rawReport);
    return { report: unescapeRawString(rawReport), suggestedEdits: [] };
  }

  const contextBefore = jsonStr.substring(Math.max(0, suggestedEditsIdx - 10), suggestedEditsIdx);
  const isEscaped = contextBefore.includes('\\"');

  let report = "";
  let suggestedEdits: any[] = [];

  if (isEscaped) {
    const backslashIdx = jsonStr.lastIndexOf('\\', suggestedEditsIdx);
    const splitIdx = backslashIdx !== -1 ? backslashIdx : suggestedEditsIdx - 1;
    
    const rawReport = jsonStr.substring(startIdx, splitIdx);
    report = unescapeRawString(rawReport);

    const arrayStartIdx = jsonStr.indexOf('[', suggestedEditsIdx);
    if (arrayStartIdx !== -1) {
      let rawSuggested = jsonStr.substring(arrayStartIdx);
      rawSuggested = cleanEndQuotesAndBraces(rawSuggested);
      const unescapedSuggested = unescapeRawString(rawSuggested);
      try {
        suggestedEdits = JSON5.parse(unescapedSuggested);
      } catch (e: any) {
        console.error("Failed to parse unescaped suggestedEdits:", e.message);
      }
    }
  } else {
    const reportEndPattern = /["']?\s*,\s*["']?suggestedEdits["']?\s*:/;
    const matchEnd = jsonStr.match(reportEndPattern);
    if (matchEnd) {
      const endIdx = matchEnd.index!;
      const rawReport = jsonStr.substring(startIdx, endIdx);
      report = unescapeRawString(rawReport);

      const suggestedEditsStartIdx = matchEnd.index! + matchEnd[0].length;
      let arrayStr = jsonStr.substring(suggestedEditsStartIdx).trim();
      if (arrayStr.endsWith('}')) {
        arrayStr = arrayStr.substring(0, arrayStr.length - 1).trim();
      }
      try {
        suggestedEdits = JSON5.parse(arrayStr);
      } catch (e: any) {
        if (!arrayStr.startsWith('[')) arrayStr = '[' + arrayStr;
        if (!arrayStr.endsWith(']')) arrayStr = arrayStr + ']';
        try {
          suggestedEdits = JSON5.parse(arrayStr);
        } catch (e2: any) {
          console.error("Failed to parse suggestedEdits:", e2.message);
        }
      }
    } else {
      let rawReport = jsonStr.substring(startIdx);
      rawReport = cleanEndQuotesAndBraces(rawReport);
      report = unescapeRawString(rawReport);
    }
  }

  return { report, suggestedEdits };
}

function parseJSONWithRepair(text: string) {
  let jsonStr = text;
  
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    const lastBrace = text.lastIndexOf('}');
    if (lastBrace !== -1) {
      jsonStr = text.substring(firstBrace, lastBrace + 1);
    }
  } else if (firstBracket !== -1) {
    const lastBracket = text.lastIndexOf(']');
    if (lastBracket !== -1) {
      jsonStr = text.substring(firstBracket, lastBracket + 1);
    }
  } else {
    jsonStr = text.replace(/```(?:json)?/gi, '').trim();
  }

  try {
    return JSON.parse(jsonStr);
  } catch (err) {
    try {
      return JSON5.parse(jsonStr);
    } catch (err2) {
      // Try to recover manually
      try {
        return recoverManuscriptAnalysis(jsonStr);
      } catch (recoveryErr) {
        console.error("Manuscript analysis custom recovery failed:", recoveryErr);
      }

      // Repair truncated array (model cut off before finishing)
      const firstBracketIdx = jsonStr.indexOf('[');
      const lastBraceIdx = jsonStr.lastIndexOf('}');
      if (lastBraceIdx !== -1) {
        let chopped = jsonStr.substring(firstBracketIdx !== -1 ? firstBracketIdx : 0, lastBraceIdx + 1) + ']';
        if (!chopped.startsWith('[')) chopped = '[' + chopped;
        try {
          return JSON5.parse(chopped);
        } catch (err3) {
          // ignore
        }
      }

      // Last resort: maybe it output an object instead of array?
      const objMatch = text.match(/\{[\s\S]*\}/);
      if (objMatch) {
        return JSON5.parse(objMatch[0]);
      }
      throw err2;
    }
  }
}

export type SeriesContext = {
  premise?: string;
  penName?: string;
  previousBooksSummary?: string;
};

function buildSeriesContextString(seriesContext?: SeriesContext) {
  if (!seriesContext) return '';
  let str = '';
  if (seriesContext.penName) {
    str += `\n\nThe author's pen name is ${seriesContext.penName}. Match their typical style and expectations.`;
  }
  if (seriesContext.premise) {
    str += `\n\n--- SERIES CONTEXT ---\nThis book belongs to a larger series. Here is the series premise/bible:\n${seriesContext.premise}\n------------------------\n`;
  }
  if (seriesContext.previousBooksSummary) {
    str += `\n\n--- PREVIOUS BOOKS SUMMARY ---\nHere is a summary of what happened in previous books in this series:\n${seriesContext.previousBooksSummary}\n------------------------\n`;
  }
  return str;
}

export type WritingGuardrails = {
  craft: string;
  antiSlop: string;
  antiPatterns: string;
};

function buildGuardrailsBlock(guardrails?: WritingGuardrails, intro?: string): string {
  if (!guardrails) return '';
  const parts: string[] = [];
  if (guardrails.craft && guardrails.craft.trim() !== '') {
    parts.push(`CRAFT GUIDELINES:\n${guardrails.craft.trim()}`);
  }
  if (guardrails.antiSlop && guardrails.antiSlop.trim() !== '') {
    parts.push(`BANNED WORDS (DO NOT USE THESE WORDS/PHRASES):\n${guardrails.antiSlop.trim()}`);
  }
  if (guardrails.antiPatterns && guardrails.antiPatterns.trim() !== '') {
    parts.push(`ANTI-PATTERNS (AVOID THESE STRUCTURES):\n${guardrails.antiPatterns.trim()}`);
  }
  if (parts.length === 0) return '';
  const header = intro
    ? `--- CRITICAL WRITING GUARDRAILS ---\n${intro}\n\n`
    : `--- CRITICAL WRITING GUARDRAILS ---\n`;
  return `${header}${parts.join('\n\n')}\n\n---------------------------------------\n\n`;
}

function findPovCharacter(povName?: string, characters?: any[]): any | undefined {
  if (!povName || !povName.trim() || !characters || characters.length === 0) return undefined;
  const target = povName.trim().toLowerCase();

  // 1. Exact full-name match
  const exact = characters.find(c => typeof c?.name === 'string' && c.name.trim().toLowerCase() === target);
  if (exact) return exact;

  // 2. First-name or substring match (e.g. "Annie" matching "Annie Mercer")
  return characters.find(c => {
    if (typeof c?.name !== 'string') return false;
    const name = c.name.trim().toLowerCase();
    return name.includes(target) || target.includes(name) || name.split(/\s+/)[0] === target.split(/\s+/)[0];
  });
}

export function findActivePovCharacter(povName?: string, characters?: any[]): any | undefined {
  return findPovCharacter(povName, characters);
}

export function isSamePovCharacter(povA?: string, povB?: string, characters?: any[]): boolean {
  const a = (povA || '').trim().toLowerCase();
  const b = (povB || '').trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;

  const charA = findPovCharacter(povA, characters);
  const charB = findPovCharacter(povB, characters);
  if (charA && charB) {
    if (charA.id && charB.id) return charA.id === charB.id;
    return String(charA.name || '').trim().toLowerCase() === String(charB.name || '').trim().toLowerCase();
  }
  return a.split(/\s+/)[0] === b.split(/\s+/)[0];
}

export function hasCharacterVoiceGuide(char: any): boolean {
  if (!char || typeof char !== 'object') return false;
  return Boolean(
    char.sentenceCadence?.trim() ||
      char.internalMonologue?.trim() ||
      char.humorStyle?.trim() ||
      char.wordChoice?.trim() ||
      char.voiceSample?.trim()
  );
}

function truncateToWordBudget(text: string, maxWords: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ');
  if (words.length <= maxWords) return cleaned;
  // Prefer ending on a complete sentence within budget
  const sentences = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [cleaned];
  let out = '';
  let count = 0;
  for (const s of sentences) {
    const sWords = s.trim().split(/\s+/).length;
    if (count > 0 && count + sWords > maxWords) break;
    out += (out ? ' ' : '') + s.trim();
    count += sWords;
    if (count >= maxWords) break;
  }
  if (!out || out.split(/\s+/).length > maxWords + 15) {
    return `${words.slice(0, maxWords).join(' ')}...`;
  }
  return out;
}

function pickPrioritySentences(text: string, priorityPattern: RegExp, maxWords: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.split(/\s+/).length <= maxWords) return cleaned;
  const sentences = (cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) || [cleaned])
    .map(s => s.trim())
    .filter(Boolean);
  const prioritized = sentences.filter(s => priorityPattern.test(s));
  const rest = sentences.filter(s => !priorityPattern.test(s));
  const ordered = prioritized.length > 0 ? [...prioritized, ...rest] : sentences;
  const selected: string[] = [];
  let words = 0;
  for (const s of ordered) {
    const w = s.split(/\s+/).length;
    if (words > 0 && words + w > maxWords) continue;
    selected.push(s);
    words += w;
    if (words >= maxWords) break;
  }
  return selected.length > 0 ? selected.join(' ') : truncateToWordBudget(cleaned, maxWords);
}

function summarizeCharacterVoiceInline(char: any): string {
  const parts: string[] = [];
  if (char.sentenceCadence?.trim()) parts.push(`Cadence: ${char.sentenceCadence.trim()}`);
  if (char.internalMonologue?.trim()) parts.push(`Internal Lens: ${char.internalMonologue.trim()}`);
  if (char.humorStyle?.trim()) parts.push(`Humor: ${char.humorStyle.trim()}`);
  if (char.wordChoice?.trim()) parts.push(`Word Choice & Taboos: ${char.wordChoice.trim()}`);
  if (parts.length === 0 && char.distinctFeatures?.trim()) {
    parts.push(`Mannerisms: ${char.distinctFeatures.trim()}`);
  }
  return parts.join(' | ');
}

/**
 * Compact 1-2 line contrast summary for off-stage POV foils so the active POV prompt
 * isn't bloated with another 500-word voice essay.
 */
function summarizeFoilContrast(char: any): string {
  const parts: string[] = [];
  if (char.sentenceCadence?.trim()) {
    parts.push(`Cadence: ${truncateToWordBudget(char.sentenceCadence, 28)}`);
  }
  if (char.humorStyle?.trim()) {
    parts.push(`Humor: ${truncateToWordBudget(char.humorStyle, 22)}`);
  }
  if (char.wordChoice?.trim()) {
    parts.push(`Diction: ${truncateToWordBudget(char.wordChoice, 22)}`);
  }
  return parts.join(' | ');
}

/**
 * Extracts spoken-dialogue-only voice rules for non-POV speakers (omitting internalMonologue
 * and prioritizing turn length, nicknames/forms of address, and taboos).
 */
function summarizeSpokenDialogueVoice(char: any, isLocal = false): string {
  const parts: string[] = [];
  if (char.sentenceCadence?.trim()) {
    const spokenCadence = pickPrioritySentences(
      char.sentenceCadence,
      /\b(spoken|dialogue|turn|turns|speak|speaks|answer|answers|pace|pause|words|loud|quiet|interrupt|floor|question)\b/i,
      isLocal ? 55 : 85
    );
    parts.push(`Spoken Cadence: ${spokenCadence}`);
  }
  if (char.humorStyle?.trim()) {
    parts.push(`Humor: ${truncateToWordBudget(char.humorStyle, isLocal ? 40 : 65)}`);
  }
  if (char.wordChoice?.trim()) {
    const spokenDiction = pickPrioritySentences(
      char.wordChoice,
      /\b(call|calls|nickname|address|never|save|favor|hon|taboo|swear|damn|hell|shit|fuck|profanity|name|names|greeting)\b/i,
      isLocal ? 75 : 115
    );
    parts.push(`Word Choice, Address & Taboos: ${spokenDiction}`);
  }
  if (parts.length === 0 && char.distinctFeatures?.trim()) {
    parts.push(`Mannerisms: ${truncateToWordBudget(char.distinctFeatures, 40)}`);
  }
  return parts.join(' | ');
}

function extractCharacterMatchTokens(name: string): string[] {
  const tokens = new Set<string>();
  const trimmed = name.trim();
  if (!trimmed) return [];
  tokens.add(trimmed.toLowerCase());

  // Extract quoted or parenthetical nicknames (e.g., Dorothy 'Dot' Mercer -> Dot)
  const nickMatches = trimmed.matchAll(/['"“‘(]([^'"”’)]+)['"”’)]/g);
  for (const m of nickMatches) {
    const nick = m[1]?.trim().toLowerCase();
    if (nick && nick.length >= 2) tokens.add(nick);
  }

  // First name (avoid matching shared surnames alone, e.g., Annie Mercer vs Dot Mercer)
  const firstName = trimmed.replace(/['"“‘(][^'"”’)]+['"”’)]/g, '').trim().split(/\s+/)[0]?.toLowerCase();
  if (firstName && firstName.length >= 3) {
    tokens.add(firstName);
  }
  return Array.from(tokens);
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function filterOnStageNonPovCharacters(
  characters?: any[],
  activePovChar?: any,
  sceneText?: string
): any[] {
  if (!characters || characters.length === 0) return [];
  const activeId = activePovChar?.id;
  const activeName = (activePovChar?.name || '').trim().toLowerCase();
  const nonPov = characters.filter(c => {
    if (!c?.name?.trim()) return false;
    if ((activeId && c.id === activeId) || (activeName && c.name.trim().toLowerCase() === activeName)) {
      return false;
    }
    return true;
  });

  if (!sceneText || !sceneText.trim()) return nonPov;

  const matched = nonPov.filter(c => {
    const tokens = extractCharacterMatchTokens(c.name);
    return tokens.some(tok => new RegExp(`\\b${escapeRegex(tok)}\\b`, 'i').test(sceneText));
  });

  // If the outline/scene text didn't explicitly name anyone, fall back to a small slice of cast
  return matched.length > 0 ? matched : nonPov.slice(0, 4);
}

function findContrastFoilCharacters(
  activePovChar: any,
  characters?: any[],
  previousPovName?: string,
  outline?: any[]
): any[] {
  if (!activePovChar || !characters || characters.length <= 1) return [];

  const foils: any[] = [];
  const seen = new Set<string>();
  const activeKey = (activePovChar.id || activePovChar.name || '').toString().toLowerCase();
  seen.add(activeKey);

  const pushIfNew = (candidate: any) => {
    if (!candidate) return;
    const key = (candidate.id || candidate.name || '').toString().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    foils.push(candidate);
  };

  if (previousPovName?.trim()) {
    pushIfNew(findPovCharacter(previousPovName, characters));
  }

  if (Array.isArray(outline)) {
    for (const ch of outline) {
      if (ch?.pov?.trim()) {
        pushIfNew(findPovCharacter(ch.pov, characters));
      }
      if (foils.length >= 2) break;
    }
  }

  if (foils.length === 0) {
    for (const c of characters) {
      if (/protagonist|love interest|lead|co-lead|main/i.test(c?.role || '')) {
        pushIfNew(c);
      }
      if (foils.length >= 2) break;
    }
  }

  return foils.slice(0, 2);
}

function buildActivePovVoiceBlock(
  povName?: string,
  characters?: any[],
  previousPovName?: string,
  povType?: string,
  outline?: any[]
): string {
  const povChar = findPovCharacter(povName, characters);
  if (!povChar) {
    if (!povName?.trim()) return '';
    let fallback = `--- ACTIVE POV CHARACTER VOICE ANCHOR ---\n`;
    fallback += `Active POV Narrator: ${povName.trim()}${povType ? ` (${povType})` : ''}\n`;
    fallback += `Every line of narration, internal monologue, sensory filtering, humor, and word choice MUST belong unmistakably to ${povName.trim()}.\n`;
    if (previousPovName?.trim() && !isSamePovCharacter(povName, previousPovName, characters)) {
      fallback += `- POV SWITCH ALERT: The previous chapter was narrated by ${previousPovName.trim()}. Do NOT carry over ${previousPovName.trim()}'s sentence rhythm, humor, or internal monologue habits.\n`;
    }
    return `${fallback}\n`;
  }

  const psychLines: string[] = [];
  psychLines.push(`Active POV Character: ${povChar.name}${povChar.role ? ` (${povChar.role})` : ''}`);
  if (povChar.identity?.trim()) psychLines.push(`Identity & Background: ${povChar.identity.trim()}`);
  if (povChar.description?.trim()) psychLines.push(`Overview: ${povChar.description.trim()}`);
  if (povChar.distinctFeatures?.trim()) psychLines.push(`Physical Mannerisms & Traits: ${povChar.distinctFeatures.trim()}`);
  if (povChar.coreValues?.trim()) psychLines.push(`Core Values: ${povChar.coreValues.trim()}`);
  if (povChar.flaws?.trim()) psychLines.push(`Flaws & Blind Spots: ${povChar.flaws.trim()}`);
  if (povChar.fears?.trim()) psychLines.push(`Deepest Fears: ${povChar.fears.trim()}`);
  if (povChar.want?.trim()) psychLines.push(`Want (External Goal): ${povChar.want.trim()}`);
  if (povChar.need?.trim()) psychLines.push(`Need (Internal Growth): ${povChar.need.trim()}`);
  if (povChar.lie?.trim()) psychLines.push(`The Lie They Believe: ${povChar.lie.trim()}`);

  const voiceStyleLines: string[] = [];
  if (povChar.sentenceCadence?.trim()) {
    voiceStyleLines.push(`- Sentence Cadence & Rhythm: ${povChar.sentenceCadence.trim()}`);
  }
  if (povChar.internalMonologue?.trim()) {
    voiceStyleLines.push(`- Internal Monologue & Perceptual Lens: ${povChar.internalMonologue.trim()}`);
  }
  if (povChar.humorStyle?.trim()) {
    voiceStyleLines.push(`- Humor & Deflection Style: ${povChar.humorStyle.trim()}`);
  }
  if (povChar.wordChoice?.trim()) {
    voiceStyleLines.push(`- Word Choice, Metaphors & Taboos: ${povChar.wordChoice.trim()}`);
  }

  let block = `--- LAYERED VOICE ARCHITECTURE (AUTHOR CRAFT + ACTIVE POV CHARACTER VOICE) ---\n`;
  block += `LAYER 1 — AUTHOR / PEN NAME CRAFT BASELINE: Maintain the author's genre atmosphere, prose polish, scene pacing, sensory grounding density, dialogue-to-action ratio, and anti-slop guardrails so the book sounds written by the same author throughout.\n`;
  block += `LAYER 2 — ACTIVE POV CHARACTER VOICE (${povChar.name.toUpperCase()} — OVERRIDES NARRATOR CADENCE & DICTION): You are writing${povType ? ` in ${povType}` : ''} strictly inside ${povChar.name}'s head. Every sentence's cadence, internal monologue, humor, metaphor domain, and word choice MUST obey ${povChar.name}'s Character Voice Style Guide below. Whenever generic phrasing or another narrator's style conflicts with ${povChar.name}'s voice guide, ${povChar.name}'s voice guide WINS.\n\n`;
  block += `${psychLines.join('\n')}\n\n`;

  if (voiceStyleLines.length > 0) {
    block += `${povChar.name.toUpperCase()}'S CHARACTER VOICE STYLE GUIDE (MANDATORY):\n`;
    block += `${voiceStyleLines.join('\n')}\n\n`;
  }

  block += `VOICE DISCIPLINE:\n`;
  block += `- Filter what the narrator notices first, ignores, and misinterprets strictly through ${povChar.name}'s occupation, background, values, flaws, and emotional defenses.\n`;
  block += `- Obey ${povChar.name}'s exact sentence cadence, humor habits, contraction/slang register, and taboo words in BOTH internal narration and ${povChar.name}'s spoken dialogue.\n`;
  block += `- EMBODY, DON'T CHECKLIST: Express flaws, fears, internal needs, and lies through concrete action, physical sensation, and subtext. NEVER quote codex meta-labels or therapy-speak verbatim in prose (e.g., avoid literal labels like "self-deprecating laugh", "internal spiral", "taking up space", "failing [X]'s legacy", or "processing trauma").\n`;
  block += `- NO QUIRK SPAM OR DUPLICATE BEATS: Use any physical mannerism or signature quirk (e.g., a flour smudge, raised eyebrow, or catchphrase) at most ONCE per chapter, vary recurring conjunctions/connectors so sentences feel organic rather than mechanical, and never repeat the same micro-action or realization in consecutive paragraphs.\n`;

  const foils = findContrastFoilCharacters(povChar, characters, previousPovName, outline);
  const switchedFromPrev =
    previousPovName &&
    previousPovName.trim() !== '' &&
    !isSamePovCharacter(povChar.name, previousPovName, characters);

  if (switchedFromPrev) {
    block += `- POV SWITCH ALERT: The previous chapter was narrated by ${previousPovName}. Do NOT carry over ${previousPovName}'s voice, humor style, sentence rhythm, or internal monologue habits into this chapter. The shift into ${povChar.name}'s head must feel immediately unmistakable from sentence one.\n`;
  }

  for (const foil of foils) {
    const foilSummary = summarizeFoilContrast(foil);
    if (foilSummary) {
      block += `- CONTRASTIVE VOICE FOIL (YOU ARE ${povChar.name.toUpperCase()}, NOT ${foil.name.toUpperCase()}): ${foil.name}'s voice uses [${foilSummary}]. NEVER let ${foil.name}'s cadence, humor, internal processing, or vocabulary bleed into ${povChar.name}'s narration. Cover-the-header test: a reader opening to any random paragraph MUST know immediately this is ${povChar.name} and not ${foil.name}.\n`;
    } else {
      block += `- CONTRASTIVE VOICE FOIL: Keep ${povChar.name}'s sentence lengths, internal monologue, humor, and word choice sharply distinct from ${foil.name}.\n`;
    }
  }

  block += `\n`;
  return block;
}

function buildCompactCastProfilesBlock(
  characters?: any[],
  activePovChar?: any,
  compactForBeats = false
): string {
  if (!characters || characters.length === 0) return '';
  const activeId = activePovChar?.id;
  const activeName = (activePovChar?.name || '').trim().toLowerCase();

  const lines: string[] = [];
  for (const c of characters) {
    if (!c?.name?.trim()) continue;
    // Active POV character is already detailed in the Active POV Anchor block
    if ((activeId && c.id === activeId) || (activeName && c.name.trim().toLowerCase() === activeName)) {
      continue;
    }

    const parts: string[] = [];
    if (c.description?.trim()) parts.push(c.description.trim());
    if (c.identity?.trim()) parts.push(`Identity: ${c.identity.trim()}`);
    if (!compactForBeats && c.physicalDescription?.trim()) parts.push(`Appearance: ${c.physicalDescription.trim()}`);
    if (!compactForBeats && c.distinctFeatures?.trim()) parts.push(`Traits: ${c.distinctFeatures.trim()}`);
    if (c.want?.trim()) parts.push(`Want: ${c.want.trim()}`);
    if (!compactForBeats && c.flaws?.trim()) parts.push(`Flaws: ${c.flaws.trim()}`);
    if (!compactForBeats && c.lie?.trim()) parts.push(`Lie: ${c.lie.trim()}`);

    const roleTag = c.role?.trim() ? ` (${c.role.trim()})` : '';
    lines.push(`- ${c.name.trim()}${roleTag}${parts.length > 0 ? `: ${parts.join(' | ')}` : ''}`);
  }

  if (lines.length === 0) return '';
  return `\n--- SUPPORTING & OTHER CAST PROFILES ---\n${lines.join('\n')}\n\n`;
}

function buildCastDialogueVoicesBlock(
  characters?: any[],
  activePovChar?: any,
  includeShortSamples = true,
  sceneText?: string,
  isLocal = false
): string {
  if (!characters || characters.length === 0) return '';

  const targetChars = filterOnStageNonPovCharacters(characters, activePovChar, sceneText);
  const otherVoiceCards: string[] = [];
  for (const c of targetChars) {
    const voiceSummary = summarizeSpokenDialogueVoice(c, isLocal);
    let shortSample = '';
    if (includeShortSamples && c.voiceSample?.trim()) {
      const sampleText = c.voiceSample.trim().replace(/\s+/g, ' ');
      if (sampleText.split(/\s+/).length <= 85) {
        shortSample = ` | Spoken Sample: "${sampleText}"`;
      } else {
        // Extract just quoted dialogue lines for compact spoken reference
        const quotes = sampleText.match(/["“][^"”]{4,200}["”]/g);
        if (quotes && quotes.length > 0) {
          shortSample = ` | Spoken Sample: ${quotes.slice(0, 2).join(' / ')}`;
        }
      }
    }
    if (!voiceSummary && !shortSample) continue;
    const roleTag = c.role?.trim() ? ` (${c.role.trim()})` : '';
    otherVoiceCards.push(`- ${c.name.trim()}${roleTag}: ${voiceSummary || 'Distinct spoken voice'}${shortSample}`);
  }

  if (otherVoiceCards.length === 0) return '';

  const narratorLabel = activePovChar?.name?.trim() || 'the active POV narrator';
  return (
    `--- ON-STAGE SPOKEN DIALOGUE VOICES (NON-POV CHARACTERS) ---\n` +
    `Even though ${narratorLabel} is narrating this chapter, whenever one of these characters speaks out loud, their dialogue MUST strictly obey THEIR OWN spoken turn length, nickname/address rules, humor, and taboos below—never flatten them to sound like ${narratorLabel}:\n` +
    `${otherVoiceCards.join('\n')}\n\n`
  );
}

/**
 * Trims long prior-chapter prose to the trailing N words for local models so
 * Ollama's context window (num_ctx) does not silently truncate the Voice Profile.
 */
function trimTrailingWords(text: string, maxWords: number): { excerpt: string; wasTrimmed: boolean } {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/);
  if (words.length <= maxWords) {
    return { excerpt: trimmed, wasTrimmed: false };
  }
  return {
    excerpt: `[...earlier portion omitted to preserve local context window; final ${maxWords} words for continuity handoff...]\n\n${words.slice(-maxWords).join(' ')}`,
    wasTrimmed: true,
  };
}

function buildLayeredStyleReferenceBlock(options: {
  authorSampleProse?: string;
  povChar?: any;
  samePovChapter?: { chapterNumber: number; title?: string; content: string };
  isLocal?: boolean;
}): string {
  const { authorSampleProse, povChar, samePovChapter, isLocal } = options;
  const hasAuthorSample = Boolean(authorSampleProse && authorSampleProse.trim() !== '');
  const charSample = povChar?.voiceSample?.trim() || '';
  const hasCharSample = Boolean(charSample);
  const hasCharVoiceRules = hasCharacterVoiceGuide(povChar);
  const hasSamePovExcerpt = Boolean(samePovChapter?.content?.trim());

  let section = '';

  if (hasAuthorSample) {
    if (hasCharSample || hasCharVoiceRules || hasSamePovExcerpt) {
      const authorSampleText = isLocal && (hasCharSample || hasSamePovExcerpt)
        ? authorSampleProse!.trim().split(/\s+/).slice(0, 240).join(' ')
        : authorSampleProse!.trim();
      section +=
        `--- AUTHOR / PEN NAME CRAFT REFERENCE (PACING, SENSORY DENSITY & POLISH ONLY) ---\n` +
        `Use the passage below strictly as the baseline for this pen name's prose quality, scene grounding, dialogue-to-action balance, and genre atmosphere. ` +
        `Do NOT copy its narrator's personality, sentence cadence, humor, or word choice where they differ from ${povChar?.name || 'the active POV character'}'s Character Voice Guide:\n\n` +
        `${authorSampleText}\n\n---------------------------------------\n\n`;
    } else {
      section +=
        `--- STYLE REFERENCE (SAMPLE PROSE) ---\n` +
        `You MUST write this chapter to strictly match the voice, tone, style, pacing, vocabulary, and sentence structures of the following sample prose:\n\n` +
        `${authorSampleProse!.trim()}\n\n---------------------------------------\n\n`;
    }
  }

  if (hasCharSample && povChar?.name) {
    section +=
      `--- ACTIVE POV CHARACTER VOICE CALIBRATION (${povChar.name.toUpperCase()} — PRIMARY NARRATOR VOICE TARGET) ---\n` +
      `You MUST match ${povChar.name}'s exact sentence cadence, internal monologue style, humor, and word choice demonstrated in ${povChar.name}'s character calibration sample below:\n\n` +
      `${charSample}\n\n---------------------------------------\n\n`;
  }

  if (hasSamePovExcerpt && povChar?.name) {
    const words = samePovChapter!.content.trim().split(/\s+/);
    const maxExcerptWords = isLocal ? 300 : 450;
    const sameExcerpt = words.length > maxExcerptWords ? words.slice(-maxExcerptWords).join(' ') : samePovChapter!.content.trim();
    section +=
      `--- ${povChar.name.toUpperCase()}'S PRIOR POV VOICE CONTINUITY (FROM CHAPTER ${samePovChapter!.chapterNumber}) ---\n` +
      `Below is how ${povChar.name}'s narration sounded in their most recent chapter. Sustain THIS narrator's exact cadence, internal monologue, humor, and word choice:\n\n` +
      `${sameExcerpt}\n\n---------------------------------------\n\n`;
  }

  return section;
}

/**
 * For local models, injects a few-shot user -> assistant calibration turn.
 * Prioritizes the active POV character's voiceSample (or same-POV chapter excerpt)
 * so local models lock onto THIS character's cadence/lexicon rather than flattening dual POVs.
 */
function buildVoicePrimedMessages(
  systemPrompt: string,
  userPrompt: string,
  sampleProse?: string,
  provider?: string,
  povChar?: any,
  povType?: string,
  samePovExcerpt?: string
): Message[] {
  if (provider === 'local') {
    const charSample = povChar?.voiceSample?.trim() || samePovExcerpt?.trim() || '';
    if (charSample && povChar?.name) {
      return [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Write a short calibration passage${povType ? ` in ${povType}` : ''} from ${povChar.name}'s perspective demonstrating ${povChar.name}'s exact sentence cadence, internal monologue, humor, and word choice within this author's genre style. Output prose only.`
        },
        {
          role: 'assistant',
          content: charSample
        },
        { role: 'user', content: userPrompt }
      ];
    }
    if (sampleProse && sampleProse.trim() !== '') {
      const povClause = povChar?.name
        ? ` while filtering sentence cadence, internal monologue, humor, and word choice strictly through ${povChar.name}'s Character Voice Style Guide`
        : '';
      return [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `Write a short calibration passage demonstrating the author's prose craft, pacing, and sensory grounding${povClause}. Output prose only.`
        },
        {
          role: 'assistant',
          content: sampleProse.trim()
        },
        { role: 'user', content: userPrompt }
      ];
    }
  }
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];
}

/**
 * Recency-anchored closing instruction for BOTH cloud and local models so active
 * character voice mechanics and anti-slop rules sit at the very end of the prompt.
 */
function buildFinalVoiceLock(options: {
  sampleProse?: string;
  guardrails?: WritingGuardrails;
  povChar?: any;
  povType?: string;
  foilCharacters?: any[];
  onStageSpeakerNames?: string[];
}): string {
  const { sampleProse, guardrails, povChar, povType, foilCharacters, onStageSpeakerNames } = options;
  const hasAuthorSample = Boolean(sampleProse && sampleProse.trim());
  const hasCharVoice = hasCharacterVoiceGuide(povChar);
  const hasCharSample = Boolean(povChar?.voiceSample?.trim());
  const hasAntiSlop = Boolean(guardrails?.antiSlop && guardrails.antiSlop.trim());
  const hasAntiPatterns = Boolean(guardrails?.antiPatterns && guardrails.antiPatterns.trim());
  const hasCraft = Boolean(guardrails?.craft && guardrails.craft.trim());

  if (!hasAuthorSample && !hasCharVoice && !povChar && !hasAntiSlop && !hasAntiPatterns && !hasCraft) return '';

  const lines: string[] = ['\n\n--- FINAL VOICE LOCK (MANDATORY) ---'];
  if (povChar?.name) {
    lines.push(
      `- ACTIVE POV NARRATOR: ${povChar.name}${povType ? ` (${povType})` : ''}. Stay strictly inside ${povChar.name}'s head and obey ${povChar.name}'s Character Voice Style Guide above (cadence, internal lens, humor, word choice, and taboos) without duplicating its rules mechanically.`
    );
    lines.push(
      `- EMBODY, DON'T CHECKLIST: Show ${povChar.name}'s flaws, fears, and quirks through action and subtext—never quote codex labels verbatim, use any physical quirk at most once in the chapter, and never repeat the same micro-action in consecutive paragraphs.`
    );
  }

  if (hasCharSample && povChar?.name) {
    lines.push(
      `- Mirror ${povChar.name}'s exact cadence, internal processing, humor, and diction from ${povChar.name}'s voice calibration passage above while preserving the author's prose craft, register, and pacing.`
    );
  } else if (hasAuthorSample) {
    lines.push(
      povChar?.name
        ? `- Maintain the author's prose polish, vocabulary register, pacing, and sensory grounding from the style reference above, while adapting cadence, humor, and word choice strictly to ${povChar.name}.`
        : `- Mirror the exact sentence rhythm, paragraph cadence, diction, emotional register, and interiority of the calibration sample above. Do NOT revert to generic AI fiction prose.`
    );
  }

  if (onStageSpeakerNames && onStageSpeakerNames.length > 0 && povChar?.name) {
    lines.push(
      `- ON-STAGE DIALOGUE LOCK (${onStageSpeakerNames.join(', ')}): Keep each speaker's spoken turn length, nickname/address rules, humor, and taboos strictly true to their own dialogue card above—never let them drift into ${povChar.name}'s cadence or borrow ${povChar.name}'s catchphrases.`
    );
  }

  if (foilCharacters && foilCharacters.length > 0 && povChar?.name) {
    const foilNames = foilCharacters.map(f => f?.name).filter(Boolean).join(' or ');
    if (foilNames) {
      lines.push(
        `- CONTRAST CHECK: You are ${povChar.name} — NOT ${foilNames}. Never blend into ${foilNames}'s cadence, humor, or vocabulary.`
      );
    }
  }

  if (hasCraft) {
    lines.push(`- AUTHOR CRAFT BASELINE: ${truncateToWordBudget(guardrails!.craft!, 65)}`);
  }
  if (hasAntiPatterns) {
    lines.push(`- STRICTLY AVOID THESE STRUCTURAL ANTI-PATTERNS: ${guardrails!.antiPatterns!.trim()}`);
  }
  if (hasAntiSlop) {
    lines.push(`- STRICTLY AVOID THESE BANNED WORDS/CLICHÉS: ${guardrails!.antiSlop!.trim()}`);
  }
  lines.push('- Begin the prose immediately with zero preamble, meta-commentary, or out-of-character notes.');
  return lines.join('\n');
}

/**
 * Splits a numbered or bulleted approvedBeats list into individual beats so local
 * models can draft long chapters cleanly in two sequential parts (~1,300–1,800 words each).
 */
function parseBeatList(approvedBeats?: string): string[] {
  if (!approvedBeats || !approvedBeats.trim()) return [];

  const lines = approvedBeats.replace(/\r\n/g, '\n').split('\n');
  const beatStartRegex = /^\s*(?:\*\*)?(?:beat\s*\d+[:.)\-]?|\d+[.)]|[-*•])\s*(?:\*\*)?\s*/i;
  const beats: string[] = [];
  let current = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip header lines like "BEATS I INTEND TO COVER:" or "CONFIRM: ..."
    if (/^(?:beats\s+i\s+intend|confirm\s*:)/i.test(line)) continue;

    if (beatStartRegex.test(line)) {
      if (current) beats.push(current.trim());
      current = line;
    } else if (current) {
      current += ' ' + line;
    } else {
      current = line;
    }
  }
  if (current) beats.push(current.trim());

  // Fallback: if no list markers were found, try splitting on blank-line paragraphs
  if (beats.length <= 1) {
    const paragraphs = approvedBeats
      .replace(/\r\n/g, '\n')
      .split(/\n\s*\n+/)
      .map(p => p.trim())
      .filter(Boolean);
    if (paragraphs.length > beats.length) {
      return paragraphs;
    }
  }

  return beats;
}

export async function generateSynopsis(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  title: string,
  premise: string,
  provider?: string,
  seriesContext?: SeriesContext,
  apiKey?: string,
  onChunk?: (delta: string, fullText: string) => void,
  guardrails?: WritingGuardrails
) {
  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails:');
  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `${guardrailsBlock}Write a detailed 2-3 paragraph synopsis for a novel titled "${title}".

SYNOPSIS PERSPECTIVE RULE (MANDATORY):
- Always write the synopsis in clear, objective THIRD-PERSON PRESENT TENSE using the characters' actual names (e.g., "Clara's van breaks down...", "Marcus offers...").
- NEVER write the synopsis in first-person ("I", "me", "my"), even when the Author Voice Profile specifies First Person for the novel's chapter prose.
- Give all primary leads balanced weight (capturing both their external stakes and internal conflicts), and preserve the premise's genre tone and heat level.

Premise: ${premise}${buildSeriesContextString(seriesContext)}

Do not include any pleasantries, just the synopsis text.`
    }
  ];
  return generateChatCompletion(apiUrl, model, messages, 0.8, undefined, provider, undefined, undefined, apiKey, onChunk);
}

export async function generateTitle(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  provider?: string,
  seriesContext?: SeriesContext,
  apiKey?: string,
  guardrails?: WritingGuardrails
) {
  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails:');
  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `${guardrailsBlock}Based on the following synopsis, suggest a single, compelling title for the novel (memorable and under five words). Return ONLY the title text, nothing else. No quotes.${buildSeriesContextString(seriesContext)}\n\nSynopsis:\n${synopsis}` }
  ];
  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  return response.replace(/["']/g, '').trim();
}

export type CharacterVoiceGuideResult = {
  sentenceCadence: string;
  internalMonologue: string;
  humorStyle: string;
  wordChoice: string;
  voiceSample: string;
};

export async function generateCharacters(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  provider?: string,
  seriesContext?: SeriesContext,
  isFromBible?: boolean,
  apiKey?: string,
  guardrails?: WritingGuardrails,
  povType?: string,
  sampleProse?: string
) {
  const sourceType = isFromBible ? 'series bible (premise, lore, and world details)' : 'synopsis';
  const sourceLabel = isFromBible ? 'Series Bible' : 'Synopsis';
  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails:');
  const authorCraftSampleBlock =
    sampleProse && sampleProse.trim() !== ''
      ? `\n--- AUTHOR / PEN NAME CRAFT BASELINE (FOR VOICE SAMPLES) ---\nKeep the prose polish, genre atmosphere, and sensory grounding consistent with this author's style while making each character's cadence, internal monologue, humor, and word choice unmistakably distinct:\n${sampleProse.trim().split(/\s+/).slice(0, 220).join(' ')}\n------------------------------------------------------------\n`
      : '';
  const isFirstPersonPov = Boolean(povType && /first\s*person/i.test(povType));
  const povSampleGuidance = isFirstPersonPov
    ? `Write lead characters' voiceSample strictly in FIRST PERSON ("I", "me", "my")—NEVER write in third person ("he watched...", "she felt...").`
    : povType
      ? `Write lead characters' voiceSample strictly in ${povType}.`
      : `Write lead characters' voiceSample in the narrative POV specified by the author's system prompt / voice profile (use "I"/"me"/"my" if first-person is specified, otherwise Third Person Limited).`;

  const guardrailLockLines: string[] = [];
  if (guardrails?.antiPatterns?.trim()) {
    guardrailLockLines.push(`- STRICTLY OBEY ALL ANTI-PATTERNS across EVERY field (identity, backstory, wordChoice, sentenceCadence, and voiceSample): ${guardrails.antiPatterns.trim()}`);
  }
  if (guardrails?.antiSlop?.trim()) {
    guardrailLockLines.push(`- NEVER use any banned words, prefixes, or clichés in ANY character field: ${guardrails.antiSlop.trim()}`);
  }
  const castGuardrailLock =
    guardrailLockLines.length > 0
      ? `\n\nCRITICAL GUARDRAIL LOCK (APPLIES TO EVERY FIELD):\n${guardrailLockLines.join('\n')}\n- NEVER assign a character a sentenceCadence (e.g. choppy fragments) or job title/terminology that violates the author's Craft Guidelines or Anti-Patterns above.`
      : '';

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user', content: `${guardrailsBlock}Based on the following ${sourceType}, create a tight, well-thought-out cast of 5 to 8 main and supporting characters scaled realistically to the story's setting and plot scope.

CAST DESIGN RULES:
1. INCLUDE NAMED CHARACTERS FIRST: Every character named in the ${sourceType} MUST be included (do not drop named crew/cast members).
2. PURPOSEFUL SUPPORTING CAST (NO PADDING): Only invent additional supporting characters or antagonists who have a clear, concrete story function in this specific plot (e.g., crewmates, rivals, antagonists, key contacts reachable via realistic transit or comms). Do NOT pad with disconnected characters who have no reason to be on-stage.
3. GENRE-APPROPRIATE ROLES: Assign accurate roles (Protagonist, Co-Protagonist, Antagonist, Supporting, or Love Interest—ONLY use "Love Interest" if romance is actually part of the ${sourceType}).${buildSeriesContextString(seriesContext)}${authorCraftSampleBlock}

${sourceLabel}:
${synopsis}

CRITICAL CHARACTER VOICE SEPARATION RULE:
Every single character—both leads and supporting cast—MUST have a sharply distinct Character Voice Guide so no two characters sound alike. In particular, the Protagonist and any Co-Protagonist / Love Interest / primary Foil MUST be unmistakable vocal foils, contrasting in sentence length/cadence, internal monologue habits, humor style, and word choice/metaphor domain, while still sounding like they belong in a novel written by the same author and obeying all author guardrails.

For each character, you must provide the following details:
- name: The character's full name. (If a nickname is included, enclose it in single quotes, e.g. Tucker 'Bull' McAllister. NEVER use unescaped double quotes inside the JSON string).
- role: Narrative role (e.g., Protagonist, Co-Protagonist, Antagonist, Love Interest, Supporting).
- description: A general 1-2 sentence summary of who they are and their concrete function in this story.
- identity: Core occupation, background, or social role (MUST obey all banned-word/prefix guardrails).
- physicalDescription: Age, height, hair, build, and overall style.
- distinctFeatures: Distinct physical markers, scars, or physical mannerisms.
- coreValues: Guiding principles and what they stand for.
- flaws: Main psychological or behavioral flaws.
- fears: Deepest core fears or phobias.
- want: The Want (External Goal - what they consciously strive for).
- need: The Need (Internal Growth - what they must learn or accept to grow emotionally).
- lie: The Lie (The false belief they hold about themselves or the world that holds them back).
- sentenceCadence: Concrete sentence length, rhythm at rest vs. under stress, and spoken turn length/tempo—strictly compatible with the author's Craft Guidelines and Anti-Patterns (never specify choppy fragments or staccato if the author's guardrails forbid them). Avoid vague adjectives.
- internalMonologue: How they process emotion internally, what details they notice first entering a room or situation, and how their inner voice differs from their spoken mask.
- humorStyle: Their specific brand of humor, banter, deadpan understatement, gallows wit, self-deprecation, or complete lack of humor.
- wordChoice: Register, contractions, slang/profanity tier, occupational/life metaphor lens, verbal habits, and words/phrases they would NEVER say (obeying all author banned-word/anti-pattern rules).
- voiceSample: For Protagonist and any secondary POV lead (Co-Protagonist / Love Interest), an 80-120 word in-character prose snippet (${povSampleGuidance} Use single quotes for spoken dialogue inside JSON strings) showcasing internal monologue + 1-2 spoken lines. For Supporting/Antagonist characters, a 35-65 word snippet showing 2 signature spoken dialogue lines + a physical beat.${castGuardrailLock}

Format your response EXACTLY as a JSON array of 5 to 8 objects with the exact keys: "name", "role", "description", "identity", "physicalDescription", "distinctFeatures", "coreValues", "flaws", "fears", "want", "need", "lie", "sentenceCadence", "internalMonologue", "humorStyle", "wordChoice", "voiceSample". Do not include Markdown blocks like \`\`\`json, just return the raw array.

IMPORTANT: Make sure all JSON strings are valid. If you need to write quotation marks inside any string value (including dialogue inside voiceSample), use single quotes (e.g. 'Let us go.') or properly escaped \\" quotes—never raw unescaped double quotes.` }
  ];
  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  try {
    return parseJSONWithRepair(response);
  } catch (e) {
    console.error("Characters JSON parse error:", response);
    throw new Error(`Failed to parse characters JSON. Raw model response:\n${response.substring(0, 500)}...`);
  }
}

export async function generateCharacterVoiceGuide(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  character: any,
  otherCharacters: any[],
  synopsis: string,
  povType?: string,
  provider?: string,
  seriesContext?: SeriesContext,
  sampleProse?: string,
  guardrails?: WritingGuardrails,
  apiKey?: string
): Promise<CharacterVoiceGuideResult> {
  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following author writing guardrails:');
  const existingVoiceSummaries = (otherCharacters || [])
    .filter(c => c && c.id !== character?.id && c.name?.trim())
    .map(c => {
      const summary = summarizeCharacterVoiceInline(c);
      return summary ? `- ${c.name.trim()} (${c.role || 'Cast'}): ${summary}` : `- ${c.name.trim()} (${c.role || 'Cast'}): ${c.description || ''}`;
    })
    .filter(Boolean);

  const contrastBlock =
    existingVoiceSummaries.length > 0
      ? `\n--- EXISTING CAST VOICES (YOU MUST CONTRAST AGAINST THESE) ---\nDesign ${character.name || 'this character'}'s voice so their sentence cadence, internal monologue, humor, and word choice are sharply distinct from the rest of the cast—especially other leads/POV characters:\n${existingVoiceSummaries.join('\n')}\n--------------------------------------------------------------\n`
      : '';

  const authorSampleBlock =
    sampleProse && sampleProse.trim() !== ''
      ? `\n--- AUTHOR / PEN NAME CRAFT BASELINE ---\nThe voiceSample you write MUST feel like THIS SAME AUTHOR / PEN NAME writing ${character.name || 'this character'} (matching the author's prose polish, sensory grounding, and genre tone, while giving ${character.name || 'this character'} their own unmistakable cadence, internal monologue, humor, and word choice):\n${sampleProse.trim().split(/\s+/).slice(0, 300).join(' ')}\n----------------------------------------\n`
      : '';

  const isLeadOrPov = /protagonist|love interest|lead|main|pov/i.test(character?.role || '');
  const sampleLengthSpec = isLeadOrPov
    ? `Write a vivid 130-190 word calibration scene snippet in ${povType || 'First Person (I/me)'} from ${character.name || 'this character'}'s POV combining internal monologue, sensory filtering, and 2 lines of spoken dialogue.`
    : `Write a vivid 80-130 word calibration snippet showcasing ${character.name || 'this character'}'s spoken dialogue cadence, vocal mannerisms, humor, and attitude${povType ? ` (compatible with a ${povType} novel)` : ''}.`;

  const userPrompt = `${guardrailsBlock}Create a concrete, mechanically enforceable Character Voice Style Guide and calibration prose sample for the character below.${buildSeriesContextString(seriesContext)}${contrastBlock}${authorSampleBlock}

Novel Synopsis:
${synopsis || '(Not provided yet)'}

Target Character Profile:
- Name: ${character?.name || 'Unnamed Character'}
- Role: ${character?.role || 'Supporting'}
- Overview: ${character?.description || ''}
- Identity & Background: ${character?.identity || ''}
- Physical & Distinct Features: ${[character?.physicalDescription, character?.distinctFeatures].filter(Boolean).join('; ')}
- Core Values: ${character?.coreValues || ''}
- Flaws & Fears: ${[character?.flaws, character?.fears].filter(Boolean).join('; ')}
- Arc (Want / Need / Lie): ${[character?.want, character?.need, character?.lie].filter(Boolean).join(' | ')}

Provide specific, concrete linguistic mechanics (NOT vague adjectives like "witty" or "brooding"), strictly obeying all author Craft Guidelines, Anti-Patterns, and Banned Words:
1. "sentenceCadence": Exact sentence length tendency, rhythm at rest vs. under emotional stress/anger/attraction, and spoken turn length/tempo (NEVER prescribe choppy fragments or staccato if the author's Anti-Patterns forbid them).
2. "internalMonologue": How their mind processes emotion, what sensory or human details they clock FIRST entering a room, and the gap between what they think vs. what they say out loud.
3. "humorStyle": Their exact brand of humor (e.g., deadpan understatement, rapid verbal deflection, dry observational irony, earnest literalism, zero humor) and when they use it.
4. "wordChoice": Education/regional register, contraction habits, profanity/slang tier, metaphor domain (tied to their job/history), signature habits, and taboo words/phrases they would NEVER use (strictly free of any author-banned words or prefixes).
5. "voiceSample": ${sampleLengthSpec} Strictly obey all author Anti-Patterns and Banned Words in this sample. Ensure dialogue quotes inside the JSON string are properly escaped (\\").

Return ONLY a valid JSON object (no markdown fences, no commentary) with the exact keys:
{
  "sentenceCadence": "...",
  "internalMonologue": "...",
  "humorStyle": "...",
  "wordChoice": "...",
  "voiceSample": "..."
}`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  let parsed: any;
  try {
    parsed = parseJSONWithRepair(response);
  } catch {
    throw new Error(`Failed to parse generated Character Voice Guide JSON. Raw response:\n${response.substring(0, 400)}...`);
  }

  return {
    sentenceCadence: typeof parsed?.sentenceCadence === 'string' ? parsed.sentenceCadence.trim() : '',
    internalMonologue: typeof parsed?.internalMonologue === 'string' ? parsed.internalMonologue.trim() : '',
    humorStyle: typeof parsed?.humorStyle === 'string' ? parsed.humorStyle.trim() : '',
    wordChoice: typeof parsed?.wordChoice === 'string' ? parsed.wordChoice.trim() : '',
    voiceSample: typeof parsed?.voiceSample === 'string' ? parsed.voiceSample.trim() : '',
  };
}

export async function extractCharacterVoiceFromChapter(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  character: any,
  chapterContent: string,
  chapterNumber: number,
  chapterTitle?: string,
  chapterPov?: string,
  povType?: string,
  provider?: string,
  apiKey?: string
): Promise<CharacterVoiceGuideResult> {
  const charName = character?.name?.trim() || 'Target Character';
  const isChapterNarrator =
    (chapterPov?.trim() && isSamePovCharacter(charName, chapterPov, [character])) ||
    (!chapterPov?.trim() && /protagonist|love interest|lead|main/i.test(character?.role || ''));

  const words = chapterContent.trim().split(/\s+/);
  const maxWords = provider === 'local' ? 3800 : 8000;
  const proseForAnalysis = words.length > maxWords ? words.slice(0, maxWords).join(' ') : chapterContent.trim();

  const scopeInstruction = isChapterNarrator
    ? `SCOPE: Chapter ${chapterNumber} IS narrated from ${charName}'s POV (${povType || 'Active POV'}). Analyze BOTH ${charName}'s narration/internal monologue AND ${charName}'s spoken dialogue across this chapter. Do NOT attribute other characters' spoken lines to ${charName}.
For "voiceSample", extract a VERBATIM 130-210 word representative passage directly from the chapter prose (ideally showcasing both ${charName}'s internal narration and a line or two of ${charName}'s dialogue) so future chapters lock onto the exact prose voice established here.`
    : `SCOPE WARNING: Chapter ${chapterNumber} is narrated by ${chapterPov?.trim() || 'another POV character'}, NOT ${charName}. Analyze ONLY ${charName}'s spoken dialogue lines, vocal rhythm, physical speech beats, humor, and word choices in this chapter—do NOT attribute the chapter narrator's internal monologue to ${charName}.
For "voiceSample", extract or tightly stitch VERBATIM lines from the chapter (60-140 words) showcasing ${charName}'s actual spoken dialogue and vocal mannerisms.`;

  const userPrompt = `You are a precision literary voice analyst. Reverse-engineer a concrete, reusable Character Voice Style Guide for "${charName}" (${character?.role || 'Character'}) from the drafted chapter below so future AI-drafted chapters sustain this EXACT character voice without drifting or blending.

${scopeInstruction}

Character Context:
- Name: ${charName}
- Role: ${character?.role || ''}
- Identity/Overview: ${[character?.identity, character?.description].filter(Boolean).join(' — ')}

--- SOURCE CHAPTER ${chapterNumber}${chapterTitle ? `: "${chapterTitle}"` : ''}${chapterPov ? ` (Chapter POV: ${chapterPov})` : ''} ---
${proseForAnalysis}
-------------------------------------------------------------------

Extract concrete, mechanically enforceable rules (not vague praise):
1. "sentenceCadence": Exact sentence length patterns, paragraph/clause rhythm at rest vs. under tension, fragment usage, and speech tempo observed in ${charName}'s prose/dialogue.
2. "internalMonologue": ${isChapterNarrator ? `How ${charName} processes emotion internally, what sensory/human details they notice first, and the gap between internal thoughts and spoken words.` : `What ${charName}'s spoken subtext, deflections, and reactions reveal about how their inner mind operates and what they pay attention to.`}
3. "humorStyle": ${charName}'s specific brand of humor, banter, dryness, sarcasm, warmth, or lack of humor observed in the chapter.
4. "wordChoice": Specific diction register, contractions, slang/profanity level, metaphor domains, signature phrasing habits, and types of words ${charName} avoids.
5. "voiceSample": The representative verbatim excerpt from the chapter (properly escape double quotes as \\" inside the JSON string).

Return ONLY a valid JSON object (no markdown fences, no commentary) with the exact keys:
{
  "sentenceCadence": "...",
  "internalMonologue": "...",
  "humorStyle": "...",
  "wordChoice": "...",
  "voiceSample": "..."
}`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  const response = await generateChatCompletion(apiUrl, model, messages, 0.3, undefined, provider, undefined, undefined, apiKey);
  let parsed: any;
  try {
    parsed = parseJSONWithRepair(response);
  } catch {
    throw new Error(`Failed to parse extracted Character Voice Guide JSON. Raw response:\n${response.substring(0, 400)}...`);
  }

  return {
    sentenceCadence: typeof parsed?.sentenceCadence === 'string' ? parsed.sentenceCadence.trim() : '',
    internalMonologue: typeof parsed?.internalMonologue === 'string' ? parsed.internalMonologue.trim() : '',
    humorStyle: typeof parsed?.humorStyle === 'string' ? parsed.humorStyle.trim() : '',
    wordChoice: typeof parsed?.wordChoice === 'string' ? parsed.wordChoice.trim() : '',
    voiceSample: typeof parsed?.voiceSample === 'string' ? parsed.voiceSample.trim() : '',
  };
}

function formatCharactersForOutline(characters: any[]): string {
  if (!Array.isArray(characters) || characters.length === 0) return '[]';
  const compact = characters.map((c) => {
    if (!c || typeof c !== 'object') return c;
    // Strip prose-level voice style guides so outline generation stays focused on plot,
    // character arcs (want/need/lie/flaws/fears), relationships, and setting logistics.
    const {
      id: _id,
      voiceSample: _voiceSample,
      sentenceCadence: _sentenceCadence,
      internalMonologue: _internalMonologue,
      humorStyle: _humorStyle,
      wordChoice: _wordChoice,
      ...rest
    } = c;
    return rest;
  });
  return JSON.stringify(compact);
}

function buildOutlineInstructions(
  povType?: string,
  dualPov?: boolean,
  characters?: any[],
  heatContext?: string
): string {
  let text = '';
  if (povType) {
    text += `The final novel prose will be written in: ${povType}.\n`;
  }
  if (dualPov) {
    // Detect the two primary POV leads dynamically so dual POV works across Romance, Sci-Fi, Thriller, Fantasy, etc.
    const leads = (characters || []).filter((c) =>
      /protagonist|love interest|co-protagonist|co-lead|deuteragonist|antagonist|main|lead/i.test(c?.role || '')
    );
    const leadNames = leads.slice(0, 2).map((c) => `${c.name} (${c.role})`).filter(Boolean);
    const leadClause =
      leadNames.length === 2
        ? `between ${leadNames[0]} and ${leadNames[1]}`
        : `between the two primary leads (e.g., Protagonist and Love Interest / Co-Protagonist / Antagonist)`;
    text += `The novel MUST use a DUAL POV (Point of View) structure. The chapter POVs MUST alternate in a balanced manner ${leadClause}. Ensure each chapter's "pov" field specifies the exact name of the active POV character. Do not assign POV to other supporting characters.\n`;
  } else {
    const protagonist = (characters || []).find((c) => /protagonist/i.test(c?.role || '') && !/co-protagonist/i.test(c?.role || ''))
      || (characters || []).find((c) => /protagonist|main|lead/i.test(c?.role || ''));
    const protagName = protagonist?.name?.trim();
    text += protagName
      ? `The novel uses a SINGLE-POV structure. EVERY chapter MUST be strictly from ${protagName}'s perspective—set the "pov" field to "${protagName}" for EVERY single chapter. Do NOT assign POV to any other character.\n`
      : `The novel uses a SINGLE-POV structure. EVERY chapter MUST be strictly from the Protagonist's perspective—use the Protagonist's exact name in the "pov" field for EVERY single chapter. Do NOT switch POV to other characters.\n`;
  }

  text +=
    `OUTLINE PERSPECTIVE RULE: Always write every chapter's "summary" in clear, objective THIRD-PERSON PRESENT TENSE using character names (e.g., "Clara wrestles the chair through the door..."). NEVER write chapter summaries in first-person ("I", "me", "my"), even when the novel itself is First Person.\n\n` +
    `--- OUTLINE CRAFT & REALISM RULES (MANDATORY) ---\n` +
    `1. STRICT SINGLE-POV DISCIPLINE PER CHAPTER: Every event in a chapter's summary MUST happen on-stage in the active "pov" character's direct presence or awareness. NEVER include off-screen "Meanwhile, [other character]..." scenes that the active POV character cannot witness. If another lead has a separate scene, place it in their own chapter.\n` +
    `2. SPATIAL, LOGISTICS & WORLDBUILDING REALISM: Respect real-world or genre-consistent geography, distances, travel times, and physical layouts (e.g., a working ranch sits on the outskirts of town rather than across the street from a Main Street shop; separate starship decks, stations, or cities require realistic transit or comms). Never invent implausible proximity for convenience—use natural errands, shared destinations, comms, or scheduled meetings to bring characters together.\n` +
    `3. CHAPTER MOMENTUM (GOAL -> FRICTION/TURN -> CLOSING HOOK): Avoid static chapters where a character merely walks around and reflects. Every chapter summary MUST include:\n` +
    `   - A concrete opening situation and immediate goal for the POV character,\n` +
    `   - Active external or interpersonal friction (a clash, complication, discovery, or forced interaction with named cast members), and\n` +
    `   - A sharp closing turn or hook (an unexpected arrival, revelation, threat, choice, or unresolved tension) that propels the reader into the next chapter.\n` +
    `4. ACTIONABLE, DRAMATIZABLE SUMMARIES (5–7 SENTENCES): Write concrete, scene-level summaries naming the specific setting/location and every supporting character who appears on-stage, so beat generation and chapter drafting know exactly who is present and what happens.\n` +
    `5. CONTINUITY & ESCALATION: Track character introductions and prior knowledge cleanly (do not treat strangers as old friends or vice versa), and ensure every chapter materially advances the external plot and internal arc rather than repeating the same emotional beat.\n`;

  const isHighHeatRomance =
    Boolean(heatContext) &&
    /\b(high[- ]heat|spicy\s+romance|open[- ]door|steamy\s+romance|explicit\s+romance|spicy\s+scene)\b/i.test(heatContext!) &&
    !/\b(closed[- ]door|clean\s+romance|sweet\s+romance|fade[- ]to[- ]black|no\s+spice)\b/i.test(heatContext!);

  if (isHighHeatRomance) {
    text +=
      `6. HIGH-HEAT ROMANTIC ESCALATION & OPEN-DOOR MILESTONES: Because this book's voice/premise specifies high-heat or spicy romance, schedule clear physical-chemistry and open-door intimacy milestones across the chapter arc rather than defaulting to a closed-door outline—for example: charged forced-proximity/near-miss tension in Act 1 (~20–35%), a breaking-point kiss or first open-door intimate scene around the Midpoint (~45–55%), deeper emotional/physical intimacy in Act 2B (~65–75%), and a high-heat reconciliation scene in Act 3 (~85–95%). Frame these structurally in the chapter summaries (setting, trigger, and emotional shift) so downstream beat generation and chapter drafting know exactly which chapters carry the open-door heat.\n`;
  }

  return text;
}

export async function generateOutline(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  characters: any[],
  targetChapterCount: number,
  outlineTemplate: string,
  provider?: string,
  povType?: string,
  dualPov?: boolean,
  seriesContext?: SeriesContext,
  apiKey?: string,
  guardrails?: WritingGuardrails
) {
  let templateInstruction = '';
  if (outlineTemplate && outlineTemplate.trim() !== '') {
    templateInstruction = `\n\nCRITICAL STRUCTURAL TEMPLATE to follow:\n${outlineTemplate}\n\n`;
  }

  const heatContext = [systemPrompt, synopsis, guardrails?.craft].filter(Boolean).join('\n');
  const povInstruction = buildOutlineInstructions(povType, dualPov, characters, heatContext);

  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails while outlining:');

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `${guardrailsBlock}Given the synopsis and characters, outline the chapters for the novel. You MUST generate exactly ${targetChapterCount} chapters.

${povInstruction}${buildSeriesContextString(seriesContext)}

Synopsis:
${synopsis}

Characters:
${formatCharactersForOutline(characters)}${templateInstruction}

Format your response EXACTLY as a JSON array of objects with keys: "chapterNumber" (number), "title" (string), "summary" (string - written in third-person present tense using character names, never "I/me"), "pov" (string - the name of the character whose perspective the chapter is from). Just the raw array, no markdown blocks.` }
  ];
  // passing -1 or high token limit if possible, or just omitting to let local model use max
  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  try {
    return parseJSONWithRepair(response);
  } catch (e) {
    console.error("Outline JSON parse error:", response);
    throw new Error(`Failed to parse outline JSON. Raw model response:\n${response.substring(0, 500)}...`);
  }
}

export async function continueOutline(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  characters: any[],
  currentOutline: any[],
  outlineTemplate: string,
  provider?: string,
  povType?: string,
  dualPov?: boolean,
  seriesContext?: SeriesContext,
  apiKey?: string,
  guardrails?: WritingGuardrails
) {
  const lastChapter = currentOutline.length > 0 ? currentOutline[currentOutline.length - 1].chapterNumber : 0;

  let templateInstruction = '';
  if (outlineTemplate && outlineTemplate.trim() !== '') {
    templateInstruction = `\n\nCRITICAL STRUCTURAL TEMPLATE to follow:\n${outlineTemplate}\n\n`;
  }

  const heatContext = [systemPrompt, synopsis, guardrails?.craft].filter(Boolean).join('\n');
  const povInstruction = buildOutlineInstructions(povType, dualPov, characters, heatContext);

  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails while outlining:');

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `${guardrailsBlock}Given the synopsis, characters, and existing outline up to Chapter ${lastChapter}, generate the NEXT set of 5 to 10 chapters to continue the novel outline.

${povInstruction}${buildSeriesContextString(seriesContext)}

Synopsis:
${synopsis}

Characters:
${formatCharactersForOutline(characters)}

Current Outline So Far:
${JSON.stringify(currentOutline)}${templateInstruction}

Format your response EXACTLY as a JSON array of NEW chapter objects starting at Chapter ${lastChapter + 1} with keys: "chapterNumber" (number), "title" (string), "summary" (string - written in third-person present tense using character names, never "I/me"), "pov" (string - the name of the character whose perspective the chapter is from). Do NOT include the previous chapters, only output the new continuing chapters. Just the raw array, no markdown blocks.` }
  ];
  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  try {
    return parseJSONWithRepair(response);
  } catch (e) {
    console.error("Continue Outline JSON parse error:", response);
    throw new Error(`Failed to parse continuing outline JSON. Raw model response:\n${response.substring(0, 500)}...`);
  }
}

export type PreviousChapterContextData = {
  title?: string;
  summary?: string;
  content?: string;
  pov?: string;
  samePovChapter?: {
    chapterNumber: number;
    title?: string;
    content: string;
  };
};

export async function generateChapterBeats(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  outline: any[],
  chapterNumber: number,
  provider?: string,
  guardrails?: { craft: string; antiSlop: string; antiPatterns: string },
  povType?: string,
  characters?: any[],
  previousChapterData?: PreviousChapterContextData,
  seriesContext?: SeriesContext,
  storySoFar?: string,
  sampleProse?: string,
  reservedLocations?: string,
  apiKey?: string,
  onChunk?: (delta: string, fullText: string) => void
) {
  const chapterDef = outline.find(c => c.chapterNumber === chapterNumber);
  if (!chapterDef) throw new Error("Chapter not found in outline");

  const activePovChar = findPovCharacter(chapterDef.pov, characters);
  let userPrompt = '';
  
  const seriesString = buildSeriesContextString(seriesContext);
  if (seriesString) {
    userPrompt += `${seriesString}\n\n`;
  }

  if (storySoFar && storySoFar.trim() !== '') {
    userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${storySoFar}\nCRITICAL INSTRUCTION: Do NOT re-introduce these facts, characters, or physical traits as if they are new. The reader already knows these facts.\n\n`;
  }

  let povInstruction = '';
  const isOmniscient = Boolean(povType && /omniscient/i.test(povType));
  if (povType && chapterDef.pov && !isOmniscient) {
    povInstruction = `\nThe final chapter prose will be written in ${povType} from the perspective of ${chapterDef.pov} (so plan ONLY what ${chapterDef.pov} knows, sees, notices, hears, and feels). HOWEVER, write the numbered beats themselves in clear THIRD-PERSON PRESENT TENSE using character names (e.g., "${chapterDef.pov} enters the kitchen..."; NEVER write beats in first-person "I/me").\n\n`;
  } else if (povType) {
    povInstruction = `\nThe final chapter prose will be written in ${povType}. Write the numbered beats themselves in clear THIRD-PERSON PRESENT TENSE using character names (never first-person "I/me").\n\n`;
  } else if (chapterDef.pov) {
    povInstruction = `\nPlan this chapter strictly from what ${chapterDef.pov} knows, sees, notices, and feels, writing the numbered beats in clear THIRD-PERSON PRESENT TENSE using character names (never first-person "I/me").\n\n`;
  }

  if (povInstruction) {
    userPrompt += `--- NARRATIVE PERSPECTIVE ---${povInstruction}`;
  }

  const isLocal = provider === 'local';
  const prevChapterDef = outline.find(c => c.chapterNumber === chapterNumber - 1);
  const prevPovName = previousChapterData?.pov || prevChapterDef?.pov;
  const beatSceneText = [chapterDef.title, chapterDef.summary].filter(Boolean).join('\n');
  userPrompt += buildActivePovVoiceBlock(chapterDef.pov, characters, prevPovName, povType, outline);
  if (!isLocal) {
    userPrompt += buildCastDialogueVoicesBlock(characters, activePovChar, false, beatSceneText, isLocal);
  }
  userPrompt += buildCompactCastProfilesBlock(characters, activePovChar, isLocal);

  if (previousChapterData) {
    const isPovSwitch = Boolean(
      chapterDef.pov?.trim() &&
        prevPovName?.trim() &&
        !isSamePovCharacter(chapterDef.pov, prevPovName, characters)
    );
    userPrompt += `--- PREVIOUS CHAPTER CONTEXT (For plot continuity & avoiding repetition) ---\n`;
    if (previousChapterData.title) {
      userPrompt += `Chapter ${chapterNumber - 1}: ${previousChapterData.title}${prevPovName ? ` (POV: ${prevPovName})` : ''}\n`;
    }
    if (previousChapterData.summary) userPrompt += `Summary: ${previousChapterData.summary}\n`;
    if (previousChapterData.content) {
      if (isPovSwitch) {
        const { excerpt } = trimTrailingWords(previousChapterData.content, 200);
        userPrompt += `Final Scene Handoff (PLOT CONTINUITY ONLY — narrated by ${prevPovName}, NOT ${chapterDef.pov}; do NOT adopt ${prevPovName}'s voice or private unshared thoughts):\n${excerpt}\n`;
      } else if (isLocal) {
        const { excerpt } = trimTrailingWords(previousChapterData.content, 350);
        userPrompt += `Ending Excerpt:\n${excerpt}\n`;
      } else {
        userPrompt += `Content:\n${previousChapterData.content}\n`;
      }
    }
    userPrompt += `\n`;
  }

  // Forward Boundary (lookahead up to 3 chapters)
  const nextChapters = [];
  for (let i = 1; i <= 3; i++) {
    const nextCh = outline.find(c => c.chapterNumber === chapterNumber + i);
    if (nextCh) {
      nextChapters.push(nextCh);
    }
  }

  if (nextChapters.length > 0 || (reservedLocations && reservedLocations.trim() !== '')) {
    userPrompt += `--- FORWARD BOUNDARY (DO NOT PLAN ANY OF THIS IN THESE BEATS) ---\n`;
    userPrompt += `The following chapters have NOT happened yet. Do not write, foreshadow-as-action, or partially stage any of these events. If your beats trend toward any of them, stop earlier.\n\n`;
    
    nextChapters.forEach(ch => {
      userPrompt += `Chapter ${ch.chapterNumber}: "${ch.title}" — ${ch.summary}\n`;
    });
    
    if (reservedLocations && reservedLocations.trim() !== '') {
      userPrompt += `\nSPECIFIC LOCATIONS/OBJECTS RESERVED FOR LATER: ${reservedLocations}\n`;
    }
    userPrompt += `\n`;
  }

  if (!isLocal) {
    userPrompt += buildGuardrailsBlock(guardrails);
  } else if (guardrails?.antiPatterns?.trim()) {
    userPrompt += buildGuardrailsBlock({ craft: '', antiSlop: '', antiPatterns: guardrails.antiPatterns });
  }

  const povLensRule = activePovChar?.name && !isOmniscient
    ? `4. Write every beat in clear THIRD-PERSON PRESENT TENSE using character names (NEVER first-person "I/me"), even if the chapter summary or final novel is First Person.\n5. Frame each beat around what ${activePovChar.name} specifically observes, misreads, reacts to, or feels.\n6. Output ONLY the numbered list of beats (1. [beat], 2. [beat], etc.). Do not include pleasantries, disclaimers, or extra conversational text.`
    : `4. Write every beat in clear THIRD-PERSON PRESENT TENSE using character names (NEVER first-person "I/me"), even if the chapter summary or final novel is First Person.\n5. Output ONLY the numbered list of beats (1. [beat], 2. [beat], etc.). Do not include pleasantries, disclaimers, or extra conversational text.`;

  userPrompt += `--- BEAT PLANNING REQUEST ---\n` +
    `Generate a detailed, sequential numbered outline of 5 to 10 scene beats for Chapter ${chapterNumber}: "${chapterDef.title}".\n\n` +
    `Chapter Summary: ${chapterDef.summary}\n` +
    `Overall Novel Synopsis: ${synopsis}\n\n` +
    `RULES FOR BEATS:\n` +
    `1. Each beat should be 1-2 concrete, action-oriented sentences describing specifically what happens, who speaks, what is revealed, or how the scene environment shifts.\n` +
    `2. Stay strictly within this chapter's summary events. Do not advance plot events from future chapters.\n` +
    `3. Prioritize physical grounding, character interaction, and dramatic tension.\n` +
    povLensRule;

  // For local beat planning, use a lean system prompt so prompt prefill stays fast on 16GB machines
  const beatsSystemPrompt = isLocal
    ? 'You are a concise fiction story planner. Output ONLY the numbered list of concrete scene beats requested, grounded in the active POV character and chapter summary. Never include preamble or meta-commentary.'
    : systemPrompt;

  const messages: Message[] = [
    { role: 'system', content: beatsSystemPrompt },
    { role: 'user', content: userPrompt }
  ];

  const beatsMaxTokens = isLocal ? 1200 : undefined;
  return generateChatCompletion(apiUrl, model, messages, 0.6, beatsMaxTokens, provider, undefined, undefined, apiKey, onChunk);
}

export async function generateChapter(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  outline: any[],
  chapterNumber: number,
  provider?: string,
  guardrails?: { craft: string; antiSlop: string; antiPatterns: string },
  existingContent?: string,
  povType?: string,
  characters?: any[],
  previousChapterData?: PreviousChapterContextData,
  seriesContext?: SeriesContext,
  storySoFar?: string,
  sampleProse?: string,
  reservedLocations?: string,
  approvedBeats?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  apiKey?: string,
  onChunk?: (delta: string, fullText: string) => void
) {
  const chapterDef = outline.find(c => c.chapterNumber === chapterNumber);
  if (!chapterDef) throw new Error("Chapter not found in outline");

  const isLocal = provider === 'local';
  const hasBeats = Boolean(approvedBeats && approvedBeats.trim() !== '');
  const parsedBeats = hasBeats ? parseBeatList(approvedBeats) : [];
  const shouldUseTwoPartLocalDraft = isLocal && (!existingContent || !existingContent.trim()) && parsedBeats.length >= 4;

  const activePovChar = findPovCharacter(chapterDef.pov, characters);
  const prevChapterDef = outline.find(c => c.chapterNumber === chapterNumber - 1);
  const prevPovName = previousChapterData?.pov || prevChapterDef?.pov;
  const foilCharacters = findContrastFoilCharacters(activePovChar, characters, prevPovName, outline);
  const isPovSwitch = Boolean(
    chapterDef.pov?.trim() &&
      prevPovName?.trim() &&
      !isSamePovCharacter(chapterDef.pov, prevPovName, characters)
  );

  // Build shared static context prefix (used in single-pass or both halves of local 2-part drafting)
  let sharedContext = '';

  const seriesString = buildSeriesContextString(seriesContext);
  if (seriesString) {
    sharedContext += `${seriesString}\n\n`;
  }

  if (storySoFar && storySoFar.trim() !== '') {
    sharedContext += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${storySoFar}\nCRITICAL INSTRUCTION: Do NOT re-introduce these facts, characters, or physical traits as if they are new. The reader already knows these facts.\n\n`;
  }

  let povInstruction = '';
  if (povType && chapterDef.pov) {
    povInstruction = `\nYou MUST write this chapter in ${povType} from the perspective of ${chapterDef.pov}. We only know what ${chapterDef.pov} knows, sees, and feels.\n\n`;
  } else if (povType) {
    povInstruction = `\nYou MUST write this chapter in ${povType}.\n\n`;
  } else if (chapterDef.pov) {
    povInstruction = `\nYou MUST write this chapter from the perspective of ${chapterDef.pov}. We only know what ${chapterDef.pov} knows, sees, and feels.\n\n`;
  }

  if (povInstruction) {
    sharedContext += `--- NARRATIVE PERSPECTIVE ---${povInstruction}`;
  }

  const chapterSceneText = [chapterDef.title, chapterDef.summary, approvedBeats].filter(Boolean).join('\n');
  const onStageSpeakers = filterOnStageNonPovCharacters(characters, activePovChar, chapterSceneText);
  const onStageSpeakerNames = onStageSpeakers.map(c => c?.name?.trim()).filter(Boolean);

  sharedContext += buildActivePovVoiceBlock(chapterDef.pov, characters, prevPovName, povType, outline);
  sharedContext += buildCastDialogueVoicesBlock(characters, activePovChar, !isLocal, chapterSceneText, isLocal);
  sharedContext += buildCompactCastProfilesBlock(characters, activePovChar, isLocal);

  let previousChapterSection = '';
  if (previousChapterData) {
    previousChapterSection += `--- PREVIOUS CHAPTER CONTEXT (For plot continuity & avoiding repetition) ---\n`;
    if (previousChapterData.title) {
      previousChapterSection += `Chapter ${chapterNumber - 1}: ${previousChapterData.title}${prevPovName ? ` (Narrated by ${prevPovName})` : ''}\n`;
    }
    if (previousChapterData.summary) previousChapterSection += `Summary: ${previousChapterData.summary}\n`;
    if (previousChapterData.content) {
      if (isPovSwitch) {
        // Quarantine cross-POV prose so the other narrator's 1st-person/deep-POV cadence doesn't bleed into this chapter
        const { excerpt } = trimTrailingWords(previousChapterData.content, 220);
        previousChapterSection +=
          `Scene Handoff Excerpt (PLOT CONTINUITY ONLY):\n` +
          `<previous_chapter_different_pov narrator="${prevPovName}" warning="PLOT HANDOFF ONLY — WRITTEN IN ${prevPovName?.toUpperCase()}'S VOICE, NOT ${chapterDef.pov?.toUpperCase()}'S. DO NOT COPY ${prevPovName?.toUpperCase()}'S SENTENCE CADENCE, HUMOR, DICTION, OR INTERNAL VOICE">\n` +
          `${excerpt}\n` +
          `</previous_chapter_different_pov>\n`;
      } else if (isLocal) {
        const { excerpt } = trimTrailingWords(previousChapterData.content, 700);
        previousChapterSection += `Ending Excerpt:\n${excerpt}\n`;
      } else {
        previousChapterSection += `Content:\n${previousChapterData.content}\n`;
      }
    }
    previousChapterSection += `\n`;
  }

  // Forward Boundary (lookahead up to 3 chapters)
  const nextChapters = [];
  for (let i = 1; i <= 3; i++) {
    const nextCh = outline.find(c => c.chapterNumber === chapterNumber + i);
    if (nextCh) {
      nextChapters.push(nextCh);
    }
  }

  let forwardAndRulesSection = '';
  if (nextChapters.length > 0 || (reservedLocations && reservedLocations.trim() !== '')) {
    forwardAndRulesSection += `--- FORWARD BOUNDARY (DO NOT WRITE ANY OF THIS) ---\n`;
    forwardAndRulesSection += `The following chapters have NOT happened yet. Do not write, foreshadow-as-action, or partially stage any of these events. If your draft is trending toward any of them, stop the chapter short instead.\n\n`;
    
    nextChapters.forEach(ch => {
      forwardAndRulesSection += `Chapter ${ch.chapterNumber}: "${ch.title}" — ${ch.summary}\n`;
    });
    
    if (reservedLocations && reservedLocations.trim() !== '') {
      forwardAndRulesSection += `\nSPECIFIC LOCATIONS/OBJECTS RESERVED FOR LATER (do not have characters reach or interact with these yet): ${reservedLocations}\n`;
    }
    forwardAndRulesSection += `\n`;
  }

  forwardAndRulesSection += buildGuardrailsBlock(guardrails, 'You MUST strictly adhere to the following rules while writing this chapter:');

  // Include samePovChapter excerpt when chapNum - 1 had a different POV or has no drafted prose yet
  const samePovChapterForAnchor =
    isPovSwitch || !previousChapterData?.content?.trim()
      ? previousChapterData?.samePovChapter
      : undefined;

  forwardAndRulesSection += buildLayeredStyleReferenceBlock({
    authorSampleProse: sampleProse,
    povChar: activePovChar,
    samePovChapter: samePovChapterForAnchor,
    isLocal,
  });

  const samePovPrimeExcerpt =
    !activePovChar?.voiceSample?.trim() && previousChapterData?.samePovChapter?.content
      ? previousChapterData.samePovChapter.content.trim().split(/\s+/).slice(-220).join(' ')
      : undefined;

  const finalVoiceLock = buildFinalVoiceLock({
    sampleProse,
    guardrails,
    povChar: activePovChar,
    povType,
    foilCharacters,
    onStageSpeakerNames,
  });
  const chapterTemperature = isLocal ? 0.7 : 0.85;

  // Automatic 2-part beat drafting for local models so 7B–27B models sustain 2,500–3,500+ words
  // without summarizing beats or losing voice fidelity.
  if (shouldUseTwoPartLocalDraft) {
    const splitIdx = Math.ceil(parsedBeats.length / 2);
    const part1Beats = parsedBeats.slice(0, splitIdx);
    const part2Beats = parsedBeats.slice(splitIdx);

    const part1Prompt =
      `${sharedContext}${previousChapterSection}${forwardAndRulesSection}` +
      `--- LENGTH & SCENE PACING (PART 1 OF 2) ---\n` +
      `You are writing PART 1 (the first half) of Chapter ${chapterNumber}: "${chapterDef.title}".\n` +
      `Target length for Part 1 alone: 1,400–1,800 words (roughly 350–500 words per beat).\n` +
      `Dramatize EVERY beat below as a full, unhurried scene using back-and-forth dialogue, physical action beats, sensory grounding, secondary-character reactions, and deep POV interiority.\n` +
      `Do NOT summarize beats in a few sentences. Do NOT rush to wrap up the chapter—Part 2 will immediately continue from where you stop.\n\n` +
      `--- APPROVED BEATS FOR PART 1 (WRITE ONLY THESE BEATS NOW) ---\n` +
      `${part1Beats.join('\n')}\n\n` +
      `--- UPCOMING BEATS FOR PART 2 (DO NOT WRITE YET — STOP BEFORE THESE) ---\n` +
      `${part2Beats.join('\n')}\n\n` +
      `Write Part 1 of Chapter ${chapterNumber}: "${chapterDef.title}".\n` +
      `Overall Novel Synopsis: ${synopsis}\n` +
      `Stop cleanly right after completing the final beat of Part 1, without writing a closing summary or jumping into Part 2.${finalVoiceLock}`;

    const part1Messages = buildVoicePrimedMessages(
      systemPrompt,
      part1Prompt,
      sampleProse,
      provider,
      activePovChar,
      povType,
      samePovPrimeExcerpt
    );
    const part1Raw = await generateChatCompletion(
      apiUrl,
      model,
      part1Messages,
      chapterTemperature,
      undefined,
      provider,
      signal,
      timeoutMs,
      apiKey,
      onChunk
    );

    const part1Trimmed = part1Raw.trim();
    const { excerpt: part1Tail } = trimTrailingWords(part1Trimmed, 800);

    const part2Prompt =
      `${sharedContext}${forwardAndRulesSection}` +
      `--- CHAPTER ${chapterNumber} SO FAR (PART 1 ENDING — CONTINUE SEAMLESSLY FROM THIS EXACT MOMENT) ---\n` +
      `${part1Tail}\n\n` +
      `--- LENGTH & SCENE PACING (PART 2 OF 2 — COMPLETE THE CHAPTER) ---\n` +
      `You are continuing Chapter ${chapterNumber}: "${chapterDef.title}" immediately from the final sentence above.\n` +
      `Target length for Part 2 alone: 1,400–1,800 words (roughly 350–500 words per beat).\n` +
      `Dramatize EVERY remaining beat below in full scene with back-and-forth dialogue, physical action beats, sensory grounding, and deep POV interiority. Do NOT summarize beats.\n\n` +
      `--- REMAINING APPROVED BEATS FOR PART 2 (COVER ALL OF THESE) ---\n` +
      `${part2Beats.join('\n')}\n\n` +
      `CONTINUATION RULES:\n` +
      `- Pick up seamlessly right after the last sentence of Part 1 with ZERO recap, ZERO repeated chapter title/heading, and ZERO meta-commentary.\n` +
      `- Do NOT re-write any events from Part 1, and do NOT cross into the Forward Boundary chapters.\n` +
      `- Bring Chapter ${chapterNumber} to a grounded, resonant close after completing the final beat.${finalVoiceLock}`;

    const part2Messages = buildVoicePrimedMessages(
      systemPrompt,
      part2Prompt,
      sampleProse,
      provider,
      activePovChar,
      povType,
      samePovPrimeExcerpt
    );
    const part2Raw = await generateChatCompletion(
      apiUrl,
      model,
      part2Messages,
      chapterTemperature,
      undefined,
      provider,
      signal,
      timeoutMs,
      apiKey,
      onChunk
        ? (delta, part2Full) => onChunk(delta, `${part1Trimmed}\n\n${part2Full}`)
        : undefined
    );

    return `${part1Trimmed}\n\n${part2Raw.trim()}`;
  }

  let userPrompt = `${sharedContext}${previousChapterSection}${forwardAndRulesSection}`;

  // Length Policy
  if (isLocal) {
    userPrompt += `--- LENGTH & SCENE PACING POLICY ---\n` +
      `Target length: 2,500–3,500 words.\n` +
      `PACING REQUIREMENT: Dramatize EVERY scene beat in full (~400–600 words per beat) using full back-and-forth dialogue, physical action beats, sensory grounding (specific texture of this location, weather, hour), secondary-character reactions, and deep POV interiority.\n` +
      `Do NOT summarize beats in a single paragraph or rush to finish early. Never invent future-chapter plot events—expand the current chapter's moments deeply instead.\n\n`;
  } else {
    userPrompt += `--- LENGTH POLICY ---\n` +
      `Target length: 2500–3500 words. If you reach the end of this chapter's outlined events before hitting the target, DO NOT invent new plot beats or advance toward future chapters to fill space. Expand instead through:\n\n` +
      `interiority (the POV character's unresolved thoughts, physical sensations,\n` +
      `memories triggered by the scene)\n\n` +
      `sensory grounding (the specific texture of this location, this weather, this hour)\n` +
      `secondary-character presence and reaction\n` +
      `dialogue subtext and things characters almost say but don't\n\n` +
      `Running short is an acceptable outcome. Advancing the plot to compensate is not.\n\n`;
  }

  // Content Discipline
  userPrompt += `--- CONTENT DISCIPLINE ---\n` +
    `Only include plot events explicitly named in this chapter's outline summary, or direct, small-scale consequences of them. ` +
    `Do not introduce new plot devices, discoveries, injuries, or escalations that aren't implied by the summary or established worldbuilding rules. ` +
    `If you're unsure whether something is invention or a reasonable extrapolation, default to leaving it out.\n\n`;

  if (hasBeats && approvedBeats) {
    userPrompt += `--- APPROVED BEATS TO COVER ---\nYou MUST write the chapter prose by strictly following this sequential plan (approved by the editor):\n\n${approvedBeats}\n\nCRITICAL DIRECTION: Do NOT invent new plot beats, discoveries, injuries, or escalations. Only expand on the beats listed above.\n\n`;
  }

  const beatCheckInstruction = hasBeats ? '' : `\n\nBefore beginning the chapter prose, you MUST output a pre-draft beat check in this exact format:\n\n` +
    `BEATS I INTEND TO COVER (in order):\n` +
    `- [Brief description of beat 1]\n` +
    `- [Brief description of beat 2]\n` +
    `- ...\n` +
    `CONFIRM: none of these beats appear in the Forward Boundary list above. [yes/no]\n\n` +
    `Begin outputting the beat check immediately, then start the chapter content directly below it. Do not include any out-of-character AI pleasantries.`;

  if (existingContent && existingContent.trim() !== '') {
    userPrompt += `Please rewrite the following chapter based on the rules, length policy, and content discipline above and the summary below.${beatCheckInstruction}\n\nWrite Chapter ${chapterNumber}: "${chapterDef.title}".\n\nChapter Summary: ${chapterDef.summary}\n\nOverall Novel Synopsis: ${synopsis}\n\n--- EXISTING CHAPTER DRAFT TO REWRITE ---\n${existingContent}${finalVoiceLock}`;
  } else {
    userPrompt += `Write Chapter ${chapterNumber}: "${chapterDef.title}".\n\nChapter Summary: ${chapterDef.summary}\n\nOverall Novel Synopsis: ${synopsis}.${beatCheckInstruction}`;
    if (finalVoiceLock) {
      userPrompt += finalVoiceLock;
    } else if (hasBeats) {
      userPrompt += `\n\nEnsure the chapter is well-written, engaging, and flows naturally. Do not include any out-of-character AI pleasantries. Begin the text immediately.`;
    }
  }

  const messages = buildVoicePrimedMessages(
    systemPrompt,
    userPrompt,
    sampleProse,
    provider,
    activePovChar,
    povType,
    samePovPrimeExcerpt
  );

  return generateChatCompletion(apiUrl, model, messages, chapterTemperature, undefined, provider, signal, timeoutMs, apiKey, onChunk);
}

export async function generateInlineEdit(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  selectedText: string,
  instruction: string,
  fullChapterText: string,
  previousChapters: { chapterNumber: number; title: string; summary: string; content?: string }[],
  synopsis: string,
  characters: any[],
  provider?: string,
  seriesContext?: SeriesContext,
  storySoFar?: string,
  apiKey?: string,
  guardrails?: WritingGuardrails,
  sampleProse?: string,
  activePov?: string,
  povType?: string
) {
  const isLocal = provider === 'local';
  const activePovChar = findPovCharacter(activePov, characters);
  const foilCharacters = findContrastFoilCharacters(activePovChar, characters);

  let userPrompt = '';
  const seriesString = buildSeriesContextString(seriesContext);
  if (seriesString) {
    userPrompt += `${seriesString}\n\n`;
  }

  const editSceneText = [selectedText, instruction, fullChapterText].filter(Boolean).join('\n');
  const onStageEditSpeakers = filterOnStageNonPovCharacters(characters, activePovChar, editSceneText);
  const onStageEditSpeakerNames = onStageEditSpeakers.map(c => c?.name?.trim()).filter(Boolean);

  if (activePov || povType) {
    userPrompt += buildActivePovVoiceBlock(activePov, characters, undefined, povType);
  }
  userPrompt += buildCastDialogueVoicesBlock(characters, activePovChar, !isLocal, editSceneText, isLocal);

  userPrompt += buildGuardrailsBlock(guardrails, 'You MUST strictly adhere to the following rules while rewriting the selected text:');

  userPrompt += buildLayeredStyleReferenceBlock({
    authorSampleProse: sampleProse,
    povChar: activePovChar,
    isLocal,
  });

  if (storySoFar && storySoFar.trim() !== '') {
    userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${storySoFar}\nCRITICAL INSTRUCTION: Do NOT re-introduce these facts, characters, or physical traits as if they are new. The reader already knows these facts.\n\n`;
  }

  userPrompt += `--- OVERALL NOVEL SYNOPSIS ---\n${synopsis}\n\n`;

  userPrompt += buildCompactCastProfilesBlock(characters, activePovChar, isLocal);

  if (previousChapters && previousChapters.length > 0) {
    userPrompt += `--- PREVIOUS CHAPTERS CONTEXT ---\n`;
    // Use summaries only when local or when POV alternates so other narrators' prose doesn't pollute inline edits
    const includeFullText = !isLocal && !activePovChar && previousChapters.length <= 5;
    if (includeFullText) {
      userPrompt += `Note: Including full text for all ${previousChapters.length} previous chapters.\n\n`;
    } else {
      userPrompt += `Note: Including summaries for ${previousChapters.length} previous chapters to preserve context and voice isolation.\n\n`;
    }

    for (const ch of previousChapters) {
      userPrompt += `Chapter ${ch.chapterNumber}: ${ch.title}\nSummary: ${ch.summary}\n`;
      if (includeFullText && ch.content) {
        userPrompt += `Content:\n${ch.content}\n`;
      }
      userPrompt += `\n`;
    }
  }

  userPrompt += `--- CURRENT CHAPTER FULL TEXT ---\n${fullChapterText}\n\n`;
  
  userPrompt += `--- INLINE EDIT REQUEST ---\n`;
  userPrompt += `The user has highlighted the following exact text from the current chapter to be edited/rewritten:\n\n<selection>\n${selectedText}\n</selection>\n\n`;
  userPrompt += `Here is the user's instruction for this edit:\n<instruction>\n${instruction}\n</instruction>\n\n`;
  userPrompt += `As an expert editor, please rewrite the highlighted text according to the instruction, ensuring it flows naturally back into the surrounding chapter text and strictly preserves the active POV character's voice (and any speaking character's dialogue voice). Return ONLY the revised text that should replace the <selection>. Do not include any pleasantries, markdown blocks, or surrounding context—just the raw replacement string.`;

  userPrompt += buildFinalVoiceLock({
    sampleProse,
    guardrails,
    povChar: activePovChar,
    povType,
    foilCharacters,
    onStageSpeakerNames: onStageEditSpeakerNames,
  });

  const messages = buildVoicePrimedMessages(
    systemPrompt,
    userPrompt,
    sampleProse,
    provider,
    activePovChar,
    povType
  );
  const inlineEditTemperature = isLocal ? 0.6 : 0.7;

  return generateChatCompletion(apiUrl, model, messages, inlineEditTemperature, undefined, provider, undefined, undefined, apiKey);
}

export async function generateStorySoFarUpdate(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  currentStorySoFar: string,
  newChapterContent: string,
  provider?: string,
  seriesContext?: SeriesContext,
  apiKey?: string
) {
  const userPrompt = `I have just written a new chapter for my novel. I need you to update the "Story So Far" tracking document.

--- CURRENT STORY SO FAR ---
${currentStorySoFar || "(Empty. This is the first chapter.)"}

--- NEW CHAPTER ---
${newChapterContent}

--- INSTRUCTIONS ---
Extract any major new established facts, character reveals, physical descriptions (e.g., cars they drive, outfits they usually wear), or key plot points from the NEW CHAPTER. 
Combine them with the CURRENT STORY SO FAR into a concise, bulleted list. 
Do NOT summarize the entire plot beat-by-beat. Focus ONLY on permanent "facts" the reader has learned so that future chapters don't re-explain them.
Return ONLY the updated bulleted list. Do not include any pleasantries or markdown blocks.`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  return generateChatCompletion(apiUrl, model, messages, 0.5, undefined, provider, undefined, undefined, apiKey);
}

function buildEditingGuardrailsBlock(project?: any, antiSlopOverride?: string): string {
  const craft = project?.craftRules?.trim() || '';
  const antiSlop = (antiSlopOverride?.trim() || project?.antiSlop?.trim() || '');
  const antiPatterns = project?.antiPatterns?.trim() || '';
  if (!craft && !antiSlop && !antiPatterns) return '';
  return buildGuardrailsBlock(
    { craft, antiSlop, antiPatterns },
    'The manuscript AND any suggested replacement prose ("newText") MUST strictly obey these Author Craft Guidelines, Banned Words, and Anti-Patterns:'
  );
}

function buildEditingCastBlock(
  project: any,
  chapters: any[],
  mode: 'voice' | 'continuity',
  isLocal = false
): string {
  const characters = project?.characters;
  if (!Array.isArray(characters) || characters.length === 0) return '';

  const outline = Array.isArray(project?.outline) ? project.outline : [];
  const povNames = new Set<string>();
  const combinedManuscript = chapters.map(c => c?.content || '').join('\n');

  for (const ch of chapters) {
    const outDef = outline.find((o: any) => Number(o.chapterNumber) === Number(ch.chapterNumber));
    if (outDef?.pov?.trim()) {
      const povChar = findPovCharacter(outDef.pov, characters);
      if (povChar?.name) povNames.add(povChar.name.trim().toLowerCase());
    }
  }

  const lines: string[] = [];
  for (const c of characters) {
    if (!c?.name?.trim()) continue;
    const isPov = povNames.has(c.name.trim().toLowerCase());
    // For local models in voice mode, prioritize POV characters + characters actually mentioned in these chapters
    if (mode === 'voice' && isLocal && !isPov && combinedManuscript.trim()) {
      const tokens = extractCharacterMatchTokens(c.name);
      const present = tokens.some(tok => new RegExp(`\\b${escapeRegex(tok)}\\b`, 'i').test(combinedManuscript));
      if (!present) continue;
    }

    const roleTag = c.role?.trim() ? ` (${c.role.trim()})` : '';
    if (mode === 'continuity') {
      const parts: string[] = [];
      if (c.identity?.trim()) parts.push(`Identity: ${c.identity.trim()}`);
      if (c.physicalDescription?.trim()) parts.push(`Appearance: ${c.physicalDescription.trim()}`);
      if (c.distinctFeatures?.trim()) parts.push(`Features: ${c.distinctFeatures.trim()}`);
      if (c.description?.trim()) parts.push(`Overview: ${c.description.trim()}`);
      lines.push(`- ${c.name.trim()}${roleTag}: ${parts.join(' | ')}`);
    } else if (isPov) {
      const summary = isLocal
        ? [
            c.sentenceCadence?.trim() ? `Cadence: ${truncateToWordBudget(c.sentenceCadence, 75)}` : '',
            c.internalMonologue?.trim() ? `Internal Lens: ${truncateToWordBudget(c.internalMonologue, 65)}` : '',
            c.humorStyle?.trim() ? `Humor: ${truncateToWordBudget(c.humorStyle, 55)}` : '',
            c.wordChoice?.trim() ? `Word Choice & Taboos: ${truncateToWordBudget(c.wordChoice, 85)}` : '',
          ].filter(Boolean).join(' | ')
        : summarizeCharacterVoiceInline(c);
      const sampleSnippet = !isLocal && c.voiceSample?.trim()
        ? ` | Sample: "${truncateToWordBudget(c.voiceSample, 90)}"`
        : '';
      lines.push(`- ${c.name.trim()}${roleTag} [POV NARRATOR]: ${summary || c.description || 'Active POV narrator'}${sampleSnippet}`);
    } else {
      const spokenSummary = summarizeSpokenDialogueVoice(c, isLocal);
      lines.push(`- ${c.name.trim()}${roleTag} [SPOKEN DIALOGUE]: ${spokenSummary || c.description || 'Supporting speaker'}`);
    }
  }

  if (lines.length === 0) return '';
  const heading =
    mode === 'continuity'
      ? '--- CHARACTER CONTINUITY PROFILES ---'
      : '--- CHARACTER VOICE STYLE GUIDES (POV NARRATORS & SPOKEN DIALOGUE) ---';
  return `${heading}\n${lines.join('\n')}\n\n`;
}

function buildEditingVoiceGuardrailLock(project?: any, antiSlopOverride?: string): string {
  const craft = project?.craftRules?.trim() || '';
  const antiSlop = antiSlopOverride?.trim() || project?.antiSlop?.trim() || '';
  const antiPatterns = project?.antiPatterns?.trim() || '';
  const lines: string[] = [
    '\n--- EDITING VOICE & GUARDRAIL LOCK (MANDATORY FOR ALL "newText" REWRITES) ---',
    '- Preserve each chapter\'s assigned POV narrator voice (cadence, internal lens, humor, and word choice) and keep non-POV speakers strictly true to their own spoken dialogue cards (turn length, nicknames/address rules, and taboos).',
    '- NEVER flatten distinct character voices into generic prose or introduce codex meta-labels (like "self-deprecating" or "internal spiral").',
  ];
  if (craft) {
    lines.push(`- AUTHOR CRAFT BASELINE: ${truncateToWordBudget(craft, 65)}`);
  }
  if (antiPatterns) {
    lines.push(`- NEVER introduce these Anti-Patterns in "newText": ${antiPatterns}`);
  }
  if (antiSlop) {
    lines.push(`- NEVER use these Banned Words/Clichés in "newText": ${antiSlop}`);
  }
  return `${lines.join('\n')}\n`;
}

export async function generateManuscriptReport(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  project: any,
  chapters: any[],
  toolType: string,
  provider?: string,
  seriesContext?: SeriesContext,
  genre?: string,
  antiSlop?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  apiKey?: string
): Promise<string> {
  const isLocal = provider === 'local';
  let userPrompt = '';

  // Include Series Bible & Story So Far for Full and Inconsistencies analysis
  if (toolType === 'full' || toolType === 'inconsistencies') {
    const seriesString = buildSeriesContextString(seriesContext);
    if (seriesString) userPrompt += `${seriesString}\n\n`;
    if (project?.storySoFar) userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${project.storySoFar}\n\n`;
  }

  // Always include Author Craft Guidelines, Banned Words, and Anti-Patterns so every editorial report checks against them
  userPrompt += buildEditingGuardrailsBlock(project, antiSlop);

  // Include Style Reference (Sample Prose) for proseMatch or Full analysis
  if (project?.sampleProse && project.sampleProse.trim() !== '') {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nUse this passage as the baseline for the author's prose polish, pacing, vocabulary register, and genre atmosphere:\n\n${project.sampleProse}\n\n---------------------------------------\n\n`;
  }

  // Include concise Character Profiles / Voice Guides for voice, dialogue, continuity, and full audits
  if (toolType === 'characterVoice' || toolType === 'dialogue' || toolType === 'full') {
    userPrompt += buildEditingCastBlock(project, chapters, 'voice', isLocal);
  } else if (toolType === 'inconsistencies') {
    userPrompt += buildEditingCastBlock(project, chapters, 'continuity', isLocal);
  }

  userPrompt += `--- MANUSCRIPT ---\n`;
  for (const ch of chapters) {
    const outDef = Array.isArray(project.outline)
      ? project.outline.find((o: any) => Number(o.chapterNumber) === Number(ch.chapterNumber))
      : undefined;
    const povLabel = outDef?.pov?.trim() ? ` — ASSIGNED POV NARRATOR: ${outDef.pov.trim()}` : '';
    const titleLabel = outDef?.title?.trim() ? `: "${outDef.title.trim()}"` : '';
    userPrompt += `[CHAPTER ${ch.chapterNumber}${titleLabel}${povLabel}]\n${ch.content}\n\n`;
  }
  
  userPrompt += `--- ANALYSIS REQUEST ---\n`;
  
  let toolInstruction = '';
  switch(toolType) {
      case 'readability':
          toolInstruction = 'Analyze text flow, sentence length variety, awkward phrasing, and reading friction. Provide concrete suggestions.';
          break;
      case 'pacing':
          toolInstruction = 'Identify scenes that drag or feel rushed. Assess story beats, momentum, scene transitions, and narrative rhythm.';
          break;
      case 'dialogue':
          toolInstruction = 'Evaluate natural speech patterns, distinct character voices, subtext, action beats between lines, and monologue dumps.';
          break;
      case 'cliches':
          toolInstruction = 'Flag overused tropes, formulaic descriptions, purple prose, melodramatic lines, and conventional metaphors.';
          break;
      case 'aiIsms':
          toolInstruction = 'Search for and flag common AI generation patterns (e.g., "testament to", "tapestry", "shiver down spine", overly balanced sentence structures, rhetorical closing questions, therapeutic jargon, anti-slop banned words).';
          break;
      case 'repetitiveness':
          toolInstruction = 'Identify repeated words, redundant phrases, lingering crutch descriptions, and circular thoughts across chapters.';
          break;
      case 'inconsistencies':
          toolInstruction = 'Check continuity across chapters: character names, physical descriptions, timelines, spatial geography, and plot logic contradictions.';
          break;
      case 'grammar':
          toolInstruction = 'Check mechanics, punctuation, comma splices, dialogue attribution formatting, tense consistency, and typos.';
          break;
      case 'betaReader':
          toolInstruction = 'Provide high-level reader feedback: emotional resonance, engagement highs/lows, character likability, stakes, and page-turner factor.';
          break;
      case 'proseMatch':
          toolInstruction = 'Evaluate how closely this manuscript matches the voice, style, rhythm, vocabulary, and pacing of the provided Sample Prose reference. Highlight discrepancies and provide specific guidance to bring the prose into alignment.';
          break;
      case 'showTell':
          toolInstruction = 'Identify instances of telling where sensory detail and character action should show the emotion or atmosphere instead. Flag emotional summaries, ungrounded abstractions, and missed sensory opportunities.';
          break;
      case 'characterVoice':
          toolInstruction = 'Audit every chapter\'s narration and dialogue against the provided Character Profiles and Character Voice Style Guides (sentenceCadence, internalMonologue, humorStyle, wordChoice, and voiceSample). Run a strict "Cover-the-Header" POV check: flag any passages where dual/multiple POV narrators blend together (sharing identical sentence rhythm, humor habits, crutch phrases, or internal processing), and check that non-POV speakers\' dialogue matches their own distinct voice guide rather than sounding like the chapter narrator.';
          break;
      case 'full':
          toolInstruction = 'Provide a comprehensive developmental and line edit report covering pacing, dialogue, character voice consistency, prose style, cliches, AI-isms, and grammar.';
          break;
  }

  userPrompt += `Focus area: ${toolInstruction}\n\n`;
  if (genre && genre.trim() !== '') {
    userPrompt += `Novel Genre: ${genre}\n\n`;
  }
  userPrompt += `Provide a clear, structured editorial feedback report formatted with Markdown headers and bullet points. Include specific quotes from the manuscript and actionable revision advice.`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  return generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, signal, timeoutMs, apiKey);
}

export async function generateEditsFromReport(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  chapters: any[],
  reportMarkdown: string,
  provider?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  apiKey?: string,
  sampleProse?: string,
  project?: any
): Promise<{ chapterNumber: number; originalText: string; newText: string; explanation: string }[]> {
  const isLocal = provider === 'local';
  let userPrompt = '';

  userPrompt += buildEditingGuardrailsBlock(project);

  const effectiveSample = sampleProse?.trim() || project?.sampleProse?.trim() || '';
  if (effectiveSample) {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nWhen writing replacement prose ("newText"), match the author's prose polish, pacing, vocabulary register, and genre atmosphere from the sample prose below—while strictly preserving each chapter's assigned POV character voice and each speaker's dialogue voice:\n\n${effectiveSample}\n\n---------------------------------------\n\n`;
  }

  if (project?.characters && project.characters.length > 0) {
    userPrompt += buildEditingCastBlock(project, chapters, 'voice', isLocal);
  }

  userPrompt += `--- MANUSCRIPT CHAPTERS ---\n`;
  for (const ch of chapters) {
    const outDef = Array.isArray(project?.outline)
      ? project.outline.find((o: any) => Number(o.chapterNumber) === Number(ch.chapterNumber))
      : undefined;
    const povLabel = outDef?.pov?.trim() ? ` — ASSIGNED POV NARRATOR: ${outDef.pov.trim()}` : '';
    const titleLabel = outDef?.title?.trim() ? `: "${outDef.title.trim()}"` : '';
    userPrompt += `[CHAPTER ${ch.chapterNumber}${titleLabel}${povLabel}]\n${ch.content}\n\n`;
  }

  userPrompt += `--- EDITORIAL REPORT ---\n${reportMarkdown}\n\n`;
  userPrompt += `--- REQUEST ---\n`;
  userPrompt += `Based on the editorial report above, extract 5 to 12 high-priority, specific line-by-line edits to improve the manuscript text.\n\n`;
  userPrompt += `IMPORTANT: The "originalText" MUST match an exact substring from the manuscript character-for-character so it can be replaced in the editor.\n`;
  userPrompt += buildEditingVoiceGuardrailLock(project);
  userPrompt += `\nReturn your response EXACTLY as a JSON array of objects with the following keys:\n`;
  userPrompt += `[\n  {\n    "chapterNumber": 1,\n    "originalText": "exact original excerpt from manuscript",\n    "newText": "improved replacement excerpt",\n    "explanation": "concise explanation of the edit"\n  }\n]\n\n`;
  userPrompt += `Return ONLY the raw JSON array. Do not include markdown blocks or conversational text.`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, signal, timeoutMs, apiKey);
  
  try {
    const parsed = parseJSONWithRepair(response);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.suggestedEdits)) return parsed.suggestedEdits;
    return [];
  } catch (e) {
    console.error("Failed to parse generated edits JSON:", response);
    throw new Error(`Failed to parse line-by-line edits JSON. Raw model response:\n${response.substring(0, 250)}...`);
  }
}

export async function generateDirectLineEdits(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  project: any,
  chapters: any[],
  toolType: string,
  provider?: string,
  seriesContext?: SeriesContext,
  genre?: string,
  antiSlop?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  apiKey?: string
): Promise<{ chapterNumber: number; originalText: string; newText: string; explanation: string }[]> {
  const isLocal = provider === 'local';
  let userPrompt = '';

  if (toolType === 'full' || toolType === 'inconsistencies') {
    const seriesString = buildSeriesContextString(seriesContext);
    if (seriesString) userPrompt += `${seriesString}\n\n`;
    if (project?.storySoFar) userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${project.storySoFar}\n\n`;
  }

  // Always include Author Craft Guidelines, Banned Words, and Anti-Patterns
  userPrompt += buildEditingGuardrailsBlock(project, antiSlop);

  if (project?.sampleProse && project.sampleProse.trim() !== '') {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nWhen writing replacement prose ("newText"), match the author's prose polish, pacing, vocabulary register, and genre atmosphere from the sample prose below—while strictly preserving each chapter's assigned POV character voice and each speaker's dialogue voice:\n\n${project.sampleProse}\n\n---------------------------------------\n\n`;
  }

  // Include concise Character Profiles / Voice Guides for voice, dialogue, continuity, and full edits
  if (toolType === 'characterVoice' || toolType === 'dialogue' || toolType === 'full') {
    userPrompt += buildEditingCastBlock(project, chapters, 'voice', isLocal);
  } else if (toolType === 'inconsistencies') {
    userPrompt += buildEditingCastBlock(project, chapters, 'continuity', isLocal);
  }

  userPrompt += `--- MANUSCRIPT ---\n`;
  for (const ch of chapters) {
    const outDef = Array.isArray(project.outline)
      ? project.outline.find((o: any) => Number(o.chapterNumber) === Number(ch.chapterNumber))
      : undefined;
    const povLabel = outDef?.pov?.trim() ? ` — ASSIGNED POV NARRATOR: ${outDef.pov.trim()}` : '';
    const titleLabel = outDef?.title?.trim() ? `: "${outDef.title.trim()}"` : '';
    userPrompt += `[CHAPTER ${ch.chapterNumber}${titleLabel}${povLabel}]\n${ch.content}\n\n`;
  }

  userPrompt += `--- DIRECT LINE EDIT REQUEST ---\n`;

  let toolInstruction = '';
  switch(toolType) {
      case 'readability':
          toolInstruction = 'Identify awkward phrasing, complex sentences, or bad reading flow, and provide direct line edits to improve readability.';
          break;
      case 'pacing':
          toolInstruction = 'Identify scenes or sentences that drag or feel rushed, and provide direct line edits to sharpen pacing.';
          break;
      case 'dialogue':
          toolInstruction = 'Identify unrealistically written dialogue, monologue dumps, or missing action beats, and provide line edits to refine dialogue.';
          break;
      case 'cliches':
          toolInstruction = 'Identify overused tropes, cliches, or formulaic phrases, and provide fresh, original line edit rewrites.';
          break;
      case 'aiIsms':
          toolInstruction = 'Identify and correct repetitive AI writing patterns (e.g. "not X, not Y, but Z", double sensory descriptions, excessive em-dashes, anti-slop banned words) and provide clean, human-like line edits.';
          break;
      case 'repetitiveness':
          toolInstruction = 'Identify repeated words, redundant phrases, or recurring descriptions, and provide line edits to vary the prose.';
          break;
      case 'inconsistencies':
          toolInstruction = 'Identify internal character or plot logic contradictions across the manuscript chapters, and provide line edits to fix consistency.';
          break;
      case 'grammar':
          toolInstruction = 'Identify spelling, grammar, punctuation, and mechanical errors, and provide exact line edit corrections.';
          break;
      case 'betaReader':
          toolInstruction = 'Identify weak passages, boring descriptions, or immersion breaks, and provide line edits to increase reader engagement.';
          break;
      case 'proseMatch':
          toolInstruction = 'Compare against the Sample Prose reference, and provide line edits to bring manuscript style and voice into alignment.';
          break;
      case 'showTell':
          toolInstruction = 'Identify instances of telling over showing, and provide vivid, sensory line edit rewrites.';
          break;
      case 'characterVoice':
          toolInstruction = 'Audit narration, interiority, and spoken dialogue against each character\'s Character Voice Style Guide (sentenceCadence, internalMonologue, humorStyle, wordChoice, and voiceSample). Identify places where dual/multiple POV narrators blend together or where a character\'s dialogue sounds generic or like the wrong speaker, and provide direct line edit rewrites that lock into that character\'s unmistakable voice while preserving the author\'s craft style.';
          break;
      case 'full':
          toolInstruction = 'Provide high-impact line edits across pacing, dialogue, character voice consistency, prose style, cliches, AI-isms, and grammar.';
          break;
  }

  userPrompt += `Focus area: ${toolInstruction}\n\n`;
  if (genre && genre.trim() !== '') {
    userPrompt += `Novel Genre: ${genre}\n\n`;
  }
  userPrompt += `Extract 5 to 12 high-priority, specific line-by-line edits to improve the manuscript.\n\n`;
  userPrompt += `IMPORTANT: The "originalText" MUST match an exact substring from the manuscript character-for-character so it can be replaced in the editor.\n`;
  userPrompt += buildEditingVoiceGuardrailLock(project, antiSlop);
  userPrompt += `\nReturn your response EXACTLY as a JSON array of objects with the following keys:\n`;
  userPrompt += `[\n  {\n    "chapterNumber": 1,\n    "originalText": "exact original excerpt from manuscript",\n    "newText": "improved replacement excerpt",\n    "explanation": "concise explanation of the edit"\n  }\n]\n\n`;
  userPrompt += `Return ONLY the raw JSON array. Do not include markdown blocks or conversational text.`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, signal, timeoutMs, apiKey);

  try {
    const parsed = parseJSONWithRepair(response);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.suggestedEdits)) return parsed.suggestedEdits;
    return [];
  } catch (e) {
    console.error("Failed to parse direct edits JSON:", response);
    throw new Error(`Failed to parse direct line-by-line edits JSON. Raw model response:\n${response.substring(0, 250)}...`);
  }
}

export async function analyzeManuscript(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  project: any,
  chapters: any[],
  toolType: string,
  provider?: string,
  seriesContext?: SeriesContext,
  genre?: string,
  antiSlop?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  apiKey?: string
) {
  const report = await generateManuscriptReport(
    apiUrl, model, systemPrompt, project, chapters, toolType, provider, seriesContext, genre, antiSlop, signal, timeoutMs, apiKey
  );
  return { report, suggestedEdits: [] };
}

export async function parseStoryBibleWithAI(
  apiUrl: string,
  model: string,
  rawText: string,
  mode: StoryBibleImportMode = 'full',
  provider?: string,
  apiKey?: string,
  timeoutMs?: number
): Promise<ParsedStoryBible> {
  const isOutlineOnly = mode === 'outline';

  const systemInstruction = isOutlineOnly
    ? `You are a precise fiction-outline extraction assistant. Extract ONLY the chapter outline and outline configuration that actually exist in the user's document. Do NOT invent chapters or details that are not present. Return ONLY valid JSON (no markdown fences, no commentary) matching this schema:
{
  "outline": {
    "targetChapterCount": number (optional),
    "povType": "First Person (I/me)" | "Third Person Limited" | "Third Person Omniscient" (optional),
    "dualPov": boolean (optional),
    "outlineTemplate": string (optional, only if a beat sheet/template is present),
    "chapters": [
      { "chapterNumber": number, "title": string, "pov": string, "summary": string }
    ]
  }
}`
    : `You are a precise story-bible extraction assistant. Extract ONLY the sections and details that actually exist in the user's document and map them into DraftSuite's Foundation schema. Do NOT invent or fabricate missing fields — omit any section or field not present in the source text. Return ONLY valid JSON (no markdown fences, no commentary) matching this schema:
{
  "sourceTitle": string (optional),
  "story": {
    "premise": string (optional),
    "synopsis": string (optional),
    "previousBooksSummary": string (optional)
  },
  "cast": [
    {
      "name": string,
      "role": string,
      "description": string,
      "identity": string,
      "physicalDescription": string,
      "distinctFeatures": string,
      "coreValues": string,
      "flaws": string,
      "fears": string,
      "want": string,
      "need": string,
      "lie": string,
      "sentenceCadence": string (optional),
      "internalMonologue": string (optional),
      "humorStyle": string (optional),
      "wordChoice": string (optional),
      "voiceSample": string (optional)
    }
  ],
  "outline": {
    "targetChapterCount": number (optional),
    "povType": "First Person (I/me)" | "Third Person Limited" | "Third Person Omniscient" (optional),
    "dualPov": boolean (optional),
    "outlineTemplate": string (optional),
    "chapters": [
      { "chapterNumber": number, "title": string, "pov": string, "summary": string }
    ]
  },
  "bookSettings": {
    "penName": string (optional),
    "genre": string (optional),
    "systemPrompt": string (optional),
    "craftRules": string (optional),
    "antiSlop": string (optional),
    "antiPatterns": string (optional),
    "sampleProse": string (optional),
    "storySoFar": string (optional)
  }
}`;

  const messages: Message[] = [
    { role: 'system', content: systemInstruction },
    {
      role: 'user',
      content: `Extract the ${isOutlineOnly ? 'chapter outline' : 'story bible Foundation data'} from the following document:\n\n${rawText}`,
    },
  ];

  const response = await generateChatCompletion(
    apiUrl,
    model,
    messages,
    0.2,
    undefined,
    provider,
    undefined,
    timeoutMs,
    apiKey
  );

  let raw: any;
  try {
    raw = parseJSONWithRepair(response);
  } catch {
    throw new Error(
      `Failed to parse AI extraction response as JSON. Try the Fast Local Parser or a different model.`
    );
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('AI returned an unexpected response format.');
  }

  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const result: ParsedStoryBible = {};

  if (str(raw.sourceTitle)) result.sourceTitle = str(raw.sourceTitle);

  if (!isOutlineOnly && raw.story && typeof raw.story === 'object') {
    const story: NonNullable<ParsedStoryBible['story']> = {};
    if (str(raw.story.premise)) story.premise = str(raw.story.premise);
    if (str(raw.story.synopsis)) story.synopsis = str(raw.story.synopsis);
    if (str(raw.story.previousBooksSummary)) story.previousBooksSummary = str(raw.story.previousBooksSummary);
    if (Object.keys(story).length > 0) result.story = story;
  }

  if (!isOutlineOnly && Array.isArray(raw.cast) && raw.cast.length > 0) {
    const cast = raw.cast
      .filter((c: any) => c && typeof c === 'object' && (str(c.name) || str(c.description)))
      .map((c: any) => ({
        name: str(c.name) || 'Untitled Character',
        role: str(c.role) || 'Supporting',
        description: str(c.description) || '',
        identity: str(c.identity) || '',
        physicalDescription: str(c.physicalDescription) || '',
        distinctFeatures: str(c.distinctFeatures) || '',
        coreValues: str(c.coreValues) || '',
        flaws: str(c.flaws) || '',
        fears: str(c.fears) || '',
        want: str(c.want) || '',
        need: str(c.need) || '',
        lie: str(c.lie) || '',
        sentenceCadence: str(c.sentenceCadence) || '',
        internalMonologue: str(c.internalMonologue) || '',
        humorStyle: str(c.humorStyle) || '',
        wordChoice: str(c.wordChoice) || '',
        voiceSample: str(c.voiceSample) || '',
      }));
    if (cast.length > 0) result.cast = cast;
  }

  if (raw.outline && typeof raw.outline === 'object') {
    const outline: NonNullable<ParsedStoryBible['outline']> = {};
    if (typeof raw.outline.targetChapterCount === 'number' && raw.outline.targetChapterCount > 0) {
      outline.targetChapterCount = Math.round(raw.outline.targetChapterCount);
    }
    if (str(raw.outline.povType)) outline.povType = str(raw.outline.povType);
    if (typeof raw.outline.dualPov === 'boolean') outline.dualPov = raw.outline.dualPov;
    if (str(raw.outline.outlineTemplate)) outline.outlineTemplate = str(raw.outline.outlineTemplate);
    if (Array.isArray(raw.outline.chapters) && raw.outline.chapters.length > 0) {
      const chapters = raw.outline.chapters
        .filter((ch: any) => ch && typeof ch === 'object')
        .map((ch: any, idx: number) => ({
          chapterNumber:
            typeof ch.chapterNumber === 'number' && Number.isFinite(ch.chapterNumber) && ch.chapterNumber > 0
              ? Math.round(ch.chapterNumber)
              : idx + 1,
          title: str(ch.title) || `Chapter ${idx + 1}`,
          pov: str(ch.pov) || '',
          summary: str(ch.summary) || '',
        }));
      if (chapters.length > 0) {
        outline.chapters = chapters;
        if (!outline.targetChapterCount) outline.targetChapterCount = chapters.length;
      }
    }
    if (Object.keys(outline).length > 0) result.outline = outline;
  }

  if (!isOutlineOnly && raw.bookSettings && typeof raw.bookSettings === 'object') {
    const bs: NonNullable<ParsedStoryBible['bookSettings']> = {};
    const keys = [
      'penName',
      'genre',
      'systemPrompt',
      'craftRules',
      'antiSlop',
      'antiPatterns',
      'sampleProse',
      'storySoFar',
      'reservedLocations',
    ] as const;
    for (const k of keys) {
      if (str(raw.bookSettings[k])) bs[k] = str(raw.bookSettings[k]);
    }
    if (Object.keys(bs).length > 0) result.bookSettings = bs;
  }

  return result;
}
