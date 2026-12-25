/** What a press on the bots leads to. The server has them: a press asks it, and what is on screen is read anew when it has answered. */
import type { Act, Asked, Bot, Done, Look, OrcaBot, Place, Who } from '../../../feishu/bot/protocol'
import type { Answer } from '../../../protocol'
import type { Needs } from '../../shell/page'
import { unread, type Read } from '../../store'
import type { BotsState, JustDone } from './state'

/** Feishu is asked, and answers slowly now and then; and a session of this computer is shared first, which takes longer still. */
const [FEISHU_PATIENCE, SHARE_PATIENCE] = [100_000, 180_000]
const isLocal = (who?: Who) => Boolean(who && 'local' in who)

/** What a part of the screen asks for as it comes is not to change that screen while it is still being drawn: Preact may do both in one, and then the part stays away. */
const DRAWN = Promise.resolve()

export type BotActs = ReturnType<typeof createBotActs>
/** Where something is to be connected: a place that is there, or this person's own private chat, that may not be there yet. */
export type Where = { place: Pick<Place, 'id'> } | { own: true }

export function createBotActs({ get, set, ask, openLink, clock, tell, tellHere, panel, isShown, around }: Needs<BotsState>) {
  /** The newest question of each kind: an answer to an older one comes too late. */
  const newest: Record<string, number> = {}
  const isOpen = (id: string) => panel().beside.some((one) => one.page === 'feishu' && one.kind === 'bot' && one.id === id)

  // ----- reading -----

  /** `isNewest`: nothing was asked for anew meanwhile; only then it goes on screen. */
  async function latest<T>(what: string, question: () => Promise<Answer<T>>): Promise<{ answer: Answer<T>; isNewest: boolean }> {
    const nth = newest[what] = (newest[what] ?? 0) + 1
    const answer = await question()
    return { answer, isNewest: newest[what] === nth }
  }
  /** What was read before stays, also beside why there is nothing newer. */
  const after = <T>(before: Read<T>, answer: Answer<T>): Read<T> => (answer.ok ? { value: answer.value, reading: false, failure: null } : { ...before, reading: false, failure: answer })

  async function readAll(): Promise<void> {
    set(({ all }) => ({ all: { ...all, reading: true } }))
    const { answer, isNewest } = await latest('all', () => ask('feishu.bot.all'))
    if (isNewest) set(({ all, todo }) => ({ all: after(all, answer), todo: answer.ok ? { asking: answer.value.asking, wrong: answer.value.wrong, groups: answer.value.groups } : todo }))
  }
  async function readTodo(): Promise<void> {
    const { answer, isNewest } = await latest('todo', () => ask('feishu.bot.todo'))
    if (answer.ok && isNewest) set({ todo: answer.value })
  }
  /** @returns the bot, also when it is read once more already, as the server tells of each change: whoever pressed goes on with it */
  async function readOne(id: string): Promise<Bot | null> {
    set(({ open }) => ({ open: open?.id === id ? { id, bot: { ...open.bot, reading: true } } : { id, bot: { ...unread<Bot>(), reading: true } } }))
    const { answer, isNewest } = await latest('one', () => ask('feishu.bot.one', { id }))
    if (isNewest) set(({ open }) => (open?.id === id ? { open: { id, bot: after(open.bot, answer) } } : {}))
    return answer.ok ? answer.value : null
  }
  async function readChoices(): Promise<void> {
    set(({ choices }) => ({ choices: { ...choices, reading: true } }))
    const { answer, isNewest } = await latest('choices', () => ask('feishu.bot.choices'))
    if (isNewest) set(({ choices }) => ({ choices: after(choices, answer) }))
  }
  async function readOrcaBots(): Promise<void> {
    set(({ orcaBots }) => ({ orcaBots: { ...orcaBots, reading: true } }))
    const { answer, isNewest } = await latest('orcaBots', () => ask('feishu.bot.orcaBots'))
    if (isNewest) set(({ orcaBots }) => ({ orcaBots: after(orcaBots, answer) }))
  }
  async function readReach(key: string, who: Who): Promise<void> {
    const { answer, isNewest } = await latest('reach', () => ask('feishu.bot.reach', who))
    if (isNewest && answer.ok) set({ reach: { key, reads: answer.value.reads } })
  }
  async function readBeginIn(): Promise<void> {
    await DRAWN
    set(({ beginIn }) => ({ beginIn: { ...beginIn, reading: true } }))
    const { answer, isNewest } = await latest('beginIn', () => ask('feishu.bot.beginIn'))
    if (isNewest) set(({ beginIn }) => ({ beginIn: after(beginIn, answer) }))
  }
  async function readAsked(place: string): Promise<void> {
    await DRAWN
    set(({ asked }) => ({ asked: { place, read: { ...(asked?.place === place ? asked.read : unread<Asked[]>()), reading: true } } }))
    const { answer, isNewest } = await latest('asked', () => ask('feishu.bot.asked', { place }))
    if (isNewest) set(({ asked }) => (asked?.place === place ? { asked: { place, read: after(asked.read, answer) } } : {}))
  }
  /** What is on screen. */
  async function readAnew(): Promise<void> {
    const { open, asked, row } = get()
    const isBeside = open && isOpen(open.id)
    await Promise.all([isShown() ? readAll() : readTodo(), isBeside ? readOne(open.id) : null, isBeside && asked?.place === row ? readAsked(row) : null])
  }

  // ----- doing -----

  /**
   * One thing at a time under each name.
   * @param otherwise why it did not work, where that is said in its own place and not on top
   * @returns null: it was not done
   */
  async function press(name: string, act: Act, { otherwise, patience = FEISHU_PATIENCE }: { otherwise?: (why: string) => void; patience?: number } = {}): Promise<Done | null> {
    if (get().doing.includes(name)) return null
    set(({ doing }) => ({ doing: [...doing, name] }))
    const answer = await ask('feishu.bot.act', act, { timeoutMs: patience })
    set(({ doing }) => ({ doing: doing.filter((one) => one !== name) }))
    void readAnew()
    if (answer.ok) return answer.value
    if (otherwise) otherwise(answer.text)
    else tell(answer.kind === 'unsure' ? 'warn' : 'danger', answer.text)
    return null
  }
  const said = (justDone: JustDone | null) => set({ justDone })

  async function show(id: string): Promise<Bot | null> {
    around.openBeside({ page: 'feishu', kind: 'bot', id })
    set({ row: '', isFine: false, justDone: null })
    return readOne(id)
  }

  // ----- making one -----

  async function open(address: string): Promise<void> {
    if (!await openLink(address)) tellHere('warn', '没有打开。再按一次，或者复制链接，自己在浏览器里打开。')
  }
  /** Nothing is filled in first: the name is a proposal, and Feishu's page, behind the link that its page here shows, is where it can be changed. */
  async function make(): Promise<void> {
    const made = await press('new', { do: 'new' })
    if (made?.id) await show(made.id)
  }
  /** On Feishu's page, which lists the apps that they have. */
  async function pick(): Promise<void> {
    const picked = await press('new', { do: 'new', picks: true })
    if (picked?.id) await show(picked.id)
  }
  /** A Bot that this person has in Orca is to answer in Feishu: for that a bot is made there, which is called like it, and in their private chat it is the one who answers from the beginning. */
  async function makeFor({ id, name }: OrcaBot): Promise<void> {
    const made = await press('new', { do: 'new', name })
    if (!made?.id) return
    await press('tie own', { do: 'tie', own: made.id, who: { orcaBot: { id, name } } })
    await show(made.id)
  }
  /** Whether it was this person who agreed to it in Feishu. If not, they show it now who they are. */
  async function sayWhoPressed(id: string, isMe: boolean): Promise<void> {
    if (await press(`maker ${id}`, { do: 'maker', bot: id, isMe }) && !isMe) await signIn(id)
  }
  /** Another link for making it, or for allowing it what it lacks. */
  const askLink = (id: string) => press(`link ${id}`, { do: 'link', bot: id })
  /** `bot`: whose secret is replaced; without one, it becomes a new bot. @returns why not; '' when it is done */
  async function keepSecret(bot: string | null, appId: string, secret: string): Promise<string> {
    let why = ''
    const otherwise = (text: string) => { why = text }
    const done = await press('secret', bot ? { do: 'secret', bot, appId, secret } : { do: 'existing', appId, secret }, { otherwise })
    if (!done) return why || '正在核对，等一下'
    around.closeDialog()
    if (bot) tell('ok', '密钥换好了。')
    else if (done.id) void show(done.id)
    return ''
  }
  async function remove({ id, name }: Bot): Promise<void> {
    if (!await press(`remove ${id}`, { do: 'remove', bot: id })) return
    around.closeDialog()
    around.closeBeside()
    tell('ok', `${name} 删掉了。`)
  }
  async function change(id: string, part: Omit<Extract<Act, { do: 'change' }>, 'do' | 'bot'>, words = ''): Promise<void> {
    if (await press(`change ${id}`, { do: 'change', bot: id, ...part }) && words) said({ bot: id, words })
  }

  // ----- who answers -----

  /** @param words what it means, once it is so. @returns whether it is */
  async function tie(bot: string, where: Where, who: Who, words: string, { hands = false, asksFirst = false } = {}): Promise<boolean> {
    const isPlace = 'place' in where
    const act: Act = isPlace ? { do: 'tie', place: where.place.id, who, hands, asksFirst } : { do: 'tie', own: bot, who }
    const done = await press(`tie ${isPlace ? where.place.id : 'own'}`, act, { patience: isLocal(who) ? SHARE_PATIENCE : FEISHU_PATIENCE })
    if (!done) return false
    if (isLocal(who)) void readChoices()
    said({ bot, words, undo: done.undo })
    return true
  }
  /** A session that is opened from Feishu begins there from now on. Without `workspace`, where it says now: whoever goes on with that has chosen it. @returns whether it is kept */
  async function keepBeginIn(workspace = get().beginIn.value?.workspaceId): Promise<boolean> {
    if (!workspace || !await press('begin in', { do: 'beginIn', workspace })) return false
    set(({ beginIn }) => (beginIn.value ? { beginIn: { ...beginIn, value: { ...beginIn.value, workspaceId: workspace } } } : {}))
    return true
  }
  async function untie(bot: string, place: Place, words: string): Promise<void> {
    const done = await press(`tie ${place.id}`, { do: 'untie', place: place.id })
    if (done) said({ bot, words, undo: done.undo })
  }
  async function likeThis(bot: string, place: Place, count: number): Promise<void> {
    const done = await press(`look ${place.id}`, { do: 'likeThis', place: place.id })
    if (done) said({ bot, words: `这个机器人的 ${count} 个群都用这一套了，以后新拉进的也是。`, undo: done.undo })
  }
  async function takeBack(): Promise<void> {
    const undo = get().justDone?.undo
    if (undo && await press('undo', { do: 'undo', undo })) said(null)
  }
  const look = (place: Place, part: Partial<Look & { hands: boolean; asksFirst: boolean; strangers: boolean }>) => press(`look ${place.id}`, { do: 'look', place: place.id, ...part })

  // ----- what somebody asked -----

  /** `words`: what comes of it, for whoever said so. */
  async function decide(id: string, how: 'always' | 'once' | 'no', words: string, who?: Who): Promise<void> {
    if (await press(`ask ${id}`, { do: 'decide', ask: id, how, ...(who && { who }) }, { patience: isLocal(who) ? SHARE_PATIENCE : FEISHU_PATIENCE })) tell('ok', words)
  }
  /** Without `who`, to the same as before; with `isTied`, to whoever answers there by now. */
  async function again(id: string, { who, isTied }: { who?: Who; isTied?: true } = {}): Promise<void> {
    await press(`ask ${id}`, { do: 'again', ask: id, ...(who && { who }), ...(isTied && { isTied }) }, { patience: isLocal(who) ? SHARE_PATIENCE : FEISHU_PATIENCE })
  }
  async function later(id: string): Promise<void> {
    if (await press(`ask ${id}`, { do: 'later', ask: id })) tell('ok', '一上线就送，超过 2 小时会先问一声还要不要。')
  }
  const leave = (id: string) => press(`ask ${id}`, { do: 'leave', ask: id })
  const wrongDone = (id: string) => press(`ask ${id}`, { do: 'wrongDone', ask: id })
  /** @returns why not; '' when it stands there */
  async function answerBack(id: string, text: string): Promise<string> {
    let why = ''
    const done = await press(`ask ${id}`, { do: 'answerBack', ask: id, text }, { otherwise: (text2) => { why = text2 } })
    if (!done) return why || '正在发，等一下'
    around.closeDialog()
    tell('ok', '发过去了。')
    return ''
  }

  // ----- who this person is there -----

  function signIn(bot: string): Promise<Done | null> {
    set(({ declined }) => ({ declined: declined.filter((one) => one !== bot) }))
    return press('sign in', { do: 'signIn', bot })
  }
  function stopSignIn(bot: string): Promise<Done | null> {
    set(({ declined }) => ({ declined: [...declined, bot] }))
    return press('sign in', { do: 'stopSignIn' })
  }
  const tellAll = (isOn: boolean) => press('tells all', { do: 'tellsAll', isOn })
  /** For whoever is only known to the bots: who is signed in to 飞书项目 ends both there. */
  async function signOut(): Promise<void> {
    if (await press('sign in', { do: 'signOut' })) tell('ok', '退出了飞书。')
  }

  function hear(about: string | undefined): void {
    if (about === 'bots') void readAnew()
  }

  return {
    readAll, readTodo, readOne, readChoices, readOrcaBots, readReach, readBeginIn, keepBeginIn, readAsked, readAnew, hear, show, open, make, pick, makeFor, sayWhoPressed, askLink, keepSecret, remove, change, tie, untie, likeThis, takeBack, look, decide, again, later, leave, wrongDone, answerBack, signIn, stopSignIn, tellAll, signOut,
    /** Unfolds a row, and folds it away again. */
    toggleRow(id: string) {
      set(({ row }) => ({ row: row === id ? '' : id, isFine: false }))
      if (get().row) void readChoices() // sessions come and go while the page is open
    },
    toggleFine: () => set(({ isFine }) => ({ isFine: !isFine })),
    forgetDone: () => said(null),
    openDialog: (kind: BotDialog['kind'], about: object) => around.openPageDialog('feishu', kind, about),
    closeDialog: around.closeDialog, openSession: around.openSession, showPage: around.showPage,
    copied: (isDone: boolean, what: string) => (isDone ? tell('ok', `已复制${what}。`) : tellHere('warn', '没有复制上，再试一次。'))
  }
}

/** The dialogs of the bots, and what each is given. They look at the bot as it is now, not as it was when they opened. */
export type BotDialog =
  /** `hands`: somebody wants it to do something there, and is only to say so. `ask`: the question that goes to it right after. */
  | { kind: 'botTie'; about: { bot: string; place: string; choice: Choosing; hands?: true; ask?: string } }
  /** A new session is to answer in a private chat: `place`, or this person's own. `ask`: with this question, which waits. */
  | { kind: 'botBegin'; about: { bot: string; place: string | null; ask?: string } }
  | { kind: 'botSecret'; about: { isNew: boolean } }
  | { kind: 'botRemove'; about: object }
  | { kind: 'botAnswer'; about: { ask: string; who: string; question: string; said: string } }
/** Somebody chose this one, of all that there are: by its key; `orcaBot` for one of Orca's. */
export type Choosing = { session: string } | { orcaBot: string } | { isNew: true }
export const DIALOGS: BotDialog['kind'][] = ['botTie', 'botBegin', 'botSecret', 'botRemove', 'botAnswer']
