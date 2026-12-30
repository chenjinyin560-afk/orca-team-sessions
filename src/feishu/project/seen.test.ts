/**
 * 90 号: what was read last is kept on this computer, so that it is there at once the next time, for the same login alone;
 * what cannot be read does not take anything else with it; and it fits into what Orca gives a plugin.
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { LI, SPACE, SPRINT, WANG } from '../../../test/fake-meegle.mjs'
import { Seen } from '../../seen'
import { storageLikeOrcas } from '../../worker/testing'
import { SEEN, type FeishuProject } from './project'
import { forgetNames } from './read'
import { failsAs, feishuHere, type Here } from './testing'

const IN = { space: SPACE.key, iteration: SPRINT }
let here: Here
beforeEach(() => { here = feishuHere() })
afterEach(() => here.end())

const keptHere = () => [...here.kept.keys()].filter((key) => key.startsWith('feishu.project.seen'))
/** Orca is closed and opened: only what is stored is known. */
async function anew(project: FeishuProject): Promise<FeishuProject> {
  await project.stop()
  forgetNames()
  return here.begin()
}
/** 小李 has looked at the iteration and at one defect of it, on which 小王 said something. */
async function looked(): Promise<{ project: FeishuProject; number: string }> {
  const number = here.feishu.put({ title: '登录报 500', comments: [{ id: '1', by: WANG, at: Date.now(), text: '还是报错', file: '', notified: [] }] })
  const project = here.begin()
  await project.seenLists()
  await project.iterations()
  await project.seenDefects(IN)
  await project.defects(IN)
  await project.seenDefect(here.ref(number))
  await project.defect(here.ref(number))
  await project.wholeComments(here.ref(number))
  return { project, number }
}

test('90 号：Orca is closed and opened again without a network: the iterations, the list, the defect, its comments and who wrote them are there, with the time that they were read, and nothing is asked for them', async () => {
  const since = Date.now()
  const { project, number } = await looked()
  const next = await anew(project)
  here.meegle.mood('offline')
  const asked = here.feishu.calls().length
  const lists = await next.seenLists()
  assert.deepEqual([lists?.iterations?.iterations.some(({ id }) => id === SPRINT), lists?.defects?.iteration, lists?.defects?.defects.map(({ title }) => title)], [true, SPRINT, ['登录报 500']])
  const { page, comments } = await next.seenDefect(here.ref(number))
  assert.deepEqual([page?.title, comments?.comments.map(({ by, text }) => [by.name, text])], ['登录报 500', [['小王', '还是报错']]])
  for (const at of [lists!.iterations!.at, lists!.defects!.at, page!.at, comments!.at]) assert.ok(at >= since && at <= Date.now())
  assert.equal(here.feishu.calls().length, asked)
})

test('90 号：what people are called is not asked for again after Orca was closed', async () => {
  const { project, number } = await looked()
  const asked = here.feishu.calls('user search').length
  const { comments } = await (await anew(project)).comments(here.ref(number))
  assert.deepEqual([comments[0].by.name, here.feishu.calls('user search').length], ['小王', asked])
})

// Against: after each start of Orca the iterations took five seconds, two of them for how the space is set up.
test('how a space is set up is not asked for again after Orca was closed; it is once that is an hour old, while the lists come by the old one, and where it is something else by now they are read anew', async () => {
  const { project } = await looked()
  const asked = () => here.feishu.calls('workitem meta-').length
  const before = asked()
  const next = await anew(project)
  assert.deepEqual([(await next.iterations()).iterations.length, (await next.defects(IN)).defects.length, asked()], [2, 1, before])
  await next.stop()
  const name = `feishu.project.seen form:${SPACE.key}`
  here.kept.set(name, JSON.stringify({ ...JSON.parse(here.kept.get(name)!), at: Date.now() - 2 * 3_600_000 }))
  here.feishu.change(({ spaces }: any) => { spaces[0].states.push({ key: 'new', name: '新提的', to: [] }) })
  const later = await anew(next)
  here.told.length = 0
  assert.ok(!(await later.defects(IN)).states.includes('新提的'))
  await here.until(() => here.told.includes('defects'))
  assert.ok((await later.defects(IN)).states.includes('新提的'))
})

test('89 号：what people are called cannot be read: the comments are, and an agent is given them as well', async () => {
  forgetNames()
  const number = here.feishu.put({ comments: [{ id: '1', by: WANG, at: Date.now(), text: '还是报错', file: '', notified: [] }] })
  const project = here.begin()
  here.meegle.says('user search', { err: 'required flag(s) "user-keys" not set\n', exit: 1 })
  assert.deepEqual((await project.comments(here.ref(number))).comments.map(({ by, text }) => [by, text]), [[{ key: WANG, name: '' }, '还是报错']])
  await assert.rejects(project.names([WANG]), failsAs('odd_answer'))
  assert.deepEqual((await project.wholeComments(here.ref(number))).comments.map(({ by }) => by.name), ['（名字没读到）'])
  here.meegle.says('')
  assert.deepEqual(await project.names([WANG]), { [WANG]: '小王' })
  assert.equal((await project.comments(here.ref(number))).comments[0].by.name, '小王')
})

test('90 号：小李 signs out: nothing of it is stored any more, and what was being read just then is not stored afterwards', async () => {
  const { project, number } = await looked()
  await project.stop()
  assert.ok(keptHere().length >= 5, keptHere().join())
  here.meegle.mood('late')
  const late = project.defect(here.ref(number)).catch(() => null)
  await here.until(() => here.meegle.waits())
  here.meegle.mood()
  await project.signOut()
  here.meegle.go()
  await late
  await project.stop()
  assert.deepEqual([keptHere(), await project.seenLists()], [[], null])
})

test('90 号：小王 is signed in on this computer by now: nothing that 小李 read is given to them', async () => {
  const { project, number } = await looked()
  const next = await anew(project)
  here.meegle.signedInAs(WANG)
  await next.signIn.account(true)
  assert.deepEqual([(await next.seenLists())?.iterations, await next.seenDefects(IN), (await next.seenDefect(here.ref(number))).page], [null, null, null])
  await next.stop()
  assert.deepEqual(keptHere().filter((key) => /page|defects|comments/.test(key)), [])
})

test('90 号：a defect that this person may not see any more is not kept either', async () => {
  const { project, number } = await looked()
  here.feishu.change(({ defects }: any) => { defects.length = 0 })
  await assert.rejects(project.defect(here.ref(number)), failsAs('no_defect'))
  assert.deepEqual(await (await anew(project)).seenDefect(here.ref(number)), { page: null, comments: null })
})

test('90 号：who is at work and the chat of the iteration are read by themselves: the team server is away, and the list and the defect are there', async () => {
  const number = here.feishu.put()
  here.server = () => { throw new Error('away') }
  const project = here.begin()
  assert.equal((await project.defects(IN)).defects.length, 1)
  assert.deepEqual(await project.working([number]), { work: [], isCut: true })
  assert.equal((await project.wholeDefect(here.ref(number))).number, number)
})

// ----- how much is kept -----

const MB = 1024 * 1024
const seenIn = (storage: ReturnType<typeof storageLikeOrcas>, login = 'login-1') => new Seen(storage.orca, async () => ({ id: login, key: LI }), SEEN)
const page = (words: number, at = Date.now()) => ({ at, note: '字'.repeat(words) })
/** What was given to be kept is among it. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
const bytesOf = ({ state: { kept } }: ReturnType<typeof storageLikeOrcas>) => [...kept].reduce((all, [key, value]) => all + key.length + value.length, 0)

test('90 号：there is more than Orca has room for: what was looked at longest ago goes, and all of it together stays far below what a plugin may keep', async () => {
  const storage = storageLikeOrcas()
  const seen = seenIn(storage)
  seen.keeping()('names', page(10))
  for (let number = 1; number <= 40; number++) {
    await seen.look(`page ${number}`)
    seen.keeping()(`page ${number}`, page(20_000))
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  await seen.look('page 1')
  await seen.save()
  const next = seenIn(storage)
  assert.ok(await next.look('names'), 'what is for all of them stays')
  const there = await Promise.all(Array.from({ length: 40 }, async (_, index) => (await next.look(`page ${index + 1}`) ? index + 1 : 0)))
  assert.ok(there[0] === 1 && there[1] === 0 && there[39] === 40, there.join())
  assert.ok([...storage.state.kept.values()].reduce((all, value) => all + Buffer.byteLength(value), 0) < 1.6 * MB && bytesOf(storage) > 0)
})

test('90 号：one that is too large by itself is made smaller where that can be done, and is not kept otherwise; the ones beside it are', async () => {
  const storage = storageLikeOrcas()
  const seen = seenIn(storage)
  const keep = seen.keeping()
  for (const name of ['defects 1', 'page 1', 'page 2']) await seen.look(name)
  keep('defects 1', page(200_000), ({ at, note }) => ({ at, note: note.slice(0, note.length >> 1) }))
  keep('page 1', page(200_000))
  keep('page 2', page(10))
  await settled()
  await seen.save()
  const next = seenIn(storage)
  assert.deepEqual([(await next.look<ReturnType<typeof page>>('defects 1'))?.note.length, await next.look('page 1'), (await next.look<ReturnType<typeof page>>('page 2'))?.note.length], [50_000, null, 10])
})

test('90 号：the same is read again and again: it is written into the storage once, as Orca writes the whole of it each time', async () => {
  const storage = storageLikeOrcas()
  let written = 0
  const { set } = storage.orca.storage
  storage.orca.storage.set = async (key, value) => {
    if (key.endsWith('page 1')) written++
    return set(key, value)
  }
  const seen = seenIn(storage)
  await seen.look('page 1')
  for (let time = 0; time < 5; time++) {
    seen.keeping()('page 1', page(10))
    await settled()
    await seen.save()
  }
  assert.equal(written, 1)
})

test('90 号：Orca takes nothing more: what is read is still there, and that is all that is lost', async () => {
  const storage = storageLikeOrcas()
  storage.state.isFull = true
  const seen = seenIn(storage)
  await seen.look('page 1')
  seen.keeping()('page 1', page(10))
  await settled()
  assert.equal((await seen.look<ReturnType<typeof page>>('page 1'))?.note.length, 10)
  await seen.save()
  assert.equal(await seenIn(storage).look('page 1'), null)
})

test('90 号：a session follows the iteration, and defects are read for it that nobody has opened: they do not take the place of what 小李 looked at', async () => {
  const { project, number } = await looked()
  const other = here.feishu.put({ title: '没有打开过的' })
  await project.wholeDefect(here.ref(other))
  await project.stop()
  assert.deepEqual(keptHere().filter((key) => key.includes(' page ')).map((key) => key.endsWith(number)), [true])
})
