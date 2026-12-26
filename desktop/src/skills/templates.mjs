export const PUBLIC_TEMPLATES = Object.freeze([
  {
    name: "ose-needs-interview",
    file: "public/ose-needs-interview/SKILL.md",
    order: 10,
    label: { zh: "需求访谈", en: "Needs interview" },
    summary: {
      zh: "在开工前用少量高价值问题澄清目标、边界、交付物与验收标准。",
      en: "Clarify goals, boundaries, deliverables, and acceptance criteria before starting.",
    },
    aliases: ["需求访谈", "需求澄清", "访谈", "intake", "requirements"],
  },
  {
    name: "ose-request-restatement",
    file: "public/ose-request-restatement/SKILL.md",
    order: 20,
    label: { zh: "复述确认", en: "Request restatement" },
    summary: {
      zh: "把用户要求准确复述为已确认事实、推断假设与待确认问题，避免做偏。",
      en: "Restate a request as confirmed facts, assumptions, and open questions before acting.",
    },
    aliases: ["复述", "确认需求", "restate", "recap", "scope"],
  },
  {
    name: "ose-evidence-map",
    file: "public/ose-evidence-map/SKILL.md",
    order: 30,
    label: { zh: "文献证据梳理", en: "Evidence map" },
    summary: {
      zh: "按检索、筛选、证据表与综合结论组织文献工作，区分全文证据与线索。",
      en: "Organize literature work through search logs, screening, evidence tables, and synthesis.",
    },
    aliases: ["文献", "文献综述", "证据表", "literature", "evidence", "review"],
  },
  {
    name: "ose-critical-review",
    file: "public/ose-critical-review/SKILL.md",
    order: 40,
    label: { zh: "独立复核", en: "Critical review" },
    summary: {
      zh: "对草稿、数据、代码或计划逐项核对证据，按严重程度给出可修复的问题清单。",
      en: "Check a draft, analysis, code, or plan against evidence and report prioritized fixes.",
    },
    aliases: ["复核", "审查", "质检", "review", "critique", "verify"],
  },
  {
    name: "ose-collaboration-handoff",
    file: "public/ose-collaboration-handoff/SKILL.md",
    order: 50,
    label: { zh: "协作交接", en: "Collaboration handoff" },
    summary: {
      zh: "把任务、写入边界、接口、证据与未决问题写成可验收的交接卡。",
      en: "Package tasks, ownership, interfaces, evidence, and open issues into a handoff card.",
    },
    aliases: ["协作", "交接", "handoff", "collaboration", "delegate"],
  },
  {
    name: "ose-experiment-plan",
    file: "public/ose-experiment-plan/SKILL.md",
    order: 60,
    label: { zh: "实验方案", en: "Experiment plan" },
    summary: {
      zh: "把研究问题转成可检验、可复现、带成本与风险控制的实验计划。",
      en: "Turn a research question into a testable, reproducible plan with cost and risk controls.",
    },
    aliases: ["实验设计", "实验方案", "实验", "experiment", "protocol", "design"],
  },
])

export const PUBLIC_TEMPLATE_NAMES = new Set(PUBLIC_TEMPLATES.map((entry) => entry.name))

export function findPublicTemplate(name) {
  return PUBLIC_TEMPLATES.find((entry) => entry.name === name)
}
