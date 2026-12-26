const LANGUAGES = [
  { value: "zh", zh: "中文（普通话）", en: "Chinese (Mandarin)" },
  { value: "en", zh: "英语", en: "English" },
]

function element(doc, tag, className = "", text = "") {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function style(node, values) {
  for (const [name, value] of Object.entries(values)) node.style.setProperty(name, value)
  return node
}

function codeNode(doc, text) {
  return element(doc, "code", "", text)
}

function normalizeLanguage(value) {
  return typeof value === "string" && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value.trim())
    ? value.trim().toLowerCase()
    : "zh"
}

function normalizeKey(value) {
  const source = value && typeof value === "object" ? value : {}
  return {
    available: source.available !== false,
    stored: source.stored === true,
    readable: source.readable === true,
  }
}

function voiceFailure(code, status, t) {
  const http = Number.isInteger(status) && status > 0 ? `（HTTP ${status}）` : ""
  const httpEn = Number.isInteger(status) && status > 0 ? ` (HTTP ${status})` : ""
  switch (code) {
    case "invalid":
      return t(
        "请求内容不完整或格式无效，设置未保存。请检查填写内容后重试。",
        "The request was incomplete or malformed, so nothing was saved. Check the form and try again."
      )
    case "language":
      return t("请选择支持的听写语言。", "Choose a supported dictation language.")
    case "url":
      return t(
        "转写服务地址无效。请填写完整的 http(s) 地址，例如 http://127.0.0.1:8080/v1 或 https://example.com/v1，不要带用户名、密码或 # 片段。",
        "The transcription service URL is invalid. Enter a complete http(s) URL such as http://127.0.0.1:8080/v1 or https://example.com/v1, without a username, password, or # fragment."
      )
    case "insecure":
      return t(
        "只有本机地址（127.0.0.1、localhost、::1）可以使用 http；其他地址必须使用 https。",
        "Only loopback addresses (127.0.0.1, localhost, ::1) may use http; all other addresses must use https."
      )
    case "model":
      return t(
        "模型名无效，或服务返回的模型列表中没有这个模型。模型名需为 1–200 个字符且不含控制字符；如果服务提供了模型列表，请核对名称后重试。",
        "The model name is invalid, or the service's model list does not include it. Use 1–200 characters without control characters; if the service lists models, check the exact name and try again."
      )
    case "key":
      return t(
        "密钥格式无效，请重新填写，或留空以使用已保存的密钥。",
        "The API key format is invalid. Enter it again, or leave the field blank to use the saved key."
      )
    case "secure":
      return t(
        "系统安全存储当前不可用，无法加密保存或解密密钥。请确认 Windows 用户会话和磁盘处于可用状态后重试。",
        "System secure storage is unavailable, so the key cannot be encrypted or decrypted. Check the Windows user session and disk, then try again."
      )
    case "missing":
      return t(
        "尚未保存密钥。请先填写并保存密钥；如果所选服务不需要密钥，可以留空。",
        "No key is saved yet. Enter and save one first; if your service does not require a key, leave this blank."
      )
    case "corrupt":
      return t(
        "已保存的密钥无法解密，请重新填写密钥并保存。",
        "The saved key cannot be decrypted. Enter the key again and save."
      )
    case "storage":
      return t(
        "应用私有目录读写失败，请检查目录权限后重试。",
        "Could not read or write the app's private folder. Check its permissions and try again."
      )
    case "save":
      return t(
        "保存设置失败，设置未更改；请稍后重试。",
        "Settings could not be saved and were left unchanged. Try again later."
      )
    case "config":
      return t(
        "无法读取当前应用设置，请关闭并重新打开配置中心后重试。",
        "Current app settings could not be read. Close and reopen the settings center, then try again."
      )
    case "offline":
      return t(
        "无法连接转写服务。请检查地址是否正确、服务是否已启动，以及网络或代理是否可用。",
        "Could not reach the transcription service. Check the address, make sure the service is running, and verify your network or proxy."
      )
    case "timeout":
      return t(
        "连接转写服务超时。请确认服务已启动且网络可用，或稍后重试。",
        "The transcription service timed out. Check that it is running and your network is available, then try again."
      )
    case "auth":
      return t(
        `转写服务拒绝了该密钥${http}。请核对密钥和转写权限后重试。`,
        `The transcription service rejected the key${httpEn}. Check the key and its transcription permission, then try again.`
      )
    case "unknown":
      return t(
        `服务已响应${http}，但响应无法解析，因此无法确认转写能力。请检查服务版本和配置。`,
        `The service responded${httpEn}, but its response could not be understood, so transcription capability could not be confirmed. Check the service version and configuration.`
      )
    case "disabled":
      return t("语音输入当前已关闭，请先开启并保存设置。", "Voice input is currently off. Turn it on and save your settings first.")
    case "audio":
      return t("录音为空或格式不受支持，请重新录音。", "The recording is empty or its format is not supported. Record again.")
    case "size":
      return t("录音文件过大，请缩短录音后重试。", "The recording is too large. Shorten it and try again.")
    case "empty":
      return t("没有识别到文字，请检查麦克风后重试。", "No text was recognized. Check your microphone and try again.")
    case "origin":
      return t("仅本地工作区允许使用语音输入。", "Voice input is only available in local workspaces.")
    case "bridge":
      return t("无法连接配置中心主进程，请重试。", "Could not reach the settings process. Try again.")
    default:
      return t("操作未完成，请检查输入后重试。", "The action did not complete. Check the inputs and try again.")
  }
}

function divider(doc) {
  return style(element(doc, "hr"), {
    width: "100%",
    height: "0",
    margin: "0",
    border: "0",
    "border-top": "1px solid var(--border)",
  })
}

function hint(doc, text) {
  return style(element(doc, "p", "muted", text), {
    margin: "0",
    "font-size": "var(--fs-desc)",
    "line-height": "var(--lh)",
  })
}

function flowChip(doc, text) {
  return style(element(doc, "span", "", text), {
    padding: "4px 11px",
    border: "1px solid var(--border)",
    "border-radius": "999px",
    background: "var(--surface-subtle)",
    color: "var(--text)",
    "font-size": "var(--fs-desc)",
    "line-height": "var(--lh)",
  })
}

function appendMaintainerNote(doc, container, t) {
  const callout = style(element(doc, "aside"), {
    display: "flex",
    "flex-direction": "column",
    gap: "8px",
    padding: "14px 16px",
    border: "1px solid var(--accent-border)",
    "border-radius": "var(--radius)",
    background: "var(--accent-soft)",
  })
  const title = style(element(doc, "strong", "", t("本项目维护者目前的用法（仅供参考）", "How the maintainer currently uses it (for reference only)")), {
    color: "var(--text-strong)",
    "font-size": "var(--fs-body)",
    "line-height": "var(--lh)",
  })
  callout.appendChild(title)

  const original = t(
    [
      "维护者自己用「喜鹊 + Codex」做语音转写：在喜鹊里启用 ",
      "，它借用你已经登录的 Codex 的转写能力，维护者日常使用中没有产生额外费用。照这个思路，三个输入框可以这样填：地址 ",
      "，密钥 ",
      "，模型 ",
      "。这条路需要你先装好喜鹊和 Codex，再花一点时间研究、调通，不一定一次就能成功。这只是维护者的个人经验分享，和喜鹊、OpenAI 都没有任何立场或经济上的关系。适不适合你、要不要用，都由你自己决定。",
    ],
    [
      "The maintainer uses “Magpie + Codex” for speech transcription: enable ",
      " in Magpie, which borrows the transcription capability of the Codex you are already signed in to. In the maintainer's daily use, this has not incurred extra charges. Along these lines, the three fields can be filled in as follows: address ",
      ", key ",
      ", model ",
      ". This route requires you to install Magpie and Codex first, then spend some time researching and getting it working; it may not succeed on the first try. This is only the maintainer's personal experience, with no position or financial relationship with Magpie or OpenAI. Whether it suits you and whether to use it are entirely up to you.",
    ]
  )
  const body = style(element(doc, "p"), {
    margin: "0",
    color: "var(--text)",
    "font-size": "var(--fs-desc)",
    "line-height": "var(--lh)",
  })
  body.append(
    doc.createTextNode(original[0]),
    codeNode(doc, "codex/codex-transcribe"),
    doc.createTextNode(original[1]),
    codeNode(doc, "http://127.0.0.1:3425/v1"),
    doc.createTextNode(original[2]),
    codeNode(doc, "magpie"),
    doc.createTextNode(original[3]),
    codeNode(doc, "codex/codex-transcribe"),
    doc.createTextNode(original[4])
  )
  callout.appendChild(body)
  container.appendChild(callout)
  container.appendChild(hint(
    doc,
    t(
      "以上仅为示例，不是默认值；本页默认关闭，不会预填这些内容。",
      "This is only an example, not a default; the feature is off by default and these values are not prefilled."
    )
  ))
}

function buildGuide(doc, t) {
  const details = element(doc, "details")
  const summary = element(doc, "summary")
  summary.appendChild(doc.createTextNode(t("展开教程", "Expand guide")))
  summary.appendChild(style(element(
    doc,
    "span",
    "",
    t("原理、三种做法、费用与隐私、排错、维护者用法", "How it works, three ways to run it, cost & privacy, troubleshooting, maintainer's setup")
  ), {
    "margin-left": "8px",
    color: "var(--text-muted)",
    "font-size": "var(--fs-desc)",
    "font-weight": "400",
  }))
  details.appendChild(summary)

  const body = element(doc, "div", "stack")
  body.style.setProperty("gap", "18px")

  const principle = element(doc, "section", "stack")
  principle.style.setProperty("gap", "8px")
  principle.appendChild(element(doc, "h3", "", t("原理", "How it works")))
  const flow = style(element(doc, "div", "row"), {
    gap: "8px",
    "row-gap": "8px",
  })
  flow.setAttribute("aria-label", t("转写流程", "Transcription flow"))
  const arrow = () => style(element(doc, "span", "", "→"), {
    color: "var(--accent-text)",
    "font-size": "var(--fs-body)",
  })
  flow.append(
    flowChip(doc, t("录音", "Record")),
    arrow(),
    flowChip(doc, t("发给你填的转写服务", "Send to your transcription service")),
    arrow(),
    flowChip(doc, t("返回文字", "Return text"))
  )
  principle.appendChild(flow)
  principle.appendChild(element(
    doc,
    "p",
    "",
    t(
      "语音输入只负责录音和插入文字。录音结束后，音频会提交到所填地址的 /audio/transcriptions，并附上模型名和听写语言；服务返回的文字只会插入当前输入框，不会自动发送。没有保存密钥时不会发送 Authorization 请求头。",
      "Voice input only records audio and inserts text. When recording ends, the audio is submitted to /audio/transcriptions at the address you entered, together with the model name and dictation language. Returned text is inserted into the current input box and is never sent automatically. No Authorization header is sent when no key is saved."
    )
  ))
  body.appendChild(principle)

  const approaches = element(doc, "section", "stack")
  approaches.style.setProperty("gap", "8px")
  approaches.appendChild(element(doc, "h3", "", t("三种做法", "Three ways to run a service")))
  const approachesList = element(doc, "ul")
  const approachItems = [
    [
      t(
        "本机 Whisper 类服务：在自己电脑上运行兼容 OpenAI 转写接口的服务（例如基于 Whisper 的本地服务），地址通常形如 http://127.0.0.1:端口/v1，通常无需密钥；速度和准确率取决于本机硬件与模型。",
        "Local Whisper-style service: run a service on your own computer that is compatible with the OpenAI transcription API (for example, a local Whisper-based service). The address usually looks like http://127.0.0.1:port/v1 and often needs no key; speed and accuracy depend on your hardware and model."
      ),
      t("本机 Whisper 类服务：", "Local Whisper-style service: "),
    ],
    [
      t(
        "云端兼容服务：使用提供 OpenAI 兼容 /audio/transcriptions 接口的云端服务。地址必须使用 https://，按服务商要求填写密钥和模型名；音频会发送到该服务，可能计费。",
        "Cloud-compatible service: use a cloud service that provides an OpenAI-compatible /audio/transcriptions endpoint. The address must use https://; enter the key and model name as required by the provider. Audio is sent to that service and may be billed."
      ),
      t("云端兼容服务：", "Cloud-compatible service: "),
    ],
    [
      t(
        "喜鹊 codex/codex-transcribe：如果你已经安装并配置喜鹊，也可以把它提供的本地兼容地址接进来，模型名填写 codex/codex-transcribe。具体见下方维护者用法。",
        "Magpie codex/codex-transcribe: if you already have Magpie installed and configured, you can connect the local compatible address it provides and enter codex/codex-transcribe as the model name. See the maintainer's setup below."
      ),
      t("喜鹊 codex/codex-transcribe：", "Magpie codex/codex-transcribe: "),
    ],
  ]
  for (const [full, label] of approachItems) {
    const item = element(doc, "li")
    const strong = element(doc, "strong", "", label)
    item.append(strong, doc.createTextNode(full.slice(label.length)))
    approachesList.appendChild(item)
  }
  approaches.appendChild(approachesList)
  body.appendChild(approaches)

  const privacy = element(doc, "section", "stack")
  privacy.style.setProperty("gap", "8px")
  privacy.appendChild(element(doc, "h3", "", t("费用和隐私", "Cost and privacy")))
  privacy.appendChild(element(
    doc,
    "p",
    "",
    t(
      "录音会发送到你填写的转写服务，音频不再只停留在本机。云端服务可能按用量计费，也可能有自己的隐私政策；本软件不内置、不代管、也不订阅任何转写服务，无法保证第三方服务的可用性、计费或数据处理方式，请自行判断并阅读所选服务的条款。密钥只保存在本机，经系统安全存储加密，界面不会回显；音频不附带对话、文件或页面内容。",
      "Recordings are sent to the transcription service you enter, so audio does not stay only on this device. Cloud services may charge by usage and may have their own privacy policies. This app does not bundle, operate, or subscribe to any transcription service, and cannot guarantee a third-party service's availability, billing, or data handling; use your own judgment and read the terms of the service you choose. Keys are stored only on this device, encrypted with system secure storage, and never shown again; audio is sent without conversations, files, or page contents."
    )
  ))
  body.appendChild(privacy)

  const troubleshooting = element(doc, "section", "stack")
  troubleshooting.style.setProperty("gap", "8px")
  troubleshooting.appendChild(element(doc, "h3", "", t("排错", "Troubleshooting")))
  troubleshooting.appendChild(element(
    doc,
    "p",
    "muted",
    t(
      "下面按原因列出可能出现的失败码（括号内为返回的 code）：",
      "Failure codes that may be returned, grouped by cause (the code is shown in parentheses):"
    )
  ))
  const troubles = element(doc, "ul")
  const troubleItems = [
    t(
      "地址与安全（url、insecure）：地址必须是完整的 http(s) 地址，不能包含用户名、密码或 #；只有 127.0.0.1、localhost、::1 可以使用 http，其他地址必须使用 https。",
      "Address and security (url, insecure): the address must be a complete http(s) URL without a username, password, or # fragment. Only 127.0.0.1, localhost, and ::1 may use http; all other addresses must use https."
    ),
    t(
      "模型、语言与请求（model、language、invalid）：模型名需为 1–200 个字符且不含控制字符；请选择支持的听写语言，并检查填写内容是否完整。",
      "Model, language, and request (model, language, invalid): the model name must be 1–200 characters without control characters; choose a supported dictation language and make sure the form is complete."
    ),
    t(
      "密钥与系统存储（key、secure、missing、corrupt、storage）：密钥格式无效时重新填写；Windows 安全存储不可用、密钥无法解密或应用私有目录读写失败时，按提示处理后重试。",
      "Key and system storage (key, secure, missing, corrupt, storage): re-enter the key if its format is invalid; if Windows secure storage is unavailable, the key cannot be decrypted, or the app's private folder cannot be read or written, follow the message and try again."
    ),
    t(
      "连接与响应（offline、timeout、auth、unknown）：确认服务已启动、地址正确、网络或代理可用；auth 表示密钥被拒（HTTP 401/403）；unknown 表示服务有响应但无法解析或确认转写能力。",
      "Connection and response (offline, timeout, auth, unknown): make sure the service is running, the address is correct, and the network or proxy works. auth means the key was rejected (HTTP 401/403); unknown means the service responded but its transcription capability could not be parsed or confirmed."
    ),
    t(
      "保存与配置（save、config、bridge、origin）：保存或读取设置失败时重试并重新打开配置中心；origin 表示当前不在本地工作区。",
      "Saving and configuration (save, config, bridge, origin): retry and reopen the settings center if saving or reading settings fails; origin means you are not in a local workspace."
    ),
    t(
      "开关与录音（disabled、audio、size、empty）：先开启并保存语音输入；录音为空或格式不受支持时重新录音；size 表示录音过大；empty 表示没有识别到文字。",
      "Switch and recording (disabled, audio, size, empty): turn on and save voice input first; record again if the audio is empty or unsupported; size means the recording is too large; empty means no text was recognized."
    ),
  ]
  for (const item of troubleItems) troubles.appendChild(element(doc, "li", "", item))
  troubleshooting.appendChild(troubles)
  body.appendChild(troubleshooting)

  const maintainer = element(doc, "section", "stack")
  maintainer.style.setProperty("gap", "8px")
  maintainer.appendChild(element(doc, "h3", "", t("维护者用法", "Maintainer's setup")))
  appendMaintainerNote(doc, maintainer, t)
  body.appendChild(maintainer)

  details.appendChild(body)
  return details
}

export async function render(root, ctx) {
  const doc = root.ownerDocument || document
  const t = typeof ctx.t === "function" ? (zh, en) => ctx.t(zh, en) : (zh, en) => ctx.zh ? zh : en
  const prefs = ctx.prefs && typeof ctx.prefs === "object" ? ctx.prefs : {}
  const prefsVoice = prefs.voice && typeof prefs.voice === "object" ? prefs.voice : {}
  const voice = {
    enabled: prefsVoice.enabled === true,
    language: normalizeLanguage(prefsVoice.language),
    url: typeof prefsVoice.url === "string" ? prefsVoice.url : "",
    model: typeof prefsVoice.model === "string" ? prefsVoice.model : "",
  }
  let keyState = { available: true, stored: false, readable: false }
  let busy = false
  let busyAction = ""

  root.replaceChildren()
  const page = style(element(doc, "div", "stack"), { gap: "14px" })
  page.setAttribute("aria-labelledby", "ose-voice-title")
  root.appendChild(page)

  const header = style(element(doc, "div", "row"), { gap: "10px", "align-items": "center" })
  const heading = style(element(doc, "h2", "", t("语音输入", "Voice input")), { margin: "0" })
  heading.id = "ose-voice-title"
  const badge = style(element(doc, "span", "badge", t("高级功能", "Advanced feature")), {
    padding: "3px 9px",
    border: "1px solid var(--accent-border)",
    "border-radius": "999px",
    background: "var(--accent-soft)",
    color: "var(--accent-text)",
    "font-size": "var(--fs-min)",
    "font-weight": "600",
    "line-height": "1.3",
    "white-space": "nowrap",
  })
  header.append(heading, badge)
  page.appendChild(header)

  page.appendChild(style(
    element(
      doc,
      "p",
      "muted",
      t(
        "语音输入默认关闭。开启并保存后，本地工作区的输入框会显示麦克风按钮；录音只用于转写，识别出的文字只插入输入框，不会自动发送。本软件不内置转写服务，需要你自行填写一个可用的服务地址。",
        "Voice input is off by default. When enabled and saved, a microphone button appears in local workspace input boxes. Recordings are used only for transcription, and recognized text is inserted into the input box without being sent. This app does not bundle a transcription service; enter an address for a service you choose."
      )
    ),
    { margin: "0", "max-width": "76ch" }
  ))

  const notice = element(doc, "div", "notice")
  notice.hidden = true
  notice.setAttribute("role", "status")
  notice.setAttribute("aria-live", "polite")

  const card = style(element(doc, "section", "stack"), {
    gap: "16px",
    padding: "18px 20px",
    border: "1px solid var(--border)",
    "border-radius": "var(--radius-large)",
    background: "var(--surface)",
  })
  page.appendChild(card)

  const enabledRow = style(element(doc, "label"), {
    display: "flex",
    "align-items": "center",
    "justify-content": "space-between",
    gap: "20px",
    cursor: "pointer",
  })
  const enabledCopy = style(element(doc, "span"), {
    display: "flex",
    "flex-direction": "column",
    gap: "4px",
    "min-width": "0",
  })
  enabledCopy.append(
    style(element(doc, "span", "", t("启用语音输入", "Enable voice input")), {
      color: "var(--text-strong)",
      "font-size": "var(--fs-title)",
      "font-weight": "620",
      "line-height": "1.35",
    }),
    style(element(doc, "span", "", t(
      "默认关闭。保存后需重启科研枢纽，工作区才会显示麦克风按钮。",
      "Off by default. Restart SciNexus after saving for the microphone button to appear in the workspace."
    )), {
      color: "var(--text-muted)",
      "font-size": "var(--fs-desc)",
      "line-height": "var(--lh)",
    })
  )
  const enabledControl = style(element(doc, "span"), {
    display: "inline-flex",
    "align-items": "center",
    gap: "10px",
    flex: "none",
  })
  const enabledState = style(element(doc, "span", "", voice.enabled ? t("已开启", "On") : t("已关闭", "Off")), {
    color: voice.enabled ? "var(--accent-text)" : "var(--text-muted)",
    "font-size": "var(--fs-desc)",
  })
  const enabledInput = element(doc, "input", "switch-input")
  enabledInput.type = "checkbox"
  enabledInput.id = "ose-voice-enabled"
  enabledInput.name = "enabled"
  enabledInput.setAttribute("role", "switch")
  enabledInput.setAttribute("aria-label", t("启用语音输入", "Enable voice input"))
  enabledInput.checked = voice.enabled
  enabledControl.append(enabledState, enabledInput)
  enabledRow.append(enabledCopy, enabledControl)
  card.appendChild(enabledRow)
  card.appendChild(divider(doc))

  const form = element(doc, "form", "stack")
  form.noValidate = true
  form.style.setProperty("gap", "16px")
  card.appendChild(form)

  const addressField = style(element(doc, "div", "field"), { gap: "6px" })
  const addressLabel = element(doc, "label", "", t("转写服务地址", "Transcription service URL"))
  addressLabel.htmlFor = "ose-voice-url"
  const urlInput = element(doc, "input")
  urlInput.id = "ose-voice-url"
  urlInput.name = "url"
  urlInput.type = "text"
  urlInput.inputMode = "url"
  urlInput.autocomplete = "off"
  urlInput.spellcheck = false
  urlInput.placeholder = t("http://127.0.0.1:8080/v1 或 https://example.com/v1", "http://127.0.0.1:8080/v1 or https://example.com/v1")
  urlInput.value = voice.url
  addressField.append(
    addressLabel,
    urlInput,
    hint(
      doc,
      t(
        "填写兼容 OpenAI /audio/transcriptions 的服务地址。只有本机地址（127.0.0.1、localhost、::1）可以使用 http，其他地址必须使用 https，且不要带用户名、密码或 # 片段。",
        "Enter a service URL compatible with OpenAI /audio/transcriptions. Only loopback addresses (127.0.0.1, localhost, ::1) may use http; all other addresses must use https, without a username, password, or # fragment."
      )
    )
  )
  form.appendChild(addressField)

  const grid = style(element(doc, "div"), {
    display: "grid",
    "grid-template-columns": "repeat(auto-fit, minmax(208px, 1fr))",
    gap: "16px 18px",
    "align-items": "start",
  })
  form.appendChild(grid)

  const keyField = style(element(doc, "div", "field"), { gap: "6px" })
  const keyLabel = element(doc, "label", "", t("密钥（可留空）", "API key (optional)"))
  keyLabel.htmlFor = "ose-voice-key"
  const keyInput = element(doc, "input")
  keyInput.id = "ose-voice-key"
  keyInput.name = "apiKey"
  keyInput.type = "password"
  keyInput.autocomplete = "new-password"
  keyInput.spellcheck = false
  const keyHint = hint(doc, "")
  keyHint.setAttribute("aria-live", "polite")
  keyField.append(keyLabel, keyInput, keyHint)
  grid.appendChild(keyField)

  const modelField = style(element(doc, "div", "field"), { gap: "6px" })
  const modelLabel = element(doc, "label", "", t("模型名", "Model name"))
  modelLabel.htmlFor = "ose-voice-model"
  const modelInput = element(doc, "input")
  modelInput.id = "ose-voice-model"
  modelInput.name = "model"
  modelInput.type = "text"
  modelInput.autocomplete = "off"
  modelInput.spellcheck = false
  modelInput.maxLength = 200
  modelInput.placeholder = t("填写服务支持的模型名", "Service model name")
  modelInput.value = voice.model
  modelField.append(
    modelLabel,
    modelInput,
    hint(doc, t("转写时会把这个模型名发送给服务。", "This model name is sent to the service when transcribing."))
  )
  grid.appendChild(modelField)

  const languageField = style(element(doc, "div", "field"), { gap: "6px" })
  const languageLabel = element(doc, "label", "", t("听写语言", "Dictation language"))
  languageLabel.htmlFor = "ose-voice-language"
  const languageSelect = element(doc, "select")
  languageSelect.id = "ose-voice-language"
  languageSelect.name = "language"
  const ensureLanguageOption = value => {
    if (Array.from(languageSelect.options).some(option => option.value === value)) return
    const option = element(doc, "option", "", value)
    option.value = value
    languageSelect.appendChild(option)
  }
  for (const item of LANGUAGES) {
    const option = element(doc, "option", "", t(item.zh, item.en))
    option.value = item.value
    languageSelect.appendChild(option)
  }
  ensureLanguageOption(voice.language)
  languageSelect.value = voice.language
  languageField.append(
    languageLabel,
    languageSelect,
    hint(doc, t("提交给转写服务的听写语言，不是界面语言。", "The dictation language sent to the transcription service, not the interface language."))
  )
  grid.appendChild(languageField)

  form.appendChild(divider(doc))

  const actions = style(element(doc, "div", "row"), { gap: "10px" })
  const saveButton = element(doc, "button", "primary", t("保存语音设置", "Save voice settings"))
  saveButton.type = "submit"
  const probeButton = element(doc, "button", "", t("测试服务", "Test service"))
  probeButton.type = "button"
  actions.append(saveButton, probeButton)
  form.appendChild(actions)
  form.appendChild(hint(
    doc,
    t(
      "「测试服务」使用当前填写的地址、模型和密钥（密钥留空则使用已保存的密钥），不会保存设置。",
      "“Test service” uses the address, model, and key currently entered (the saved key is used when the key field is blank) and does not save anything."
    )
  ))
  form.appendChild(notice)

  page.appendChild(buildGuide(doc, t))

  function showNotice(message, tone = "info") {
    notice.className = tone === "success" ? "notice success" : tone === "error" ? "notice error" : "notice"
    notice.hidden = false
    notice.textContent = message
    notice.setAttribute("role", tone === "error" ? "alert" : "status")
    notice.setAttribute("aria-live", tone === "error" ? "assertive" : "polite")
  }

  function clearNotice() {
    notice.hidden = true
    notice.textContent = ""
    notice.className = "notice"
  }

  function notify(message) {
    try {
      if (typeof ctx.notify === "function") ctx.notify(message)
    } catch {}
  }

  function refreshEnabledLabel() {
    enabledState.textContent = enabledInput.checked ? t("已开启", "On") : t("已关闭", "Off")
    enabledState.style.setProperty("color", enabledInput.checked ? "var(--accent-text)" : "var(--text-muted)")
  }

  function refreshKeyHint() {
    if (!keyState.available) {
      keyHint.textContent = t(
        "系统安全存储不可用：当前不能加密保存或解密密钥。",
        "System secure storage is unavailable: keys cannot be encrypted or decrypted right now."
      )
    } else if (keyState.stored && keyState.readable) {
      keyHint.textContent = t(
        "已加密保存密钥，不会回显。留空保持不变。",
        "A key is saved encrypted and never shown. Leave blank to keep it."
      )
    } else if (keyState.stored) {
      keyHint.textContent = t(
        "已有密钥但当前无法解密，请重新填写密钥并保存。",
        "A key exists but cannot be decrypted. Enter a new key and save."
      )
    } else {
      keyHint.textContent = t(
        "可留空。只保存你在本页填写的密钥，经系统安全存储加密且不回显。",
        "Optional. Only a key entered on this page is stored, encrypted with system secure storage and never shown again."
      )
    }
    keyInput.placeholder = keyState.stored
      ? t("已保存；留空保持不变", "Saved; leave blank to keep")
      : t("可留空", "Optional")
  }

  function refreshDisabled() {
    for (const control of [languageSelect, urlInput, keyInput, modelInput, enabledInput, saveButton, probeButton]) {
      control.disabled = busy
    }
    form.setAttribute("aria-busy", busy ? "true" : "false")
    saveButton.textContent = busyAction === "save" ? t("保存中…", "Saving…") : t("保存语音设置", "Save voice settings")
    probeButton.textContent = busyAction === "probe" ? t("测试中…", "Testing…") : t("测试服务", "Test service")
  }

  function setBusy(action = "") {
    busy = Boolean(action)
    busyAction = action
    refreshDisabled()
  }

  function applyResult(result) {
    if (!result || result.ok !== true) return
    if (result.voice && typeof result.voice === "object") {
      if (typeof result.voice.enabled === "boolean") voice.enabled = result.voice.enabled
      if (typeof result.voice.language === "string") voice.language = normalizeLanguage(result.voice.language)
      if (typeof result.voice.url === "string") voice.url = result.voice.url
      if (typeof result.voice.model === "string") voice.model = result.voice.model
      ensureLanguageOption(voice.language)
      languageSelect.value = voice.language
      urlInput.value = voice.url
      modelInput.value = voice.model
      enabledInput.checked = voice.enabled
      refreshEnabledLabel()
    }
    if (result.key) {
      keyState = normalizeKey(result.key)
      refreshKeyHint()
    }
  }

  refreshEnabledLabel()
  refreshKeyHint()
  refreshDisabled()

  for (const control of [urlInput, keyInput, modelInput]) {
    control.addEventListener("input", () => clearNotice())
  }
  languageSelect.addEventListener("change", () => clearNotice())
  enabledInput.addEventListener("change", () => {
    clearNotice()
    refreshEnabledLabel()
  })

  form.addEventListener("submit", async event => {
    event.preventDefault()
    if (busy) return
    const payload = {
      enabled: enabledInput.checked,
      language: languageSelect.value,
      url: urlInput.value.trim(),
      model: modelInput.value.trim(),
    }
    const rawKey = keyInput.value
    if (rawKey.trim()) payload.apiKey = rawKey
    setBusy("save")
    let result
    try {
      result = await ctx.invoke("voice.save", payload)
    } catch {
      result = { ok: false, code: "bridge" }
    }
    setBusy()
    if (result?.ok) {
      keyInput.value = ""
      applyResult(result)
      refreshDisabled()
      showNotice(t(
        "语音设置已保存。更改将在重启科研枢纽后生效。",
        "Voice settings were saved. Changes take effect after SciNexus restarts."
      ), "success")
      notify(t("语音设置已保存", "Voice settings saved"))
    } else {
      showNotice(voiceFailure(result?.code || "invalid", result?.status, t), "error")
    }
  })

  probeButton.addEventListener("click", async () => {
    if (busy) return
    const payload = {
      url: urlInput.value.trim(),
      model: modelInput.value.trim(),
    }
    const rawKey = keyInput.value
    if (rawKey.trim()) payload.apiKey = rawKey
    setBusy("probe")
    let result
    try {
      result = await ctx.invoke("voice.probe", payload)
    } catch {
      result = { ok: false, code: "bridge" }
    }
    setBusy()
    if (result?.ok === true && result.code === "unlisted") {
      showNotice(t(
        "可用：转写服务可连接，但服务没有提供模型列表，无法核对模型名。实际转写时才能确认该模型是否可用；本次测试未保存任何内容。",
        "Available: the transcription service is reachable, but the service did not provide a model list, so the model name could not be verified. Actual transcription will confirm whether the model works. Nothing was saved by this test."
      ), "success")
    } else if (result?.ok === true && (result.code === "ready" || !result.code)) {
      showNotice(t(
        "可用：转写服务可连接，返回的模型列表包含所填模型。本次测试未保存任何内容；云端额度与上游可用性仍需在转写时确认。",
        "Available: the transcription service is reachable and its model list includes this model. Nothing was saved by this test; cloud quota and upstream availability are still confirmed only during transcription."
      ), "success")
    } else if (result?.ok === true) {
      showNotice(voiceFailure("unknown", result?.status, t), "error")
    } else {
      showNotice(voiceFailure(result?.code || "unknown", result?.status, t), "error")
    }
  })

  try {
    const result = await ctx.invoke("voice.status")
    if (result?.ok) {
      applyResult(result)
      refreshDisabled()
    } else {
      showNotice(voiceFailure(result?.code || "storage", result?.status, t), "error")
    }
  } catch {
    showNotice(voiceFailure("storage", 0, t), "error")
  }
}
