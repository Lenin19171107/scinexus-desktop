<div align="center">

<img src="artwork/exports/scinexus-256.png" width="76" alt="Starways Twilight">

# SciNexus · 科研枢纽

**Making AI research agents accessible to every researcher!**

[**All releases & pre-releases**](https://github.com/Lenin19171107/scinexus-desktop/releases)　·　[Stable 0.4.1](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)　·　[Download 0.9.0-rc.3](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.9.0-rc.3/SciNexus-0.9.0-rc.3-Windows-x64.exe)　·　[简体中文](README.md)

[Get started](docs/en/guide.md)　/　[Research workbench](docs/en/workbench.md)　/　[Work with AI](docs/en/relay.md)　/　[Optional Magpie plugin](https://github.com/Lenin19171107/magpie-agent-scinexus)

</div>

Which dataset supported last week's finding? Does it still hold after removing duplicate rows? SciNexus keeps **claims, sources, analysis steps and deliverables** together. Work by hand or let your own model handle the steps you authorize.

![Work with AI: describe a goal, inspect context and set permissions. Synthetic project, Chinese UI.](docs/images/rc/collaboration.png)

> **Choose your build.** The current public build is the pre-release candidate **`v0.9.0-rc.3`** ([download the Windows x64 installer](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.9.0-rc.3/SciNexus-0.9.0-rc.3-Windows-x64.exe), unsigned; screenshot still shows `0.9.0-rc.1` with a synthetic project). Download just one `.exe`. Save your work and quit from the tray before upgrading. The stable release 0.4.1 does not include the new workbench.
>
> Independently maintained community edition based on [OpenScience 2.0.156 by Synthetic Sciences](https://github.com/synthetic-sciences/openscience/tree/v2.0.156). **Not an official upstream product or release**, and not affiliated with or endorsed by upstream or similarly named projects. [Provenance](TRADEMARKS.md) · [Privacy and costs](docs/en/privacy.md)

## Start with your own question

Open a project and press **`Ctrl+Shift+J`**. The first workflow needs no model.

| Goal | Start here | What you get |
| --- | --- | --- |
| Check a number yourself | **Numerical checks → offline pilot** | See how duplicate rows, denominators and thresholds affect a claim. |
| Get guidance | **Work with AI → Not sure? Let AI ask first** | Preview the request before sending, or select a passage and press `Ctrl+I`. |
| Delegate several steps | **Work within agreed scope** | Set categories and an expiry. Pause, take over and decide whether to adopt each draft. |
| Review or undo work | **Work log** and **Versions** | See who did what and restore tracked text files without calling a model. |

**Try this in chat:**

> Help me pick up this project. Ask one question at a time, starting with what I want to solve. Once you understand the materials, separate what I can do myself from what you can handle. Wait for my approval before using the workbench for step one. Tell me what was done, what needs my decision and what remains unverified.

<details>
<summary><strong>Walkthrough: check the numbers, inspect the receipts and restore a file</strong></summary>

**Check the numbers.** The sample has one duplicate row. After deduplication the relative increase falls short of the claim.

![Offline calculation with synthetic data](docs/images/rc/numbers.png)

**Inspect the receipts.** Pull usage stats on demand. Session and Magpie app totals overlap. Prices are estimates; missing prices do not mean free use.

![Usage and receipts](docs/images/rc/journal.png)

**Restore a file.** Guarded text edits keep the previous version and protect independent changes. External apps and arbitrary shell scripts are not covered.

![Roll back one file or one run](docs/images/rc/versions.png)

</details>

## Highlights in v0.9.0-rc.3 (unpublished candidate)

- **Any local file, without a fixed app-level size cap**: The chat composer’s file picker no longer filters by extension, so any local file can be selected. Known types keep their MIME mappings, while unknown or generic binary files fall back to `application/octet-stream`; attachments retain their original filename and MIME type, and the backend no longer counts base64 transport of non-text binary attachments as prompt text. SciNexus no longer rejects files at a fixed `20 MiB` threshold; practical limits come from local memory, desktop/browser transport, the interface protocol, and the connected model or provider. **Whether a file can be directly interpreted depends on the connected model or provider**; allowing selection and sending does not mean every model natively supports that format, nor that SciNexus parses every file locally. See [attachment-universal.patch](desktop/script/attachment-universal.patch).
- **Model-Coop `0.17.0` and default-off collaboration**: Multi-agent collaboration (`coop.enabled`) and local Codex Model-Coop sync (`modelCoopSync`) are **off by default**. Role import uses a manual read-only preview that never applies automatically. No personal model IDs, allowlists, or Magpie dependencies are required by default.
- **Context meter and cross-model compaction**: Tracks the last actual model used, displays the expected trigger line (lower of $90\%$ of the effective window and usable input budget when auto-compaction is on), and blocks silent model substitution on automatic `title`, `summary`, and `compaction` requests.
- **Attachments, PDF input, and wake fixes**: Explicitly archive original image attachments from the current message into the project (`scinexus_save_chat_images`, never overwrites). OpenAI-compatible routes read PDFs page-by-page via local Python + PyMuPDF (`scinexus_pdf_page`), and `responses` routes declare native PDF input modalities. Local runtime builds apply both [context-recovery.patch](desktop/script/context-recovery.patch) and [attachment-universal.patch](desktop/script/attachment-universal.patch) by default (a non-strict build failure falls back to the official prebuilt runtime, and explicit official selection uses it too; neither includes these patches); the former fixes Responses stream failure detection, bounded excerpted compaction, and background-wake model inheritance (build steps in [desktop/README.md](desktop/README.md)).
- **Transcription fallback and busy-session copy**: Loopback gateways fall back to `/models?kind=transcription` when a transcription model is absent from `/models`; busy sessions keep your draft intact and explain why sending was skipped.

## Bring a model or start offline

- **Manual:** Press `Ctrl+,` for the [offline examples](docs/images/examples-en.png). The [synthetic seedling trial](examples/seedling-trial/README.en.md) also runs with Python's standard library.
- **AI:** Use **Models & reasoning** to add a compatible API and key, or connect a supported subscription, local model or gateway. No upstream account is required. Delegation needs a tool-capable model.
- **Permissions:** The default asks before acting. Installations need separate approval and independent review starts disabled. Third-party services may charge for requests. [Usage guardrails](docs/images/rc/budget.png) are not an account spending cap.

## Magpie Agent Plugin (`v0.2.1`)

SciNexus runs standalone without Magpie. If you already use [Magpie](https://usemagpie.ai) (personally recommended by the maintainer with no affiliation or financial interest), the companion plugin [`Lenin19171107/magpie-agent-scinexus`](https://github.com/Lenin19171107/magpie-agent-scinexus) (`v0.2.1`) syncs authorized models locally:

1. **Remove `0.1.0` first if previously installed**: Switch off the older `0.1.0` (`OpenScience-增强版`) plugin on Magpie's **Agents** page and remove it on **Plugins** before adding `0.2.1` to prevent ID and config conflicts.
2. **Add via Magpie or release archive**: Open the Magpie community listing entry [`https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus`](https://usemagpie.ai/p/github/Lenin19171107/magpie-agent-scinexus) (synced via GitHub `magpie-plugin` topic as an unofficial plugin, not an official Magpie endorsement), or download [`magpie-agent-scinexus-0.2.1.zip`](https://github.com/Lenin19171107/magpie-agent-scinexus/releases/download/v0.2.1/magpie-agent-scinexus-0.2.1.zip), extract it, and add the folder containing `package.json` under **Plugins → Add a plugin** (CLI: `magpie plugin add "D:\Plugins\magpie-agent-scinexus"`).
3. **Enable and verify**: Launch SciNexus once normally, switch on **`SciNexus · 科研枢纽`** (Agent ID `openscience-enhanced`) on Magpie's **Agents** page, pick a model, and confirm it appears in **both** **Plugins → Installed** and **Agents → Local** (installed plugin status alone is not enough).

- Writes only loopback gateway URL, dedicated credential, and authorized catalog to `~/.config/openscience-enhanced/magpie.json` (internal provider ID `ose-magpie`; ignored by `--user-data-dir` isolated profiles). Applies `defaultModel` to new chats only, preserves manual endpoints and calibrations when off, keeps chosen reasoning effort on Magpie's gateway side (`0.1.7582`), and leaves Library sync off by default.

## Upstream Baseline vs. SciNexus Enhancements

| Area | Upstream OpenScience 2.0.156 | SciNexus Original & Community Enhancements |
| --- | --- | --- |
| Desktop & Setup | Core research agent workspace, built-in tools, and sandbox/approval framework | Original **Starways Twilight** (**星航·暮蓝**) icon system, single dark setup wizard & bilingual splash, Simplified Chinese first + full English switch, tray mode, zoom persistence, non-destructive project removal, and protected-path guards |
| Onboarding & Auditability | Direct project chat workspace | 10-lesson Offline guide, pure-teaching tool restrictions, Ask AI templates, 4 fictional Research examples, offline seedling-trial verifier, Research record & Markdown handoffs |
| Models & Privacy Isolation | Upstream sign-in and optional Ace hosted service | Default BYOK (Ace hidden), default filtering of 324 provider env keys, generic OpenAI-compatible setup, per-model limit calibration, context meter, Magpie `v0.2.1` sync |
| Tools, Shell & Multi-Agent | Native subagents and POSIX compute hooks | PowerShell 7 unified terminal (no fallback to PS 5.1/cmd), 10+ Windows tool detections & confirmation-gated `.venv`/`r-library`, optional Model-Coop `0.17.0` (`Ctrl+Shift+K` & managed subagent controls), opt-in voice input |

- **Optional external services**: Cloud/local model APIs, provider subscriptions, compatible speech transcription services, PyPI/PyTorch/CRAN package downloads, and Synthetic Sciences' [Ace service](https://openscience.sh/docs/#/openscience/models) (if manually enabled under Advanced options) are independent third-party services governed by their own terms and billing.

<details>
<summary>Preview multi-agent collaboration and research tools (synthetic data)</summary>

These demos use synthetic data only and do not show real accounts, projects, or installation histories.

![Collaboration settings](docs/images/coop-en.gif)
![Research tools](docs/images/tools-en.gif)

</details>

## Free Scope, Compatibility & Verification Boundaries

- **What is free**: The SciNexus desktop app, all offline lessons, fabricated examples, Research record, environment helper, and companion Magpie plugin are free and open source under `Apache-2.0`, with no subscription fees, markups, or telemetry. Third-party model APIs, subscriptions (which may exclude API usage), transcription services, and manually enabled Ace follow their providers' billing terms.
- **Upgrade & compatibility**: Fresh installs target folder leaf `SciNexus`, while preserving `appId` (`org.openscienceenhanced.desktop`), internal npm name `openscience-enhanced`, data root `%APPDATA%\OpenScience Enhanced`, Magpie file `~/.config/openscience-enhanced/magpie.json` (`ose-magpie`), and upstream `openscience.exe` command names. Upgrades keep existing data, uninstall leaves user data untouched, and Windows auto-startup is off.
- **Checks:** Earlier `0.9.0-rc.1` was installed over `0.8` and launched on Windows 11, with isolated backend tests covering draft adoption, project isolation, request limits, and rollback. This `0.9.0-rc.3` prep pass covers static docs, link, JSON, package-version, and runtime-patch configuration checks; the new installer build and live end-to-end checks are still pending before release. Third-party model compatibility and billing vary.
- **Runtime & privacy notes**: If commands are refused due to a missing sandbox backend, check workspace isolation and approval settings (dedicated POSIX jobs still require Git Bash). Update checks leave owner/repo blank by default and never auto-download installers. If you enable upstream sign-in, review **Customize → Permissions → Data & privacy → Share session traces** before working with unpublished research.

## Documentation, History & Contribute

[Build instructions](desktop/README.md) · [User Guide](docs/en/guide.md) · [Environment Guide](docs/en/environment.md) · [Privacy & Costs](docs/en/privacy.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Apache 2.0](LICENSE) · [Notices](NOTICE) · [Trademarks & IP](TRADEMARKS.md)

Keep API keys, real research data, and unpublished manuscripts out of issues, screenshots, and examples.
