import { get } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Grove } from '../src/store.ts';

test('dashboard serves private cross-repository comparisons from live SQLite', async t => {
  const root = mkdtempSync(join(tmpdir(),'grove-board-'));
  const home = join(root,'store');
  const store = new Grove(home);
  t.after(() => { store.close(); rmSync(root,{force:true,recursive:true}); });
  const ids = ['one','two'].map(name => {
    const dir = join(root,name);
    mkdirSync(dir);
    execFileSync('git',['init','-q',dir]);
    writeFileSync(join(dir,'module.ts'),'export const privateSource = 1;');
    execFileSync('git',['-C',dir,'add','module.ts']);
    const checkout = store.register(dir);
    store.index(checkout.id);
    return checkout;
  });
  const child = spawn(process.execPath,['src/cli.ts','dashboard','--home',home],{stdio:['ignore','pipe','pipe']});
  t.after(async () => { if(child.exitCode === null && !child.signalCode) {const done=once(child,'exit'); child.kill(); await done;} });
  const [chunk] = await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server exited before listening');})]);
  const homeUrl = String(chunk).match(/http:\/\/localhost:\d+\//)![0];
  const landing = await fetch(homeUrl);
  assert.equal(landing.status,200);
  const url = landing.url;
  const origin = new URL(url).origin;
  assert.equal((await fetch(origin,{redirect:'manual'})).status,200);
  async function navigate(target: string) {
    const hop = await fetch(target,{redirect:'manual'});
    assert.equal(hop.status,303);
    assert.equal(hop.headers.get('location'),'/');
    const cookie = hop.headers.get('set-cookie')!.split(';')[0];
    return fetch(homeUrl,{headers:{cookie}});
  }
  assert.equal(landing.url,homeUrl);
  const legacyPage = await navigate(homeUrl+'a'.repeat(64)+'?repo='+ids[1].repository_id+'&view=journal');
  assert.ok((await legacyPage.text()).includes(ids[1].path));
  const foreignHostStatus = await new Promise((resolve,reject) => {
    get(origin,{headers:{host:'foreign.example'}},res => { res.resume(); resolve(res.statusCode); }).on('error',reject);
  });
  assert.equal(foreignHostStatus,404);
  assert.equal((await fetch(url,{method:'POST'})).status,404);
  writeFileSync(join(root,'two','module.ts'),'export const privateSource = 2;');
  store.index(ids[1].id);
  const response = await navigate(url+'?repo='+ids[1].repository_id);
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-security-policy')!,/default-src 'none'/);
  const html = await response.text();
  for(const word of ['one','two','Modified','module.ts','Snapshot changed']) assert.ok(html.includes(word),word);
  assert.ok(!html.includes('privateSource'));
  const change = store.db.prepare('SELECT id FROM journal_changes WHERE repository=?').get(ids[1].repository_id)!;
  const post = (repo: string,kind: string) => fetch(url+'?repo='+repo,{method:'POST',redirect:'manual',
    headers:{origin,'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({kind,change:String(change.id),body:'Local <summary> text'}).toString()});
  assert.equal((await post(ids[0].repository_id,'assistant')).status,400);
  for (const kind of ['note','assistant']) assert.equal((await post(ids[1].repository_id,kind)).status,303);
  const notesView = await (await navigate(url+'?repo='+ids[1].repository_id+'&view=notes')).text();
  assert.match(notesView,/Local &lt;summary/);
  const otherView = await (await navigate(url+'?repo='+ids[0].repository_id+'&view=notes')).text();
  assert.doesNotMatch(otherView,/Local &lt;summary/);
  const journal = await (await navigate(url+'?repo='+ids[1].repository_id)).text();
  assert.match(journal,/Personal note/); assert.match(journal,/Assistant response/); assert.match(journal,/Local &lt;summary&gt; text/);
  assert.doesNotMatch(await (await navigate(url+'?repo='+ids[0].repository_id)).text(),/Local &lt;summary/);
  store.index(ids[1].id);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM journal_changes').get()?.n,1);
});
