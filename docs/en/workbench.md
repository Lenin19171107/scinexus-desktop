# SciNexus Research Workbench Guide (0.9 release candidate)

For guided or delegated work, see [AI collaboration, receipts and rollback](relay.md).

For first-time users resuming and verifying a local project without calling a model. The workbench never moves original files, calls models on its own, or starts independent reviews automatically.

## 1. Open and Return to Chat

- Open **SciNexus → Research workbench…** or press `Ctrl+Shift+J`. If it fails to open, your chat stays usable.
- Shortcuts: `Ctrl+J` details, `Ctrl+K` search (pages, claims, active memory), `Ctrl+B` navigation, `Alt+←` back, `F5`/`Ctrl+R` reload.
- Click **Back to chat** to return. Leaving or switching with **Unsaved text** asks first. When the main window updates or switches projects, drafts stay until you click **Load latest**. Filling chat writes only to an empty, idle composer in the same project and never auto-sends.

## 2. Project Identity and Reused Paths

- Choose **Use the project from the current chat** or **Choose a local folder**. Identity combines canonical path and filesystem metadata in a private local index.
- After moving or renaming a folder, use **Reconnect a moved project…** and confirm before linking prior history.
- If a new folder reuses a previously bound path, it is treated as a separate project: legacy import is blocked, **Tasks** hides pre-binding server records, and **Results** excludes prior server history. Linking old history requires confirmation.
- **Remove from workbench…** detaches only the link; files, chats, and records stay on disk.

## 3. Legacy Import and Evidence Pinning

- Migrate an existing v1 record manually: preview its digest, then confirm a read-only import. The original stays untouched; import is refused if the ledger already has work or was migrated.
- Imported entries lack digests and remain **unverified**; no past baseline is invented.
- Saving asks before hashing new or re-pinned evidence. Reopening checks metadata, not bytes. Use **Results → select a file → Compare file contents** to compare the current file against the saved SHA-256 digest. Neither a matching digest nor a matching calculation proves a claim.
- **Results** groups files by run or custom group and checks local presence without moving files.

## 4. Withdrawable Project Memory

- Memory stays active and searchable only when linked to a non-withdrawn claim, its current revision, and its evidence basis.
- Withdraw any memory anytime. Editing, withdrawing, or restoring its claim deactivates linked memories.

## 5. Task States and Safety Confirmations

- Six states in **Tasks**: **Done**, **Needs review**, **Pending send**, **Running**, **Stopped**, **Failed**. Only a completion receipt counts as done; idle or progress does not.
- Double-compacted tasks need a checkpoint handoff and re-split. Pending, interrupted, or unconfirmed tasks never auto-resend or switch models silently.
- **Mark as read** records review only; it does not change the task outcome.
- Hashing evidence, importing v1 records, reconnecting moved folders, and detaching all require confirmation (default: Cancel).

## 6. Check a claim without calling a model

Open **Number check** and recompute the bundled fictional pilot. The duplicate C01 leaves 24 pots out of 25 rows. Missing height for T06 does not invalidate germination. The change from $75/120$ to $91/120$ is about 13.3 percentage points or a relative increase of $21.3\%$, not more than $25\%$. Compare the sensitivity analysis, or import your own project CSV and define a check.

Select a passage in chat and choose **SciNexus → Draft a claim from selected text**. Review it, add evidence and limitations, then save. Drafts are not sent automatically. Claim revisions, counterexamples and author notes are distinct from an independent opinion.

**Independent review is off by default.** You must enable it and confirm the exact revision, materials, compatible model, effort, external transmission and limits in a native dialog. A local gateway can forward data elsewhere. One approval permits one request; cancellation cannot undo charges for a request already sent. Failures, changes and reopening do not reuse a grant.

## 7. Reproduce, hand off and schedule

In a practice project, open **Workflows → Add sample CSV**. Confirm to create `seedling.csv` without overwriting another file. Preflight, run and inspect the receipt. Save a successful workflow, choose tunable parameters and examine the matrix before running. Resume explicitly after a pause. Only controlled local operators run; no arbitrary shell commands. View run inputs in **Results**.

For **Use my own data**, select a project CSV, map the observation ID, group, events and total columns, and name the two groups. You can optionally exclude flagged observations. This compares two rates descriptively, not for statistical significance. Outputs go to `.scinexus/flows/runs/` in the project.

In **Handoff**, choose claims and files, check privacy and preview the selection before exporting a new RO-Crate directory. Import is read-only. Package integrity and a match to earlier claim evidence are separate checks. The package grants no permissions and runs no code.

**Tracking and reminders** runs only while that project is open in the workbench. Choose local reports or explicitly authorize public literature queries. Pause or revoke at any time. There is no startup registration or catch-up after closing.

## 8. Read and share

Use **Library** with a local read-only Zotero connection, CSL JSON or manual records. Attach project PDFs separately. Save a page excerpt and choose **Use as claim evidence**. Recheck the page after replacing an attachment. Scans may require OCR. Freeze screening criteria to keep decisions and counts by version.

In **Reports**, choose claims and optional quantitative, mathematical or humanities fields. Preview and save weekly reports, meeting slides or outlines. Updated claims mark earlier exports for review; regenerating or syncing never overwrites the old files. Editable slides require Python and `python-pptx`. Markdown remains available without these tools. A storyboard is not a rendered video.

Word export requires Pandoc. The meeting and poster HTML files open offline. Use `Ctrl+P` to print or save as PDF.

For setup and fictional cases, open **Tutorial and settings** or see the [Getting Started Guide](guide.md).
