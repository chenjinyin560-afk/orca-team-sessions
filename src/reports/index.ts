/**
 * What goes wrong in this plugin, told to the team's server, see host/reports/reports.mjs: the worker's side. Whatever the
 * worker writes into its log goes there, too, and what the panel says of itself.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { RELEASE } from '../../host/release.mjs'
import { CODES } from '../../host/reports/codes.mjs'
import { Reports, watchUncaught, type About } from '../../host/reports/reports.mjs'
import { agentVersions } from '../../host/reports/versions.mjs'
import { findTool } from '../feishu/project/tool'
import { askRuntime } from '../orca-runtime'
import { versionOfThis } from '../two-copies'
import { recordIn, textIn } from '../unknown'
import { reading } from '../worker/answers'
import { brokenIn } from './answers'
import type { Noted } from './protocol'

const LIMIT = 5_000

/** Also one that is there and too old to be used: then nothing of Feishu Project can be read, and this says why. */
async function meegleHere(): Promise<string> {
  const { tool, old } = await findTool()
  return tool ? tool.version : old ? `${old}（太旧，没有用）` : ''
}

async function versionsHere() {
  const [plugin, meegle, orca, agents] = await Promise.all([
    versionOfThis().catch(() => ''),
    meegleHere().catch(() => ''),
    askRuntime('status.get', undefined, LIMIT).then((status) => textIn(recordIn(status).appVersion), () => ''),
    agentVersions()
  ])
  return { program: RELEASE, ...(plugin && { plugin }), ...(orca && { orca }), tools: { ...agents, meegle } }
}

/** One for as long as the worker runs. `stop`: it ends, and what could not be told yet is kept until it runs again. */
export function reportsOfWorker(): { reports: Reports; stop(): void } {
  const reports = new Reports({ where: 'worker', place: 'local', file: path.join(homedir(), '.orca-team-sessions', 'reports-desktop.json'), versions: versionsHere })
  const unwatch = watchUncaught(reports, 'worker.uncaught')
  return {
    reports,
    stop() {
      unwatch()
      reports.stop()
    }
  }
}

type Handler = (input: unknown, context: unknown) => unknown
/** Of these nothing is noted: they are asked for by themselves. */
const BY_ITSELF = ['reports.note', 'cli.greet']

/**
 * The same Orca, only that what is written into its log is told as well (see `wentWrong` and `logged` for what goes along
 * beside the line), and each request of the panel is noted by its name, how long it took and whether it worked.
 */
export function toldBy(orca: OrcaWorkerApi, reports: Pick<Reports, 'line' | 'step' | 'note' | 'knows'>): OrcaWorkerApi {
  const log = (line: string, about?: About) => {
    orca.log(line)
    reports.line(line, about)
  }
  const answers = orca.panels.handle as (name: string, handler: Handler) => unknown
  const handle = (name: string, handler: Handler) => answers(name, BY_ITSELF.includes(name) ? handler : async (input, context) => {
    const began = Date.now()
    const answer = await handler(input, context)
    const broken = brokenIn(name, answer)
    reports.step(`worker.answer ${name}`, Date.now() - began, recordIn(answer).ok !== false)
    for (const { code, level, what, names } of broken) {
      reports.knows(names)
      reports.note({ code, level, text: what })
    }
    return answer
  })
  return Object.create(orca, { log: { value: log }, panels: { value: Object.create(orca.panels, { handle: { value: handle } }) } }) as OrcaWorkerApi
}

/**
 * What the panel says of itself. It is not asked whether this is the panel that is open (`reading`): one that is broken
 * cannot say so any more, and nothing is changed by it but a log. `log`: Orca's own, or it would be told twice.
 */
export function answerReports({ panels }: Pick<OrcaWorkerApi, 'panels'>, log: (line: string) => void, reports: Pick<Reports, 'note'>): void {
  panels.handle('reports.note', reading(({ code, level, text, stack = '', times = 1, at, ms, trail }: Noted) => {
    if (!Object.hasOwn(CODES, code)) return null
    log(`${CODES[code]}${times > 1 ? `（又 ${times} 次）` : ''}：${text}${ms === undefined ? '' : `（${ms} 毫秒）`}${stack && `\n${stack}`}`)
    reports.note({ where: 'panel', code, level, text, stack, times, at, ms, trail: trail ?? [] })
    return null
  }))
}
