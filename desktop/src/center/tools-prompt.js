import chinese from "./prompts/zh-CN.js"
import english from "./prompts/en.js"
import { productFacts } from "./prompts/product-facts.js"
import { chatOnly } from "../coop/guidance.mjs"

const edits = new Map()

function promptKey(zh, kind) {
  return (zh ? "zh:" : "en:") + kind
}

export function defaultTemplate(zh, kind) {
  const words = zh ? chinese : english
  if (kind === "learn") return words.learn.join("\n\n")
  return [
    words[kind],
    words.start[kind],
    words.dialogue,
    kind !== "tools" && words.rigor,
    words.confirm,
    words.finish[kind],
    kind !== "tools" && words.permission,
  ].filter(Boolean).join("\n\n")
}

export function currentTemplate(zh, kind) {
  return edits.get(promptKey(zh, kind)) ?? defaultTemplate(zh, kind)
}

export function setTemplate(zh, kind, value) {
  const key = promptKey(zh, kind)
  if (value === defaultTemplate(zh, kind)) edits.delete(key)
  else edits.set(key, value)
}

export function buildWishPrompt({ zh = true, kind = "learn", idea = "", lesson = null } = {}) {
  if (!["learn", "direction", "plan", "execute"].includes(kind)) kind = "learn"
  const prompt = currentTemplate(zh, kind)
  const thought = idea.trim()
  const parts = [prompt]
  if (kind !== "execute" || !thought) parts.unshift(chatOnly(zh))
  if (kind === "learn") {
    const version = new URLSearchParams(globalThis.location?.search).get("version")
    const label = zh ? "SciNexus 科研枢纽 · 功能说明" : "SciNexus · Feature notes"
    const facts = zh ? productFacts.zh : productFacts.en
    if (lesson) {
      parts.splice(1, 0, (zh ? "我想先了解这一课「" : "Please start with this lesson — ") + lesson.title + (zh ? "」" : ""))
    }
    const notes = lesson
      ? [facts[lesson.id], lesson.intro, ...lesson.steps, lesson.tip]
      : [facts.agent, facts.workspace, facts.chat]
    parts.push([version ? label + " " + version : label, ...notes].join("\n"))
  }
  if (thought) parts.push((zh ? chinese.idea : english.idea) + "\n" + thought)
  return parts.join("\n\n")
}

export function buildToolPrompt({ zh = true, needs = [] } = {}) {
  const selected = [
    ...new Set(
      (Array.isArray(needs) ? needs : [])
        .filter((title) => typeof title === "string")
        .map((title) => title.trim())
        .filter(Boolean),
    ),
  ]

  const prompt = chatOnly(zh) + "\n\n" + currentTemplate(zh, "tools")
  return selected.length
    ? prompt + "\n\n" + (zh ? chinese.selected : english.selected) + "\n" + selected.join(zh ? "、" : ", ")
    : prompt
}
