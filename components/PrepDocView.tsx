import type { PrepDocRow } from '@/lib/prep-docs';

export function PrepDocView({ doc }: { doc: PrepDocRow }) {
  const { content, createdAt } = doc;
  const research = content.companyResearch?.trim() ?? '';
  const created = new Date(createdAt).toISOString().slice(0, 10);
  return (
    <main>
      <h1>
        Interview prep: {content.role} at {content.company}
      </h1>
      <p>
        Created <time dateTime={created}>{created}</time>
      </p>
      <p>
        This link is unlisted. Anyone with the link can view this document.
      </p>
      <section>
        <h2>Company research</h2>
        <p>{research || 'No company research available.'}</p>
      </section>
      <section>
        <h2>Likely questions</h2>
        <ol>
          {content.questions.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ol>
      </section>
      <section>
        <h2>Talking points</h2>
        <ul>
          {content.talkingPoints.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Resume excerpt</h2>
        <p>{content.resumeExcerpt}</p>
      </section>
    </main>
  );
}
