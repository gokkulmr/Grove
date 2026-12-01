import { DatabaseSync } from 'node:sqlite';

export function initializeJournal(db: DatabaseSync) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='journal_notes'").get()) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS journal_changes(
      id INTEGER PRIMARY KEY, repository TEXT NOT NULL, checkout TEXT NOT NULL, branch TEXT,
      policy TEXT NOT NULL, previous TEXT NOT NULL, current TEXT NOT NULL, at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS journal_changes_repo ON journal_changes(repository,at);
      CREATE TABLE IF NOT EXISTS journal_notes(
      id INTEGER PRIMARY KEY, repository TEXT NOT NULL REFERENCES repositories(id), change_id INTEGER REFERENCES journal_changes(id),
      kind TEXT NOT NULL CHECK(kind IN ('note','assistant')), body TEXT NOT NULL, at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS journal_notes_repo ON journal_notes(repository,at);`);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='checkout_comparisons'").get()) {
      db.exec(`INSERT INTO journal_changes(repository,checkout,branch,policy,previous,current,at)
        SELECT json_extract(scope,'$[0]'),checkout_id,json_extract(scope,'$[1]'),json_extract(scope,'$[2]'),previous,current,observed_at
        FROM checkout_comparisons c WHERE previous IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM journal_changes j WHERE j.checkout=c.checkout_id)`);
    }
    db.exec('COMMIT');
  } catch(error) { db.exec('ROLLBACK'); throw error; }
}
