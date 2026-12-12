'use client';

import { useState, type ChangeEvent, type ClipboardEvent } from 'react';
import { MAX_GENERATE_RESUME_CHARS } from '@/lib/resume/constants';

/**
 * Lives in its own file, not in `app/page.tsx`: Next's page type-check rejects
 * extra named exports from a page, and the helpers below are exported for tests.
 *
 * Privacy: the resume text is held in component state only. It is never logged,
 * written to web storage, or put in a URL (see docs/resume-handling.md).
 */

/** e.g. `formatCharCount(12340, 20000)` -> `"12,340 / 20,000 characters"`. */
export function formatCharCount(count: number, limit: number): string {
  return `${count.toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} characters`;
}

/**
 * True when pasting `pastedLength` characters over a selection of
 * `selectionLength` characters, in a field currently holding `currentLength`
 * characters, would exceed `limit`, i.e. the browser's `maxLength` will cut it.
 */
export function wasPasteTruncated(
  currentLength: number,
  selectionLength: number,
  pastedLength: number,
  limit: number,
): boolean {
  return currentLength - selectionLength + pastedLength > limit;
}

const COUNT_ID = 'resume-count';
const WARNING_ID = 'resume-truncated-warning';

/** Full-width field that does not overflow a narrow phone screen. */
const fieldStyle = { width: '100%', boxSizing: 'border-box' } as const;

const countStyle = { margin: '0.25rem 0 0', fontSize: '0.875rem' } as const;

const warningStyle = { margin: '0.25rem 0 0', fontWeight: 600 } as const;

export function ResumeTextarea({
  id = 'resume',
  name = 'resume',
  initialTruncated = false,
}: {
  id?: string;
  name?: string;
  /** Only so the warning state can be rendered in a static-markup test. */
  initialTruncated?: boolean;
}) {
  const [value, setValue] = useState('');
  const [truncated, setTruncated] = useState(initialTruncated);

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const next = event.target.value;
    setValue(next);
    // Once the user has edited the text below the limit, the warning no longer applies.
    if (next.length < MAX_GENERATE_RESUME_CHARS) setTruncated(false);
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const target = event.currentTarget;
    const pastedLength = event.clipboardData.getData('text').length;
    const selectionLength = Math.max(0, target.selectionEnd - target.selectionStart);
    if (
      wasPasteTruncated(
        target.value.length,
        selectionLength,
        pastedLength,
        MAX_GENERATE_RESUME_CHARS,
      )
    ) {
      setTruncated(true);
    }
  }

  // Only reference ids that are actually in the document.
  const describedBy = truncated ? `${COUNT_ID} ${WARNING_ID}` : COUNT_ID;
  const limitText = MAX_GENERATE_RESUME_CHARS.toLocaleString('en-US');

  return (
    <>
      <textarea
        id={id}
        name={name}
        required
        rows={10}
        maxLength={MAX_GENERATE_RESUME_CHARS}
        aria-describedby={describedBy}
        value={value}
        onChange={handleChange}
        onPaste={handlePaste}
        style={fieldStyle}
      />
      <p id={COUNT_ID} aria-live="polite" style={countStyle}>
        {formatCharCount(value.length, MAX_GENERATE_RESUME_CHARS)}
      </p>
      {truncated ? (
        <p id={WARNING_ID} role="alert" style={warningStyle}>
          Your pasted resume was longer than {limitText} characters and was cut off at
          the limit. Shorten it before generating, or upload it on the{' '}
          <a href="/resume">resume intake page</a>.
        </p>
      ) : null}
    </>
  );
}

export default ResumeTextarea;
