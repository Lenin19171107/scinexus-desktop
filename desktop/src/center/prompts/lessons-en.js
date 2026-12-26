export default [
  {
    "id": "agent",
    "title": "What can an agent do?",
    "intro": "An agent is an AI assistant that works toward a goal in steps. Ask it to compare two research methods and, with your permission, it can read the materials you pick, compare the evidence and put the result in a file you can open.",
    "steps": [
      "The model interprets your request and reasons about it. SciNexus brings the model, conversations, files and tools together in a workspace.",
      "Describe the outcome in everyday words. For example, “I have two ideas. Ask what problem I want to solve, then help me compare them.”",
      "For guidance alone, say “Show me where to do this. Leave the actual work to me.” What an agent can do depends on the model, available tools and your permissions."
    ],
    "tip": "All ten lessons work without a model. Skip ahead or come back later. There are no assignments."
  },
  {
    "id": "models",
    "title": "How do I get an answer?",
    "intro": "You can read this guide offline. To chat, connect a model that will answer in your workspace.",
    "steps": [
      "Choose Connect a model or View models to open Models & reasoning. If a model is already configured, you can select it in a project chat.",
      "If you installed the connector in Magpie, enable SciNexus · 科研枢纽 on its Agents page and choose a default model. No manual key entry is needed.",
      "For a compatible API, enter the address from your provider or local tool under API address. Put the credential in API key. Leave it blank if your local service requires no key.",
      "Get the model list, select a model and save. If no list appears, check the address and service or enter the exact model ID from the provider.",
      "In a project chat, select the model near the input. If it offers a reasoning setting, you can start with the default."
    ],
    "tip": "No address or key yet? Keep reading offline. Look below the connection form for supported subscriptions and local services. A subscription may not include API usage."
  },
  {
    "id": "workspace",
    "title": "Projects, folders and chats",
    "intro": "A project is a workspace for one research topic. Separate chats can focus on different questions about the same project.",
    "steps": [
      "Open an existing project or choose New project in Projects and enter a name.",
      "Use Add source folders to select the directory of materials you want to work with. Confirm creation. That folder is a real location on your computer.",
      "Open the project and choose New chat. Look for the input and model selector."
    ],
    "tip": "Press Ctrl+, and choose Tutorial to return. Offline guide remembers the last lesson in this profile."
  },
  {
    "id": "chat",
    "title": "How do I ask AI for help?",
    "intro": "Say what you want in the project chat. It’s fine to start with what has you stuck. Here is one possible conversation.",
    "steps": [
      "You say “I have a research idea but I’m unsure where to start. Ask me one question and wait for my answer.”",
      "AI might ask “What observation made you curious?” You could reply “I have two possible explanations and can’t tell them apart” or “I’m unsure. Can you suggest a few angles?”",
      "When the goal is clear, say “Compare the explanations and the evidence each would need. Show me the plan and wait for my approval.” Correct the direction whenever you need to."
    ],
    "tip": "In Tutorial, choose Ask AI and pick a starting prompt. Copy it as written or add your own idea. Paste into a project chat with Ctrl+V and review it before sending. Copying is free. Messages may incur charges."
  },
  {
    "id": "files",
    "title": "How do I share materials?",
    "intro": "Point to the source and the part you care about so the assistant can find the relevant evidence.",
    "steps": [
      "In a project chat, type @ and select a file or folder. Add your question in the same message.",
      "For an image, check that the chosen model accepts images. Attach it in the conversation and review the attachment.",
      "Try “Use only these materials. List evidence for and against the claim and give locations.” If the source is missing, check the path or attachment."
    ],
    "tip": "Change models using the model selector. Use @ to refer to material."
  },
  {
    "id": "tools",
    "title": "Do I need extra software?",
    "intro": "Discussing a research idea usually needs only a chat. Calculations, figures or typesetting may use software on your computer. A terminal is a text window for running commands.",
    "steps": [
      "Open Research tools in settings and see what is already available. Select relevant needs to see which tools would help.",
      "If your setup is sufficient, you can stop there. Otherwise review locations, space and proposed changes before deciding.",
      "Ask for an explanation of a command first. The Windows edition uses PowerShell 7. If it is missing, follow the installation guidance when needed."
    ],
    "tip": "Set up my research environment provides an optional prompt. Reading these directions uses no model."
  },
  {
    "id": "skills",
    "title": "How do I reuse a method?",
    "intro": "A skill is a reusable set of instructions. It can tell the assistant to check evidence against conclusions in a consistent way.",
    "steps": [
      "Open Skills to see what is available and enabled.",
      "In the chat input, type @ and select an item under My skills. Describe the materials, goal and exceptions for this request.",
      "Review the reference and your words together. If a skill is missing, check whether it is enabled and supports explicit references."
    ],
    "tip": "A skill supplies instructions. Software mentioned in those instructions may need separate setup."
  },
  {
    "id": "team",
    "title": "When do I need a team?",
    "intro": "One assistant is enough for many tasks. Consider collaboration only when different parts can be done independently.",
    "steps": [
      "A lead coordinates the work. One subagent might organize evidence and another might check reasoning. The lead can explain disagreements.",
      "Multi-agent is off by default. If needed, choose roles, models and reasoning levels, save and follow the restart prompt.",
      "For existing tasks, open Subagents at the top right of the workspace to see activity and results."
    ],
    "tip": "You can leave this off while learning. Collaboration may use additional model calls."
  },
  {
    "id": "context",
    "title": "How do I resume a long task?",
    "intro": "Context is the information a model can use in a turn. A short record of decisions makes it easier to pick up an ongoing project.",
    "steps": [
      "Look for Context near the input to see the last model’s usage, remaining space and compaction information.",
      "At a milestone, you can ask for the goal, decisions, supporting files and next step. Keep a version you agree with.",
      "Continue the same topic in its chat. In a new chat, include your notes and refer to relevant files with @."
    ],
    "tip": "A useful starting point is “Use these notes and tell me only what you still need for the next step.”"
  },
  {
    "id": "results",
    "title": "Where are my results?",
    "intro": "An explanation in chat and a file on disk are separate deliverables. If you want a file, specify its format and location.",
    "steps": [
      "Open the output under Files in the project. For a local file, use Reveal in File Explorer to locate it on disk.",
      "Compare the result with your original request. Trace important claims to their sources or calculation steps.",
      "In Research record, save your finding, method and limitations. Link your sources, scripts and outputs and export a Markdown handoff for review."
    ],
    "tip": "For help with just one topic, choose Explain with AI. This prepares a prompt for you to review and send."
  }
]
