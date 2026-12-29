/**
 * For tests of 飞书项目 in the panel: what a worker says to 小李 about one iteration with two defects, and the ways that a
 * person goes to one of them. What a test is about, it says itself, in the place of these.
 */
import type { Account, Comment, Comments, Defect, DefectPage, DefectRef, Defects, InFeishu, Iterations, OwnPlace, Sub, Told, Unsent } from '../../../feishu/project/protocol'
import { ann, joined, NOON, open, opening, sample, type Answers, type Options, type Page } from '../../test/kit'

export const [LI, WANG, ZHOU]: InFeishu[] = [{ key: 'li', name: '小李' }, { key: 'wang', name: '小王' }, { key: 'zhou', name: '小周' }]
export const HERE = { space: 'space', iteration: '101' }
export const [ONE, TWO] = ['5000000001', '5000000002']
const SPACE = { key: HERE.space, name: '演示空间', simple: 'demo' }
const TITLES: Record<string, string> = { [ONE]: '第三方登录报错', [TWO]: '导出的表格是空的' }
const linkOf = (number: string) => `https://project.feishu.cn/demo/bug/detail/${number}`

/** `login`: another one each time that somebody signs in. */
export const signedIn = (login = 'login-1', me = LI): Account => ({ is: 'in', me, login })

const listed = (number: string, about: Partial<Defect> = {}): Defect => ({
  number, title: TITLES[number], state: '待处理', isDone: false, isBack: false, severity: '一般', priority: 'P1', waits: [LI.key], fixers: [LI.key], reporter: WANG.key, updatedAt: NOON - 3_600_000, link: linkOf(number), ...about
})
export const defects = (about: Partial<Defects> = {}): Defects => ({
  ...HERE, defects: [listed(ONE), listed(TWO)], people: Object.fromEntries([LI, WANG, ZHOU].map(({ key, name }) => [key, name])), states: ['待处理', '已修复'], severities: ['致命', '严重', '一般'],
  me: LI, at: NOON, more: false, ...about
})
export const ITERATIONS: Iterations = {
  spaces: [SPACE], me: LI, at: NOON,
  iterations: [{ space: SPACE.key, id: HERE.iteration, name: '第一个迭代', state: '进行中', isDone: false, doneOn: '', open: 2, mine: 2, total: null, link: 'https://project.feishu.cn/demo/sprint/detail/101' }]
}
export const defectPage = (number: string, about: Partial<DefectPage> = {}): DefectPage => ({
  space: SPACE.key, number, link: linkOf(number), title: TITLES[number], state: { key: 'started', name: '待处理' }, isDone: false, isBack: false, severity: '一般', priority: 'P1', waits: [LI],
  roles: [{ name: '报告人', people: [WANG] }, { name: '经办人', people: [LI], isFixer: true }], iteration: { id: HERE.iteration, name: '第一个迭代' }, group: null, note: '点了登录没有反应', noteMark: 'mark-1', canEdit: true, facts: [], files: [],
  updatedAt: NOON - 3_600_000, sentBack: 0, me: LI, work: [], at: NOON, can: ['severity', 'priority', 'fixer'], ...about
})
export const comment = (by: InFeishu, text: string): Comment => ({ id: `${by.key} ${text}`, by, at: NOON - 1_800_000, text })
/** What was said on a defect. */
export const said = (...comments: Comment[]): Comments => ({ comments, more: false, at: NOON })
export const written = (about: Partial<Unsent> = {}): Unsent => ({ text: '', mentions: [], pictures: [], addition: '', ...about })
export const told = (subs: Sub[] = [], about: Partial<Told> = {}): Told => ({ subs, changes: [], readAt: null, isAwake: false, isOver: false, groups: null, ...about })
export const sub = (kind: Sub['kind'], about: Partial<Sub> = {}): Sub => ({
  id: 'sub-1', kind, on: true, what: ['new', 'reopen'], everyones: kind !== 'session', merged: false, mode: 'tell', last: null, failed: null, ...about
})
export const place = (sessionId: string, title: string, about: Partial<OwnPlace> = {}): OwnPlace => ({ workspaceId: 'w1', agent: 'claude', sessionId, title, hostId: 'h1', agentName: 'Claude', readers: 0, ...about })

export const inTeam = (isAdmin = false) => ({ ...joined, me: { ...ann, isAdmin }, blocks: ['feishu'] })
/** `special`: what this test says otherwise. */
export const answers = (special: Answers = {}, status = inTeam()): Answers => sample({
  'panel.open': opening(status), 'team.status': status, 'hands.list': { ready: [], places: {} },
  'feishu.project.account': signedIn(), 'feishu.project.iterations': ITERATIONS, 'feishu.project.defects': defects(), 'feishu.project.defect': ({ number }: DefectRef) => defectPage(number),
  'feishu.project.comments': said(), 'feishu.project.names': ({ keys }: { keys: string[] }) => Object.fromEntries([LI, WANG, ZHOU].filter(({ key }) => keys.includes(key)).map(({ key, name }) => [key, name])),
  'feishu.project.group': null, 'feishu.project.work': { work: [], isCut: false }, 'feishu.project.seenLists': null, 'feishu.project.seenDefects': null, 'feishu.project.seenDefect': { page: null, comments: null },
  'feishu.project.unsent': null, 'feishu.project.keepUnsent': null,
  'feishu.project.told': told(), 'feishu.project.sessions': [], 'feishu.bot.all': { bots: [], chats: [], groups: [], signIn: null }, ...special
})

/** The panel with 项目 on screen: the one iteration is chosen by itself. */
export async function openFeishu(special: Answers = {}, { status = inTeam(), ...options }: Options & { status?: ReturnType<typeof inTeam> } = {}): Promise<Page> {
  const page = await open({ answers: answers(special, status), ...options })
  await page.click('飞书')
  await page.click('项目')
  return page
}
/** One of many, in a field that opens them. */
export async function choose(page: Page, field: string, name: string): Promise<void> {
  await page.click(`[aria-label^="${field}："]`)
  await page.click(`.pick-one[title="${name}"]`)
}
export const openDefect = (page: Page, number = ONE) => page.click(`[data-key="feishu defect ${HERE.space}/${number}"]`)
/** What a part asks for once it has been painted comes a tenth of a second later here, as nothing is painted. */
export async function painted(page: Page): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 130))
  await page.tick(0)
}
/** 订阅 of the iteration, with one's own sessions read. */
export async function openTold(page: Page): Promise<void> {
  await page.click('.feishu-subline')
  await painted(page)
}
/** What stands there. */
export const subscribed = (page: Page): string => (page.root.querySelector('.feishu-subscribed')?.textContent ?? '').replace(/\s+/g, ' ')
/** Somebody else has signed in to Feishu on this computer, or nobody is any more. */
export async function isNow(page: Page, account: Account): Promise<void> {
  page.answers['feishu.project.account'] = account
  await page.post({ what: 'page', page: 'feishu', about: 'account' })
}
/** What stands beside the lists. */
export const beside = (page: Page): string => (page.root.querySelector('.right')?.textContent ?? '').replace(/\s+/g, ' ')
export const field = (page: Page, name: string) => page.find(name) as HTMLTextAreaElement | null
/** All that was asked by this name, in its order. */
export const all = (page: Page, name: string): any[] => page.asked.filter(([one]) => one === `feishu.project.${name}`).map(([, input]) => input)
/** An entry of the menu that is open. */
export const entry = (page: Page, words: string) => [...page.root.querySelectorAll<HTMLButtonElement>('.feishu-pop [role=menuitem]')].find((one) => (one.textContent ?? '').includes(words))
