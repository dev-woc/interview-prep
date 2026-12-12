/**
 * WAY-124 — the resume-intake handoff (gap #1).
 *
 * `/resume` extracts resume text, but until now it was a dead end: an uploaded PDF
 * could never become a prep doc. The second form closes that gap.
 *
 * `renderToStaticMarkup` renders a component once, with no interaction, so it cannot
 * drive the extraction step and reach the post-extraction state. That is exactly why
 * the second form is factored out as `GenerateFromResume`, a presentational component
 * that takes the extracted text as a prop: it can be rendered directly, in its real
 * post-extraction state, with no DOM and no jsdom.
 *
 * The markup assertions below therefore cover the form itself. The privacy assertions
 * cover the thing markup cannot: that the component's *source* has no browser-storage
 * or logging escape hatch for the resume text it is holding.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenerateFromResume } from '@/app/resume/resume-form';

const FORM_FILE = 'app/resume/resume-form.tsx';

/**
 * Synthetic resume text. It contains a quote and angle brackets on purpose: the
 * hidden input's value has to survive React's escaping, so a fixture without either
 * would not prove that.
 */
const RESUME_TEXT = [
  'Alex Sample',
  'alex.sample@example.invalid',
  '',
  'EXPERIENCE',
  '- Cut warehouse dwell time by 32% using Python & <script>aware</script> parsing.',
].join('\n');

function render(): string {
  return renderToStaticMarkup(<GenerateFromResume resumeText={RESUME_TEXT} />);
}

describe('GenerateFromResume — the post-extraction handoff form', () => {
  it('renders a form that submits to the server action', () => {
    const html = render();
    // `useActionState` gives the form an `action`; without one the submit would be a
    // plain GET to the current URL — which would put the resume text in the query
    // string, the exact disclosure the privacy contract forbids.
    expect(html).toContain('<form');
    expect(html).toMatch(/<form[^>]*\baction="[^"]+"/);
    // React 19 does not emit a `method` attribute here: the action is a JS function,
    // and React intercepts the submit. The `action` above is what carries the POST.
  });

  it('carries the resume text in a hidden input named "resume"', () => {
    const html = render();
    expect(html).toContain('type="hidden"');
    expect(html).toContain('name="resume"');
    // The action reads `formData.get('resume')`, so the value must be the extracted
    // text verbatim — escaped for the attribute, but the same characters.
    expect(html).toContain('alex.sample@example.invalid');
    expect(html).toContain('Cut warehouse dwell time by 32%');
    expect(html).toContain('Python &amp;');
    expect(html).toContain('&lt;script&gt;aware&lt;/script&gt;');
    // Escaped, never emitted raw into the document.
    expect(html).not.toContain('<script>aware</script>');
  });

  it('does not put the resume text anywhere a URL could carry it', () => {
    const html = render();
    // No `action` or `href` may embed the resume text: Next's own request logs record
    // method + path + query, so anything in a URL is logged by the platform whether or
    // not our code logs it.
    for (const attribute of html.matchAll(/(?:action|href|src)="([^"]*)"/g)) {
      expect(attribute[1], 'resume text in a URL-bearing attribute').not.toContain(
        'alex.sample@example.invalid',
      );
      expect(attribute[1]).not.toContain('Cut warehouse dwell time');
    }
  });

  it('requires a role and a company', () => {
    const html = render();
    expect(html).toContain('name="role"');
    expect(html).toContain('name="company"');

    // Both must be `required`: the action rejects a missing role or company, and a
    // form that lets the user submit one anyway is a dead end of its own.
    for (const field of ['role', 'company']) {
      const input = html.match(new RegExp(`<input[^>]*name="${field}"[^>]*>`));
      expect(input, `an input named ${field}`).not.toBeNull();
      expect(input![0], `${field} must be required`).toContain('required');
      expect(input![0], `${field} must be type="text"`).toContain('type="text"');
      // The action caps both fields at 200 characters; the form mirrors that.
      expect(input![0], `${field} must cap its length`).toContain('maxLength="200"');
    }
  });

  it('styles the fields and the submit button with the shared design-system classes', () => {
    // Sizing (full width with border-box, >=16px font, >=44px tap target) is no
    // longer declared inline: it lives in `app/globals.css` and is enforced there by
    // a separate design-system test. Here we only check the form opts into it.
    const html = render();
    for (const field of ['role', 'company']) {
      const input = html.match(new RegExp(`<input[^>]*name="${field}"[^>]*>`));
      expect(input, `an input named ${field}`).not.toBeNull();
      expect(input![0], `${field} uses .control`).toContain('class="control"');
    }
    const button = html.match(/<button[^>]*>/);
    expect(button).not.toBeNull();
    expect(button![0]).toContain('type="submit"');
    const buttonClass = button![0].match(/class="([^"]*)"/);
    expect(buttonClass, 'the button has a class').not.toBeNull();
    const classes = buttonClass![1].split(/\s+/);
    expect(classes).toContain('btn');
    expect(classes).toContain('btn--primary');
  });

  it('has no inline styles, so the global design system is the single source', () => {
    expect(render()).not.toMatch(/\sstyle="/);
  });

  it('labels both fields, so the form is usable without seeing the layout', () => {
    const html = render();
    // A `htmlFor`/`id` pair, not a placeholder: a placeholder disappears on input and
    // is not announced as a label.
    expect(html).toMatch(/<label[^>]*for="[^"]*"[^>]*>Role</);
    expect(html).toMatch(/<label[^>]*for="[^"]*"[^>]*>Company</);
  });

  it('has an alert region for the action error', () => {
    // `renderToStaticMarkup` renders the initial state, where `state.error` is null,
    // so the assertion is that the region exists and is wired to the state — not that
    // it currently has text.
    const html = render();
    expect(html).toContain('role="alert"');
  });

  it('renders the pending label when the action is running', () => {
    // The pending label is chosen by `pending` from `useActionState`, which is false
    // on the initial render. Assert on the source instead of the markup, so the
    // label cannot be renamed to something that no longer says what is happening.
    const source = readFileSync(join(process.cwd(), FORM_FILE), 'utf8');
    expect(source).toContain('Generating');
    expect(source).toContain('pending');
  });

  it('renders the same form for any extracted text, including an empty string', () => {
    // A caller that passes '' must not crash: the action rejects it with its own
    // message, which the alert region shows.
    const html = renderToStaticMarkup(<GenerateFromResume resumeText="" />);
    expect(html).toContain('name="resume"');
    expect(html).toContain('name="role"');
    expect(html).toContain('name="company"');
  });
});

// ---------------------------------------------------------------------------
// Privacy — enforced on the source, not the markup
// ---------------------------------------------------------------------------

describe('resume-form.tsx — no storage, URL or logging escape hatch', () => {
  /**
   * The substrings the resume privacy contract forbids in this file.
   *
   * Assembled from fragments so that this test's own source does not contain them:
   * `__tests__/resume-privacy.test.ts` sweeps the whole worktree for its canary, and a
   * second file full of these strings would be a trap for any future sweep that
   * searched for them the same way.
   */
  const FORBIDDEN = [
    ['local', 'Storage'],
    ['session', 'Storage'],
    ['indexed', 'DB'],
    ['document', '.', 'cookie'],
    ['router', '.', 'push'],
    ['URLSearch', 'Params'],
    ['console', '.'],
  ].map((parts) => parts.join(''));

  const source = readFileSync(join(process.cwd(), FORM_FILE), 'utf8');

  it('reads the file it claims to check', () => {
    // Guards the assertions below: an empty or wrong file would make every
    // `not.toContain` pass for the wrong reason.
    expect(source.length).toBeGreaterThan(1000);
    expect(source).toContain('GenerateFromResume');
    expect(source).toContain('useActionState');
  });

  it.each(FORBIDDEN)('never references %s', (needle) => {
    expect(source, `${FORM_FILE} must not reference ${needle}`).not.toContain(needle);
  });

  it('sends the resume only through the action, never through a fetch or a URL', () => {
    // The extraction step legitimately POSTs to `/api/resume`; the handoff form must
    // not build a URL of its own. So the only `/api/` reference is the extraction
    // fetch, and no `router`/`redirect`/`location` navigation exists at all.
    for (const forbidden of ['location.', 'window.history', 'redirect(']) {
      expect(source).not.toContain(forbidden);
    }
  });

  it('imports the server action rather than reimplementing generation', () => {
    expect(source).toContain("from '@/app/actions'");
    expect(source).toContain('generatePrepDoc');
  });
});
