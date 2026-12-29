import {mkdir, writeFile, access} from "node:fs/promises"
import path from "node:path"
import {createHash} from "node:crypto"
import {z} from "zod"

const MAX_IMAGES = 50
const MAX_BYTES = 32 * 1024 * 1024
const DEFAULT_FOLDER = path.join("attachments", "chat-images")
const DATA_IMAGE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i
const MIME_EXTENSIONS = new Map([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["image/bmp", ".bmp"],
  ["image/tiff", ".tiff"],
])

function safeName(value, fallback) {
  const name = path.basename(typeof value === "string" ? value : "")
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, "-")
    .replace(/^\.+$/, "")
    .trim()
  return name || fallback
}

function imageBytes(part) {
  if (!part || part.type !== "file" || typeof part.url !== "string") return
  const match = part.url.match(DATA_IMAGE)
  if (!match) return
  const mime = match[1].toLowerCase()
  const bytes = Buffer.from(match[2].replace(/\s/g, ""), "base64")
  if (!bytes.length || bytes.length > MAX_BYTES) return
  return {mime, bytes}
}

function imageRef(bytes) {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 20)
}

function inside(root, target) {
  const relative = path.relative(root, target)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

async function availablePath(directory, requested) {
  const parsed = path.parse(requested)
  for (let index = 0; index < 10_000; index += 1) {
    const name = index === 0 ? requested : `${parsed.name}-${index + 1}${parsed.ext}`
    const target = path.join(directory, name)
    try {
      await access(target)
    } catch {
      return target
    }
  }
  throw new Error("无法为聊天图片选择不重复的文件名。")
}

export function attachmentHooks(context) {
  const references = new Map()

  async function transform(_, output) {
    const messages = Array.isArray(output?.messages) ? output.messages : []
    for (const message of messages) {
      const info = message?.info
      if (!info || info.role !== "user" || !Array.isArray(message.parts)) continue
      const images = message.parts
        .map((part) => ({part, image: imageBytes(part)}))
        .filter((item) => item.image)
        .slice(0, MAX_IMAGES)
      if (!images.length) continue
      const refs = []
      for (const item of images) {
        const ref = imageRef(item.image.bytes)
        references.set(ref, {
          sessionID: info.sessionID,
          messageID: info.id,
          partID: item.part.id,
          mime: item.image.mime,
          filename: item.part.filename,
        })
        refs.push(ref)
      }
      if (!message.parts.some((part) => part.type === "text" && part.synthetic && part.text?.includes("聊天图片引用"))) {
        message.parts.push({
          id: `scinexus-image-ref-${info.id}`,
          sessionID: info.sessionID,
          messageID: info.id,
          type: "text",
          synthetic: true,
          text: `当前消息中的原始聊天图片引用：${refs.join(", ")}。只有用户明确要求保存或归档时，才使用 scinexus_save_chat_images。`,
        })
      }
    }
  }

  const tool = {
    description:
      "将当前聊天用户消息中的原始图片附件保存到当前项目目录。仅在用户明确要求保存、归档或导出聊天图片时调用；默认保存到 attachments/chat-images，不覆盖已有文件。",
    args: {
      message_id: z.string().trim().min(1).optional().describe("要保存的用户消息 ID；省略时使用当前消息。"),
      ref: z.string().regex(/^[a-f0-9]{20}$/).optional().describe("聊天图片引用；可从当前消息中的图片引用提示获得。"),
      folder: z.string().trim().max(240).optional().describe('项目内相对目录；默认是 "attachments/chat-images"。不能使用绝对路径或 ..。'),
    },
    async execute(args, toolCtx) {
      const sessionID = typeof toolCtx?.sessionID === "string" ? toolCtx.sessionID : ""
      const reference = typeof args?.ref === "string" ? references.get(args.ref) : undefined
      const messageID = reference?.messageID || (typeof args?.message_id === "string" && args.message_id.trim() ? args.message_id.trim() : toolCtx?.messageID)
      const root = path.resolve(typeof toolCtx?.directory === "string" && toolCtx.directory ? toolCtx.directory : context?.directory || ".")
      if (!sessionID || typeof messageID !== "string" || !messageID) return "当前消息没有可读取的会话标识。"

      const folder = typeof args?.folder === "string" && args.folder.trim() ? args.folder.trim() : DEFAULT_FOLDER
      if (path.isAbsolute(folder) || folder.split(/[\\/]+/).some((item) => item === ".." || item === ".")) {
        return "保存目录必须是当前项目内的相对目录，不能使用绝对路径或 ..。"
      }
      const directory = path.resolve(root, folder)
      if (!inside(root, directory)) return "保存目录超出当前项目目录。"

      const message = await context.client.session.message({path: {id: sessionID, messageID}})
      const parts = Array.isArray(message.data?.parts) ? message.data.parts : []
      const candidates = parts
        .map((part, index) => ({part, index, image: imageBytes(part)}))
        .filter((item) => item.image)
        .filter((item) => !reference || imageRef(item.image.bytes) === args.ref)
        .slice(0, MAX_IMAGES)
      if (!candidates.length) return "当前消息中没有可直接保存的原始图片附件。请在带图片的消息上调用此功能。"

      await mkdir(directory, {recursive: true})
      const saved = []
      for (const [index, item] of candidates.entries()) {
        const extension = MIME_EXTENSIONS.get(item.image.mime) ?? ".img"
        const requested = safeName(item.part.filename, `chat-image-${String(index + 1).padStart(2, "0")}${extension}`)
        const filename = path.extname(requested) ? requested : requested + extension
        const target = await availablePath(directory, filename)
        await writeFile(target, item.image.bytes, {flag: "wx"})
        saved.push(path.relative(root, target).split(path.sep).join("/"))
      }
      return `已保存 ${saved.length} 张聊天图片到当前项目：\n${saved.map((item) => `- ${item}`).join("\n")}`
    },
  }
  return {tool, transform}
}
