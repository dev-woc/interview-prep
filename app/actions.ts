'use server';

import { redirect } from 'next/navigation';
import { buildPrepDocContent } from '@/lib/prep-pipeline';
import { insertPrepDoc } from '@/lib/prep-docs';
import { getSearchProvider } from '@/lib/research/search-provider';
import { MAX_GENERATE_RESUME_CHARS } from '@/lib/resume/constants';

/** The three fields the prep-doc form submits. */
export type GenerateField = 'resume' | 'role' | 'company';

/**
 * The raw values exactly as submitted (untrimmed), echoed back on every error
 * return. WAY-178: React 19 resets uncontrolled fields after a `<form action>`
 * resolves, so the client re-renders them with `defaultValue={state.values?.x}`.
 * These go back only to the same client in the action response. They are never logged.
 */
export type GenerateValues = Record<GenerateField, string>;

/** One message per invalid field. A key is present only when that field is invalid. */
export type GenerateFieldErrors = Partial<Record<GenerateField, string>>;

export type GenerateState = {
  /** Form-level message for the alert box, or null when there is nothing to show. */
  error: string | null;
  /** Set only on a validation error. */
  fieldErrors?: GenerateFieldErrors;
  /** Set on every error return (validation and generation/storage failure). */
  values?: GenerateValues;
};

// The resume limit lives in `lib/resume/constants.ts`. It is not re-exported here:
// a 'use server' file may only export async functions.
const MAX_FIELD = 200;

const LABELS: Record<GenerateField, string> = {
  resume: 'Resume',
  role: 'Role',
  company: 'Company',
};

function readRaw(formData: FormData, name: GenerateField): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function validateField(field: GenerateField, trimmed: string, max: number): string | undefined {
  if (!trimmed) return `${LABELS[field]} is required.`;
  if (trimmed.length > max) return `${LABELS[field]} must be at most ${max} characters.`;
  return undefined;
}

export async function generatePrepDoc(
  _prev: GenerateState,
  formData: FormData,
): Promise<GenerateState> {
  // Raw values are kept only to echo back to the client. Validation, generation
  // and storage all use the trimmed values.
  const values: GenerateValues = {
    resume: readRaw(formData, 'resume'),
    role: readRaw(formData, 'role'),
    company: readRaw(formData, 'company'),
  };
  const resume = values.resume.trim();
  const role = values.role.trim();
  const company = values.company.trim();

  const fieldErrors: GenerateFieldErrors = {};
  const resumeError =
    resume.length > MAX_GENERATE_RESUME_CHARS
      ? `Resume must be at most ${MAX_GENERATE_RESUME_CHARS.toLocaleString('en-US')} characters (yours is ${resume.length.toLocaleString('en-US')}). Shorten it and try again.`
      : validateField('resume', resume, MAX_GENERATE_RESUME_CHARS);
  const roleError = validateField('role', role, MAX_FIELD);
  const companyError = validateField('company', company, MAX_FIELD);
  if (resumeError) fieldErrors.resume = resumeError;
  if (roleError) fieldErrors.role = roleError;
  if (companyError) fieldErrors.company = companyError;

  if (resumeError || roleError || companyError) {
    return { error: 'Please fix the highlighted fields.', fieldErrors, values };
  }

  let shareToken: string;
  try {
    // `getSearchProvider()` is resolved here, at request time, never at module
    // load, so an environment without `TAVILY_API_KEY` still works (it falls back
    // to the keyless Wikipedia provider) and the provider is swappable in tests.
    const content = await buildPrepDocContent(
      { resumeText: resume, role, company },
      getSearchProvider(),
    );
    const inserted = await insertPrepDoc(content);
    shareToken = inserted.shareToken;
  } catch {
    // A fixed message only. The caught error could be a pg connection error whose
    // text echoes the connection string, or anything else carrying request data,
    // so it is never surfaced or logged. (Resume text must never be logged either;
    // see docs/resume-handling.md and lib/resume/safe-log.ts.)
    console.error('generatePrepDoc: failed to generate or save prep doc');
    return { error: 'Could not generate your prep doc. Please try again.', values };
  }

  // redirect throws, so it must stay outside the try/catch.
  redirect(`/doc/${shareToken}`);
}
