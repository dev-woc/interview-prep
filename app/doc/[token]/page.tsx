import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPrepDocByToken } from '@/lib/prep-docs';
import { PrepDocView } from '@/components/PrepDocView';

export const metadata: Metadata = {
  title: 'Prep doc',
  robots: { index: false, follow: false },
};

export default async function Page(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const doc = await getPrepDocByToken(token);
  if (!doc) notFound();
  return <PrepDocView doc={doc} />;
}
