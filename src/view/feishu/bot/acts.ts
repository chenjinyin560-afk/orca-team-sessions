/** What a press on the bots leads to. The server has them: a press asks it, and what is on screen is read anew when it has answered. */
import type { Act, Asked, Bot, Chat, Done, InGroup, Place, Who } from '../../../feishu/bot/protocol'
import type { Answer } from '../../../protocol'
import type { Needs } from '../../shell/page'
import { notSo } from '../../still-so'
import { unread, withLast, type Read } from '../../store'
import type { BotsState, JustDone } from './state'

/** Feishu is asked, and answers slowly now and then. */
const FEISHU_PATIENCE = 100_000
const isLocal = (who?: Who) => Boolean(who && 'local' in who)

/** These give or take what others may do, or delete. */
const RIGHTS: Act['do'][] = ['look', 'likeThis', 'tie', 'untie', 'bind', 'unbind', 'remove']

/** What a part of the screen asks for as it comes is not to change that screen while it is still being drawn: Preact may do both in one, and then the part stays away. */
const DRAWN = Promise.resolve()

export type BotActs = ReturnType<typeof createBotActs>
/** What can be open beside the lists: what was said in a chat with a bot, a bot, and what holds in one group or for one person. */
export const KINDS = { chat: 'chat', bot: 'bot', place: 'botPlace' } as const

export function createBotActs({ get, set, ask, askWithLast, openLink, clock, tell, tellHere, panel, isShown, around }: Needs<BotsState>) {
  /** The newest question of each kind: an answer to an older one comes too late. */
  const newest: Record<string, number> = {}
  /** What of the bots is open beside the lists. */
  const isOpen = (kind: string, id: string) => panel().beside.some((one) => one.page === 'feishu' && one.kind === kind && one.id === id)
  const openBeside = (kind: string, id: string) => around.openBeside({ page: 'feishu', kind, id })
  const botOf = (place: string) => get().all.value?.chats?.find(({ id }) => id === place)?.bot

  // ----- reading -----

  /** `isNewest`: nothing was asked for anew meanwhile; only then it goes on screen, and so does what was read the last time (`show`). */
  async function latest<T>(what: string, question: (show: (last: () => void) => void) => Promise<Answer<T>>): Promise<{ answer: Answer<T>; isNewest: boolean }> {
    const nth = newest[what] = (newest[what] ?? 0) + 1
    const answer = await question((last) => { if (newest[what] === nth) last() })
    return { answer, isNewest: newest[what] === nth }
  }
  /** What was read before stays, also beside why there is nothing newer. */
  const after = <T>(before: Read<T>, answer: Answer<T>): Read<T> => (answer.ok ? { value: answer.value, reading: false, failure: null } : { ...before, reading: false, failure: answer })

  async function readAll(): Promise<void> {
    set(({ all }) => ({ all: { ...all, reading: true } }))
    const { answer, isNewest } = await latest('all', (show) => askWithLast('feishu.bot.all', undefined, (last) => show(() => set(({ all }) => ({ all: withLast(all, last) })))))
    if (isNewest) set(({ all, todo }) => ({ all: after(all, answer), todo: answer.ok ? { groups: answer.value.groups } : todo }))
  }
  async function readTodo(): Promise<void> {
    const { answer, isNewest } = await latest('todo', () => ask('feishu.bot.todo'))
    if (answer.ok && isNewest) set({ todo: answer.value })
  }
  /** @param opens the page that this person has just opened, or wants to have anew: of the bot, or of a place of it @returns the bot, also when it is read once more already, as the server tells of each change: whoever pressed goes on with it */
  async function readOne(id: string, opens?: string): Promise<Bot | null> {
    set(({ open }) => ({ open: open?.id === id ? { id, bot: { ...open.bot, reading: true } } : { id, bot: { ...unread<Bot>(), reading: true } } }))
    const { answer, isNewest } = await latest('one', (show) => askWithLast('feishu.bot.one', { id, ...(opens && { opens }) }, (last) => show(() => set(({ open }) => (open?.id === id ? { open: { id, bot: withLast(open.bot, last) } } : {})))))
    if (isNewest) set(({ open }) => (open?.id === id ? { open: { id, bot: after(open.bot, answer) } } : {}))
    return answer.ok ? answer.value : null
  }
  async function readChoices(): Promise<void> {
    await DRAWN
    set(({ choices }) => ({ choices: { ...choices, reading: true } }))
    const { answer, isNewest } = await latest('choices', (show) => askWithLast('feishu.bot.choices', undefined, (last) => show(() => set(({ choices }) => ({ choices: withLast(choices, last) })))))
    if (isNewest) set(({ choices }) => ({ choices: after(choices, answer) }))
  }
  async function readReach(key: string, who: Who): Promise<void> {
    const { answer, isNewest } = await latest('reach', () => ask('feishu.bot.reach', who))
    if (isNewest && answer.ok) set({ reach: { key, reads: answer.value.reads } })
  }
  async function readBeginIn(): Promise<void> {
    await DRAWN
    set(({ beginIn }) => ({ beginIn: { ...beginIn, reading: true } }))
    const { answer, isNewest } = await latest('beginIn', (show) => askWithLast('feishu.bot.beginIn', undefined, (last) => show(() => set(({ beginIn }) => ({ beginIn: withLast(beginIn, last) })))))
    if (isNewest) set(({ beginIn }) => ({ beginIn: after(beginIn, answer) }))
  }
  async function readPeople(place: string): Promise<void> {
    await DRAWN
    set(({ people }) => ({ people: { place, read: { ...(people?.place === place ? people.read : unread<InGroup[]>()), reading: true } } }))
    const { answer, isNewest } = await latest('people', (show) => askWithLast('feishu.bot.people', { place }, (last) => show(() => set(({ people }) => (people?.place === place ? { people: { place, read: withLast(people.read, last) } } : {})))))
    if (isNewest) set(({ people }) => (people?.place === place ? { people: { place, read: after(people.read, answer) } } : {}))
  }
  async function readAsked(place: string): Promise<void> {
    await DRAWN
    set(({ asked }) => ({ asked: { place, read: { ...(asked?.place === place ? asked.read : unread<Asked[]>()), reading: true } } }))
    const { answer, isNewest } = await latest('asked', (show) => askWithLast('feishu.bot.asked', { place }, (last) => show(() => set(({ asked }) => (asked?.place === place ? { asked: { place, read: withLast(asked.read, last) } } : {})))))
    if (isNewest) set(({ asked }) => (asked?.place === place ? { asked: { place, read: after(asked.read, answer) } } : {}))
  }
  /** What is on screen. */
  async function readAnew({ isAsked = false } = {}): Promise<void> {
    const { open, asked } = get()
    const beside = open && (isOpen(KINDS.bot, open.id) ? open.id : panel().beside.find(({ kind, id }) => kind === KINDS.place && botOf(id) === open.id)?.id)
    await Promise.all([isShown() ? readAll() : readTodo(), beside ? readOne(open.id, isAsked ? beside : undefined) : null, asked && isOpen(KINDS.chat, asked.place) ? readAsked(asked.place) : null])
  }
  /** Asked for by hand: also which sessions there are, once somebody has looked at that. */
  const readList = () => Promise.all([readAnew({ isAsked: true }), get().choices.value ? readChoices() : null])

  // ----- doing -----

  /** Who answers where, for whom, and which bots there are: what stands there of that can be of the last time, and then it is read first. */
  const notAsSeen = () => notSo(() => {
    const { all, open, people } = get()
    const placeOf = ({ id, answerer, canAct, actAll, follows }: Place) => [id, answerer?.key, canAct, actAll, follows]
    const { groups = [], people: alone = [], bound } = open?.bot.value ?? {}
    return {
      isLast: Boolean(all.isLast || open?.bot.isLast || people?.read.isLast),
      what: [all.value?.bots.map((bot) => [bot.id, bot.bound?.key]), bound?.key, [...groups, ...alone].map(placeOf), people?.read.value]
    }
  }, () => {
    const { all, open, people } = get()
    return Promise.all([all.isLast && readAll(), open?.bot.isLast && readOne(open.id), people?.read.isLast && readPeople(people.place)])
  })

  /**
   * One thing at a time under each name.
   * @param otherwise why it did not work, where that is said in its own place and not on top
   * @returns null: it was not done
   */
  async function press(name: string, act: Act, { otherwise, patience = FEISHU_PATIENCE }: { otherwise?: (why: string) => void; patience?: number } = {}): Promise<Done | null> {
    if (get().doing.includes(name)) return null
    set(({ doing }) => ({ doing: [...doing, name] }))
    const answer = (RIGHTS.includes(act.do) ? await notAsSeen() : null) ?? await ask('feishu.bot.act', act, { timeoutMs: patience })
    set(({ doing }) => ({ doing: doing.filter((one) => one !== name) }))
    void readAnew()
    if (answer.ok) return answer.value
    if (otherwise) otherwise(answer.text)
    else tell(answer.kind === 'unsure' ? 'warn' : 'danger', answer.text)
    return null
  }
  const said = (justDone: JustDone | null) => set({ justDone })

  async function show(id: string): Promise<Bot | null> {
    openBeside(KINDS.bot, id)
    set({ justDone: null })
    return readOne(id, id)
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
  /** Whether it was this person who agreed to it in Feishu. If not, they show it now who they are. */
  async function sayWhoPressed(id: string, isMe: boolean): Promise<void> {
    if (await press(`maker ${id}`, { do: 'maker', bot: id, isMe }) && !isMe) await signIn(id)
  }
  /** The bot takes somebody else for this person: that ends, and they show it who they are. */
  async function notMe(id: string): Promise<void> {
    if (await press(`not me ${id}`, { do: 'notMe', bot: id })) await signIn(id)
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

  /** In one place, whoever answers for the bot elsewhere. @param words what it means, once it is so */
  async function tie(bot: string, { id, kind }: Pick<Place, 'id' | 'kind'>, who: Who, words: string): Promise<void> {
    // Nothing keeps a session that is only begun from doing more than answering: in a group that is said with it.
    const hands = kind === 'group' && 'session' in who && who.session === 'new'
    const done = await press(`tie ${id}`, { do: 'tie', place: id, who, hands })
    if (!done) return
    if (isLocal(who)) void readChoices()
    said({ bot, words, undo: done.undo })
  }
  /** A session that is opened from Feishu begins there from now on. @returns whether it is kept */
  async function keepBeginIn(workspace: string): Promise<boolean> {
    if (!await press('begin in', { do: 'beginIn', workspace })) return false
    set(({ beginIn }) => (beginIn.value ? { beginIn: { ...beginIn, value: { ...beginIn.value, workspaceId: workspace } } } : {}))
    return true
  }
  /** In every group and private chat with the bot where nobody else was chosen. */
  async function bind(bot: string, who: Who, words: string): Promise<void> {
    const done = await press(`bind ${bot}`, { do: 'bind', bot, who }, { patience: FEISHU_PATIENCE })
    if (done) said({ bot, words, undo: done.undo })
  }
  async function unbind(bot: string, words: string): Promise<void> {
    const done = await press(`bind ${bot}`, { do: 'unbind', bot })
    if (done) said({ bot, words, undo: done.undo })
  }
  async function untie(bot: string, place: Pick<Place, 'id'>, words: string): Promise<void> {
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
  const look = (place: Pick<Place, 'id'>, part: Omit<Extract<Act, { do: 'look' }>, 'do' | 'place'>) => press(`look ${place.id}`, { do: 'look', place: place.id, ...part })

  /** This one can have it do something there from now on, or not any more. Whom else they name is read again: they may have changed that on another computer. */
  async function name(place: Pick<Place, 'id'>, { openId, name: called }: Pick<InGroup, 'openId' | 'name'>, isNamed: boolean): Promise<void> {
    await look(place, { actor: { openId, name: called, isNamed } })
    await readPeople(place.id)
  }

  // ----- what somebody asked -----

  /** To whoever answers there by now. */
  async function again(id: string): Promise<void> {
    await press(`ask ${id}`, { do: 'again', ask: id, isTied: true })
  }
  /** This person has it before their eyes. Quietly: whether that is kept changes nothing for them now. */
  async function seen({ id, unseen }: Chat, until: number): Promise<void> {
    if (unseen === 0 || get().doing.includes(`seen ${id}`)) return
    await press(`seen ${id}`, { do: 'seen', place: id, until }, { otherwise() {} })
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
  /** For whoever is only known to the bots: who is signed in to 飞书项目 ends both there. */
  async function signOut(): Promise<void> {
    if (await press('sign in', { do: 'signOut' })) tell('ok', '退出了飞书。')
  }

  function hear(about: string | undefined): void {
    if (about === 'bots') void readAnew()
  }

  return {
    readAll, readList, readTodo, readOne, readChoices, readReach, readBeginIn, keepBeginIn, readPeople, readAsked, hear, show, open, make, pick, sayWhoPressed, notMe, askLink, keepSecret, remove, change, tie, bind, unbind, untie, likeThis, takeBack, look, name, again, seen, signIn, stopSignIn, signOut,
    seek: (sought: string) => set({ sought }),
    showChat: (id: string) => openBeside(KINDS.chat, id),
    showPlace: (id: string) => openBeside(KINDS.place, id),
    forgetDone: () => said(null),
    openDialog: (kind: BotDialog['kind'], about: object) => around.openPageDialog('feishu', kind, about),
    closeDialog: around.closeDialog, openSession: around.openSession, showPage: around.showPage,
    copied: (isDone: boolean, what: string) => (isDone ? tell('ok', `已复制${what}。`) : tellHere('warn', '没有复制上，再试一次。'))
  }
}

/** The dialogs of the bots, and what each is given. They look at the bot as it is now, not as it was when they opened. */
export type BotDialog =
  | { kind: 'botSecret'; about: { isNew: boolean } }
  | { kind: 'botRemove'; about: object }
  /** How the answers look in one place. */
  | { kind: 'botLook'; about: { place: string } }
export const DIALOGS: BotDialog['kind'][] = ['botSecret', 'botRemove', 'botLook']
