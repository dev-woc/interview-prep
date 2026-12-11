import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'graphify-out/**',
    'coverage/**',
    '.agent-engineer/**',
  ]),
  {
    // Mechanical enforcement of the resume privacy contract: the intake path
    // must not log. A bug that logs resume text is a privacy problem for the
    // candidate (PRD §Risks "Resume leakage"), and a test can only catch the
    // cases it thinks to try — this catches every call site.
    //
    // `lib/resume/safe-log.ts` is the single sanctioned logger: it accepts a
    // fixed struct of scalars and nothing else, so no call site can widen a log
    // line into something carrying resume content. See docs/resume-handling.md.
    //
    // `app/resume/**` is covered too, not just the server path. The client
    // component there holds the extracted text in React state, so a stray
    // `console.log(result.text)` would leak the same resume text to the browser
    // console — a different sink, the same disclosure.
    files: [
      'app/api/resume/**/*.{ts,tsx}',
      'app/resume/**/*.{ts,tsx}',
      'lib/resume/**/*.{ts,tsx}',
    ],
    ignores: ['lib/resume/safe-log.ts'],
    rules: {
      'no-console': 'error',
    },
  },
]);

export default eslintConfig;
