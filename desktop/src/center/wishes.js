import { buildWishPrompt } from "./tools-prompt.js";

export const WISH_CASES = [
  {
    id: "learn",
    icon: "info",
    title: { zh: "第一次使用？从这里开始", en: "First time? Start here" },
    summary: { zh: "让 AI 按你的经验讲解用法", en: "Get help tailored to your experience" },
  },
  {
    id: "direction",
    icon: "compass",
    title: { zh: "帮我理清思路", en: "Clarify my idea" },
    summary: { zh: "有些想法，还说不清想解决什么", en: "I’m still working out what to ask" },
  },
  {
    id: "plan",
    icon: "layers",
    title: { zh: "帮我制定方案", en: "Make a plan" },
    summary: { zh: "目标已定，先比较做法再决定", en: "I have a goal and want to weigh options" },
  },
  {
    id: "execute",
    icon: "check",
    title: { zh: "帮我完成任务", en: "Complete a task" },
    summary: { zh: "知道要什么，请 AI 动手并检查结果", en: "I want the work done and checked" },
  },
];

export const FILL_FAILURE_CODES = ["no-model", "no-editor", "busy", "draft", "failed"];

export function wishCase(id) {
  return WISH_CASES.find((item) => item.id === id) || WISH_CASES[0];
}

export function getWishPrompt(id, zh = true, idea = "", lesson = null) {
  return buildWishPrompt({ zh, kind: wishCase(id).id, idea, lesson });
}

export function normalizeFillResult(raw) {
  if (raw && raw.ok === true) return { ok: true, code: "" };
  const rawCode = raw && typeof raw.code === "string" ? raw.code.trim().toLowerCase() : "";
  return { ok: false, code: FILL_FAILURE_CODES.includes(rawCode) ? rawCode : "failed" };
}

const FILL_MESSAGES = {
  zh: {
    "no-model": "还没有接入可用模型。请先到「模型与推理」接入模型，再回来填入；也可以先复制提示词。",
    "no-editor": "没有找到可编辑的工作区输入框。请先打开项目对话再试，或复制提示词后手动粘贴。",
    busy: "工作区正在处理其他任务，暂时不能填入。请等它结束后重试，或先复制提示词。",
    draft: "工作区输入框里已有草稿，为避免覆盖没有填入。请先处理草稿，或复制提示词自行粘贴。",
    failed: "未能填入工作区输入框。请复制提示词，在工作区手动粘贴并检查后再发送。",
  },
  en: {
    "no-model": "No usable model is connected. Open Models & reasoning to connect one, then try again, or copy the prompt for now.",
    "no-editor": "No editable workspace input was found. Open a project chat and try again, or copy the prompt and paste it manually.",
    busy: "The workspace is busy, so the prompt could not be filled right now. Try again after the current task finishes, or copy it.",
    draft: "The workspace input already has a draft, so it was not overwritten. Handle the draft first, or copy the prompt and paste it yourself.",
    failed: "Could not fill the workspace input. Copy the prompt, paste it in manually, and review it before sending.",
  },
};

export function describeFillFailure(code, zh = true) {
  const normalized = FILL_FAILURE_CODES.includes(code) ? code : "failed";
  const tone = normalized === "failed" ? "error" : "warn";
  return {
    code: normalized,
    tone,
    message: FILL_MESSAGES[zh ? "zh" : "en"][normalized],
  };
}
