export type ParsedChapter = {
  id: string;
  chapterNumber: number;
  title: string;
  content: string;
  wordCount: number;
};

export type ParsedManuscript = {
  bookTitle: string;
  chapters: ParsedChapter[];
  totalWordCount: number;
};

/**
 * Clean up title string extracted from ## header
 */
function parseChapterHeader(headerText: string, defaultNum: number): { chapterNumber: number; title: string } {
  const cleanHeader = headerText.trim();
  
  // Try to match patterns like "Chapter 1: The Beginning" or "Chapter 1 - The Beginning" or "Chapter 1. The Beginning"
  const chapColonMatch = cleanHeader.match(/^(?:chapter|chap\.?)\s*(\d+)\s*[:\-\.]?\s*(.*)$/i);
  if (chapColonMatch) {
    const chapNum = parseInt(chapColonMatch[1], 10);
    const subTitle = chapColonMatch[2].trim();
    return {
      chapterNumber: isNaN(chapNum) ? defaultNum : chapNum,
      title: subTitle || `Chapter ${chapNum}`
    };
  }

  // Try to match "1. The Beginning" or "1 - The Beginning"
  const numPrefixMatch = cleanHeader.match(/^(\d+)[\.\-:\s]+\s*(.*)$/);
  if (numPrefixMatch) {
    const chapNum = parseInt(numPrefixMatch[1], 10);
    const subTitle = numPrefixMatch[2].trim();
    return {
      chapterNumber: isNaN(chapNum) ? defaultNum : chapNum,
      title: subTitle || `Chapter ${chapNum}`
    };
  }

  // Fallback: use default sequential chapter number and full header string as title
  return {
    chapterNumber: defaultNum,
    title: cleanHeader || `Chapter ${defaultNum}`
  };
}

/**
 * Parses markdown manuscript content into chapters split by ## headings.
 */
export function parseManuscript(mdContent: string, filename?: string): ParsedManuscript {
  const lines = mdContent.split(/\r?\n/);
  let bookTitle = '';
  
  // Try finding # Title before any ## chapter header
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('# ')) {
      bookTitle = trimmed.substring(2).trim();
      break;
    }
    if (trimmed.startsWith('## ')) {
      // Reached chapter headers without finding level 1 title
      break;
    }
  }

  // Fallback book title if not found in # heading
  if (!bookTitle && filename) {
    bookTitle = filename.replace(/\.(md|markdown|txt)$/i, '').trim();
  }
  if (!bookTitle) {
    bookTitle = 'Imported Manuscript';
  }

  // Split content by ## headings
  // We match lines starting with ## 
  const chapters: ParsedChapter[] = [];
  let currentHeader = '';
  let currentLines: string[] = [];
  let sequentialIndex = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('## ')) {
      // Save previous chapter if there was one
      if (currentHeader) {
        const rawContent = currentLines.join('\n').trim();
        const { chapterNumber, title } = parseChapterHeader(currentHeader, sequentialIndex);
        const wordCount = rawContent ? rawContent.split(/\s+/).filter(Boolean).length : 0;
        
        chapters.push({
          id: crypto.randomUUID(),
          chapterNumber,
          title,
          content: rawContent,
          wordCount
        });
        sequentialIndex++;
      }

      currentHeader = trimmed.substring(3).trim();
      currentLines = [];
    } else if (currentHeader) {
      currentLines.push(line);
    }
  }

  // Save the last chapter
  if (currentHeader) {
    const rawContent = currentLines.join('\n').trim();
    const { chapterNumber, title } = parseChapterHeader(currentHeader, sequentialIndex);
    const wordCount = rawContent ? rawContent.split(/\s+/).filter(Boolean).length : 0;
    
    chapters.push({
      id: crypto.randomUUID(),
      chapterNumber,
      title,
      content: rawContent,
      wordCount
    });
  }

  // Sort chapters by chapter number
  chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);

  // If chapter numbers were duplicated, normalize sequential numbering
  const uniqueNumbers = new Set(chapters.map(c => c.chapterNumber));
  if (uniqueNumbers.size !== chapters.length) {
    chapters.forEach((c, idx) => {
      c.chapterNumber = idx + 1;
    });
  }

  const totalWordCount = chapters.reduce((sum, c) => sum + c.wordCount, 0);

  return {
    bookTitle,
    chapters,
    totalWordCount
  };
}
