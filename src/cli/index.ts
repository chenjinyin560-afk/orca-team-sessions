/**
 * The command `team` at the worker. An agent on this computer gets here by the door that is opened below; one on another
 * computer of this person's by the program there and the team server (`cli.ask`). What the command can do, host/cli/ says;
 * here is what it asks for, and what waits for this person because of it.
 */
import { writeCommand } from '../../host/cli/command.mjs'
import { openDoor } from '../../host/cli/door.mjs'
import { MAY_ASK, NEEDED } from '../../host/cli/index.mjs'
import type { NewDraft } from '../../host/cli/part.mjs'
import { ORCA, OrcaChats } from '../orca-chats'
import { changing, reading } from '../worker/answers'
import type { Telling, WorkerPage } from '../worker/pages'
import type { Parts } from '../worker/parts'
import { Asks, type Caller, type Own } from './asks'
import { defectAsks } from './defects'
import { AgentDrafts, type By } from './drafts'
import { callingSession, defectOf, type Calling } from './here'
import { orcaName } from './orca-name'
import { tellAgents } from './tell-agent'

let asks: Asks | null = null
let closing: Promise<() => void> | null = null

function begin(parts: Parts & Telling): void {
  const { orca, team, sessions } = parts
  const log = (line: string) => orca.log(line)
  const who = (calling: Calling | null) => `${team.status.me?.name ?? '你'}的 ${calling?.agent.name ?? 'AI'}`
  const by = async (caller: Caller): Promise<By> => {
    const calling = await callingSession(parts, sessions, caller)
    return { who: who(calling), agent: calling?.agent ?? null, sourceId: calling?.sourceId ?? null, hostId: caller.hostId, session: calling?.inOrca ?? null }
  }
  const telling = { orca, sessions, chats: new OrcaChats(ORCA, log), drafts: () => drafts }
  const own: Own = {
    ...defectAsks,
    'cli.here': async (_: never, caller: Caller) => {
      const calling = await callingSession(parts, sessions, caller)
      return {
        me: team.status.me, who: who(calling), isOrcaThere: true, defect: defectOf(parts, calling), news: await drafts.newsFor(await by(caller)),
        session: calling && { agent: calling.agent, id: calling.id, sourceId: calling.sourceId, hostId: calling.hostId, chat: calling.chat },
        can: [...now.there(new Set([...MAY_ASK, ...NEEDED]), caller), ...(team.status.blocks ?? []).map((name) => `block ${name}`)]
      }
    },
    'cli.heard': async ({ ids }: { ids: number[] }, caller: Caller) => drafts.heard(ids, await by(caller)),
    'cli.draft': async (what: NewDraft & { once?: string }, caller: Caller) => drafts.put(what, await by(caller)),
    'cli.drafts': (_: never, caller: Caller) => (caller.hostId === null ? drafts.shown() : drafts.far(caller.hostId)),
    'cli.takeBack': async ({ name }: { name: string }, caller: Caller) => drafts.takeBack(name, await by(caller))
  } as unknown as Own
  const now = asks = new Asks(own)
  const drafts: AgentDrafts = new AgentDrafts({
    orca, ask: (name, input) => now.anything(name, input), changed: () => parts.tell('drafts'), ended: (draft) => void tellAgents(telling, draft),
    askHost: (hostId, method, params) => team.ask(hostId, method, params),
    login: () => (team.status.me ? `${team.status.server} ${team.status.me.id}` : null)
  })
  team.whenLoginEnds(() => drafts.clear())

  orca.panels.handle('cli.drafts.list', reading(() => drafts.shown()))
  orca.panels.handle('cli.drafts.file', reading(({ id, ...which }) => drafts.piece(id, which)))
  orca.panels.handle('cli.drafts.send', changing(async ({ id, seal, text, less, effects }) => {
    await drafts.send(id, { seal, text, less, effects })
    return (await drafts.shown()).find((one) => one.id === id)!
  }))
  const quietly = <I>(work: (input: I) => Promise<unknown>) => changing(async (input: I) => {
    await work(input)
    return null
  })
  orca.panels.handle('cli.drafts.drop', quietly(({ id, seal, why }) => drafts.drop(id, { seal, why })))
  orca.panels.handle('cli.drafts.bring', quietly(({ id, seal }) => drafts.bring(id, { seal })))
  orca.panels.handle('cli.drafts.type', quietly(({ id, seal, text, isChosen }) => drafts.type(id, { seal, text, isChosen })))
  orca.panels.handle('cli.drafts.settle', quietly(({ id, seal, isSent, where, isAll }) => drafts.settle(id, { seal, isSent, where, isAll })))
  orca.panels.handle('cli.drafts.known', quietly(({ ids }) => drafts.known(ids)))

  const send = ({ name, input, from }: { name: string; input: object; from: Caller['from'] }) => now.forCommand(name, input, { from, hostId: null })
  const notReady = (error: Error) => log(`给 AI 用的命令 team 没有准备好：${error.message}`)
  closing = openDoor({ send, place: 'local', log })
  closing.catch(notReady)
  writeCommand().catch(notReady)
}

/** What the server is told by an Orca that is not the one that was asked for: it asks the next one then. */
const OTHER = 'other_orca'

export const cli: WorkerPage = {
  name: 'cli',
  answer: begin,
  calls: {
    /** From a computer of this person's that has no Orca of its own: the server says which. `orca`: the one that it is to be, see orca-name.ts. */
    'cli.ask': async ({ name, input, from, hostId, orca }, parts) => {
      if (orca && orca !== await orcaName(parts.orca)) throw new Error(OTHER)
      return asks!.forCommand(String(name), input ?? {}, { from: from as Caller['from'], hostId: String(hostId) })
    }
  },
  stop() {
    void closing?.then((close) => close(), () => {})
  }
}
