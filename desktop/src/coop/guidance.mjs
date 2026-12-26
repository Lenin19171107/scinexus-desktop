export const chatOnly = zh => zh
  ? "本轮只用文字回答，不调用工具或技能。"
  : "Reply in text only for this turn, without tools or skills."

const previous = [
  "我第一次用科研 Agent。请先问问我的经验，再一步步教我怎么用。",
  "I’m new to research agents. Ask what I know and guide me step by step.",
]

export default async function guidance() {
  return {
    "chat.message"(_, {message, parts}) {
      const text = parts.filter(part => part.type === "text" && !part.synthetic && !part.ignored)
      const first = text[0]?.text.trimStart()
      if (!first) return
      const legacy = previous.some(opening => first.startsWith(opening) ||
        (/^(我想先了解这一课「|Please start with this lesson — )/.test(first) && first.includes(opening)))
      if (!legacy && !first.startsWith(chatOnly(true)) && !first.startsWith(chatOnly(false))) return
      // Use the message's tool mask, not the session permission settings. Slash skills
      // are preloaded before the mask is consulted, even when quoted as examples.
      message.tools = {"*": false, recall: false}
      for (const part of text) {
        part.text = part.text.replace(/(^|[\s([{'"])\/(?=[a-z0-9][a-z0-9_-]*(?:$|[^a-z0-9_/-]))/gi, "$1／")
      }
    },
  }
}
