/**
 * Where a press on a session leads, wherever in the panel that stands: into Orca itself, to its chat there. One of this person's own
 * Orca opens on this computer (src/session-opener.ts); a colleague's is on the left of Orca (src/orca-side), and all of them are put
 * there for that where they are not. What Orca cannot open from here opens in the panel, and why stands with it.
 */
import type { Answer, InChat } from '../protocol'
import { unsharedIn } from '../unshared'
import type { Asker } from './ask'
import type { Clock } from './clock'
import { handOver } from './hand-over'
import { hasWayInOrca } from './logic/offers'
import { movedTo } from './logic/own-keys'
import { fromServer, sessionIdOf, withRecords, type Rec } from './logic/records'
import { whyNotOpened } from './logic/what-is-listed'
import { saw } from './news'
import { pageIn } from './shell/pages'
import type { Notice, Store } from './store'

type Needs = {
  store: Store; asker: Asker; clock: Clock
  tell(tone: Notice['tone'], text: string): void
  /** In the panel, beside the list. `isToWrite`: with the cursor in its box. */
  openHere(key: string, isToWrite: boolean): void
  closeHere(): void
}

export function createInOrcaActs({ store, asker, clock, tell, openHere, closeHere }: Needs) {
  const { get, set } = store
  /** Counts the presses: only the last one still opens something here. */
  let newest = 0

  /** By its key, or by what the server calls it. */
  function recOf(asked: string): Rec | undefined {
    const { records } = get()
    return records[movedTo(records, asked) ?? asked] ?? Object.values(records).find(({ id }) => id === asked)
  }
  /** One that no list has told of yet, as after a press in 待办 or 知识, is asked for by what the server calls it. */
  async function readRec(asked: string): Promise<Rec | undefined> {
    if (asked.includes('/')) return undefined
    const answer = await asker.ask('session.get', { id: asked })
    if (!answer.ok || !answer.value) return undefined
    const read = fromServer(answer.value)
    set(({ records }) => ({ records: withRecords(records, [read]) }))
    return recOf(read.key)
  }

  /** Has Orca bring a session to the front: its row says so meanwhile, and why that did not work. `ask` once more: the keyboard follows into a terminal that Orca has only just made. */
  async function bringing<T>({ key }: Rec, ask: () => Promise<Answer<T>>, isAskedOnceMore: boolean): Promise<Answer<T>> {
    set(({ showing, notShown: { [key]: _, ...notShown } }) => ({ showing: [...showing, key], notShown }))
    const asked = ask()
    if (isAskedOnceMore) void handOver(clock, asked.then(({ ok }) => ok), ask)
    const answer = await asked
    set(({ showing, notShown }) => ({ showing: showing.filter((one) => one !== key), ...(!answer.ok && { notShown: { ...notShown, [key]: answer } }) }))
    return answer
  }

  /** A session of this person's: Orca opens it first if it is closed, in a chat, or in a terminal what it has no chat for. @returns whether it did */
  async function showInOrca(key: string): Promise<boolean> {
    const { records, showing, computers } = get()
    const rec = records[key]
    if (!rec?.mine || showing.includes(key)) return false
    // A colleague's that Orca is still on its way to would come over this one.
    if (showing.some((one) => !records[one]?.mine)) void asker.ask('orca-side.stay')
    set(({ inChats: { [key]: _, ...inChats } }) => ({ inChats }))
    const { own, workspaceId = null, agent, title } = rec
    // On another computer nobody knows for a while that it is open: asked again, Orca might open it a second time.
    const isHere = !own || unsharedIn(rec.ownId ?? '')?.hostId === null || own.hostId === computers.value?.find(({ place }) => place === 'local')?.hostId
    const answer = await bringing<InChat | null>(rec, () => (own ? asker.ask('session.show', { hostId: own.hostId, sessionId: own.id }) : asker.ask('session.openInOrca', { workspaceId, agent: agent.kind, sessionId: sessionIdOf(rec) })), isHere)
    if (!answer.ok) return false
    const found = answer.value
    if (!found) return true
    set(({ inChats }) => ({ inChats: { ...inChats, [key]: found } }))
    const { tab, inSettings, open } = get()
    const isInSight = open === key || (pageIn(get()) === 'sessions' && tab === 'mine' && !inSettings)
    if (!isInSight && found.said) tell('ok', `「${title}」：${found.said}。`)
    return true
  }

  async function showOnLeft(rec: Rec): Promise<boolean> {
    const answer = await bringing(rec, () => asker.ask('orca-side.open', { id: rec.id! }), false)
    if (answer.ok && answer.value) saw(store, rec.key)
    return answer.ok // also where another one is wanted by now, as from a second panel
  }

  /** Why a press on its row did nothing, where no way leads to it from here. */
  const sayNotOpened = (key: string, why: string) => set(({ notShown }) => ({ notShown: { ...notShown, [key]: { ok: false, kind: 'failed', text: why } } }))

  async function go(asked: string, isToWrite: boolean): Promise<void> {
    if (get().showing.includes(recOf(asked)?.key ?? '')) return // it is on its way
    const mine = ++newest
    const rec = recOf(asked) ?? await readRec(asked)
    if (mine !== newest) return
    if (!rec) return openHere(asked, isToWrite)
    const { key, canOpen } = rec
    const wasOpen = get().open
    const not = rec.mine ? whyNotOpened(rec) : null
    const isThere = !rec.mine ? await showOnLeft(rec) : hasWayInOrca(rec) && !not && await showInOrca(key)
    if (mine !== newest) return
    // What was opened in the panel meanwhile stays.
    if (isThere) return wasOpen !== null && get().open === wasOpen ? closeHere() : undefined
    if (canOpen) openHere(key, isToWrite)
    else if (!get().notShown[key]) sayNotOpened(key, not?.why ?? 'Orca 没有说它在哪里')
  }

  return {
    openSession: (key: string): void => void go(key, false),
    /** 接着聊: the same, and where it opens in the panel, the cursor is in its box. */
    talkIn: (key: string): void => void go(key, true)
  }
}
