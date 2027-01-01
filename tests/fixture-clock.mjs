import {DatabaseSync} from 'node:sqlite';

// Only the in-memory test database observes this simulated time. SQLite
// still parses dates, compares cutoffs and enforces the original triggers.
export function fixtureClock(db, now) {
  const formatter = new DatabaseSync(':memory:').prepare('SELECT strftime(?,?) AS stamp');
  db.function('strftime', (format, input) =>
    formatter.get(format, input === 'now' ? now() : input).stamp);
}
