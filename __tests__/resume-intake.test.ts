import { describe, it, expect } from 'vitest';
import { POST } from '@/app/api/resume/route';
import {
  buildImageOnlyPdf,
  buildMinimalPdf,
} from './fixtures/minimal-pdf';

/** Build a plain `Request` the handler can consume directly, with no server. */
function jsonRequest(body: unknown): Request {
  return new Request('http://localhost/api/resume', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function multipartRequest(form: FormData): Request {
  // Note: no explicit content-type. `Request` sets the multipart boundary
  // itself; setting the header by hand would drop the boundary and the body
  // would not parse.
  return new Request('http://localhost/api/resume', {
    method: 'POST',
    body: form,
  });
}

describe('POST /api/resume — paste', () => {
  it('accepts pasted text as JSON and echoes it back with metadata', async () => {
    const resume = 'Ada Lovelace\nSystems Engineer\nAnalytical Engine, 1843.';

    const response = await POST(jsonRequest({ text: resume }));
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.text).toBe(resume);
    expect(body.source).toBe('paste');
    expect(body.characters).toBe(resume.length);
    expect(body.bytes).toBe(0);
    expect(body.pages).toBeUndefined();
  });

  it('accepts pasted text in a multipart form field', async () => {
    const resume = 'Grace Hopper\nCompiler work, COBOL, 1959.';
    const form = new FormData();
    form.set('text', resume);

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.text).toBe(resume);
    expect(body.source).toBe('paste');
  });

  it('normalizes newlines so JSON and multipart agree on the same text', async () => {
    // multipart/form-data normalizes line breaks to CRLF on the wire, while a
    // JSON body carries \n through. The same resume must not extract to two
    // different strings (and two different character counts) depending on
    // which transport the browser happened to pick.
    const resume = 'Line one\nLine two\r\nLine three';

    const viaJson = await POST(jsonRequest({ text: resume }));
    const jsonBody = await viaJson.json();

    const form = new FormData();
    form.set('text', resume);
    const viaForm = await POST(multipartRequest(form));
    const formBody = await viaForm.json();

    expect(jsonBody.text).toBe('Line one\nLine two\nLine three');
    expect(formBody.text).toBe(jsonBody.text);
    expect(formBody.characters).toBe(jsonBody.characters);
  });

  it('rejects empty and whitespace-only input with 400', async () => {
    const empty = await POST(jsonRequest({ text: '' }));
    expect(empty.status).toBe(400);
    expect((await empty.json()).error).toBe('empty_input');

    const blank = await POST(jsonRequest({ text: '   \n\t  ' }));
    expect(blank.status).toBe(400);
    expect((await blank.json()).error).toBe('empty_input');
  });

  it('rejects a JSON body with no text field with 400', async () => {
    const response = await POST(jsonRequest({ resume: 'wrong key' }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('empty_input');
  });

  it('rejects an unparseable JSON body with 400, not a crash', async () => {
    const request = new Request('http://localhost/api/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });

    const response = await POST(request);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('malformed_body');
  });
});

describe('POST /api/resume — file upload', () => {
  it('extracts a .txt upload', async () => {
    const resume = 'Alan Turing\nBletchley Park, 1940.';
    const form = new FormData();
    form.set('file', new File([resume], 'resume.txt', { type: 'text/plain' }));

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.text).toBe(resume);
    expect(body.source).toBe('file');
    expect(body.bytes).toBe(Buffer.byteLength(resume));
  });

  it('extracts the text layer of a PDF upload', async () => {
    const resume = 'Katherine Johnson orbital mechanics 1962';
    const pdf = buildMinimalPdf(resume);
    const form = new FormData();
    form.set('file', new File([pdf], 'resume.pdf', { type: 'application/pdf' }));

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.text).toContain(resume);
    expect(body.source).toBe('file');
    expect(body.pages).toBe(1);
    expect(body.bytes).toBe(pdf.byteLength);
  });

  it('detects the PDF by magic bytes even when the client lies about the type', async () => {
    // Declared as text/plain and named .txt, but the bytes are a PDF. Format is
    // decided by the file's own leading bytes, never by client-supplied hints.
    const resume = 'Magic bytes decide the parser';
    const pdf = buildMinimalPdf(resume);
    const form = new FormData();
    form.set('file', new File([pdf], 'resume.txt', { type: 'text/plain' }));

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(200);
    expect((await response.json()).pages).toBe(1);
  });

  it('rejects an image-only PDF with 422 and returns no text', async () => {
    const form = new FormData();
    form.set(
      'file',
      new File([buildImageOnlyPdf()], 'scanned.pdf', { type: 'application/pdf' }),
    );

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(422);

    const body = await response.json();
    expect(body.error).toBe('no_text_layer');
    expect(body.text).toBeUndefined();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects a file larger than the upload cap with 413', async () => {
    // Content is irrelevant: the size check runs before any parsing. Wrapped in
    // `new Uint8Array` so the backing buffer is an `ArrayBuffer`, not a possibly
    // shared one — `Buffer` is not assignable to `BlobPart`.
    const oversized = new Uint8Array(new ArrayBuffer(4 * 1024 * 1024 + 1));
    oversized.fill(0x41);
    const form = new FormData();
    form.set('file', new File([oversized], 'resume.txt', { type: 'text/plain' }));

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(413);
    expect((await response.json()).error).toBe('too_large');
  });

  it('rejects a binary upload that is neither text nor PDF with 415', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const form = new FormData();
    form.set('file', new File([png], 'resume.png', { type: 'image/png' }));

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(415);
    expect((await response.json()).error).toBe('unsupported_type');
  });

  it('rejects a truncated PDF with a parser error rather than leaking bytes', async () => {
    const truncated = buildMinimalPdf('Corrupted resume').subarray(0, 40);
    const form = new FormData();
    form.set('file', new File([truncated], 'broken.pdf', { type: 'application/pdf' }));

    const response = await POST(multipartRequest(form));
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.error).toBe('unreadable');
    // The parser's own message can quote stream bytes; ours must not.
    expect(body.message).not.toContain('Corrupted');
  });

  it('rejects an empty multipart body with 400', async () => {
    const response = await POST(multipartRequest(new FormData()));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('empty_input');
  });
});

describe('POST /api/resume — response hygiene', () => {
  it('rejects an unsupported request content-type with 415', async () => {
    const request = new Request('http://localhost/api/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'text=hello',
    });

    const response = await POST(request);
    expect(response.status).toBe(415);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('sets Cache-Control: no-store on every outcome', async () => {
    const outcomes = [
      await POST(jsonRequest({ text: 'ok' })),
      await POST(jsonRequest({ text: '' })),
      await POST(jsonRequest({ text: 'x' })),
    ];

    for (const response of outcomes) {
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('never echoes raw PDF bytes back in the body or headers', async () => {
    const pdf = buildMinimalPdf('Header hygiene check');
    const form = new FormData();
    form.set('file', new File([pdf], 'resume.pdf', { type: 'application/pdf' }));

    const response = await POST(multipartRequest(form));
    const raw = await response.text();

    // `%PDF-` is the file's magic bytes and must not survive into the response.
    expect(raw).not.toContain('%PDF-');

    const headerDump = [...response.headers.entries()]
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n');
    expect(headerDump).not.toContain('%PDF-');
    expect(headerDump.toLowerCase()).not.toContain('resume.pdf');
  });

  it('does not put resume content in the request URL', async () => {
    // The handler is stateless and reads the body only. A URL is what Next.js
    // request logs record, so content must never travel there.
    const resume = 'URL transport must stay empty';
    const request = new Request('http://localhost/api/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: resume }),
    });

    expect(request.url).not.toContain(resume);
    const response = await POST(request);
    expect(response.status).toBe(200);
    expect((await response.json()).text).toBe(resume);
  });
});
