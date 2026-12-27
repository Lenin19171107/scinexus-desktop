import {createHost} from "./host.mjs"
import {lookup,projectStorage} from "./projects.mjs"
import {check} from "./limits.mjs"
import {problem} from "./runs.mjs"
import {execute} from "./automation.mjs"
import {startRelay} from "./relay-server.mjs"
import {samePath} from "../center/research-store.mjs"

export function workspaceSession(url, origin) {
  if (!URL.canParse(url)) return ""
  const parsed = new URL(url)
  if (parsed.origin !== origin) return ""
  return /^\/[^/]+\/session\/(ses_[\w-]+)(?:\/|$)/.exec(parsed.pathname)?.[1] || ""
}

export async function connectRelay(options) {
  const {address,windows,isLocal,dialog,settings,stateDir} = options
  const warnings = new Map()
  const clients = () => [...windows].filter(win => !win.isDestroyed() && isLocal(win) && !win.webContents.isDestroyed())
  const choose = session => clients().find(win => workspaceSession(win.webContents.getURL(),address()) === session)
  const progress = (id,change) => {
    options.notify(id,change)
    const {type,runId,sessionID,title,status,steps,done,total,zh} = change
    const view = choose(sessionID)
    if (!view) return
    const data = {type,runId,sessionID,title,status,done,total,zh,steps:steps.slice(-16).map(({title,status})=>({title,status}))}
    view.webContents.send("scinexus:progress",data)
  }
  return startRelay({
    address,
    async dispatch(caller,action,args,signal) {
      if (action === "limits.check") {
        const {matching} = await lookup(stateDir,caller.root)
        if (!matching || matching.detached) return {allowed:true}
        try {
          const storage = await projectStorage(stateDir, matching, () => !options.exiting() && !signal.aborted)
          const ctx = {...storage,signal,zh:settings().language !== "en",address:address(),
            boundSince: matching.allowLegacy === false ? matching.relocatedAt ?? matching.createdAt : 0}
          const result = await check(ctx,caller)
          const session = result.observed?.rootSessionID || caller.sessionID
          if (result.warning && Date.now() - (warnings.get(session) || 0) > 3600000) {
            warnings.set(session,Date.now())
            options.warning?.(result.warning)
          }
          return {allowed:true}
        } catch (error) {
          throw problem(error.name === "LimitError" ? error.message : "无法核验用量护栏 / Could not check model limits.")
        }
      }
      const visible = choose(caller.sessionID)
      const owner = visible || clients().find(win=>win.isFocused()) || clients()[0]
      if (!owner || options.exiting()) throw problem("No local workspace available")
      const zh = settings().language !== "en"
      const {root, matching, key, entries} = await lookup(stateDir,caller.root)
      if (matching?.detached || (!matching && entries.some(item=>item.identity===key))) {
        throw problem(zh ? "请先在科研工作台确认重新关联项目。" : "Reconnect this project in the workbench first.")
      }
      const service = createHost({
        ...options,win:owner,dialog,backgroundOnly:true,
        async confirmRelay(title,detail) {
          if (signal.aborted || options.exiting()) return false
          const prompt = {
            type:"question",message:title,detail:root+"\n\n"+detail,defaultId:0,cancelId:0,noLink:true,
            buttons:zh?["取消","仅批准这一次"]:["Cancel","Approve once"],
          }
          const result = owner.isDestroyed() || !owner.isVisible() ? await dialog.showMessageBox(prompt) : await dialog.showMessageBox(owner,prompt)
          return !signal.aborted && !options.exiting() && result.response===1
        },
      })
      try {
        if (!await service.select(root) || !samePath(service.project(),root)) throw problem("Project unavailable")
        const context = service.context()
        const ctx = {
          ...context,sessionID:caller.sessionID,background:!visible?.isVisible() || visible.isMinimized(),
          signal:AbortSignal.any([context.signal,signal]),
          progress:change=>progress(context.id,change),
          async assertCurrent(){
            signal.throwIfAborted()
            if (options.exiting()) throw problem("App is closing")
            await context.assertCurrent()
            const current = await lookup(stateDir,root)
            if (current.matching?.id !== context.id || current.matching.detached) throw problem("Project has changed")
          },
        }
        return await execute(ctx,caller,action,args,signal)
      } finally {
        service.dispose()
      }
    },
  })
}
