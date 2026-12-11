export type PrepDocContent = {
  version: 1;
  role: string;
  company: string;
  resumeExcerpt: string;
  companyResearch: string;
  questions: string[];
  talkingPoints: string[];
};

export type PrepDocIntake = {
  role: string;
  company: string;
  resumeExcerpt: string;
};

export function buildPlaceholderContent(intake: PrepDocIntake): PrepDocContent {
  return {
    version: 1,
    role: intake.role,
    company: intake.company,
    resumeExcerpt: intake.resumeExcerpt,
    companyResearch:
      'Placeholder: company research is not implemented yet (pending research pipeline).',
    questions: [
      'Placeholder: tell me about yourself and why you are interested in this role.',
      'Placeholder: describe a technical challenge you solved recently.',
      'Placeholder: why do you want to work at this company?',
    ],
    talkingPoints: [
      'Placeholder: STAR talking point 1 (Situation, Task, Action, Result) - to be generated from your resume.',
      'Placeholder: STAR talking point 2 (Situation, Task, Action, Result) - to be generated from your resume.',
    ],
  };
}

export function isPrepDocContent(value: unknown): value is PrepDocContent {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.version === 1 &&
    typeof v.role === 'string' &&
    typeof v.company === 'string' &&
    typeof v.resumeExcerpt === 'string' &&
    Array.isArray(v.questions) &&
    Array.isArray(v.talkingPoints)
  );
}
