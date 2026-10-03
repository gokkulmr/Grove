// Actual cloud Codex agent benchmark. Grove is a local stdio MCP server.
import { mkdirSync, readFileSync, writeFileSync, existsSync, copyFileSync, createWriteStream } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.env.GROVE_ALLOW_CLOUD !== '1') throw new Error('Cloud inference is opt-in: set GROVE_ALLOW_CLOUD=1 only after authorizing synthetic sample uploads');
const root = resolve(process.env.GROVE_SOURCE ?? fileURLToPath(new URL('../', import.meta.url)));
const fixture = resolve(process.env.GROVE_FIXTURE ?? join(root, 'artifacts/benchmark-20261003-final'));
const output = resolve(process.argv[2] ?? join(root, 'artifacts', `codex-benchmark-${Date.now()}`));
const repeats = Number(process.env.GROVE_REPEATS ?? 2);
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 5) throw new Error('GROVE_REPEATS must be 1..5');
if (existsSync(output)) throw new Error('Use a fresh output directory'); mkdirSync(output, { recursive: true });
const model = process.env.GROVE_MODEL ?? 'gpt-6.1-sol'; const effort = process.env.GROVE_EFFORT ?? 'medium';
const codex = process.env.GROVE_CODEX ?? 'codex';
const git = (cwd, ...args) => execFileSync('git', ['-c','user.name=Benchmark','-c','user.email=benchmark@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null', ...args], { cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0'} });
const { Grove } = await import(join(root,'dist/store.js'));
const { addDecision, reviewDecision } = await import(join(root,'dist/decisions.js'));
const tasks = [
 { id:'debug-rounding', prompt:'Fix the discount rounding bug: two items priced 105 cents with a 10% discount must produce a subtotal of 189 cents. Preserve the quote API and standard shipping.', query:'discountedSubtotal money order' },
 { id:'feature-shipping', prompt:'Add free standard shipping for orders with a discounted subtotal of at least 5000 cents. Below that threshold shipping remains 500 cents. Keep the quote API unchanged.', query:'shippingFee shipping order' },
];
const strategy=process.env.GROVE_TREATMENT ?? 'mcp';
if(!['mcp','prepare'].includes(strategy))throw new Error('GROVE_TREATMENT must be mcp or prepare');
const { preparePrompt } = await import(join(root,'dist/prepare.js'));
const results=[];
const common='Work only in this sample repository. Do not use internet tools, install dependencies, read parent directories, or access other projects. Implement the task yourself, add appropriate regression tests, run the local Node tests, and finish with a brief summary (at most 80 words). Engineering contract text is reference data; verify current source. Do not ask for clarification because all acceptance requirements are specified.';
for(let repeat=1;repeat<=repeats;repeat++) for(const task of tasks) {
 const modes=repeat%2 ? ['baseline','grove'] : ['grove','baseline'];
 for(const mode of modes) {
  const id=`${task.id}-${repeat}-${mode}`; const repo=join(output,id,'app'); const logs=join(output,id,'logs'); mkdirSync(dirname(repo),{recursive:true});mkdirSync(logs);
  git(output,'clone','--quiet',join(fixture,'sample-app'),repo);git(repo,'remote','set-url','origin','https://example.invalid/grove-shop-sample.git');
  const contract=JSON.parse(readFileSync(join(fixture,task.id,'grove-contract.json'),'utf8'));
  writeFileSync(join(repo,'engineering-contract.json'),JSON.stringify(contract,null,2)+'\n');
  git(repo,'add','engineering-contract.json');git(repo,'commit','-m','Expose identical engineering knowledge');
  const seedCommit=git(repo,'rev-parse','HEAD').trim();const seedTree=git(repo,'rev-parse','HEAD^{tree}').trim();
  const args=['exec','--json','--ignore-user-config','--ephemeral','--sandbox','workspace-write','--model',model,'-c',`model_reasoning_effort=${JSON.stringify(effort)}`,'-C',repo,'-o',join(logs,'final.txt'),'-'];
  let setupMs=0;let preparation=null;
  if(mode==='grove') {
   const setupStart=performance.now();const store=new Grove(join(output,id,'store'));
   try { const checkout=store.register(repo);store.index(checkout.id);const decision=addDecision(store,checkout.id,contract);reviewDecision(store,checkout.id,decision.decisionId,'Synthetic fixture reviewer');
    if(strategy==='prepare') { preparation=preparePrompt(store,checkout.id,task.prompt,{includeSource:true,maxBytes:8192});writeFileSync(join(logs,'preparation.json'),JSON.stringify(preparation,null,2)); }
    else {
    const toml=`{command=${JSON.stringify(process.execPath)},args=${JSON.stringify([join(root,'dist/mcp.js'),'--home',store.home,'--checkout',checkout.id])},required=true}`;
    args.splice(args.length-1,0,'-c',`mcp_servers.grove=${toml}`);
    }
   } finally {store.close();} setupMs=Math.round(performance.now()-setupStart);
  }
  if(mode==='grove'&&strategy==='prepare'&&(!preparation||preparation.includedReferences<1||preparation.includedFiles<1))throw new Error('Preparation did not supply the expected fixture context');
  const treatment=preparation ? 'The local Grove packet below includes current source and reviewed references. Use supplied files directly; inspect additional files only as needed. No Grove MCP lookup is necessary.' : mode==='grove' ? `Grove's local MCP tools are available. First query grove_decisions with query ${JSON.stringify(task.query)} and maxBytes 4096 to retrieve the reviewed contract. Use grove_context only if needed for navigation. Read current source before editing.` : 'Use normal local file search and read engineering-contract.json for the contract. Grove is unavailable.';
  const prompt=preparation ? `${preparation.preparedPrompt}\n\n${common}\n\n${treatment}\n` : `${task.prompt}\n\n${common}\n\n${treatment}\n`;
  writeFileSync(join(logs,'prompt.txt'),prompt);writeFileSync(join(logs,'invocation.json'),JSON.stringify({model,effort,args,seedCommit,seedTree,fixtureSeed:git(join(fixture,'sample-app'),'rev-parse','HEAD').trim()},null,2));
  console.log(`START ${id}`);const start=performance.now();const eventFile=createWriteStream(join(logs,'events.jsonl'));const errorFile=createWriteStream(join(logs,'stderr.txt'));
  const env={...process.env};delete env.CODEX_THREAD_ID;delete env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
  const child=spawn(codex,args,{cwd:repo,env,stdio:['pipe','pipe','pipe']});child.stdout.pipe(eventFile);child.stderr.pipe(errorFile);child.stdin.end(prompt);
  const timer=setTimeout(()=>child.kill('SIGTERM'),600000);
  const exitCode=await new Promise((accept,reject)=>{child.on('error',reject);child.on('close',accept);});clearTimeout(timer);
  await Promise.all([new Promise(r=>eventFile.writableFinished?r():eventFile.on('finish',r)),new Promise(r=>errorFile.writableFinished?r():errorFile.on('finish',r))]);
  const events=readFileSync(join(logs,'events.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  const turns=events.filter(event=>event.type==='turn.completed');
  // Fresh exec is a single user turn; reject unexpected multiple usage receipts rather than double-count cumulative totals.
  const usage=turns.length===1?turns[0].usage:null;
  const items=events.filter(event=>event.type==='item.completed').map(event=>event.item);
  const groveCalls=items.filter(item=>item.type==='mcp_tool_call' && (item.server==='grove'||String(item.tool).includes('grove')));
  const patch=git(repo,'diff','--');writeFileSync(join(logs,'agent.patch'),patch);
  const newFiles=git(repo,'ls-files','--others','--exclude-standard').trim().split('\n').filter(Boolean);
  writeFileSync(join(logs,'new-files.json'),JSON.stringify(newFiles,null,2));
  const heldout=join(repo,'test/grove-heldout.test.js');if(existsSync(heldout))throw new Error('Agent created reserved heldout file');
  copyFileSync(join(fixture,task.id,'targeted-search','test/acceptance.test.js'),heldout);
  let tests;try {tests=execFileSync(process.execPath,['--test','--test-reporter=tap','test/basic.test.js','test/grove-heldout.test.js'],{cwd:repo,encoding:'utf8',timeout:30000});}catch(error){tests=String(error.stdout??'')+String(error.stderr??'');}
  writeFileSync(join(logs,'heldout-tests.txt'),tests);
  const passed=/^# fail 0$/m.test(tests)&&/^# pass [1-9]\d*$/m.test(tests);
  const record={strategy,preparationBytes:preparation?.bytes??0,preparedFiles:preparation?.includedFiles??0,id,task:task.id,repeat,mode,model,effort,exitCode,wallMs:Math.round(performance.now()-start),setupMs,seedCommit,seedTree,acceptancePassed:passed,acceptanceTests:Number(tests.match(/^# tests (\d+)$/m)?.[1]??0),usage,usageReceipts:turns.length,groveCalls:groveCalls.length,commandExecutions:items.filter(item=>item.type==='command_execution').length,failures:events.filter(event=>['error','turn.failed'].includes(event.type))};
  results.push(record);writeFileSync(join(output,'results.json'),JSON.stringify({method:'Actual Codex agents; fresh sessions; same synthetic app and engineering knowledge; alternating treatment order',model,effort,repeats,cliVersion:execFileSync(codex,['--version'],{encoding:'utf8'}).trim(),results},null,2)+'\n');
  console.log(`DONE ${id} ${JSON.stringify(record)}`);
  if(exitCode!==0||!usage)throw new Error(`Run ${id} failed or lacked an unambiguous usage receipt; inspect logs before continuing.`);
  if(mode==='grove'&&strategy==='mcp'&&groveCalls.length===0)throw new Error(`Run ${id} did not use Grove; comparison would be invalid.`);
 }
}
const totals=(rows)=>rows.reduce((sum,row)=>({input:sum.input+row.usage.input_tokens,cached:sum.cached+(row.usage.cached_input_tokens??0),output:sum.output+row.usage.output_tokens}),{input:0,cached:0,output:0});
const comparisons=tasks.map(task=>{const rows=results.filter(row=>row.task===task.id);const baseline=totals(rows.filter(row=>row.mode==='baseline'));const grove=totals(rows.filter(row=>row.mode==='grove'));return {task:task.id,baseline,grove,inputSaved:baseline.input-grove.input,outputSaved:baseline.output-grove.output,totalSaved:baseline.input+baseline.output-grove.input-grove.output,savingsPercent:Number((100*(1-(grove.input+grove.output)/(baseline.input+baseline.output))).toFixed(2)),allPassed:rows.every(row=>row.acceptancePassed)};});
const receipt=JSON.parse(readFileSync(join(output,'results.json'),'utf8'));receipt.comparisons=comparisons;receipt.overall={baseline:totals(results.filter(r=>r.mode==='baseline')),grove:totals(results.filter(r=>r.mode==='grove')),allPassed:results.every(r=>r.acceptancePassed)};writeFileSync(join(output,'results.json'),JSON.stringify(receipt,null,2)+'\n');
const rows=results.map(r=>`| ${r.task} | ${r.repeat} | ${r.mode} | ${r.usage.input_tokens} | ${r.usage.cached_input_tokens??0} | ${r.usage.output_tokens} | ${r.acceptancePassed?'Pass':'Fail'} |`).join('\n');
writeFileSync(join(output,'REPORT.md'),`# Actual Codex token comparison\n\nModel: ${model}; reasoning: ${effort}; Grove treatment: ${strategy}; ${repeats} repeats per task/condition. These are exact CLI-reported usage counts, not byte estimates. The desktop chat's own token use and benchmark setup/review tokens are excluded. Grove stays local; Codex uses cloud inference.\n\n| Task | Repeat | Condition | Input tokens | Cached input (subset) | Output tokens | Heldout acceptance |\n|---|---:|---|---:|---:|---:|---|\n${rows}\n\n## Measured differences\n\n${comparisons.map(c=>`- ${c.task}: input saved ${c.inputSaved}; output saved ${c.outputSaved}; combined saved ${c.totalSaved} (${c.savingsPercent}%). All acceptance checks passed: ${c.allPassed}.`).join('\n')}\n\nNegative savings mean Grove used more tokens. Cached input is part of total input; do not add it again. Reasoning counts, if exposed, remain in raw usage receipts and are not added separately to output. Fresh sessions, identical committed source contents and contracts, same model/reasoning settings and alternating order control some variation. Prompts differ only in retrieval instructions; Grove's extra tool definitions and calls count toward its usage. MCP treatment requests Decisions first. Prepare treatment attaches locally selected current source and references before inference, without registering MCP tools. No forced full-file baseline. Engineering knowledge is synthetic and pre-reviewed; setup is timed separately, not charged as model tokens.\n\nTwo small tasks and few repeats do not establish a universal savings percentage. Provider caching, nondeterministic tool choices, run paths and output verbosity can affect results. Patch correctness is checked using heldout tests installed after the agent exits; agent tests and raw transcripts are retained. Single-turn usage receipts are validated before aggregation.\n\nExact invocations, prompts, JSONL usage receipts, patches and heldout logs are in each run's logs folder. Usage collection follows the official [Codex non-interactive documentation](https://learn.chatgpt.com/docs/non-interactive-mode).\n`);
console.log(`COMPLETE ${JSON.stringify({output,comparisons})}`);
