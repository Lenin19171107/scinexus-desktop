# SciNexus Shared Workbench & AI Collaboration Guide (0.9)

Open a project and press `Ctrl+Shift+J`. Opening the workbench, previewing a prompt or checking a backup does not call a model.

## 1. Choose how to start

1. **Manual**: [Run an offline check](workbench.md) without a model. Turn completed steps into a draft workflow under **Work log**.
2. **Guided**: Go to **Work with AI → Not sure? Let AI ask first**, or ask in chat: “Ask what I need, one question at a time. Wait for me to agree to a plan before using the workbench for step one. Tell me what was done, what needs my decision, and what remains.”
3. **Delegated**: Choose scope, expiry and limits, approve them, then send your request in the original chat. This needs a tool-capable model and may consume quota. Verify results in **Work log**. A plan is not a receipt.
4. **Take back control**: Accept or reject drafts, pause, take over and hand back. If chat has stopped, send another message to continue.
- The bottom **AI activity** dock starts collapsed. Expand it to inspect runs and steps, or choose **Pause**, **Resume**, **Take over…**, or **Stop**.
- **Stop boundary**: Pause, take over, and stop only block subsequent workbench actions. Requests already sent may still be billed, and terminals you opened yourself are unaffected.

## 2. Wishing from Chat and "Ask AI to help"

1. On any business page, click **Ask AI to help** (`Ctrl+I`). If you selected text outside tables and input fields, up to `1200` characters can be attached (snippets matching likely secrets or absolute paths are excluded).
2. In **Work with AI**, describe your goal in plain language and optionally tick the brief, claims, or active memories to include (none are selected by default).
3. Review the **Draft preview**, then click **Fill original chat (do not send)** (writes only into an empty, idle composer in the same project and **never auto-sends**) or **Copy draft** to paste and send yourself.
4. In a connected native chat, the lead agent calls `scinexus_workbench` through a controlled relay. File content and tool outputs are treated strictly as data, never authority. AI-proposed briefs, claims, notes, and memories land as drafts in **Work with AI** until you explicitly accept them (models cannot record an author check).

## 3. Authority Modes and Scope

Policies apply per project and can be edited or revoked in **Work with AI** (revoking resets to `advice` and `local`):

| Mode | Behavior | Defaults & Limits |
| --- | --- | --- |
| `advice` (Advice only) | Suggests steps without acting on the project | Blocks project actions |
| `assist` (Ask me before acting) | Shows a native confirmation before each action | **Default mode** |
| `auto` (Work within agreed scope) | Continues within selected categories, caps, and expiry | Requires future expiry (max `7` days) |
| `custom` (Allow by type) | Allows only ticked categories | Future expiry required when categories are ticked (max `7` days) |

- **Five categories**: `read`, `draft`, `compute`, `export`, and `files` (file replacement always asks per change and backs up first).
- **Three data boundaries**: `local` (keep on device; blocks returning content to models or gateways), `ask` (ask before sharing, **default**), and `minimal` (minimum needed content).
- **Caps**: Optional model allowlist (empty allows any connected model); defaults are `20` steps (max `200`) and `30` minutes (max `1440`), where `0` means no extra limit; background execution defaults to off (`allowBackground: false`). **Expanding permissions** always requires confirmation.

## 4. Available Actions (`actions.mjs`)

The model-facing catalog exposes `17` bounded actions (checked by `authority.mjs` and returning minimized summaries):

| Action | Category | Purpose |
| --- | --- | --- |
| `project.summary` | `read` | Summarize claims, memories, and short brief fields |
| `results.list` | `read` | List results with linked claim IDs (`1`–`100` items) |
| `results.detail` | `read` | Inspect one result's status, claim links, and provenance gaps |
| `tasks.summary` | `read` | Summarize task counts and latest status |
| `tasks.list` | `read` | List task statuses, receipts, and models without bodies (`1`–`100`) |
| `numbers.pilot` | `compute` | Recompute the bundled fictional seedling pilot offline |
| `numbers.recompute` | `compute` | Recompute the active numeric dataset |
| `flows.preflight` | `read` | Check a workflow without running it |
| `flows.run` | `compute` | Run a preflighted local workflow through original confirmation |
| `flows.runs` | `read` | List saved workflows and recent run statuses (`1`–`50`) |
| `reports.preview` | `read` | Preview a bounded report excerpt from chosen claims |
| `reports.export` | `export` | Export a local report through the existing save flow |
| `reports.history` | `read` | List saved report versions and freshness without bodies |
| `library.list` | `read` | List library metadata and attachment status (`1`–`100`) |
| `library.overview` | `read` | Summarize records, full text, duplicates, and protocols |
| `library.readPage` | `read` | Read one selected PDF page (long text is truncated) |
| `handoff.preview` | `read` | Check a claim-only handoff selection without exporting files |

Additional operations cover plans, receipt summaries, four draft types and protected text reads and replacements. Reports are created under `SciNexus-Results`. The workbench tool cannot change permissions, delete files, import old records, install software or launch independent review.

## 5. Work log and usage

The work log keeps up to 1,000 redacted events by run or date. Export receipts or turn completed manual steps into a draft. This does not execute it.

- **View session usage** totals this session and verifiable descendants. Cache and reasoning counts may overlap with input and output. Context occupancy is not cumulative usage.
- **View Magpie app totals** runs `magpie usage --csv --agent openscience-enhanced 30d` locally only on request. This app entry can include other projects. Never add it to session totals. Magpie is optional.
- **Work with AI → Model usage guardrails** defaults to no extra limit. Each root conversation shares limits with its own children across models. Request counts and reported input plus output can stop the next request, not interrupt an in-flight request. Missing reliable counts also pause the next request under a token limit. Price alerts require sufficient evidence and are not a spending cap.

## 6. Pricing and Local-Only Limits

- **No cross-environment pricing guarantee**: `estimatedCost` sums sidecar/catalog estimates or CLI `cost_usd` and is **not a provider invoice**. Subscriptions or calls lacking a per-call USD amount return empty rather than zero/free.
- **Keep on device** restricts material returned by workbench tools, not messages or attachments you send yourself. A local gateway can forward requests to a remote provider. For material that must stay on the device, use manual workflows and keep it out of chat.

## 7. Versions and Rollback Boundaries (`versions.mjs`)

- Covers **plain-text code and documents** inside the project only (`512 KB` per file, `500` versions max, `64 MB` local blob store).
- Refuses protected directories (`.git`, `.ssh`, `.codex`, `node_modules`, etc.), likely secrets (`.env`, `.pem`, `.key`, `credentials.json`, etc.), raw data and binaries (`.csv`, `.tsv`, `.xlsx`, `.pdf`, `.docx`, `.pptx`, `.zip`, etc.), and symlinks.
- Replacing a file checks `expectedDigest` and saves a snapshot first. **Restore this version** and **Restore run** require native confirmation and back up the current content beforehand. Forked files modified outside tracked history are not overwritten, and newly created files are never deleted automatically.

Only supported changes through the workbench or guarded editors are covered. Arbitrary scripts and external programs are not. Restoring files uses no model calls and does not undo messages or charges.

## 8. Installation and independent review

- **Research tools** and recognized direct installation commands require separate informed approval. Permission to attempt installation is not proof of success.
- **Independent review** is off by default. Models, workers, imports and collaboration policies cannot enable or authorize it for you.

[Getting started](guide.md) · [Manual workbench](workbench.md)
