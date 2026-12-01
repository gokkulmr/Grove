import { randomUUID } from 'node:crypto';
import { renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPolicy, policyKey } from './policy.ts';
import { Grove } from './store.ts';

function displayText(value: string) {
  // Show control and direction-changing characters visibly inside file names.
  return value.replace(/[\p{Cc}\p{Cf}]/gu, ch => '[U+' + ch.codePointAt(0)!.toString(16) + ']')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function changeView(store: Grove, id: string) {
  const checkout = store.requireAvailable(id);
  const branch = (checkout as typeof checkout & { branch: string | null }).branch;
  const scope = JSON.stringify([id, checkout.repository_id, branch, policyKey(loadPolicy(store.home))]);
  const latest = store.index(id);
  const output = join(store.home, 'changes-' + checkout.id + '.html');
  store.db.exec('CREATE TABLE IF NOT EXISTS change_view_baselines (scope TEXT PRIMARY KEY, snapshot TEXT NOT NULL)');
  return store.transaction(() => {
    const baseline = store.db.prepare('SELECT snapshot FROM change_view_baselines WHERE scope=?').get(scope);
    const first = !baseline;
    const before = baseline?.snapshot ?? latest.snapshotId;
    const read = (snapshot: string) => new Map(store.db.prepare('SELECT path,content_hash FROM files WHERE snapshot_id=?').all(snapshot)
      .map(row => [String(row.path), String(row.content_hash)]));
    const oldFiles = read(String(before));
    const newFiles = read(latest.snapshotId);
    const rows: string[] = [];
    for (const path of [...new Set([...oldFiles.keys(), ...newFiles.keys()])].sort()) {
      if (oldFiles.get(path) === newFiles.get(path)) continue;
      const change = !oldFiles.has(path) ? 'Added' : !newFiles.has(path) ? 'Removed' : 'Modified';
      rows.push('<tr><td>' + change + '</td><td><code>' + displayText(path) + '</code></td></tr>');
    }
    const message = first ? 'Baseline recorded. Run the command again after editing.' : rows.length + ' changed files since the previous view.';
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Grove changes</title>
<style>body{font:16px system-ui;color:#17372f;background:#f5f8f5;max-width:48rem;margin:3rem auto;padding:0 1rem}small{color:#416455}table{width:100%;border-collapse:collapse;background:white}th,td{padding:.7rem;text-align:left;border-bottom:1px solid #cbdacf}code{overflow-wrap:anywhere;white-space:pre-wrap}</style></head><body>
<main><small>Grove · ${displayText(branch ?? 'Detached HEAD')} · ${new Date().toISOString()}</small>
<h1>Checkout changes</h1><p>${message}</p>${rows.length ? '<table><thead><tr><th>Change</th><th>Tracked file</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>' : ''}
</main></body></html>`;
    const temp = output + '.' + randomUUID();
    writeFileSync(temp, html, { flag: 'wx', mode: 0o600 });
    try {
      renameSync(temp, output);
    } catch (error) {
      unlinkSync(temp);
      throw error;
    }
    store.db.prepare('INSERT OR REPLACE INTO change_view_baselines VALUES(?,?)').run(scope, latest.snapshotId);
    return { view: pathToFileURL(output).href, changes: rows.length, baselineCreated: first };
  });
}
