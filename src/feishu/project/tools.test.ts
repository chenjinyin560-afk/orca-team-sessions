/**
 * Defects without the panel, as the command `team defect` uses them: always the very defect that is meant.
 * Against: Gemini 2 of the reviews of 飞书项目 (what is said of a defect that somebody cannot see), a comment on the wrong defect, and
 * what was asked for in round two (find).
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { LI, SPACE } from '../../../test/fake-meegle.mjs'
import { Creating } from './create'
import { HandOver } from './hand-over'
import type { FeishuProject } from './project'
import { failsAs, feishuHere, type Here } from './testing'
import { defectTools, type DefectTools } from './tools'

let here: Here
let project: FeishuProject
let tools: DefectTools
let creating: Creating
let made: object[] = []
function begin(): void {
  project = here.begin()
  const handOver = new HandOver(here.given, project)
  creating = new Creating(here.given, project)
  tools = defectTools(project, handOver, creating)
}
beforeEach(() => {
  here = feishuHere()
  made = []
  here.server = (_, name) => (name === 'made' ? made : [])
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
