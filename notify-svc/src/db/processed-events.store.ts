import type { PoolClient } from 'pg';

/**
 * The consumer's idempotency claim, in the shared SQL shape. The database
 * decides who wins a redelivery, and the caller supplies the client so the
 * claim commits with the email_logs row.
 */
export class ProcessedEventsStore {
  async claim(
    client: PoolClient,
    eventId: string,
    topic: string,
  ): Promise<boolean> {
    const { rows } = await client.query(
      `INSERT INTO notify.processed_events (event_id, topic)
       VALUES ($1, $2)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [eventId, topic],
    );
    return rows.length > 0;
  }
}
