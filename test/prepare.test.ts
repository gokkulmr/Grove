import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Grove } from '../src/store.ts';
import { preparePrompt } from '../src/prepare.ts';
import { addDecision, reviewDecision, decisionReport, decisionBrief } from '../src/decisions.ts';
function git(root: string, ...args: string[]) { return execFileSync('git', ['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args], { cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'} }); }
function fixture(t: any) {
 const root=mkdtempSync(join(tmpdir(),'grove-prepare-'));const repo=join(root,'repo');mkdirSync(repo);git(repo,'init','-b','main');
 writeFileSync(join(repo,'app.ts'),"import { retry } from './retry';\nexport const result = retry();\n");
 writeFileSync(join(repo,'retry.ts'),'export function retry() { return "SOURCE_BODY_MARKER"; }\n');
 writeFileSync(join(repo,'app.test.ts'),"import { result } from './app';\nexport const testResult = result;\n");
 writeFileSync(join(repo,'unrelated.ts'),'export const other = "UNRELATED_BODY";\n');
 git(repo,'add','.');git(repo,'commit','-m','seed');
 const store=new Grove(join(root,'store'));const id=store.register(repo).id;
 const decision=addDecision(store,id,{ title:'Retry contract',rationale:'Retries must remain bounded.',assumptions:['Requests remain idempotent'],evidence:['app.ts'],branches:['main'] });reviewDecision(store,id,decision.decisionId,'Reviewer');
 t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});return {root,repo,store,id};
}
test('preflight preserves intent, includes complete source and relevant tests only with opt-in',t=>{
 const {store,id}=fixture(t);const prompt='Fix retry handling';
 assert.throws(()=>preparePrompt(store,id,prompt,{includeSource:'false' as any}),/boolean/);
 const metadata=preparePrompt(store,id,prompt);assert.doesNotMatch(metadata.preparedPrompt,/SOURCE_BODY_MARKER/);
 const result=preparePrompt(store,id,prompt,{includeSource:true});assert.ok(result.preparedPrompt.startsWith(prompt+'\n'));
 assert.match(result.preparedPrompt,/SOURCE_BODY_MARKER/);assert.match(result.preparedPrompt,/app.test.ts/);assert.doesNotMatch(result.preparedPrompt,/UNRELATED_BODY/);
 assert.equal(result.includedReferences,1);assert.equal(result.includedFiles,3);assert.equal(result.bytes,Buffer.byteLength(result.preparedPrompt));
 assert.doesNotMatch(JSON.stringify(store.db.prepare('SELECT facts_json FROM snapshot_facts').all()),/SOURCE_BODY_MARKER/);
});
test('preflight excludes candidate, stale and out-of-branch decision text',t=>{
 const {repo,store,id}=fixture(t);addDecision(store,id,{title:'Retry candidate',rationale:'CANDIDATE_ONLY',assumptions:['Unconfirmed'],evidence:['retry.ts']});
 let r=preparePrompt(store,id,'Fix retry');assert.doesNotMatch(r.preparedPrompt,/CANDIDATE_ONLY/);assert.equal(r.reviewRequired,1);
 writeFileSync(join(repo,'retry.ts'),'export function retry() { return 8; }\n');
 r=preparePrompt(store,id,'Fix retry',{includeSource:true});assert.equal(r.includedReferences,0);assert.ok(r.reviewRequired>=1);assert.doesNotMatch(r.preparedPrompt,/Retries must remain bounded/);
 git(repo,'switch','-c','feature');r=preparePrompt(store,id,'Fix retry');assert.equal(r.includedReferences,0);
});
test('preflight respects source policy, symlink exclusions and untracked files',t=>{
 const {repo,store,id}=fixture(t);writeFileSync(join(repo,'retry-secret.ts'),'export const retry = "UNTRACKED_SECRET";');symlinkSync('retry.ts',join(repo,'retry-link.ts'));git(repo,'add','retry-link.ts');
 writeFileSync(join(store.home,'policy.json'),JSON.stringify({denyPrefixes:['retry.ts']}));
 const r=preparePrompt(store,id,'Fix retry',{includeSource:true});assert.doesNotMatch(r.preparedPrompt,/SOURCE_BODY_MARKER|UNTRACKED_SECRET|retry-link.ts/);assert.equal(r.includedReferences,0);
});
test('preflight exposes omissions without clipping source and bounds Unicode prompt bytes',t=>{
 const {repo,store,id}=fixture(t);writeFileSync(join(repo,'retry.ts'),'export function retry() { return "'+ '🌱'.repeat(700)+'"; }\n');
 const r=preparePrompt(store,id,'Fix retry 🌱',{includeSource:true,maxBytes:1024});assert.ok(r.bytes<=1024);assert.ok(r.omitted.files>0);assert.doesNotMatch(r.preparedPrompt,/🌱🌱/);
 assert.throws(()=>preparePrompt(store,id,'🌱'.repeat(300),{maxBytes:1024}),/budget/);
 assert.equal(preparePrompt(store,id,'quuxunmatched').preparedPrompt,'quuxunmatched');
});
test('preflight detects a checkout changing before returning the packet',t=>{
 const {repo,store,id}=fixture(t);const original=store.index.bind(store);let calls=0;
 store.index=(value:string)=>{calls++;if(calls===3)writeFileSync(join(repo,'retry.ts'),'export function retry() { return 99; }\n');return original(value);};
 assert.throws(()=>preparePrompt(store,id,'Fix retry',{includeSource:true}),/changed during preparation/);
});
test('agent decision view reduces audit overhead while retaining change and omission signals',t=>{
 const {repo,store,id}=fixture(t);
 let brief=decisionBrief(store,id,'retry');const audit=decisionReport(store,id,'retry');
 assert.ok(Buffer.byteLength(JSON.stringify(brief))<Buffer.byteLength(JSON.stringify(audit))*0.65);
 assert.equal(brief.items[0].status,'reviewed-evidence-matching');assert.doesNotMatch(JSON.stringify(brief),/reviewedAt|reviewer|snapshotId/);
 writeFileSync(join(repo,'retry.ts'),'export function retry() { return 99; }\n');brief=decisionBrief(store,id,'retry',1024);
 assert.equal(brief.items[0].status,'needs-review');assert.equal(brief.items[0].changes[0].path,'retry.ts');assert.ok(Buffer.byteLength(JSON.stringify(brief))<=1024);
});
