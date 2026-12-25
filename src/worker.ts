/** The plugin's background program: answers the panel, and does what the team server asks of this Orca. */
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../host/reports/why.mjs'
import { sourceOf } from './agents'
import { knownHere } from './cli/asks'
import { Computers } from './computers'
import { GoesAlong } from './goes-along'
import { answerHands, HandToSession } from './hands/hands'
import { LastRead } from './last-read'
import { elsewhere } from './elsewhere'
import { OlderSessions } from './older-sessions'
import { ORCA, OrcaChats } from './orca-chats'
import { OrcaQueue } from './orca-queue'
import { OrcaSessions } from './orca-sessions'
import { OrcaFailures } from './orca-failures'
import { OrcaWord } from './orca-word'
import { QueueKeeper } from './queue-keeper'
import { answerReports, reportsOfWorker, toldBy } from './reports'
import { SessionOpener } from './session-opener'
import { showsPanel } from './show-panel'
import { Team } from './team'
import { answerOwnComputers } from './own-computers'
import { answerCopies } from './two-copies'
import { WaitingInOrca } from './waiting-in-orca'
import { answerComputers } from './worker/computer-requests'
import { forgetDrafts } from './worker/drafts'
import { answerJobs } from './worker/job-requests'
import { Jobs } from './worker/jobs'
import { answerOpening } from './worker/opening'
import { answerPages, pagesAreBack, stopPages } from './worker/pages'
import type { Parts } from './worker/parts'
import { fatesInOwn } from './worker/own-words'
import { answerQueues } from './worker/queue-requests'
import { answerServer } from './worker/server-calls'
import { answerSessions } from './worker/session-requests'
import { answerTeam } from './worker/team-requests'
import { settlesUnsure } from './worker/unsure'
import { WaitingMessages } from './worker/waiting'
import { workOf } from './worker/work'

let team: Team | null = null
let jobs: Jobs | null = null
let word: OrcaWord | null = null
let last: LastRead | null = null
let stopReports = () => {}
let stopQueues = () => {}

export default function activate(given: OrcaWorkerApi): void {
  /** Whether somebody is signed in here has been read. */
  let isRead: Promise<void> = Promise.resolve()
  const { reports, stop } = reportsOfWorker()
  stopReports = stop
  const told = toldBy(given, reports)
  const lastRead = last = new LastRead(told, async () => {
    const { me, server } = here.status
    return me && { id: `${server} ${me.id}` }
  })
  const orca = knownHere(lastRead.listening(), () => isRead)
  const log = orca.log
  const chats = new OrcaChats(ORCA, log)
  const here = team = new Team(orca, (call) => answerServer(parts, call), chats, reports)
  const orcaSessions = new OrcaSessions(orca, (another) => {
    if (another) here.hasAnother(another)
    here.tell({ what: 'agents' })
    void word?.pass()
  })
  word = new OrcaWord(orcaSessions, here, new OrcaFailures({ orca, sessions: orcaSessions, chats, ask: ORCA.askRuntime }, () => void word?.pass()))
  const opener = new SessionOpener(orca, orcaSessions)
  const computers = new Computers(orca, here, orcaSessions, opener)
  const waiting = new WaitingMessages(orca, here, (...one) => going.cameBack(...one), (own, ids) => fatesInOwn(here, queues, own, ids))
  const going = jobs = new Jobs(orca, workOf(here, computers, waiting), () => {
    here.tell({ what: 'jobs' })
    void settle()
  })
  const queues = new QueueKeeper({
    team: here, reach: { reached: () => computers.reached(), ask: (...asked) => here.ask(...asked) }, chats, queue: new OrcaQueue(ORCA.askRuntime),
    isOutside: async (sourceId) => {
      const { agent, id: sessionId } = sourceOf(sourceId)
      return await elsewhere({ agent: agent.kind, sessionId }, true) !== null
    }, log
  })
  here.whenLoginEnds(() => lastRead.forget())
  here.whenLoginEnds(() => going.clear())
  here.whenLoginEnds(() => forgetDrafts(orca))
  here.whenLoginEnds(() => waiting.clear())
  here.whenLoginEnds(async () => queues.stop())
  const goesAlong = new GoesAlong({ orca, team: here })
  const settle = settlesUnsure(here, going)
  here.onNews({
    connected() {
      queues.tellAgain()
      void waiting.askAll()
      pagesAreBack()
      void settle()
    },
    said: (sessionId) => void settle(sessionId),
    waited(said) {
      waiting.hear(said)
      going.heardOf(said.id, said)
    },
    rewound: (...how) => void goesAlong.rewound(...how),
    takeOutLeft: (left) => queues.takeOutLeft(left)
  })
  stopQueues = () => {
    queues.stop()
    waiting.stop()
  }
  const hands = new HandToSession({ orca, team: here, computers, opener, sessions: orcaSessions, chats }, () => here.tell({ what: 'page', page: 'session-circle', about: 'hands' }))
  here.whenLoginEnds(() => hands.clear())
  const parts: Parts = { orca, team: here, computers, older: new OlderSessions(here, orcaSessions, computers), opener, jobs: going, queues, hands, sessions: orcaSessions, waitingInOrca: new WaitingInOrca(orca, here, orcaSessions, computers), last: lastRead }
  answerReports(orca, given.log, reports)
  answerTeam(parts)
  answerComputers(parts)
  answerOwnComputers(parts)
  answerCopies(parts)
  answerSessions(parts)
  answerJobs(parts)
  answerOpening(parts)
  answerPages(parts)
  answerQueues(parts)
  answerHands(parts)
  showsPanel(orca)
  isRead = here.start().catch((error: Error) => wentWrong(orca.log, '读取登录信息失败', error))
}

export function deactivate(): void {
  void last?.save()
  jobs?.close()
  word?.stop()
  stopPages()
  team?.stop()
  stopQueues()
  stopReports()
}
