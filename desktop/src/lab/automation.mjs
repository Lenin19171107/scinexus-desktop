import path from "node:path"
import {randomUUID} from "node:crypto"
import {mkdir, lstat, realpath} from "node:fs/promises"
import {isPathInside, samePath, writeNewExportFile} from "../center/research-store.mjs"
import {catalog,perform} from "./actions.mjs"
import {authorize,handle as authority} from "./authority.mjs"
import {propose} from "./drafts.mjs"
import {begin,briefText,checkStep,ownSummary,problem,settle,takeInstruction} from "./runs.mjs"
import {afterEdits,beforeEdits,inspectText,replace} from "./versions.mjs"

const commands = {
  ...catalog,
  "draft.claim": {title:"提出结论草稿",category:"draft",description:"Propose, not adopt: {claim,method,limitations,files?:[{path,role,locator}]}. Use relative file paths."},
  "draft.brief": {title:"拟定项目简报",category:"draft",description:"Propose a project brief: {goal,environment,next}. Requires user adoption."},
  "draft.memory": {title:"建议项目记忆",category:"draft",description:"Propose memory: {id:claimId,text}. Never activates automatically."},
  "draft.note": {title:"提出反例或疑问",category:"draft",description:"Propose a note: {id:claimId,text,kind:'counter'|'limit'|'question'}."},
  "files.read": {title:"读取程序或文档",category:"read",description:"Read a supported project text file and get its digest: {path,offset?}. Never read credentials or raw data."},
  "files.replace": {title:"备份后修订文本",category:"files",description:"Replace existing text: {path,text,expectedDigest,reason}. Requires user approval and backup."},
}
const tickets = new Map()
const directoryLocks = new Map()
const fileLocks = new Map()
const install = "guard.install"
const say = (ctx,zh,en) => ctx.zh ? zh : en
const safeKey = (ctx,caller) => [ctx.id,caller.sessionID,caller.callID].join("/")
const names = Object.fromEntries(Object.entries(commands).map(([id,entry])=>[id,entry.description]))
const listing = {...names,
  "run.plan":"Set the task outline: {title,steps:string[]}. Mark actual steps by making the corresponding tool calls.",
  "run.summary":"Read the real receipts for this task, without bodies. Report failures, unverified items and pending drafts separately.",
}

function planned(ctx,args) {
  const title = briefText(args.title)
  const steps = Array.isArray(args.steps) ? args.steps.map(item=>briefText(item)).filter(Boolean) : []
  if (!title || !steps.length || steps.length > 60) throw problem(say(ctx,"请提供任务标题和 1 至 60 个计划步骤。","Provide a title and 1–60 planned steps."))
  return {title,steps}
}

async function saveOutput(ctx,call,filename,content) {
  if (!/^[^<>:"/\\|?*\x00-\x1f]{1,170}\.(?:md|pptx|docx|html|csv|txt|json)$/i.test(filename)) throw problem("Invalid export name")
  await checkStep(ctx,call)
  const directory = path.join(ctx.root,"SciNexus-Results")
  try { await mkdir(directory) } catch (error) { if (error.code !== "EEXIST") throw error }
  const info = await lstat(directory)
  const absolute = await realpath(directory)
  if (!info.isDirectory() || info.isSymbolicLink() || !samePath(absolute,directory) || !isPathInside(ctx.root,absolute)) throw problem("Unexpected export location")
  await checkStep(ctx,call)
  const destination = path.join(absolute,randomUUID().slice(0,8)+"-"+filename)
  return writeNewExportFile(destination,content)
}

async function serialize(ctx, run) {
  const previous = directoryLocks.get(ctx.id) || Promise.resolve()
  const next = previous.catch(()=>{}).then(run)
  directoryLocks.set(ctx.id,next)
  try { return await next } finally {
    if (directoryLocks.get(ctx.id) === next) directoryLocks.delete(ctx.id)
  }
}

function scopeOf(ctx,action,args) {
  const files = Array.isArray(args.paths) ? args.paths :
    [args.path,args.inputPath,...(Array.isArray(args.files) ? args.files.map(item=>item?.path) : [])].filter(Boolean)
  const message = [action, args.kind, args.reason, args.pageNumber && "p. " + args.pageNumber,
    args.workflowId, args.template, args.attachmentId, Array.isArray(args.claimIds) ? args.claimIds.join(", ") : ""]
    .filter(value=>typeof value==="string" && value).join(" · ")
  const note = action === "reports.export" ? say(ctx,"在项目的 SciNexus-Results 新建文件，不覆盖已有文件。","Create a new file under SciNexus-Results without overwriting.") :
    action === "flows.run" ? say(ctx,"运行本地受控步骤，写入新的分析目录或复用已有收据。","Run controlled steps in a new folder or reuse a receipt.") :
    action.startsWith("draft.") ? say(ctx,"仅暂存为草稿，采纳由你决定。","Only a draft. You decide whether to adopt it.") :
    action === "files.read" ? say(ctx,"会把文件正文片段返回给对话模型。","A text excerpt will be returned to the chat model.") : ""
  return {scope:briefText(ctx.name || path.basename(ctx.root)),files,detail:[briefText(message,500),note].filter(Boolean).join("\n")}
}

async function revisionPreview(ctx,args) {
  const current = await inspectText(ctx,args.path)
  if (current.digest !== args.expectedDigest || typeof args.text !== "string") {
    throw problem(say(ctx,"文件已变化或内容不完整，请重新读取并核对。","File changed or replacement incomplete. Read the file again."))
  }
  const before = current.text
  const after = args.text
  if (before === after) throw problem(say(ctx,"文件没有变化，无需替换。","File unchanged; no replacement needed."))
  let offset = 0
  while (before[offset] === after[offset]) offset++
  const excerpt = text => briefText(text.slice(Math.max(0,offset-30),offset+120),150) || "—"
  return [say(ctx,"首次变更处节选（非完整差异）","First change only, not a full diff"),
    say(ctx,"原文：","Before: ") + excerpt(before),
    say(ctx,"改为：","After: ") + excerpt(after)].join("\n")
}

async function doAction(ctx, action, args, call) {
  if (action.startsWith("draft.")) {
    const result = await propose(ctx,{kind:action.slice(6),payload:args,runId:call.runId})
    return {data:result,detail:say(ctx,"已暂存，需在 AI 协作页决定是否采纳。","Saved for a decision in AI collaboration.")}
  }
  if (action === "files.read") {
    const {path:relative,text,digest} = await inspectText(ctx,args.path)
    const offset = Number.isSafeInteger(args.offset) && args.offset>=0 ? args.offset : 0
    const part = text.slice(offset,offset+12000)
    return {data:{path:relative,text:part,digest,offset,more:offset+part.length<text.length},files:[args.path],
      detail:say(ctx,"已读取指定片段与摘要。","Read selected text and digest.")}
  }
  if (action === "files.replace") {
    const result = await replace(ctx,{path:args.path,text:args.text,reason:briefText(args.reason),expectedDigest:args.expectedDigest,runId:call.runId})
    return {data:result,files:[args.path],detail:say(ctx,"修改前版本已保留，可在版本页恢复。","The pre-edit version is available for restoration.")}
  }
  const limited = {
    ...ctx,
    save:(filename,content)=>saveOutput(ctx,call,filename,content),
    confirm:async()=>{await checkStep(ctx,call);return action === "flows.run"},
  }
  return perform(limited,action,args,call.runId)
}

function unlock(ticket) {
  for (const key of ticket.keys) if (fileLocks.get(key) === ticket) fileLocks.delete(key)
  clearTimeout(ticket.timeout)
  tickets.delete(ticket.key)
}

async function finishEdit(ctx,caller,args) {
  const ticket = tickets.get(safeKey(ctx,caller))
  if (!ticket || ticket.finishing || ticket.tool !== args.tool || ticket.caller.messageID !== caller.messageID) throw problem("No matching active change")
  ticket.finishing = true
  try {
    if (ticket.backup) await afterEdits(ctx,ticket.backup)
    await settle(ctx,ticket.call,"done",{files:ticket.files,detail:say(ctx,"编辑工具已返回，已记录文件状态。","Editor returned; file state recorded.")})
    return {recorded:true}
  } catch (error) {
    await settle(ctx,ticket.call,"unknown",{detail:say(ctx,"结果未确认，请检查修改前备份。","Result uncertain. Inspect the backup.")})
    throw error
  } finally { unlock(ticket) }
}

async function prepareEdit(ctx,caller,args,call) {
  const files = args.paths
  if (!Array.isArray(files)) throw problem("Missing edit targets")
  const key = safeKey(ctx,caller)
  const keys = files.map(relative=>ctx.id+"/"+relative.toLowerCase())
  if (keys.some(name=>fileLocks.has(name))) throw problem(say(ctx,"同一文件有未完成的编辑。","An edit of this file is still pending."))
  const ticket = {key,keys,call,caller,files,tool:args.tool}
  for (const name of keys) fileLocks.set(name,ticket)
  try {
    ticket.backup = files.length ? await beforeEdits(ctx,{paths:files,runId:call.runId,reason:args.tool}) : null
    await checkStep(ctx,call)
    tickets.set(key,ticket)
    ticket.timeout = setTimeout(()=>{
      if (ticket.finishing) return
      unlock(ticket)
      void settle(ctx,call,"unknown",{files,detail:say(ctx,"缺少执行回执，请核对文件。","Missing completion receipt. Check the files.")}).catch(()=>{})
    },300000)
    ticket.timeout.unref?.()
    return {protected:files.length}
  } catch (error) {
    unlock(ticket)
    throw error
  }
}

export async function execute(ctx, caller, action, args, signal) {
  if (action === "catalog") return {tool:"scinexus_workbench",actions:listing,notes:"Only the current project. Review, install and permissions are not delegated. Drafts await user adoption."}
  if (action === "guard.after") return finishEdit(ctx,caller,args)
  const native = action === "guard.before"
  if (native && !caller.nativeInput) throw problem("Unverified editor call")
  if (caller.worker && !native) throw problem("Only the lead can call the workbench.")
  const plan = action === "run.plan" ? planned(ctx,args) : undefined
  const summary = action === "run.summary"
  const isInstall = native && args.tool === "bash" && typeof args.install === "string" && args.install
  const id = isInstall ? install : native ? "files.edit" : action
  const description = native ? {category:"files",title:isInstall ? "安装申请" : "备份并编辑项目文件"}
    : plan ? {category:"draft",title:"记录执行计划"} : summary ? {category:"read",title:"汇总本次操作"}
      : Object.hasOwn(commands,action) ? commands[action] : null
  if (!description) throw problem(say(ctx,"这不是已开放的科研操作。","This action is not available to the model."))
  const call = await begin(ctx,caller,id,ctx.zh ? description.title : id,plan)
  let effected = false
  let terminal = false
  try {
    const ensure = async () => {
      signal?.throwIfAborted()
      await checkStep(ctx,call)
    }
    await ensure()
    const localAction = plan || summary || isInstall
    const request = {
      action: isInstall ? "tools.check" : id,category:description.category,
      title:call.title, ...scopeOf(ctx,action,args),
      external: !native && !action.startsWith("draft.") && action !== "numbers.pilot",
      background:ctx.background === true, model:caller.model,effort:caller.effort,
      sessionID:caller.sessionID,runId:call.runId,step:call.step,elapsedMs:call.elapsedMs,
    }
    const policy = await authority("authority.get",{},ctx)
    if (policy.mode === "advice" && !summary) throw problem(say(ctx,"当前只提供建议，不能执行。","Advice-only mode is active."))
    if (call.instruction && !summary) {
      if (native) throw problem(say(ctx,"用户调整了计划。请先调用工作台再继续。","The user changed the plan. Check the workbench first."))
      const verdict = await authorize(ctx,{...request,category:"read",action:"project.instruction",title:say(ctx,"向当前对话传达变更说明","Pass on the revised instruction"),external:true})
      if (!verdict.allowed) throw problem(verdict.reason)
      await ensure()
      const note = await takeInstruction(ctx,call)
      throw problem(say(ctx,"用户已修改后续要求，请先按以下指令调整计划：","Revise the plan according to the user's update: ")+note)
    }
    if (!localAction) {
      if (action === "files.replace") request.detail += "\n" + await revisionPreview(ctx,args)
      const verdict = await authorize(ctx,request)
      if (!verdict.allowed) throw problem(verdict.reason)
      const limit = verdict.policy.maxMinutes
      if (limit && Date.now() - call.at + call.elapsedMs > limit*60000) throw problem(say(ctx,"超出授权时限。","The time limit has been reached."))
    }
    await ensure()
    if (isInstall) {
      const approved = await ctx.confirm(say(ctx,"允许执行这一次安装命令？","Run this installation command once?"),
        [say(ctx,"用途：", "Purpose: ") + (briefText(caller.nativeInput.description) || say(ctx,"当前任务请求补充运行依赖，具体必要性未说明。","A dependency was requested, but no specific reason was supplied.")),
          say(ctx,"安装方式：","Installer: ") + briefText(isInstall),briefText(args.summary,300),
          say(ctx,"来源取决于上面命令和本机镜像配置；可能联网、占用空间或改变环境，大小和依赖冲突未知。请核对包名和目标环境。不批准不会执行。",
            "Sources depend on the command and configured registry. This may use the network, storage or alter the environment. Size and conflicts are unknown. Check the package and target first.")].join("\n"))
      if (!approved) throw problem(say(ctx,"未批准安装。","Installation was not approved."))
      await ensure()
      await settle(ctx,call,"pending",{detail:say(ctx,"已允许一次安装尝试，尚不代表安装完成。","Installation attempt approved, not confirmed as installed.")})
      return {approved:true}
    }
    if (native) return await prepareEdit(ctx,caller,args,call)
    const result = plan ? {data:{runId:call.runId,plan:plan.steps},detail:plan.title}
      : summary ? {data:{runId:call.runId,steps:await ownSummary(ctx,caller)},detail:say(ctx,"已按回执汇总，待采纳项不算已采纳。","Summarized receipts. Pending drafts are not adopted.")}
        : await serialize(ctx,async()=>{
          await ensure()
          const current = await authority("authority.get",{},ctx)
          if (JSON.stringify(current)!==JSON.stringify(policy) || (current.expiresAt && Date.now()>=current.expiresAt)) throw problem("Permission changed. Check the current policy.")
          effected = true
          return doAction(ctx,action,args,call)
        })
    const status = result.data?.cancelled || result.data?.status === "stale" ? "skipped" : result.data?.status === "failed" ? "failed"
      : action.startsWith("draft.") && result.data?.status === "pending" ? "pending" : "done"
    await settle(ctx,call,status,result)
    terminal = true
    if (request.external && !localAction) {
      const latest = await authority("authority.get",{},ctx)
      if (JSON.stringify(latest)!==JSON.stringify(policy) || (latest.expiresAt && Date.now()>=latest.expiresAt)) throw problem("Permission changed. Result kept locally.")
      await ensure()
    }
    return {...result.data, ...(result.data?.runId && result.data.runId !== call.runId ? {resultRunId:result.data.runId} : {}),
      runId:call.runId,status, outputs:result.files, note:result.detail}
  } catch (error) {
    const reason = error.publicMessage || (error.zh && error.en ? say(ctx,error.zh,error.en) : "")
    const uncertain = effected && !error.code && !error.publicMessage
    if (!terminal) await settle(ctx,call,uncertain ? "unknown" : "skipped",{detail:briefText(reason || error.message,230)}).catch(()=>{})
    if (error.publicMessage) throw error
    throw problem(say(ctx,"操作没有得到成功回执，请在工作台查看原因。","No success receipt. Check the workbench for details."))
  }
}
