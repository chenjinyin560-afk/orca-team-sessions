/**
 * Which of the worker's answers to the panel say that something is broken. Whoever asked reads the reason on their screen, and
 * nobody else knows of it: so they are told of here, by the name of the request. An answer that only says no is none of
 * them, nor is one from while the server is away, which is told of by itself.
 */
import type { About } from '../../host/reports/reports.mjs'
import type { Failure, Trouble } from '../protocol'
import type { InstalledNow, OnComputer } from '../skills/protocol'
import { listIn, recordIn } from '../unknown'
import type { Code } from './protocol'

/** Nothing is broken then. */
export const NO_NEWS: Trouble[] = ['not_joined', 'signed_out', 'unreachable', 'offline', 'refused', 'old_server', 'tool_signed_out', 'no_defect', 'password']
/** What is wrong with the tool of Feishu Project itself, not with what was asked of it. */
const OF_THE_TOOL: Trouble[] = ['no_tool', 'odd_answer', 'not_open']
/** Each of these answers for every computer by itself how it went there. */
const INSTALLS = ['skills.install', 'skills.update', 'skills.rearrange', 'skills.remove', 'skills.putBackOwn', 'skills.putBack', 'skills.installServer', 'skills.updateServer', 'skills.removeServer']

const codeOf = (name: string, kind?: Trouble): Code => {
  if (name.startsWith('feishu.project.')) return kind && OF_THE_TOOL.includes(kind) ? 'feishu.tool' : 'feishu.read'
  if (!INSTALLS.includes(name)) return 'worker.answer'
  return name.endsWith('Server') ? 'mcp.install' : 'skills.install'
}
/** What is known of it, each by its name, so that one can look for it. */
const fields = (all: Record<string, unknown>) => Object.entries(all).filter(([, value]) => value !== undefined && value !== '').map(([name, value]) => `${name}=${value}`).join('；')

export type Broken = Required<Pick<About, 'code' | 'level'>> & { what: string; /** Names that stand in it, as people gave them. */ names: string[] }

function failed(name: string, { kind, text, detail }: Failure): Broken[] {
  if (NO_NEWS.includes(kind)) return []
  return [{ code: codeOf(name, kind), level: 'error', what: fields({ ask: name, kind, ...(detail ? Object.fromEntries(detail.lines) : { why: text }) }), names: [] }]
}

/** Of one computer; `tried`: it was put there or not, and does not work. Of what a server printed itself, nothing is told. */
function failedThere(ask: string, one: OnComputer | InstalledNow): Broken[] {
  const tried = 'tried' in one && one.tried && !['works', 'checked', 'login'].includes(one.tried.kind) ? one.tried : null
  if (!one.text && !tried) return []
  const program = tried?.kind === 'missing' && /^[\w.-]{1,20}$/.test(tried.program) ? tried.program : undefined
  return [{
    code: codeOf(ask), level: 'error', names: [one.name, 'computer' in one ? one.computer : ''],
    what: fields({ ask, place: one.place.split(':')[0], tried: tried?.kind, program, why: one.text ?? undefined })
  }]
}

/** @param answer what the panel gets */
export function brokenIn(name: string, answer: unknown): Broken[] {
  const { ok, value } = recordIn(answer)
  if (ok === false) return failed(name, answer as Failure)
  return INSTALLS.includes(name) ? listIn(value).flatMap((one) => failedThere(name, one as OnComputer | InstalledNow)) : []
}
