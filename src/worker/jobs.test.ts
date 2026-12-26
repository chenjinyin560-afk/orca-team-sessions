/** How long the worker keeps what it did and what came of it, in what Orca stores for the plugin. */
import { assert, mockHost, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Delivery, Failure, Job, Work } from '../protocol'
import * as main from '../worker'
import { Jobs, type Doers } from './jobs'
import { mountPlain, storageLikeOrcas } from './testing'

const DAY = 24 * 3_600_000
const NOT_SENT: Delivery = { outcome: 'not_sent', why: '那台电脑现在没有连上' }

const say = (text: string, messageId = `m ${text}`): Work => ({ kind: 'say', title: '修登录', id: 's1', text, messageId })
/** A message that did not arrive, this long ago. */
const undelivered = (text: string, ago: number): Job => ({
  id: `j ${text}`, about: `s1 m ${text}`, work: say(text), startedAt: Date.now() - ago - 1, endedAt: Date.now() - ago, state: 'failed', result: NOT_SENT, failure: { ok: false, kind: 'refused', text: NOT_SENT.why }
})
const connected = (place: string, ago: number): Job => ({ id: `j ${place}`, about: place, work: { kind: 'connect', title: place, place }, startedAt: Date.now() - ago - 1, endedAt: Date.now() - ago, state: 'done', result: null })
const wordsOf = ({ work }: Job) => (work.kind === 'say' ? work.text : work.title)

/** A worker's jobs on this storage, whose messages end as `how` says, and never without it. */
async function jobsOn(orca: OrcaWorkerApi, how?: Delivery): Promise<Jobs> {
  const doers = { say: () => (how ? Promise.resolve(how) : new Promise(() => {})), connect: async () => null } as unknown as Doers
  const jobs = new Jobs(orca, doers, () => {})
  await jobs.ready
  return jobs
}
const ended = async (jobs: Jobs) => {
  while (jobs.list().some(({ state }) => state === 'running')) await new Promise((resolve) => setTimeout(resolve, 0))
}

test('a message that did not arrive two days ago is there when Orca is opened again, with its words and its id, until its author takes it back; what else ended then is not told of any more', async () => {
  const old = [undelivered('周五说的', 2 * DAY), connected('ssh:old', 2 * DAY), connected('ssh:new', 1_000)]
  const host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' } }, storage: Object.fromEntries(old.map((job) => [`job ${job.id}`, job as never])) })
  let worker = await mountPlain(main, { host })
  try {
    assert.deepEqual((await worker.request('jobs.list')).map((job) => [wordsOf(job), job.about]), [['周五说的', 's1 m 周五说的'], ['ssh:new', 'ssh:new']])
    await worker.request('jobs.dismiss', { id: old[0].id })
    await worker.deactivate()
    worker = await mountPlain(main, { host })
    assert.deepEqual((await worker.request('jobs.list')).map((job) => [wordsOf(job), job.read]), [['周五说的', true], ['ssh:new', undefined]], 'nor does it go when it was read')
    await worker.request('jobs.dismiss', { id: old[0].id, takenBack: true })
    assert.deepEqual((await worker.request('jobs.list')).map(wordsOf), ['ssh:new'])
    await new Promise((resolve) => setTimeout(resolve, 20)) // until that is written down
  } finally {
    await worker.deactivate()
  }
  assert.deepEqual(Object.keys(host.data().storage).filter((key) => key.startsWith('job')), ['job j ssh:new'], 'other parts of the plugin have notes of their own there')
})

test('messages that did not arrive stay however many there are; of all else only the last thirty', async () => {
  const { orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca, NOT_SENT)
  for (let nth = 1; nth <= 40; nth++) {
    jobs.begin({ kind: 'connect', title: `电脑 ${nth}`, place: `ssh:${nth}` })
    jobs.begin(say(`第 ${nth} 句`))
    await ended(jobs)
  }
  const kinds = (all: Job[]) => [all.filter(({ work }) => work.kind === 'say').length, all.filter(({ work }) => work.kind === 'connect').length]
  assert.deepEqual([kinds(jobs.list()), wordsOf(jobs.list()[0])], [[40, 30], '第 1 句'])
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(kinds((await jobsOn(orca)).list()), [40, 30], 'and in the next worker')
})

test('long messages do not keep each other from being written down: together they are more than Orca takes as one value', async () => {
  const { orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca, NOT_SENT)
  for (let nth = 0; nth < 12; nth++) jobs.begin(say(`${nth}${'长'.repeat(9_999)}`, `m${nth}`))
  await ended(jobs)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal((await jobsOn(orca)).list().length, 12)
})

test('the same words are another message under another id, also while the first is on its way; under the same id it is the same one, which is not sent again once it has arrived', async () => {
  const { orca } = storageLikeOrcas()
  let jobs = await jobsOn(orca)
  const [first, second] = [jobs.begin(say('继续', 'm1')), jobs.begin(say('继续', 'm2'))]
  assert.deepEqual([first.id === second.id, jobs.list().map(({ about }) => about)], [false, ['s1 m1', 's1 m2']])
  assert.equal(jobs.begin(say('继续', 'm1')).id, first.id, 'asked for again while it is on its way')

  // The worker is started anew while both are on their way.
  await new Promise((resolve) => setTimeout(resolve, 5))
  jobs = await jobsOn(orca, { outcome: 'sent', why: '' })
  assert.deepEqual(jobs.list().map(({ about, state, failure }) => [about, state, failure?.kind]), [['s1 m1', 'failed', 'unsure'], ['s1 m2', 'failed', 'refused']], 'the second one was still behind it, and has not left')
  const again = jobs.begin(say('继续', 'm1'))
  await ended(jobs)
  assert.deepEqual(jobs.list().map(({ about, state }) => [about, state]), [['s1 m2', 'failed'], ['s1 m1', 'done']])
  assert.equal(jobs.begin(say('继续', 'm1')).id, again.id, 'whoever did not hear that it arrived hears it now')
})

test('one that is behind another can be taken back at once, and does not go in when that one is through; nothing that waits does once its author is about to leave', async () => {
  const { orca } = storageLikeOrcas()
  const [begun, ends]: [string[], (() => void)[]] = [[], []]
  const doers = {
    say: ({ text }: { text: string }, { signal }: { signal: AbortSignal }) => new Promise<Delivery>((resolve) => {
      if (signal.aborted) return resolve({ outcome: 'not_sent', why: '你不等了' })
      begun.push(text)
      ends.push(() => resolve({ outcome: 'sent', why: '' }))
    })
  } as unknown as Doers
  const jobs = new Jobs(orca, doers, () => {})
  await jobs.ready
  const [, second, third, fourth] = ['一', '二', '三', '四'].map((text) => jobs.begin(say(text)))
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
  await settled()
  assert.deepEqual(jobs.list().map(({ behind = false }) => behind), [false, true, true, true])
  jobs.stop(second!.id)
  await settled()
  assert.deepEqual([begun, jobs.list().map(({ state }) => state)], [['一'], ['running', 'failed', 'running', 'running']], 'while the first is still on its way')
  ends[0]!()
  await settled()
  assert.deepEqual([begun, jobs.list().find(({ id }) => id === third!.id)?.behind], [['一', '三'], undefined])
  jobs.stop(third!.id)
  jobs.stopWaiting()
  await settled()
  assert.deepEqual([begun, jobs.list().find(({ id }) => id === fourth!.id)?.state], [['一', '三'], 'failed'])
})

test('one that was taken out where it waited gets a new name with that, as its computer has had it under the old one', async () => {
  const jobs = await jobsOn(storageLikeOrcas().orca, { outcome: 'not_sent', why: '小李 把它删掉了，这条没有送进去', isTakenOut: true })
  jobs.begin(say('在吗', 'm1'))
  await ended(jobs)
  const [{ work, about, state }] = jobs.list()
  assert.ok(work.kind === 'say' && work.messageId !== 'm1' && about === `s1 ${work.messageId}` && state === 'failed', about)
})

test('what Orca did not write down is written with the next change, and an earlier try goes only once the new one is there', async () => {
  const { state, orca } = storageLikeOrcas()
  let jobs = await jobsOn(orca, NOT_SENT)
  jobs.begin(say('在吗'))
  await ended(jobs)
  await new Promise((resolve) => setTimeout(resolve, 5))
  state.isFull = true
  jobs.begin(say('在吗'))
  await ended(jobs)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual((await jobsOn(orca)).list().map(wordsOf), ['在吗'], 'its words are still there from the first try')
  state.isFull = false
  jobs.begin(say('还在吗'))
  await ended(jobs)
  await new Promise((resolve) => setTimeout(resolve, 5))
  jobs = await jobsOn(orca)
  assert.deepEqual([jobs.list().map(wordsOf), state.kept.size], [['在吗', '还在吗'], 2])
})

test('where Orca was closed between a new try and the end of the note of the old one, there is one message', async () => {
  const { state, orca } = storageLikeOrcas()
  const old = undelivered('在吗', 60_000)
  for (const job of [old, { ...old, id: 'j new', startedAt: Date.now(), state: 'running' }]) state.kept.set(`job ${job.id}`, JSON.stringify(job))
  const jobs = await jobsOn(orca)
  assert.deepEqual([jobs.list().map(({ id }) => id), [...state.kept.keys()]], [['j new'], ['job j new']])
})

test('what the plugin of before kept in one value is taken over once', async () => {
  const { state, orca } = storageLikeOrcas()
  state.kept.set('jobs', JSON.stringify([undelivered('在吗', 2 * DAY), connected('ssh:box', 1_000)]))
  assert.deepEqual((await jobsOn(orca)).list().map(wordsOf), ['在吗', 'ssh:box'])
  assert.deepEqual([...state.kept.keys()], ['job j 在吗', 'job j ssh:box'])
})

type Said = Extract<Work, { kind: 'say' }>
const TAKEN_OUT: Failure = { ok: false, kind: 'refused', text: '它在排队时，小李 把它删掉了，所以没有送进去' }
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

// Guards 766b64ec: under its old name, the computer that had it would take it for the same message and leave it out.
test('a message that came back from a queue is there once, however often that is told, with its words and a new name; one of which nobody knows keeps its name', async () => {
  const { orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca)
  for (let times = 0; times < 3; times++) assert.equal(await jobs.cameBack(say('一') as Said, TAKEN_OUT, 'card-1'), true)
  await jobs.cameBack(say('二') as Said, { ...TAKEN_OUT, kind: 'unsure', text: '不确定送到没有' }, 'card-2')
  const [one, two, ...more] = jobs.list()
  assert.deepEqual([wordsOf(one!), one!.state, one!.failure?.text, more], ['一', 'failed', TAKEN_OUT.text, []])
  assert.notEqual((one!.work as Said).messageId, 'm 一')
  assert.equal((two!.work as Said).messageId, 'm 二', 'sent once more under it, it does not get in twice')
  assert.deepEqual((await jobsOn(orca)).list().map(wordsOf), ['一', '二'], 'also in the next Orca')
})

// Guards 766b64ec: it was told as kept when it was not.
test('Orca does not write down what came back: whoever brought it hears that, its author reads it, and with room again it stays', async () => {
  const { state, orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca)
  state.isFull = true
  assert.equal(await jobs.cameBack(say('一') as Said, TAKEN_OUT, 'card-1'), false)
  await settle()
  assert.match(jobs.list()[0]!.failure!.text, /没能在这台电脑上记下来，关掉 Orca 以前先把它重发，或者复制走$/)
  state.isFull = false
  assert.equal(await jobs.cameBack(say('一') as Said, TAKEN_OUT, 'card-1'), true)
  assert.deepEqual([jobs.list().length, (await jobsOn(orca)).list().map(wordsOf)], [1, ['一']])
})

// Guards 445797ad: after a restart, nothing said any more that this one had come back already.
test('what came back is sent once more after Orca was opened again, before the server is asked what became of it: it does not come back a second time', async () => {
  const { orca } = storageLikeOrcas()
  await (await jobsOn(orca)).cameBack(say('一') as Said, TAKEN_OUT, 'card-1')
  await settle()
  const jobs = await jobsOn(orca, { outcome: 'sent', why: '' })
  jobs.begin(jobs.list()[0]!.work)
  await ended(jobs)
  assert.equal(await jobs.cameBack(say('一') as Said, TAKEN_OUT, 'card-1'), true, 'the note that it waited can go')
  assert.deepEqual(jobs.list().map(({ state }) => state), ['done'])
})

test('its author does not want to send what came back: told of it once more, it stays away', async () => {
  const { orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca)
  await jobs.cameBack(say('一') as Said, TAKEN_OUT, 'card-1')
  jobs.dismiss(jobs.list()[0]!.id, true)
  assert.deepEqual([await jobs.cameBack(say('一') as Said, TAKEN_OUT, 'card-1'), jobs.list()], [true, []])
})

test('one that waited came back as nobody knew what became of it: heard of later, it is said not to have gone in, under a new name, or is no question any more', async () => {
  const { orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca)
  const nobodyKnows: Failure = { ok: false, kind: 'unsure', text: '这个会话不再共享给你，或者已经从服务器删掉' }
  await jobs.cameBack(say('一') as Said, nobodyKnows, 'card-1')
  await jobs.cameBack(say('二') as Said, nobodyKnows, 'card-2')
  await jobs.cameBack(say('三') as Said, TAKEN_OUT, 'card-3')
  for (const { id } of jobs.list()) jobs.dismiss(id) // read, and still to be decided about
  const third = jobs.list()[2]
  for (const id of ['card-1', 'card-3', 'card-9']) jobs.heardOf(id, { fate: 'withdrawn', why: '小李 停止了共享' })
  jobs.heardOf('card-2', { fate: 'in', why: '' })
  const [first, second] = jobs.list()
  assert.deepEqual([first!.failure, first!.read, (first!.result as Delivery).outcome], [{ ok: false, kind: 'refused', text: '它在排队时，小李 停止了共享，所以没有送进去' }, undefined, 'not_sent'])
  assert.notEqual((first!.work as Said).messageId, 'm 一', 'the server takes that one for taken out')
  assert.deepEqual([second!.state, second!.failure, (second!.result as Delivery).outcome], ['done', undefined, 'sent'])
  assert.equal(jobs.list()[2], third, 'of this one it was known')
})

test('2 号: one that waited and then did not get in, as its computer saw, comes back under its own name: by that it is looked for first; heard of later as well', async () => {
  const { orca } = storageLikeOrcas()
  const jobs = await jobsOn(orca)
  const why = 'Claude 没有收到这句话，多半是它正好停下来问主人'
  await jobs.cameBack(say('一') as Said, { ok: false, kind: 'refused', text: why }, 'card-1', true)
  await jobs.cameBack(say('二') as Said, { ok: false, kind: 'unsure', text: '不知道' }, 'card-2')
  jobs.heardOf('card-2', { fate: 'unknown', why, isLost: true })
  assert.deepEqual(jobs.list().map(({ work, failure, result }) => [(work as Said).messageId, failure, result]), ['m 一', 'm 二'].map((name) => [name, { ok: false, kind: 'refused', text: why }, { outcome: 'not_sent', why, isLost: true }]))
})

/** Messages whose work never ends by itself, and stands as this says. */
const standing = (how: object) => {
  const signals: AbortSignal[] = []
  const say = (_: unknown, { stands, signal }: { stands: (how: object) => void; signal: AbortSignal }) => {
    signals.push(signal)
    stands(how)
    return new Promise(() => {})
  }
  return { signals, doers: { say } as unknown as Doers }
}
const written = () => new Promise((resolve) => setTimeout(resolve, 20))

// Read as “not sent”, its author sends it once more under another name, and it is in there twice.
test('the network goes away around a message, and then Orca is closed: opened again, only one that never left is said not to be sent; of one that was on its way, nobody knows', async () => {
  const outcomes: (string | undefined)[] = []
  for (const how of [{ waits: true, away: 'server' }, { away: 'server' }] as const) {
    const { orca } = storageLikeOrcas()
    const before = new Jobs(orca, standing(how).doers, () => {})
    await before.ready
    before.begin(say('断网时说的'))
    await written()
    outcomes.push(...(await jobsOn(orca)).list().map(({ result }) => (result as Delivery | undefined)?.outcome))
  }
  assert.deepEqual(outcomes, ['not_sent', 'unsure'])
})

test('an administrator removes 小王 while a message of theirs waits for the network: it is given up, and is not brought to whichever server they join next', async () => {
  const [{ signals, doers }, { state, orca }] = [standing({ waits: true, away: 'server' }), storageLikeOrcas()]
  const jobs = new Jobs(orca, doers, () => {})
  await jobs.ready
  jobs.begin(say('写给原来那个团队的'))
  await written()
  assert.deepEqual(signals.map(({ aborted }) => aborted), [false])
  await jobs.clear()
  assert.deepEqual([signals.map(({ aborted }) => aborted), jobs.list(), [...state.kept.keys()]], [[true], [], []])
})
