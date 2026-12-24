/** 技能 in the panel alone, with a worker that answers as it is told: what is said in a group, and what an administrator, and who is none, get to see. */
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
  id: 's1', kind: 'skill', name: 'daily', title: 'daily', isTeams: false, needed: false, about: '每天都要做的', owner: '博', ownerId: 'bob', ownerLeft: false, mine: false, state: 'shared', version: 1, at: NOON - 60_000, note: '', fingerprint: 'f1',
  why: '', by: null, publisher: '安', changedAt: NOON, users: [], mineOn: [], uses: 0, here: 'no', files: [], scripts: [], asksNothingFor: '', runsAtOnce: false, isWords: true, license: '', needs: '', source: '', ...about
})
const view = (about: Partial<SkillsView> = {}): SkillsView => ({ isAdmin: true, admins: [ann], local: [], rest: [], ended: [], team: [shared()], waiting: [], own: [], wanted: [], news: [], ...about })
const servers: ServersView = { isAdmin: true, admins: [ann], local: [], rest: [], ended: [], team: [], waiting: [], own: [] }
const GROUP = { chat: 'oc_1', name: '前端小组', people: 12, bot: { id: 'b1', name: '小助手' } }
const openSkills = async (answers: Answers, { status = admin, storage = { panel: { tab: 'skills', pages: { skills: { side: 'team' } } } } }: { status?: typeof admin; storage?: Record<string, unknown> } = {}) => {
  page = await open({ answers: sample({ 'panel.open': opening({ ...status, blocks: ['skills', 'feishu'] }, teamView({ people: [] })), 'skills.list': view(), 'skills.servers': servers, 'skills.versions': [], 'skills.files': [], ...answers }), storage })
  await page.click('技能')
  if (!page.shows('大家在用的')) await page.click('团队 1')
}

test('告诉大家: the words stand there first and can be changed, and nothing is said in a group before the press', async () => {
  await openSkills({ 'feishu.bot.groups': [GROUP], 'feishu.bot.tell': { isNew: true } })
  await page.click('[data-key="skills skill team s1"]')
  await page.click('.right [aria-label*="更多操作"]')
  await page.click('告诉大家…')
  const box = page.find('#skills-words') as HTMLTextAreaElement
  assert.match(box.value, /^团队里新放了技能「daily」：每天都要做的。/)
  assert.equal(page.count('feishu.bot.tell'), 0)
  await page.type('#skills-words', '新放了一个 daily，大家试试')
  await page.click('发到群里')
  const { chat, text } = page.last('feishu.bot.tell') as { chat: string; text: string }
  assert.deepEqual([page.count('feishu.bot.tell'), chat, text], [1, 'oc_1', '新放了一个 daily，大家试试'])
  assert.ok(page.shows('在“前端小组”里说了'))
})

test('who is no administrator is offered nothing that the server would refuse', async () => {
  await openSkills({ 'skills.list': view({ isAdmin: false, admins: [bob] }) }, { status: joined })
  await page.click('[data-key="skills skill team s1"]')
  await page.click('.right [aria-label*="更多操作"]')
  for (const words of ['下架…', '告诉大家…', '退回这一版', '谁要有', '人人都要有']) assert.ok(!page.shows(words), words)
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

test('用了几次 is only said where it was counted', async () => {
  await openSkills({ 'skills.list': view({ team: [shared({ users: [bob], uses: 0 })] }) })
  await page.click('[data-key="skills skill team s1"]')
  assert.ok(page.shows('博 装着。') && !page.shows('没有人用') && !page.shows('用了 0 次'))
  page.answers['skills.list'] = view({ team: [shared({ users: [bob], uses: 7 })] })
  await page.post({ what: 'page', page: 'skills' })
  await page.tick(400)
  assert.ok(page.shows('这周大家用了 7 次。'))
})
