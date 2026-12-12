import type { ClientSession, Connection } from 'mongoose';

/**
 * Runs `work` inside a MongoDB transaction with majority write concern.
 * The driver's withTransaction retries automatically on TransientTransactionError
 * (e.g. two requests updating the same customer balance at once), so `work` must be
 * safe to run more than once: only database writes inside it, no SMS/email/HTTP calls.
 */
export async function withTransaction<T>(
  connection: Connection,
  work: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const session = await connection.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(
      async () => {
        result = await work(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      },
    );
    return result as T;
  } finally {
    await session.endSession();
  }
}
