import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Grove } from '../src/store.ts';
import { addDecision, reviewDecision, showDecision, decisionReport, readDecision, validateDecision } from '../src/decisions.ts';
import { resolve } from 'node:path';
import { backup, restoreBackup } from '../src/backup.ts';

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
}
function fixture(t: any) {
  const root = mkdtempSync(join(tmpdir(), 'grove-decisions-')); const repo = join(root, 'repo'); mkdirSync(repo);
  git(repo, 'init', '-b', 'main'); git(repo, 'remote', 'add', 'origin', 'https://github.com/example/decisions.git');
  writeFileSync(join(repo, 'app.ts'), "import { retry } from './retry';\nexport const result = retry();\n");
  writeFileSync(join(repo, 'retry.ts'), 'export function retry() { return 3; }\n');
  writeFileSync(join(repo, 'unrelated.ts'), 'export const other = 1;\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-m', 'fixture');
  const store = new Grove(join(root, 'home')); const id = store.register(repo).id;
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  const input = { title: 'Bound retry attempts', rationale: 'Limit load on the downstream service.', assumptions: ['Retries remain idempotent'], evidence: ['app.ts'], branches: ['main'] };
  return { root, repo, store, id, input };
}

test('decision review tracks imported evidence, preserves history and ignores unrelated files', t => {
  const { repo, store, id, input } = fixture(t); const added = addDecision(store, id, input);
  assert.equal(added.trackedEvidence, 2);
  assert.equal(decisionReport(store, id).items[0].status, 'needs-review');
  reviewDecision(store, id, added.decisionId, 'Alice');
  assert.equal(decisionReport(store, id).items[0].status, 'reviewed-evidence-matching');
  writeFileSync(join(repo, 'unrelated.ts'), 'export const other = 99;\n');
  assert.equal(decisionReport(store, id).items[0].status, 'reviewed-evidence-matching');
  writeFileSync(join(repo, 'retry.ts'), 'export function retry() { return 9; }\n');
  const item = decisionReport(store, id).items[0];
  assert.equal(item.status, 'needs-review'); assert.equal(item.applicability, 'unknown');
  assert.deepEqual(item.changes[0], { path: 'retry.ts', reason: 'content-changed', via: ['app.ts', 'retry.ts'], role: 'known-import' });
  reviewDecision(store, id, added.decisionId, 'Bob');
  assert.equal(showDecision(store, id, added.decisionId).history.length, 2);
  assert.equal(decisionReport(store, id).items[0].status, 'reviewed-evidence-matching');
});

test('same-origin clones share decisions while dirty contents and branch scope remain distinct', t => {
  const { root, repo, store, id, input } = fixture(t); const added = addDecision(store, id, input); reviewDecision(store, id, added.decisionId, 'Alice');
  const clone = join(root, 'clone'); git(root, 'clone', repo, clone); git(clone, 'remote', 'set-url', 'origin', 'git@github.com:example/decisions.git');
  const peer = store.register(clone).id;
  assert.equal(decisionReport(store, peer).items[0].status, 'reviewed-evidence-matching');
  writeFileSync(join(clone, 'retry.ts'), 'export function retry() { return 4; }\n');
  assert.equal(decisionReport(store, peer).items[0].status, 'needs-review');
  assert.equal(decisionReport(store, id).items[0].status, 'reviewed-evidence-matching');
  git(clone, 'switch', '-c', 'feature');
  assert.equal(decisionReport(store, peer).items[0].status, 'out-of-scope');
  assert.throws(() => reviewDecision(store, peer, added.decisionId, 'Bob'), /branch scope/);
  git(clone, 'remote', 'set-url', 'origin', 'https://github.com/example/other.git');
  const other = store.register(clone, true).id;
  assert.equal(decisionReport(store, other).matched, 0);
  assert.throws(() => showDecision(store, other, added.decisionId), /Unknown decision/);
});

test('deleted dependencies and unresolved imports trigger review without claiming complete coverage', t => {
  const { repo, store, id, input } = fixture(t); const added = addDecision(store, id, input); reviewDecision(store, id, added.decisionId, 'Alice');
  rmSync(join(repo, 'retry.ts'));
  const item = decisionReport(store, id).items[0];
  assert.equal(item.status, 'needs-review'); assert.equal(item.importResolutionChanged, true); assert.equal(item.coverage, 'partial');
  assert.equal(item.changes[0].reason, 'dependency-removed');
  assert.ok(item.unresolvedImports.some((entry: any) => entry.module === './retry'));
  rmSync(join(repo, 'app.ts'));
  assert.throws(() => reviewDecision(store, id, added.decisionId, 'Alice'), /not an indexed/);
});

test('task-filtered Unicode previews and omission counts obey the serialized byte budget', t => {
  const { store, id, input } = fixture(t);
  for (let i = 0; i < 8; i++) addDecision(store, id, { ...input, title: `Retry ${i}`, rationale: '🌱'.repeat(900), assumptions: Array(5).fill('🌱'.repeat(200)) });
  const report = decisionReport(store, id, 'retry', 4096);
  assert.ok(Buffer.byteLength(JSON.stringify(report)) <= 4096);
  assert.equal(report.matched, 8); assert.equal(report.omitted + report.items.length, 8); assert.ok(report.omitted > 0);
  assert.ok(report.items[0].omittedRationaleChars > 0); assert.equal(report.items[0].omittedAssumptions, 2);
  assert.equal(decisionReport(store, id, 'zzzzmissing').matched, 0);
  assert.ok(Buffer.byteLength(JSON.stringify(decisionReport(store, id, '', 1024))) <= 1024);
  assert.throws(() => decisionReport(store, id, '', 100), /maxBytes/);
});

test('decision JSON rejects unsupported keys, traversal, symlinks and oversized input', t => {
  const { root, input } = fixture(t);
  for (const evidence of [['../secret.ts'], ['/absolute.ts'], ['a\\b.ts'], ['a//b.ts']]) assert.throws(() => validateDecision({ ...input, evidence }));
  assert.throws(() => validateDecision({ ...input, execute: 'command' }));
  const file = join(root, 'decision.json'); writeFileSync(file, JSON.stringify(input)); assert.deepEqual(readDecision(file), input);
  const link = join(root, 'link.json'); symlinkSync(file, link); assert.throws(() => readDecision(link));
  writeFileSync(file, ' '.repeat(65537)); assert.throws(() => readDecision(file), /64 KiB/);
});

test('MCP exposes bounded decision reports and rejects missing queries and checkout overrides', t => {
  const { store, id, input } = fixture(t); addDecision(store, id, input);
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...[{ query: 'retry' }, {}, { query: 'retry', checkout: id }].map((args, i) => ({ jsonrpc: '2.0', id: i + 2, method: 'tools/call', params: { name: 'grove_decisions', arguments: args } })),
  ];
  const responses = execFileSync(process.execPath, [resolve('src/mcp.ts'), '--home', store.home, '--checkout', id], { encoding: 'utf8', input: requests.map(r => JSON.stringify(r)).join('\n') + '\n' }).trim().split('\n').map(line => JSON.parse(line));
  const response = responses[1]; const body = JSON.parse(response.result.content[0].text);
  assert.equal(body.items.length, 1); assert.equal(body.maxBytes, 4096);
  assert.ok(Buffer.byteLength(response.result.content[0].text) <= 4096);
  assert.equal(responses[2].error.code, -32602);
  assert.equal(responses[3].error.code, -32602);
});

test('backups preserve decisions and review history, and CLI requires explicit review confirmation', t => {
  const { root, store, id, input } = fixture(t); const added = addDecision(store, id, input); reviewDecision(store, id, added.decisionId, 'Alice');
  const file = join(root, 'backup.sqlite'); backup(store, file);
  const target = join(root, 'restored'); restoreBackup(file, target); const restored = new Grove(target);
  try { assert.equal(showDecision(restored, id, added.decisionId).history.length, 1); } finally { restored.close(); }
  assert.throws(() => execFileSync(process.execPath, [resolve('src/cli.ts'), 'decision-review', id, added.decisionId, '--reviewer', 'Bob', '--home', store.home], { stdio: 'pipe' }), /requires --reviewer and --confirm/);
  assert.equal(showDecision(store, id, added.decisionId).history.length, 1);
});

test('large dependency closures remain unknown rather than claiming evidence completeness', t => {
  const { store, id, input } = fixture(t); const graph = store.graph(id);
  const synthetic = { ...graph,
    nodes: [{ kind: 'file', path: 'app.ts', content_hash: 'root' }, ...Array.from({ length: 260 }, (_, i) => ({ kind: 'file', path: `dep${i}.ts`, content_hash: `hash${i}` }))],
    edges: Array.from({ length: 260 }, (_, i) => ({ source: 'app.ts', target: `dep${i}.ts`, relation: 'imports' })),
  };
  store.graph = () => synthetic;
  const added = addDecision(store, id, input); reviewDecision(store, id, added.decisionId, 'Alice');
  const report = decisionReport(store, id);
  assert.equal(report.items[0].status, 'unknown'); assert.equal(report.items[0].analysisTruncated, true);
  assert.equal(report.items[0].applicability, 'unknown');
});
