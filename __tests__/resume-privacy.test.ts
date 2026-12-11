import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { POST } from '@/app/api/resume/route';
import { buildMinimalPdf } from './fixtures/minimal-pdf';

/**
 * The canary test: proves resume content does not leak, anywhere.
 *
 * Four independent checks, because they fail in different ways:
 *
 * 1. A `console` spy — catches the app actively logging resume text.
 * 2. A whole-worktree disk sweep — catches untracked files that `git grep`
 *    cannot see, i.e. the app writing resume text to a file.
 * 3. A file-set snapshot around the request — catches the intake path creating
 *    or deleting anything at all, even a file that does not contain the marker.
 * 4. `git grep` over the worktree and over `HEAD`, plus `git log -S` — catches
 *    content that reached git history.
 *
 * The marker is assembled from fragments rather than written as a literal, so
 * that the string being searched for never appears in this test's own source.
 * Otherwise the worktree sweep would find this file and fail on every run.
 *
 * PRD section "Risks" → "Resume leakage": any bug that logs, caches, or commits
 * raw resume text is a privacy problem for the candidate.
 */

const CANARY = ['RESUME', 'CANARY', '7f3a9c1e'].join('_');

/**
 * Directories skipped by the disk sweep and by the snapshot.
 *
 * The first five are build output, dependencies, VCS internals, and tool
 * output — none is project source. `.agent-engineer` is the harness's own
 * scratch state: it is gitignored, it is not part of the delivered project, and
 * it contains a verbatim transcript of the task description, so it holds the
 * marker by construction before any code runs. Sweeping it would make this test
 * fail for reasons that have nothing to do with the app.
 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  '.git',
  'coverage',
  'graphify-out',
  '.agent-engineer',
]);

/** Walk the worktree, yielding every file path not under a skipped directory. */
function walkFiles(root: string): string[] {
  const found: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile()) {
        found.push(full);
      }
    }
  };
  visit(root);
  return found;
}

/** Relative, forward-slash paths — stable across platforms for comparison. */
function snapshot(root: string): string[] {
  return walkFiles(root)
    .map((file) => relative(root, file).split(sep).join('/'))
    .sort();
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return '[unserializable]';
  }
}

function jsonRequest(body: unknown): Request {
  return new Request('http://localhost/api/resume', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function multipartRequest(form: FormData): Request {
  return new Request('http://localhost/api/resume', { method: 'POST', body: form });
}

const root = process.cwd();

const gitProbe = spawnSync('git', ['--version'], { encoding: 'utf8' });
const gitAvailable = !gitProbe.error && gitProbe.status === 0;
const headProbe = gitAvailable
  ? spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' })
  : null;
const hasHead = Boolean(headProbe && headProbe.status === 0);

const itGit = gitAvailable ? it : it.skip;

describe('resume privacy — the canary never escapes', () => {
  it('has a worktree root containing package.json', () => {
    // Guards the sweep below: if `process.cwd()` were not the repo root, the
    // walk would silently scan the wrong tree and pass for the wrong reason.
    expect(existsSync(join(root, 'package.json'))).toBe(true);
  });

  it('never logs resume content through any console method', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const captured: string[] = [];

    for (const method of methods) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        captured.push(args.map(safeStringify).join(' '));
      });
    }

    try {
      // Plain-text paste.
      const viaJson = await POST(jsonRequest({ text: `${CANARY} pasted resume body` }));
      expect(viaJson.status).toBe(200);

      // Multipart text field.
      const textForm = new FormData();
      textForm.set('text', `${CANARY} multipart resume body`);
      expect((await POST(multipartRequest(textForm))).status).toBe(200);

      // Multipart .txt upload.
      const txtForm = new FormData();
      txtForm.set(
        'file',
        new File([`${CANARY} uploaded txt resume`], 'resume.txt', { type: 'text/plain' }),
      );
      expect((await POST(multipartRequest(txtForm))).status).toBe(200);

      // Multipart .pdf upload — exercises the PDF parser's own logging surface.
      const pdfForm = new FormData();
      pdfForm.set(
        'file',
        new File([buildMinimalPdf(CANARY)], 'resume.pdf', { type: 'application/pdf' }),
      );
      expect((await POST(multipartRequest(pdfForm))).status).toBe(200);
    } finally {
      vi.restoreAllMocks();
    }

    expect(captured.join('\n')).not.toContain(CANARY);
  });

  it('writes nothing to disk while handling a request', async () => {
    const before = snapshot(root);

    await POST(jsonRequest({ text: `${CANARY} no-write check` }));

    const pdfForm = new FormData();
    pdfForm.set(
      'file',
      new File([buildMinimalPdf(CANARY)], 'resume.pdf', { type: 'application/pdf' }),
    );
    await POST(multipartRequest(pdfForm));

    expect(snapshot(root)).toEqual(before);
  });

  it('leaves the canary in no file anywhere in the worktree', () => {
    const offenders: string[] = [];

    for (const file of walkFiles(root)) {
      let contents: string;
      try {
        // `statSync` first so an unreadable special file is skipped rather than
        // crashing the sweep.
        if (!statSync(file).isFile()) continue;
        contents = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      if (contents.includes(CANARY)) {
        offenders.push(relative(root, file));
      }
    }

    expect(offenders).toEqual([]);
  });

  itGit('leaves the canary in no tracked file and in no commit', () => {
    // `git grep --quiet` exits 1 when nothing matches, which is the pass case.
    const worktreeGrep = spawnSync('git', ['grep', '--quiet', CANARY], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(worktreeGrep.status).toBe(1);

    if (hasHead) {
      const headGrep = spawnSync('git', ['grep', '--quiet', CANARY, 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      });
      expect(headGrep.status).toBe(1);

      // `-S` reports commits that change how often the string occurs. It exits 0
      // with empty output when the string never existed, so assert on output.
      const history = spawnSync('git', ['log', '--all', '--oneline', `-S${CANARY}`], {
        cwd: root,
        encoding: 'utf8',
      });
      if (history.status === 0) {
        expect((history.stdout ?? '').trim()).toBe('');
      }
    }
  });

  it('keeps resume content out of browser storage in the resume UI', () => {
    // Read the files directly rather than via `git grep`: these files are new
    // and untracked, and `git grep` only searches tracked files, so it would
    // pass vacuously.
    const uiFiles = ['app/resume/page.tsx', 'app/resume/resume-form.tsx'];

    for (const file of uiFiles) {
      const full = join(root, file);
      expect(existsSync(full), `${file} should exist`).toBe(true);

      const contents = readFileSync(full, 'utf8');
      expect(contents, `${file} must not use localStorage`).not.toContain('localStorage');
      expect(contents, `${file} must not use sessionStorage`).not.toContain('sessionStorage');
      expect(contents, `${file} must not use indexedDB`).not.toContain('indexedDB');
    }
  });
});
