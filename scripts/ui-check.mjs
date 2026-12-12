#!/usr/bin/env node
/**
 * Headless UI check for the design system (WAY-180).
 *
 * `__tests__/design-system.test.ts` proves the right CSS rules exist. This proves
 * they win in a real layout engine: a rule the cascade overrides, or an inline
 * style left on a page, would pass the text test and still fail here.
 *
 * ## What it checks
 *
 * For `/` and `/resume`, at 375px and 1440px wide:
 *
 *   1. Every visible `input:not([type=hidden])`, `textarea` and `button` has a
 *      computed font-size >= 16px (iOS Safari zooms on focus below that), the
 *      same computed font-family as <body>, and a bounding height >= 44px.
 *   2. No horizontal scroll: `document.documentElement.scrollWidth <= innerWidth`.
 *   3. Zero console errors (and zero uncaught page errors).
 *   4. `document.title` is non-empty and not "interview-prep"; and the titles of
 *      `/` and `/resume` differ.
 *   5. The h1 is not "interview-prep".
 *   6. Tabbing to each control (and every link) gives it a computed
 *      `outline-style` other than `none`, i.e. a visible focus ring.
 *
 * For the optional `[docPath]` (e.g. `/doc/<token>`), at both widths: checks 2
 * and 3 only.
 *
 * Screenshots of every page at every width go to a temp dir outside the repo.
 *
 * ## Usage
 *
 *   node scripts/ui-check.mjs <baseUrl> [docPath] [--out <dir>]
 *   node scripts/ui-check.mjs http://localhost:3100
 *   node scripts/ui-check.mjs http://localhost:3100 /doc/6aa5745b-252f-445c-a401-605f3b94d72f
 *
 * Exit 0 only if everything passed; 1 on any failure; 2 if Playwright is missing.
 *
 * ## Headless only, and Playwright is NOT a dependency
 *
 * `headless: true` is hardcoded at the single launch site and no flag can change
 * it. No `page.pause()`, no `xdg-open`/`open`, no `show-report`. Playwright is
 * resolved at run time exactly as `scripts/mobile-check.mjs` does it (local
 * `node_modules`, then the npx cache, then global roots) and must not be added to
 * `package.json`. See docs/ui-check.md.
 */

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const VIEWPORTS = [
  { width: 375, height: 812, label: '375x812' },
  { width: 1440, height: 900, label: '1440x900' },
];

/** iOS Safari zooms on focus below this. */
const MIN_FONT_PX = 16;
/** Tap-target floor (WCAG 2.5.5 / Apple HIG). */
const MIN_HEIGHT_PX = 44;
/** The repo slug that must never be user-facing. */
const SLUG = 'interview-prep';
/** Upper bound on Tab presses per page, so a focus trap cannot hang the run. */
const MAX_TABS = 60;

/**
 * Same resolution order as scripts/mobile-check.mjs, with one addition: there
 * can be several copies (one per npx cache entry), and only the copy whose
 * version matches the downloaded browser can launch it. So every copy is
 * collected and the first whose `chromium.executablePath()` exists on disk wins;
 * if none has its browser, the first copy is returned and launch reports why.
 */
function resolvePlaywright() {
  const candidates = [...findPlaywrightCopies()];
  for (const pw of candidates) {
    try {
      if (existsSync(pw.chromium.executablePath())) return pw;
    } catch {
      // executablePath() can throw for an unsupported platform; try the next.
    }
  }
  return candidates[0] ?? null;
}

function* findPlaywrightCopies() {
  const require = createRequire(import.meta.url);
  try {
    yield require('playwright');
  } catch {
    // Not resolvable from here; fall through to the npx cache.
  }
  const roots = [];
  const npxRoot = join(homedir(), '.npm/_npx');
  if (existsSync(npxRoot)) {
    for (const entry of readdirSync(npxRoot)) {
      roots.push(join(npxRoot, entry, 'node_modules'));
    }
  }
  roots.push('/usr/lib/node_modules', '/usr/local/lib/node_modules');
  for (const root of roots) {
    if (!existsSync(join(root, 'playwright', 'package.json'))) continue;
    let pw = null;
    try {
      pw = createRequire(join(root, 'noop.js'))('playwright');
    } catch {
      // Keep looking.
    }
    if (pw) yield pw;
  }
}

const USAGE = `Usage: node scripts/ui-check.mjs <baseUrl> [docPath] [--out <dir>]

  <baseUrl>   e.g. http://localhost:3100
  [docPath]   optional, e.g. /doc/6aa5745b-252f-445c-a401-605f3b94d72f
              (overflow + console checks only)
  --out       screenshot directory (default: $TMPDIR/interview-prep-ui-check)`;

function parseArgs(argv) {
  const positional = [];
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') {
      out = argv[++i];
      if (!out) throw new Error('--out needs a directory');
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      return { help: true };
    } else {
      positional.push(argv[i]);
    }
  }
  if (positional.length < 1) return { help: true };
  const [baseUrl, docPath] = positional;
  return {
    help: false,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    docPath: docPath ? (docPath.startsWith('/') ? docPath : `/${docPath}`) : null,
    out: out ?? join(tmpdir(), 'interview-prep-ui-check'),
  };
}

/** Collects failures for one page+viewport. */
class Report {
  constructor(label) {
    this.label = label;
    this.failures = [];
    this.notes = [];
  }
  fail(msg) {
    this.failures.push(msg);
  }
  note(msg) {
    this.notes.push(msg);
  }
  print() {
    console.log(`--- ${this.label} ---`);
    for (const n of this.notes) console.log(`  ${n}`);
    if (this.failures.length === 0) console.log('  OK');
    for (const f of this.failures) console.log(`  FAIL: ${f}`);
    console.log('');
  }
}

async function load(page, url, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  try {
    const response = await page.goto(url, { waitUntil: 'networkidle' });
    return response ? response.status() : null;
  } catch (error) {
    throw new Error(
      `could not load ${url} at ${viewport.label}: ${error.message.split('\n')[0]}\n` +
        'Is the server running, and is the path correct?',
    );
  }
}

/** scrollWidth vs innerWidth, plus the elements that cross the right edge. */
function measureOverflow(page) {
  return page.evaluate(() => {
    const offenders = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.right > window.innerWidth + 1) {
        offenders.push(
          `<${el.tagName.toLowerCase()}${
            typeof el.className === 'string' && el.className ? ` class="${el.className}"` : ''
          }> right=${Math.round(r.right)}`,
        );
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      offenders: offenders.slice(0, 8),
    };
  });
}

/** Font size, font family and height of every visible control. */
function measureControls(page) {
  return page.evaluate(() => {
    const bodyFamily = getComputedStyle(document.body).fontFamily;
    const controls = Array.from(
      document.querySelectorAll('input:not([type=hidden]), textarea, button'),
    );
    const out = [];
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') {
        continue;
      }
      out.push({
        desc: `<${el.tagName.toLowerCase()}${el.type ? ` type=${el.type}` : ''}${
          el.id ? ` #${el.id}` : el.name ? ` name=${el.name}` : ''
        }>`,
        fontSize: parseFloat(cs.fontSize),
        fontFamily: cs.fontFamily,
        height: Math.round(r.height * 100) / 100,
      });
    }
    return { bodyFamily, controls: out };
  });
}

/**
 * Tab through the page from the top and record each focused element's outline.
 * Stops when focus wraps back to a seen element, leaves the document, or after
 * MAX_TABS presses.
 */
async function walkFocus(page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  const seen = new Set();
  const results = [];
  for (let i = 0; i < MAX_TABS; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      if (!el.dataset.uiCheckId) el.dataset.uiCheckId = String(Math.random()).slice(2);
      const cs = getComputedStyle(el);
      return {
        id: el.dataset.uiCheckId,
        desc: `<${el.tagName.toLowerCase()}${el.type ? ` type=${el.type}` : ''}${
          el.id ? ` #${el.id}` : ''
        }> ${JSON.stringify((el.textContent ?? '').trim().slice(0, 30))}`,
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
        focusVisible: el.matches(':focus-visible'),
      };
    });
    if (!info || seen.has(info.id)) break;
    seen.add(info.id);
    results.push(info);
  }
  return results;
}

/** Full check for `/` and `/resume`. Returns `{ report, title }`. */
async function checkAppPage(page, url, viewport, outDir, name, consoleErrors) {
  const report = new Report(`${url} @ ${viewport.label}`);
  consoleErrors.length = 0;
  const status = await load(page, url, viewport);
  if (status !== null && status >= 400) report.fail(`HTTP ${status}`);

  // 2. Overflow.
  const o = await measureOverflow(page);
  report.note(`scrollWidth=${o.scrollWidth} innerWidth=${o.innerWidth}`);
  if (o.scrollWidth > o.innerWidth) {
    report.fail(`horizontal overflow; crossing the edge: ${o.offenders.join(', ') || '(none found)'}`);
  }

  // 1. Controls.
  const { bodyFamily, controls } = await measureControls(page);
  report.note(`${controls.length} visible control(s); body font-family: ${bodyFamily}`);
  if (controls.length === 0) report.fail('no visible input/textarea/button found');
  for (const c of controls) {
    if (c.fontSize < MIN_FONT_PX) report.fail(`${c.desc} font-size ${c.fontSize}px < ${MIN_FONT_PX}px`);
    if (c.fontFamily !== bodyFamily) {
      report.fail(`${c.desc} font-family ${JSON.stringify(c.fontFamily)} != body's`);
    }
    if (c.height < MIN_HEIGHT_PX) report.fail(`${c.desc} height ${c.height}px < ${MIN_HEIGHT_PX}px`);
  }

  // 4 & 5. Title and h1.
  const { title, h1 } = await page.evaluate(() => ({
    title: document.title,
    h1: (document.querySelector('h1')?.textContent ?? '').trim(),
  }));
  report.note(`title=${JSON.stringify(title)} h1=${JSON.stringify(h1)}`);
  if (!title.trim()) report.fail('document.title is empty');
  if (title.trim().toLowerCase() === SLUG) report.fail(`document.title is the repo slug "${SLUG}"`);
  if (!h1) report.fail('no h1');
  if (h1.toLowerCase() === SLUG) report.fail(`h1 is the repo slug "${SLUG}"`);

  // 6. Focus ring on every tab stop.
  const stops = await walkFocus(page);
  report.note(`${stops.length} tab stop(s)`);
  if (stops.length === 0) report.fail('Tab reached no focusable element');
  for (const s of stops) {
    if (s.outlineStyle === 'none' || s.outlineWidth === '0px') {
      report.fail(`no focus ring on ${s.desc} (outline-style=${s.outlineStyle}, width=${s.outlineWidth})`);
    }
  }

  // 3. Console errors (collected across load + interaction).
  for (const e of consoleErrors) report.fail(`console error: ${e}`);

  const shot = join(outDir, `${name}-${viewport.label}.png`);
  await page.screenshot({ path: shot, fullPage: true });
  report.note(`screenshot: ${shot}`);
  return { report, title };
}

/** Overflow + console only, for the doc page. */
async function checkDocPage(page, url, viewport, outDir, consoleErrors) {
  const report = new Report(`${url} @ ${viewport.label}`);
  consoleErrors.length = 0;
  const status = await load(page, url, viewport);
  report.note(`HTTP ${status}`);
  if (status !== null && status >= 400) report.fail(`HTTP ${status}`);
  const o = await measureOverflow(page);
  report.note(`scrollWidth=${o.scrollWidth} innerWidth=${o.innerWidth}`);
  if (o.scrollWidth > o.innerWidth) {
    report.fail(`horizontal overflow; crossing the edge: ${o.offenders.join(', ') || '(none found)'}`);
  }
  for (const e of consoleErrors) report.fail(`console error: ${e}`);
  const shot = join(outDir, `doc-${viewport.label}.png`);
  await page.screenshot({ path: shot, fullPage: true });
  report.note(`screenshot: ${shot}`);
  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  const playwright = resolvePlaywright();
  if (!playwright) {
    console.error(
      [
        'SKIPPED: Playwright is not installed, so the UI check cannot run.',
        '',
        'Playwright is intentionally NOT a dependency of this project. Install it',
        'out-of-band, then re-run:',
        '',
        '  npx playwright install chromium',
        `  node scripts/ui-check.mjs ${args.baseUrl}${args.docPath ? ` ${args.docPath}` : ''}`,
        '',
        'See docs/ui-check.md.',
      ].join('\n'),
    );
    return 2;
  }

  mkdirSync(args.out, { recursive: true });

  // Headless, always. There is deliberately no way to turn this off.
  const browser = await playwright.chromium.launch({ headless: true });
  let failures = 0;
  try {
    const page = await browser.newPage({ viewport: VIEWPORTS[0] });
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200));
    });
    page.on('pageerror', (err) => consoleErrors.push(`uncaught: ${err.message.slice(0, 200)}`));

    console.log(`Checking ${args.baseUrl}  (screenshots -> ${args.out})\n`);

    for (const viewport of VIEWPORTS) {
      const titles = {};
      for (const [name, path] of [['home', '/'], ['resume', '/resume']]) {
        try {
          const { report, title } = await checkAppPage(
            page, `${args.baseUrl}${path}`, viewport, args.out, name, consoleErrors,
          );
          titles[path] = title;
          report.print();
          failures += report.failures.length;
        } catch (error) {
          console.error(`  ERROR: ${error.message}\n`);
          failures++;
        }
      }
      if (titles['/'] !== undefined && titles['/'] === titles['/resume']) {
        console.log(`FAIL @ ${viewport.label}: "/" and "/resume" share the title ${JSON.stringify(titles['/'])}\n`);
        failures++;
      }

      if (args.docPath) {
        try {
          const report = await checkDocPage(
            page, `${args.baseUrl}${args.docPath}`, viewport, args.out, consoleErrors,
          );
          report.print();
          failures += report.failures.length;
        } catch (error) {
          console.error(`  ERROR: ${error.message}\n`);
          failures++;
        }
      }
    }
  } finally {
    await browser.close();
  }

  if (failures > 0) {
    console.error(`FAIL: ${failures} check(s) did not pass.`);
    return 1;
  }
  console.log('PASS: controls >= 16px / 44px in the body font, no overflow, no console errors, real titles, visible focus rings.');
  return 0;
}

process.exitCode = await main();
