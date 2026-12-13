'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <main className="container">
          <h1>Something went wrong</h1>
          <p>An unexpected error occurred.</p>
          <button onClick={() => reset()} className="btn btn--primary">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}