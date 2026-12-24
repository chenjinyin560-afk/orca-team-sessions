/**
 * What stands in the menu of each thing in the panel, as plain data made without a screen. It is made anew from what is
 * known whenever the menu is drawn: a menu that stays open while its list is read anew says what is true by then, and
 * there is none any more once what it was opened on is gone.
 */
import type { Colleague, Member } from '../../protocol'
import { NO_OUTPUT } from '../../protocol'
import type { App } from '../acts'
import { MAX_LENGTH } from '../logic/composer'
import { clearing, continuing, copying, offersFor, onlyOf, sharing, showing, showingElsewhere, STOP_SHARING, type Offer } from '../logic/offers'
import { isOnlyListed, isShared, sessionIdOf } from '../logic/records'
import { canManage, deedsFor, type Deed } from '../logic/settings'
import { whyNotOpened } from '../logic/what-is-listed'
import type { State } from '../store'
import type { Place } from './place'

/** Where a session's menu was asked for: in one of the two lists, or at the head of its page. Once it is gone from there, so is the menu. */
type Where = 'team' | 'mine' | 'page'
/** What a menu is about. A session, a member and a computer are named as the store knows them. */
export type About =
  | { kind: 'session'; key: string; where: Where }
  | { kind: 'member'; id: string }
  | { kind: 'computer'; place: string }
  /** The list on screen itself, and no row of it. */
  | { kind: 'list' }
  /** Any other place in the panel, where there is nothing but words that may be selected. */
  | { kind: 'panel' }
  /** Something that was said in the open session. `isCut`: the page has only its beginning. `code`: the block of code in it that was pointed at; `isEnd`: it ends where `text` does. */
  | { kind: 'words'; text: string; isCut?: boolean; code?: { text: string; isEnd: boolean } }
  /** A step of the agent there: what it ran, as a `Call` says it, and what came of it, or the beginning of that. */
  | { kind: 'step'; command?: string | null; output: string; isCut?: boolean }

/** The menu that is open. `selected`: the words that were selected where it was asked for; `link`: the address that was pointed at. */
export type OpenMenu = { about: About; place: Place; byKey: boolean; selected: string; link: string }

/**
 * One line of a menu. It either does something or has words to copy. `isPart`: they are not all that it speaks of, which
 * is said once they are copied. `why`: it cannot be used now, and this is why.
 * `goesTo`: where this person is after it, at the team's list or in the box to write in.
 */
export type Entry = { label: string; why?: string; danger?: true; goesTo?: 'list' | 'box' } & ({ act: () => void } | { copies: string; isPart?: boolean })
/** `label` says what the menu is about to whoever cannot see it. `groups` are drawn with a line between them. */
export type MenuShown = { label: string; groups: Entry[][] }

/** null: what it is about is not there, or there is nothing to do about it. */
export function menuOf(app: App, { about, selected, link }: Pick<OpenMenu, 'about' | 'selected' | 'link'>): MenuShown | null {
  const shown = shownFor(app, about, selected !== '')
  if (!shown) return null
  const groups = [group(link !== '' && { label: '复制链接', copies: link }), selected ? ofSelected(app, about, selected) : [], ...shown.groups].filter((one) => one.length > 0)
  return groups.length > 0 ? { ...shown, groups } : null
}

function shownFor(app: App, about: About, hasSelected: boolean): MenuShown | null {
  if (about.kind === 'session') return ofSession(app, about)
  if (about.kind === 'member') return ofMember(app, about.id)
  if (about.kind === 'computer') return ofComputer(app, about.place)
  if (about.kind === 'list') return ofList(app)
  if (about.kind === 'panel') return { label: '团队会话', groups: [] }
  if (app.state.open === null) return null
  return about.kind === 'step' ? ofStep(about) : ofWords(app, about, hasSelected)
}

/** Those of the entries that there are. */
const group = (...entries: (Entry | false | null | undefined)[]): Entry[] => entries.filter((entry) => Boolean(entry)) as Entry[]

/** So wide a name may be, counted in letters; a Chinese sign takes the room of two. With the words around it, that is two lines of a menu in the narrowest panel. */
const MOST_OF_NAME = 48
/** A name in an entry: of a very long one the beginning, so that the entry still ends with what it does. */
export function shortName(name: string): string {
  const signs = [...name]
  let width = 0
  const end = signs.findIndex((sign) => (width += sign > '\xff' ? 2 : 1) > MOST_OF_NAME)
  return end < 0 ? name : `${signs.slice(0, end).join('')}…`
}

/** An entry for what a button offers; `leadsOn`: to a dialog, where it is done with a press of its own. */
const offered = ({ name, act, going }: Offer, leadsOn = false): Entry => ({ label: leadsOn ? `${name}…` : name, act, ...(going && { why: going }) })

// ----- a session -----

const isThere = ({ open, team, mine }: State, key: string, where: Where): boolean => (
  where === 'page' ? open === key : where === 'mine' ? Boolean(mine.value?.keys.includes(key)) : [...team.value?.listed ?? [], ...team.value?.active ?? []].includes(key)
)

function ofSession(app: App, { key, where }: { key: string; where: Where }): MenuShown | null {
  const { state, acts } = app
  const rec = state.records[key]
  if (!rec || !isThere(state, key, where)) return null
  const { id, title, own, mine, owner, ownerId, ownerLeft, project, canOpen } = rec
  const { narrowing } = state
  const isOwn = mine && own !== null
  const copy = offered(copying(app, rec), true)
  const show = showing(app, rec)
  const [elsewhere, more] = [showingElsewhere(app, rec), continuing(app, rec)]
  const notOpened = isOnlyListed(rec) ? whyNotOpened(rec) : null
  return {
    label: title,
    groups: [
      group(
        canOpen && state.open !== key && { label: '打开', act: () => acts.openSession(key) },
        show && { ...offered(show), ...(notOpened && { why: notOpened.why }) },
        elsewhere && !notOpened && offered(elsewhere),
        more && offered(more),
        isOwn && offered(sharing(app, rec), true),
        canOpen ? copy : isOwn && !id && { ...copy, why: '还没共享。共享以后才能复制' }
      ),
      mine ? [] : group(
        // Who has left is no member any more, and cannot be chosen among them either.
        !ownerLeft && narrowing.ownerId !== ownerId && { ...offered(onlyOf(app, { id: ownerId, name: shortName(owner) })), goesTo: 'list' },
        project !== '' && narrowing.project !== project && { label: `只看 ${shortName(project)} 这个项目`, act: () => acts.listOnly({ project }), goesTo: 'list' }
      ),
      group({ label: '复制标题', copies: title }, (isOwn || isOnlyListed(rec)) && { label: '复制会话 ID', copies: sessionIdOf(rec) }),
      group(isOwn && isShared(rec) && { ...offered(sharing(app, rec)), label: `${STOP_SHARING}…`, danger: true, act: () => acts.openDialog({ kind: 'share', key, toStop: true }) })
    ]
  }
}

// ----- a member -----

/** For a list that tells of colleagues only: what is known of one says as well what an administrator can do about them. */
const asMember = ({ id, name, isAdmin = false, sessions, running }: Colleague): Member => ({ id, name, isAdmin, leftAt: null, sessions, working: running, lastActive: null, connected: 0 })

function ofMember(app: App, id: string): MenuShown | null {
  const { state, acts } = app
  const me = state.status.value?.me
  const colleague = state.people.find((one) => one.id === id)
  const member = state.settings.members.value?.find((one) => one.id === id) ?? (colleague && asMember(colleague))
  if (!member) return null
  /** To the dialog about this member, with that chosen in it; there it is done, or not. */
  const manage = (deed: Deed) => () => {
    if (!state.inSettings) {
      acts.closeDialog()
      acts.manageMembers()
    }
    acts.settings.manage(id)
    acts.settings.choose({ deed })
  }
  const deeds = me?.isAdmin && canManage(member, me.id) ? deedsFor(member) : []
  const entries = (isDanger: boolean) => deeds.filter(({ deed }) => (deed === 'remove') === isDanger)
    .map(({ deed, title }): Entry => ({ label: `${title}…`, act: manage(deed), ...(isDanger && { danger: true }) }))
  return {
    label: member.name,
    groups: [group(colleague && !member.leftAt && { ...offered(onlyOf(app, { id, name: shortName(member.name) })), goesTo: 'list' }), entries(false), entries(true)]
  }
}

// ----- a computer, a list -----

function ofComputer(app: App, place: string): MenuShown | null {
  const computer = app.state.computers.value?.find((one) => one.place === place)
  if (!computer) return null
  const { connect, disconnect, update } = offersFor(computer, app)
  return {
    label: computer.name,
    groups: [
      group(connect && offered(connect), update && offered(update)),
      group({ label: '复制电脑名', copies: computer.name }),
      group(disconnect && { ...offered(disconnect, true), danger: true })
    ]
  }
}

function ofList(app: App): MenuShown {
  const { inSettings, tab, narrowing } = app.state
  if (inSettings) return { label: '设置', groups: [] }
  // As a press on the tab that is on screen already does.
  return { label: '列表', groups: [group({ label: '刷新', act: () => app.acts.showTab(tab) }, tab === 'team' && Object.keys(narrowing).length > 0 && offered(clearing(app)))] }
}

// ----- what was said -----

function ofWords(app: App, { text, isCut = false, code }: Extract<About, { kind: 'words' }>, hasSelected: boolean): MenuShown {
  // A message that is nothing but a picture has no words.
  const words = text === '' ? [] : group({ label: '复制这段话', copies: text, isPart: isCut }, !hasSelected && quoting(app, text))
  return { label: '这段话', groups: [group(code && { label: '复制代码', copies: code.text, isPart: isCut && code.isEnd }), words] }
}

function ofStep({ command, output, isCut = false }: Extract<About, { kind: 'step' }>): MenuShown {
  // Pasted into a terminal, half a command may run and do something else.
  const run: Entry | false = command !== undefined && { label: '复制命令', copies: command ?? '', ...(command === null && { why: '这条命令太长，这里只有它的开头' }) }
  return { label: '这一步', groups: [group(run, output !== NO_OUTPUT && { label: '复制输出', copies: output, isPart: isCut })] }
}

/**
 * Of the words that are selected; `引用` is about these then, and not about all of what they stand in. Outside of a
 * session they can only be copied: the others lead away, and from a dialog that is what was chosen in it lost.
 */
function ofSelected(app: App, { kind }: About, selected: string): Entry[] {
  const copy: Entry = { label: '复制选中的文字', copies: selected }
  if (kind === 'list' || kind === 'panel') return [copy]
  return group(copy, quoting(app, selected), { label: '在团队里搜这几个字', act: () => app.acts.searchTeam(selected.replace(/\s+/g, ' ')), goesTo: 'list' })
}

/** Only where there is a box to write in: what the worker says about the open session decides that. */
function quoting({ state, acts }: App, text: string): Entry | false {
  const rec = state.open === null ? undefined : state.records[state.open]
  if (!rec?.id || !rec.composer || rec.composer.kind === 'none') return false
  const draft = withQuote(state.drafts[rec.id] ?? '', text)
  return { label: '引用到输入框', act: () => acts.typeDraft(draft), goesTo: 'box', ...(draft.length > MAX_LENGTH && { why: '太长了，输入框放不下。选中要引用的几句，再点右键' }) }
}

/** What is in the box, with `text` quoted under it as Markdown does, and an empty line to go on in. */
export function withQuote(draft: string, text: string): string {
  const quote = text.trim().split('\n').map((line) => `> ${line}`).join('\n')
  return `${draft.trim() ? `${draft.trimEnd()}\n\n` : ''}${quote}\n\n`
}
