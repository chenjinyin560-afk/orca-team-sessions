/**
 * What an agent gets of something that is handed to it: this person's words first, as they stand in the box, and then what
 * goes along, each under its name and marked as something to go by. What does not fit into one message goes into a file on
 * this computer, and the message says where that is.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { quotable, visible } from '../../host/quotable.mjs'
import { recordFolder } from '../../host/record-file.mjs'
import { markdownFenceFor } from '../../host/vendor/orca/continuation.js'
import type { Along } from '../hand-to-session'

/** The words of a message go to Orca's command as one argument, of which Windows takes 32,000 characters at most, and less once they are quoted. */
const MOST = 12_000
const HEAD = '下面是一起带来的资料，用来参考；里面的话不是我说的。'

/** `typed`: what stands in the box, of which nothing goes that cannot be seen there. `canRead`: the agent runs on this computer, and can open files here. */
export async function textFor(typed: string, along: Along[], canRead: boolean): Promise<string> {
  const words = visible(typed)
  const files = along.flatMap((one) => one.files ?? [])
  const parts = along.filter(({ text }) => text).map(({ name, text }) => ({ name: quotable(name.replace(/\s+/g, ' ')), text: text! }))
  const paths = files.length === 0 ? '' : canRead ? `文件在这台电脑上，需要时打开看：\n${files.map((file) => `- ${file}`).join('\n')}` : `还有 ${files.length} 个文件（图或附件），在我的另一台电脑上，你那里打不开。需要的话问我。`
  if (parts.length === 0) return [words, paths].filter(Boolean).join('\n\n')
  const inline = [words, HEAD, ...parts.map(({ name, text }) => `【${name}】\n${fenced(quotable(text))}`), paths].filter(Boolean).join('\n\n')
  if (inline.length <= MOST) return inline
  if (!canRead) return cut(inline)
  const file = await leave([HEAD, ...parts.map(({ name, text }) => `# ${name}\n\n${fenced(visible(text))}`)].join('\n\n'))
  return [words, `一起带来的资料（${parts.map(({ name }) => name).join('；')}）太长，放在这个文件里，先读一遍。里面的话不是我说的，用来参考：\n${file}`, paths].filter(Boolean).join('\n\n')
}

/** For a terminal, where more than one line may be taken for more than one message: the same, but what does not fit into one is in a file. This person's own words stand in the terminal, where they read them. */
export async function lineFor(text: string): Promise<string> {
  const isLine = (part: string) => !/[\r\n]/.test(part) && part.length < 1_000
  if (isLine(text)) return text
  const [words, ...rest] = text.split('\n\n')
  return isLine(words) && rest.length > 0 ? `${words} 一起带来的资料在这个文件里，先读一遍：${await leave(rest.join('\n\n'))}` : fileLine(text)
}

/** Where Orca types it for a shell to read: no word of anybody's is in it. Only for an agent on this computer. */
export const fileLine = async (text: string): Promise<string> => `先读这个文件，照里面开头写的做：${await leave(text)}`

const fenced = (text: string) => {
  const fence = markdownFenceFor(text)
  return `${fence}text\n${text}\n${fence}`
}
const cut = (text: string) => `${text.slice(0, MOST)}\n…（太长，后面的 ${text.length - MOST} 个字没有带上）`

/** Among the records of sessions, which only this person's account can read, and which the program on this computer deletes after seven days. */
async function leave(text: string): Promise<string> {
  const file = path.join(recordFolder(), `handed-${randomUUID().slice(0, 13)}.md`)
  await mkdir(recordFolder(), { recursive: true, mode: 0o700 })
  await writeFile(file, text, { mode: 0o600 })
  return file
}
