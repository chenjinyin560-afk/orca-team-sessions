/** For tests of the bots in the panel: what a worker says to 安 about one bot of theirs with a group, and the ways that a person goes there. */
import type { Account } from '../../../feishu/project/protocol'
import type { AllBots, Answerer, Asked, BeginIn, Bot, BotBrief, Choice, Choices, Place, WorkspaceChoice } from '../../../feishu/bot/protocol'
import { CLAUDE } from '../../../agents'
import { ann, joined, NOON, open, opening, sample, type Answers, type Page } from '../../test/kit'

export const answerer = (about: Partial<Answerer> = {}): Answerer => ({
  key: 's1', kind: 'session', title: '订单', owner: ann.name, ownerId: ann.id, project: 'web', isMine: true, agent: CLAUDE, state: 'idle', isAway: false, onlyAnswers: 'tools', lets: [], isForTeam: true, ...about
})
export const choice = (about: Partial<Choice> = {}): Choice => ({ ...answerer(about), answersIn: null, ...about })
export const place = (about: Partial<Place> = {}): Place => ({
  id: 'g1', kind: 'group', name: '订单群', people: 5, isExternal: false, hands: false, asksFirst: false, strangers: true, isTold: false, link: 'https://applink.example.com/g1', may: true, mayHands: true, by: ann.name, answerer: answerer(), headNow: '',
  reply: 'thread', style: 'plain', head: '{会话名}', color: 'blue', ...about
})
export const asked = (about: Partial<Asked> = {}): Asked => ({
  id: 'a1', at: NOON - 60_000, place: 'g1', where: '订单群', isGroup: true, who: { id: 'bob', name: '博' }, words: '怎么退款', how: 'ok', why: '', answer: '点退款按钮', ticket: null, wrong: null,
  answerer: { key: 's1', title: '订单', owner: ann.name, isMine: true, isSession: true }, isMine: true, mayBegin: false, ...about
})
const brief = (about: Partial<BotBrief> = {}): BotBrief => ({
  id: 'b1', name: '小助手', picture: null, by: ann, state: { is: 'online', why: '' }, step: null, lacking: 0, may: true, knowsMe: true, unknown: { why: '', by: '' }, chatLink: 'https://applink.example.com/b1', answers: 1, bare: 0, says: 0, ...about
})
export const bot = (about: Partial<Bot> = {}): Bot => ({ ...brief(about), isOwnApp: false, tellsOff: true, others: 'ask', setup: null, makersLink: null, groups: [place()], people: [], waiting: [], log: [], ...about })
export const all = (about: Partial<AllBots> = {}, one: Partial<BotBrief> = {}): AllBots => ({ bots: [brief(one)], signIn: null, tellsAll: false, orcaBots: [], asking: [], wrong: [], groups: [], ...about })
export const choices = (sessions: Choice[] = [choice()], bots: Choices['bots'] = []): Choices => ({ sessions, bots, whyNoBots: '' })
const at = (id: string, project: string): WorkspaceChoice => ({ id, name: 'main', project, branch: 'main', computer: '我的电脑', ready: true, here: true })
export const beginIn: BeginIn = { workspaces: [at('w1', 'web'), at('w2', 'shop')], workspaceId: 'w1' }
const ME = { key: 'ann', name: ann.name }
const signedIn: Account = { is: 'in', me: ME, login: 'login-1' }

/** The panel with 飞书 on screen. `special`: what this test says otherwise. */
export async function openFeishu(special: Answers = {}): Promise<Page> {
  const status = { ...joined, blocks: ['feishu'] }
  const page = await open({ answers: sample({
    'panel.open': opening(status), 'team.status': status, 'hands.list': { ready: [], places: {} }, 'feishu.project.account': signedIn, 'feishu.project.iterations': { spaces: [], me: ME, at: NOON, iterations: [] },
    'feishu.project.todo': { defects: [], rest: 0, people: {}, asked: [], closed: [], stuck: [], failed: [] }, 'feishu.project.news': [], 'feishu.bot.all': all(), 'feishu.bot.todo': { asking: [], wrong: [], groups: [] }, 'feishu.bot.one': bot(),
    'feishu.bot.choices': choices(), 'feishu.bot.orcaBots': { bots: [], why: '' }, 'feishu.bot.asked': [], 'feishu.bot.beginIn': beginIn, 'feishu.bot.reach': { reads: true }, 'feishu.bot.act': {}, ...special
  }) })
  await page.click('飞书')
  return page
}
export async function openBot(special: Answers = {}): Promise<Page> {
  const page = await openFeishu(special)
  await page.click('机器人')
  await page.click('[data-key="feishu bot b1"]')
  return page
}
/** What a part asks for once it has been painted comes a tenth of a second later here, as nothing is painted. */
export async function painted(page: Page): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 130))
  await page.tick(0)
}
/** The worker tells that something of the bots is another one now. */
export async function isNow(page: Page, answers: Answers): Promise<void> {
  Object.assign(page.answers, answers)
  await page.post({ what: 'page', page: 'feishu', about: 'bots' })
}
/** All that was pressed, as the worker heard it. */
export const acts = (page: Page): any[] => page.asked.filter(([name]) => name === 'feishu.bot.act').map(([, act]) => act)
export const beside = (page: Page): string => (page.root.querySelector('.right')?.textContent ?? '').replace(/\s+/g, ' ')
/** An entry of the menu that is open. */
export const entry = (page: Page, words: string) => [...page.root.querySelectorAll<HTMLButtonElement>('.feishu-pop [role=menuitem]')].find((one) => (one.textContent ?? '').includes(words))
export const toggle = (page: Page, label: string) => page.root.querySelector<HTMLButtonElement>(`[role=switch][aria-label="${label}"]`)
