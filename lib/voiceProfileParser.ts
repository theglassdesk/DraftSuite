export type ParsedVoiceProfile = {
  penName?: string;
  genre?: string;
  povType?: string;
  systemPrompt?: string;
  craftRules?: string;
  antiSlop?: string;
  antiPatterns?: string;
  sampleProse?: string;
};

function cleanSectionBody(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/^---+\s*$/gm, '')
    .trim();
}

export function parseVoiceProfileMarkdown(markdown: string): ParsedVoiceProfile {
  const normalized = markdown.replace(/\r\n/g, '\n').trim();
  if (!normalized) return {};

  const result: ParsedVoiceProfile = {};

  // Extract Pen Name from H1 header (e.g. "# Author Voice Profile Document: Polly Monroe")
  const titleMatch = normalized.match(/^#\s+(?:Author\s+)?Voice\s+Profile(?:\s+Document)?:\s*(.+)$/im);
  if (titleMatch?.[1]?.trim()) {
    result.penName = titleMatch[1].trim();
  }

  // Extract Genre from metadata line (e.g. "**Genre:** Small-town romance / Military, cowboy | **Method:** ...")
  const genreMatch = normalized.match(/\*\*Genre:\*\*\s*([^|\n]+)/i) || normalized.match(/^Genre(?:\s+Focus)?:\s*([^|\n]+)/im);
  if (genreMatch?.[1]?.trim()) {
    result.genre = genreMatch[1].trim();
  }

  // Parse all ## level-2 sections
  const sectionRegex = /^##\s+(.+)$/gm;
  const headings: { title: string; start: number; contentStart: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = sectionRegex.exec(normalized)) !== null) {
    headings.push({
      title: match[1].trim(),
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }

  const sections: { title: string; body: string }[] = headings.map((h, idx) => {
    const end = idx + 1 < headings.length ? headings[idx + 1].start : normalized.length;
    return {
      title: h.title,
      body: cleanSectionBody(normalized.slice(h.contentStart, end)),
    };
  });

  const findSection = (pattern: RegExp) => sections.find(s => pattern.test(s.title))?.body || '';

  const voiceIdentity = findSection(/voice\s+identity/i);
  const fullVoiceDna = findSection(/full\s+voice\s+dna/i);
  const hardRules = findSection(/hard\s+rules|always\s+do/i);
  const hardAvoids = findSection(/hard\s+avoids|never\s+do/i);
  const voiceMarkers = findSection(/voice\s+markers/i);
  const calibrationSample = findSection(/calibration\s+sample|sample\s+prose/i);
  const condensedPromptRaw = findSection(/condensed\s+ai\s+system\s+prompt|system\s+prompt\s+block/i);

  // 1. System Prompt: Sections 1 + 2 (Voice Identity + Full Voice DNA), falling back to Section 7 if needed
  const systemParts: string[] = [];
  if (result.penName || result.genre) {
    const metaLines: string[] = [];
    if (result.penName) metaLines.push(`Author Voice Profile: ${result.penName}`);
    if (result.genre) metaLines.push(`Genre: ${result.genre}`);
    systemParts.push(metaLines.join('\n'));
  }
  if (voiceIdentity) {
    systemParts.push(`Voice Identity Statement\n${voiceIdentity}`);
  }
  if (fullVoiceDna) {
    systemParts.push(`Full Voice DNA\n${fullVoiceDna}`);
  }

  if (voiceIdentity || fullVoiceDna) {
    result.systemPrompt = systemParts.join('\n\n').trim();
  } else if (condensedPromptRaw) {
    const codeBlockMatch = condensedPromptRaw.match(/```(?:\w+)?\n([\s\S]*?)```/);
    const extracted = codeBlockMatch ? codeBlockMatch[1].trim() : condensedPromptRaw.replace(/^\*\(.+?\)\*\s*/m, '').trim();
    if (extracted) {
      result.systemPrompt = extracted;
    }
  }

  // 2. Craft Rules: Section 3 (Hard Rules) + Section 5 (Voice Markers)
  const craftParts: string[] = [];
  if (hardRules) {
    craftParts.push(`Hard Rules (Always Do)\n${hardRules}`);
  }
  if (voiceMarkers) {
    craftParts.push(`Voice Markers\n${voiceMarkers}`);
  }
  if (craftParts.length > 0) {
    result.craftRules = craftParts.join('\n\n').trim();
  }

  // 3. Anti-Slop & Anti-Patterns from Section 4 (Hard Avoids)
  if (hardAvoids) {
    const lines = hardAvoids
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);

    const antiSlopLines: string[] = [];
    const antiPatternLines: string[] = [];

    for (const line of lines) {
      if (/banned\s+(?:clich[eé]s|words|phrases)|anti-?slop/i.test(line)) {
        antiSlopLines.push(line);
      } else {
        antiPatternLines.push(line);
      }
    }

    if (antiSlopLines.length > 0) {
      result.antiSlop = antiSlopLines.join('\n').trim();
    }
    if (antiPatternLines.length > 0) {
      result.antiPatterns = antiPatternLines.join('\n').trim();
    }
  }

  // 4. Sample Prose: Section 6 (Approved Voice Calibration Sample)
  if (calibrationSample) {
    result.sampleProse = calibrationSample.trim();
  }

  // 5. Auto-detect POV Type from Narrative Distance / Voice Identity / Hard Rules
  const narrativeDistanceMatch = fullVoiceDna.match(/###?\s*(?:03\.?\s*)?Narrative\s+Distance[\s\S]*?(?=###|$)/i);
  const povSource = [narrativeDistanceMatch?.[0] || '', voiceIdentity, hardRules].join('\n');
  if (/\b(?:deep|close)?\s*first[- ]person\b/i.test(povSource)) {
    result.povType = 'First Person (I/me)';
  } else if (/\bthird[- ]person\s+omniscient\b/i.test(povSource)) {
    result.povType = 'Third Person Omniscient';
  } else if (/\b(?:close|deep|tight)?\s*third[- ]person(?:\s+limited)?\b/i.test(povSource)) {
    result.povType = 'Third Person Limited';
  }

  return result;
}
