export type PrepDocViewContent = {
  placeholder: boolean;
  companyResearch: string;
  questions: { question: string; why: string }[];
  talkingPoints: {
    title?: string;
    situation: string;
    task: string;
    action: string;
    result: string;
  }[];
  resumeExcerpt: string;
};

export type PrepDocViewDoc = {
  role: string;
  company: string;
  content: PrepDocViewContent;
  createdAt: Date;
};

export function PrepDocView({ doc }: { doc: PrepDocViewDoc }) {
  const { content } = doc;
  return (
    <main>
      <h1>
        {doc.role} at {doc.company}
      </h1>
      <p>Created {doc.createdAt.toISOString().slice(0, 10)}</p>

      {content.placeholder ? (
        <p role="note">
          <strong>Placeholder content:</strong> this prep doc was not generated
          by AI yet.
        </p>
      ) : null}

      <section>
        <h2>Company research</h2>
        <p>{content.companyResearch}</p>
      </section>

      <section>
        <h2>Likely questions</h2>
        <ul>
          {content.questions.map((q, i) => (
            <li key={i}>
              <p>{q.question}</p>
              <p>
                <em>Why: {q.why}</em>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Talking points</h2>
        {content.talkingPoints.map((t, i) => (
          <article key={i}>
            {t.title ? <h3>{t.title}</h3> : null}
            <dl>
              <dt>Situation</dt>
              <dd>{t.situation}</dd>
              <dt>Task</dt>
              <dd>{t.task}</dd>
              <dt>Action</dt>
              <dd>{t.action}</dd>
              <dt>Result</dt>
              <dd>{t.result}</dd>
            </dl>
          </article>
        ))}
      </section>

      <section>
        <h2>Resume excerpt</h2>
        <p>{content.resumeExcerpt}</p>
      </section>
    </main>
  );
}

export default PrepDocView;
