/** Writing into a session from its page: the box and what it says, sending, what stays when a message did not arrive, drafts, and why there is no box. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job, NoBox, Session, Work } from '../../protocol'
import { ann, fail, joined, open, opening, sample, session, teamView, type Answers, type Page } from './kit'
import { messenger, pageOf, talk, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const two = () => opening(joined, teamView({ sessions: [session({ id: 's1', title: '会话甲' }), session({ id: 's2', title: '会话乙' })] }))
const one = (about: Partial<Session>) => ({ 'panel.open': opening(joined, teamView({ sessions: [session(about)] })) })

async function opened(special: Answers = {}, storage: Record<string, unknown> = {}): Promise<Page> {
  page = await open({ answers: sample({ 'session.page': talk(), ...special }), storage })
  await page.click('[data-key="s1"]')
  return page
}
const box = () => page.find('发话') as HTMLTextAreaElement | null
const send = () => page.key('发话', 'Enter', { ctrlKey: true })
type Say = Extract<Work, { kind: 'say' }>
const starts = () => page.asked.filter(([name]) => name === 'jobs.start').map(([, input]) => input as Say)
const foot = () => page.root.querySelector('.foot')?.textContent ?? ''
/** What the line over the box says to whoever points at it. */
const about = () => page.root.querySelector('.foot .hint')?.getAttribute('title') ?? ''
const toasts = () => [...page.root.querySelectorAll('.toast')].map((toast) => toast.textContent)
/** The messages that stand under the conversation because it does not show them yet: the words of each, and what became of it. */
const outgoing = () => [...page.root.querySelectorAll('.delivery')].map((delivery) => [delivery.parentElement!.querySelector('.words')?.textContent, delivery.querySelector('span')?.textContent])
/** Its box has the focus. */
const isInBox = () => page.root.ownerDocument.activeElement === box()

test('the box says whose agent the words go to and what happens to them there; Enter sends them, as in Orca, and neither one with Shift nor one that picks a word does', async () => {
  const worker = messenger()
  await opened(worker.answers)
  assert.equal(box()?.getAttribute('placeholder'), '写一句话，回车发送，Shift+回车换行')
  assert.ok(foot().includes('会送进 博 的 Claude，用他的电脑和额度。'), foot())
  assert.equal(about(), '以你的名字发出。它会不会先问他，这里看不出来。', 'more of that is there for whoever points at it')
  assert.equal((page.find('发送') as HTMLButtonElement).disabled, true, 'nothing to send yet')

  await page.type('发话', '再跑一遍')
  await page.key('发话', 'Enter', { shiftKey: true })
  const Key = (page.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent
  box()!.dispatchEvent(Object.assign(new Key('keydown', { key: 'Enter', bubbles: true }), { isComposing: true }))
  await page.tick(0)
  assert.deepEqual(starts(), [])

  await page.key('发话', 'Enter')
  const [{ messageId, ...said }] = starts()
  assert.deepEqual([said, typeof messageId], [{ kind: 'say', title: '修登录', id: 's1', text: '再跑一遍' }, 'string'], 'the words as they are, and the id that the message has from now on')
  await send()
  assert.equal(starts().length, 1, 'there is nothing in the box to be sent twice')
})

test('how to send is said in the empty box, and by the button all the while', async () => {
  await opened()
  assert.equal(page.find('发送')?.title, 'Enter')
  await page.type('发话', '再跑')
  assert.equal(page.find('发送')?.title, 'Enter')
})

test('what is sent stands under the conversation at once, and the box is empty for the next words, which can be sent while the first are on their way', async () => {
  const worker = messenger()
  let answer!: (job: unknown) => void
  await opened({ ...worker.answers, 'jobs.start': () => new Promise((resolve) => { answer = resolve }) })
  await page.type('发话', '再跑一遍')
  await send()
  assert.deepEqual([box()!.value, outgoing()], ['', [['再跑一遍', '正在送…']]], 'before the worker has said anything')
  answer((worker.answers['jobs.start'] as (work: unknown) => unknown)(starts()[0]))
  await page.tick(0)
  assert.deepEqual(outgoing(), [['再跑一遍', '正在送…']])

  page.answers['jobs.start'] = worker.answers['jobs.start']
  await page.type('发话', '再看看日志')
  await send()
  assert.deepEqual([starts().length, box()!.value, outgoing()], [2, '', [['再跑一遍', '正在送…'], ['再看看日志', '排队中，等上一条送到']]])
  await page.type('发话', '写到一半')
  await worker.end({ outcome: 'sent', why: '' }, '再跑一遍')
  await page.post({ what: 'jobs' })
  assert.deepEqual([box()!.value, outgoing().map(([words]) => words)], ['写到一半', ['再跑一遍', '再看看日志']], 'what is typed meanwhile is not touched')
})

test('words that the worker does not even begin with are in the box again, and it is said why', async () => {
  const worker = messenger()
  let answer!: (answered: unknown) => void
  await opened({ ...worker.answers, 'jobs.start': () => new Promise((resolve) => { answer = resolve }) })
  await page.type('发话', '在吗')
  await send()
  await page.type('发话', '还有一句')
  answer(fail('not_joined', '还没有加入团队'))
  await page.tick(0)
  assert.deepEqual([box()!.value, outgoing()], ['还有一句\n\n在吗', []])
  assert.ok(toasts()[0]?.includes('「修登录」：还没有加入团队'), String(toasts()))
})

test('after sending, the next words can be typed at once: the box has the focus, also when the button was pressed', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '再跑一遍')
  page.find('发送')!.focus()
  await page.click('发送')
  assert.ok(isInBox())
  const pressed = new (page.root.ownerDocument.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('mousedown', { bubbles: true, cancelable: true })
  page.find('发送')!.dispatchEvent(pressed)
  assert.equal(pressed.defaultPrevented, true, 'a press on it does not take the focus from the box')
})

test('a long text is not cut off without a word: how much there is too much is said, and it cannot be sent until that is gone', async () => {
  await opened()
  await page.type('发话', '长'.repeat(13_200))
  assert.equal(box()!.value.length, 13_200)
  assert.equal(box()!.getAttribute('maxlength'), null, 'a real page would drop the rest while it is pasted')
  assert.ok(foot().includes('超过一万字了，多了 3200 个字。删掉一些才能发。') && (page.find('发送') as HTMLButtonElement).disabled, foot())
  await page.type('发话', '长'.repeat(10_000))
  assert.ok(!foot().includes('超过一万字') && !(page.find('发送') as HTMLButtonElement).disabled, foot())
})

test('a message that arrived stands under the conversation, until the conversation shows it', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '再跑一遍')
  await page.click('发送')
  await worker.end({ outcome: 'sent', why: '' })
  await page.post({ what: 'jobs' })
  assert.deepEqual([outgoing(), toasts()], [[['再跑一遍', '已送进会话，等 Claude 回答。']], []])
  assert.deepEqual([page.count('jobs.dismiss'), worker.jobs()], [1, []], 'the worker need not keep it any longer')

  page.answers['session.page'] = pageOf([turn('t6', '再跑一遍', { by: ann }), ...talk().turns])
  await page.post({ what: 'items', sessionId: 's1' })
  assert.deepEqual([page.text().split('再跑一遍').length - 1, page.shows('已送进会话')], [2, false], 'once in the conversation, as the turn before it said the same')
})

test('into one’s own session it just says send: nobody else is told, and nothing runs on someone else’s computer', async () => {
  page = await open({ answers: sample({ ...one({ mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', composer: { kind: 'own' } }), 'session.page': talk() }) })
  await page.click('[data-key="ann/own"]')
  assert.equal(box()?.getAttribute('placeholder'), '写一句话，回车发送，Shift+回车换行')
  assert.ok(page.find('发送') && foot().includes('会送进你的 Claude。') && !foot().includes('额度') && about() === '', foot())
  await page.type('发话', '照这个改：\nif ok:')
  assert.ok(foot().includes('发到终端里，换行会变成空格。'), foot())
})

/** Sends this, and it does not get in. */
async function notSent(worker: ReturnType<typeof messenger>, words: string): Promise<void> {
  await page.type('发话', words)
  await send()
  await worker.end({ outcome: 'not_sent', why: '对方的 Orca 没有及时打开这个会话，这条没有送进去' })
  await page.post({ what: 'jobs' })
}

test('a message that did not get in stands under the conversation with the reason, whatever is sent after it, and can be sent again as it is', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await notSent(worker, '在吗')
  const why = '没送到：对方的 Orca 没有及时打开这个会话，这条没有送进去'
  assert.deepEqual([outgoing(), box()!.value, toasts()], [[['在吗', why]], '', []], 'said once, where it happened')
  assert.deepEqual([page.count('jobs.dismiss'), worker.jobs().map(({ read }) => read)], [1, [true]], 'it was read here, and the worker keeps it')
  await page.post({ what: 'jobs' })
  assert.deepEqual([outgoing().length, toasts()], [1, []], 'it stays, and is not told again')

  await page.type('发话', '另一句')
  await send()
  assert.deepEqual(outgoing(), [['在吗', why], ['另一句', '正在送…']])
  await page.click('重试')
  assert.deepEqual(starts().at(-1), starts()[0], 'the same message, under its id')
  assert.deepEqual(outgoing(), [['另一句', '正在送…'], ['在吗', '排队中，等上一条送到']])
})

test('a message that did not get in can be changed: its words are in the box again, under what was typed there; or it is not to be sent any more', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await notSent(worker, '在吗')
  await page.type('发话', '还有一句')
  await page.click('编辑')
  assert.deepEqual([box()!.value, outgoing(), isInBox()], ['还有一句\n\n在吗', [], true])
  await page.post({ what: 'jobs' })
  assert.deepEqual([worker.jobs(), outgoing()], [[], []], 'the worker need not keep the words any longer')

  await notSent(worker, '算了')
  await page.click('删除')
  assert.deepEqual([box()!.value, outgoing()], ['', []])
})

test('the same words sent again while the first are on their way are a message of their own, and both go', async () => {
  const worker = messenger()
  await opened(worker.answers)
  for (let nth = 0; nth < 2; nth++) {
    await page.type('发话', '继续')
    await send()
  }
  assert.deepEqual([box()!.value, outgoing()], ['', [['继续', '正在送…'], ['继续', '排队中，等上一条送到']]])
  assert.equal(new Set(starts().map(({ messageId }) => messageId)).size, 2)
  await worker.end({ outcome: 'sent', why: '' })
  await page.post({ what: 'jobs' })
  assert.equal(outgoing().length, 2, 'each of them stands there until the conversation shows it')
  page.answers['session.page'] = pageOf([turn('t6', '继续', { by: ann }), ...talk().turns])
  await page.post({ what: 'items', sessionId: 's1' })
  assert.equal(outgoing().length, 1)
})

test('words that were taken back and not changed are the message they were; changed, or typed after it was given up, they are a new one', async () => {
  const worker = messenger()
  await opened(worker.answers)
  const idOf = (nth: number) => starts().at(nth)!.messageId
  await notSent(worker, '在吗')
  await page.click('编辑')
  await page.type('发话', '在吗，好了没有')
  await page.type('发话', '在吗')
  await send()
  assert.equal(idOf(-1), idOf(0), 'as it may have arrived, a computer must be able to tell that it is the same')
  await worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上' })
  await page.post({ what: 'jobs' })
  await page.click('编辑')
  await notSent(worker, '在吗，好了没有')
  assert.notEqual(idOf(-1), idOf(0))
  await page.click('删除')
  await page.type('发话', '在吗，好了没有')
  await send()
  assert.notEqual(idOf(-1), idOf(-2))
  assert.deepEqual(outgoing(), [['在吗，好了没有', '正在送…']])
})

test('when the worker’s answer is lost, the message stands where it was: once, if the worker has it; if nobody knows, it says so and is sent again as the same one', async () => {
  const worker = messenger()
  const lost = (code = 'unavailable') => { throw Object.assign(new Error('no answer'), { code }) }
  const start = worker.answers['jobs.start'] as (work: unknown) => Promise<unknown>
  await opened({ ...worker.answers, 'jobs.start': async (work: unknown) => { await start(work); return lost('timeout') } })
  await page.type('发话', '在吗')
  await send()
  assert.deepEqual([box()!.value, outgoing(), toasts()], ['', [['在吗', '正在送…']], []], 'the worker says that it is on its way')

  page.answers['jobs.start'] = () => lost() // as when the worker ends before it has answered
  await page.type('发话', '还在吗')
  await send()
  const unsure = '不确定送到没有：插件的后台程序没有回答。再发一次的话，要是上一句其实进去了，AI 会听到两遍。'
  assert.deepEqual([box()!.value, outgoing(), toasts()], ['', [['在吗', '正在送…'], ['还在吗', unsure]], []])
  page.answers['jobs.start'] = start
  await page.click('再发一次')
  assert.deepEqual(outgoing(), [['在吗', '正在送…'], ['还在吗', '排队中，等上一条送到']])
  assert.equal(starts().at(-1)!.messageId, starts().at(-2)!.messageId)
  assert.equal(worker.jobs().length, 2)
})

test('words that are in the box again here and are sent again from another panel are no draft any more', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await notSent(worker, '在吗')
  await page.click('编辑')
  await (worker.answers['jobs.start'] as (work: unknown) => Promise<unknown>)(starts()[0])
  await page.post({ what: 'jobs' })
  assert.deepEqual([box()!.value, outgoing()], ['', [['在吗', '正在送…']]])
})

test('when nobody knows whether a message got in, it can be sent once more, and it says what that can lead to; its computer finds it there: then it is said to be in, and not sent again', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await send()
  await worker.end({ outcome: 'unsure', why: '那台电脑断开了，不确定送到没有' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(outgoing(), [['在吗', '那台电脑断开了，不确定送到没有。再发一次的话，要是上一句其实进去了，AI 会听到两遍。']])

  await page.click('再发一次')
  assert.ok((worker.jobs()[0]!.work as { ago?: number }).ago! >= 0, 'its computer hears when that was: it can have been started anew since')
  await worker.end({ outcome: 'repeated', why: '' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(toasts().map((text) => text?.includes('这条之前已经送到了，没有再送一遍。')), [true])
  assert.deepEqual(outgoing(), [['在吗', '已送进会话，等 Claude 回答。']], 'until the conversation shows it')
})

// Guards: the fourth round of exploring (12-25): it said 已送进会话, or that nobody knows, for as long as its author looked, and nothing sent it again.
test('2 号: its computer saw that it did not get in: it says so with why, and 重试 sends it; what nobody knew becomes that by itself', async () => {
  const worker = messenger()
  const why = 'Claude 没有收到这句话，多半是它正好停下来问 博'
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await send()
  await worker.end({ outcome: 'unsure', why: '话已经交给 Claude 了，会话里还没有看到它，不确定送到没有' })
  await page.post({ what: 'jobs' })
  assert.ok(page.find('再发一次') && !page.find('重试') && page.find('编辑') && page.find('删除'), page.text())
  worker.lost('在吗', why)
  await page.post({ what: 'jobs' })
  assert.deepEqual(outgoing(), [['在吗', `没送进去：${why}`]])
  assert.ok(page.find('重试') && !page.find('再发一次') && page.find('编辑') && page.find('删除'), page.text())
  await page.click('重试')
  assert.deepEqual([outgoing(), starts().length, starts()[1]!.messageId], [[['在吗', '正在送…']], 2, starts()[0]!.messageId])
  await worker.end({ outcome: 'sent', why: '' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(outgoing(), [['在吗', '已送进会话，等 Claude 回答。']])
})

for (const isElsewhere of [false, true]) {
  test(`when nobody knew whether a message got in, and its computer says later that it did, nothing is left of the question${isElsewhere ? ', nor on top, where it was asked as another session was open' : ''}`, async () => {
    // Guards: the second round of exploring: it stood in the conversation and once more under that, with 重试, until its author deleted it.
    const worker = messenger()
    await opened({ ...worker.answers, 'panel.open': two(), 'session.get': ({ id }: { id: string }) => session({ id }) })
    await page.type('发话', '在吗')
    await send()
    if (isElsewhere) await page.click('[data-key="s2"]')
    await worker.end({ outcome: 'unsure', why: '那台电脑断开了，不确定送到没有' })
    await page.post({ what: 'jobs' })
    assert.equal(isElsewhere ? toasts().length : outgoing().length, 1)
    worker.arrived('在吗')
    await page.post({ what: 'jobs' })
    assert.deepEqual(toasts(), [])
    if (isElsewhere) await page.click('[data-key="s1"]')
    assert.ok(!page.find('重试') && !page.find('再发一次') && !page.shows('不确定'), page.text())
    assert.deepEqual(worker.jobs(), [], 'nobody has to decide about it any more')
  })
}

test('a message that waits for Claude to rest says so and why, and it can be called off, also while Claude asks its owner: its words are in the box again then', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await send()
  worker.wait()
  await page.post({ what: 'jobs' })
  const [[words, note]] = outgoing()
  assert.deepEqual([words, box()!.value], ['在吗', ''])
  assert.ok(note?.startsWith('还没送出去。等 博 的 Claude 停下来，会自动送进去：它正在干活，随时可能要主人确认，现在送会被当成点了“同意”。'), String(note))

  page.answers['panel.open'] = opening(joined, teamView({ sessions: [session({ state: 'waiting', composer: { kind: 'none', why: 'waiting' } })] }), worker.jobs())
  await page.post({ what: 'sessions', mine: false })
  await page.tick(3_000)
  assert.ok(box() === null && foot().includes('只有 博 本人能确认') && page.shows('还没送出去'), foot())
  const [{ id }] = worker.jobs()
  await page.click('不送了')
  await page.post({ what: 'jobs' })
  assert.deepEqual([page.last('jobs.stop'), page.last('jobs.dismiss'), outgoing()], [{ id }, { id, takenBack: true }, []])
  assert.ok(foot().includes('你写了一半的话还留着。'), foot())
})

test('where nothing can be written there is no box, and it says why and what to do about it', async () => {
  const cases: [why: NoBox, about: Partial<Session>, words: string][] = [
    ['view', { canEdit: false, role: 'view' }, '只能看。要发话，请 博 在共享设置里选“还能往里发话”。'],
    ['waiting', { state: 'waiting' }, '只有 博 本人能确认，别人不能替他点，也不能往里发话。'],
    ['disconnected', { state: 'closed', disconnected: true }, '那台电脑已经断开，话送不到。要发的话，请 博 重新连接那台电脑。'],
    ['outside', {}, '这个会话开着，但 Orca 没有说它在哪个终端里，话送不进去。直接到那个终端里说就行。'],
    ['several', {}, '这个会话在 Orca 里开着不止一处，不知道该送到哪一处。']
  ]
  for (const [why, about, words] of cases) {
    await opened(one({ ...about, composer: { kind: 'none', why } }))
    assert.deepEqual([box(), page.root.querySelector('.foot textarea, .foot button')], [null, null], why)
    assert.ok(foot().includes(words), `${why}: ${foot()}`)
    page.close()
  }
  await opened(one({ canEdit: false, composer: { kind: 'none', why: 'view' } }), { 'draft s1': { text: '写了一半' } })
  assert.ok(foot().includes('你写了一半的话还留着。'), foot())
})

test('2 号: while the agent waits for its owner a colleague can write all the same: it says that this waits, and it is sent as any other', async () => {
  const worker = messenger()
  await opened({ ...worker.answers, ...one({ state: 'waiting', doing: { name: 'Bash', about: 'npm run db:migrate' }, composer: { kind: 'direct', waits: true } }) })
  assert.ok(box() && foot().includes('它在等 博 批准。你写的先排着，他处理完就送进去。') && !page.find('立即发送'), foot())
  await page.type('发话', '跑完告诉我')
  await send()
  assert.deepEqual(starts().map(({ text }) => text), ['跑完告诉我'])
})

// As with a team server from before, which does not keep it.
test('a message that was refused is said to be, also when the reason has taken the box away: Claude waits for its owner', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '我同意，跑吧')
  await send()
  await worker.end({ outcome: 'not_sent', why: '这个会话正在等 博 确认一步操作，确认之后才能送消息' })
  page.answers['panel.open'] = opening(joined, teamView({ sessions: [session({ state: 'waiting', composer: { kind: 'none', why: 'waiting' } })] }), worker.jobs())
  await page.post({ what: 'jobs' })
  await page.post({ what: 'sessions', mine: false })
  await page.tick(3_000)
  assert.deepEqual(outgoing(), [['我同意，跑吧', '你这句话没有送进去，以后也不会自己补送：这个会话正在等 博 确认一步操作，确认之后才能送消息']])
  assert.ok(box() === null && foot().includes('只有 博 本人能确认'), foot())
})

test('each session has its own draft and its own trouble: nothing of one shows in another', async () => {
  const worker = messenger()
  page = await open({ answers: sample({ ...worker.answers, 'panel.open': two(), 'session.page': talk() }) })
  await page.click('[data-key="s1"]')
  await page.type('发话', '给甲的话')
  await page.click('[data-key="s2"]')
  assert.equal(box()!.value, '')
  await page.type('发话', '给乙的话')
  await page.click('[data-key="s1"]')
  assert.deepEqual([box()!.value, foot().includes('这是你上次写了没发的话。')], ['给甲的话', true])
  await page.type('发话', '给甲的话，改过')
  assert.ok(!foot().includes('上次写了没发'), 'touched, it is this visit’s')

  // Sent from the first session, it fails while the second one is on screen.
  await send()
  await page.click('[data-key="s2"]')
  await worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(toasts().map((text) => text?.includes('发到「会话甲」的那句话没发出去：那台电脑现在没有连上')), [true], 'whoever is elsewhere reads on top which session it was')
  assert.deepEqual([box()!.value, outgoing()], ['给乙的话', []])
  await page.click('知道了')
  assert.deepEqual([toasts(), worker.jobs().map(({ read }) => read)], [[], [true]])
  await page.post({ what: 'jobs' }) // the worker says that what it keeps has changed
  await page.click('[data-key="s1"]')
  assert.deepEqual([outgoing(), box()!.value], [[['给甲的话，改过', '没送到：那台电脑现在没有连上']], ''])
  assert.deepEqual(toasts(), [], 'and it is not told a second time')
})

// Found by whoever used it for a day (12-25): the words stood there, and nobody said that they could go by now.
test('the computer was not connected when it was sent: once it is, whoever is elsewhere is told once, and gets there with one press; whoever is there reads it under the words', async () => {
  const worker = messenger()
  const [there, other] = [session({ id: 's1', title: '会话甲' }), session({ id: 's2', title: '会话乙' })]
  let now: Session = { ...there, state: 'closed', lastState: 'idle' }
  const told = () => [...page.root.querySelectorAll('.toast span')].map((toast) => toast.textContent)
  page = await open({ answers: sample({ ...worker.answers, 'panel.open': () => opening(joined, teamView({ sessions: [now, other] }), worker.jobs()), 'session.get': ({ id }: { id: string }) => ({ ...(id === 's1' ? now : other), grants: [] }), 'session.page': talk() }) })
  await page.click('[data-key="s1"]')
  await page.type('发话', '你那边断了吗')
  await send()
  await worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上', isAway: true })
  await page.post({ what: 'jobs' })
  await page.click('[data-key="s2"]')
  await page.post({ what: 'sessions', mine: false })
  await page.tick(10_000)
  assert.deepEqual(told(), [], 'it is not there yet')
  now = there
  await page.post({ what: 'sessions', mine: false })
  await page.tick(10_000)
  assert.deepEqual(told(), ['博 的电脑连上了，你发到「会话甲」的那句话还没送进去。'])
  await page.click('去看看')
  assert.deepEqual([outgoing(), told()], [[['你那边断了吗', '没送到：刚才 博 的电脑没连上。现在连上了，点“重试”就送进去。']], []])
  await page.click('[data-key="s2"]')
  await page.post({ what: 'sessions', mine: false })
  await page.tick(10_000)
  assert.deepEqual(told(), [], 'once')
})

test('a message that the worker has not answered yet stands in its session when one comes back to it, and in no other', async () => {
  const worker = messenger()
  let go!: () => void
  const waiting = new Promise<void>((resolve) => { go = resolve })
  const start = worker.answers['jobs.start'] as (work: unknown) => Promise<unknown>
  await opened({ ...worker.answers, 'panel.open': two(), 'jobs.start': async (work: unknown) => { await waiting; return start(work) } })
  await page.type('发话', '再跑一遍')
  await send()
  await page.click('[data-key="s2"]')
  assert.deepEqual(outgoing(), [])
  await page.click('[data-key="s1"]')
  assert.deepEqual([outgoing(), box()!.value], [[['再跑一遍', '正在送…']], ''])
  await page.click('[data-key="s2"]')
  go()
  await page.tick(0)
  await worker.end({ outcome: 'sent', why: '' })
  await page.post({ what: 'jobs' })
  await page.click('[data-key="s1"]')
  assert.deepEqual(outgoing(), [['再跑一遍', '已送进会话，等 Claude 回答。']], 'and once it has arrived, until the conversation shows it')
})

test('a message that ended while the panel was closed: one that arrived is in the conversation, one that did not stands under it', async () => {
  const sent = (state: Job['state'], text: string): Job => ({
    id: 'j9', about: 's1 m', work: { kind: 'say', title: '修登录', id: 's1', text, messageId: 'm' }, startedAt: 1, endedAt: 2, state,
    ...(state === 'done' ? { result: { outcome: 'sent', why: '' } } : { result: { outcome: 'unsure', why: 'Orca 在中途关掉了，不知道这件事做完没有' }, failure: { ok: false, kind: 'unsure', text: 'Orca 在中途关掉了，不知道这件事做完没有' } })
  })
  const kept = { panel: { tab: 'team', open: 's1' } }
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), [sent('done', '在吗')]), 'session.page': talk() }), storage: structuredClone(kept) })
  assert.deepEqual([outgoing(), page.last('jobs.dismiss'), toasts()], [[], { id: 'j9' }, []])
  page.close()

  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), [sent('failed', '在吗')]), 'session.page': talk() }), storage: structuredClone(kept) })
  assert.deepEqual(outgoing().map(([words, note]) => [words, note?.startsWith('不确定送到没有：Orca 在中途关掉了')]), [['在吗', true]])
  assert.deepEqual(toasts(), [], 'in its session it is said where it stands, not on top as well')
})

test('with the keyboard alone: Enter opens the row, the words are typed and sent with Ctrl+Enter, and Escape goes back to the row', async () => {
  const worker = messenger()
  page = await open({ answers: sample({ ...worker.answers, 'session.page': talk() }) })
  const row = page.find('[data-key="s1"]')!
  row.focus()
  await page.key('[data-key="s1"]', 'Enter')
  await page.type('发话', '好了吗')
  await send()
  assert.equal(starts().length, 1)
  await page.key('发话', 'Escape')
  assert.deepEqual([page.panel.store.get().open, page.root.ownerDocument.activeElement?.getAttribute('data-key')], [null, 's1'])
  await page.key('[data-key="s1"]', 'Enter')
  assert.deepEqual(outgoing(), [['好了吗', '正在送…']], 'what is on its way still says so')
})

test('before a colleague sends, the box says whether the agent there asks its owner first, and not any more once that is not known', async () => {
  let now = session({ state: 'idle', mode: 'bypassPermissions' })
  await opened({ 'panel.open': () => opening(joined, teamView({ sessions: [now] })), 'session.get': () => now })
  assert.ok(foot().includes('用他的电脑和额度；它会直接做，不问他。'), foot())
  now = session({ state: 'idle' })
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.ok(about().endsWith('它会不会先问他，这里看不出来。'), about())
})

test('a message that is refused because the agent has just come to wait for its owner is said not to have gone in, with its words; once the owner has allowed the step it can be sent again', async () => {
  const worker = messenger()
  let now = session({ state: 'working' })
  await opened({ ...worker.answers, 'panel.open': () => opening(joined, teamView({ sessions: [now] }), worker.jobs()), 'session.get': () => now })
  await page.type('发话', '我同意，跑吧')
  await send()
  now = session({ state: 'waiting', doing: { name: 'Bash', about: 'npm run db:migrate' }, composer: { kind: 'none', why: 'waiting' } })
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.deepEqual([outgoing(), box()], [[['我同意，跑吧', '正在送…']], null])
  await worker.end({ outcome: 'not_sent', why: '这个会话正在等 博 确认一步操作，确认之后才能送消息' })
  await page.post({ what: 'jobs' })
  assert.deepEqual([outgoing(), Boolean(page.find('删除')), page.find('重试')], [[['我同意，跑吧', '你这句话没有送进去，以后也不会自己补送：这个会话正在等 博 确认一步操作，确认之后才能送消息']], true, null], 'there is no box to take it back into, and to try again would not help')
  assert.ok(foot().includes('只有 博 本人能确认') && !foot().includes('写了一半'), foot())
  now = session({ state: 'idle' })
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.deepEqual([outgoing(), box()!.value, Boolean(page.find('重试'))], [[['我同意，跑吧', '没送到：这个会话正在等 博 确认一步操作，确认之后才能送消息']], '', true])
})
