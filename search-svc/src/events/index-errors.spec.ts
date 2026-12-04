import { INDEX_CONSTRAINT_VIOLATION, translateIndexError } from './index-errors.js';

/**
 * `translateError` is the only route out of the retry ladder for an error the
 * handler throws, so the mapping is asserted on the SQLSTATE and not on the
 * message: `pg` puts the code on the error object, while the message varies with
 * the constraint name and Postgres version.
 */
describe('translateIndexError', () => {
  it('treats a unique violation as terminal', () => {
    const error = Object.assign(
      new Error('duplicate key value violates unique constraint "search_documents_pkey"'),
      { code: '23505' },
    );

    expect(translateIndexError(error)).toBe(INDEX_CONSTRAINT_VIOLATION);
  });

  it('leaves a deadlock retryable', () => {
    // 40001 is the opposite case: redelivery is exactly what repairs it.
    const error = Object.assign(new Error('deadlock detected'), { code: '40001' });

    expect(translateIndexError(error)).toBeNull();
  });

  it('leaves a connection failure retryable', () => {
    const error = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5433'), {
      code: 'ECONNREFUSED',
    });

    expect(translateIndexError(error)).toBeNull();
  });

  it('never throws on the shapes a consumer can actually receive', () => {
    expect(translateIndexError(undefined)).toBeNull();
    expect(translateIndexError(null)).toBeNull();
    expect(translateIndexError('boom')).toBeNull();
    expect(translateIndexError(new Error('no code'))).toBeNull();
    expect(translateIndexError({ code: 23505 })).toBeNull();
  });
});
