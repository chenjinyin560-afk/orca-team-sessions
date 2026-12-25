/** For the tests of 知识 on screen: what the page has of the team server, and the panel with that page open. The worker is a stand-in. */
import type { Coming, Deed, Entry, Fields, KnowledgePage, Night, Proposal, Run, SkillShown } from '../../knowledge/protocol'
import type { Status } from '../../protocol'
import { bob, fail, NOON, open, opening, sample, type Answers, type Page } from './kit'

export const FIELDS: Fields = { when: '看到 port 5433 already in use', do: 'make db-stop，再跑一遍', good: '同一条命令不再报这个错', repository: '', kind: '坑和解法' }
export const entry = (about: Partial<Entry> = {}): Entry => ({ ...FIELDS, id: 17, rev: 4, state: 'on', sure: null, by: bob, at: NOON, places: [], rank: 0, ...about })
/** One that the agents found at night. */
export const found = (id: number, about: Partial<Proposal> = {}): Proposal => ({
  ...FIELDS, id, when: `第 ${id} 种报错`, at: NOON, until: NOON + 7 * 86_400_000, isOutdated: false, runId: 1, what: 'new', entries: [], sure: 'high', why: '碰到两次', places: [], people: 1, editedBy: null, seal: `seal-${id}`, ...about
})
export const run = (about: Partial<Run> = {}): Run => ({
  id: 1, state: 'done', askedAt: NOON, beganAt: NOON, endedAt: NOON, agent: { kind: 'claude', name: 'Claude' }, model: '', read: 3, partly: 0, left: 0, unread: [], note: '', why: '', count: 1, dropped: [], written: 0, notOpen: '', spent: null, step: '', progress: null, ...about
})
export const night = (about: Partial<Night> = {}): Night => ({
  isOn: true, at: '02:00', times: ['23:00', '02:00', '05:00'], sessions: 40, monthly: { dollars: 30, tokens: 50 }, model: '', agent: { kind: 'claude', name: 'Claude', state: 'ok', unit: 'dollars', isPlan: false, by: bob, at: NOON },
  now: null, last: null, isFirst: false, month: { spent: 1, isOver: false }, admins: ['博'], ...about
})
export const skill = (about: Partial<SkillShown> = {}): SkillShown => ({ version: 6, now: null, before: null, draft: '', ...about })
/** What the server says comes of publishing just these: a line in the list of the skill for each. */
export const comes = ({ ids }: { ids: number[] }): Coming => ({
  ids, version: ids.length > 0 ? 7 : null, lines: ids.map((id) => ({ how: 'in', line: `第 ${id} 种报错的目录` })), hasWords: false, why: '', seal: `of ${ids.join()}`
})
export const known = (about: Partial<KnowledgePage> = {}): KnowledgePage => ({ entries: [entry()], proposals: [], version: null, ideas: [], kinds: ['坑和解法'], repositories: [], skill: skill(), night: night(), ...about })

/** 安 opens the panel, and in it 知识. */
export async function opens(status: Status, what: KnowledgePage, special: Answers = {}): Promise<Page> {
  const seen = { ...status, blocks: ['knowledge'] }
  const opened = await open({ answers: sample({
    'panel.open': opening(seen), 'team.status': seen, 'knowledge.page': what, 'knowledge.coming': comes, 'knowledge.reading': [], 'knowledge.agent': fail('refused', '没有'), 'cli.drafts.list': [], ...special
  }) })
  await opened.click('知识')
  return opened
}
export const deedsOn = (page: Page): Deed[] => page.asked.filter(([name]) => name === 'knowledge.do').map(([, input]) => input as Deed)
export const buttonOn = (page: Page, words: string) => [...page.root.querySelectorAll('button')].find((one) => one.textContent?.trim() === words) as HTMLButtonElement | undefined
