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

function buildActivePovVoiceBlock(povName?: string, characters?: any[], previousPovName?: string): string {
  const povChar = findPovCharacter(povName, characters);
  if (!povChar) return '';

  const lines: string[] = [];
  lines.push(`Active POV Character: ${povChar.name}${povChar.role ? ` (${povChar.role})` : ''}`);
  if (povChar.identity) lines.push(`Identity & Background: ${povChar.identity}`);
  if (povChar.description) lines.push(`Overview: ${povChar.description}`);
  if (povChar.distinctFeatures) lines.push(`Voice, Cadence & Mannerisms: ${povChar.distinctFeatures}`);
  if (povChar.coreValues) lines.push(`Core Values: ${povChar.coreValues}`);
  if (povChar.flaws) lines.push(`Flaws & Blind Spots: ${povChar.flaws}`);
  if (povChar.fears) lines.push(`Deepest Fears: ${povChar.fears}`);
  if (povChar.want) lines.push(`Want (External Goal): ${povChar.want}`);
  if (povChar.need) lines.push(`Need (Internal Growth): ${povChar.need}`);
  if (povChar.lie) lines.push(`The Lie They Believe: ${povChar.lie}`);

  let block = `--- ACTIVE POV CHARACTER VOICE ANCHOR ---\n`;
  block += `Every line of narration, internal monologue, sensory filtering, and dialogue rhythm MUST be unmistakably filtered through ${povChar.name}'s distinct voice and psychology:\n\n`;
  block += `${lines.join('\n')}\n\n`;
  block += `VOICE DISCIPLINE:\n`;
  block += `- Filter what the narrator notices, ignores, and how they interpret other people strictly through ${povChar.name}'s background, values, flaws, and emotional defenses.\n`;
  block += `- Match ${povChar.name}'s natural speech rhythm, vocabulary, and level of emotional guardedness or openness.\n`;

  if (previousPovName && previousPovName.trim() !== '' && previousPovName.trim().toLowerCase() !== povChar.name.trim().toLowerCase()) {
    block += `- POV SWITCH ALERT: The previous chapter was narrated by ${previousPovName}. Do NOT carry over ${previousPovName}'s voice, humor style, sentence rhythm, or internal monologue habits into this chapter. The shift into ${povChar.name}'s head must feel immediately distinct.\n`;
  }

  block += `\n`;
  return block;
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

/**
 * For local models, injects a few-shot user -> assistant calibration turn containing
 * sampleProse so the model treats the author's voice sample as its own prior output.
 */
function buildVoicePrimedMessages(
  systemPrompt: string,
  userPrompt: string,
  sampleProse?: string,
  provider?: string
): Message[] {
  if (provider === 'local' && sampleProse && sampleProse.trim() !== '') {
    return [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: 'Write a short calibration passage demonstrating the exact author voice, sentence rhythm, vocabulary, dialogue cadence, and interiority defined in your instructions. Output prose only.'
      },
      {
        role: 'assistant',
        content: sampleProse.trim()
      },
      { role: 'user', content: userPrompt }
    ];
  }
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];
}

/**
 * Recency-anchored closing instruction for local models so voice rules and
 * anti-slop constraints sit at the very end of the prompt right before generation.
 */
function buildLocalFinalVoiceLock(
  sampleProse?: string,
  guardrails?: WritingGuardrails
): string {
  const hasSample = Boolean(sampleProse && sampleProse.trim());
  const hasAntiSlop = Boolean(guardrails?.antiSlop && guardrails.antiSlop.trim());
  const hasCraft = Boolean(guardrails?.craft && guardrails.craft.trim());

  if (!hasSample && !hasAntiSlop && !hasCraft) return '';

  const lines: string[] = ['\n\n--- FINAL VOICE LOCK (MANDATORY) ---'];
  if (hasSample) {
    lines.push('- Mirror the EXACT sentence rhythm, paragraph cadence, diction, emotional register, and interiority of your calibration passage above. Do NOT revert to generic AI fiction prose.');
  }
  if (hasAntiSlop) {
    lines.push(`- STRICTLY AVOID these banned words/clichés: ${guardrails!.antiSlop!.trim()}`);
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
    { role: 'user', content: `${guardrailsBlock}Write a detailed 2-3 paragraph synopsis for a novel titled "${title}".\n\nPremise: ${premise}${buildSeriesContextString(seriesContext)}\n\nDo not include any pleasantries, just the synopsis text.` }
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

export async function generateCharacters(
  apiUrl: string,
  model: string,
  systemPrompt: string,
  synopsis: string,
  provider?: string,
  seriesContext?: SeriesContext,
  isFromBible?: boolean,
  apiKey?: string,
  guardrails?: WritingGuardrails
) {
  const sourceType = isFromBible ? 'series bible (premise, lore, and world details)' : 'synopsis';
  const sourceLabel = isFromBible ? 'Series Bible' : 'Synopsis';
  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails:');
  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user', content: `${guardrailsBlock}Based on the following ${sourceType}, create a list of EXACTLY 8 to 10 main and supporting characters.

Since the source text might only mention a few characters by name, you MUST invent additional characters (such as rivals, associates, townspeople, or family members) to build out the story world and bring the total character count to between 8 and 10.${buildSeriesContextString(seriesContext)}

${sourceLabel}:
${synopsis}

For each character, you must provide the following details:
- name: The character's full name. (If a nickname is included, enclose it in single quotes, e.g. Tucker 'Bull' McAllister. NEVER use unescaped double quotes inside the JSON string).
- role: Narrative role (e.g., Protagonist, Antagonist, Love Interest, Supporting).
- description: A general 1-2 sentence summary of who they are.
- identity: Core occupation, background, or social role.
- physicalDescription: Age, height, hair, build, and overall style.
- distinctFeatures: Distinct physical markers, scars, mannerisms, or voice traits.
- coreValues: Guiding principles and what they stand for.
- flaws: Main psychological or behavioral flaws.
- fears: Deepest core fears or phobias.
- want: The Want (External Goal - what they consciously strive for).
- need: The Need (Internal Growth - what they must learn or accept to grow emotionally).
- lie: The Lie (The false belief they hold about themselves or the world that holds them back).

Format your response EXACTLY as a JSON array of 8 to 10 objects with the exact keys: "name", "role", "description", "identity", "physicalDescription", "distinctFeatures", "coreValues", "flaws", "fears", "want", "need", "lie". Do not include Markdown blocks like \`\`\`json, just return the raw array.

IMPORTANT: Make sure all JSON strings are valid. If you need to write quotation marks inside any string value, use single quotes (e.g. 'Bull') instead of unescaped double quotes.` }
  ];
  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  try {
    return parseJSONWithRepair(response);
  } catch (e) {
    console.error("Characters JSON parse error:", response);
    throw new Error(`Failed to parse characters JSON. Raw model response:\n${response.substring(0, 500)}...`);
  }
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

  let povInstruction = '';
  if (povType) {
    povInstruction += `The novel should be written in: ${povType}.\n`;
  }
  if (dualPov) {
    povInstruction += `The novel MUST use a DUAL POV (Point of View) structure. The chapter POVs MUST alternate between the Protagonist (narrative role: Protagonist) and the Love Interest (narrative role: Love Interest). Ensure that each chapter's "pov" field specifies the exact name of the character whose perspective the chapter is from (either the protagonist or the love interest), alternating in a balanced manner. Do not use any other character POVs.\n`;
  } else {
    povInstruction += `Specify the character name whose perspective the chapter is from in the "pov" field.\n`;
  }

  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails while outlining:');

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `${guardrailsBlock}Given the synopsis and characters, outline the chapters for the novel. You MUST generate exactly ${targetChapterCount} chapters.

${povInstruction}${buildSeriesContextString(seriesContext)}

Synopsis:
${synopsis}

Characters:
${JSON.stringify(characters)}${templateInstruction}

Format your response EXACTLY as a JSON array of objects with keys: "chapterNumber" (number), "title" (string), "summary" (string), "pov" (string - the name of the character whose perspective the chapter is from). Just the raw array, no markdown blocks.` }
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

  let povInstruction = '';
  if (povType) {
    povInstruction += `The novel should be written in: ${povType}.\n`;
  }
  if (dualPov) {
    povInstruction += `The novel MUST use a DUAL POV (Point of View) structure. The chapter POVs MUST alternate between the Protagonist (narrative role: Protagonist) and the Love Interest (narrative role: Love Interest). Ensure that each chapter's "pov" field specifies the exact name of the character whose perspective the chapter is from (either the protagonist or the love interest), alternating in a balanced manner. Do not use any other character POVs.\n`;
  } else {
    povInstruction += `Specify the character name whose perspective the chapter is from in the "pov" field.\n`;
  }

  const guardrailsBlock = buildGuardrailsBlock(guardrails, 'Adhere to the following writing guardrails while outlining:');

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `${guardrailsBlock}Given the synopsis, characters, and existing outline up to Chapter ${lastChapter}, generate the NEXT set of 5 to 10 chapters to continue the novel outline.

${povInstruction}${buildSeriesContextString(seriesContext)}

Synopsis:
${synopsis}

Characters:
${JSON.stringify(characters)}

Current Outline So Far:
${JSON.stringify(currentOutline)}${templateInstruction}

Format your response EXACTLY as a JSON array of NEW chapter objects starting at Chapter ${lastChapter + 1} with keys: "chapterNumber" (number), "title" (string), "summary" (string), "pov" (string - the name of the character whose perspective the chapter is from). Do NOT include the previous chapters, only output the new continuing chapters. Just the raw array, no markdown blocks.` }
  ];
  const response = await generateChatCompletion(apiUrl, model, messages, 0.7, undefined, provider, undefined, undefined, apiKey);
  try {
    return parseJSONWithRepair(response);
  } catch (e) {
    console.error("Continue Outline JSON parse error:", response);
    throw new Error(`Failed to parse continuing outline JSON. Raw model response:\n${response.substring(0, 500)}...`);
  }
}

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
  previousChapterData?: { title?: string; summary?: string; content?: string },
  seriesContext?: SeriesContext,
  storySoFar?: string,
  sampleProse?: string,
  reservedLocations?: string,
  apiKey?: string,
  onChunk?: (delta: string, fullText: string) => void
) {
  const chapterDef = outline.find(c => c.chapterNumber === chapterNumber);
  if (!chapterDef) throw new Error("Chapter not found in outline");

  let userPrompt = '';
  
  const seriesString = buildSeriesContextString(seriesContext);
  if (seriesString) {
    userPrompt += `${seriesString}\n\n`;
  }

  if (storySoFar && storySoFar.trim() !== '') {
    userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${storySoFar}\nCRITICAL INSTRUCTION: Do NOT re-introduce these facts, characters, or physical traits as if they are new. The reader already knows these facts.\n\n`;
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
    userPrompt += `--- NARRATIVE PERSPECTIVE ---${povInstruction}`;
  }

  const prevChapterDef = outline.find(c => c.chapterNumber === chapterNumber - 1);
  userPrompt += buildActivePovVoiceBlock(chapterDef.pov, characters, prevChapterDef?.pov);

  if (characters && characters.length > 0) {
    userPrompt += `\n--- CHARACTER PROFILES ---\n${JSON.stringify(characters, null, 2)}\n\n`;
  }

  if (previousChapterData) {
    userPrompt += `--- PREVIOUS CHAPTER CONTEXT (For reference to avoid repetition) ---\n`;
    if (previousChapterData.title) userPrompt += `Chapter ${chapterNumber - 1}: ${previousChapterData.title}\n`;
    if (previousChapterData.summary) userPrompt += `Summary: ${previousChapterData.summary}\n`;
    if (previousChapterData.content) {
      if (provider === 'local') {
        const { excerpt } = trimTrailingWords(previousChapterData.content, 700);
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

  userPrompt += buildGuardrailsBlock(guardrails);

  userPrompt += `--- BEAT PLANNING REQUEST ---\n` +
    `Generate a detailed, sequential numbered outline of 5 to 10 scene beats for Chapter ${chapterNumber}: "${chapterDef.title}".\n\n` +
    `Chapter Summary: ${chapterDef.summary}\n` +
    `Overall Novel Synopsis: ${synopsis}\n\n` +
    `RULES FOR BEATS:\n` +
    `1. Each beat should be 1-2 concrete, action-oriented sentences describing specifically what happens, who speaks, what is revealed, or how the scene environment shifts.\n` +
    `2. Stay strictly within this chapter's summary events. Do not advance plot events from future chapters.\n` +
    `3. Prioritize physical grounding, character interaction, and dramatic tension.\n` +
    `4. Output ONLY the numbered list of beats (1. [beat], 2. [beat], etc.). Do not include pleasantries, disclaimers, or extra conversational text.`;

  const messages: Message[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ];

  return generateChatCompletion(apiUrl, model, messages, 0.6, undefined, provider, undefined, undefined, apiKey, onChunk);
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
  previousChapterData?: { title?: string; summary?: string; content?: string },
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

  const prevChapterDef = outline.find(c => c.chapterNumber === chapterNumber - 1);
  sharedContext += buildActivePovVoiceBlock(chapterDef.pov, characters, prevChapterDef?.pov);

  if (characters && characters.length > 0) {
    sharedContext += `\n--- CHARACTER PROFILES ---\n${JSON.stringify(characters, null, 2)}\n\n`;
  }

  let previousChapterSection = '';
  if (previousChapterData) {
    previousChapterSection += `--- PREVIOUS CHAPTER CONTEXT (For reference to avoid repetition) ---\n`;
    if (previousChapterData.title) previousChapterSection += `Chapter ${chapterNumber - 1}: ${previousChapterData.title}\n`;
    if (previousChapterData.summary) previousChapterSection += `Summary: ${previousChapterData.summary}\n`;
    if (previousChapterData.content) {
      if (isLocal) {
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

  if (sampleProse && sampleProse.trim() !== '') {
    forwardAndRulesSection += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nYou MUST write this chapter to strictly match the voice, tone, style, pacing, vocabulary, and sentence structures of the following sample prose:\n\n${sampleProse}\n\n---------------------------------------\n\n`;
  }

  const localVoiceLock = isLocal ? buildLocalFinalVoiceLock(sampleProse, guardrails) : '';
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
      `Stop cleanly right after completing the final beat of Part 1, without writing a closing summary or jumping into Part 2.${localVoiceLock}`;

    const part1Messages = buildVoicePrimedMessages(systemPrompt, part1Prompt, sampleProse, provider);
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
      `- Bring Chapter ${chapterNumber} to a grounded, resonant close after completing the final beat.${localVoiceLock}`;

    const part2Messages = buildVoicePrimedMessages(systemPrompt, part2Prompt, sampleProse, provider);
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
    userPrompt += `Please rewrite the following chapter based on the rules, length policy, and content discipline above and the summary below.${beatCheckInstruction}\n\nWrite Chapter ${chapterNumber}: "${chapterDef.title}".\n\nChapter Summary: ${chapterDef.summary}\n\nOverall Novel Synopsis: ${synopsis}\n\n--- EXISTING CHAPTER DRAFT TO REWRITE ---\n${existingContent}${localVoiceLock}`;
  } else {
    userPrompt += `Write Chapter ${chapterNumber}: "${chapterDef.title}".\n\nChapter Summary: ${chapterDef.summary}\n\nOverall Novel Synopsis: ${synopsis}.${beatCheckInstruction}`;
    if (hasBeats) {
      if (localVoiceLock) {
        userPrompt += localVoiceLock;
      } else {
        userPrompt += `\n\nEnsure the chapter is well-written, engaging, and flows naturally. Do not include any out-of-character AI pleasantries. Begin the text immediately.`;
      }
    } else if (localVoiceLock) {
      userPrompt += localVoiceLock;
    }
  }

  const messages = buildVoicePrimedMessages(systemPrompt, userPrompt, sampleProse, provider);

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
  sampleProse?: string
) {
  let userPrompt = '';
  const seriesString = buildSeriesContextString(seriesContext);
  if (seriesString) {
    userPrompt += `${seriesString}\n\n`;
  }

  userPrompt += buildGuardrailsBlock(guardrails, 'You MUST strictly adhere to the following rules while rewriting the selected text:');

  if (sampleProse && sampleProse.trim() !== '') {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nYou MUST rewrite the selected text to strictly match the voice, tone, style, pacing, vocabulary, and sentence structures of the following sample prose:\n\n${sampleProse}\n\n---------------------------------------\n\n`;
  }

  if (storySoFar && storySoFar.trim() !== '') {
    userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${storySoFar}\nCRITICAL INSTRUCTION: Do NOT re-introduce these facts, characters, or physical traits as if they are new. The reader already knows these facts.\n\n`;
  }

  userPrompt += `--- OVERALL NOVEL SYNOPSIS ---\n${synopsis}\n\n`;

  if (characters && characters.length > 0) {
    userPrompt += `--- CHARACTER PROFILES ---\n${JSON.stringify(characters, null, 2)}\n\n`;
  }

  if (previousChapters && previousChapters.length > 0) {
    userPrompt += `--- PREVIOUS CHAPTERS CONTEXT ---\n`;
    // For local models, use summaries only so previous chapters don't push the Voice Profile out of context
    const includeFullText = provider !== 'local' && previousChapters.length <= 5;
    if (includeFullText) {
      userPrompt += `Note: Including full text for all ${previousChapters.length} previous chapters.\n\n`;
    } else {
      userPrompt += `Note: Including summaries for ${previousChapters.length} previous chapters to preserve context space.\n\n`;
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
  userPrompt += `As an expert editor, please rewrite the highlighted text according to the instruction, ensuring it flows naturally back into the surrounding chapter text. Return ONLY the revised text that should replace the <selection>. Do not include any pleasantries, markdown blocks, or surrounding context—just the raw replacement string.`;

  if (provider === 'local') {
    userPrompt += buildLocalFinalVoiceLock(sampleProse, guardrails);
  }

  const messages = buildVoicePrimedMessages(systemPrompt, userPrompt, sampleProse, provider);
  const inlineEditTemperature = provider === 'local' ? 0.6 : 0.7;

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
  let userPrompt = '';
  
  // Include Series Bible & Story So Far for Full analysis
  if (toolType === 'full') {
    const seriesString = buildSeriesContextString(seriesContext);
    if (seriesString) userPrompt += `${seriesString}\n\n`;
    if (project.storySoFar) userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${project.storySoFar}\n\n`;
  }

  // Include Anti-Slop (Banned Words) for cliches and AI-isms
  if ((toolType === 'cliches' || toolType === 'aiIsms') && antiSlop) {
    userPrompt += `--- BANNED WORDS & PHRASES (ANTI-SLOP) ---\n${antiSlop}\n\n`;
  }

  // Include Style Reference (Sample Prose) for proseMatch or Full analysis
  if (project.sampleProse && project.sampleProse.trim() !== '') {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nWhen writing replacement prose ("newText"), strictly match the voice, tone, style, pacing, vocabulary, and sentence structures of the following sample prose:\n\n${project.sampleProse}\n\n---------------------------------------\n\n`;
  }

  // Include Character Profiles for characterVoice or Full analysis
  if ((toolType === 'characterVoice' || toolType === 'full') && project.characters && project.characters.length > 0) {
    userPrompt += `--- CHARACTER PROFILES ---\n${JSON.stringify(project.characters, null, 2)}\n\n`;
  }

  userPrompt += `--- MANUSCRIPT ---\n`;
  for (const ch of chapters) {
    userPrompt += `[CHAPTER ${ch.chapterNumber}]\n${ch.content}\n\n`;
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
          toolInstruction = 'Evaluate each character\'s dialogue and interiority against their provided Character Profiles. Check whether speech patterns, vocabulary, personality traits, and core motivations match their defined identities consistently across all chapters.';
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
  sampleProse?: string
): Promise<{ chapterNumber: number; originalText: string; newText: string; explanation: string }[]> {
  let userPrompt = '';
  if (sampleProse && sampleProse.trim() !== '') {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nWhen writing replacement prose ("newText"), strictly match the voice, tone, style, pacing, vocabulary, and sentence structures of the following sample prose:\n\n${sampleProse}\n\n---------------------------------------\n\n`;
  }
  userPrompt += `--- MANUSCRIPT CHAPTERS ---\n`;
  for (const ch of chapters) {
    userPrompt += `[CHAPTER ${ch.chapterNumber}]\n${ch.content}\n\n`;
  }

  userPrompt += `--- EDITORIAL REPORT ---\n${reportMarkdown}\n\n`;
  userPrompt += `--- REQUEST ---\n`;
  userPrompt += `Based on the editorial report above, extract 5 to 12 high-priority, specific line-by-line edits to improve the manuscript text.\n\n`;
  userPrompt += `IMPORTANT: The "originalText" MUST match an exact substring from the manuscript character-for-character so it can be replaced in the editor.\n\n`;
  userPrompt += `Return your response EXACTLY as a JSON array of objects with the following keys:\n`;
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
  let userPrompt = '';
  
  if (toolType === 'full') {
    const seriesString = buildSeriesContextString(seriesContext);
    if (seriesString) userPrompt += `${seriesString}\n\n`;
    if (project.storySoFar) userPrompt += `--- THE STORY SO FAR (ESTABLISHED FACTS) ---\n${project.storySoFar}\n\n`;
  }

  if ((toolType === 'cliches' || toolType === 'aiIsms') && antiSlop) {
    userPrompt += `--- BANNED WORDS & PHRASES (ANTI-SLOP) ---\n${antiSlop}\n\n`;
  }

  if (project.sampleProse && project.sampleProse.trim() !== '') {
    userPrompt += `--- STYLE REFERENCE (SAMPLE PROSE) ---\nWhen writing replacement prose ("newText"), strictly match the voice, tone, style, pacing, vocabulary, and sentence structures of the following sample prose:\n\n${project.sampleProse}\n\n---------------------------------------\n\n`;
  }

  // Include Character Profiles for characterVoice or Full analysis
  if ((toolType === 'characterVoice' || toolType === 'full') && project.characters && project.characters.length > 0) {
    userPrompt += `--- CHARACTER PROFILES ---\n${JSON.stringify(project.characters, null, 2)}\n\n`;
  }

  userPrompt += `--- MANUSCRIPT ---\n`;
  for (const ch of chapters) {
    userPrompt += `[CHAPTER ${ch.chapterNumber}]\n${ch.content}\n\n`;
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
          toolInstruction = 'Identify dialogue, reactions, or mannerisms that sound out of character or fail to match the provided Character Profiles, and provide direct line edit rewrites that sharpen character voice and consistency.';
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
  userPrompt += `IMPORTANT: The "originalText" MUST match an exact substring from the manuscript character-for-character so it can be replaced in the editor.\n\n`;
  userPrompt += `Return your response EXACTLY as a JSON array of objects with the following keys:\n`;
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
      "lie": string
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
