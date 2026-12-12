#!/usr/bin/env node
/**
 * Headless mobile-width check for the prep doc output page (WAY-124).
 *
 * Acceptance criterion (b) for this milestone is "the page is readable and usable
 * at a mobile-width viewport". That is a claim about a *rendered* page, so it
 * cannot be proved by the unit tests — those assert on an HTML string and never
 * run a layout engine. This script is the part that actually measures.
 *
 * ## What it checks, per viewport
 *
 *   1. No horizontal overflow: `document.documentElement.scrollWidth <= window.innerWidth`.
 *      When it fails, the script also lists the elements whose right edge crosses
 *      the viewport, so a failure names the culprit instead of printing a number.
 *   2. A `Sources` heading exists.
 *   3. A `View as Markdown` link exists, and its href points at a `/markdown` URL.
 *
 * It also screenshots each viewport so a human can look at the layout rather than
 * trust a number.
 *
 * ## Usage
 *
 *   node scripts/mobile-check.mjs <baseUrl> <docPath> [--out <dir>]
 *
 *   node scripts/mobile-check.mjs http://localhost:3100 /doc/6aa5745b-252f-445c-a401-605f3b94d72f
 *
 * Exit code is 0 only if every assertion passed at every viewport. Any failure
 * prints what failed and exits non-zero, so this is usable in CI as-is.
 *
 * ## Headless only — and Playwright is NOT a dependency
 *
 * This machine has no display, so a headed browser could not open even if we
 * wanted one. There is deliberately no flag, option or env var that can turn
 * headed mode on: `headless: true` is hardcoded at the one call site. No
 * `page.pause()`, no `xdg-open`/`open`, no `show-report`, no `--open`.
 *
 * Playwright is also not in `package.json` and must not be added — this is a
 * one-off verification tool, not something the app ships. It is resolved at run
 * time from wherever it already happens to be installed (a local `node_modules`,
 * or the `npx` cache), and if it cannot be found the script exits with a clear
 * message and instructions rather than failing obscurely or silently passing.
 */

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

/** The two widths this checks. 375 is iPhone-class; 320 is the narrow end still in use. */
const VIEWPORTS = [
  { width: 375, height: 812, label: '375x812' },
  { width: 320, height: 640, label: '320x640' },
];

/**
 * Locate an installed Playwright without adding it to `package.json`.
 *
 * Order: the normal resolution path (so a local devDependency would win if one is
 * ever added), then the `npx` cache, which is where an `npx playwright ...` run
 * leaves it. Returns `null` rather than throwing so the caller can print a useful
 * message.
 */
function resolvePlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return require('playwright');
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
  // A globally installed copy, if npm's global root is somewhere unusual.
  roots.push('/usr/lib/node_modules', '/usr/local/lib/node_modules');

  for (const root of roots) {
    if (!existsSync(join(root, 'playwright', 'package.json'))) continue;
    try {
      return createRequire(join(root, 'noop.js'))('playwright');
    } catch {
      // Keep looking: this root had the package but could not load it.
    }
  }
  return null;
}

/** Parse `argv` into a base URL, a doc path and an output directory. */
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
  if (positional.length < 2) return { help: true };
  const [baseUrl, docPath] = positional;
  // Screenshots go to a temp dir OUTSIDE the repo by default, so they can never
  // be committed by accident and no .gitignore entry is needed for them.
  return {
    help: false,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    docPath: docPath.startsWith('/') ? docPath : `/${docPath}`,
    out: out ?? join(tmpdir(), 'interview-prep-mobile-check'),
  };
}

const USAGE = `Usage: node scripts/mobile-check.mjs <baseUrl> <docPath> [--out <dir>]

  <baseUrl>   e.g. http://localhost:3100
  <docPath>   e.g. /doc/6aa5745b-252f-445c-a401-605f3b94d72f

Example:
  node scripts/mobile-check.mjs http://localhost:3100 /doc/6aa5745b-252f-445c-a401-605f3b94d72f`;

/**
 * Measure one viewport.
 *
 * The overflow probe runs inside the page: it reports the root scrollWidth, the
 * viewport width, and the offending elements. `getBoundingClientRect().right` is
 * compared against the viewport rather than against `scrollWidth` so that a
 * single wide element is identified even when the page as a whole happens to
 * absorb it.
 */
async function checkViewport(page, url, viewport, outDir) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  try {
    await page.goto(url, { waitUntil: 'load' });
  } catch (error) {
    // A refused connection, a DNS failure or a timeout is an infrastructure
    // problem, not a layout result. Surface it as such instead of letting the
    // Playwright error escape as an unhandled rejection.
    throw new Error(
      `could not load ${url} at ${viewport.label}: ${error.message.split('\n')[0]}\n` +
        'Is the server running, and is the doc path correct?',
    );
  }

  const measurement = await page.evaluate(() => {
    const root = document.documentElement;
    const offenders = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > window.innerWidth + 1 || rect.left < -1) {
        offenders.push({
          tag: el.tagName.toLowerCase(),
          cls: typeof el.className === 'string' ? el.className : '',
          right: Math.round(rect.right),
          left: Math.round(rect.left),
          text: (el.textContent ?? '').trim().slice(0, 60),
        });
      }
    }
    return {
      scrollWidth: root.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body.scrollWidth,
      offenders: offenders.slice(0, 12),
    };
  });

  const hasSourcesHeading = await page.evaluate(() =>
    Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).some(
      (h) => (h.textContent ?? '').trim() === 'Sources',
    ),
  );

  const markdownLink = await page.evaluate(() => {
    const link = Array.from(document.querySelectorAll('a')).find(
      (a) => (a.textContent ?? '').trim() === 'View as Markdown',
    );
    return link ? link.getAttribute('href') : null;
  });

  const screenshot = join(outDir, `doc-${viewport.label}.png`);
  await page.screenshot({ path: screenshot, fullPage: false });

  const overflow = measurement.scrollWidth > measurement.innerWidth;
  return {
    viewport: viewport.label,
    ok: !overflow && hasSourcesHeading && markdownLink !== null,
    overflow,
    measurement,
    hasSourcesHeading,
    markdownLink,
    screenshot,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  const url = `${args.baseUrl}${args.docPath}`;

  const playwright = resolvePlaywright();
  if (!playwright) {
    console.error(
      [
        'SKIPPED: Playwright is not installed, so the mobile check cannot run.',
        '',
        'Playwright is intentionally NOT a dependency of this project and must not',
        'be added to package.json. Install it out-of-band, then re-run:',
        '',
        '  npx playwright install chromium',
        '',
        'then:',
        '',
        `  node scripts/mobile-check.mjs ${args.baseUrl} ${args.docPath}`,
        '',
        'See docs/e2e-mobile-check.md.',
      ].join('\n'),
    );
    // A missing optional tool is not a page failure, but it is also not a pass,
    // so this exits non-zero and never reports a result it did not observe.
    return 2;
  }

  mkdirSync(args.out, { recursive: true });

  const browser = await playwright.chromium.launch({ headless: true });
  let failures = 0;
  try {
    const page = await browser.newPage({ viewport: VIEWPORTS[0] });
    console.log(`Checking ${url}`);
    console.log(`Screenshots -> ${args.out}\n`);

    for (const viewport of VIEWPORTS) {
      let result;
      try {
        result = await checkViewport(page, url, viewport, args.out);
      } catch (error) {
        console.error(`--- ${viewport.label} ---\n  ERROR: ${error.message}\n`);
        failures++;
        continue;
      }

      console.log(`--- ${result.viewport} ---`);
      console.log(
        `  overflow: scrollWidth=${result.measurement.scrollWidth} innerWidth=${result.measurement.innerWidth} -> ${
          result.overflow ? 'OVERFLOW' : 'none'
        }`,
      );
      console.log(`  Sources heading: ${result.hasSourcesHeading ? 'found' : 'MISSING'}`);
      console.log(
        `  View as Markdown link: ${result.markdownLink ? `href="${result.markdownLink}"` : 'MISSING'}`,
      );
      console.log(`  screenshot: ${result.screenshot}`);

      if (result.overflow && result.measurement.offenders.length > 0) {
        console.log('  elements crossing the viewport edge:');
        for (const o of result.measurement.offenders) {
          console.log(
            `    <${o.tag}${o.cls ? ` class="${o.cls}"` : ''}> right=${o.right} :: ${JSON.stringify(o.text)}`,
          );
        }
      }
      if (result.markdownLink !== null && !/\/markdown$/.test(result.markdownLink)) {
        console.log(`  WARNING: markdown href does not end in /markdown`);
        failures++;
      }
      if (!result.ok) failures++;
      console.log('');
    }
  } finally {
    await browser.close();
  }

  if (failures > 0) {
    console.error(`FAIL: ${failures} check(s) did not pass.`);
    return 1;
  }
  console.log('PASS: no horizontal overflow, Sources heading and markdown link present.');
  return 0;
}

process.exitCode = await main();
