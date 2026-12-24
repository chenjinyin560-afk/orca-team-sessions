/**
 * What the bots get to know of a defect when somebody asks in Feishu.
 * Against: Gemini 3 of the first review of 飞书项目, Codex 2 of the last one.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { LI, SPACE, SPRINT, WANG, ZHOU } from '../../test/fake-meegle.mjs'
import { now, pass } from '../clock.mjs'
import { projectTables } from '../feishu/project/tables.mjs'
import { createTickets } from '../feishu/tickets.mjs'
import { Store } from '../store.mjs'

const [CHAT, OTHER_CHAT] = ['oc_demo', 'oc_other']
const NAMES = { [LI]: '小李', [WANG]: '小王', [ZHOU]: '小周' }
let known, people, tickets, asked, look
beforeEach(() => {
  const store = new Store(':memory:')
  known = projectTables((schema) => store.tables(schema))
  people = Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [key, store.addUser(name, false)]))
  for (const [key, id] of Object.entries(people)) known.notePerson(id, { key, name: NAMES[key], login: key }, now())
  asked = []
  look = null
  const live = { isOpen: (address) => look !== null && address === `user:${people[LI]}`, call: async (address, method, params) => { asked.push([address, method, params.number]); return look() } }
  tickets = createTickets({ store, live, isOn: () => true })
})

const person = (key) => ({ key, name: NAMES[key] })
/** A defect that 小王 reported and 小李 repairs, as these see it. */
function put(number, { seenBy = [LI, WANG], state = '已修复', last = null, ...about } = {}) {
  known.noteDefect({ number, title: `缺陷 ${number}`, state, isDone: false, isBack: state === '重新打开', severity: '', waits: [person(WANG)], fixers: [person(LI)], reporter: person(WANG), link: 'https://project.feishu.cn/x', updatedAt: now(), ...about }, { line: number, space: SPACE.key, iterations: [SPRINT], at: now(), from: null })
  for (const key of seenBy) known.noteSeen(people[key], { number, line: number, iteration: SPRINT }, now())
  if (last) known.noteLast(number, { by: person(LI), at: now(), text: last })
}
const inGroup = (by, chat = CHAT) => known.addSub({ id: `${by} ${chat}`, userId: people[by], kind: 'group', space: SPACE.key, iteration: SPRINT, name: '第一个迭代', link: '', chat, onAt: now(), options: { what: ['new'], everyones: true, merged: false, quiet: false, mode: 'tell' } })
const ask = (key, nos, chat = null) => tickets.ticketsFor({ nos, chat, person: { openId: 'ou_x', name: NAMES[key], userId: people[key] } })
const NOTHING = { title: '', link: '', state: '', stage: 'todo', waitsFor: null, last: null, testAt: null, fixer: null, mayKnow: false, readAt: 0 }

test('to somebody alone the bot tells what they see themselves in Feishu; of anything else it says no more than of what is not there', async () => {
  put('1000000001', { last: '测试地址 https://test.example.com/a' })
  put('1000000002', { seenBy: [LI] })
  const [one] = await ask(WANG, ['#0001'])
  assert.deepEqual([one.title, one.stage, one.waitsFor.name, one.fixer, one.testAt, one.mayKnow], ['缺陷 1000000001', 'test', '小王', { name: '小李', userId: people[LI] }, 'https://test.example.com/a', true])
  assert.deepEqual(await ask(WANG, ['#0002', '#0009', '#']), [{ ...NOTHING, no: '#0002' }, { ...NOTHING, no: '#0009' }, { ...NOTHING, no: '#' }])
})

test('that somebody is called like whoever reported it lets them hear of nothing', async () => {
  // 小周 calls themselves 小王, and does not see it.
  put('1000000001', { seenBy: [LI, WANG] })
  assert.deepEqual(await tickets.ticketsFor({ nos: ['#0001'], chat: null, person: { openId: 'ou_x', name: '小王', userId: people[ZHOU] } }), [{ ...NOTHING, no: '#0001' }])
  assert.deepEqual(await tickets.ticketsFor({ nos: [], chat: null, person: { openId: 'ou_x', name: '小王', userId: people[ZHOU] } }), [])
})

test('in a group it is what whoever set that up sees, of the iterations that are told there, and of no other', async () => {
  put('1000000001')
  put('1000000002', { seenBy: [LI, ZHOU] })
  inGroup(ZHOU)
  assert.deepEqual((await ask(WANG, ['#0001', '#0002'], CHAT)).map(({ no, mayKnow }) => [no, mayKnow]), [['#0001', false], ['#0002', true]])
  assert.deepEqual((await ask(WANG, ['#0001', '#0002'], OTHER_CHAT)).map(({ mayKnow }) => mayKnow), [false, false])
})

test('asked without a number, it is those of whoever asks that are not done', async () => {
  put('1000000001')
  put('1000000002', { reporter: person(LI), waits: [person(LI)] })
  put('1000000003', { isDone: true })
  assert.deepEqual((await ask(WANG, [])).map(({ no }) => no), ['#0001'])
})

test('of two whose numbers end alike it is the one that whoever asks sees', async () => {
  put('1000010001', { seenBy: [LI] })
  put('1000020001')
  assert.equal((await ask(WANG, ['#0001']))[0].title, '缺陷 1000020001')
})

test('somebody’s Orca that is there looks how it is now; what it says after its person has signed out is not taken', async () => {
  put('1000000001')
  pass(2 * 60_000)
  const now2 = { number: '1000000001', title: '新的标题', state: '重新打开', isDone: false, isBack: true, severity: '', waits: [person(LI)], fixers: [person(LI)], reporter: person(WANG), link: '', updatedAt: now() }
  look = async () => now2
  assert.deepEqual((({ title, stage }) => [title, stage])((await ask(WANG, ['#0001']))[0]), ['新的标题', 'again'])
  assert.deepEqual(asked, [[`user:${people[LI]}`, 'feishu.project.look', '1000000001']])
  pass(2 * 60_000)
  look = async () => {
    known.endSeen(people[LI])
    return { ...now2, title: '退出以后才到的', updatedAt: now() }
  }
  assert.equal((await ask(WANG, ['#0001']))[0].title, '新的标题')
})

test('when nobody can look, or that takes too long, it says what was read last, and when that was', async () => {
  put('1000000001')
  const at = now()
  pass(5 * 60_000)
  look = async () => { throw new Error('timeout') }
  const [one] = await ask(WANG, ['#0001'])
  assert.equal(one.title, '缺陷 1000000001')
  assert.ok(Math.abs(one.readAt - at) < 1_000)
})
