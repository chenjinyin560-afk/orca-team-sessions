/** 技能 in the panel alone, with a worker that answers as it is told: what an administrator, and who is none, get to see. */
import { afterEach, assert, test } from 'orca/testing'
import type { ServersView, SkillsView, TeamSkill } from '../../skills/protocol'
import type { InstalledNow, PutServer, Tried } from '../../skills/protocol'
import { addedWords, isUsable } from '../skills/words'
import { admin, ann, bob, joined, NOON, open, opening, sample, teamView, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const shared = (about: Partial<TeamSkill> = {}): TeamSkill => ({
  id: 's1', kind: 'skill', name: 'daily', title: 'daily', isTeams: false, about: '每天都要做的', owner: '博', ownerId: 'bob', ownerLeft: false, mine: false, state: 'shared', version: 1, at: NOON - 60_000, note: '', fingerprint: 'f1',
  why: '', by: null, publisher: '安', changedAt: NOON, mineOn: [], here: 'no', files: [], scripts: [], asksNothingFor: '', runsAtOnce: false, isWords: true, license: '', needs: '', source: '', ...about
})
const view = (about: Partial<SkillsView> = {}): SkillsView => ({ isAdmin: true, admins: [ann], local: [], ended: [], team: [shared()], waiting: [], own: [], ...about })
const servers: ServersView = { isAdmin: true, admins: [ann], local: [], ended: [], team: [], waiting: [], own: [] }
const openSkills = async (answers: Answers, { status = admin, storage = { panel: { tab: 'skills' } } }: { status?: typeof admin; storage?: Record<string, unknown> } = {}) => {
  page = await open({ answers: sample({ 'panel.open': opening({ ...status, blocks: ['skills', 'feishu'] }, teamView({ people: [] })), 'skills.list': view(), 'skills.servers': servers, 'skills.versions': [], 'skills.files': [], ...answers }), storage })
  await page.click('技能')
  await page.click('团队')
}
const waits = { id: 'g1', kind: 'skill' as const, name: 'weekly', title: 'weekly', by: bob, at: NOON, why: '每周都要做', note: '', about: '', fingerprint: 'f2', against: 0, state: 'open' as const, decider: null, said: '', from: [], others: 0, knowledge: null }
const row = (id: string, half = 'team') => page.find(`[data-key="skills skill ${half} ${id}"]`)!
const rightOf = (id: string) => row(id).querySelector('.u-acts')?.textContent?.trim()
const underIt = (id: string, half?: string) => row(id, half).querySelector('.u-below')?.textContent?.replace(/\s+/g, ' ').trim()
const hasDot = () => page.find('技能')!.closest('[role=tab]')!.querySelector('.unseen') !== null

test('who is no administrator is offered nothing that the server would refuse', async () => {
  await openSkills({ 'skills.list': view({ isAdmin: false, admins: [bob] }) }, { status: joined })
  await page.click('[data-key="skills skill team s1"]')
  await page.click('.right [aria-label*="更多操作"]')
  for (const words of ['下架…', '退回这一版', '管理']) assert.ok(!page.shows(words), words)
})

test('95 号：“已安装”和“分享者：某某”: whichever way it is here, it says 已安装; who shared it stands under what it does, and is said alike in the list, on its own page and at 管理', async () => {
  await openSkills({
    'skills.list': view({
      team: [
        shared({ id: 'own', here: 'mine' }), shared({ id: 'in', here: 'installed' }), shared({ id: 'edited', here: 'edited' }), shared({ id: 'new', here: 'update', version: 2 }),
        shared({ id: 'from', source: 'github.com/example/agent-skills', scripts: ['a.sh'] }), shared({ id: 'teams', title: '团队助手', isTeams: true, owner: '团队', ownerId: '' })
      ]
    })
  })
  assert.deepEqual(['own', 'in', 'edited', 'new', 'from', 'teams'].map(rightOf), ['已安装', '已安装', '已安装', '更新', '安装', '安装'])
  assert.deepEqual(['own', 'new', 'from', 'teams'].map((id) => underIt(id)), ['分享者：博', '分享者：博 有新版，第 2 版', '分享者：博（从 github.com/example/agent-skills 转来） 会运行程序', '团队自带'])
  assert.equal(page.root.querySelector('.left .u-at'), null, 'nothing of it is at the right of a title')
  await page.click('[data-key="skills skill team own"]')
  assert.ok(page.root.querySelector('.right .u-meta')!.textContent!.includes('技能 · 分享者：博 · 第 1 版'))
  await page.click('管理')
  assert.deepEqual(['own', 'from', 'teams'].map((id) => underIt(id)), ['分享者：博', '分享者：博（从 github.com/example/agent-skills 转来）', '团队自带'])
})

test('有东西等管理员看: there is a dot on 技能, as nobody else tells them; what came back to whoever suggested it, stands in its row alone', async () => {
  await openSkills({ 'skills.list': view({ waiting: [waits] }) })
  assert.equal(hasDot(), true)
  page.answers['skills.list'] = view({ isAdmin: false, admins: [bob], own: [{ ...waits, state: 'returned', decider: '安', said: '重复了' }] })
  await page.post({ what: 'page', page: 'skills' })
  await page.tick(400)
  assert.equal(hasDot(), false)
})

test('the list is asked for twice, and the first answer comes last: what waits for an administrator is still there', async () => {
  await openSkills({})
  let answerLate = (_: SkillsView) => {}
  page.answers['skills.list'] = () => new Promise<SkillsView>((resolve) => { answerLate = resolve })
  await page.post({ what: 'page', page: 'skills' })
  await page.tick(400)
  page.answers['skills.list'] = view({ waiting: [waits] })
  await page.post({ what: 'page', page: 'skills' })
  await page.tick(400)
  assert.equal(hasDot(), true)
  answerLate(view())
  await page.tick(0)
  assert.equal(hasDot(), true)
})

test('“能用了”只在真能用的时候说: one that is still to be pasted, needs a login, does not answer, or is not on every computer, is told as that', () => {
  const works: Tried = { kind: 'works', tools: [], tokens: 0, about: '' }
  const files: PutServer = { way: 'files', agents: ['Claude'], skipped: [] }
  const one = (put: PutServer | null, tried: Tried | null): InstalledNow => ({ place: 'local', computer: '这台电脑', name: 'logs', put, tried })
  for (const [done, words, isDone] of [
    [[one(files, works)], '能用了', true], [[one({ way: 'orca' }, { kind: 'checked' })], '能用了', true], [[one({ way: 'paste', text: '{}' }, works)], '还差一步：自己粘贴', false], [[one(files, { kind: 'login' })], '加上了，还要登录', false],
    [[one(files, { kind: 'silent' })], '加上了，现在还用不了', false], [[one(files, null)], '加上了，还没有试过', true], [[one(files, works), one(null, null)], '有的电脑没加上', false], [[one(null, { kind: 'silent' })], '没有加上', false],
    [[one({ ...files, skipped: [{ agent: 'Cursor', why: '文件写不进去' }] }, works)], '能用了', false]
  ] as [InstalledNow[], string, boolean][]) assert.deepEqual([addedWords(done), isUsable(done)], [words, isDone], JSON.stringify(done))
})
