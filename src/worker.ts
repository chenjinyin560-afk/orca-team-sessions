/** The plugin's background program: answers the panel, and does what the team server asks of this Orca. */
import type { OrcaWorkerApi } from 'orca/worker'
import { Computers } from './computers'
import { ORCA, OrcaChats } from './orca-chats'
import { OrcaSessions } from './orca-sessions'
import { SessionOpener } from './session-opener'
import { Team } from './team'
import { answerComputers } from './worker/computer-requests'
import { answerJobs } from './worker/job-requests'
import { Jobs } from './worker/jobs'
import { answerOpening } from './worker/opening'
import type { Parts } from './worker/parts'
import { answerServer } from './worker/server-calls'
import { answerSessions } from './worker/session-requests'
import { answerTeam } from './worker/team-requests'
import { workOf } from './worker/work'

let team: Team | null = null

export default function activate(orca: OrcaWorkerApi): void {
  const here = team = new Team(orca, (call) => answerServer(parts, call), new OrcaChats(ORCA, (line) => orca.log(line)))
  const orcaSessions = new OrcaSessions(orca, () => here.tell({ what: 'agents' }))
  const opener = new SessionOpener(orca, orcaSessions)
  const computers = new Computers(orca, here, orcaSessions, opener)
  const jobs = new Jobs(orca, workOf(here, computers), () => here.tell({ what: 'jobs' }))
  here.whenLoginEnds(() => jobs.clear())
  const parts: Parts = { orca, team: here, computers, opener, jobs }
  answerTeam(parts)
  answerComputers(parts)
  answerSessions(parts)
  answerJobs(parts)
  answerOpening(parts)
  here.start().catch((error: Error) => orca.log(`读取登录信息失败：${error.message}`))
}

export function deactivate(): void {
  team?.stop()
}
