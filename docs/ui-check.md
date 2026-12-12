# UI check (WAY-180)

`scripts/ui-check.mjs` is a repeatable, **headless** Playwright check that the
design system in `app/globals.css` actually wins in a real browser. The Vitest
suite (`__tests__/design-system.test.ts`) only proves the CSS rules exist; this
measures computed styles and layout.

## Run it

```sh
npm run build
npx next start -p 3100            # in another terminal
node scripts/ui-check.mjs http://localhost:3100
node scripts/ui-check.mjs http://localhost:3100 /doc/<token>   # also check a doc page
```

Options: `--out <dir>` for screenshots (default `$TMPDIR/interview-prep-ui-check`,
outside the repo so they are never committed).

Exit codes: `0` all passed, `1` at least one check failed, `2` Playwright is not
installed.

## What it asserts

For `/` and `/resume`, at **375×812** and **1440×900**:

| Check | Why |
| --- | --- |
| Every visible `input:not([type=hidden])`, `textarea`, `button` has computed `font-size` ≥ 16px | iOS Safari zooms the page when a focused control is below 16px |
| …and the same computed `font-family` as `<body>` | browsers default controls to 13.33px Arial/monospace instead of inheriting |
| …and a bounding height ≥ 44px | 44×44px touch target (WCAG 2.5.5 AAA / Apple HIG) |
| `document.documentElement.scrollWidth <= innerWidth` | no horizontal scroll; offending elements are listed on failure |
| zero console errors and uncaught page errors | |
| `document.title` non-empty, not `interview-prep`, and different between `/` and `/resume` | the title used to be the repo slug |
| the `h1` is not `interview-prep` | same |
| Tabbing to every focusable element gives a computed `outline-style` ≠ `none` | visible `:focus-visible` ring on links, tabs, buttons, inputs, file inputs |

For the optional `docPath`, at both widths: the overflow and console checks
only (and the HTTP status is printed; ≥ 400 fails).

Each page is screenshotted (full page) at each width.

## Headless only

The browser is launched with `headless: true`, hardcoded, and there is no flag to
change it. The script never calls `page.pause()`, never opens a URL in a desktop
browser, and never runs `show-report`.

## Playwright is not a dependency

As with `scripts/mobile-check.mjs`, Playwright is resolved at run time from a
local `node_modules`, the npx cache (`~/.npm/_npx/*`), or a global root. It must
not be added to `package.json`. When several copies exist, the script uses the
first one whose Chromium build is actually downloaded
(`chromium.executablePath()` exists). Without that, a stale npx copy could be
picked and fail with "Executable doesn't exist". If no copy is found:

```sh
npx playwright install chromium
```

## Notes

- The doc page needs `DATABASE_URL`/`POSTGRES_URL`. Without one, `/doc/<token>`
  returns 500 and the doc checks fail for that reason, not because of layout.
- `title.template` (`%s · Interview Prep`) applies to **child** segments only, so
  `/` shows the default `Interview Prep`. For `/` and `/resume` to have different
  titles, `app/resume/page.tsx` has to export its own `metadata.title`.
