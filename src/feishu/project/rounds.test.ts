/**
 * What this computer tells the team server with each round: what this person sees in Feishu, and nothing else.
 * Against, in the reviews of 飞书项目: Codex 1 and 4 (who hears of a defect), Gemini 8 (whom a comment speaks to), Gemini 14
 * (one that is not theirs any more), and in the last one Codex 2 (what was read by a login that is over).
 * The colleagues of the flow tests and of the tests at the server are a stand-in (test/feishu-colleague.mjs): here it is seen that they say what the plugin says.
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, LI, SPACE, SPRINT, WANG, ZHOU } from '../../../test/fake-meegle.mjs'
import { computerOf } from '../../../test/feishu-colleague.mjs'
import type { FeishuProject } from './project'
import { Rounds } from './rounds'
import { feishuHere, type Here } from './testing'

const HERE = { space: SPACE.key, iteration: SPRINT }
let here: Here
let project: FeishuProject
let rounds: Rounds
let ended = 0
let watched: object[] = []
let toRead: object[] = []
beforeEach(() => {
  here = feishuHere()
  project = here.begin()
  ;[watched, toRead] = [[{ ...HERE, since: null }], []]
  here.server = (_, name) => (name === 'rounds' ? { watched } : name === 'lists' ? { toRead } : [])
  rounds = new Rounds(here.given, project, async () => {
    ended++
    return false
  })
  rounds.start()
})
afterEach(() => {
  rounds.stop()
  here.meegle.go()
  here.end()
})

async function round(): Promise<void> {
  const before = ended
  rounds.soon()
  await here.until(() => ended > before)
}
const told = (name: string) => here.asked.filter(({ path }) => path === name).map(({ body }) => body)
/** The stand-in for a colleague's computer, as if it were this one. */
const standIn = () => computerOf({ call: async () => null } as never, here.feishu, LI)

test('this person’s list has what Feishu shows them, as it is there, with the login that it was read by (Codex 1)', async () => {
  const number = here.feishu.put({ roles: { [FIXER]: [LI, ZHOU] }, values: { severity: 'sev_a' }, state: '重新打开' })
  here.feishu.put({ hiddenFrom: [LI] })
  await round()
  const [{ login, lists: [{ defects, at, ...list }] }] = told('lists')
  assert.deepEqual([login, list], [project.signIn.loginId, { ...HERE, isWhole: true, isDone: false }])
  const { space: _, ...same } = standIn().told(here.feishu.defect(number))
  assert.deepEqual(defects, [same])
  assert.deepEqual(told('rounds')[0].me, { key: LI, name: '小李' })
})

test('after the first time only what was changed since is told', async () => {
  const [old, fresh] = [here.feishu.put({ updatedAt: Date.now() - 3_600_000 }), here.feishu.put()]
  watched = [{ ...HERE, since: Date.now() - 600_000 }]
  await round()
  const [{ lists: [list] }] = told('lists')
  assert.deepEqual([list.isWhole, list.defects.map(({ number }: { number: string }) => number)], [false, [fresh]])
  assert.notEqual(old, fresh)
})

test('Feishu does not let them in any more: that is said. When it is only not reached, nothing is said, as that means nothing (Codex 4)', async () => {
  here.feishu.put()
  await round()
  here.meegle.mood('offline workitem query')
  rounds.soon()
  await here.until(() => here.logs.some((line) => line.includes('没有看成迭代的变化')))
  assert.equal(told('lists').length, 1)
  here.meegle.mood()
  here.feishu.change(({ spaces: [space] }: any) => { space.members = [WANG] })
  await round()
  assert.deepEqual(told('lists')[1].lists, [{ ...HERE, isRefused: true }])
})

test('what happened to a defect is told as the records and the comments have it; of one that is not there for them, that it is gone (Gemini 14)', async () => {
  const [seen, hidden] = [here.feishu.put({ state: '已修复' }), here.feishu.put({ hiddenFrom: [LI] })]
  const from = Date.now() - 1_000
  const { lark } = here.feishu.read().people[0]
  here.feishu.does(WANG, seen, { to: '重新打开' })
  here.feishu.does(WANG, seen, { note: '改过的备注' })
  here.feishu.does(WANG, seen, { roles: { [FIXER]: [LI, ZHOU] } })
  here.feishu.does(ZHOU, seen, { comment: `@小李<!-- mention:{"id":"lark_user_id_${lark}"} --> 没修好` })
  const asked = { space: SPACE.key, records: from, comments: from }
  toRead = [{ ...asked, number: seen, lease: 'lease-1' }, { ...asked, number: hidden, lease: 'lease-2' }]
  await round()
  const found = told('changes').flatMap((body) => body.found)
  assert.deepEqual(found.find(({ number }) => number === hidden), { number: hidden, lease: 'lease-2', isGone: true })
  const { changes, lease } = found.find(({ number }) => number === seen)
  const byId = (all: { id: string }[]) => all.toSorted((a, b) => a.id.localeCompare(b.id))
  assert.deepEqual(byId(changes), byId(standIn().findOut({ ...asked, number: seen, lease: 'lease-1' }).changes))
  assert.equal(lease, 'lease-1')
  for (const words of ['没修好', '改过的备注']) assert.ok(!JSON.stringify(found).includes(words), 'what a comment or the note says goes nowhere')
})

test('two are read at once: the one that came first is told first, though the other one is there sooner; when it cannot be read, the other one is told all the same', async () => {
  const [first, other] = [here.feishu.put(), here.feishu.put()]
  // Of the other one there is nothing to be asked.
  toRead = [{ space: SPACE.key, number: first, lease: 'lease-1', records: 1, comments: 1 }, { space: SPACE.key, number: other, lease: 'lease-2', records: null, comments: null }]
  await round()
  const numbers = () => told('changes').flatMap(({ found }) => found.map(({ number }: { number: string }) => number))
  assert.deepEqual(numbers(), [first, other])
  here.meegle.mood('offline workitem list-op-records')
  rounds.soon()
  await here.until(() => numbers().length > 2)
  assert.deepEqual(numbers().slice(2), [other])
})

test('they sign out while a list is on its way: it is told to nobody (Codex 2 of the last review)', async () => {
  here.feishu.put()
  await project.iterations()
  here.meegle.mood('held workitem query')
  rounds.soon()
  await here.until(() => here.meegle.waits())
  await project.signOut()
  here.meegle.go()
  await here.until(() => here.logs.some((line) => line.includes('没有看成迭代的变化')))
  assert.deepEqual([told('lists').length, told('signed-out').length], [0, 1])
})

test('nobody is signed in: nothing is asked of Feishu or of the team server', async () => {
  here.meegle.signedInAs(null)
  rounds.soon()
  await new Promise((resolve) => setTimeout(resolve, 2_500))
  assert.deepEqual([here.asked.length, here.feishu.calls().length], [0, 0])
})
