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
 * On the doc page (`<baseUrl><docPath>`):
 *
 *   1. No horizontal overflow: `document.documentElement.scrollWidth <= window.innerWidth`.
 *      When it fails, the script also lists the elements whose right edge crosses
 *      the viewport, so a failure names the culprit instead of printing a number.
 *   2. The `Sources` section actually has content. The `Sources` heading is found,
 *      then the check passes if EITHER it is followed by at least one
 *      `li[id^="source-"]` containing an `a[href^="http"]`, OR the empty-state
 *      paragraph beginning "No sources" is present. Which of the two was found,
 *      and the source count, are printed. Checking for the links too is deliberate:
 *      the section markup could render while a URL that failed the http(s) guard
 *      degraded to inert text, and "the list is there" would still be true while
 *      nothing was tappable.
 *   3. A `View as Markdown` link exists, and its href points at a `/markdown` URL.
 *
 * On the home page (`<baseUrl>/`), only with `--home`:
 *
 *   4. No horizontal overflow, by the same probe as (1).
 *   5. The submit button's `getBoundingClientRect()` is at least 44px high, so the
 *      form is usable with a thumb. The check is on the measured box, not on the
 *      CSS, because a stylesheet rule the cascade overrides would still read 44px.
 *
 * It also screenshots each page at each viewport so a human can look at the layout
 * rather than trust a number.
 *
 * ## Usage
 *
 *   node scripts/mobile-check.mjs <baseUrl> <docPath> [--out <dir>] [--home]
 *
 *   node scripts/mobile-check.mjs http://localhost:3100 /doc/6aa5745b-252f-445c-a401-605f3b94d72f
 *   node scripts/mobile-check.mjs http://localhost:3100 /doc/6aa5... --home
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

/** Minimum tap-target height, in CSS pixels. Matches the WCAG 2.2 target-size floor. */
const MIN_TAP_TARGET = 44;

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

/** Parse `argv` into a base URL, a doc path, an output directory and the `--home` flag. */
function parseArgs(argv) {
  const positional = [];
  let out = null;
  let home = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') {
      out = argv[++i];
      if (!out) throw new Error('--out needs a directory');
    } else if (argv[i] === '--home') {
      home = true;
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
    home,
  };
}

const USAGE = `Usage: node scripts/mobile-check.mjs <baseUrl> <docPath> [--out <dir>] [--home]

  <baseUrl>   e.g. http://localhost:3100
  <docPath>   e.g. /doc/6aa5745b-252f-445c-a401-605f3b94d72f
  --out       directory for screenshots (default: $TMPDIR/interview-prep-mobile-check)
  --home      also check <baseUrl>/ : no overflow, and a submit button >= 44px high

Examples:
  node scripts/mobile-check.mjs http://localhost:3100 /doc/6aa5745b-252f-445c-a401-605f3b94d72f
  node scripts/mobile-check.mjs http://localhost:3100 /doc/6aa5... --home`;

/**
 * Size the page and navigate to `url`.
 *
 * A refused connection, a DNS failure or a timeout is an infrastructure problem,
 * not a layout result. Surface it as such instead of letting the Playwright error
 * escape as an unhandled rejection.
 */
async function load(page, url, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  try {
    await page.goto(url, { waitUntil: 'load' });
  } catch (error) {
    throw new Error(
      `could not load ${url} at ${viewport.label}: ${error.message.split('\n')[0]}\n` +
        'Is the server running, and is the path correct?',
    );
  }
}

/**
 * The overflow probe, run inside the page.
 *
 * It reports the root scrollWidth, the viewport width, and the offending elements.
 * `getBoundingClientRect().right` is compared against the viewport rather than
 * against `scrollWidth` so that a single wide element is identified even when the
 * page as a whole happens to absorb it.
 */
function measureOverflow(page) {
  return page.evaluate(() => {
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
}

/**
 * Evaluate the `Sources` section, run inside the page.
 *
 * The heading is found first, then a document-order walk collects everything after
 * it. Both accepted shapes are looked for inside that tail:
 *
 *   - a linked list: at least one `li[id^="source-"]` holding an `a[href^="http"]`;
 *   - the empty state: a `<p>` whose text begins "No sources".
 *
 * Either satisfies the acceptance criterion — a doc whose research step legitimately
 * found nothing has to say so rather than show an empty list, and the pipeline is
 * forbidden from inventing a source to fill the gap. The two are reported
 * separately so a failure says which shape was expected and which was seen.
 */
function evaluateSources(page) {
  return page.evaluate(() => {
    const heading = Array.from(
      document.querySelectorAll('h1, h2, h3, h4, h5, h6'),
    ).find((h) => (h.textContent ?? '').trim() === 'Sources');
    if (!heading) {
      return {
        headingFound: false,
        sourceCount: 0,
        linkedSourceCount: 0,
        emptyState: false,
        mode: 'none',
        ok: false,
      };
    }

    // Everything after the heading, in document order.
    const after = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, null);
    let seenHeading = false;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node === heading) {
        seenHeading = true;
      } else if (seenHeading) {
        after.push(node);
      }
    }

    const sourceItems = after.filter((el) => el.tagName === 'LI' && /^source-/.test(el.id));
    const linkedSourceCount = sourceItems.filter((li) =>
      li.querySelector('a[href^="http"]'),
    ).length;
    const emptyState = after.some(
      (el) =>
        el.tagName === 'P' && (el.textContent ?? '').trimStart().startsWith('No sources'),
    );

    // A linked list, or an explicit "there are none" statement. Never both.
    const mode = linkedSourceCount > 0 ? 'linked-list' : emptyState ? 'empty-state' : 'none';
    return {
      headingFound: true,
      sourceCount: sourceItems.length,
      linkedSourceCount,
      emptyState,
      mode,
      ok: mode !== 'none',
    };
  });
}

/**
 * Check the doc page at one viewport: overflow, the Sources section, and the
 * markdown link. Writes a screenshot.
 */
async function checkDocViewport(page, url, viewport, outDir) {
  await load(page, url, viewport);
  const measurement = await measureOverflow(page);
  const sources = await evaluateSources(page);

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
    ok: !overflow && sources.ok && markdownLink !== null,
    overflow,
    measurement,
    sources,
    markdownLink,
    screenshot,
  };
}

/**
 * Check the home page at one viewport: overflow, and a submit button at least
 * `MIN_TAP_TARGET` high. Writes a screenshot.
 *
 * The form is the entry point of the whole flow, so a home page that overflows at
 * 320px or whose submit button is a 24px sliver is a real failure of criterion (b)
 * even though the doc page itself is fine.
 */
async function checkHomeViewport(page, url, viewport, outDir) {
  await load(page, url, viewport);
  const measurement = await measureOverflow(page);

  const submit = await page.evaluate(() => {
    const button =
      document.querySelector('form button[type="submit"]') ??
      document.querySelector('button[type="submit"]');
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    return {
      height: Math.round(rect.height * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      label: (button.textContent ?? '').trim().slice(0, 60),
    };
  });

  const screenshot = join(outDir, `home-${viewport.label}.png`);
  await page.screenshot({ path: screenshot, fullPage: false });

  const overflow = measurement.scrollWidth > measurement.innerWidth;
  const tapTargetOk = submit !== null && submit.height >= MIN_TAP_TARGET;
  return {
    viewport: viewport.label,
    ok: !overflow && tapTargetOk,
    overflow,
    measurement,
    submit,
    tapTargetOk,
    screenshot,
  };
}

/** The overflow line shared by both pages. */
function printOverflow(result) {
  console.log(
    `  overflow: scrollWidth=${result.measurement.scrollWidth} innerWidth=${result.measurement.innerWidth} -> ${
      result.overflow ? 'OVERFLOW' : 'none'
    }`,
  );
  if (result.overflow && result.measurement.offenders.length > 0) {
    console.log('  elements crossing the viewport edge:');
    for (const o of result.measurement.offenders) {
      console.log(
        `    <${o.tag}${o.cls ? ` class="${o.cls}"` : ''}> right=${o.right} :: ${JSON.stringify(o.text)}`,
      );
    }
  }
}

/** Human-readable one-liner for the Sources evaluation. */
function describeSources(sources) {
  if (!sources.headingFound) return 'MISSING (no "Sources" heading on the page)';
  if (sources.mode === 'linked-list') {
    return (
      `linked list — ${sources.sourceCount} li[id^="source-"], ` +
      `${sources.linkedSourceCount} containing an a[href^="http"]`
    );
  }
  if (sources.mode === 'empty-state') {
    return (
      `empty state — "No sources" paragraph present, ` +
      `${sources.sourceCount} li[id^="source-"]`
    );
  }
  return (
    'MISSING (heading present but neither a linked source item nor a ' +
    `"No sources" paragraph follows it; ${sources.sourceCount} li[id^="source-"] found)`
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return 0;
  }

  const url = `${args.baseUrl}${args.docPath}`;
  const homeUrl = `${args.baseUrl}/`;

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
    if (args.home) console.log(`Also checking ${homeUrl}`);
    console.log(`Screenshots -> ${args.out}\n`);

    for (const viewport of VIEWPORTS) {
      if (args.home) {
        console.log(`--- ${homeUrl} ${viewport.label} ---`);
        let home;
        try {
          home = await checkHomeViewport(page, homeUrl, viewport, args.out);
        } catch (error) {
          console.error(`  ERROR: ${error.message}\n`);
          failures++;
          home = null;
        }
        if (home) {
          printOverflow(home);
          if (home.submit === null) {
            console.log('  submit button: MISSING (no button[type="submit"] on the page)');
          } else {
            console.log(
              `  submit button: ${home.submit.width}x${home.submit.height} ` +
                `(${JSON.stringify(home.submit.label)}) -> ${
                  home.tapTargetOk ? 'OK' : `UNDER ${MIN_TAP_TARGET}px`
                }`,
            );
          }
          console.log(`  screenshot: ${home.screenshot}`);
          if (!home.ok) failures++;
          console.log('');
        }
      }

      console.log(`--- ${url} ${viewport.label} ---`);
      let result;
      try {
        result = await checkDocViewport(page, url, viewport, args.out);
      } catch (error) {
        console.error(`  ERROR: ${error.message}\n`);
        failures++;
        continue;
      }

      printOverflow(result);
      console.log(`  Sources: ${describeSources(result.sources)}`);
      console.log(
        `  View as Markdown link: ${result.markdownLink ? `href="${result.markdownLink}"` : 'MISSING'}`,
      );
      console.log(`  screenshot: ${result.screenshot}`);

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
  console.log(
    args.home
      ? 'PASS: no horizontal overflow on either page, the home submit button clears 44px, ' +
          'and the doc page has a Sources section and a markdown link.'
      : 'PASS: no horizontal overflow, Sources section and markdown link present.',
  );
  return 0;
}

process.exitCode = await main();
