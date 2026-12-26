let renderSerial = 0

function createNode(doc, tag, className = "", content = "") {
  const element = doc.createElement(tag)
  if (className) element.className = className
  if (content) element.textContent = content
  return element
}

function readableError(error, fallback) {
  return error && typeof error.message === "string" && error.message.trim() ? error.message.trim() : fallback
}

function formatTimestamp(value, zh) {
  if (!value) return ""
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  try {
    return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date)
  } catch {
    return date.toISOString()
  }
}

function appendNotes(doc, container, release, ctx, expanded) {
  const localize = (zh, en) => ctx.t(zh, en)
  const details = createNode(doc, "details")
  details.open = expanded
  details.append(createNode(doc, "summary", "", localize("发布说明", "Release notes")))
  const notesBody = createNode(doc, "div", "stack")
  if (!release.notes) {
    notesBody.append(createNode(
      doc,
      "p",
      "muted",
      localize("该发布没有填写说明，请到 GitHub 发布页查看具体变更。", "This release has no written notes. Check the GitHub release page for details."),
    ))
  } else {
    let paragraph = null
    for (const line of release.notes.split(/\r?\n/)) {
      if (!line.trim()) {
        paragraph = null
        continue
      }
      if (!paragraph) {
        paragraph = createNode(doc, "p")
        notesBody.append(paragraph)
      } else {
        paragraph.append(createNode(doc, "br"))
      }
      paragraph.append(doc.createTextNode(line))
    }
    if (release.notesTruncated) {
      notesBody.append(createNode(
        doc,
        "p",
        "muted",
        localize("说明较长，这里只显示开头部分；完整内容请在 GitHub 发布页查看。", "These notes are long and only the beginning is shown here. Read the full text on the GitHub release page."),
      ))
    }
  }
  details.append(notesBody)
  container.append(details)
}

function errorReasonText(reason, ctx, httpStatus) {
  const localize = (zh, en) => ctx.t(zh, en)
  if (reason === "not-found") {
    return localize(
      "没有找到公开的正式版本。请确认 GitHub 用户名或组织名和仓库名正确、仓库为公开仓库，并且已经发布正式 Release（不是草稿或预发布版）。SciNexus 科研枢纽不会尝试私人仓库或备用频道。",
      "No public stable release was found. Check the owner/name, make sure the repository is public, and publish a regular release rather than a draft or prerelease. SciNexus does not try private repositories or fallback channels.",
    )
  }
  if (reason === "rate-limit") {
    return localize(
      "GitHub 暂时限制了匿名请求次数，请稍后再手动检查。应用不会循环重试。",
      "GitHub is temporarily limiting anonymous requests. Check again manually later; the app will not retry in a loop.",
    )
  }
  if (reason === "forbidden") {
    return localize(
      "GitHub 拒绝访问该仓库。请确认它是公开仓库，并核对填写的是 SciNexus 科研枢纽的独立发布仓库。",
      "GitHub denied access to this repository. Confirm that it is public and that it is the independent SciNexus release repository.",
    )
  }
  if (reason === "timeout") {
    return localize("连接 GitHub 超时。请检查网络后手动重试。", "The GitHub request timed out. Check your network and try again manually.")
  }
  if (reason === "network") {
    return localize("无法连接 GitHub。请检查网络或代理后手动重试。", "Could not reach GitHub. Check your network or proxy and try again manually.")
  }
  if (reason === "redirected") {
    return localize(
      "仓库地址发生了重定向，可能已改名或转移。请核对新的 GitHub 用户名或组织名和仓库名后重新保存并检查；应用不会自动跟随到其他仓库。",
      "The repository redirected, possibly after a rename or transfer. Verify and save the new owner/name, then check again. The app does not follow redirects to another repository.",
    )
  }
  if (reason === "unsupported-release") {
    return localize(
      "该仓库的最新发布不是可识别的 SciNexus 科研枢纽正式版本。正式 Release 标签应为 vX.Y.Z 或 X.Y.Z，且不能标记为预发布。请确认填写的是 SciNexus 科研枢纽独立仓库，而不是上游 OpenScience 频道。",
      "The latest release is not a recognizable stable SciNexus version. Use a regular release tag such as vX.Y.Z or X.Y.Z and do not mark it as a prerelease. Make sure this is the independent SciNexus repository, not an upstream OpenScience channel.",
    )
  }
  if (reason === "invalid-response") {
    return localize(
      "GitHub 返回了无法识别的发布信息，本次不提示更新。",
      "GitHub returned unrecognized release metadata, so no update is being offered.",
    )
  }
  if (reason === "startup-failed") {
    return localize("读取更新设置或启动检查失败。你仍可在修正后手动检查。", "The update settings or startup check could not be read. Correct the issue and check manually.")
  }
  const statusText = httpStatus ? `（HTTP ${httpStatus}）` : ""
  const statusTextEn = httpStatus ? ` (HTTP ${httpStatus})` : ""
  return localize(
    `GitHub 更新检查未成功${statusText}。请稍后手动重试。`,
    `The GitHub update check was not successful${statusTextEn}. Try again manually later.`,
  )
}

export async function render(root, ctx) {
  const doc = root.ownerDocument
  const serial = ++renderSerial
  const idFor = (name) => `updates-${serial}-${name}`
  const localize = (zh, en) => ctx.t(zh, en)
  let state = null
  let dirty = false
  let saving = false
  let checking = false
  let transientError = ""

  root.replaceChildren()
  const page = createNode(doc, "section", "stack updates-page")
  page.setAttribute("aria-labelledby", idFor("title"))
  root.append(page)
  const alive = () => root.contains(page)

  const title = createNode(doc, "h2", "", localize("应用更新", "App updates"))
  title.id = idFor("title")
  page.append(title)
  page.append(createNode(
    doc,
    "p",
    "muted",
    localize(
      "SciNexus 科研枢纽使用独立版本号，只检查你明确指定的公开 GitHub 仓库。所有更新都由你手动下载、确认和安装。",
      "SciNexus uses its own version number and checks only the public GitHub repository you explicitly configure. You manually download, confirm and install every update.",
    ),
  ))

  const versionRow = createNode(doc, "div", "row")
  const appVersionText = createNode(doc, "p")
  appVersionText.append(
    createNode(doc, "span", "muted", localize("SciNexus 科研枢纽版本：", "SciNexus version: ")),
    createNode(doc, "strong", "", "—"),
  )
  const runtimeVersionText = createNode(doc, "p")
  runtimeVersionText.append(
    createNode(doc, "span", "muted", localize("运行时基础版本：", "Runtime base version: ")),
    createNode(doc, "strong", "", "—"),
  )
  versionRow.append(appVersionText, runtimeVersionText)
  page.append(versionRow)
  page.append(createNode(
    doc,
    "p",
    "muted",
    localize(
      "这两个版本独立管理。更新比较只使用 SciNexus 科研枢纽的版本号，不会把上游运行时版本当成 SciNexus 科研枢纽更新。",
      "These versions are managed independently. Update comparisons use only the SciNexus version and never treat the upstream runtime version as a SciNexus update.",
    ),
  ))

  const formSection = createNode(doc, "div", "stack")
  const channelTitle = createNode(doc, "h3", "", localize("独立更新渠道", "Independent update channel"))
  channelTitle.id = idFor("channel-title")
  formSection.setAttribute("aria-labelledby", channelTitle.id)
  formSection.append(channelTitle)
  formSection.append(createNode(
    doc,
    "p",
    "",
    localize(
      "填写 GitHub 用户名或组织名和公开仓库名后启用。正式 Release 标签应形如 v0.2.0 或 0.2.0；两项都留空表示尚未配置官方更新渠道。",
      "Enter the owner and repository name of a public GitHub repository to enable checks. Regular release tags should look like v0.2.0 or 0.2.0. Leave both blank when no official update channel is configured.",
    ),
  ))
  formSection.append(createNode(
    doc,
    "p",
    "muted",
    localize(
      "只访问这里保存的仓库，不使用 OpenScience 上游、私人版、内置仓库、GitHub 令牌或备用频道。",
      "Only the repository saved here is contacted. OpenScience upstream, the private edition, built-in repositories, GitHub tokens and fallback channels are not used.",
    ),
  ))

  const form = createNode(doc, "form", "stack")
  form.noValidate = true
  const ownerField = createNode(doc, "div", "field")
  const ownerLabel = createNode(doc, "label", "", localize("GitHub 用户名或组织名", "GitHub owner"))
  ownerLabel.htmlFor = idFor("owner")
  const ownerInput = createNode(doc, "input")
  ownerInput.id = idFor("owner")
  ownerInput.name = "owner"
  ownerInput.type = "text"
  ownerInput.maxLength = 39
  ownerInput.autocomplete = "off"
  ownerInput.spellcheck = false
  ownerInput.placeholder = localize("GitHub 用户名或组织名", "owner")
  ownerInput.disabled = true
  ownerField.append(ownerLabel, ownerInput)

  const repoField = createNode(doc, "div", "field")
  const repoLabel = createNode(doc, "label", "", localize("仓库名", "Repository name"))
  repoLabel.htmlFor = idFor("repo")
  const repoInput = createNode(doc, "input")
  repoInput.id = idFor("repo")
  repoInput.name = "repo"
  repoInput.type = "text"
  repoInput.maxLength = 100
  repoInput.autocomplete = "off"
  repoInput.spellcheck = false
  repoInput.placeholder = localize("仓库名", "repository-name")
  repoInput.disabled = true
  repoField.append(repoLabel, repoInput)

  const startupLabel = createNode(doc, "label")
  const startupInput = createNode(doc, "input")
  startupInput.id = idFor("startup")
  startupInput.name = "checkOnStartup"
  startupInput.type = "checkbox"
  startupInput.disabled = true
  startupLabel.append(
    startupInput,
    doc.createTextNode(localize(
      " 启动时检查一次更新（只查询发布信息；发现新版本时发送通知，只有点击通知才打开本页，不会下载或安装）",
      " Check once at startup (metadata only; a newer version triggers a notification, and this page opens only when you click it—never to download or install)",
    )),
  )

  const actions = createNode(doc, "div", "row")
  const saveButton = createNode(doc, "button", "primary", localize("保存更新渠道", "Save update channel"))
  saveButton.type = "submit"
  saveButton.disabled = true
  const checkButton = createNode(doc, "button", "", localize("立即检查更新", "Check for updates"))
  checkButton.type = "button"
  checkButton.disabled = true
  actions.append(saveButton, checkButton)
  form.append(ownerField, repoField, startupLabel, actions)
  formSection.append(form)

  const formFeedback = createNode(doc, "p", "notice")
  formFeedback.setAttribute("role", "status")
  formFeedback.setAttribute("aria-live", "polite")
  formFeedback.hidden = true
  formSection.append(formFeedback)
  page.append(formSection)

  const resultHost = createNode(doc, "div", "stack")
  resultHost.setAttribute("aria-live", "polite")
  resultHost.append(createNode(doc, "p", "muted", localize("正在读取更新设置…", "Loading update settings…")))
  page.append(resultHost)

  function setFormFeedback(message, isError = false) {
    formFeedback.textContent = message
    formFeedback.hidden = !message
    formFeedback.setAttribute("role", isError ? "alert" : "status")
  }

  function syncControls() {
    if (!state) {
      saveButton.disabled = true
      checkButton.disabled = true
      return
    }
    const busy = saving || checking
    ownerInput.disabled = busy
    repoInput.disabled = busy
    startupInput.disabled = busy
    saveButton.disabled = busy
    checkButton.disabled = busy || dirty || state.channelState !== "configured"
    page.setAttribute("aria-busy", busy ? "true" : "false")
    saveButton.textContent = saving
      ? localize("正在保存…", "Saving…")
      : localize("保存更新渠道", "Save update channel")
    checkButton.textContent = checking
      ? localize("正在检查…", "Checking…")
      : localize("立即检查更新", "Check for updates")
  }

  function appendCheckedTime(container, result) {
    const formatted = formatTimestamp(result?.checkedAt, ctx.zh)
    if (!formatted) return
    const line = createNode(doc, "p", "muted")
    line.append(
      doc.createTextNode(localize("上次检查：", "Last checked: ")),
      createNode(doc, "time", "", formatted),
    )
    line.querySelector("time").dateTime = result.checkedAt
    container.append(line)
  }

  function renderUnconfigured() {
    resultHost.append(createNode(doc, "h3", "", localize("尚未配置更新渠道", "Update channel not configured")))
    resultHost.append(createNode(
      doc,
      "p",
      "notice",
      localize(
        "尚未配置官方更新渠道。填写上方的 GitHub 用户名或组织名和公开仓库名并保存后才会启用；留空期间不会检查或连接任何渠道。",
        "No official update channel is configured. Enter and save a public GitHub owner and repository name above to enable checks. Nothing is contacted while these fields are blank.",
      ),
    ))
  }

  function renderInvalidChannel() {
    resultHost.append(createNode(doc, "h3", "", localize("更新渠道需要修正", "Update channel needs correction")))
    const fieldName = state.invalidField === "repo" ? localize("仓库名", "repository name") : localize("GitHub 用户名或组织名", "GitHub owner")
    resultHost.append(createNode(
      doc,
      "p",
      "notice",
      localize(
        `已保存的频道中，${fieldName}无效。请修正后保存；在此之前不会发起网络请求。`,
        `The saved channel has an invalid ${fieldName}. Correct and save it first; no network request will be made before then.`,
      ),
    ))
  }

  function appendReleaseMeta(container, release) {
    const meta = []
    if (release.name && release.name !== release.tag && release.name !== release.version) meta.push(release.name)
    const publishedAt = formatTimestamp(release.publishedAt, ctx.zh)
    if (publishedAt) meta.push(localize(`发布于 ${publishedAt}`, `Published ${publishedAt}`))
    if (meta.length) container.append(createNode(doc, "p", "muted", meta.join(" · ")))
  }

  function renderCurrent(result) {
    const release = result.release
    if (!release) {
      renderError({ reason: "invalid-response", checkedAt: result.checkedAt })
      return
    }
    const older = result.relation === "older"
    resultHost.append(createNode(
      doc,
      "h3",
      "",
      older
        ? localize("频道版本较旧，无需更新", "The channel is behind this version")
        : localize("已是最新正式版本", "You have the latest stable version"),
    ))
    resultHost.append(createNode(
      doc,
      "p",
      "notice",
      older
        ? localize(
          `当前 SciNexus 科研枢纽 ${state.appVersion} 高于频道最新正式版 ${release.version}，无需更新或降级。`,
          `SciNexus ${state.appVersion} is newer than the channel's latest stable release ${release.version}. There is no update or downgrade.`,
        )
        : localize(
          `当前 SciNexus 科研枢纽 ${state.appVersion} 已是该频道最新的正式版本。`,
          `SciNexus ${state.appVersion} is already the latest stable version on this channel.`,
        ),
    ))
    appendReleaseMeta(resultHost, release)
    appendNotes(doc, resultHost, release, ctx, false)
    appendCheckedTime(resultHost, result)
  }

  function renderError(result) {
    resultHost.append(createNode(doc, "h3", "", localize("未能检查更新", "Update check incomplete")))
    const notice = createNode(
      doc,
      "p",
      "notice",
      errorReasonText(result.reason, ctx, result.httpStatus),
    )
    notice.setAttribute("role", "alert")
    resultHost.append(notice)
    resultHost.append(createNode(
      doc,
      "p",
      "muted",
      localize("本次没有提示更新，也没有打开任何外部页面。", "No update is being offered and no external page was opened."),
    ))
    appendCheckedTime(resultHost, result)
  }

  function buildConfirmation(host, release, openButton) {
    host.replaceChildren()
    const panel = createNode(doc, "div", "notice stack")
    panel.setAttribute("role", "group")
    panel.setAttribute("aria-labelledby", idFor("confirm-title"))
    const confirmTitle = createNode(doc, "h3", "", localize("确认打开 GitHub 下载页", "Confirm opening the GitHub release page"))
    confirmTitle.id = idFor("confirm-title")
    panel.append(confirmTitle)
    panel.append(createNode(
      doc,
      "p",
      "",
      localize(
        `下一步只会在默认浏览器中打开 ${release.version} 的公开 GitHub 发布页。应用不会下载、运行或安装任何文件，也不会执行网页中的命令。`,
        `The next step only opens the public GitHub release page for ${release.version} in your default browser. The app does not download, run or install any file and does not execute commands from the page.`,
      ),
    ))
    panel.append(createNode(
      doc,
      "p",
      "",
      localize(
        `安装前请完全退出 SciNexus 科研枢纽（包括托盘），保存当前 ${state.appVersion} 安装程序以便回退，并手动备份独立配置目录：`,
        `Before installing, exit SciNexus completely (including the tray), keep your ${state.appVersion} installer for rollback, and manually back up the independent configuration directory:`,
      ),
    ))
    const profile = createNode(doc, "p")
    if (state.profile) {
      profile.append(createNode(doc, "code", "", state.profile))
    } else {
      profile.append(createNode(doc, "span", "", localize("应用管理的独立配置目录", "The independent configuration directory managed by the app")))
    }
    panel.append(profile)
    panel.append(createNode(
      doc,
      "p",
      "muted",
      localize(
        "该目录可能含有模型或服务密钥。备份只保存在本机，不要上传或提供给发布页以外的第三方。",
        "This directory may contain model or service credentials. Keep backups local and never upload them or share them with anyone beyond the page you intentionally open.",
      ),
    ))
    panel.append(createNode(
      doc,
      "p",
      "",
      localize(
        "在发布页核对版本号和来源，手动下载适合 Windows x64 的安装包。安装时不要删除配置目录或运行时 2.0.156；正常情况下独立配置会继续保留。",
        "Verify the version and source on the release page, then manually download the installer for Windows x64. Do not delete the configuration directory or runtime 2.0.156 during installation; normally your independent settings remain in place.",
      ),
    ))
    panel.append(createNode(
      doc,
      "p",
      "",
      localize(
        `恢复方法：如果新版本无法启动或行为异常，请完全退出，重新安装当前的 ${state.appVersion}，再退出应用并用更新前的配置备份恢复该目录。`,
        `Recovery: if the new version cannot start or behaves unexpectedly, exit it completely, reinstall your current ${state.appVersion}, exit again, and restore the configuration directory from the backup you made before updating.`,
      ),
    ))

    let pending = false
    let opened = false
    const acceptLabel = createNode(doc, "label")
    const accept = createNode(doc, "input")
    accept.type = "checkbox"
    accept.id = idFor("confirm")
    acceptLabel.append(
      accept,
      doc.createTextNode(localize(
        ` 我已阅读以上说明，确认仅为 SciNexus 科研枢纽 ${release.version} 手动打开这个公开下载页，并会自行核对和安装。`,
        ` I have read the guidance and confirm opening this public download page manually for SciNexus ${release.version}. I will verify and install it myself.`,
      )),
    )
    const confirmActions = createNode(doc, "div", "row")
    const confirmButton = createNode(doc, "button", "primary", localize("确认并打开下载页", "Confirm and open release page"))
    confirmButton.type = "button"
    confirmButton.disabled = true
    const cancelButton = createNode(doc, "button", "", localize("暂不打开", "Not now"))
    cancelButton.type = "button"
    confirmActions.append(confirmButton, cancelButton)
    const status = createNode(doc, "p", "muted")
    status.setAttribute("role", "status")
    status.setAttribute("aria-live", "polite")
    panel.append(acceptLabel, confirmActions, status)
    host.append(panel)

    accept.addEventListener("change", () => {
      confirmButton.disabled = pending || opened || !accept.checked
    })
    confirmButton.addEventListener("click", async () => {
      if (!accept.checked || pending || opened) return
      pending = true
      confirmButton.disabled = true
      cancelButton.disabled = true
      openButton.disabled = true
      confirmButton.textContent = localize("正在打开…", "Opening…")
      status.setAttribute("role", "status")
      status.textContent = ""
      try {
        await ctx.invoke("updates.openDownload", {
          confirmed: true,
          version: release.version,
          tag: release.tag,
        })
        if (!alive() || !panel.isConnected) return
        pending = false
        opened = true
        accept.disabled = true
        confirmButton.textContent = localize("已请求打开", "Opened")
        cancelButton.disabled = false
        cancelButton.textContent = localize("关闭", "Close")
        status.textContent = localize(
          "已请求在默认浏览器中打开下载页。请核对浏览器地址确实是上方公开的 GitHub 发布页；应用不会继续下载或安装。",
          "Your default browser was asked to open the release page. Verify that its address is the public GitHub release page shown above. The app will not download or install anything.",
        )
      } catch (error) {
        if (!alive() || !panel.isConnected) return
        pending = false
        openButton.disabled = false
        cancelButton.disabled = false
        confirmButton.disabled = !accept.checked
        confirmButton.textContent = localize("确认并打开下载页", "Confirm and open release page")
        status.setAttribute("role", "alert")
        status.textContent = readableError(
          error,
          localize("未能打开下载页，请手动复制上方页面地址。", "Could not open the release page. Copy the address above manually."),
        )
      }
    })
    cancelButton.addEventListener("click", () => {
      if (pending) return
      host.replaceChildren()
      openButton.disabled = false
      openButton.focus()
    })
    accept.focus()
  }

  function renderAvailable(result) {
    const release = result.release
    if (!release) {
      renderError({ reason: "invalid-response", checkedAt: result.checkedAt })
      return
    }
    resultHost.append(createNode(doc, "h3", "", localize(`发现新版本 ${release.version}`, `SciNexus ${release.version} is available`)))
    resultHost.append(createNode(
      doc,
      "p",
      "notice",
      localize(
        `当前 SciNexus 科研枢纽为 ${state.appVersion}，配置的频道发布了较新的正式版本 ${release.version}（运行时基础版本仍为 ${state.runtimeVersion}）。`,
        `You have SciNexus ${state.appVersion}, and the configured channel published the newer stable version ${release.version}. The runtime base remains ${state.runtimeVersion}.`,
      ),
    ))
    appendReleaseMeta(resultHost, release)
    appendNotes(doc, resultHost, release, ctx, true)

    const download = createNode(doc, "div", "stack")
    download.append(createNode(doc, "h3", "", localize("下载页与安装指导", "Release page and installation guidance")))
    download.append(createNode(
      doc,
      "p",
      "",
      localize(
        "本应用不下载安装包，也不会自动安装。请手动打开公开的 GitHub 发布页，核对版本后选择该发布提供的 Windows x64 安装包。",
        "This app never downloads or installs an installer automatically. Open the public GitHub release page, verify the version, and choose a Windows x64 asset published for that release, if provided.",
      ),
    ))
    const pageLine = createNode(doc, "p")
    pageLine.append(createNode(doc, "span", "muted", localize("下载页地址：", "Release page: ")))
    pageLine.append(createNode(doc, "code", "", release.pageUrl))
    download.append(pageLine)
    const openButton = createNode(doc, "button", "", localize("查看说明并选择打开下载页…", "Review guidance and choose to open the page…"))
    openButton.type = "button"
    const confirmationHost = createNode(doc, "div", "stack")
    download.append(openButton, confirmationHost)
    openButton.addEventListener("click", () => buildConfirmation(confirmationHost, release, openButton))
    resultHost.append(download)
    appendCheckedTime(resultHost, result)
  }

  function renderResult() {
    resultHost.replaceChildren()
    if (transientError) {
      const notice = createNode(doc, "p", "notice", transientError)
      notice.setAttribute("role", "alert")
      resultHost.append(notice)
      return
    }
    if (checking) {
      const notice = createNode(
        doc,
        "p",
        "notice",
        localize("正在向 github.com 查询已配置仓库的公开 Release 信息…", "Checking github.com for public release metadata from the configured repository…"),
      )
      notice.setAttribute("role", "status")
      resultHost.append(notice)
      return
    }
    if (!state) return
    const result = state.result
    if (state.channelState === "unconfigured" || result?.status === "unconfigured") {
      renderUnconfigured()
      return
    }
    if (state.channelState === "invalid" || result?.status === "invalid-channel") {
      renderInvalidChannel()
      return
    }
    if (!result) {
      resultHost.append(createNode(doc, "h3", "", localize("频道已配置，尚未检查", "Channel configured, not checked yet")))
      resultHost.append(createNode(
        doc,
        "p",
        "muted",
        localize(
          `将只检查 ${state.updates.owner}/${state.updates.repo} 的公开正式版本。点击“立即检查更新”获取发布说明。`,
          `Only public stable releases from ${state.updates.owner}/${state.updates.repo} will be checked. Select “Check for updates” to fetch release notes.`,
        ),
      ))
      return
    }
    if (result.status === "available") renderAvailable(result)
    else if (result.status === "current") renderCurrent(result)
    else renderError(result)
  }

  function markEdited() {
    dirty = true
    setFormFeedback("")
    syncControls()
  }

  ownerInput.addEventListener("input", markEdited)
  repoInput.addEventListener("input", markEdited)
  startupInput.addEventListener("change", markEdited)

  form.addEventListener("submit", async (event) => {
    event.preventDefault()
    if (saving || checking) return
    saving = true
    transientError = ""
    setFormFeedback("")
    syncControls()
    try {
      const saved = await ctx.invoke("updates.save", {
        owner: ownerInput.value.trim(),
        repo: repoInput.value.trim(),
        checkOnStartup: startupInput.checked,
      })
      if (!alive()) return
      state = saved
      dirty = false
      ownerInput.value = state.updates.owner
      repoInput.value = state.updates.repo
      startupInput.checked = state.updates.checkOnStartup
      setFormFeedback(
        state.channelState === "unconfigured"
          ? localize("已清空并停用更新渠道。", "The update channel was cleared and disabled.")
          : localize("已保存独立更新渠道，可以开始检查。", "The independent update channel was saved and is ready to check."),
      )
    } catch (error) {
      if (!alive()) return
      setFormFeedback(
        readableError(error, localize("保存更新渠道失败，请重试。", "Could not save the update channel. Try again.")),
        true,
      )
    } finally {
      saving = false
      if (alive()) {
        syncControls()
        renderResult()
      }
    }
  })

  checkButton.addEventListener("click", async () => {
    if (checking || saving || dirty || !state || state.channelState !== "configured") return
    checking = true
    transientError = ""
    setFormFeedback("")
    syncControls()
    renderResult()
    try {
      const checked = await ctx.invoke("updates.check")
      if (!alive()) return
      state = checked
    } catch (error) {
      if (!alive()) return
      transientError = readableError(
        error,
        localize("检查更新失败，请稍后手动重试。", "The update check failed. Try again manually later."),
      )
    } finally {
      checking = false
      if (alive()) {
        syncControls()
        renderResult()
      }
    }
  })

  try {
    state = await ctx.invoke("updates.state")
    if (!alive()) return
    ownerInput.value = state.updates.owner
    repoInput.value = state.updates.repo
    startupInput.checked = state.updates.checkOnStartup
    appVersionText.querySelector("strong").textContent = state.appVersion
    runtimeVersionText.querySelector("strong").textContent = state.runtimeVersion
    syncControls()
    renderResult()
  } catch (error) {
    if (!alive()) return
    transientError = readableError(
      error,
      localize("无法读取更新设置，请关闭并重新打开配置中心。", "Could not read update settings. Close and reopen the settings center."),
    )
    syncControls()
    renderResult()
  }
}
