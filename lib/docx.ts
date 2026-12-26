import { parseInlineMarkdown } from './richMarkdown';

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type DocxBlock =
  | { type: 'title'; text: string }
  | { type: 'h1'; text: string; pageBreakBefore?: boolean }
  | { type: 'h2'; text: string; pageBreakBefore?: boolean }
  | { type: 'h3'; text: string }
  | { type: 'meta'; items: Array<{ label: string; value: string }> }
  | { type: 'paragraph'; text: string; indent?: boolean; label?: string; muted?: boolean; parseMarkdown?: boolean }
  | { type: 'bullet'; text: string; label?: string };

const textEncoder = new TextEncoder();

function sanitizeXmlText(text: string): string {
  // Strip XML 1.0 illegal control characters while keeping \t, \n, \r
  return text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTextRuns(text: string, opts?: { bold?: boolean; italic?: boolean; color?: string; sizeHalfPt?: number }): string {
  const rPrParts: string[] = [];
  if (opts?.bold) rPrParts.push('<w:b/>');
  if (opts?.italic) rPrParts.push('<w:i/>');
  if (opts?.color) rPrParts.push(`<w:color w:val="${opts.color}"/>`);
  if (opts?.sizeHalfPt) {
    rPrParts.push(`<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>`);
  }
  const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';

  const lines = text.split(/\r?\n/);
  const parts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      parts.push(`<w:r>${rPr}<w:br/></w:r>`);
    }
    if (lines[i].length > 0) {
      parts.push(`<w:r>${rPr}<w:t xml:space="preserve">${sanitizeXmlText(lines[i])}</w:t></w:r>`);
    }
  }
  return parts.join('');
}

function buildMarkdownTextRuns(text: string, baseOpts?: { color?: string; sizeHalfPt?: number }): string {
  const lines = text.split(/\r?\n/);
  const parts: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      parts.push('<w:r><w:br/></w:r>');
    }
    if (lines[i].length > 0) {
      const segments = parseInlineMarkdown(lines[i]);
      for (const seg of segments) {
        parts.push(
          buildTextRuns(seg.text, {
            bold: seg.bold,
            italic: seg.italic,
            color: baseOpts?.color,
            sizeHalfPt: baseOpts?.sizeHalfPt,
          })
        );
      }
    }
  }
  return parts.join('');
}

function renderBlockXml(block: DocxBlock): string {
  switch (block.type) {
    case 'title':
      return (
        `<w:p>` +
        `<w:pPr><w:pStyle w:val="Title"/><w:jc w:val="center"/><w:spacing w:before="480" w:after="360"/></w:pPr>` +
        buildTextRuns(block.text, { bold: true, sizeHalfPt: 48 }) +
        `</w:p>`
      );

    case 'h1': {
      const pb = block.pageBreakBefore ? '<w:pageBreakBefore/>' : '';
      return (
        `<w:p>` +
        `<w:pPr><w:pStyle w:val="Heading1"/>${pb}<w:spacing w:before="360" w:after="200"/></w:pPr>` +
        buildTextRuns(block.text, { bold: true, sizeHalfPt: 32 }) +
        `</w:p>`
      );
    }

    case 'h2': {
      const pb = block.pageBreakBefore ? '<w:pageBreakBefore/>' : '';
      return (
        `<w:p>` +
        `<w:pPr><w:pStyle w:val="Heading2"/>${pb}<w:spacing w:before="320" w:after="140"/>` +
        `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr></w:pPr>` +
        buildTextRuns(block.text, { bold: true, sizeHalfPt: 28, color: '1E293B' }) +
        `</w:p>`
      );
    }

    case 'h3':
      return (
        `<w:p>` +
        `<w:pPr><w:pStyle w:val="Heading3"/><w:spacing w:before="220" w:after="100"/></w:pPr>` +
        buildTextRuns(block.text, { bold: true, sizeHalfPt: 24, color: '334155' }) +
        `</w:p>`
      );

    case 'meta': {
      const runs = block.items
        .map((item, idx) => {
          const sep = idx > 0 ? buildTextRuns('   |   ', { color: '94A3B8', sizeHalfPt: 20 }) : '';
          return (
            sep +
            buildTextRuns(`${item.label}: `, { bold: true, color: '475569', sizeHalfPt: 20 }) +
            buildTextRuns(item.value, { color: '475569', sizeHalfPt: 20 })
          );
        })
        .join('');
      return `<w:p><w:pPr><w:spacing w:after="240"/></w:pPr>${runs}</w:p>`;
    }

    case 'paragraph': {
      const ind = block.indent ? '<w:ind w:firstLine="360"/>' : '';
      const color = block.muted ? '475569' : undefined;
      const sizeHalfPt = block.muted ? 20 : undefined;
      const labelRuns = block.label
        ? buildTextRuns(`${block.label}: `, { bold: true, color, sizeHalfPt })
        : '';
      const contentRuns = block.parseMarkdown
        ? buildMarkdownTextRuns(block.text, { color, sizeHalfPt })
        : buildTextRuns(block.text, { color, sizeHalfPt });
      return (
        `<w:p>` +
        `<w:pPr>${ind}<w:spacing w:after="160" w:line="320" w:lineRule="auto"/></w:pPr>` +
        labelRuns +
        contentRuns +
        `</w:p>`
      );
    }

    case 'bullet': {
      const labelRuns = block.label ? buildTextRuns(`${block.label}: `, { bold: true }) : '';
      return (
        `<w:p>` +
        `<w:pPr><w:ind w:left="420" w:hanging="200"/><w:spacing w:after="100" w:line="300" w:lineRule="auto"/></w:pPr>` +
        buildTextRuns('•  ', { bold: true, color: '475569' }) +
        labelRuns +
        buildTextRuns(block.text) +
        `</w:p>`
      );
    }
  }
}

export function splitParagraphBlocks(
  text: string,
  options?: { indent?: boolean; parseMarkdown?: boolean }
): DocxBlock[] {
  return (text || '')
    .split(/\r?\n\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({
      type: 'paragraph' as const,
      text: p,
      indent: options?.indent,
      parseMarkdown: options?.parseMarkdown,
    }));
}

function buildDocumentXml(blocks: DocxBlock[]): string {
  const bodyXml = blocks.map(renderBlockXml).join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n` +
    `<w:body>\n` +
    `${bodyXml}\n` +
    `<w:sectPr>` +
    `<w:pgSz w:w="12240" w:h="15840"/>` +
    `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>` +
    `</w:sectPr>\n` +
    `</w:body>\n` +
    `</w:document>`
  );
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOCUMENT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>
        <w:color w:val="111111"/>
        <w:sz w:val="24"/>
        <w:szCs w:val="24"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="160" w:line="320" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>
  </w:style>
</w:styles>`;

// Standard IEEE 802.3 CRC-32 table for ZIP archive entries
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipStore(entries: Array<{ name: string; content: string }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.name);
    const dataBytes = textEncoder.encode(entry.content);
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true);         // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true);     // General purpose bit flag (UTF-8)
    lv.setUint16(8, 0, true);          // Compression method: 0 (STORE)
    lv.setUint16(10, 0, true);         // Mod time
    lv.setUint16(12, 0x5421, true);    // Mod date
    lv.setUint32(14, checksum, true);  // CRC-32
    lv.setUint32(18, size, true);      // Compressed size
    lv.setUint32(22, size, true);      // Uncompressed size
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);         // Extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central file header signature
    cv.setUint16(4, 20, true);         // Version made by
    cv.setUint16(6, 20, true);         // Version needed to extract
    cv.setUint16(8, 0x0800, true);     // General purpose bit flag (UTF-8)
    cv.setUint16(10, 0, true);         // Compression method: 0 (STORE)
    cv.setUint16(12, 0, true);         // Mod time
    cv.setUint16(14, 0x5421, true);    // Mod date
    cv.setUint32(16, checksum, true);  // CRC-32
    cv.setUint32(20, size, true);      // Compressed size
    cv.setUint32(24, size, true);      // Uncompressed size
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);         // Extra field length
    cv.setUint16(32, 0, true);         // File comment length
    cv.setUint16(34, 0, true);         // Disk number start
    cv.setUint16(36, 0, true);         // Internal file attributes
    cv.setUint32(38, 0, true);         // External file attributes
    cv.setUint32(42, offset, true);    // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralDirSize = centralParts.reduce((sum, p) => sum + p.length, 0);

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);          // EOCD signature
  ev.setUint16(4, 0, true);                   // Disk number
  ev.setUint16(6, 0, true);                   // Central dir start disk
  ev.setUint16(8, entries.length, true);      // Entries on this disk
  ev.setUint16(10, entries.length, true);     // Total entries
  ev.setUint32(12, centralDirSize, true);     // Size of central directory
  ev.setUint32(16, offset, true);             // Offset of central directory
  ev.setUint16(20, 0, true);                  // Comment length

  const totalSize = offset + centralDirSize + eocd.length;
  const result = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  result.set(eocd, cursor);
  return result;
}

export function buildDocxBytes(blocks: DocxBlock[]): Uint8Array {
  const documentXml = buildDocumentXml(blocks);
  return createZipStore([
    { name: '[Content_Types].xml', content: CONTENT_TYPES_XML },
    { name: '_rels/.rels', content: ROOT_RELS_XML },
    { name: 'word/_rels/document.xml.rels', content: DOCUMENT_RELS_XML },
    { name: 'word/styles.xml', content: STYLES_XML },
    { name: 'word/document.xml', content: documentXml },
  ]);
}

export function buildDocxBlob(blocks: DocxBlock[]): Blob {
  const bytes = buildDocxBytes(blocks);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: DOCX_MIME_TYPE });
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}
