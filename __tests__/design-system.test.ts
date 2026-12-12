import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Static guarantees for the design system in `app/globals.css` (WAY-180).
 *
 * These read the stylesheet as text: Vitest runs in Node with no layout engine,
 * so rendered sizes are measured by `scripts/ui-check.mjs` instead. What this
 * file pins is the contract other code depends on:
 *
 * - controls inherit the body font and never drop below 16px (iOS Safari zooms
 *   the page on focus when a control's font-size is under 16px);
 * - 44px tap targets and a visible `:focus-visible` ring exist;
 * - light and dark token sets both exist and meet WCAG AA (4.5:1) for body text,
 *   muted text and button text on the accent;
 * - every class name the pages use as a plain `className` string is defined.
 */

const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');
/** The stylesheet with comments removed, so a name in a comment cannot satisfy a check. */
const code = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The declaration block of the first rule whose selector list matches `selector`. */
function ruleBody(selector: RegExp): string | null {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    if (selector.test(m[1])) return m[2];
  }
  return null;
}

describe('form controls inherit the body font at >= 16px', () => {
  it('has a font: inherit rule covering input, textarea, select and button', () => {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let found = false;
    for (let m = re.exec(code); m; m = re.exec(code)) {
      const selectors = m[1].split(',').map((s) => s.trim());
      if (
        ['input', 'textarea', 'select', 'button'].every((s) => selectors.includes(s)) &&
        /font:\s*inherit/.test(m[2])
      ) {
        found = true;
        expect(m[2]).toMatch(/font-size:\s*max\(1rem,\s*16px\)/);
        expect(m[2]).toMatch(/color:\s*inherit/);
      }
    }
    expect(found).toBe(true);
  });

  it('uses font-size: max(1rem, 16px) so iOS Safari does not zoom on focus', () => {
    expect(code).toMatch(/font-size:\s*max\(1rem,\s*16px\)/);
  });

  it('gives text inputs and textarea full width, border-box and 44px min height', () => {
    // The text-input rule: `input:not([type="file"])...`, textarea and select.
    const body = ruleBody(/input:not\([\s\S]*textarea\s*,\s*select/);
    expect(body).not.toBeNull();
    expect(body).toMatch(/box-sizing:\s*border-box/);
    expect(body).toMatch(/width:\s*100%/);
    expect(body).toMatch(/min-height:\s*44px/);
    expect(body).toMatch(/border:\s*1px solid var\(--border\)/);
    expect(body).toMatch(/border-radius:\s*var\(--radius\)/);
  });

  it('makes textarea resize vertically only', () => {
    expect(code).toMatch(/textarea\s*\{[^}]*resize:\s*vertical/);
  });
});

describe('tap targets and focus', () => {
  it('declares min-height: 44px', () => {
    expect(code).toMatch(/min-height:\s*44px/);
  });

  it('gives buttons a 44px min height', () => {
    expect(code).toMatch(/(^|\n)button\s*\{[^}]*min-height:\s*44px/);
    expect(ruleBody(/^\s*\.btn\s*$/)).toMatch(/min-height:\s*44px/);
    expect(ruleBody(/^\s*\.tab\s*$/)).toMatch(/min-height:\s*44px/);
  });

  it('has a visible :focus-visible outline', () => {
    const body = ruleBody(/^\s*:focus-visible\s*$/);
    expect(body).not.toBeNull();
    expect(body).toMatch(/outline:\s*3px solid var\(--focus-ring\)/);
    expect(body).toMatch(/outline-offset:\s*2px/);
  });

  it('never removes outlines', () => {
    expect(code).not.toMatch(/outline:\s*(none|0)\b/);
  });
});

describe('colour tokens', () => {
  const darkStart = code.indexOf('@media (prefers-color-scheme: dark)');

  it('keeps color-scheme: light dark', () => {
    expect(code).toMatch(/color-scheme:\s*light dark/);
  });

  it('has a prefers-color-scheme: dark block', () => {
    expect(darkStart).toBeGreaterThan(-1);
  });

  /** `--name: #hex` pairs from the first `:root { ... }` after `from`. */
  function tokens(from: number): Record<string, string> {
    const slice = code.slice(from);
    const block = /:root\s*\{([^}]*)\}/.exec(slice);
    if (!block) throw new Error('no :root block');
    const out: Record<string, string> = {};
    for (const m of block[1].matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
      out[m[1]] = m[2];
    }
    return out;
  }

  const light = tokens(0);
  const dark = tokens(darkStart);

  it('defines every colour token in both schemes', () => {
    const names = ['--bg', '--surface', '--text', '--muted', '--border', '--accent',
      '--accent-contrast', '--danger', '--focus-ring'];
    for (const name of names) {
      expect(light[name], `light ${name}`).toBeDefined();
      expect(dark[name], `dark ${name}`).toBeDefined();
    }
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it('defines radius and the spacing scale', () => {
    expect(code).toMatch(/--radius:\s*0\.5rem/);
    for (let i = 1; i <= 6; i++) expect(code).toMatch(new RegExp(`--space-${i}:`));
  });

  function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  for (const [scheme, t] of [['light', light], ['dark', dark]] as const) {
    it(`meets WCAG AA (4.5:1) in ${scheme} mode`, () => {
      const pairs: [string, string][] = [
        ['--text', '--bg'],
        ['--text', '--surface'],
        ['--muted', '--bg'],
        ['--muted', '--surface'],
        ['--accent-contrast', '--accent'],
        ['--accent', '--bg'],
        ['--accent', '--surface'],
        ['--text', '--danger-soft'],
        ['--text', '--accent-soft'],
      ];
      for (const [fg, bg] of pairs) {
        const ratio = contrast(t[fg], t[bg]);
        expect(ratio, `${scheme} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`has a focus ring that stands out (3:1) against the page in ${scheme} mode`, () => {
      expect(contrast(t['--focus-ring'], t['--bg'])).toBeGreaterThanOrEqual(3);
      expect(contrast(t['--focus-ring'], t['--surface'])).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('contract class names', () => {
  const classes = [
    '.hero', '.hero__lead', '.steps', '.note', '.card', '.tabs', '.tab', '.field',
    '.label', '.control', '.control--file', '.help', '.btn', '.btn--primary',
    '.btn--secondary', '.alert--error', '.result', '.result__meta', '.pre-box',
    '.subsection', '.site-header', '.site-header__inner', '.brand', '.site-footer',
    '.container',
  ];

  /** True if `cls` appears as a whole class token in some selector. */
  function defines(cls: string): boolean {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
    return new RegExp(`${escaped}(?![\\w-])[^{}]*\\{`).test(code);
  }

  for (const cls of classes) {
    it(`defines ${cls}`, () => {
      expect(defines(cls)).toBe(true);
    });
  }

  it('styles the selected tab via aria-current', () => {
    expect(code).toMatch(/\.tab\[aria-current="page"\][^{]*\{/);
  });

  it('styles the native file button via ::file-selector-button', () => {
    expect(code).toMatch(/\.control--file::file-selector-button/);
  });

  it('keeps the file input inside a narrow viewport', () => {
    expect(ruleBody(/^\s*\.control--file\s*$/)).toMatch(/max-width:\s*100%/);
  });

  it('gives .btn--primary an accent fill, hover, active and disabled states', () => {
    const body = ruleBody(/^\s*\.btn--primary\s*$/);
    expect(body).toMatch(/background:\s*var\(--accent\)/);
    expect(body).toMatch(/color:\s*var\(--accent-contrast\)/);
    expect(code).toMatch(/\.btn--primary:hover/);
    expect(code).toMatch(/\.btn--primary:active/);
    const disabled = ruleBody(/\.btn:disabled/);
    expect(disabled).toMatch(/opacity:/);
    expect(disabled).toMatch(/cursor:\s*not-allowed/);
  });

  it('marks errors with a --danger left border, not colour alone', () => {
    expect(ruleBody(/^\s*\.alert--error\s*$/)).toMatch(/border-inline-start-color:\s*var\(--danger\)/);
  });

  it('makes .pre-box wrap and scroll instead of overflowing', () => {
    const body = ruleBody(/^\s*\.pre-box\s*$/);
    expect(body).toMatch(/white-space:\s*pre-wrap/);
    expect(body).toMatch(/word-break:\s*break-word/);
    expect(body).toMatch(/max-height:\s*24rem/);
    expect(body).toMatch(/overflow:\s*auto/);
  });

  it('lets .tabs wrap on narrow screens', () => {
    expect(ruleBody(/^\s*\.tabs\s*$/)).toMatch(/flex-wrap:\s*wrap/);
  });
});

describe('layout', () => {
  it('does not pad <body> (the header is full-bleed); .container pads instead', () => {
    expect(ruleBody(/^\s*body\s*$/)).not.toMatch(/padding/);
    expect(ruleBody(/^\s*\.container\s*$/)).toMatch(/padding:/);
  });

  it('keeps the body font stack and overflow-wrap rules', () => {
    expect(ruleBody(/^\s*body\s*$/)).toMatch(
      /font-family:\s*system-ui, -apple-system, "Segoe UI", Roboto, sans-serif/,
    );
    expect(code).toMatch(/a,\s*code,\s*blockquote\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it('uses no CSS framework', () => {
    expect(code).not.toMatch(/@tailwind|@import/);
  });
});
