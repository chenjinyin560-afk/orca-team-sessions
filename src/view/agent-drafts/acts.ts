/** What a press leads to with what agents wrote down: it is sent as it stands on screen, or not at all. */
import type { AgentDraft } from '../../cli/protocol'
import type { Piece } from '../../feishu/project/protocol'
import type { Answer, Change } from '../../protocol'
import type { Asker } from '../ask'
import { onceQuiet, paced, type Clock } from '../clock'
import type { Beside } from '../shell/page'
import type { Notice, Store } from '../store'
import { isOpen, wordsIn, type AgentDraftsState } from './state'

/** What the panel has open beside the lists when it shows one of them. */
export const DRAFT_PAGE = 'agent-draft'
/** What this person types is kept once they pause, so that it outlives the panel; and tried so often. */
const [SAVED_AFTER, TRIES] = [600, 5]
/** Where it could not be read what one would send, that is looked at again so often at most, when something is different. */
const LOOKED_AT_EVERY = 10_000

type Needs = {
  store: Store; asker: Asker; clock: Clock
  tell: (tone: Notice['tone'], text: string) => void
  openBeside: (beside: Beside, deeper?: boolean) => void
  closeBeside: () => void
}

export function createAgentDraftActs({ store, asker, clock, tell, openBeside, closeBeside }: Needs) {
  const get = () => store.get().agentDrafts
  const set = (change: Partial<AgentDraftsState> | ((now: AgentDraftsState) => Partial<AgentDraftsState>)) => store.set(({ agentDrafts }) => ({ agentDrafts: { ...agentDrafts, ...(typeof change === 'function' ? change(agentDrafts) : change) } }))
  /** What was typed and the worker does not have, by number: how often it is still to be tried. */
  const unsaved = new Map<number, number>()
  const saving = onceQuiet(clock, SAVED_AFTER, () => void save())

  function withoutTyped(...ids: number[]): void {
    for (const id of ids) unsaved.delete(id)
    set(({ typed }) => ({ typed: Object.fromEntries(Object.entries(typed).filter(([id]) => !ids.includes(Number(id)))) }))
  }

  /** What was pressed is asked for once, and what went wrong is said on top. */
  async function doing<T>(what: string, ask: () => Promise<Answer<T>>): Promise<T | undefined> {
    if (get().doing.includes(what)) return undefined
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const answer = await ask()
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (answer.ok) return answer.value
    tell(answer.kind === 'unsure' ? 'warn' : 'danger', answer.text)
    return undefined
  }

  async function save(): Promise<void> {
    for (const [id, tries] of [...unsaved]) {
      const typed = get().typed[id]
      unsaved.delete(id)
      if (!typed) continue
      const answer = await asker.ask('cli.drafts.type', { id, ...typed })
      // Its agent is just writing another one.
      if (!answer.ok && tries > 1 && !unsaved.has(id)) unsaved.set(id, tries - 1)
    }
    if (unsaved.size > 0) saving.ask()
  }

  async function read(): Promise<void> {
    const answer = await asker.ask('cli.drafts.list')
    if (!answer.ok) return
    const drafts = answer.value
    set({ drafts })
    for (const [key, { seal, text }] of Object.entries(get().typed)) {
      const id = Number(key)
      const now = drafts.find((one) => one.id === id)
      if (!now || !isOpen(now) || now.typedBefore === text) withoutTyped(id)
      // The worker has not heard of what was typed under the version before: it keeps that beside the new one.
      else if (now.seal !== seal) unsaved.set(id, TRIES)
    }
    if (unsaved.size > 0) saving.ask()
  }
  /** What could not be read may be there now: the net is back, or this person has signed in. */
  const lookAgain = paced(clock, LOOKED_AT_EVERY, () => {
    if (get().drafts.some(({ unread }) => unread !== undefined)) void read()
  })

  /** Where it is shown beside the lists, that goes with it. */
  function closeIfShown(id: number): void {
    const shown = store.get().beside.at(-1)
    if (shown?.kind === DRAFT_PAGE && shown.id === String(id)) closeBeside()
  }

  async function send(draft: AgentDraft, less = false): Promise<void> {
    const { id, seal } = draft
    const sent = await doing(`draft ${id}`, () => asker.ask('cli.drafts.send', { id, seal, text: wordsIn(get(), draft), less }))
    if (!sent) return void read()
    withoutTyped(id)
    set(({ drafts }) => ({ drafts: drafts.map((one) => (one.id === id ? sent : one)) }))
    if (sent.state !== 'sent') return // why stands where it was pressed
    tell('ok', `${sent.said ?? '发出去了'}。`)
    closeIfShown(id)
  }

  return {
    hear(change: Change): void {
      if (change.what === 'page' && change.page === 'cli') void read()
      else if (change.what === 'page' || change.what === 'status') lookAgain()
    },
    read, lookAgain,
    acts: {
      /** For what rests for a moment: see `parts/settled.ts`. */
      later: (ms: number, work: () => void) => clock.later(ms, work),
      /** What is in a file that would go along. */
      async readDraftFile({ id, seal }: AgentDraft, nth: number): Promise<{ type: string; data: string } | { why: string }> {
        let [data, type] = ['', '']
        for (let from: number | null = 0; from !== null;) {
          const answer: Answer<Piece> = await asker.ask('cli.drafts.file', { id, seal, nth, from })
          if (!answer.ok) return { why: answer.text }
          data += answer.value.data
          type = answer.value.type
          from = answer.value.next
        }
        return { type, data }
      },
      openAgentDraft: (id: number) => openBeside({ page: 'todo', kind: DRAFT_PAGE, id: String(id) }, store.get().beside.length > 0),
      /** Its words are on the computer that it was put on, and come when they are looked at. */
      async bringDraftWords({ id, seal }: AgentDraft): Promise<void> {
        await doing(`draft ${id}`, () => asker.ask('cli.drafts.bring', { id, seal }))
        await read()
      },
      typeInAgentDraft({ id, seal }: AgentDraft, text: string): void {
        set(({ typed }) => ({ typed: { ...typed, [id]: { seal, text } } }))
        unsaved.set(id, TRIES)
        saving.ask()
      },
      /** Which words it is to be: this person's own from before, or those that the agent has written since. */
      async chooseWords({ id, seal }: AgentDraft, text: string): Promise<void> {
        if (await doing(`draft ${id}`, () => asker.ask('cli.drafts.type', { id, seal, text, isChosen: true })) !== undefined) withoutTyped(id)
        await read()
      },
      sendAgentDraft: (draft: AgentDraft, less?: boolean) => void send(draft, less),
      async dropAgentDraft({ id, seal }: AgentDraft, why: string): Promise<void> {
        const isGone = await doing(`draft ${id}`, () => asker.ask('cli.drafts.drop', { id, seal, ...(why.trim() && { why }) })) !== undefined
        if (isGone) closeIfShown(id)
        await read()
      },
      /** They have looked whether it went out. */
      async settleAgentDraft({ id, seal }: AgentDraft, isSent: boolean): Promise<void> {
        const isSettled = await doing(`draft ${id}`, () => asker.ask('cli.drafts.settle', { id, seal, isSent })) !== undefined
        if (isSettled && isSent) closeIfShown(id)
        await read()
      },
      /** Where it could not be read what one would send: by itself that is tried whenever something is different. */
      checkAgentDrafts: () => void read(),
      async showAgentOf({ session }: AgentDraft): Promise<void> {
        const answer = session && await asker.ask('session.openInOrca', session)
        if (answer && !answer.ok) tell('warn', answer.text)
      },
      knowAgentDrafts: (ids: number[]) => void asker.ask('cli.drafts.known', { ids })
    }
  }
}
