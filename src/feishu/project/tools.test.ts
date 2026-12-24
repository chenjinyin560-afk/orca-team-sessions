/**
 * Defects without the panel, as the command `team defect` uses them, and what stands in 待办: always the very defect that is meant.
 * Against: Gemini 2 of the reviews of 飞书项目 (what is said of a defect that somebody cannot see), a comment on the wrong defect, and
 * what was asked for in round two (find, 待办).
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, LI, SPACE, WANG } from '../../../test/fake-meegle.mjs'
import { Creating } from './create'
import { HandOver } from './hand-over'
import type { FeishuProject } from './project'
import { Subs } from './subs'
import { failsAs, feishuHere, type Here } from './testing'
import { TodoList } from './todo'
import { defectTools, type DefectTools } from './tools'

const MINE = { following: [], news: [], asked: [], closed: [], failed: [] }
let here: Here
let project: FeishuProject
let tools: DefectTools
let todo: TodoList
let creating: Creating
let made: object[] = []
function begin(): void {
  project = here.begin()
  const handOver = new HandOver(here.given, project)
  creating = new Creating(here.given, project)
  tools = defectTools(project, handOver, creating)
  todo = new TodoList(here.given, project, new Subs(here.given, project, handOver), handOver)
}
beforeEach(() => {
  here = feishuHere()
  made = []
  here.server = (_, name) => (name === 'mine' ? MINE : name === 'made' ? made : [])
  begin()
})
afterEach(() => here.end())

const numbers = (found: { number: string }[]) => found.map(({ number }) => number).toSorted()

// ----- the one that is meant -----

test('two defects end in the same digits: both are given back, and nobody chooses one of them for this person', async () => {
  const [one, two] = [here.feishu.put({ number: '5012340001' }), here.feishu.put({ number: '5098760001' })]
  for (const typed of ['0001', '#0001', '…0001']) assert.deepEqual(numbers(await tools.find(typed)), [one, two])
  assert.deepEqual(numbers(await tools.find('60001')), [two])
  assert.deepEqual(numbers(await tools.find(`https://project.feishu.cn/demo/bug/detail/${one}`)), [one], 'a link is one defect')
  assert.deepEqual(await tools.find('第二张'), [])
})

test('one that is closed is found by all of its number only, and one that this person cannot see is not', async () => {
  const [closed, hidden] = [here.feishu.put({ number: '5012340003', state: '已关闭' }), here.feishu.put({ number: '5012340004', hiddenFrom: [LI] })]
  assert.deepEqual([await tools.find('0003'), await tools.find('0004'), await tools.find(hidden)], [[], [], []])
  assert.deepEqual(numbers(await tools.find(closed)), [closed])
})

test('what is sent goes to the defect that it names, and to no other, whichever was read last', async () => {
  const [one, two] = [here.feishu.put(), here.feishu.put()]
  const { page } = await tools.read(here.ref(one))
  await tools.read(here.ref(two))
  await tools.send({ do: 'say', ref: here.ref(one), text: '看过了', mentions: [] })
  await tools.send({ do: 'note', ref: here.ref(one), way: 'edit', text: '新的备注', mark: page.noteMark })
  const { moves, from } = await tools.moves(here.ref(one))
  await tools.send({ do: 'move', ref: here.ref(one), from: from.key, move: moves[0], filled: [] })
  const [first, second] = [here.feishu.defect(one), here.feishu.defect(two)]
  assert.deepEqual([first.comments.length, first.note, first.state], [1, '新的备注', '已修复'])
  assert.deepEqual([second.comments.length, second.note, second.state], [0, '', '待处理'])
  await assert.rejects(tools.read(here.ref(`${one} --fields=x`)), failsAs('no_defect'))
})

test('there is a defect for something already: whoever sees it in Feishu gets there, anybody else hears only that there is one (Gemini 2)', async () => {
  const [seen, hidden] = [here.feishu.put({ title: '看得到的' }), here.feishu.put({ title: '看不到的', hiddenFrom: [LI] })]
  made = [seen, hidden].map((number) => ({ about: `pit ${number}`, space: SPACE.key, number, title: '', link: '', state: '', stage: 'open', waits: [], by: { id: 'wang', name: '小王' }, at: 1, isHidden: true }))
  const [one, other] = await creating.made(['pit 1', 'pit 2'])
  assert.deepEqual([one.title, one.state, one.isHidden], ['看得到的', '待处理', undefined])
  assert.deepEqual([other.title, other.state, other.isHidden], ['', '', true])
})

// ----- what is for this person to do -----

/** As after five minutes. */
async function look() {
  await project.iterations(true)
  const { defects, rest } = await todo.read()
  return { shown: numbers(defects), rest, defects }
}

test('what waited for them when they came is not news; what comes later is, until they have looked at it, also after Orca was started anew', async () => {
  here.feishu.put()
  here.feishu.put({ roles: { [FIXER]: [WANG] } })
  assert.deepEqual([(await look()).shown, (await look()).rest], [[], 1])
  const later = here.feishu.put()
  assert.deepEqual((await look()).shown, [later])
  begin()
  assert.deepEqual((await look()).shown, [later])
  await todo.seen(later)
  const { shown, rest } = await look()
  assert.deepEqual([shown, rest], [[], 2])
})

test('one that stops others, and one that was sent back, stay until they are dealt with; the last words say why it came back', async () => {
  await look()
  const [fatal, back] = [here.feishu.put({ values: { severity: 'sev_a' } }), here.feishu.put({ state: '已修复' })]
  here.feishu.does(WANG, back, { to: '重新打开', comment: '还是**报错**' })
  await look()
  for (const number of [fatal, back]) await todo.seen(number)
  const { shown, defects } = await look()
  assert.deepEqual(shown, [fatal, back])
  assert.deepEqual(defects.find(({ number }) => number === back)!.last?.text, '还是报错')
  here.feishu.does(LI, back, { to: '已修复' })
  assert.deepEqual((await look()).shown, [fatal], 'it is somebody else’s turn')
})

test('one that went into a session is dealt with, until something new happens to it', async () => {
  await look()
  const number = here.feishu.put({ values: { severity: 'sev_a' }, updatedAt: Date.now() - 60_000 })
  assert.deepEqual((await look()).shown, [number])
  await here.given.orca.storage.set('feishu.project.handed', { [number]: { space: SPACE.key, at: Date.now() - 30_000, mark: 'x', agent: { kind: 'claude', name: 'Claude' } } })
  assert.deepEqual((await look()).shown, [])
  here.feishu.does(WANG, number, { note: '还有一处' })
  assert.deepEqual((await look()).shown, [number])
})

test('nobody is signed in: what the team server has for them is there all the same', async () => {
  const failed = [{ id: 'sub-1', space: SPACE.key, iteration: '1', address: 'hooks.example.com', since: 1, why: '没有回话', missed: 2 }]
  here.server = (_, name) => (name === 'mine' ? { ...MINE, failed } : [])
  here.meegle.signedInAs(null)
  const { defects, failed: said } = await todo.read()
  assert.deepEqual([defects, said], [[], failed])
})
