// Builds the bilingual setup notices and Apache License 2.0 text.
// The UTF-8 copy is canonical build text; the UTF-16LE copy is read by the
// NSIS fallback license page, so both contain the same complete notices.
import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = new URL("../../", import.meta.url)

export const installerNotice = `科研枢纽（SciNexus）· 安装前请阅读

1. 科研枢纽（SciNexus）是独立维护的 Windows 社区衍生版，基于 Synthetic Sciences 的 OpenScience 2.0.156。本项目与 Synthetic Sciences 及 OpenScience 官方项目无隶属关系，也未获其背书。
2. “科研枢纽 / SciNexus”名称及本版独立图标用于标识本衍生项目。OpenScience 名称、原子标志和原版界面设计归 Synthetic Sciences 所有；本软件仅为客观说明上游来源而提及，不主张相关权利。
3. 本软件依据 Apache License 2.0 修改，保留了原 LICENSE 与 NOTICE，改动过的文件已标明。
4. 原作者另行运营的 Ace 托管服务与本项目无关；本项目不参与、不代理，也不从中获益，默认不接入原作者托管模型。
5. 我们尊重原作者的设计与知识产权。权利人认为本版名称、图标或相关内容可能造成混淆并提出要求时，我们会核实并及时修改或替换。
6. 第三方组件、模型、语音、订阅及外部服务各自遵守其许可与条款，其中部分服务可能由用户另行付费。

完整声明见安装目录 resources 下的 TRADEMARKS.md、NOTICE 与 LICENSE。

Please read before installing

1. SciNexus is an independently maintained Windows community derivative based on OpenScience 2.0.156 by Synthetic Sciences. It is not affiliated with, sponsored by, or endorsed by Synthetic Sciences or the official OpenScience project.
2. The SciNexus name and this edition's original icon identify this derivative project. The OpenScience name, atomic mark, and original interface design belong to Synthetic Sciences; they are mentioned only to state factual provenance, and no rights are claimed.
3. This software is modified under the Apache License 2.0. The original LICENSE and NOTICE are preserved and modified files are marked.
4. The original authors' Ace hosted service is operated independently and is not part of this project. This project does not operate, broker, or profit from it, and its hosted models are not connected by default.
5. We respect the original authors' design and intellectual property and will promptly review and update or replace the name, icon, or related content when a rights holder requests it.
6. Third-party components, models, speech services, subscriptions, and external services remain under their own licenses and terms; some may require separate payment by the user.

The full notices are in TRADEMARKS.md, NOTICE, and LICENSE under resources.

----------------------------------------------------------------------

`

export async function installerLicenseText(baseRoot = root) {
  const license = await readFile(new URL("LICENSE", baseRoot), "utf8")
  return (installerNotice + license).replace(/\r?\n/g, "\r\n")
}

export async function writeInstallerLicense(baseRoot = root) {
  const text = await installerLicenseText(baseRoot)
  await writeFile(new URL("desktop/build/installer-license.txt", baseRoot), "\uFEFF" + text, "utf8")
  await writeFile(new URL("desktop/build/installer-license-utf16le.txt", baseRoot), "\uFEFF" + text, "utf16le")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await writeInstallerLicense()
}
