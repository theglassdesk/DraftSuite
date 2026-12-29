/**
 * Zero-dependency .docx (OOXML) text extractor.
 * Reads ZIP entries (STORE and DEFLATE via native DecompressionStream)
 * and extracts word/document.xml with heading levels preserved as Markdown headings.
 */

const textDecoder = new TextDecoder('utf-8');

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This environment does not support reading compressed .docx files. Please save as .md or .txt instead.');
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  writer.write(safeCopy);
  writer.close();

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

async function extractZipEntryText(bytes: Uint8Array, targetPath: string): Promise<string | null> {
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset === -1) {
    throw new Error('Invalid .docx file (not a valid ZIP archive).');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const centralDirEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  let cursor = centralDirOffset;
  for (let i = 0; i < centralDirEntries; i++) {
    if (cursor + 46 > bytes.length) break;
    const sig = view.getUint32(cursor, true);
    if (sig !== 0x02014b50) break;

    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const entryName = textDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (entryName !== targetPath) continue;

    if (localHeaderOffset + 30 > bytes.length) {
      throw new Error('Corrupt .docx archive header.');
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const entryData = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      return textDecoder.decode(entryData);
    }
    if (compressionMethod === 8) {
      const inflated = await inflateRaw(entryData);
      return textDecoder.decode(inflated);
    }
    throw new Error(`Unsupported .docx compression method (${compressionMethod}).`);
  }

  return null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function wordDocumentXmlToMarkdown(xml: string): string {
  const paragraphs: string[] = [];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const pInner = pMatch[1];

    // Detect Word heading styles (Title, Heading1, Heading2, Heading3, etc.)
    const styleMatch = pInner.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i);
    const styleName = styleMatch ? styleMatch[1].toLowerCase() : '';

    // Replace line breaks and tabs before extracting <w:t> runs
    const normalized = pInner
      .replace(/<w:br\b[^>]*\/>/g, '<w:t>\n</w:t>')
      .replace(/<w:tab\b[^>]*\/>/g, '<w:t>    </w:t>');

    const textParts: string[] = [];
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(normalized)) !== null) {
      textParts.push(decodeXmlEntities(tMatch[1]));
    }

    const lineText = textParts.join('').trim();
    if (!lineText) continue;

    if (styleName === 'title' || styleName === 'heading1' || styleName === 'heading 1') {
      paragraphs.push(`# ${lineText}`);
    } else if (styleName === 'heading2' || styleName === 'heading 2') {
      paragraphs.push(`## ${lineText}`);
    } else if (styleName === 'heading3' || styleName === 'heading 3') {
      paragraphs.push(`### ${lineText}`);
    } else {
      paragraphs.push(lineText);
    }
  }

  return paragraphs.join('\n\n');
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function extractTextFromDocxBytes(bytes: Uint8Array): Promise<string> {
  const documentXml = await extractZipEntryText(bytes, 'word/document.xml');
  if (!documentXml) {
    throw new Error('Could not find word/document.xml inside this .docx file.');
  }
  return wordDocumentXmlToMarkdown(documentXml);
}

export async function extractTextFromDocxBuffer(buffer: ArrayBuffer): Promise<string> {
  return extractTextFromDocxBytes(new Uint8Array(buffer));
}
