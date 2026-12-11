'use server';

import { redirect } from 'next/navigation';
import { buildPlaceholderContent } from '@/lib/prep-doc-content';
import { insertPrepDoc } from '@/lib/prep-docs';

export type GenerateState = { error: string | null };

const MAX_RESUME = 20_000;
const MAX_FIELD = 200;
const MAX_EXCERPT = 500;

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
  if (resume.length > MAX_RESUME) {
    return { error: `Resume must be at most ${MAX_RESUME} characters.` };
  }
  if (role.length > MAX_FIELD || company.length > MAX_FIELD) {
    return { error: `Role and company must be at most ${MAX_FIELD} characters.` };
  }

  let shareToken: string;
  try {
    // The share link is unauthenticated and public, so persist the minimum:
    // a bounded excerpt of the resume, never the full text.
    const resumeExcerpt =
      resume.length > MAX_EXCERPT ? `${resume.slice(0, MAX_EXCERPT)}…` : resume;
    const content = buildPlaceholderContent({ resumeExcerpt, role, company });
    const inserted = await insertPrepDoc(content);
    shareToken = inserted.shareToken;
  } catch {
    console.error('generatePrepDoc: failed to save prep doc');
    return { error: 'Could not save your prep doc. Please try again.' };
  }

  // redirect throws, so it must stay outside the try/catch.
  redirect(`/doc/${shareToken}`);
}
