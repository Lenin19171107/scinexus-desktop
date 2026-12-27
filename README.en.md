> **SciNexus v0.8.0-rc.1** · [Download for Windows 11 x64 · unsigned pre-release](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.8.0-rc.1/SciNexus-0.8.0-rc.1-Windows-x64.exe) · [Workbench guide](docs/en/workbench.md)
>
> Research workbench: press Ctrl+Shift+J for evidence, numerical checks, references and reports. Source reconstructed from the archived app. The previous stable release is described below.

<img src="artwork/exports/scinexus-256.png" width="72" alt="SciNexus Starways Twilight icon">

# SciNexus · 科研枢纽

**Research Agent Workspace · Connecting Models, Tools, and Research**

**Making AI research agents accessible to every researcher!**

Bring your models into one research workspace. Start with a question, compare approaches, and keep an evidence trail you can revisit.

**[Download Windows Installer (v0.4.1)](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe)** · **[Latest Release](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)** · **[Magpie Plugin Repo](https://github.com/Lenin19171107/magpie-agent-scinexus)** · **[User Guide](docs/en/guide.md)** · [简体中文](README.md)

[Environment Guide](docs/en/environment.md) · [Privacy & Costs](docs/en/privacy.md) · [Changelog](CHANGELOG.md) · [Build Guide](desktop/README.md) · [Trademarks & IP](TRADEMARKS.md)

![SciNexus Cover](artwork/scinexus-cover.svg)

> **v0.4.1 Icon Update (Starways Twilight / 星航·暮蓝)**: Both the desktop app and companion Magpie plugin (`v0.2.1`) now feature a deep-space indigo backdrop, a moon-white guiding star, and three converging interstellar routes connecting models, research, and tools; the earlier `v0.4.0` N-mark remains preserved under its release tag.
>
> An independently maintained Windows 11 x64 community edition based on [OpenScience 2.0.156 by Synthetic Sciences](https://github.com/synthetic-sciences/openscience/tree/v2.0.156). Not an official upstream release ([Trademarks & Provenance](TRADEMARKS.md)) and unrelated to other projects sharing the name. `SciNexus-0.4.1-Windows-x64.exe` is unsigned—Windows may warn about an unknown publisher; verify the release source before running.

## See What It Does in One Minute · Example First

![SciNexus tutorial and local examples with synthetic data](docs/images/welcome-en.png)

1. **Explore the full workflow with zero API keys**: Press `Ctrl+,` to inspect **Research examples** (4 fictional cases showing how a single duplicate row shifts germination stats; [View examples](docs/images/examples-en.png)) and the 10-lesson **Offline guide** ([Preview lesson 1](docs/images/guide-en.png)), or use **Ask AI** to prepare text-only first-turn prompts without triggering tools. You can also run the standalone [fictional seedling trial](examples/seedling-trial/README.en.md) offline using only the Python standard library: `python scripts/analyze.py --output results`.
2. **Turn findings and file state into an auditable trail**: In **Research record** ([View research record](docs/images/research-en.png)), document each project's goal, claims, methods, and limitations, link workspace files, compare file sizes and timestamps, and export a Markdown handoff (file checks do not replace experimental verification).
3. **Install the desktop app and plug in your models**: Run [`SciNexus-0.4.1-Windows-x64.exe`](https://github.com/Lenin19171107/scinexus-desktop/releases/download/v0.4.1/SciNexus-0.4.1-Windows-x64.exe) ([Latest Release](https://github.com/Lenin19171107/scinexus-desktop/releases/latest)) or [build from source](desktop/README.md). Open **Models & reasoning** for any OpenAI-compatible URL and key, or configure supported provider subscriptions and local endpoints without upstream sign-in; the picker shows only connected, visible models. In-place upgrades from `OpenScience Enhanced` `0.1.x–0.3.0` or earlier `SciNexus` builds keep your previous folder and `%APPDATA%\OpenScience Enhanced` projects, chats, and settings. Switch UI language (**EN** / **中文**) anytime in settings.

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
| Tools, Shell & Multi-Agent | Native subagents and POSIX compute hooks | PowerShell 7 unified terminal (no fallback to PS 5.1/cmd), 10+ Windows tool detections & confirmation-gated `.venv`/`r-library`, optional Model-Coop `0.16.0` (`Ctrl+Shift+K` & managed subagent controls), opt-in voice input |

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
- **Unsigned status & verification scope**: `SciNexus-0.4.1-Windows-x64.exe` is unsigned (Windows SmartScreen may show an unknown-publisher warning). `v0.4.1` applies only the Starways Twilight icon redesign and release-version alignment on top of the `0.4.0` / `0.4.0-rc.1` baseline (clean-export packaging, off-screen startup/screenshot checks, plugin `node --test` checks, and isolated Magpie `0.1.7582` CLI checks); full interactive Windows installation, in-place user upgrades, and live paid-model end-to-end runs depend on verification in your live environment.
- **Runtime & privacy notes**: If commands are refused due to a missing sandbox backend, check workspace isolation and approval settings (dedicated POSIX jobs still require Git Bash). Update checks leave owner/repo blank by default and never auto-download installers. If you enable upstream sign-in, review **Customize → Permissions → Data & privacy → Share session traces** before working with unpublished research.

## Documentation, History & Contribute

[Build instructions](desktop/README.md) · [User Guide](docs/en/guide.md) · [Environment Guide](docs/en/environment.md) · [Privacy & Costs](docs/en/privacy.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Apache 2.0](LICENSE) · [Notices](NOTICE) · [Trademarks & IP](TRADEMARKS.md)

Keep API keys, real research data, and unpublished manuscripts out of issues, screenshots, and examples.
