/**
 * Builds a minimal, valid single-page PDF containing a text layer.
 *
 * This exists so the resume-intake tests can prove the PDF path really works
 * without committing a binary fixture — the PRD forbids putting real resume
 * files in the repo, and a committed `.pdf` is indistinguishable from one. The
 * text is a parameter, so no marker string is baked into this file.
 *
 * It is a `.ts` file rather than a `.test.ts` on purpose: Vitest's include
 * pattern is `**\/*.test.{ts,tsx}`, so a `.test.ts` here would be collected as
 * a suite with no tests in it.
 *
 * Everything is hand-rolled: no PDF library, and no hand-waving of the byte
 * offsets, because an xref table with wrong offsets is exactly the kind of
 * "invalid PDF" that PDF.js silently rejects.
 *
 * The fixture provides only WinAnsi (Latin-1 range) text; characters outside
 * that range are replaced so the emitted `/Length` and stream stay consistent.
 */

/** Encode a string so `byteLength` matches what is written to the stream. */
function toLatin1(text: string): Buffer {
  const safe = text.replace(/[^\x20-\x7e\n\r\t]/g, '?');
  return Buffer.from(safe, 'latin1');
}

function escapePdfString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Build a one-page PDF whose single content stream draws `text` with `Tj`.
 *
 * Returns `Uint8Array<ArrayBuffer>` rather than `Buffer` on purpose: under
 * TypeScript 5.9 with Node 24 types, `Buffer` is `Buffer<ArrayBufferLike>`,
 * whose `ArrayBufferLike` may be a `SharedArrayBuffer` — which is not a valid
 * `BlobPart`, so `new File([...])` rejects it. An explicitly
 * `ArrayBuffer`-backed view is accepted directly.
 *
 * @param text Text of the page's only text run. ASCII/Latin-1 only.
 * @returns The PDF file bytes, with a correct xref table and trailer.
 */
export function buildMinimalPdf(text: string): Uint8Array<ArrayBuffer> {
  const stream = Buffer.concat([
    Buffer.from('BT /F1 24 Tf 72 700 Td ('),
    toLatin1(escapePdfString(text)),
    Buffer.from(') Tj ET\n'),
  ]);

  const objects: Buffer[] = [
    // 1: Catalog
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    // 2: Pages
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    // 3: Page (MediaBox is the US Letter default, 612x792 points)
    Buffer.from(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
        '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    ),
    // 4: Content stream. /Length must be the byte length of the stream body.
    Buffer.concat([
      Buffer.from(`<< /Length ${stream.byteLength} >>\nstream\n`),
      stream,
      Buffer.from('endstream'),
    ]),
    // 5: Font
    Buffer.from(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ' +
        '/Encoding /WinAnsiEncoding >>',
    ),
  ];

  const header = Buffer.from('%PDF-1.4\n');
  const chunks: Buffer[] = [header];
  let offset = header.byteLength;
  const offsets: number[] = [];

  objects.forEach((body, index) => {
    const object = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      body,
      Buffer.from('\nendobj\n'),
    ]);
    offsets.push(offset);
    chunks.push(object);
    offset += object.byteLength;
  });

  // xref entries are fixed-width: exactly 20 bytes each ("nnnnnnnnnn ggggg n \n").
  const xrefLines = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((value) => `${String(value).padStart(10, '0')} 00000 n `),
  ];
  const xref = Buffer.from(`${xrefLines.join('\n')}\n`);
  const startxref = offset;

  chunks.push(xref);
  chunks.push(
    Buffer.from(
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
        `startxref\n${startxref}\n%%EOF\n`,
    ),
  );

  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * Build a one-page PDF with **no** text layer — a scanned/image-only resume,
 * which must be rejected with 422 rather than accepted as empty text.
 */
export function buildImageOnlyPdf(): Uint8Array<ArrayBuffer> {
  // An empty content stream: a real page with nothing painted on it. This
  // exercises "PDF parses fine, but there is no text to extract", which is the
  // distinguishing case from "this file is not a PDF at all".
  return buildMinimalPdf('');
}
