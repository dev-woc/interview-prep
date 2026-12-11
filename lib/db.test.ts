import { describe, expect, it } from 'vitest';
import { getConnectionString } from '@/lib/db';

describe('getConnectionString', () => {
  it('prefers DATABASE_URL', () => {
    expect(
      getConnectionString({ DATABASE_URL: 'postgres://a', POSTGRES_URL: 'postgres://b' }),
    ).toBe('postgres://a');
  });

  it('falls back to POSTGRES_URL', () => {
    expect(getConnectionString({ POSTGRES_URL: 'postgres://b' })).toBe('postgres://b');
  });

  it('throws when neither is set', () => {
    expect(() => getConnectionString({})).toThrow(/DATABASE_URL/);
  });

  it('throws when the value is empty', () => {
    expect(() => getConnectionString({ POSTGRES_URL: '' })).toThrow();
  });
});
