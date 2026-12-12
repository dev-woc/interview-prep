/**
 * 404 for `/doc/<token>`.
 *
 * Deliberately says nothing about *why* the link failed — an expired token, a
 * revoked token and a token that never existed all read the same, so this page
 * cannot be used to probe for valid share links. Styling matches the rest of the
 * app via `app/globals.css`; the wrapper class is the same `.container` the other
 * pages use so the width and centering are identical.
 */

import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="container">
      <h1>Not found</h1>
      <p>This prep doc link is invalid or has expired.</p>
      <p>
        <Link href="/" className="btn btn--secondary">
          Back to home
        </Link>
      </p>
    </main>
  );
}
