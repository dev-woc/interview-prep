'use server';

import { redirect } from 'next/navigation';
import { buildPrepDocContent } from '@/lib/prep-pipeline';
import { insertPrepDoc } from '@/lib/prep-docs';
import { getSearchProvider } from '@/lib/research/search-provider';
import { MAX_GENERATE_RESUME_CHARS } from '@/lib/resume/constants';

export type GenerateState = { error: string | null };

// The resume limit lives in `lib/resume/constants.ts`. It is not re-exported here:
// a 'use server' file may only export async functions.
const MAX_FIELD = 200;

function readField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export async function generatePrepDoc(
  _prev: GenerateState,
  formData: FormData,
): Promise<GenerateState> {
  const resume = readField(formData, 'resume');
  const role = readField(formData, 'role');
  const company = readField(formData, 'company');

  if (!resume || !role || !company) {
    return { error: 'Resume, role, and company are all required.' };
  }
  if (resume.length > MAX_GENERATE_RESUME_CHARS) {
    return {
      error: `Resume must be at most ${MAX_GENERATE_RESUME_CHARS.toLocaleString('en-US')} characters (yours is ${resume.length.toLocaleString('en-US')}). Shorten it and try again.`,
    };
  }
  if (role.length > MAX_FIELD || company.length > MAX_FIELD) {
    return { error: `Role and company must be at most ${MAX_FIELD} characters.` };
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
    return { error: 'Could not generate your prep doc. Please try again.' };
  }

  // redirect throws, so it must stay outside the try/catch.
  redirect(`/doc/${shareToken}`);
}
