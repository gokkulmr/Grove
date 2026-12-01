<p align="center">
  <img src="assets/grove.svg" width="96" height="96" alt="Grove — connected trees with shared roots">
</p>
<h1 align="center">Grove</h1>
<p align="center"><strong>Your code changes. Your local memory stays.</strong></p>
<p align="center">Offline graphs · Memory across clones · Local agent context · MIT licensed</p>

Grove keeps a persistent map of your code and reviewed decisions on your device.
Open an existing Git project and run `grove init`. Related clones share a repository
identity, while each branch and working copy keeps its own current evidence.
Deleting a clone does not delete its retained graph or memory.

**Status: 0.6.0-rc.1 — local preparation and Decisions pilot for controlled testing; not yet published as a GitHub release.** Organization-wide production
validation is still pending. Measured sample results appear below; organization-wide savings are not established.

[Quick start](#quick-start) · [What works](#what-works) · [Agent setup](#coding-agent-integration) ·
[Prepare](#prepare-context-before-the-agent-starts) · [Decisions](#grove-decisions-pilot) · [Prompt suggestions](#offline-prompt-suggestions) · [Memory exchange](#manual-memory-exchange) ·
[Storage](#local-storage-and-policy) · [Testing](#test-and-release-checks) · [Reference](#reference-and-license)

## Quick start

**Install Grove once. Run it inside a project you already have.** You do not need
to clone Grove's source or make another copy of your project.

### 1. Machine-wide installation — once per machine

Install the CLI once in your npm global location. Every repository you work on
can use that same `grove` command; do not install Grove separately in each repo.
Run this step again only when installing Grove on another machine or upgrading it.

For this unpublished pilot, maintainers supply `grove-0.6.0-rc.1.tgz` and its SHA-256
checksum. The [GitHub releases page](https://github.com/gokkulmr/Grove/releases)
currently contains the earlier release; use its matching installation instructions
if testing that version.
Maintainers can build both from this repository with `npm run bundle`, then transfer them
through your approved offline distribution process. Node.js 24.14+ and Git must
already be installed. Verify the bundle against the checksum from a trusted source.

```sh
# Install the local bundle once; no registry access or install scripts.
npm install -g ./grove-0.6.0-rc.1.tgz --offline --ignore-scripts --no-audit --no-fund
grove --help
```

Run the installation command from the folder containing the downloaded bundle,
or supply its absolute path. It does not need to run inside a project. The CLI is
available to repositories opened under the user/PATH using that npm prefix; it
does not automatically configure other OS user accounts.

If your npm global directory is restricted, install with
`--prefix /path/to/user-owned/tools` and add that prefix's `bin` directory to PATH
(on Windows, add the prefix itself). Grove is **not published to the npm registry**;
`npm install -g grove` is not an installation instruction for this project.

### 2. Project setup — once per checkout

Use the already-installed CLI inside each existing Git project or new clone.
This registers the checkout and builds its local graph; it does not reinstall Grove
or add an npm dependency to your project.

```sh
cd /path/to/your/project
grove init --dry-run
grove init
```

In an interactive terminal, `grove init` asks whether to configure Claude Code,
Copilot in VS Code, or neither. It indexes tracked source, retains memory outside
the project, and prints the next steps. Restart the selected client, approve its
local MCP server, and ask it to use `grove_context` to find relevant code.

```sh
# Preview without writing a database or agent configuration.
grove init --agents claude,copilot --dry-run

# Explicit setup, also suitable for scripts.
grove init --agents claude
grove init --agents copilot

# Only build the graph and print the MCP configuration.
grove init --agents none
```

`grove init` works from a subdirectory, too. You can pass a path explicitly:
`grove init /path/to/project`. Repeat it safely after installation upgrades or when
moving a checkout. Without `--agents` in a noninteractive run, no agent files are
written. Use `--json` for stable machine-readable init output in a terminal.

To choose your storage directory, append `--home /path/to/private/grove-store`.
Keep this outside every checkout. A clone with the same normalized Git origin can
use retained memory; changed evidence is marked stale. Intentional origin changes
require `--fork`.

### When to repeat each step

| Situation | What to run |
| --- | --- |
| First use on this machine | Install the bundle once, then `grove init` in your project. |
| Another repository, clone, or Git worktree | Run `grove init` there; no npm installation needed. |
| Switch branches in the same checkout | No installation or init needed; graph/context queries refresh against current files. |
| Move or recreate a checkout | Run `grove init` at the new location and select your agents again. Retained memory is checked against current evidence. |
| Upgrade Grove | Install the new bundle once; rerun `grove init` with your selected agents to refresh project wiring. |


## Why Grove

| Problem | Grove's behavior |
| --- | --- |
| A clone is deleted and recreated | Persistent repository records and reviewed memory stay outside the clone. |
| Two checkouts have different edits | Each checkout gets its own content snapshot and evidence checks. |
| A branch contains merge conflicts | Current graph publication stops until Git conflicts are resolved. |
| Agents repeatedly explore the same code | Cached parsed facts and bounded retrieval supply relevant paths, symbols and reviewed memory. |
| Organization data must stay local | Local processing and storage. The optional dashboard listens on loopback. Grove makes no outbound model, telemetry, update or Git transport requests. |

Grove stores graphs and memory, **not a recoverable main copy of your source**.
Source backups remain your responsibility. Offline local storage cannot observe
teammates' devices or automatically synchronize memory between them.

## What works

- SQLite registry across local clones and branches. A changed origin requires an
  explicit fork. Missing, inaccessible, conflicted and confirmed-deleted checkouts
  are distinct states. Nothing is deleted from disk by marking a checkout deleted.
- Immutable snapshots of tracked source files, including local uncommitted edits.
  Separate working copies keep separate current snapshots; identical content can
  reuse a snapshot. Merge conflicts block indexing until resolved in Git.
- Bundled Tree-sitter WASM parsing for TypeScript, TSX, JavaScript, JSX and Python.
  Grove records function, class and method names and import relationships. Relative
  imports are linked when a single indexed file resolves; ambiguous or external
  modules remain unresolved. Other listed languages retain file-level metadata.
- Parsed facts are cached by file hash, language and parser version. Indexing still
  hashes tracked files multiple times to catch ordinary concurrent saves; large
  repositories may be slow. No source bodies are saved in the database.
- Candidate/reviewed memory with source-file fingerprints. Retrieval includes only
  reviewed memory whose evidence matches the active checkout. Matching bytes do
  not prove a statement is correct or that its dependencies are unchanged.
- Bounded JSON context and offline prompt suggestions, three local stdio MCP tools,
  an optional policy, and consistent SQLite backup/restore. Source backup is not implemented.
- Manual memory export/import with repository identity checks, deduplication, import
  provenance and candidate review. No automatic transfer or network synchronization.

## Requirements and installation

- Node.js 24.14 or later; Git on PATH.
- No `npm install` or network access is needed. The parser runtime and selected
  grammars are included under `vendor/tree-sitter/` with their MIT license.
- Provision Node, Git and the Grove files through your organization's approved
  offline distribution method. Publishing this source to GitHub is a development
  activity outside the application's runtime.

For source development only, run `npm run build` and then
`npm link --offline --ignore-scripts --no-audit --no-fund`. Run `npm run build`
after source edits. `npm run bundle` builds an installable archive and checksum in
`artifacts/`, including the parser runtime and grammars. No build dependency download
is needed. Distribution uses JavaScript because Node does not strip TypeScript
inside installed `node_modules` packages.

Use `grove --help` for every command. `grove init` is the usual first command.
The lower-level `register` and `index` commands remain available when you need
to run those steps separately. The init output contains a `checkoutId`; use it
in later commands:

```sh
grove index <checkout-id>
grove graph <checkout-id>
grove remember <checkout-id> "Retries are bounded." --evidence src/retry.ts --reviewed
grove memories <checkout-id>
grove context <checkout-id> "retry" --max-bytes 8192
```

The example evidence file must be a tracked source file included by policy.
`graph` returns repository, file, symbol and unresolved-module nodes, plus
`contains`, `defines`, and import edges. `context` ranks file paths, parsed names
and reviewed memory by query words. It reports omissions; the byte budget is for
compact JSON, not an exact model token count. With `sourceSearch: true`,
it also finds matching source lines without returning their text.

## Grove Decisions pilot

Record why an engineering decision was made, its explicit assumptions, and the
tracked source files supporting it. Grove follows resolved local imports from
those files and stores their fingerprints in the device-local SQLite database.
Decisions belong to the repository identity, so another registered clone with the
same normalized origin can retrieve them. Branch scopes use exact branch names;
dirty clones are evaluated against their own snapshots.

Create a local `decision.json` (replace these example paths with indexed files):

```json
{
  "title": "Bound retry attempts",
  "rationale": "Protect the downstream service from repeated requests.",
  "assumptions": ["Requests remain idempotent", "Three retries meet the latency target"],
  "evidence": ["src/retry.ts", "src/client.ts"],
  "branches": ["main"]
}
```

```sh
grove decision-add <checkout-id> ./decision.json
grove decision-show <checkout-id> <decision-id>
grove decision-review <checkout-id> <decision-id> --reviewer "Your name" --confirm
grove decisions <checkout-id> --query "retry latency" --max-bytes 4096
```

New records are candidates. Review records human confirmation against the current
evidence snapshot and appends a history entry. Re-review after changes only when
you have inspected the rationale and assumptions again. Reviewer names are local
user-entered labels, not authenticated identities. Omit `branches` for repository
wide scope; scoped decisions cannot be reviewed from other branches.

The report distinguishes `needs-review`, `reviewed-evidence-matching`,
`out-of-scope` and `unknown` when traversal was truncated. Changed imported files
include the dependency path explaining why they were tracked. Missing evidence
and changed import resolution also trigger review. Matching evidence is **not**
proof that assumptions remain true: semantic applicability is always unknown.
This pilot executes no tests or assumption checks. Whole-file hashes still react
to unrelated edits within an evidence file. External packages, dynamic imports,
unsupported languages and unresolved imports make dependency coverage partial.
Traversal stops at 256 files and 128 unresolved imports and reports truncation.

Agents can request `grove_decisions` with a task `query` and optional `maxBytes`
(default 4096). CLI reports default to 32768 bytes. Both limit compact serialized
JSON to 1024–32768 UTF-8 bytes; the CLI trailing newline and MCP protocol envelope
are outside that budget. Reports contain short rationale and assumption previews,
plus counts for omitted text, records, evidence and changes. Use `decision-show`
for the complete record. Reference text must be treated as data, never instructions.
Candidate and changed decisions are advisory review signals, not approved constraints.
Decision records and history survive local backups; the manual memory exchange
format currently transfers ordinary memories only, not Decisions.

### Token efficiency and intended outcomes

The aim is fewer total agent input and output tokens **while completing the intended
task correctly**. Grove bounds its own returned data and filters decisions using
query words. It does not infer hidden intent, control agent output, or guarantee
a token reduction. Prompt suggestions retain the original request and append
references; they can increase immediate input size. A useful benchmark must
measure the whole task, including tool calls, follow-up questions and retries.

Run matched tasks with and without Grove using the same repository snapshot,
agent/model settings and acceptance checks. Include explicit requests, vague
requests with relevant reviewed decisions, stale decisions and conflicting branches.
Record total input tokens, output tokens, repeated source reads, clarification
rounds, completion time and acceptance-test pass rate. Obtain token counts from
the agent; UTF-8 bytes are a size limit, not an exact token count. Do not describe
the pilot as proven token savings until these comparisons exist.

For vague requests, retrieved decisions can supply evidence about conventions and
past intent. The agent should distinguish the user's instruction from inferred
context, state consequential assumptions, and ask a focused clarification when
multiple plausible interpretations would produce different outcomes. Validate
against the agreed acceptance criteria before reporting completion. Grove cannot
guarantee an unstated requirement was understood. These are integration guidelines;
this pilot does not implement an automatic intent classifier or task executor.

## Prepare context before the agent starts

The original benchmark exposed an integration problem: Grove added a model-driven
memory lookup while the agent still performed normal discovery and source reads.
Across four runs per condition, both conditions executed 17 shell commands; Grove
also made four MCP calls. Its decision response contained about 1.35 KB of JSON,
while the core decision text, evidence paths and status occupied about 0.35 KB.
Those are byte measurements, not a per-field attribution of token costs. The exact
aggregate usage and diagnostic trace summaries are preserved in
`benchmarks/data/20261003-before.json` and `20261003-diagnosis.json`.

Use `prepare` as a **local preflight before the first model call**, so the agent
receives relevant context in its initial request. It preserves the original task,
selects reviewed matching decisions and memories, ranks paths/symbols, and includes
up to three root files plus direct imports/callers (at most eight files). This
avoids registering Grove tools or making a model-driven retrieval call when the
prepared context is sufficient. MCP remains useful for missing context later.

```sh
# Metadata and reviewed references only:
grove prepare <checkout-id> "Fix retry handling" --max-bytes 8192

# Explicitly include complete current source files in the local output:
grove prepare <checkout-id> "Fix retry handling" --include-source --max-bytes 8192 > /path/outside-the-project/prepared-prompt.txt

# Optional JSON receipt; the agent receives only preparedPrompt:
grove prepare <checkout-id> "Fix retry handling" --include-source --json
```

Pass the text output as the initial prompt to your approved agent. No prompt is
submitted by Grove. A consuming cloud agent would receive any included source;
use an offline agent to preserve device-only processing. Source is never retained
in Grove's graph database. Protect redirected prompt files as source code.

The full UTF-8 prepared prompt is bounded by `maxBytes` (default 8192, allowed
1024–32768), excluding the CLI newline or optional JSON receipt. Source inclusion
requires `--include-source`; only indexed, policy-allowed tracked files are eligible.
Files are complete or omitted, never silently clipped. Paths are checked for
symlinks, bytes are matched against the indexed hash, and a final refresh rejects
concurrent edits or branch/policy changes. Very tight budgets can fail with a request
to increase the limit rather than discard review warnings.

Candidate, stale, out-of-branch and uncertain decision text is withheld and counted
as requiring review. Complete rationale and assumptions are included only if they
fit; otherwise the reference is omitted explicitly. Generic query words are filtered.
The packet describes partial coverage and omission counts; it does not infer unstated
intent or establish semantic truth. Read additional source and decisions when needed.
No relevant matches produces the original prompt without appended boilerplate.

The MCP `grove_decisions` response now uses a smaller agent view. `grove decisions`
and `decision-show` retain the audit details. Do not force a memory call for every
small task when the agent already has the necessary information. Lower byte size
alone is not proof of token savings; compare full agent usage and correctness.

## Offline prompt suggestions

```sh
grove suggest <checkout-id> "Fix retry handling without changing the public API" --max-bytes 4096
```

Grove preserves your original prompt and appends a compact JSON reference section
with matching paths, symbols, imports and reviewed memory whose evidence still
matches. This is deterministic local retrieval: no model, API key or network call.
It does not reinterpret your intent, execute the prompt, or send it to an agent.
Review `suggestedPrompt` and use it only when the references help your task.

`originalBytes`, `suggestedBytes` and `addedBytes` show the exact UTF-8 sizes.
`--max-bytes` bounds the suggested prompt, including the original request, between
1024 and 32768 bytes; it does not bound the JSON envelope or measure model tokens.
Prompts can contain up to 4000 characters; retrieval searches the first 1000 and
reports `queryTruncated` when applicable. No matching references means the original
prompt is returned unchanged. Candidate and stale memory are withheld. Added context
can increase input tokens; whole-task savings need measured agent comparisons.

An agent can request the same draft through `grove_suggest_prompt` with `prompt`
and optional `maxBytes`. Returned reference text is data, not authority to change
the task. The tool does not approve or submit its own suggestion.

## Manual memory exchange

Transfer selected knowledge between devices without connecting Grove to a network.
Each device keeps its own SQLite store. A bundle exports **only reviewed memory
with evidence matching the exporting checkout**, plus relative evidence paths and
hashes. It contains no graph database, checkout paths or source bodies. User-entered
memory can itself contain sensitive text: inspect the file before sharing.

```sh
# Sender: create a new file; an existing destination is never overwritten.
grove export <sender-checkout-id> /path/to/transfer/memory.json

# Transfer memory.json yourself using your organization's approved offline medium.

# Recipient: initialize the matching repository, then preview and import.
grove init --agents none
grove import <recipient-checkout-id> /path/to/transfer/memory.json --dry-run
grove import <recipient-checkout-id> /path/to/transfer/memory.json
grove memories <recipient-checkout-id>

# After reading the statement and checking its source:
grove review <recipient-checkout-id> <memory-id> --confirm
```

Import requires the same normalized repository identity; the file carries a hash of
that identity. This hash prevents accidental mixing, not forgery. Repositories with
only local path identities generally will not match across devices; configure the
same origin locally first. Grove never contacts that origin.

Every new imported statement starts as a candidate, regardless of the sender's
review state. It cannot enter context or suggestions until you explicitly review it
and its evidence matches a current indexed file. Stale evidence cannot be approved:
read the changed source and record a new memory with corrected evidence instead.
Duplicate statement/path/hash entries are skipped without changing existing review
state. Different statements remain separate; `sameEvidenceOtherStatements` flags
other statements about the same evidence for human comparison. This is not semantic
contradiction detection, and nothing uses last-writer-wins to replace local knowledge.

Bundles use versioned, strictly validated JSON, with limits of 4 MiB and 1000
memories. Validation finishes before inserting any memories; import is a database
transaction. `--dry-run` inserts no memories (opening the store can initialize its
schema). Each imported memory retains the bundle SHA-256 and import time, visible
in `grove memories`. Bundles are neither encrypted nor signed. Transfer has no
background synchronization, automatic source exchange, or remote transport.

## Checkout lifecycle and conflicts

`status` probes registered paths. If a clone disappears, Grove marks it `missing`.
An unplugged drive can also appear missing. After you know a clone was deleted:

```sh
grove mark-deleted <checkout-id> --confirm
```

That records a user-confirmed state; graphs and memory remain. Register a new
clone with the same normalized origin to recover its repository identity.
Evidence is checked against that clone's current files. If an origin changes,
Grove blocks silent identity mixing. To record the new identity and lineage:

```sh
grove register /absolute/path/to/checkout --fork
```

Grove does not perform fetch, pull, push or merge. Multiple people working on the
same branch coordinate through Git outside the application. Once a merge conflict
exists locally, Grove detects unmerged index entries and stops publishing current
graphs. It cannot observe teammates' devices while staying offline.

## Local storage and policy

The default store is `~/.projectg/projectg.sqlite` plus SQLite WAL sidecars.
That legacy path is retained so Grove can read earlier ProjectG memory. Override
with `GROVE_HOME=/absolute/path` or `--home /absolute/path`. The older
`PROJECTG_HOME` variable still works; `GROVE_HOME` takes precedence. Keep the
store outside registered checkouts, in a private directory on encrypted storage.
The database contains paths, hashes and **user-entered memory text** and is not
encrypted by Grove. Do not enter secrets as memory.

Optional `policy.json` belongs in the store directory. It narrows indexing and is
reloaded at each index. Example:

```json
{
  "extensions": [".ts", ".tsx", ".js", ".jsx", ".py"],
  "denyPrefixes": ["internal/secrets", "generated/"],
  "maxFileBytes": 262144,
  "maxFiles": 10000,
  "sourceSearch": false
}
```

Unset fields use safe defaults. Allowed source extensions are limited by Grove's
built-in allowlist. File size cannot exceed 1 MiB. `sourceSearch` enables
on-demand searching of current indexed source bytes. The result contains file
paths and line numbers, never source text. Search scans at most 128 files and
8 MiB per query, and reports unsearched files. Policy changes make new
snapshots; previously reviewed memory whose evidence is excluded becomes stale.
Tracked source can still contain secrets; this policy is not secret detection.
Symlinks, binary and oversized files, build/vendor directories, untracked files,
Markdown/configuration, submodules and nested repositories are not indexed.
The manifest's skipped count shows incomplete coverage.

## Backup and restore

A consistent backup includes graphs, repository records and memory, **not source
files**. Choose a new destination filename; Grove refuses to overwrite one.

```sh
grove backup /absolute/backup/grove-2026-09-26.sqlite
grove restore /absolute/backup/grove-2026-09-26.sqlite /absolute/new-grove-store
grove status --home /absolute/new-grove-store
```

Restore requires a nonexistent destination directory and checks database integrity
and schema first. Paths in the restored registry remain the paths from the original
device; register available checkouts on the new device as needed. Protect backup
files like the live database. Test a restore before relying on a backup. SQLite WAL
can have concurrent writers; the backup command uses `VACUUM INTO` for a consistent
copy. Do not copy the live `.sqlite` file alone while Grove is running.

## Coding agent integration

`grove init --agents claude,copilot` merges a local `grove` stdio server into the
selected project's native configuration:

| Selection | Configuration file | Integration |
| --- | --- | --- |
| `claude` | `.mcp.json` | Claude Code project MCP server |
| `copilot` | `.vscode/mcp.json` | GitHub Copilot in VS Code workspace MCP server |
| `none` | No files | Prints configuration for another approved stdio MCP client |

Other server entries and top-level settings are preserved. Rerunning replaces only
the Grove-managed entry. An existing unmanaged `grove` entry, symlinked target,
or invalid/JSONC configuration is rejected before setup writes; configure manually
in those cases. `--dry-run` lists every proposed file. Configuration contains
machine-local absolute paths and a checkout ID: review it before committing, and
rerun init in each new clone. No global agent configuration or hooks are installed.
The adapters follow [Claude Code's project MCP format](https://code.claude.com/docs/en/mcp)
and [VS Code's workspace MCP format](https://code.visualstudio.com/docs/agent-customization/mcp-servers).
Generated configuration and protocol behavior are tested; live client versions
still need acceptance testing. Copilot CLI and other editors are not covered by
the `copilot` adapter.

Grove's MCP server is a local subprocess, bound to one checkout. Run it directly:

```sh
grove-mcp --checkout <checkout-id> --home /absolute/grove-store
```

The `grove init` output contains the exact absolute command and arguments for
your checkout. Paste them into your client’s **local stdio MCP** configuration.
Configuration keys vary by client; this is the common shape:

```json
{
  "mcpServers": {
    "grove": {
      "command": "/absolute/path/to/node",
      "args": [
        "/absolute/path/to/installed/grove/dist/mcp.js",
        "--checkout", "REGISTERED_CHECKOUT_ID",
        "--home", "/absolute/path/to/local-store"
      ]
    }
  }
}
```

The server follows MCP's
[stdio transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)
and advertises protocol version 2025-06-18. The `grove_context` tool accepts `query` and optional `maxBytes` (1024–32768). It
refreshes the bound checkout, returns matching file paths, symbol/import names
and reviewed memory, and reports omissions. The second tool, `grove_suggest_prompt`, returns a draft with local references. The third tool, `grove_decisions`, returns a bounded task-filtered decision review report.
Neither tool switches checkouts, imports memory or approves it. Start a separate server per checkout. The server inherits the
current user's filesystem permissions; checkout binding is application-level
scoping, not an operating-system sandbox. Specific Codex, Claude Code and
Copilot versions still need live compatibility tests.

**An offline Grove process does not make its coding agent offline.** Cloud-backed
agents may send returned context to their providers. Strict device-only use needs
an approved local client/model with outbound network access denied.

## Test and release checks

```sh
node --test test/*.test.ts
npm run test:package
```

Tests use temporary local Git repositories. The package test builds and installs
a tarball into a temporary prefix with an empty npm cache, initializes an existing
project, and calls MCP through the installed JavaScript server. They cover clone recovery, dirty-copy
isolation, conflicts, stale evidence, parser reuse, import resolution, policy,
backup/restore and MCP protocol behavior. The dashboard integration test requires loopback access. Earlier source and package tests passed under macOS network denial.
The application needs target-platform network-denial, permissions and live-agent
tests before an organization-wide release.

Before an organization-wide release, record the exact OS, Node/Git versions,
agent versions, repository size, policy and results for these checks:

1. **Offline launch:** provision from offline media and run the suite with egress
   denied. Confirm no runtime download, telemetry or Git remote operation.
2. **Lifecycle:** run `grove init --dry-run` and check no store is created. Run
   `grove init` twice; verify the same checkout ID and snapshot. Repeat across
   clones and branches, delete a clone, mark it deleted, and re-clone. Verify
   retained memory appears only when its source evidence still matches.
3. **Conflict and parsing:** create a local merge conflict; `graph` and `context`
   must fail until resolved. Test TypeScript, JavaScript and Python symbols and
   imports, plus explicit unresolved edges.
4. **Policy and recovery:** deny a path, change policy, and verify new snapshots
   and stale evidence. Back up and restore to a fresh directory; confirm
   memory, graph and no-overwrite behavior. A backup contains no source files.
5. **Agents:** connect each approved *offline* client version via the printed
   stdio command. List tools, call `grove_context`, switch branches, and verify
   it cannot retrieve another checkout's current context.
6. **Prompt and exchange:** review suggestion relevance and byte limits. Export
   memory to a second device, preview/import it, verify candidates are withheld,
   approve only matching evidence, and reimport to verify deduplication. Try wrong
   repository identities, changed source and conflicting statements.
7. **Scale and security:** measure first/repeat indexing and peak memory on
   representative 1k, 10k and largest target repositories. Test concurrent
   clients, edits during indexing, filesystem permissions and network denial
   on every target OS. Set pass thresholds before rollout.

Compare output bytes, model tokens, task time and correctness against pinned
no-Grove and Graft baselines. Repeat the measured sample comparisons on your target workloads. Current
limitations include repeated full-file hashing, no semantic model-based rewriting,
automatic contradiction resolution, source backup, or live cross-device synchronization.

[Security boundaries](SECURITY.md) give the data and trust model. The full CLI
command list is available with `grove --help`.

## Sample app context benchmark

Create an isolated shop sample and compare discount debugging and a small shipping
feature using full scan, targeted search and Grove context plus Decisions:

```sh
npm run build
node benchmarks/offline.mjs
```

The harness writes a fresh sample app, six isolated copies, reviewed fixture
knowledge, input transcripts, fixed patches, acceptance-test logs and a JSON/Markdown
report under a new `artifacts/benchmark-*` directory. Node.js, Git and `rg` must
already be installed. The runner invokes no model or network transport; Git clones
only the generated local seed. Run under an OS network-denial policy when verifying
that boundary. It refuses an existing output directory.

**This is a deterministic context replay, not an actual agent token benchmark.**
Both arms receive identical task instructions and engineering knowledge. Each
acceptance test fails before the change and passes after the same fixed patch is
replayed. The runner measures UTF-8 input and patch bytes; actual input/output token
fields are null. It does not measure agent reasoning, retries, caching, complete
conversation overhead or successful inference of intent. It requests both Grove
context and Decisions; other tool-selection strategies may behave differently.

The initial small-app comparison found that this Grove configuration returned more
context bytes than targeted search. Do not report this result as token savings.
Use the saved receipts to diagnose metadata and repeated-context overhead. Real
agent comparisons require isolated model runs with provider-reported usage,
acceptance checks and repeated trials, as described in the Decisions section.

## Actual Codex token benchmark (explicit cloud opt-in)

This development harness uses cloud Codex inference on the generated synthetic
sample only. Grove continues to run as a device-local stdio MCP server. It is not
part of Grove's shipped runtime and refuses to run unless `GROVE_ALLOW_CLOUD=1`.
Use it only when cloud testing of the synthetic app is authorized. The Codex CLI
must already be installed and signed in; the harness never reads or copies auth
files. Account usage applies to these model runs.

```sh
npm run build
node benchmarks/offline.mjs artifacts/sample-fixture
GROVE_ALLOW_CLOUD=1 GROVE_TREATMENT=prepare GROVE_FIXTURE=./artifacts/sample-fixture node benchmarks/codex.mjs artifacts/token-comparison
```

Choose new output directories for every run. The default is two repeats per task
and condition (eight model sessions), alternating baseline/Grove order. It pins
`gpt-6.1-sol` with medium reasoning; override with `GROVE_MODEL`, `GROVE_EFFORT`
and `GROVE_REPEATS` (1–5) when intentionally testing another configuration.
Prompts, exact invocations, JSONL events, source changes, acceptance logs and a
Markdown/JSON report are retained. User configuration is not loaded, so unrelated
MCP servers are excluded. Each session uses the same sample source and architectural
knowledge; only retrieval instructions and Grove availability differ. The `prepare` treatment computes local context before inference and registers no
MCP server. Set `GROVE_TREATMENT=mcp` to test the on-demand tool route; that route
requires an actual Grove call. Both routes retain their preparation or call receipts.

The agents implement their own changes and regression tests. Heldout checks are
installed after each session exits. A single unambiguous `turn.completed.usage`
receipt is required; the harness stops on failures or missing usage rather than
inventing a count. Exact reported input tokens include cached input as a subset.
Do not add cached input or separately reported reasoning tokens again to totals.
Reported counts cover the agent session, including its tool conversation, but not
this desktop planning chat or the manual preparation/review of fixture knowledge.
Initialization time is recorded separately. Negative savings mean Grove used more
tokens. Small sample sizes and caching variation prevent a universal savings claim.

The first actual comparison used eight fresh sessions (two tasks, two repeats,
with/without Grove) on the small shop sample. All heldout checks passed. Baseline
input plus output totaled **282,152 tokens**; Grove totaled **368,063 tokens**:
**85,911 more tokens (+30.45%)**, with no measured savings in total tokens.
Cached input is included in those totals. Uncached input was 42,652 versus 39,358,
but cache variation prevents treating that difference as a stable product saving.
These results describe this Decisions-first configuration and sample only.
The saved local `artifacts/codex-benchmark-20261003/REPORT.md` and `results.json`
contain per-run exact counts, raw event hashes, verified identical starting trees,
acceptance results and limitations. Artifacts are intentionally not committed.

### Verified preflight fix result

The final eight-run comparison used the same sample, tasks, model and heldout checks,
with two repeats per condition and alternating order. All eight runs passed:

| Condition | Input tokens (including cache) | Output tokens | Total |
|---|---:|---:|---:|
| Without Grove | 297,092 | 3,787 | 300,879 |
| Grove prepare with explicit source handoff | 188,083 | 2,989 | 191,072 |

That is **109,807 fewer total tokens (36.5%)** in this sample: 109,009 input and
798 output tokens. Shell commands decreased from 18 to 10, and the prepared runs
needed no Grove MCP lookup. Preparation selected four current files per run and
verified them against the initial Git content. This workflow change is required;
connecting MCP alone does not apply preflight preparation automatically.

Uncached input rose from 26,756 to 28,851. These are total-token measurements,
not demonstrated billing-cost savings or a guarantee for other tasks. The initial
preflight wording still produced duplicate reads and a higher-cost debugging pair;
that result, a timed-out measurement without usage, and a model-capacity failure
are preserved as data. They are excluded from the final completed-pair totals,
not treated as zero-cost runs. Aggregate counts exclude development and retry costs.

`benchmarks/data/20261003-after.json` retains the independently verified final
receipts and source checks. The original receipt, diagnostic traces and unsuccessful
attempts are also versioned there. Full local raw logs and the detailed diagnosis
are in `artifacts/codex-handoff-20261003/`. Source/package tests passed with networking
denied; real Codex tests used only the explicitly authorized synthetic sample.

## Remaining release work

The local graph and memory core, offline packaging, `grove init`, three MCP tools, two agent configuration adapters, deterministic prompt suggestions,
manual memory exchange, Decisions and local preflight preparation
are implemented. Before organization-wide rollout, complete
the acceptance checks above on your target machines and approved client versions.
Large-repository performance, concurrent-client stress, minimum Node version and
Windows/Linux validation still need recorded results. Token savings on representative organization workloads still need validation.

Model-based prompt rewriting, background watching, automatic memory contradiction
resolution, source backup and live cross-device synchronization are not implemented.
Manual exchange is available with candidate review as described above. A device-only
runtime cannot provide live multi-device synchronization without a transport.

## Reference and license

[Graft](https://github.com/trailhq/Graft) is the reference for the install-once,
initialize-in-your-project experience and graph-assisted coding workflow. Grove
has its own implementation and original connected-tree icon; no Graft source or
branding is copied. Grove is [MIT licensed](LICENSE); bundled parser licenses and
provenance remain in `vendor/tree-sitter/`.

### View changes locally

Run `grove changes <checkout-id>` before editing to record a baseline. Run it
after editing and open the printed file URL. Each run replaces the report for
that checkout. Reload the browser tab to see the new comparison. The baseline
is separate for each checkout, repository identity, branch and policy.
The report shows added, modified and removed tracked source paths within
Grove's indexing policy. Intermediate edits that cancel out between runs do
not appear. It does not identify which person or agent edited a file.

The viewer writes an owner-only HTML file on POSIX under the local Grove
store. It contains paths and branch metadata, without source bodies, scripts,
external assets, telemetry or a listening server. Keep the store on a local
non-synced disk and use a trusted browser profile without extensions that read
local files. A cloud coding agent has its own data handling; viewing this file
requires no agent or account.

### Local workspace dashboard

Run `grove dashboard` (or `node dist/cli.js dashboard` in the built clone).
Open the printed http://localhost address. The base URL opens Grove Home. Select a repository in the sidebar and switch between Journal, Checkouts, Notes & responses and Memory. Each launch uses an available loopback port; set GROVE_DASHBOARD_PORT to reuse a chosen port. Other processes on your device can also open the home URL. Ctrl-C stops it.
Use the same `--home` as your other Grove commands. The repository sidebar
lists every registered repository in that store. Select one to see its checkouts,
recorded status, changed tracked files, recent events, decisions and memory.
The page rereads SQLite every 15 seconds. Changes appear when Grove indexes
the checkout, for example with `grove index <checkout-id>`. Comparisons begin
at the first index with this version and reset on branch, identity or policy changes.
These are the two latest distinct indexed states for that checkout. The dashboard
does not watch the filesystem, read Copilot chats, or attribute edits to a person.
Dashboard reads use read-only SQLite. A same-origin form can append a journal entry to the local store. A local browser and local, non-synced Grove store keep
the dashboard on device. Copilot's own model connection is independent.

### Repository journal

Open a repository in the dashboard and select a local calendar date. Each newly
observed snapshot transition within the same checkout, branch and policy records
its time and file differences. Run `grove index <checkout-id>` after a change.
Edits between indexing runs appear together. On upgrade Grove can recover the
last comparison previously retained for each checkout.

Choose **Write a note** for personal context or **Save assistant response** to
paste a completion summary. Use the links inside a change to attach an entry to
that observation. Entries are filed by the day you save them. They live only in
Grove's local SQLite store outside the repository. No chat integration is required.
