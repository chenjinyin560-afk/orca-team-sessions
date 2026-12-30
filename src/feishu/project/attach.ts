/**
 * Files of this computer go to a defect with a comment: a picture stands in its text, any other file is what the comment
 * brings. The field for attachments is left alone, though some spaces have one: Feishu takes only the whole of it anew,
 * and what somebody else has put there a moment ago would be gone.
 */
import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { DefectRef } from './protocol'
import { whichOne } from './read'
import { ask, ToolError, write } from './tool'

/** `path`: the whole of it. `type`: where the name does not say it. */
export type FileHere = { path: string; name: string; type?: string }

/** What Feishu calls them. */
const [IN_COMMENT, WITH_COMMENT] = [14, 13]
/** A large file takes its time. */
const LIMIT = 180_000
/** Feishu takes more; whoever has more than that puts it where others can download it. */
const LARGEST = 100 * 1024 * 1024

export const isPicture = ({ name, type }: Pick<FileHere, 'name' | 'type'>): boolean => type?.startsWith('image/') ?? /\.(png|jpe?g|gif|webp|bmp)$/i.test(name)

type Uploaded = { token: string; address: string }

/** Nobody sees it before a comment has it. */
async function upload(ref: DefectRef, { path: file, name, type }: FileHere, as: number): Promise<Uploaded> {
  const info = path.isAbsolute(file) ? await stat(file).catch(() => null) : null
  if (!info?.isFile()) throw new ToolError('refused', `没有找到文件 ${name}`)
  if (info.size > LARGEST) throw new ToolError('refused', `${name} 太大了，超过 100 MB`)
  return ask(['attachment', '+upload', file], { ...whichOne(ref), 'resource-type': as, filename: name, 'content-type': type }, ({ file_token: token, file_url: address }): Uploaded => {
    // Both go into the text of a comment, in the middle of what this person wrote.
    if (typeof token !== 'string' || !/^[^\s<>]+$/.test(token) || !/^https:\/\/[^\s()<>]+$/.test(address)) throw new TypeError()
    return { token, address }
  }, LIMIT).catch((error: ToolError) => {
    throw new ToolError(error.code, `${name} 没有传上去：${error.message}`)
  })
}

/** As it stands in a comment, one under the other. */
export async function picturesAsText(ref: DefectRef, pictures: FileHere[]): Promise<string[]> {
  const texts: string[] = []
  for (const one of pictures) {
    const { token, address } = await upload(ref, one, IN_COMMENT)
    texts.push(`![${one.name.replace(/[[\]\n\r]/g, ' ').trim() || '图'}](${address})<!-- ${token} -->`)
  }
  return texts
}

/** A comment of its own that brings one file. */
export async function sayFile(ref: DefectRef, file: FileHere): Promise<void> {
  const { token } = await upload(ref, file, WITH_COMMENT)
  await write(['comment', 'add'], { project_key: ref.space, work_item_id: whichOne(ref)['work-item-id'], content: file.name, file_token: token })
}
