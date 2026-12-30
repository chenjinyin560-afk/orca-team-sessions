/** For the tests of 知识 on screen: what the page has of the team server, and the panel with that page open. The worker is a stand-in. */
import type { Coming, Deed, Entry, Fields, KnowledgePage, Night, Proposal, Run, SkillShown } from '../../knowledge/protocol'
import type { Status } from '../../protocol'
import { bob, fail, NOON, open, opening, sample, type Answers, type Page } from './kit'

export const FIELDS: Fields = { when: '看到 port 5433 already in use', do: 'make db-stop，再跑一遍', good: '同一条命令不再报这个错', repository: '', kind: '坑和解法' }
export const entry = (about: Partial<Entry> = {}): Entry => ({ ...FIELDS, id: 17, rev: 4, state: 'on', sure: null, by: bob, at: NOON, places: [], ...about })
/** One that the agents found at night. */
export const found = (id: number, about: Partial<Proposal> = {}): Proposal => ({
  ...FIELDS, id, when: `第 ${id} 种报错`, at: NOON, until: NOON + 7 * 86_400_000, isOutdated: false, runId: 1, what: 'new', entries: [], sure: 'high', why: '碰到两次', lacks: [], places: [], editedBy: null, seal: `seal-${id}`, ...about
})
export const run = (about: Partial<Run> = {}): Run => ({
  id: 1, state: 'done', askedAt: NOON, beganAt: NOON, endedAt: NOON, agent: { kind: 'claude', name: 'Claude' }, model: '', read: 3, partly: 0, left: 0, unread: [], note: '', why: '', count: 1, notOpen: '', spent: null, step: '', progress: null, ...about
})
export const night = (about: Partial<Night> = {}): Night => ({
  isOn: true, at: '02:00', monthly: { dollars: 30, yuan: 100, tokens: 50 }, agent: { kind: 'claude', name: 'Claude', state: 'ok', unit: 'dollars', isPlan: false, by: bob, at: NOON },
  now: null, last: null, month: { spent: 1, isOver: false }, admins: ['博'], ...about
})
export const skill = (about: Partial<SkillShown> = {}): SkillShown => ({ version: 6, draft: '', ...about })
/** What the server says comes of publishing just these: a line in the list of the skill for each. */
export const comes = ({ ids }: { ids: number[] }): Coming => ({
  ids, version: ids.length > 0 ? 7 : null, lines: ids.map((id) => ({ how: 'in', line: `第 ${id} 种报错的目录` })), hasWords: false, why: '', seal: `of ${ids.join()}`
})
/** All under one head, unless a test says otherwise. */
export function known(about: Partial<KnowledgePage> = {}): KnowledgePage {
  const { entries = [entry()] } = about
  return { entries, groups: entries.length > 0 ? [{ name: '本地环境', repository: '', ids: entries.map(({ id }) => id) }] : [], proposals: [], version: null, repositories: [], skill: skill(), night: night(), ...about }
}

/** 安 opens the panel, and in it 知识, and there one of its four parts: 全部 if none is named. */
export async function opens(status: Status, what: KnowledgePage, special: Answers = {}, part = ''): Promise<Page> {
  const seen = { ...status, blocks: ['knowledge'] }
  const opened = await open({ answers: sample({
    'panel.open': opening(seen), 'team.status': seen, 'knowledge.page': what, 'knowledge.coming': comes, 'knowledge.versions': { versions: [], hasMore: false }, 'knowledge.reading': [], 'knowledge.agent': fail('refused', '没有'), 'cli.drafts.list': [], ...special
  }) })
  await opened.click('知识')
  if (part) await opened.click(part)
  return opened
}
export const deedsOn = (page: Page): Deed[] => page.asked.filter(([name]) => name === 'knowledge.do').map(([, input]) => input as Deed)
export const buttonOn = (page: Page, words: string) => [...page.root.querySelectorAll('button')].find((one) => one.textContent?.trim() === words) as HTMLButtonElement | undefined
