/** Defects for the command `team defect`, by the tools that 飞书项目 gives to the rest of the worker (src/feishu/project/tools.ts). */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { defects } from '../feishu'
import type { FileHere } from '../feishu/project/attach'
import type { DefectTools, Written } from '../feishu/project/tools'
import type { DefectRef, Move, NewDefect } from '../feishu/project/protocol'
import type { Caller, Own } from './asks'

/** Of the pictures of one defect, what goes to another computer through the team server, in bytes. */
const MOST_BYTES = 12 * 1024 * 1024

function tools(): DefectTools {
  const found = defects()
  if (!found) throw new Error('缺陷这一块还没有准备好，过一会儿再试')
  return found
}

/** For an agent on another computer: what is in the files, as their places here are of no use there. */
async function brought(files: string[]): Promise<{ files: { name: string; data: string }[]; lacking: number }> {
  const got: { name: string; data: string }[] = []
  let size = 0
  for (const file of files) {
    const { size: bytes } = await stat(file)
    if (size + bytes > MOST_BYTES) continue
    size += bytes
    got.push({ name: path.basename(file), data: (await readFile(file)).toString('base64') })
  }
  return { files: got, lacking: files.length - got.length }
}

export const defectAsks = {
  'cli.defect.find': ({ typed }: { typed: string }) => tools().find(typed),
  'cli.defect.read': async ({ ref }: { ref: DefectRef }, { hostId }: Caller) => {
    const { files, ...read } = await tools().read(ref)
    return { ...read, ...(hostId === null ? { files, lacking: 0 } : await brought(files)) }
  },
  'cli.defect.moves': ({ ref }: { ref: DefectRef }) => tools().moves(ref),
  'cli.defect.asks': ({ ref, move }: { ref: DefectRef; move: Move }) => tools().asks(ref, move),
  'cli.defect.draft': (what: NewDefect) => tools().draft(what),
  'cli.defect.send': (written: Written) => tools().send(written),
  'cli.defect.attach': ({ ref, files, text }: { ref: DefectRef; files: FileHere[]; text?: string }) => tools().attach(ref, files, text)
} as unknown as Own
