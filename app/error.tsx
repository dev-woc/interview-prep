'use client';

import Link from 'next/link';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="container">
      <h1>Something went wrong</h1>
      <p>An unexpected error occurred. Please try again.</p>
      <button onClick={reset} className="btn btn--primary">
        Try again
      </button>
      <Link href="/" className="btn btn--secondary">
        Back to home
      </Link>
    </main>
  );
}