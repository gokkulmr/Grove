import { initializeJournal } from './journal.ts';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { loadPolicy, policyKey } from './policy.ts';

function esc(value: unknown) {
  return String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
const css = `*{box-sizing:border-box}body{margin:0;background:#f5f5ef;color:#19382c;font:15px/1.5 system-ui}header{padding:16px 4vw;background:#173e32;color:white;font-weight:650}main{display:grid;grid-template-columns:minmax(15rem,25%) 1fr;gap:2rem;margin:2rem 4vw}nav,article{min-width:0}a{color:#176547;overflow-wrap:anywhere}nav a{display:block;padding:10px 0;border-bottom:1px solid #d4dfd4}section{padding:1rem 1.3rem;margin:1rem 0;background:white;border:1px solid #d3ddd3;border-radius:10px;overflow-wrap:anywhere}h1,h2,h3{line-height:1.2}h2{font-size:18px}small{color:#56695c}summary{cursor:pointer}ul{padding-left:1.3rem}@media(max-width:700px){main{display:block}}`;
const workspaceStyle = `
:root{color-scheme:light}body{background:#fbfcfa;color:#24342e}header{height:54px;padding:14px 24px;background:#203e34;letter-spacing:.02em}
main{display:grid;grid-template-columns:260px minmax(0,1fr);gap:0;margin:0;min-height:calc(100vh - 54px)}
nav{background:#edf1eb;border-right:1px solid #d3ddd3;padding:22px 14px;position:sticky;top:0;align-self:start;height:100vh;overflow:auto}
nav h2{font-size:13px;margin:0 10px 15px}nav a{padding:10px 12px;border:0;border-radius:8px;text-decoration:none;margin:3px 0;color:#31463b}nav a:hover,.tabs a:hover{background:#e0e8df}
nav a[aria-current=page]{background:#d6e5d7;box-shadow:inset 3px 0 #397754}nav small{font-size:11px}
article{width:100%;max-width:1080px;padding:32px clamp(20px,4vw,68px)}article h1{font-size:clamp(27px,4vw,42px);margin:8px 0}
.tabs{display:flex;flex-wrap:wrap;gap:6px;border-bottom:1px solid #cad7cb;margin:22px 0}.tabs a{color:#384d40;text-decoration:none;padding:8px 12px}.tabs a[aria-current=page]{border-bottom:3px solid #347151;font-weight:650}
section{padding:18px 22px;border-radius:12px}section>h2:first-child{margin-top:0}details{padding:9px 0}textarea{padding:12px;font:inherit;border:1px solid #95aa9c;border-radius:8px}button{padding:8px 16px;background:#285d43;color:white;border:0;border-radius:6px;cursor:pointer}
@media(max-width:700px){main{display:block}nav{position:static;height:auto;max-height:12rem}nav a{display:inline-block}article{padding:18px}}
`;
function repoName(identity: unknown) {
  return String(identity).replace(/^local-git:/,'').replace(/\/\.git$/,'').split('/').filter(Boolean).pop() || String(identity);
}
function page(content: string, refresh = true) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${refresh ? '<meta http-equiv="refresh" content="15">' : ''}<title>Grove workspace</title><style>${css}${workspaceStyle}</style></head><body><header>Grove &nbsp; / &nbsp; Local workspace</header>${content}</body></html>`;
}

function changedFiles(db: DatabaseSync, previous: string, current: string) {
      return db.prepare(`SELECT n.path, CASE WHEN o.path IS NULL THEN 'Added' ELSE 'Modified' END AS state
        FROM files n LEFT JOIN files o ON o.snapshot_id=? AND o.path=n.path
        WHERE n.snapshot_id=? AND (o.path IS NULL OR n.content_hash<>o.content_hash)
        UNION ALL SELECT o.path,'Removed' FROM files o WHERE o.snapshot_id=?
        AND NOT EXISTS(SELECT 1 FROM files n WHERE n.snapshot_id=? AND n.path=o.path) ORDER BY path`).all(previous,current,previous,current);
}
function render(db: DatabaseSync, selection: string | null, policy: string, params: URLSearchParams) {
  const repos = db.prepare('SELECT id,identity FROM repositories ORDER BY identity').all();
  const selected = repos.find(r => r.id === selection) ?? repos[0];
  if (!selected) return page('<main><section><h1>No registered repositories</h1>Run grove init in a checkout.</section></main>');
  const compared = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='checkout_comparisons'").get();
  const observed = compared ? db.prepare(`SELECT c.repository_id,c.branch,p.scope,p.observed_at FROM checkout_comparisons p
    JOIN checkouts c ON c.id=p.checkout_id WHERE p.previous IS NOT NULL AND p.current=c.snapshot_id
    ORDER BY p.observed_at DESC`).all() : [];
  const views = new Map([['journal','Journal'],['files','Checkouts'],['notes','Notes &amp; responses'],['memory','Memory']]);
  const requested = params.get('view') ?? 'journal';
  const view = views.has(requested) ? requested : 'journal';
  const nav = repos.map(r => {
    const last = observed.find(o => o.repository_id === r.id && o.scope === JSON.stringify([r.id,o.branch,policy]));
    return `<a title="${esc(r.identity)}" ${r.id === selected.id ? 'aria-current="page"' : ''} href="?repo=${encodeURIComponent(String(r.id))}&amp;view=${view}"><strong>${esc(repoName(r.identity))}</strong><br><small>${last ? 'Snapshot changed · '+esc(last.observed_at) : 'No comparison yet'}</small></a>`;
  }).join('');
  const id = selected.id;
  const repoQuery = '?repo='+encodeURIComponent(String(id));
  const days = db.prepare(`SELECT date(at,'localtime') day FROM journal_changes WHERE repository=? AND policy=?
    UNION SELECT date(at,'localtime') FROM journal_notes WHERE repository=? ORDER BY day DESC`).all(id,policy,id);
  const day = params.get('day') ?? String(days[0]?.day ?? '');
  const journalUrl = repoQuery+'&amp;day='+encodeURIComponent(day);
  if (params.has('compose')) {
    const kind = params.get('compose') === 'assistant' ? 'assistant' : 'note';
    return page(`<main><nav>${nav}</nav><article><h1>${kind === 'assistant' ? 'Save assistant response' : 'Write a note'}</h1>
      <p>${esc(selected.identity)}</p><form method="post" action="${repoQuery}">
      <input type="hidden" name="kind" value="${kind}"><input type="hidden" name="change" value="${esc(params.get('change') ?? '')}">
      <label>${kind === 'assistant' ? 'Paste the completion summary' : 'Your note'}<br><textarea required maxlength="16000" rows="12" style="width:100%" name="body"></textarea></label>
      <p><button>Save locally</button> · <a href="${journalUrl}">Cancel</a></p></form></article></main>`,false);
  }
  const compose = (change = '') => `<a href="${journalUrl}&amp;compose=note${change}">Write a note</a> · <a href="${journalUrl}&amp;compose=assistant${change}">Save assistant response</a>`;
  const entries = db.prepare(`SELECT id,at,branch,checkout,previous,current FROM journal_changes
    WHERE repository=? AND policy=? AND date(at,'localtime')=? ORDER BY at DESC,id DESC`).all(id,policy,day);
  const written = db.prepare(`SELECT n.*,date(j.at,'localtime') change_day FROM journal_notes n
    LEFT JOIN journal_changes j ON j.id=n.change_id WHERE n.repository=? AND date(n.at,'localtime')=? ORDER BY n.at DESC,n.id DESC`).all(id,day);
  const journal = `<section><h2>Repository journal</h2><p>${compose()}</p><p>${days.map(d=>`<a href="${repoQuery}&amp;day=${esc(d.day)}">${esc(d.day)}</a>`).join(' · ')}</p>
    <h3>${esc(day || 'No entries yet')}</h3>${entries.map(e=>`<details id="change-${Number(e.id)}" ${params.get('focus')===String(e.id)?'open':''}><summary>${esc(new Date(String(e.at)).toLocaleTimeString())} · ${esc(e.branch ?? 'Detached HEAD')} · Change #${Number(e.id)}</summary>
    <ul>${changedFiles(db,String(e.previous),String(e.current)).map(f=>'<li>'+esc(f.state)+' · '+esc(f.path)+'</li>').join('') || '<li>No indexed file differences</li>'}</ul>${compose('&amp;change='+Number(e.id))}</details>`).join('')}
    ${written.map(n=>`<h3>${n.kind==='assistant'?'Assistant response':'Personal note'}</h3><small>${esc(new Date(String(n.at)).toLocaleTimeString())}
    ${n.change_id ? ` · <a href="${repoQuery}&amp;day=${esc(n.change_day)}&amp;focus=${Number(n.change_id)}">Change #${Number(n.change_id)}</a>` : ''}</small><p style="white-space:pre-wrap">${String(n.body).split('\n').map(esc).join('\n')}</p>`).join('')}</section>`;
  const cards = view !== 'files' ? '' : db.prepare('SELECT * FROM checkouts WHERE repository_id=? ORDER BY path').all(id).map(c => {
    const scope = JSON.stringify([id,c.branch,policy]);
    const pair = compared && db.prepare('SELECT * FROM checkout_comparisons WHERE checkout_id=? AND scope=? AND current=?').get(c.id,scope,c.snapshot_id);
    let changes = 'Index this checkout twice with a tracked change to see a comparison.';
    if (pair?.previous) {
      const rows = changedFiles(db,String(pair.previous),String(pair.current));
      changes = rows.length ? '<ul>'+rows.map(r => '<li>'+esc(r.state)+' · <code>'+esc(r.path)+'</code></li>').join('')+'</ul>' : 'No indexed file changes.';
    }
    const events = db.prepare('SELECT kind,at FROM events WHERE checkout_id=? ORDER BY id DESC LIMIT 15').all(c.id);
    return `<section><h2>${esc(c.branch ?? 'Detached HEAD')} · ${esc(c.status)}</h2><p>${esc(c.path)}</p><small>Recorded ${esc(c.updated_at)} · HEAD ${esc(String(c.head ?? '').slice(0,12))}</small><h3>Last indexed changes</h3>${changes}<details><summary>Recent checkout activity</summary><ul>${events.map(e=>'<li>'+esc(e.at)+' · '+esc(e.kind)+'</li>').join('')}</ul></details></section>`;
  }).join('');
  const notes = db.prepare('SELECT title,rationale,state FROM decisions WHERE repository_id=? ORDER BY created_at DESC').all(id);
  const memory = db.prepare('SELECT statement,state FROM memories WHERE repository_id=? ORDER BY created_at DESC').all(id);
  const tabs = Array.from(views, ([key,label]) => `<a ${key===view?'aria-current="page"':''} href="${repoQuery}&amp;view=${key}">${label}</a>`).join('');
  let panel = journal;
  if (view === 'files') panel = cards || '<section>No registered checkouts.</section>';
  if (view === 'memory') panel = `<section><h2>Recorded decisions · ${notes.length}</h2>${notes.map(n=>'<details><summary>'+esc(n.title)+' · '+esc(n.state)+'</summary><p>'+esc(n.rationale)+'</p></details>').join('')}</section><section><h2>Repository memory · ${memory.length}</h2>${memory.map(m=>'<p>'+esc(m.statement)+' · '+esc(m.state)+'</p>').join('')}</section>`;
  if (view === 'notes') {
    const all = db.prepare('SELECT kind,at,body FROM journal_notes WHERE repository=? ORDER BY at DESC,id DESC').all(id);
    panel = `<section><h2>Notes and assistant responses</h2><p>${compose()}</p>${all.map(n => `<h3>${n.kind==='note'?'Personal note':'Assistant response'}</h3><small>${esc(new Date(String(n.at)).toLocaleString())}</small><p style="white-space:pre-wrap">${String(n.body).split('\n').map(esc).join('\n')}</p>`).join('') || '<p>No entries saved yet.</p>'}</section>`;
  }
  return page(`<main><nav aria-label="Repositories"><h2>Repositories · ${repos.length}</h2>${nav}</nav><article><h1>${esc(repoName(selected.identity))}</h1><small>${esc(selected.identity)}</small><div class="tabs">${tabs}</div>${panel}</article></main>`);
}

export async function dashboard(home = process.env.GROVE_HOME || process.env.PROJECTG_HOME || join(homedir(), '.projectg')) {
  const path = join(home,'projectg.sqlite');
  const port = Number(process.env.GROVE_DASHBOARD_PORT ?? 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid GROVE_DASHBOARD_PORT');
  const cookie = 'grove_view_' + randomBytes(8).toString('hex');
  function migrate() {
    const db = new DatabaseSync(path);
    try { db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000'); initializeJournal(db); }
    finally { db.close(); }
  }
  if (existsSync(path)) migrate();
  const server = createServer(async (req,res) => {
    const address = server.address();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    if (!address || typeof address === 'string' ||
        !['127.0.0.1:'+address.port,'localhost:'+address.port].includes(req.headers.host ?? '') ||
        req.headers['sec-fetch-site'] === 'cross-site') {
      res.writeHead(404).end(); return;
    }
    const [pathname, query = ''] = (req.url ?? '').split('?');
    const legacy = /^\/[a-f0-9]{64}$/.test(pathname);
    if ((pathname !== '/' && !(legacy && req.method === 'GET')) ||
        !['GET','POST'].includes(req.method ?? '') ||
        (req.method === 'POST' && req.headers.origin !== 'http://'+req.headers.host)) {
      res.writeHead(404).end(); return;
    }
    const navigate = (next: URLSearchParams) => {
      const state = new URLSearchParams();
      for (const key of ['repo','view','day','compose','change','focus']) {
        const value = next.get(key);
        if (value && /^[a-zA-Z0-9_-]{1,64}$/.test(value)) state.set(key,value);
      }
      res.setHeader('Set-Cookie',cookie+'='+encodeURIComponent(state.toString())+'; Path=/; HttpOnly; SameSite=Strict');
      res.writeHead(303,{Location:'/'}).end();
    };
    if (req.method === 'GET' && (query || legacy)) {
      navigate(new URLSearchParams(query)); return;
    }
    let db: DatabaseSync | undefined;
    try {
      res.setHeader('Content-Type','text/html; charset=utf-8');
      if (!existsSync(path)) { res.end(page('<main><section><h1>No Grove store yet</h1>Run grove init in a project to register it.</section></main>')); return; }
      const saved = req.headers.cookie?.split(';').map(c=>c.trim()).find(c=>c.startsWith(cookie+'='));
      const params = new URLSearchParams(req.method === 'POST' ? query : decodeURIComponent(saved?.slice(cookie.length+1) ?? ''));
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/x-www-form-urlencoded') { res.writeHead(415).end(); return; }
        const chunks: Buffer[] = []; let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 200000) { res.writeHead(413).end(); return; }
          chunks.push(chunk);
        }
        const form = new URLSearchParams(Buffer.concat(chunks).toString());
        const body = form.get('body')?.trim(), kind = form.get('kind'), repo = params.get('repo'), change = form.get('change');
        if (!body || body.length>16000 || !repo || !['assistant','note'].includes(kind ?? '')) { res.writeHead(400).end(); return; }
        db = new DatabaseSync(path);
        db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
        if (!db.prepare('SELECT 1 FROM repositories WHERE id=?').get(repo) ||
          (change && !db.prepare('SELECT 1 FROM journal_changes WHERE id=? AND repository=? AND policy=?').get(change,repo,policyKey(loadPolicy(home))))) {
          res.writeHead(400).end(); return;
        }
        db.prepare('INSERT INTO journal_notes(repository,change_id,kind,body,at) VALUES(?,?,?,?,?)').run(repo,change || null,kind!,body,new Date().toISOString());
        db.exec('COMMIT');
        navigate(new URLSearchParams({repo})); return;
      }
      db = new DatabaseSync(path,{readOnly:true});
      db.exec('PRAGMA trusted_schema=OFF; BEGIN');
      const selected = params.get('repo');
      res.end(render(db,selected,policyKey(loadPolicy(home)),params));
    } catch { res.writeHead(503).end('Local store unavailable. Refresh to retry.'); }
    finally { db?.close(); }
  });
  await new Promise<void>((resolve,reject) => {
    server.once('error',reject);
    server.listen(port,'127.0.0.1',resolve);
  });
  const address = server.address();
  if (address && typeof address !== 'string') console.log('Open http://localhost:'+address.port+'/' +' (Ctrl-C to stop)');
}
