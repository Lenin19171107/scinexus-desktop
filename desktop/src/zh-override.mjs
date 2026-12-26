// Chinese localization for the desktop menu and workspace, limited to Chinese mode.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Script } from "node:vm"
import { isZh, profile } from "./profile.mjs"
import { rewriteModelPicker } from "./model-picker.mjs"
import { rewriteMagpieDefaults } from "./magpie-defaults.mjs"

export const home = path.dirname(fileURLToPath(import.meta.url))
const overridesFile = path.join(home, "zh-overrides.json")
const literalsFile = path.join(home, "zh-literals.json")
const domFile = path.join(home, "runtime", "dom-translate.js")
const voiceFile = path.join(home, "runtime", "voice-input.js")
const entryAsset = "/assets/index-D3KqAsm3.js"
const skillAsset = "/assets/session-shell-CXrkTbAH.js"
const pickerAsset = "/assets/model-settings-popover-VuUDb4BO.js"
const logFile = path.join(profile, "override.log")
const exportPattern = /export\s*\{\s*([A-Za-z_$][\w$]*)\s+as\s+dict\s*\}/
const assetPattern = /\/assets\/zh-[A-Za-z0-9_-]+\.js$/

export function log(message) {
  try {
    mkdirSync(path.dirname(logFile), { recursive: true })
    if (existsSync(logFile) && statSync(logFile).size > 512 * 1024) writeFileSync(logFile, "")
    appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`)
  } catch {}
}

const labels = {
  File: "文件", "New Window": "新建窗口", Quit: "退出", Edit: "编辑", View: "视图", Window: "窗口", Help: "帮助",
  Undo: "撤销", Redo: "重做", Cut: "剪切", Copy: "复制", Paste: "粘贴", "Select All": "全选",
  Reload: "重新加载", "Force Reload": "强制重新加载", "Toggle Developer Tools": "切换开发者工具",
  "Actual Size": "实际大小", "Reset Zoom": "实际大小", Zoom: "缩放", "Zoom In": "放大", "Zoom Out": "缩小",
  "Toggle Full Screen": "切换全屏", About: "关于", Close: "关闭窗口", Minimize: "最小化",
}
const roles = {
  filemenu: "文件", editmenu: "编辑", viewmenu: "视图", windowmenu: "窗口", helpmenu: "帮助", help: "帮助",
  undo: "撤销", redo: "重做", cut: "剪切", copy: "复制", paste: "粘贴", selectall: "全选",
  pasteandmatchstyle: "粘贴并匹配样式", delete: "删除", reload: "重新加载", forcereload: "强制重新加载",
  toggledevtools: "切换开发者工具", resetzoom: "实际大小", zoom: "缩放", zoomin: "放大", zoomout: "缩小",
  togglefullscreen: "切换全屏", about: "关于", close: "关闭窗口", minimize: "最小化", quit: "退出",
  hide: "隐藏", hideothers: "隐藏其他", unhide: "全部显示", front: "全部置前", window: "窗口",
}

export function translateMenuTemplate(template, zh = isZh()) {
  if (!zh || !Array.isArray(template)) return template
  return template.map((item) => {
    if (!item || Object.getPrototypeOf(item) !== Object.prototype) return item
    const translated = { ...item }
    const role = typeof item.role === "string" ? item.role.toLowerCase() : ""
    if (typeof item.label === "string" && Object.hasOwn(labels, item.label)) {
      translated.label = labels[item.label]
    } else if (!item.label && Object.hasOwn(roles, role)) {
      translated.label = roles[role]
    }
    if (Array.isArray(translated.submenu)) translated.submenu = translateMenuTemplate(translated.submenu, zh)
    return translated
  })
}

if (process.versions.electron) {
  try {
    const { Menu } = createRequire(import.meta.url)("electron")
    const build = Menu.buildFromTemplate.bind(Menu)
    Menu.buildFromTemplate = (template) => {
      if (!isZh()) return build(template)
      try {
        return build(translateMenuTemplate(template, true))
      } catch (error) {
        log(`menu fallback: ${error?.stack || error}`)
        return build(template)
      }
    }
  } catch (error) {
    log(`menu setup failed: ${error?.stack || error}`)
  }
}

function domSource() {
  if (!existsSync(domFile) || !existsSync(literalsFile)) {
    log("skip DOM translation: missing dom-translate.js or zh-literals.json")
    return
  }
  const template = readFileSync(domFile, "utf8")
  const token = "__OPENSCIENCE_ZH_DATA__"
  if (!template.includes(token)) throw new Error("missing DOM data placeholder")
  const data = JSON.parse(readFileSync(literalsFile, "utf8").replace(/^\uFEFF/, ""))
  if (!data.exact || typeof data.exact !== "object" || Array.isArray(data.exact) ||
      !Object.values(data.exact).every((value) => typeof value === "string") ||
      !Array.isArray(data.patterns) || !data.patterns.every((pair) =>
        Array.isArray(pair) && pair.length === 2 && pair.every((value) => typeof value === "string"))) {
    throw new Error("invalid zh-literals.json")
  }
  const json = JSON.stringify(JSON.stringify(data))
    .replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")
  const source = template.replace(token, () => `JSON.parse(${json})`)
  new Script(source, { filename: domFile })
  return source
}

export function mergeOverrides(source, overrides) {
  const match = exportPattern.exec(source)
  if (!match) return { source, applied: 0 }
  const name = match[1]
  const merged = `${source.slice(0, match.index)}Object.assign(${name},${JSON.stringify(overrides)});${source.slice(match.index)}`
  return { source: merged, applied: Object.keys(overrides).length }
}

function withTimeout(promise, ms, label) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export async function injectVoiceInput(contents) {
  try {
    if (!existsSync(voiceFile)) return log("skip voice-input injection: missing voice-input.js")
    const source = readFileSync(voiceFile, "utf8")
    const installed = await contents.executeJavaScript(`(()=>{
      if (!window.__osVoice?.config.enabled || window.__openscienceVoiceInjected) return false
      window.__openscienceVoiceInjected = true;
      ${source}
      return true
    })()`)
    log(installed ? "voice-input injected" : "voice-input skipped")
  } catch {
    log("voice-input injection failed")
  }
}

export function notificationDefaults(source, enabled) {
  return source.replace(/(notifications:\{previews:![01],agent:)![01](?=,permissions:![01],errors:![01]\})/,
    (_match, prefix) => prefix + (enabled ? "!0" : "!1"))
}

const skillHelpersTemplate = String.raw`const [__osSkillVersion,__osSetSkillVersion]=_e(0);
const __osSkillZh=__OS_SKILL_ZH__;
const __osSkillState={mine:[],zh:{},catalog:[],catalogSig:"",byName:new Map(),listPromise:null,listReady:false,knownExplicit:new Set(),retryTimer:null,retryCount:0};
const __osSkillContentMarker="用户在本条消息中明确点名使用以下技能，请按技能说明执行：";
const __osSkillListTimeoutMs=1500;
const __osSkillContentTimeoutMs=1500;
const __osSkillCategoryMap={biology:"生物",chemistry:"化学",physics:"物理",quantum:"量子","ml-training":"模型训练","ml-inference":"模型推理",databases:"数据库","llm-tools":"大模型工具",coding:"编程",writing:"写作",research:"研究","data-engineering":"数据工程","cloud-compute":"云端计算",visualization:"可视化",core:"核心","document-parsing":"文档解析",other:"其他"};
const __osSkillCategoryEn={biology:"Biology",chemistry:"Chemistry",physics:"Physics",quantum:"Quantum","ml-training":"Model training","ml-inference":"Model inference",databases:"Databases","llm-tools":"LLM tools",coding:"Coding",writing:"Writing",research:"Research","data-engineering":"Data engineering","cloud-compute":"Cloud compute",visualization:"Visualization",core:"Core","document-parsing":"Document parsing",other:"Other"};
function __osSkillCategoryLabel(c){const map=__osSkillZh?__osSkillCategoryMap:__osSkillCategoryEn;return map[c]||map.other}
function __osSkillCategoryZh(c){return __osSkillCategoryLabel(c)}
function __osSkillDescription(info){return __osSkillZh?(info.description||info.descriptionEn||""):(info.descriptionEn||info.description||"")}
function __osSkillGroupLabel(category,hasFiles){
  if(category==="agent")return __osSkillZh?"子体":"Agents";
  if(category==="recent")return __osSkillZh?"最近":"Recent";
  if(category==="file")return __osSkillZh?(hasFiles?"":"文件"):(hasFiles?"":"Files & folders");
  if(category==="skill:mine")return __osSkillZh?"我的技能":"My skills";
  if(typeof category==="string"&&category.indexOf("skill:")===0)return __osSkillZh?("技能 · "+category.slice(6)):("Skills · "+category.slice(6));
  return "";
}
function __osSkillReadFailed(name,response){
  const code=response&&response.code;
  if(code==="too_large")return __osSkillZh?"技能全文超过 200 KB，无法附加。":"The skill text exceeds 200 KB and cannot be attached.";
  if(code==="not_explicit")return __osSkillZh?"该技能不是显式技能，无法附加。":"This is not an explicitly invoked skill and cannot be attached.";
  if(code==="read_failed")return __osSkillZh?("技能“"+name+"”内容读取失败，消息未发送，请重试。"):("Could not read skill “"+name+"”. The message was not sent. Try again.");
  if(code==="forbidden")return __osSkillZh?"请在本地工作区使用技能引用。":"Use skill mentions in a local workspace.";
  if(code==="manifest_error")return __osSkillZh?"无法读取技能清单，请检查 skills/mentions.json。":"Could not read the skill manifest. Check skills/mentions.json.";
  const detail=response&&typeof response.message==="string"&&response.message.trim()&&__osSkillZh?" "+response.message.trim():"";
  return __osSkillZh?("技能“"+name+"”内容读取失败，消息未发送，请重试。"+detail):("Could not read skill “"+name+"”. The message was not sent. Try again.");
}
function __osSkillReadFailedGeneric(){return __osSkillZh?"技能内容读取失败，消息未发送，请重试。":"Could not read the skill. The message was not sent. Try again."}
function __osSkillReadFailedTitle(){return __osSkillZh?"技能内容读取失败":"Skill could not be read"}
function __osSkillAttachmentName(label,name){
  if(__osSkillZh)return "技能："+(label||name)+"（"+name+"）";
  return label&&label!==name?"Skill: "+label+" ("+name+")":"Skill: "+name;
}
function __osSkillTruncate(e,t=120){const n=String(e||"").replace(/\s+/g," ").trim();return n.length>t?n.slice(0,t-1).trimEnd()+"…":n}
function __osSkillBoundaryBefore(ch){return !ch||/[\s([{'"]/.test(ch)}
function __osSkillBoundaryAfter(ch){return !ch||!/[A-Za-z0-9_\/\\.-]/.test(ch)}
function __osSkillBump(){try{__osSetSkillVersion(e=>e+1)}catch{}}
function __osSkillRebuild(){
  const map=new Map();
  for(const entry of __osSkillState.catalog){
    const name=entry&&entry.name;
    if(typeof name!=="string"||!name)continue;
    const zh=typeof __osSkillState.zh[name]==="string"?__osSkillState.zh[name]:"";
    map.set(name,{name,mode:"native",label:name,description:zh||entry.summary||entry.description||"",descriptionEn:entry.description||"",aliases:[],category:entry.category||"",mine:false});
  }
  const mineList=Array.isArray(__osSkillState.mine)?__osSkillState.mine:[];
  for(const entry of mineList){
    if(!entry||typeof entry.name!=="string")continue;
    const previous=map.get(entry.name);
    const mode=entry.mode==="explicit"?"explicit":"native";
    const label=typeof entry.zh==="string"&&entry.zh.trim()?entry.zh.trim():entry.name;
    const description=typeof entry.description==="string"&&entry.description.trim()?entry.description.trim():(previous?.description||"");
    const aliases=Array.isArray(entry.aliases)?entry.aliases.filter(value=>typeof value==="string"):[];
    map.set(entry.name,{name:entry.name,mode,label,description,descriptionEn:previous?.descriptionEn||"",aliases,category:"mine",mine:true});
  }
  __osSkillState.byName=map;
}
function __osSkillSetCatalog(list){
  const next=Array.isArray(list)?list.filter(entry=>entry&&typeof entry.name==="string"):[];
  let signature="";
  for(const entry of next)signature+=entry.name+"|"+(entry.category||"")+"|"+(entry.description||"")+"\n";
  if(signature===__osSkillState.catalogSig)return;
  __osSkillState.catalog=next;
  __osSkillState.catalogSig=signature;
  __osSkillRebuild();
  __osSkillBump();
}
function __osSkillEnsureList(){
  if(__osSkillState.listPromise)return __osSkillState.listPromise;
  const api=globalThis.__osSkillMentions;
  if(!api||typeof api.list!=="function"){
    if(!__osSkillState.retryTimer&&__osSkillState.retryCount<20&&typeof globalThis.setTimeout==="function"){
      __osSkillState.retryCount+=1;
      __osSkillState.retryTimer=globalThis.setTimeout(()=>{
        __osSkillState.retryTimer=null;
        __osSkillEnsureList();
      },250);
    }
    return Promise.resolve(__osSkillState);
  }
  let result;
  try{result=api.list()}catch{__osSkillState.listReady=false;return Promise.resolve(__osSkillState)}
  __osSkillState.listPromise=Promise.resolve(result).then(response=>{
    if(response&&response.ok!==false&&Array.isArray(response.mine)){
      __osSkillState.mine=response.mine.filter(entry=>entry&&typeof entry.name==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(entry.name));
      __osSkillState.zh=response.zh&&typeof response.zh==="object"&&!Array.isArray(response.zh)?response.zh:{};
      __osSkillState.listReady=true;
      for(const entry of __osSkillState.mine)if(entry.mode==="explicit")__osSkillState.knownExplicit.add(entry.name);
      __osSkillRebuild();
      __osSkillBump();
    }else{
      __osSkillState.listReady=false;
      __osSkillState.listPromise=null;
    }
    return __osSkillState;
  },()=>{__osSkillState.listPromise=null;__osSkillState.listReady=false;return __osSkillState});
  return __osSkillState.listPromise;
}
function __osSkillRefreshList(){
  const api=globalThis.__osSkillMentions;
  if(!api||typeof api.list!=="function")return Promise.resolve(__osSkillState);
  if(__osSkillState.listPromise&&!__osSkillState.listReady)return __osSkillState.listPromise;
  __osSkillState.listReady=false;
  __osSkillState.listPromise=null;
  return __osSkillEnsureList();
}
function __osSkillBindFocusRefresh(){
  const view=globalThis;
  if(!view||typeof view.addEventListener!=="function"||view.__osSkillFocusRefreshBound)return;
  view.__osSkillFocusRefreshBound=true;
  view.addEventListener("focus",()=>{try{void Promise.resolve(__osSkillRefreshList()).catch(()=>{})}catch{}});
}
__osSkillBindFocusRefresh();
function __osSkillCallWithTimeout(fn,timeoutMs){
  return new Promise(resolve=>{
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value)};
    const timer=setTimeout(()=>finish({timeout:true}),timeoutMs);
    try{Promise.resolve(fn()).then(value=>finish({value}),error=>finish({error}))}
    catch(error){finish({error})}
  });
}
async function __osWaitSkillList(timeoutMs=__osSkillListTimeoutMs){
  if(__osSkillState.listReady)return true;
  const api=globalThis.__osSkillMentions;
  if(!api||typeof api.list!=="function")return false;
  const result=await __osSkillCallWithTimeout(()=>__osSkillEnsureList(),timeoutMs);
  return !result.timeout&&__osSkillState.listReady===true;
}
function __osSkillDollarCandidates(text){
  const names=[],seen=new Set();
  if(typeof text!=="string"||text.indexOf("$")<0)return names;
  const re=/\$([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})/g;
  let match;
  while((match=re.exec(text))!==null){
    const start=match.index,end=start+match[0].length,name=match[1];
    if(!__osSkillBoundaryAfter(text.charAt(end)))continue;
    if(!/[a-zA-Z]/.test(name))continue;
    if(!__osSkillBoundaryBefore(text.charAt(start-1))&&__osSkillLooksLikePathPrefix(text,start))continue;
    if(!seen.has(name)){seen.add(name);names.push(name)}
  }
  return names;
}
function __osSkillLooksLikePathPrefix(text,start){
  let i=start-1;
  while(i>=0&&!/[\s([{'"<>，。；：！？、]/.test(text.charAt(i)))i--;
  const prefix=text.slice(i+1,start);
  return prefix.indexOf("/")>=0||prefix.indexOf("\\")>=0||prefix.indexOf("://")>=0;
}
function __osSkillNormalizeTokens(text,extraExplicitNames){
  if(typeof text!=="string"||!text)return text;
  const names=__osSkillState.byName;
  const extra=new Set(Array.isArray(extraExplicitNames)?extraExplicitNames:[]);
  if((!names||names.size===0)&&extra.size===0)return text;
  const edits=[],re=/[\/$][a-zA-Z0-9][a-zA-Z0-9_-]*/g;
  let match;
  while((match=re.exec(text))!==null){
    const token=match[0],sig=token.charAt(0),start=match.index,end=start+token.length,name=token.slice(1);
    if(!__osSkillBoundaryAfter(text.charAt(end)))continue;
    const info=names?names.get(name):undefined,knownExplicit=!info&&sig==="$"&&extra.has(name);
    if(!info&&!knownExplicit)continue;
    if(info&&sig==="$"&&info.mode!=="explicit")continue;
    if(info&&sig==="/"&&info.mode!=="native")continue;
    const before=text.charAt(start-1),after=text.charAt(end);
    let addLeft=!__osSkillBoundaryBefore(before);
    if(addLeft&&__osSkillLooksLikePathPrefix(text,start))addLeft=false;
    const addRight=sig==="$"&&!!after&&/[\p{L}\p{N}]/u.test(after);
    if(addLeft||addRight)edits.push({start,end,token,addLeft,addRight});
  }
  if(edits.length===0)return text;
  let out="",cursor=0;
  for(const edit of edits){
    if(edit.start<cursor)continue;
    out+=text.slice(cursor,edit.start);
    if(edit.addLeft)out+=" ";
    out+=edit.token;
    if(edit.addRight)out+=" ";
    cursor=edit.end;
  }
  out+=text.slice(cursor);
  return out;
}
function __osSkillDecodeDataText(url){
  try{
    if(typeof url!=="string"||!url.startsWith("data:"))return "";
    const comma=url.indexOf(",");
    if(comma<0)return "";
    const header=url.slice(0,comma),payload=url.slice(comma+1);
    if(/;base64(?:;|$)/i.test(header)){
      const binary=atob(payload),BufferCtor=globalThis.Buffer;
      if(typeof BufferCtor!=="undefined")return BufferCtor.from(binary,"binary").toString("utf8");
      if(typeof TextDecoder!=="undefined"){
        const bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        return new TextDecoder("utf-8").decode(bytes);
      }
      return decodeURIComponent(escape(binary));
    }
    return decodeURIComponent(payload);
  }catch{return ""}
}
function __osSkillIsInternalAttachment(url){
  return __osSkillDecodeDataText(url).startsWith(__osSkillContentMarker);
}
function __osSkillInfo(name,modeHint){
  let info=__osSkillState.byName.get(name);
  if(!info){
    const mode=modeHint==="explicit"?"explicit":"native";
    info={name,mode,label:name,description:"",descriptionEn:"",aliases:[],category:mode==="explicit"?"mine":"",mine:mode==="explicit"};
  }
  const token=(info.mode==="explicit"?"$":"/")+info.name;
  const description=__osSkillTruncate(__osSkillDescription(info),120);
  const title=info.name+(info.label&&info.label!==info.name?" · "+info.label:"")+(description?" — "+description:"");
  return {name:info.name,mode:info.mode,label:info.label||info.name,description,descriptionEn:info.descriptionEn||"",aliases:info.aliases||[],category:info.category||"",mine:!!info.mine,token,title};
}
function __osSkillDecorateSpan(span,b){
  const info=__osSkillInfo(b.name||b.skillName||"",b.mode||b.skillMode);
  span.textContent="";
  const raw=document.createElement("span");
  raw.className="os-skill-raw";
  raw.textContent=info.token;
  span.appendChild(raw);
  span.setAttribute("data-skill-name",info.name);
  span.setAttribute("data-skill-mode",info.mode);
  span.setAttribute("data-skill-label",info.label);
  span.setAttribute("title",info.title);
  return span;
}
function __osSkillTextRanges(text){
  const ranges=[];
  if(typeof text!=="string"||!text)return ranges;
  const names=__osSkillState.byName;
  if(!names||names.size===0)return ranges;
  const re=/[\/$][a-zA-Z0-9][a-zA-Z0-9_-]*/g;
  let match;
  while((match=re.exec(text))!==null){
    const token=match[0],sig=token.charAt(0),start=match.index,end=start+token.length;
    if(start>0&&!__osSkillBoundaryBefore(text.charAt(start-1)))continue;
    if(end<text.length&&!__osSkillBoundaryAfter(text.charAt(end)))continue;
    const name=token.slice(1),info=names.get(name);
    if(!info)continue;
    if(sig==="$"&&info.mode!=="explicit")continue;
    if(sig==="/"&&info.mode==="explicit")continue;
    ranges.push({start,end,type:"skill",skill:{name:info.name,mode:info.mode}});
  }
  return ranges;
}
function __osSkillDomExplicitNames(){
  const names=new Set();
  try{
    if(typeof document==="undefined"||!document||typeof document.querySelectorAll!=="function")return names;
    for(const element of document.querySelectorAll('[data-type="skill"][data-skill-mode="explicit"][data-skill-name]')){
      const name=element&&typeof element.getAttribute==="function"?element.getAttribute("data-skill-name"):"";
      if(typeof name==="string"&&name)names.add(name);
    }
  }catch{}
  return names;
}
function __osSkillIsExplicitName(name,includeKnown,domNames){
  const info=__osSkillState.byName.get(name);
  if(info)return info.mode==="explicit";
  if(!includeKnown)return false;
  return __osSkillState.knownExplicit.has(name)||!!(domNames&&domNames.has(name));
}
function __osExplicitSkillNames(text,includeKnown=false){
  const names=[],seen=new Set();
  if(typeof text!=="string"||text.indexOf("$")<0)return names;
  const domNames=includeKnown?__osSkillDomExplicitNames():null;
  const re=/\$([a-zA-Z0-9][a-zA-Z0-9_-]*)/g;
  let match;
  while((match=re.exec(text))!==null){
    const start=match.index,end=start+match[0].length;
    if(start>0&&!__osSkillBoundaryBefore(text.charAt(start-1)))continue;
    if(end<text.length&&!__osSkillBoundaryAfter(text.charAt(end)))continue;
    const name=match[1];
    if(__osSkillIsExplicitName(name,includeKnown,domNames)&&!seen.has(name)){seen.add(name);names.push(name)}
  }
  return names;
}
async function __osExplicitSkillContents(text,skipWait){
  if(typeof text!=="string"||text.indexOf("$")<0)return {ok:true,items:[]};
  let names,candidates=false;
  if(__osSkillState.listReady){
    names=__osExplicitSkillNames(text,true);
  }else if(skipWait){
    names=__osSkillDollarCandidates(text);
    candidates=true;
  }else{
    await __osWaitSkillList();
    if(__osSkillState.listReady){
      names=__osExplicitSkillNames(text,true);
    }else{
      names=__osSkillDollarCandidates(text);
      candidates=true;
    }
  }
  if(names.length===0)return {ok:true,items:[]};
  const api=globalThis.__osSkillMentions,items=[],domNames=__osSkillDomExplicitNames();
  for(const name of names){
    const info=__osSkillInfo(name,"explicit");
    if(!api||typeof api.content!=="function"){
      if(!candidates||__osSkillIsExplicitName(name,true,domNames))return {ok:false,message:__osSkillReadFailed(name)};
      continue;
    }
    const result=await __osSkillCallWithTimeout(()=>api.content(name),__osSkillContentTimeoutMs);
    if(result.timeout||result.error){
      return {ok:false,message:__osSkillReadFailed(name)};
    }
    const response=result.value;
    if(response&&response.ok===false&&response.code==="not_explicit"){
      if(!candidates||__osSkillState.listReady||__osSkillIsExplicitName(name,true,domNames)){
        return {ok:false,message:__osSkillReadFailed(name,response)};
      }
      continue;
    }
    if(!response||response.ok!==true||typeof response.text!=="string"||response.text.trim().length===0){
      return {ok:false,message:__osSkillReadFailed(name,response)};
    }
    const label=typeof response.zh==="string"&&response.zh.trim()?response.zh.trim():(info.label||name);
    __osSkillState.knownExplicit.add(name);
    const body=response.text;
    items.push({name,zh:label,text:body});
  }
  return {ok:true,items};
}
function __osUtf8Base64(text){
  const value=String(text??"");
  if(typeof Buffer!=="undefined")return Buffer.from(value,"utf8").toString("base64");
  const bytes=new TextEncoder().encode(value);
  let binary="";
  const step=0x8000;
  for(let i=0;i<bytes.length;i+=step)binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+step));
  return btoa(binary);
}
function __osSkillRecentNames(){
  try{const preferences=Ff(globalThis.localStorage);return Array.isArray(preferences?.recent)?preferences.recent:[]}catch{return[]}
}
function __osRememberSkill(name){
  try{Nf(name,globalThis.localStorage)}catch{}
}
function __osSkillItem(info){
  const description=__osSkillTruncate(__osSkillDescription(info),120);
  const search=[info.name,info.label,info.description||"",info.descriptionEn||"",...(info.aliases||[]),info.category||""].join(" ").toLowerCase();
  return {type:"skill",skillName:info.name,skillMode:info.mode,skillLabel:info.label||info.name,skillCategory:info.category||"",mine:!!info.mine,name:info.label||info.name,display:info.label||info.name,description,searchText:search,title:info.name+(info.label&&info.label!==info.name?" · "+info.label:"")+(description?" — "+description:"")};
}
function __osSkillScore(item,q,terms){
  const info=__osSkillState.byName.get(item.skillName);
  const aliases=info&&Array.isArray(info.aliases)?info.aliases.map(value=>String(value).toLowerCase()):[];
  const name=String(item.skillName||"").toLowerCase(),label=String(item.skillLabel||"").toLowerCase();
  const bonus=item.mine?200:0;
  if(q===name||q===label||aliases.indexOf(q)>=0)return 1000+bonus;
  if(name.indexOf(q)===0||label.indexOf(q)===0||aliases.some(alias=>alias.indexOf(q)===0))return 800+bonus;
  if(name.indexOf(q)>=0||label.indexOf(q)>=0||aliases.some(alias=>alias.indexOf(q)>=0))return 600+bonus;
  const search=item.searchText||"";
  if(terms.every(term=>search.indexOf(term)>=0))return 300+bonus;
  return 0;
}
async function __osAtSkillItems(query,catalog,recentNames){
  await __osSkillEnsureList();
  let list=catalog;
  if(typeof list==="function"){try{list=list()}catch{list=[]}}
  __osSkillSetCatalog(Array.isArray(list)?list:[]);
  const q=String(query||"").trim().toLowerCase(),mineItems=[];
  for(const entry of __osSkillState.mine){
    const info=__osSkillState.byName.get(entry.name);
    if(info)mineItems.push(__osSkillItem(info));
  }
  if(!q){
    const out=mineItems.slice(),seen=new Set(out.map(item=>item.skillName));
    const recent=Array.isArray(recentNames)?recentNames:[];
    for(const name of recent){
      if(seen.has(name))continue;
      const info=__osSkillState.byName.get(name);
      if(!info)continue;
      seen.add(name);
      out.push(__osSkillItem(info));
    }
    return out.slice(0,40);
  }
  const pool=mineItems.slice();
  for(const info of __osSkillState.byName.values())if(!info.mine)pool.push(__osSkillItem(info));
  const terms=q.split(/\s+/).filter(Boolean),scored=[];
  for(const item of pool){
    const score=__osSkillScore(item,q,terms);
    if(score>0)scored.push({item,score});
  }
  scored.sort((a,b)=>b.score-a.score||(a.item.mine===b.item.mine?0:a.item.mine?-1:1)||a.item.skillName.localeCompare(b.item.skillName));
  return scored.slice(0,40).map(entry=>entry.item);
}
function __osSlashSkillList(base){
  const out=(Array.isArray(base)?base:[]).map(item=>{
    if(item.type!=="skill")return item;
    const info=__osSkillState.byName.get(item.trigger);
    if(!info)return item;
    const description=__osSkillTruncate(__osSkillDescription(info)||item.description||"",120);
    return {...item,title:info.mine?info.label:item.title,display:info.mine?info.label:item.trigger,skillMode:info.mode,skillLabel:info.label,skillCategory:info.mine?"mine":item.skillCategory,description,searchText:[item.searchText,item.trigger,item.title,info.label,info.description||"",info.descriptionEn||"",(info.aliases||[]).join(" ")].filter(Boolean).join(" ")};
  });
  const seen=new Set(out.map(item=>item.trigger));
  for(const entry of __osSkillState.mine){
    const info=__osSkillInfo(entry.name,entry.mode);
    if(seen.has(info.name))continue;
    seen.add(info.name);
    out.push({id:"skill."+info.name,trigger:info.name,title:info.name,display:info.label,description:__osSkillTruncate(__osSkillDescription(info),120),usage:"/"+info.name+" [request]",searchText:[info.name,info.label,...(info.aliases||[]),info.description||"",info.descriptionEn||""].join(" "),source:"skill",category:"skill",type:"skill",skillCategory:"mine",skillMode:info.mode,skillLabel:info.label});
  }
  return out;
}
function __osShowSkillError(message){
  try{
    const root=document.querySelector(".workspace-composer");
    if(!root)return;
    let element=root.querySelector(".os-skill-error");
    if(!element){element=document.createElement("div");element.className="os-skill-error";element.setAttribute("role","alert");root.appendChild(element)}
    element.textContent=message;
  }catch{}
}
function __osClearSkillError(){
  try{for(const element of document.querySelectorAll(".os-skill-error"))element.remove()}catch{}
}`

function skillHelpers(zh) {
  return skillHelpersTemplate.replace("__OS_SKILL_ZH__", zh ? "true" : "false")
}

function skillMentionsEdits(zh) {
  return [
  { name: "helper", find: "const ir=new Map,Ol=e=>{", replace: skillHelpers(zh) + "\nconst ir=new Map,Ol=e=>{" },
  { name: "pill", find: 'D.setAttribute("contenteditable","false"),D.style.userSelect="text"', replace: 'b.type==="skill"&&__osSkillDecorateSpan(D,b),D.setAttribute("contenteditable","false"),D.style.userSelect="text"' },
  { name: "editor-accept", find: 'return D.dataset.type==="file"||D.dataset.type==="agent"||D.dataset.type==="conversation"?!0:D.tagName==="BR"', replace: 'return D.dataset.type==="file"||D.dataset.type==="agent"||D.dataset.type==="conversation"||D.dataset.type==="skill"?!0:D.tagName==="BR"' },
  { name: "catalog", find: 'Ir=O(()=>{const b=Ot();return Of(s.data.skill??[],{permission:s.data.config.permission,pinned:b.pinned,recent:b.recent,loadedThisTurn:En()})}),', replace: 'Ir=O(()=>{__osSkillEnsureList();const b=Ot(),__osAllowed=Of(s.data.skill??[],{permission:s.data.config.permission,pinned:b.pinned,recent:b.recent,loadedThisTurn:En()});__osSkillSetCatalog(__osAllowed.allowed);return __osAllowed}),' },
  { name: "slash-version", find: "Er=O(()=>{const b={compact:", replace: "Er=O(()=>{__osSkillVersion();const b={compact:" },
  { name: "slash-skills", find: "return[...pe,...H,...xe,...He,...Ce].map(Y=>({...Y,description:Dl(Y.description)}))", replace: "return[...pe,...H,...xe,...He,...__osSlashSkillList(Ce)].map(Y=>({...Y,description:Dl(Y.description)}))" },
  { name: "slash-select", find: 'if(b.type==="skill"){ur(`/${b.trigger} `);return}', replace: 'if(b.type==="skill"){Yr({type:"skill",name:b.trigger,mode:b.skillMode,from:"slash"});return}' },
  { name: "at-select", find: "Rt=b=>{b&&(", replace: 'Rt=b=>{if(!b)return;if(b.type==="skill"){__osRememberSkill(b.skillName),Yr({type:"skill",name:b.skillName,mode:b.skillMode,from:"at"});return}b&&(' },
  { name: "at-key", find: 'Ut=b=>b?b.type==="agent"?`agent:${b.name}`:`file:${b.path}`:""', replace: 'Ut=b=>b?b.type==="skill"?"skill:"+b.skillName:b.type==="agent"?"agent:"+b.name:"file:"+b.path:""' },
  { name: "at-list", find: 'wi({items:async b=>{const D=Bt(),U=ut().slice(0,Sn),H=new Set(U),ve=U.map(He=>({type:"file",path:He,display:He,recent:!0})),xe=(await f.searchFilesAndDirectories(b)).filter(He=>!H.has(He)).map(He=>({type:"file",path:He,display:He}));return[...D,...ve,...xe]},key:Ut,filterKeys:["display"],groupBy:b=>b.type==="agent"?"agent":b.recent?"recent":"file",sortGroupsBy:(b,D)=>{const U=H=>H==="agent"?0:H==="recent"?1:2;return U(b.category)-U(D.category)},onSelect:Rt})', replace: 'wi({items:async b=>{__osSkillVersion();const __sk=await __osAtSkillItems(b,()=>{try{const __o=Ir();return __o&&Array.isArray(__o.allowed)?__o.allowed:[]}catch{return[]}},__osSkillRecentNames()),D=Bt(),U=ut().slice(0,Sn),H=new Set(U),ve=U.map(He=>({type:"file",path:He,display:He,recent:!0})),xe=(await f.searchFilesAndDirectories(b)).filter(He=>!H.has(He)).map(He=>({type:"file",path:He,display:He}));return[...__sk,...D,...ve,...xe]},key:Ut,filterKeys:["display","searchText"],groupBy:b=>b.type==="agent"?"agent":b.type==="skill"?(b.mine?"skill:mine":"skill:"+__osSkillCategoryZh(b.skillCategory)):b.recent?"recent":"file",sortGroupsBy:(b,D)=>{const U=H=>H==="skill:mine"?0:H.indexOf("skill:")===0?1:H==="agent"?2:H==="recent"?3:4;return U(b.category)-U(D.category)||(b.category.indexOf("skill:")===0&&D.category.indexOf("skill:")===0&&b.category!=="skill:mine"&&D.category!=="skill:mine"?b.category.localeCompare(D.category):0)},onSelect:Rt})' },
  { name: "at-description", find: 'if(b.type!=="agent"||!b.description)return;', replace: 'if((b.type!=="agent"&&b.type!=="skill")||!b.description)return;' },
  { name: "at-groups", find: 'Jd=O(()=>{const b=D=>D==="agent"?"Agents":D==="recent"?"Recent":D==="file"?On().trim()?"":"Files & folders":"";return Jr().map(D=>({category:D.category,label:b(D.category),items:D.items}))}),', replace: 'Jd=O(()=>{const b=D=>__osSkillGroupLabel(D,!!On().trim());return Jr().map(D=>({category:D.category,label:b(D.category),items:D.items}))}),' },
  { name: "at-row-no-translate", find: 'jt!==Be.o&&it.classList.toggle("is-active",Be.o=jt),Be}', replace: 'Te.type==="skill"?(it.setAttribute("data-no-translate",""),it.setAttribute("translate","no"),it.setAttribute("title",Te.title||Te.name)):(it.removeAttribute("data-no-translate"),it.removeAttribute("translate"),it.removeAttribute("title")),jt!==Be.o&&it.classList.toggle("is-active",Be.o=jt),Be}' },
  { name: "skill-editor-insert", find: 'if(b.type==="file"||b.type==="agent"||b.type==="conversation"){', replace: 'if(b.type==="skill"){const dt=Wo(b),ie=document.createTextNode(" "),Q=D.getRangeAt(0),Ae=b.from==="slash"?(Td(pe,U)?.start??U):xe?(xe.index??U-xe[0].length):U,Le=__osSkillBoundaryBefore(pe.charAt(Ae-1))?null:document.createTextNode(" ");_s(Q,"start",Ae),_s(Q,"end",U),Q.deleteContents(),Q.insertNode(ie),Q.insertNode(dt),Le&&Q.insertNode(Le),Q.setStartAfter(ie),Q.collapse(!0),D.removeAllRanges(),D.addRange(Q)}else if(b.type==="file"||b.type==="agent"||b.type==="conversation"){' },
  { name: "submit-resolve", find: 'const H=U!==void 0,ve=u.current(),pe=H?U:D?`/${D}`:ve.map(le=>"content"in le?le.content:"").join(""),xe=D||H?[]:yn().slice(),He=D||H?"normal":we.mode,dt=D||H?null:we.intent,ie=H?[]:ve,Q=!dt&&xe.length===0?pe.trim().match(/^\\/(plan|goal)$/)?.[1]:void 0;if(Q==="plan"||Q==="goal"){ci(Q);return}if(pe.trim().length===0&&xe.length===0)return;const Ae=', replace: 'const H=U!==void 0,ve=u.current();let pe=H?U:D?`/${D}`:ve.map(le=>"content"in le?le.content:"").join("");if(!D&&!__osSkillState.listReady&&(pe.indexOf("$")>=0||pe.indexOf("/")>=0))await __osWaitSkillList();if(!D)pe=__osSkillNormalizeTokens(pe);const xe=D||H?[]:yn().slice(),He=D||H?"normal":we.mode,dt=D||H?null:we.intent,ie=H?[]:ve,Q=!dt&&xe.length===0?pe.trim().match(/^\\/(plan|goal)$/)?.[1]:void 0;if(Q==="plan"||Q==="goal"){ci(Q);return}if(pe.trim().length===0&&xe.length===0)return;var __osSkillParts=[];if(He==="normal"&&!D&&pe.indexOf("$")>=0){const __osLock=S&&typeof S==="object"?S:__osSkillState;if(__osLock.__osSkillSubmitting)return;__osLock.__osSkillSubmitting=true;let __osk;try{__osk=await __osExplicitSkillContents(pe,true)}catch(__ose){__osk={ok:false,message:__osSkillReadFailedGeneric()}}finally{__osLock.__osSkillSubmitting=false}if(!__osk||!__osk.ok){const __osMsg=(__osk&&__osk.message)||__osSkillReadFailedGeneric();__osShowSkillError(__osMsg),Tt({variant:"error",title:__osSkillReadFailedTitle(),description:__osMsg});return}__osSkillParts=__osk.items.map(le=>({id:hn.ascending("part"),type:"file",mime:"text/plain",filename:__osSkillAttachmentName(le.zh,le.name),url:"data:text/plain;base64,"+__osUtf8Base64(le.text)}));if(__osSkillParts.length)pe=__osSkillNormalizeTokens(pe,__osk.items.map(le=>le.name))}const Ae=' },
  { name: "submit-intent-parts", find: 'parts:xe.map(Ne=>({id:hn.ascending("part"),type:"file",mime:Ne.mime,url:Ne.dataUrl,filename:Ne.filename}))};Hn.session.command(le)', replace: 'parts:[...xe.map(Ne=>({id:hn.ascending("part"),type:"file",mime:Ne.mime,url:Ne.dataUrl,filename:Ne.filename})),...__osSkillParts]};Hn.session.command(le)' },
  { name: "submit-parts", find: "oa=[ia,...ta,...iu,...bi,...ou,...su,...cu],", replace: "oa=[ia,...ta,...iu,...bi,...ou,...su,...cu,...__osSkillParts]," },
  { name: "submit-command-parts", find: 'parts:xe.map(mn=>({id:hn.ascending("part"),type:"file",mime:mn.mime,url:mn.dataUrl,filename:mn.filename}))};Hn.session.command(gn)', replace: 'parts:[...xe.map(mn=>({id:hn.ascending("part"),type:"file",mime:mn.mime,url:mn.dataUrl,filename:mn.filename})),...__osSkillParts]};Hn.session.command(gn)' },
  { name: "input-clear-error", find: "fi=()=>{const b=Jo()", replace: "fi=()=>{__osClearSkillError();const b=Jo()" },
  { name: "message-ranges", find: 'const t=O(()=>{const n=e.text,r=[...e.references.filter(l=>l.source?.text?.start!==void 0&&l.source?.text?.end!==void 0).map(l=>({start:l.source.text.start,end:l.source.text.end,type:"file"})),...e.agents.filter(l=>l.source?.start!==void 0&&l.source?.end!==void 0).map(l=>({start:l.source.start,end:l.source.end,type:"agent"}))].sort((l,c)=>l.start-c.start),s=[];let o=0;for(const l of r)l.start<o||(l.start>o&&s.push({text:n.slice(o,l.start)}),s.push({text:n.slice(l.start,l.end),type:l.type}),o=l.end);return o<n.length&&s.push({text:n.slice(o)}),s});', replace: 'const t=O(()=>{__osSkillVersion();__osSkillEnsureList();const n=e.text,r=[...e.references.filter(l=>l.source?.text?.start!==void 0&&l.source?.text?.end!==void 0).map(l=>({start:l.source.text.start,end:l.source.text.end,type:"file"})),...e.agents.filter(l=>l.source?.start!==void 0&&l.source?.end!==void 0).map(l=>({start:l.source.start,end:l.source.end,type:"agent"})),...__osSkillTextRanges(n)].sort((l,c)=>l.start-c.start),s=[];let o=0;for(const l of r){if(l.start<o)continue;l.start>o&&s.push({text:n.slice(o,l.start)});s.push({...l,text:n.slice(l.start,l.end)});o=l.end}return o<n.length&&s.push({text:n.slice(o)}),s});' },
  { name: "message-render", find: 'return i(Se,{get each(){return t()},children:n=>(()=>{var r=mo();return a(r,()=>n.text),V(()=>L(r,"data-highlight",n.type)),r})()})}', replace: 'return i(Se,{get each(){return t()},children:n=>(()=>{var r=mo();if(n.type==="skill"&&n.skill){const l=__osSkillInfo(n.skill.name,n.skill.mode),c=document.createElement("span");c.className="os-skill-raw",c.textContent=n.text,r.appendChild(c),r.setAttribute("data-highlight","skill"),r.setAttribute("data-skill-name",l.name),r.setAttribute("data-skill-mode",l.mode),r.setAttribute("data-skill-label",l.label),r.setAttribute("title",l.title);return r}return a(r,()=>n.text),V(()=>L(r,"data-highlight",n.type)),r})()})}' },
  { name: "attachment-filter", find: '$=O(()=>k()?.filter(C=>{const F=C.mime;return F.startsWith("image/")||F==="application/pdf"||C.url?.startsWith("data:")===!0&&C.source?.text===void 0})),', replace: '$=O(()=>k()?.filter(C=>{const F=C.mime;return!(F==="text/plain"&&C.url?.startsWith("data:")&&__osSkillIsInternalAttachment(C.url))&&(F.startsWith("image/")||F==="application/pdf"||C.url?.startsWith("data:")===!0&&C.source?.text===void 0)})),' },
  { name: "skill-group-label", find: 'function js(e){if(!e)return"Other";', replace: 'function js(e){if(e==="mine")return __osSkillZh?"我的技能":"My skills";if(__osSkillCategoryMap[e]||__osSkillCategoryEn[e])return __osSkillCategoryLabel(e);if(!e)return __osSkillZh?"其他":"Other";' },
  { name: "slash-group-order", find: 'c=l.filter(u=>u.source==="skill").toSorted((u,g)=>js(u.skillCategory).localeCompare(js(g.skillCategory))||u.trigger.localeCompare(g.trigger))', replace: 'c=l.filter(u=>u.source==="skill").toSorted((u,g)=>{const A=u.skillCategory==="mine"?0:1,B=g.skillCategory==="mine"?0:1;return A-B||js(u.skillCategory).localeCompare(js(g.skillCategory))||u.trigger.localeCompare(g.trigger)})' },
  { name: "slash-display", find: "a(it,()=>Ce.trigger,null)", replace: 'a(it,()=>Ce.display||Ce.trigger,null),Ce.source==="skill"&&it.setAttribute("title",Ce.trigger+(Ce.description?" — "+Ce.description:""))' },
  ]
}

export function rewriteSkillMentions(source, zh = isZh()) {
  if (typeof source !== "string") throw new Error(zh ? "技能引用资源不是字符串" : "Skill mention asset is not a string")
  const checked = skillMentionsEdits(zh).map((edit) => {
    let count = 0
    let index = -1
    while ((index = source.indexOf(edit.find, index + 1)) !== -1) count += 1
    return { ...edit, count }
  })
  const bad = checked.filter((edit) => edit.count !== 1)
  if (bad.length) {
    const separator = zh ? "，" : ", "
    throw new Error((zh ? "技能引用锚点校验失败：" : "Skill mention anchor check failed: ") + bad.map((edit) => `${edit.name}=${edit.count}`).join(separator))
  }
  let result = source
  for (const edit of checked) {
    const index = result.indexOf(edit.find)
    if (index < 0) throw new Error(zh ? `技能引用锚点应用失败：${edit.name}` : `Could not apply skill mention anchor: ${edit.name}`)
    result = result.slice(0, index) + edit.replace + result.slice(index + edit.find.length)
  }
  return { source: result, anchors: checked.length }
}

function skillMentionsEnabled(option) {
  return typeof option === "boolean" ? option : true
}

export async function attachChineseOverrides(contents, notificationsDefaultOn = true, skillMentions = undefined) {
  try {
    const zh = isZh()
    if (zh) {
      let source
      try {
        source = domSource()
      } catch (error) {
        log(`DOM setup failed: ${error?.stack || error}`)
      }
      if (source) {
        const guarded = `(()=>{if(window.__openscienceZhInjected)return;window.__openscienceZhInjected=true;\n${source}\n})()`
        contents.on("dom-ready", () => {
          contents.executeJavaScript(guarded, true).then(
            () => log(`DOM translation injected into ${contents.getURL()}`),
            (error) => log(`DOM injection failed: ${error?.stack || error}`),
          )
        })
      }
    }
    const skillEnabled = skillMentionsEnabled(skillMentions)
    const useOverrides = zh && existsSync(overridesFile)
    const patterns = [{ urlPattern: `*${pickerAsset}*`, requestStage: "Request" }]
    if (useOverrides) patterns.push({ urlPattern: "*/assets/zh-*.js*", requestStage: "Request" })
    patterns.push({ urlPattern: `*${entryAsset}*`, requestStage: "Request" })
    if (skillEnabled) patterns.push({ urlPattern: `*${skillAsset}*`, requestStage: "Request" })
    const dbg = contents.debugger
    if (dbg.isAttached()) {
      log("skip: a debugger is already attached to the workspace window")
      return
    }
    dbg.attach("1.3")
    dbg.on("message", (_event, method, params) => {
      if (method === "Fetch.requestPaused") {
        void fulfill(dbg, params, notificationsDefaultOn, skillEnabled, zh).catch((error) => log(`request failed: ${error?.stack || error}`))
      }
    })
    await withTimeout(
      dbg.sendCommand("Fetch.enable", { patterns }),
      3000,
      "Fetch.enable",
    )
  } catch (error) {
    log(`attach failed: ${error?.stack || error}`)
  }
}

async function fulfill(dbg, params, notificationsDefaultOn, skillEnabled = true, zh = isZh()) {
  const { requestId, request } = params
  try {
    const url = new URL(request.url)
    const entry = url.pathname === entryAsset
    const skill = skillEnabled && url.pathname === skillAsset
    const picker = url.pathname === pickerAsset
    const override = zh && assetPattern.test(url.pathname)
    if (!entry && !skill && !picker && !override) throw new Error(`unexpected asset: ${url.pathname}`)
    const { net } = await import("electron")
    const response = await net.fetch(request.url, { bypassCustomProtocolHandlers: true })
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.pathname}`)
    const original = await response.text()
    let source
    let applied
    if (picker) {
      source = rewriteModelPicker(original)
      applied = 1
    } else if (skill) {
      try {
        const rewritten = rewriteSkillMentions(original, zh)
        source = rewritten.source
        applied = rewritten.anchors
      } catch (error) {
        log(`skill mention rewrite skipped (${url.pathname}): ${error?.message || error}`)
        await dbg.sendCommand("Fetch.continueRequest", { requestId })
        return
      }
    } else if (entry) {
      source = notificationsDefaultOn ? original : notificationDefaults(original, false)
      try {
        source = rewriteMagpieDefaults(source)
      } catch (error) {
        log("Magpie defaults skipped: " + error.message)
      }
      applied = 1
    } else if (override) {
      const merged = mergeOverrides(original, JSON.parse(readFileSync(overridesFile, "utf8")))
      source = merged.source
      applied = merged.applied
    }
    if (!applied || source === original) throw new Error(`no replacement for ${url.pathname}`)
    await dbg.sendCommand("Fetch.fulfillRequest", {
      requestId,
      responseCode: 200,
      responseHeaders: [
        { name: "Content-Type", value: response.headers.get("content-type") || "application/javascript; charset=utf-8" },
        { name: "Cache-Control", value: "no-store" },
      ],
      body: Buffer.from(source, "utf8").toString("base64"),
    })
    log(skill ? `skill mentions rewritten: ${url.pathname} (${applied} anchors)` : `applied ${applied} entries to ${url.pathname}`)
  } catch (error) {
    log(`fallback to original: ${error?.message || error}`)
    await dbg.sendCommand("Fetch.continueRequest", { requestId })
  }
}
