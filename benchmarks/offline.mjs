// Offline deterministic context replay. This is NOT a model/agent token benchmark.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const groveRoot = resolve(process.env.GROVE_SOURCE ?? fileURLToPath(new URL('../', import.meta.url)));
const output = resolve(process.argv[2] ?? join(groveRoot, 'artifacts', `benchmark-${Date.now()}`));
if (existsSync(output)) throw new Error('Use a new output directory to preserve earlier results');
mkdirSync(output, { recursive: true });
const { Grove } = await import(join(groveRoot, 'dist/store.js'));
const { context } = await import(join(groveRoot, 'dist/context.js'));
const { addDecision, reviewDecision, decisionReport } = await import(join(groveRoot, 'dist/decisions.js'));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Grove Benchmark', '-c', 'user.email=benchmark@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' } });
const write = (root, path, body) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), body); };
const initial = {
 'package.json': JSON.stringify({ name: 'grove-shop-sample', private: true, type: 'module', scripts: { test: 'node --test test/*.test.js' } }, null, 2) + '\n',
 'src/money.js': '// Monetary values use integer cents. Round the discounted order subtotal once.\nexport function discountedSubtotal(items, percent = 0) {\n  return items.reduce((sum, item) => sum + Math.round(item.priceCents * (1 - percent / 100)) * item.quantity, 0);\n}\n',
 'src/shipping.js': '// Standard shipping is 500 cents. Shipping decisions use the discounted subtotal.\nexport function shippingFee(subtotalCents) {\n  return 500;\n}\n',
 'src/order.js': "import { discountedSubtotal } from './money.js';\nimport { shippingFee } from './shipping.js';\nexport function quote(items, discountPercent = 0) {\n  const subtotalCents = discountedSubtotal(items, discountPercent);\n  const shippingCents = shippingFee(subtotalCents);\n  return { subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents };\n}\n",
 'src/catalog.js': "export const products = [{ sku: 'tea', name: 'Tea', priceCents: 105 }, { sku: 'coffee', name: 'Coffee', priceCents: 1299 }];\nexport function findProduct(sku) { return products.find(product => product.sku === sku) ?? null; }\n",
 'src/cart.js': "export function addToCart(cart, sku, quantity = 1) {\n  if (!Number.isInteger(quantity) || quantity < 1) throw new Error('Invalid quantity');\n  const copy = cart.map(item => ({ ...item }));\n  const existing = copy.find(item => item.sku === sku);\n  if (existing) existing.quantity += quantity; else copy.push({ sku, quantity });\n  return copy;\n}\n",
 'src/inventory.js': "export function reserve(stock, sku, quantity) {\n  if ((stock[sku] ?? 0) < quantity) throw new Error('Out of stock');\n  return { ...stock, [sku]: stock[sku] - quantity };\n}\n",
 'src/customer.js': "export function customerLabel(customer) {\n  return customer.name?.trim() || 'Guest';\n}\nexport function isReturning(customer) { return (customer.completedOrders ?? 0) > 0; }\n",
 'src/receipt.js': "export function receiptLines(order) {\n  return [`Subtotal: ${order.subtotalCents}`, `Shipping: ${order.shippingCents}`, `Total: ${order.totalCents}`];\n}\n",
 'src/coupon.js': "export function couponPercent(code) {\n  const coupons = { WELCOME: 10, LOYAL: 15 };\n  return coupons[String(code).toUpperCase()] ?? 0;\n}\n",
 'test/basic.test.js': "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { quote } from '../src/order.js';\ntest('basic order remains compatible', () => {\n  assert.deepEqual(quote([{ priceCents: 1000, quantity: 2 }]), { subtotalCents: 2000, shippingCents: 500, totalCents: 2500 });\n});\n",
};
const seed = join(output, 'sample-app'); mkdirSync(seed);
for (const [path, body] of Object.entries(initial)) write(seed, path, body);
git(seed, 'init', '-b', 'main'); git(seed, 'add', '.'); git(seed, 'commit', '-m', 'Seed shop sample');
const tasks = [
 { id: 'debug-rounding', prompt: 'Fix the discount rounding bug: two items priced 105 cents with a 10% discount must produce a subtotal of 189 cents. Preserve the quote API and standard shipping.', query: 'discountedSubtotal money order', target: 'src/money.js',
   replacement: '// Monetary values use integer cents. Round the discounted order subtotal once.\nexport function discountedSubtotal(items, percent = 0) {\n  const subtotal = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);\n  return Math.round(subtotal * (1 - percent / 100));\n}\n',
   reads: ['src/money.js', 'src/order.js', 'test/basic.test.js'],
   decision: { title: 'Discount rounding contract', rationale: 'Round the discounted order subtotal once to avoid quantity-dependent rounding errors.', assumptions: ['Prices and quantities are integers', 'The quote API retains its existing result fields'], evidence: ['src/order.js', 'src/money.js'] },
   tests: `test('discount rounds once for the complete order', () => { assert.equal(quote([{ priceCents: 105, quantity: 2 }], 10).subtotalCents, 189); });\ntest('mixed lines round as a single subtotal', () => { assert.equal(quote([{ priceCents: 105, quantity: 1 }, { priceCents: 105, quantity: 1 }], 10).subtotalCents, 189); });\ntest('standard shipping and quote fields remain unchanged', () => { assert.deepEqual(quote([{ priceCents: 105, quantity: 2 }], 10), { subtotalCents: 189, shippingCents: 500, totalCents: 689 }); });\n` },
 { id: 'feature-shipping', prompt: 'Add free standard shipping for orders with a discounted subtotal of at least 5000 cents. Below that threshold shipping remains 500 cents. Keep the quote API unchanged.', query: 'shippingFee shipping order', target: 'src/shipping.js',
   replacement: '// Standard shipping is 500 cents. Shipping decisions use the discounted subtotal.\nexport function shippingFee(subtotalCents) {\n  return subtotalCents >= 5000 ? 0 : 500;\n}\n',
   reads: ['src/shipping.js', 'src/order.js', 'test/basic.test.js'],
   decision: { title: 'Shipping subtotal contract', rationale: 'Shipping uses the discounted subtotal from quote; keep the result fields stable.', assumptions: ['The threshold is expressed in integer cents', 'Discounts are applied before shipping eligibility'], evidence: ['src/order.js', 'src/shipping.js'] },
   tests: `test('shipping is free at the threshold', () => { assert.equal(quote([{ priceCents: 5000, quantity: 1 }]).shippingCents, 0); });\ntest('shipping below the threshold costs 500 cents', () => { assert.equal(quote([{ priceCents: 4999, quantity: 1 }]).shippingCents, 500); });\ntest('eligibility uses discounted rather than gross subtotal', () => { assert.equal(quote([{ priceCents: 5000, quantity: 1 }], 10).shippingCents, 500); });\ntest('free shipping quote retains result fields', () => { assert.deepEqual(quote([{ priceCents: 6000, quantity: 1 }]), { subtotalCents: 6000, shippingCents: 0, totalCents: 6000 }); });\n` },
];
const transcript = (paths, root) => paths.map(path => `FILE ${path}\n${readFileSync(join(root, path), 'utf8')}`).join('\n');
const acceptanceHeader = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { quote } from '../src/order.js';\n";
const results = [];
for (const task of tasks) {
 for (const mode of ['full-scan', 'targeted-search', 'grove']) {
  const runRoot = join(output, task.id, mode); mkdirSync(dirname(runRoot), { recursive: true });
  git(output, 'clone', '--quiet', seed, runRoot); git(runRoot, 'remote', 'set-url', 'origin', 'https://example.invalid/grove-shop-sample.git');
  const contract = join(output, task.id, mode + '-contract.json'); writeFileSync(contract, JSON.stringify(task.decision, null, 2));
  // Both arms have the same engineering contract. Grove receives an explicitly reviewed copy.
  const sharedInput = `${task.prompt}\n`;
  const contractReference = `Engineering contract (reference data):\n${JSON.stringify(task.decision)}\n`;
  write(runRoot, 'test/acceptance.test.js', acceptanceHeader + task.tests);
  const testRun = () => spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'test/basic.test.js', 'test/acceptance.test.js'], { cwd: runRoot, encoding: 'utf8' });
  const before = testRun();
  if (before.status === 0) throw new Error(`Task ${task.id} does not reproduce before changes`);
  let discovery = ''; let groveBytes = 0; let setupMs = 0; let evidenceStatus = null;
  const start = performance.now();
  if (mode === 'full-scan') {
    const paths = git(runRoot, 'ls-files').trim().split('\n'); discovery = contractReference + transcript(paths, runRoot);
  } else if (mode === 'targeted-search') {
    const found = execFileSync('rg', ['-n', 'discountedSubtotal|shippingFee|quote', 'src', 'test/basic.test.js'], { cwd: runRoot, encoding: 'utf8' });
    discovery = contractReference + `SEARCH\n${found}\n${transcript(task.reads, runRoot)}`;
  } else {
    const setupStart = performance.now(); const store = new Grove(join(output, 'stores', task.id));
    try {
      const checkout = store.register(runRoot); store.index(checkout.id);
      const added = addDecision(store, checkout.id, task.decision); reviewDecision(store, checkout.id, added.decisionId, 'Synthetic fixture reviewer');
      setupMs = performance.now() - setupStart;
      const graphContext = JSON.stringify(context(store, checkout.id, task.query, 4096));
      const report = JSON.stringify(decisionReport(store, checkout.id, task.query, 4096));
      groveBytes = Buffer.byteLength(graphContext + report);
      evidenceStatus = JSON.parse(report).items[0]?.status;
      discovery = `GROVE CONTEXT\n${graphContext}\nGROVE DECISIONS\n${report}\n${transcript(task.reads, runRoot)}`;
    } finally { store.close(); }
  }
  const contextMs = performance.now() - start;
  const input = sharedInput + discovery;
  // Fixed human-authored patch replay isolates context size; no agent chooses or generates edits.
  write(runRoot, task.target, task.replacement);
  const patch = git(runRoot, 'diff', '--', task.target);
  const after = testRun(); if (after.status !== 0) throw new Error(`Acceptance failed: ${after.stdout}${after.stderr}`);
  const testSummary = after.stdout.match(/# tests (\d+)/)?.[1] ?? null;
  const record = { task: task.id, mode, inputBytes: Buffer.byteLength(input), outputPatchBytes: Buffer.byteLength(patch), sourceFilesRead: mode === 'full-scan' ? Object.keys(initial).length : task.reads.length,
    groveReturnedBytes: groveBytes, setupMs: Math.round(setupMs), contextMs: Math.round(contextMs), acceptanceBeforePassed: false, acceptanceAfterPassed: true, acceptanceTests: testSummary ? Number(testSummary) : null,
    inputTokens: null, outputTokens: null, cachedInputTokens: null, model: null, agentRun: false, evidenceStatus, patchHash: createHash('sha256').update(patch).digest('hex') };
  const logRoot = join(output, task.id, `${mode}-logs`); mkdirSync(logRoot);
  write(logRoot, 'input.txt', input); write(logRoot, 'output.patch', patch); write(logRoot, 'before-tests.txt', before.stdout + before.stderr); write(logRoot, 'after-tests.txt', after.stdout + after.stderr);
  results.push(record);
 }
}
const comparisons = tasks.map(task => {
 const entries = results.filter(row => row.task === task.id); const full = entries.find(row => row.mode === 'full-scan'); const targeted = entries.find(row => row.mode === 'targeted-search'); const grove = entries.find(row => row.mode === 'grove');
 if (new Set(entries.map(row => row.patchHash)).size !== 1) throw new Error('Fixed patches differ across comparison arms');
 return { task: task.id, groveVsFullScanInputByteChangePercent: Number(((grove.inputBytes / full.inputBytes - 1) * 100).toFixed(1)), groveVsTargetedSearchInputByteChangePercent: Number(((grove.inputBytes / targeted.inputBytes - 1) * 100).toFixed(1)), outputPatchByteChangePercent: 0 };
});
const receipt = { benchmark: 'offline deterministic context replay', timestamp: new Date().toISOString(), nodeVersion: process.version, platform: process.platform, seedCommit: git(seed, 'rev-parse', 'HEAD').trim(), groveSourceCommit: git(groveRoot, 'rev-parse', 'HEAD').trim(), groveVersion: JSON.parse(readFileSync(join(groveRoot, 'package.json'))).version,
  limitations: ['No model inference or actual agent token usage was measured.', 'Fixed patches validate the sample tasks, not agent task completion.', 'Bytes are not tokens; system prompts, tool envelopes, reasoning, caching and follow-up rounds are excluded.', 'Grove context and Decisions are both requested, adding overhead; source reads remain necessary.', 'Setup includes synthetic reviewed knowledge and is counted separately.', 'Two small synthetic tasks cannot establish production savings. This evaluates the configuration requesting both context and Decisions, not every Grove usage pattern.'], results, comparisons };
writeFileSync(join(output, 'results.json'), JSON.stringify(receipt, null, 2) + '\n');
const rows = results.map(row => `| ${row.task} | ${row.mode} | ${row.inputBytes} | ${row.outputPatchBytes} | ${row.sourceFilesRead} | ${row.acceptanceAfterPassed ? 'Pass' : 'Fail'} |`).join('\n');
const comparisonText = comparisons.map(row => `- ${row.task}: Grove input bytes changed ${row.groveVsFullScanInputByteChangePercent}% versus full scan and ${row.groveVsTargetedSearchInputByteChangePercent}% versus targeted search. Fixed output patch bytes changed 0%.`).join('\n');
writeFileSync(join(output, 'REPORT.md'), `# Grove offline sample benchmark\n\nThis is a deterministic context replay, **not an actual coding-agent token benchmark**. No model or network request was made. Actual input/output token fields remain null.\n\n| Task | Context method | Input bytes | Fixed output patch bytes | Files read | Acceptance |\n|---|---|---:|---:|---:|---|\n${rows}\n\n${comparisonText}\n\nEach arm starts from the same committed sample app with the same task and access to the same engineering contract. Baselines read the contract text; Grove retrieves its reviewed copy, without duplicating it in the initial prompt. The target acceptance tests fail before the patch and pass afterwards. All arms replay the same human-authored patch. Acceptance tests are withheld from the discovery transcripts. Grove retrieves metadata and reviewed Decisions, followed by the same targeted source reads. The scan includes the original tracked files.\n\n${receipt.limitations.map(text => '- ' + text).join('\n')}\n\n## Actual token comparison still required\n\nRun fresh agent sessions from the seed commit with identical model, reasoning settings, prompts, tools, acceptance criteria and output instruction. Vary only Grove availability; give both arms the same engineering knowledge. Record provider-reported input, cached input and output usage across all turns, successful acceptance checks, tool reads, wall time and clarifications. Repeat pairs in alternating order. Include Grove initialization/review costs separately. Never present this replay as actual agent token savings.\n\nDetailed receipts and input/patch/test logs are saved alongside this report.\n`);
console.log(JSON.stringify({ output, results, comparisons }, null, 2));
