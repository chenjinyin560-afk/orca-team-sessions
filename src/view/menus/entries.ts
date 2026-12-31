/**
 * What stands in the menu of each thing in the panel, as plain data made without a screen. It is made anew from what is
 * known whenever the menu is drawn: a menu that stays open while its list is read anew says what is true by then, and
 * there is none any more once what it was opened on is gone.
 */
import { NO_OUTPUT } from '../../protocol'
import type { App } from '../acts'
import { canBeNamed, startNaming } from '../computers/name'
import { draftIn, MAX_LENGTH } from '../logic/composer'
import { clearing, offersFor, sharing, showing, STOP_SHARING, takingOver, talking, whereElse, type Offer } from '../logic/offers'
import { keysOn, listedOf } from '../logic/own-computers'
import { isShared, readAs, sessionIdOf, titleOf } from '../logic/records'
import { canChange } from '../settings/state'
import { deedsFor, isAskedFirst, type Deed } from '../settings/words'
import { whyNotOpened } from '../logic/what-is-listed'
import type { PageId } from '../shell/page'
import { pageIn } from '../shell/pages'
import type { State } from '../store'
import { ofShelf, onShelves } from '../shelves/menus'
import type { Place } from './place'

/** Where a session's menu was asked for: in one of the two lists, or at the head of its page. Once it is gone from there, so is the menu. */
type Where = 'team' | 'mine' | 'page'
/** What a menu is about. A session, a member and a computer are named as the store knows them. */
export type About =
  | { kind: 'session'; key: string; where: Where }
  | { kind: 'member'; id: string }
  | { kind: 'computer'; place: string }
  /** One of the groups in the team's list. */
  | { kind: 'shelf'; id: string }
  /** The list on screen itself, and no row of it. */
  | { kind: 'list' }
  /** Something on one of the pages beside 会话, by that page's own word for it: the page says what stands in its menu. */
  | { kind: 'page'; page: PageId; what: string }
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
 * is said once they are copied. `why`: it cannot be used now, and this is why; `saysWhy`: that stands under it, for whoever does not point at it.
 * `goesTo`: where this person is after it, at the team's list or in the box to write in.
 */
export type Entry = { label: string; why?: string; saysWhy?: true; danger?: true; goesTo?: 'list' | 'box' } & ({ act: () => void } | { copies: string; isPart?: boolean })
/** `label` says what the menu is about to whoever cannot see it. `groups` are drawn with a line between them. */
export type MenuShown = { label: string; groups: Entry[][] }

/** null: what it is about is not there, or there is nothing to do about it. */
export function menuOf(app: App, { about, selected, link }: Pick<OpenMenu, 'about' | 'selected' | 'link'>): MenuShown | null {
  const shown = shownFor(app, about, selected !== '')
  if (!shown) return null
  const groups = [ofLink(app, link), selected ? ofSelected(app, about, selected) : [], ...shown.groups].filter((one) => one.length > 0)
  return groups.length > 0 ? { ...shown, groups } : null
}

function shownFor(app: App, about: About, hasSelected: boolean): MenuShown | null {
  if (about.kind === 'session') return ofSession(app, about)
  if (about.kind === 'member') return ofMember(app, about.id)
  if (about.kind === 'computer') return ofComputer(app, about.place)
  if (about.kind === 'shelf') return ofShelf(app, about.id)
  if (about.kind === 'list') return ofList(app)
  if (about.kind === 'page') return app.acts.pagesNow().find(({ id }) => id === about.page)?.menu(app, about.what) ?? null
  if (about.kind === 'panel') return { label: '团队会话', groups: [] }
  if (app.state.open === null) return null
  return about.kind === 'step' ? ofStep(about) : ofWords(app, about, hasSelected)
}

/** Those of the entries that there are. */
const group = (...entries: (Entry | false | null | undefined)[]): Entry[] => entries.filter((entry) => Boolean(entry)) as Entry[]

/** An entry for what a button offers; `leadsOn`: to a dialog, where it is done with a press of its own. */
const offered = ({ name, act, going }: Offer, leadsOn = false): Entry => ({ label: leadsOn ? `${name}…` : name, act, ...(going && { why: going }) })

// ----- a session -----

function isThere(state: State, key: string, where: Where): boolean {
  if (where === 'page') return state.open === key
  if (where === 'mine') return listedOf(state).some(({ place }) => keysOn(state, place).includes(key))
  const { value } = state.team
  return [...value?.listed ?? [], ...value?.active ?? [], ...value?.shelved ?? []].includes(key)
}

function ofSession(app: App, { key, where }: { key: string; where: Where }): MenuShown | null {
  const { state } = app
  const rec = state.records[key]
  if (!rec || !isThere(state, key, where)) return null
  const { id, own, mine, canOpen } = rec
  const isOwn = mine && own !== null
  // Into one's own words go in its chat, which a press on its row opens.
  const [words, copy] = [mine ? null : talking(app, rec), offered(takingOver(app, rec), true)]
  const show = showing(app, rec)
  const notOpened = show && whyNotOpened(rec)
  const shares = isOwn && sharing(app, rec)
  return {
    label: titleOf(rec),
    groups: [
      group(
        show && { ...offered(show), ...(notOpened && { why: notOpened.why, saysWhy: true }) },
        !show && whereElse(app, rec) !== '' && { label: '在 Orca 里打开', act: () => {}, why: whereElse(app, rec), saysWhy: true },
        words && offered(words),
        canOpen ? copy : isOwn && !id && { ...copy, why: '它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上接管，或者先共享' },
        shares && offered(shares, true),
        shares && isShared(rec) && !shares.going && { label: `${STOP_SHARING}…`, act: () => app.acts.openDialog({ kind: 'share', key, isStopping: true }), danger: true }
      ),
      ...(where === 'team' ? onShelves(app, rec) : []),
      // By the one that the server has for it a colleague finds it as well, and their agents; one that is not there has only what its agent calls it.
      group((canOpen || !id) && { label: '复制对话 ID', copies: id ?? sessionIdOf(rec) })
    ]
  }
}

// ----- a member -----

function ofMember(app: App, id: string): MenuShown | null {
  const { state, acts } = app
  const me = state.status.value?.me
  const member = state.settings.members.value?.find((one) => one.id === id)
  if (!member) return null
  /** To the settings, where it is asked about, or the code stands. */
  const manage = (deed: Deed) => () => {
    acts.settings.manage(id, deed)
  }
  const isMe = member.id === me?.id
  const deeds = me?.isAdmin ? deedsFor(member, { isMe, canDemote: canChange(state) }) : []
  const entries = (isDanger: boolean) => deeds.filter(({ deed }) => (deed === 'remove') === isDanger)
    .map(({ deed, title }): Entry => ({ label: isAskedFirst(deed) ? `${title}…` : title, act: manage(deed), ...(isDanger && { danger: true }) }))
  return { label: member.name, groups: [entries(false), entries(true)] }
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
      group(canBeNamed(app, computer) && app.state.inSettings && { label: '改名', act: () => startNaming(app, computer) }, { label: '复制电脑名', copies: computer.name }),
      group(disconnect && { ...offered(disconnect, true), danger: true })
    ]
  }
}

function ofList(app: App): MenuShown {
  const { tab, narrowing } = app.state
  if (pageIn(app.state) !== 'sessions') return { label: '列表', groups: [group({ label: '刷新', act: () => void app.acts.refresh() })] }
  const isNarrowed = tab === 'team' && Object.keys(narrowing).length > 0
  return { label: '列表', groups: [group({ label: '刷新', act: () => void app.acts.refresh() }, isNarrowed && offered(clearing(app)))] }
}

// ----- what was said -----

/** An address that somebody wrote; it is opened as a press on it does. */
const ofLink = ({ acts }: App, link: string): Entry[] => (link ? [{ label: '打开链接', act: () => void acts.openLink(link) }, { label: '复制链接', copies: link }] : [])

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
 * session they can only be copied.
 */
function ofSelected(app: App, { kind }: About, selected: string): Entry[] {
  const copy: Entry = { label: '复制选中的文字', copies: selected }
  if (kind === 'list' || kind === 'panel') return [copy]
  return group(copy, quoting(app, selected))
}

/** Only where there is a box to write in: what the worker says about the open session decides that. */
function quoting({ state, acts }: App, text: string): Entry | false {
  const rec = state.open === null ? undefined : state.records[state.open]
  if (!rec || !readAs(rec) || !rec.composer || rec.composer.kind === 'none') return false
  const draft = withQuote(draftIn(state.drafts, rec), text)
  return { label: '引用到输入框', act: () => acts.typeDraft(draft), goesTo: 'box', ...(draft.length > MAX_LENGTH && { why: '太长了，输入框放不下。选中要引用的几句，再点右键' }) }
}

/** What is in the box, with `text` quoted under it as Markdown does, and an empty line to go on in. */
export function withQuote(draft: string, text: string): string {
  const quote = text.trim().split('\n').map((line) => `> ${line}`).join('\n')
  return `${draft.trim() ? `${draft.trimEnd()}\n\n` : ''}${quote}\n\n`
}
