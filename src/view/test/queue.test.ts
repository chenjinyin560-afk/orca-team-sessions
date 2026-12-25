/** What waits to get into the session that is open: the list over the box, and what can be done with each message in it. */
import { afterEach, assert, test } from 'orca/testing'
import type { Queue, QueueAsk, QueueEntry, Session } from '../../protocol'
import { ann, bob, cat, fail, focusElsewhere, held, joined, NOON, open, opening, sample, session, settle, teamView, type Answers, type Page } from './kit'
import { messenger, talk } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const ALL: QueueEntry['may'] = ['now', 'move', 'edit', 'delete']
const entry = (id: string, more: Partial<QueueEntry> = {}): QueueEntry => ({ id, place: 'queue', by: bob, text: `${id} 说的话`, at: NOON - 120_000, may: [], ...more })
const mine = (id: string, more: Partial<QueueEntry> = {}) => entry(id, { by: ann, may: ALL, ...more })
const listed = (entries: QueueEntry[], more: Partial<Extract<Queue, { kind: 'listed' }>> = {}): Queue => ({ kind: 'listed', entries, paused: null, mayResume: false, wentFirst: [], ...more })
const working = (about: Partial<Session> = {}) => ({ 'panel.open': opening(joined, teamView({ sessions: [session({ state: 'working', ...about })] })) })

async function opened(queue: Queue | Answers[string], special: Answers = {}): Promise<Page> {
  page = await open({ answers: sample({ 'session.page': talk(), 'session.queue': queue, 'session.queueAct': { done: 'done' }, ...working(), ...special }) })
  await page.click('[data-key="s1"]')
  return page
}
const list = () => page.root.querySelector('.queue')
const rows = () => [...page.root.querySelectorAll<HTMLElement>('.wait')]
const said = () => rows().map((row) => row.textContent!.replace(/\s+/g, ' ').trim())
const buttons = (nth: number) => [...rows()[nth]!.querySelectorAll('button')].map((one) => one.getAttribute('aria-label') ?? one.textContent)
const acts = () => page.asked.filter(([name]) => name === 'session.queueAct').map(([, input]) => input as QueueAsk)
const toasts = () => [...page.root.querySelectorAll('.toast')].map((toast) => toast.textContent)
const now = async (queue: Queue) => {
  page.answers['session.queue'] = queue
  await page.post({ what: 'queue', sessionId: 's1' })
}
const inRow = (id: string, button: string) => {
  const found = [...page.root.querySelectorAll<HTMLButtonElement>(`[data-entry="${id}"] button`)].find((one) => (one.getAttribute('aria-label') ?? one.textContent) === button)
  if (!found) throw new Error(`no ${button} in ${id}: ${said()}`)
  return found
}
const press = async (id: string, button: string) => {
  inRow(id, button).click()
  await settle()
}

test('nothing waits: there is no list; one that waits appears, moves and goes without anything being pressed', async () => {
  await opened(listed([]))
  assert.equal(list(), null)
  await now(listed([entry('a'), mine('b')]))
  assert.deepEqual(rows().map((row) => `${row.querySelector('.nth')!.textContent} ${row.querySelector('.who')!.textContent}：${row.querySelector('.words')!.textContent}`), ['1 博：a 说的话', '2 我：b 说的话'])
  assert.ok(said()[0]!.includes('2 分钟前'))
  await now(listed([mine('b'), entry('a')]))
  assert.ok(said()[0]!.startsWith('1我'))
  await now(listed([entry('a')]))
  assert.equal(rows().length, 1)
  await now(listed([]))
  assert.equal(list(), null)
})

test('whoever may do nothing with a message has no button for it; what they may, they can press', async () => {
  await opened(listed([entry('a'), mine('b'), entry('c', { by: null, from: 'agent', text: '来信' })]))
  assert.deepEqual([buttons(0), buttons(1), buttons(2)], [[], ['重新排序消息', '移到最前', '编辑消息', '删除', '立即发送'], []])
  await press('b', '立即发送')
  await press('b', '移到最前')
  await press('b', '删除')
  assert.deepEqual(acts(), [{ id: 's1', act: 'now', entry: 'b' }, { id: 's1', act: 'move', entry: 'b' }, { id: 's1', act: 'delete', entry: 'b' }])
  assert.equal(page.count('session.queue'), 4, 'each time the list is read anew: it shows only what is so')
})

test('one that only may look sees all of it and has nothing to press, but the head', async () => {
  await opened(listed([entry('a'), entry('b', { by: cat })]), working({ canEdit: false, composer: { kind: 'none', why: 'view' } }))
  assert.equal(rows().length, 2)
  assert.deepEqual([...page.root.querySelectorAll('.queue button')].map((one) => one.className), ['fold grow'])
})

test('a jump is not done in secret: it says who did it, while the message waits and once it is gone', async () => {
  await opened(listed([entry('a', { passed: { by: '陈', how: 'now' } }), mine('b')], { wentFirst: [{ id: 'x', by: '陈', of: null }, { id: 'y', by: '博', of: '安' }] }))
  assert.ok(said()[0]!.includes('陈 让这条先走，智能体一能收就送'))
  assert.deepEqual([...page.root.querySelectorAll('.went')].map((one) => one.textContent), ['陈 让自己的一条先走了', '博 让 安 的那条先走了'])
  await now(listed([], { wentFirst: [{ id: 'x', by: '陈', of: null }] }))
  assert.deepEqual([page.shows('陈 让自己的一条先走了'), page.shows('0 条')], [true, false], 'also when nothing else waits')
})

test('with the arrow keys and by dragging, a message goes beside another one', async () => {
  await opened(listed([mine('a'), mine('b'), mine('c')]))
  const { document } = page.root.ownerDocument.defaultView as unknown as { document: Document }
  const Key = (document.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent
  for (const key of ['ArrowUp', 'ArrowDown', 'x']) {
    inRow('b', '重新排序消息').dispatchEvent(new Key('keydown', { key, bubbles: true, cancelable: true }))
    await settle()
  }
  const Any = (document.defaultView as unknown as { Event: typeof Event }).Event
  const drag = async (type: string, where: Element) => {
    where.dispatchEvent(new Any(type, { bubbles: true, cancelable: true }))
    await settle()
  }
  await drag('dragstart', inRow('a', '重新排序消息'))
  await drag('dragover', rows()[2]!)
  assert.ok(rows()[2]!.className.includes('over'))
  await drag('drop', rows()[2]!)
  assert.deepEqual(acts(), [{ id: 's1', act: 'move', entry: 'b', before: 'a' }, { id: 's1', act: 'move', entry: 'b', after: 'c' }, { id: 's1', act: 'move', entry: 'a', after: 'c' }])
})

test('a message is changed where it stands; meanwhile it is held, which is said again as long as somebody types; leaving it lets it go', async () => {
  const asks: QueueAsk[] = []
  await opened(listed([mine('a'), mine('b')]), { 'session.queueAct': (input: QueueAsk) => { asks.push(input); return input.act === 'hold' ? { done: 'held', seen: 'S', text: '跑测试\n再看日志' } : { done: 'done' } } })
  await press('a', '编辑消息')
  assert.equal((page.find('编辑消息') as HTMLTextAreaElement).value, '跑测试\n再看日志', 'what Orca has now, and not what the list shows')
  assert.equal(focusElsewhere(page, page.root.querySelector('.queue textarea')), '', 'one goes on typing at once')
  assert.equal(inRow('b', '编辑消息').disabled, true, 'one at a time')
  await page.type('编辑消息', '先跑')
  await page.tick(46_000)
  await page.tick(90_000)
  assert.deepEqual(asks.map(({ act }) => act), ['hold', 'renew'], 'a box that was left open keeps nobody waiting')
  await page.type('编辑消息', '先跑登录的')
  await page.tick(45_000)
  await page.key('编辑消息', 'Enter', { ctrlKey: true })
  assert.deepEqual(asks.map(({ act }) => act), ['hold', 'renew', 'renew', 'edit'])
  const [hold, , , edit] = asks as Extract<QueueAsk, { act: 'edit' }>[]
  assert.deepEqual([edit!.text, edit!.seen, edit!.editId === hold!.editId, page.root.querySelector('.queue textarea')], ['先跑登录的', 'S', true, null])
  await press('b', '编辑消息')
  await page.key('.queue textarea', 'Escape')
  assert.deepEqual([asks.at(-1)!.act, page.panel.store.get().open], ['release', 's1'], 'Esc leaves the message, not the session')
  await page.tick(100_000)
  assert.equal(asks.at(-1)!.act, 'release', 'and nothing holds it any more')
})

for (const [how, saves, words] of [
  ['has gone in when it is saved', { lost: 'gone', text: '此消息已发送' }, '此消息已发送或移除，你编辑的内容已放入聊天输入框'],
  ['was changed by somebody else', { lost: 'changed', text: '你编辑时此消息已更改' }, '你编辑时此消息已更改，你编辑的内容已放入聊天输入框']
] as const) {
  test(`a message that ${how}: what was typed is in the box, behind what is there, and Orca’s words say so`, async () => {
    await opened(listed([mine('a')]), { 'session.queueAct': ({ act }: QueueAsk) => (act === 'hold' ? { done: 'held', seen: 'S', text: '旧的' } : act === 'edit' ? saves : { done: 'done' }) })
    await page.type('发话', '写到一半')
    await press('a', '编辑消息')
    await page.type('编辑消息', '改了很多')
    await page.click('保存')
    assert.deepEqual([(page.find('发话') as HTMLTextAreaElement).value, page.root.querySelector('.queue textarea')], ['写到一半\n\n改了很多', null], 'apart from it, as all words that come back')
    assert.ok(toasts().some((text) => text?.includes(words)), `${toasts()}`)
  })
}

test('somebody who types on after a pause: the message says something else by now, and what was typed is in the box', async () => {
  let seen = 'S'
  await opened(listed([mine('a')]), { 'session.queueAct': () => ({ done: 'held', seen, text: '旧的' }) })
  await press('a', '编辑消息')
  seen = 'T'
  await page.type('编辑消息', '又接着写')
  await page.tick(46_000)
  assert.deepEqual([(page.find('发话') as HTMLTextAreaElement).value, page.root.querySelector('.queue textarea')], ['又接着写', null])
})

test('a message that goes in while somebody types in it, without a press: the same', async () => {
  await opened(listed([mine('a')]), { 'session.queueAct': { done: 'held', seen: 'S', text: '旧的' } })
  await press('a', '编辑消息')
  await page.type('编辑消息', '还没保存')
  await now(listed([]))
  assert.equal((page.find('发话') as HTMLTextAreaElement).value, '还没保存')
})

test('what could not be done is said, and the list shows what is so', async () => {
  await opened(listed([mine('a'), mine('b')]), { 'session.queueAct': { lost: 'gone', text: '此消息已发送' } })
  page.answers['session.queue'] = listed([mine('b')])
  await press('a', '立即发送')
  assert.deepEqual([rows().length, toasts().some((text) => text?.includes('此消息已发送'))], [1, true])
  page.answers['session.queueAct'] = fail('refused', '智能体正在等会话的主人批准或者回答，这时谁的话都送不进去。等他处理完再试')
  await press('b', '立即发送')
  assert.ok(toasts().some((text) => text?.includes('谁的话都送不进去')))
  page.answers['session.queueAct'] = { done: 'next' }
  await press('b', '立即发送')
  assert.ok(toasts().some((text) => text?.includes('这条排到了最前，它一能收就送')))
  // “这条” is one of the session on screen: elsewhere nobody knows which.
  await page.click('返回')
  assert.equal(toasts().length, 0, page.text())
})

test('pressed twice at once, it is asked for once', async () => {
  let answer: (value: unknown) => void = () => {}
  await opened(listed([mine('a')]), { 'session.queueAct': () => new Promise((resolve) => { answer = resolve }) })
  await press('a', '立即发送')
  assert.equal(inRow('a', '正在送…').disabled, true)
  page.panel.acts.queue.sendNow('a')
  assert.equal(acts().length, 1)
  answer({ done: 'in' })
  await settle()
})

test('2 号: while the agent waits for its owner a colleague has the box all the same, and what they wrote stands in the list, which says why nothing goes in; 立即发送 is switched off, the rest can be done', async () => {
  await opened(listed([mine('a'), mine('b')]), working({ state: 'waiting', composer: { kind: 'direct', waits: true } }))
  assert.ok(page.shows('智能体在等 博 批准或者回答，处理完之前谁的话都送不进去'))
  assert.ok(page.root.querySelector('.foot textarea'), 'whoever has something to say need not wait with it')
  assert.deepEqual([inRow('b', '立即发送').disabled, inRow('b', '移到最前').disabled, inRow('b', '删除').disabled], [true, false, false])
})

test('a paused queue says why; only who may, has it go on', async () => {
  await opened(listed([entry('a')], { paused: 'stopped' }))
  assert.ok(page.shows('已暂停：有人停止了智能体') && page.shows('要 博 点“继续”，才会接着送') && !page.find('继续'))
  await now(listed([entry('a')], { paused: 'restarted', mayResume: true }))
  await page.click('继续')
  assert.deepEqual(acts().at(-1), { id: 's1', act: 'resume' })
})

test('folded it is one line that says how many wait; it stays as this person left it', async () => {
  await opened(listed([entry('a'), entry('b'), mine('c')]))
  await page.click('排队的消息')
  assert.deepEqual([page.shows('3 条排队中'), rows().length], [true, 0])
  await now(listed([entry('a'), mine('c')]))
  assert.deepEqual([page.shows('2 条排队中'), rows().length], [true, 0])
  await page.click('2 条排队中')
  assert.equal(rows().length, 2)
})

test('a long message, one of several lines, and one whose words are not told', async () => {
  const long = `第一行 “引号” <b>不是粗体</b> 🚀\n${'字'.repeat(4_000)}`
  await opened(listed([mine('a', { text: long }), entry('b', { text: null }), mine('c', { text: '密码是 [REDACTED:password]', cleaned: true, may: ['now', 'move', 'delete'] })]))
  const all = page.root.querySelector<HTMLElement>('[data-entry="a"] .all')!
  assert.equal(all.getAttribute('aria-expanded'), 'false')
  all.click()
  await settle()
  assert.equal(page.root.querySelector('[data-entry="a"] .all')!.textContent, long)
  assert.ok(said()[1]!.includes('博 在 Orca 里写的，送进去以后才看得到内容'))
  assert.ok(said()[2]!.includes('里面有去掉的密码') && !buttons(2).includes('编辑消息'))
})

for (const [what, queue] of [['a server or an owner from before there were queues', fail('old_server', '没有这个接口')], ['an owner’s Orca that does not tell', { kind: 'none' }]] as const) {
  test(`${what}: there is no list, and the box is as it was`, async () => {
    const worker = messenger()
    await opened(queue, worker.answers)
    assert.deepEqual([list(), page.find('立即发送')], [null, null])
    await page.type('发话', '在吗')
    await page.key('发话', 'Enter', { ctrlKey: true })
    assert.equal(page.count('jobs.start'), 1)
  })
}

test('the box says that what is sent waits, and in which place; 立即发送 stands beside 发送, with Orca’s key for it', async () => {
  const worker = messenger()
  await opened(listed([entry('a'), mine('b'), mine('c')]), worker.answers)
  const foot = () => page.root.querySelector('.foot .hint')!.textContent!
  assert.ok(foot().startsWith('你有 2 条在排，最前面的排在第 2 个。'), foot())
  const sent = () => page.asked.filter(([name]) => name === 'jobs.start').map(([, input]) => { const { text, now: isNow = false } = input as { text: string; now?: boolean }; return [text, isNow] })
  const jumps = () => page.key('发话', 'Enter', { ctrlKey: true, shiftKey: true })
  await jumps()
  assert.deepEqual(acts(), [{ id: 's1', act: 'now', entry: 'b' }], 'nothing is typed: the first of one’s own, as nobody else’s may be sent')
  await page.type('发话', '第四条')
  assert.ok(foot().startsWith('发出去会排在第 4 个。') && foot().includes('这一轮做完以后，按顺序送进去。'), foot())
  await page.key('发话', 'Enter', { ctrlKey: true })
  await page.type('发话', '急')
  await jumps()
  await page.type('发话', '也急')
  ;[...page.root.querySelectorAll<HTMLButtonElement>('.foot > .row button')].find((one) => one.textContent === '立即发送')!.click()
  await settle()
  assert.deepEqual(sent(), [['第四条', false], ['急', true], ['也急', true]])
  assert.deepEqual([said().length, said().at(-1)!.includes('也急') && said().at(-1)!.includes('正在送过去…')], [6, true], 'they stand among those that wait at once')
  assert.equal(page.root.querySelectorAll('.delivery').length, 0, 'and not in the conversation as well')
  await worker.end({ outcome: 'queued', why: '没能插队，这条在后面排着：智能体正在等会话的主人批准或者回答' })
  await page.post({ what: 'jobs' })
  assert.ok(toasts().some((text) => text?.includes('没能插队，这条在后面排着')))
})

test('what is sent while the server cannot be reached is not said to be among those that wait: it stands in the conversation, says why, and that it goes by itself', async () => {
  const worker = messenger()
  await opened(listed([entry('a')]), worker.answers)
  const delivery = () => [...page.root.querySelectorAll('.delivery')].map((one) => one.textContent!.replace(/\s+/g, ' ').trim())
  for (const words of ['断网时发的', '接着又发一句']) {
    await page.type('发话', words)
    await page.key('发话', 'Enter', { ctrlKey: true })
  }
  worker.wait({ away: 'server', waits: true })
  await page.post({ what: 'jobs' })
  assert.deepEqual([said().length, delivery()], [1, ['连不上服务器，网好了自动送。这段时间 Orca 要开着。不送了', '排队中，等上一条送到不送了']])
  worker.wait({ away: 'server' })
  await page.post({ what: 'jobs' })
  assert.equal(delivery()[0], '连不上服务器，网好了自动送。这段时间 Orca 要开着。', 'it may be there already, and cannot be taken back')
  worker.wait({})
  await page.post({ what: 'jobs' })
  assert.deepEqual([said().length, delivery()], [3, []], 'on their way again')
})

test('in a terminal: what was sent from here and waits is listed, and nothing beside it says that it cannot be seen; without any, one sentence is about what its owner has waiting there, while the agent is at work', async () => {
  const at = (about: object) => ({ 'panel.open': opening(joined, teamView({ sessions: [session({ id: 's1', ...about })] })), 'session.get': session({ id: 's1', ...about }) })
  const HIDDEN = '博 自己在终端里排着的，这里看不到。'
  await opened({ kind: 'terminal', entries: [] }, at({ state: 'working' }))
  assert.ok(page.shows(HIDDEN), page.text())
  assert.equal(page.find('立即发送'), null)
  page.close()

  await opened({ kind: 'terminal', entries: [entry('等一下再合并')] }, at({ state: 'working' }))
  assert.deepEqual([rows().length, page.shows('等一下再合并'), page.shows('在终端里排着')], [1, true, false], page.text())
  page.close()

  for (const about of [{ state: 'idle' }, { state: 'working', mine: true }]) {
    await opened({ kind: 'terminal', entries: [] }, at(about))
    assert.ok(!page.shows('在终端里排着'), `${JSON.stringify(about)}: ${page.text()}`)
    page.close()
  }
  await opened({ kind: 'terminal', entries: [] })
})

test('it is asked for again every 30 seconds while the session is open, and not once it is closed; of two sessions, each shows its own', async () => {
  const two = { 'panel.open': opening(joined, teamView({ sessions: [session({ id: 's1', state: 'working' }), session({ id: 's2', title: '乙', state: 'working' })] })) }
  await opened(({ id }: { id: string }) => listed([entry(`在 ${id}`)]), two)
  await page.tick(61_000)
  assert.equal(page.count('session.queue'), 3)
  await page.click('[data-key="s2"]')
  assert.deepEqual(rows().map((row) => row.dataset.entry), ['在 s2'])
  await page.key('.app', 'Escape')
  const asked = page.count('session.queue')
  await page.tick(120_000)
  assert.equal(page.count('session.queue'), asked)
})

const boxOf = () => page.find('发话') as HTMLTextAreaElement
const TWO = { 'panel.open': opening(joined, teamView({ sessions: [session({ id: 's1', state: 'working' }), session({ id: 's2', title: '乙', state: 'working' })] })), 'session.get': ({ id }: { id: string }) => session({ id, state: 'working' }) }

// Guards 766b64ec: a message can say something else by the time that a press gets to the server. What goes in is what was on the screen, so it is told which words those were.
test('立即发送 says which words stood there, those of now and not of before; when they have changed, that is said and the list is read anew', async () => {
  await opened(listed([mine('a', { version: 'v1' }), mine('b')]))
  await now(listed([mine('a', { version: 'v2', text: '改过的' }), mine('b')]))
  await press('a', '立即发送')
  await press('b', '立即发送')
  assert.deepEqual(acts(), [{ id: 's1', act: 'now', entry: 'a', version: 'v2' }, { id: 's1', act: 'now', entry: 'b' }], 'a server from before gives none')
  page.answers['session.queueAct'] = fail('refused', '这条刚被改过，先看一眼现在写的是什么')
  page.answers['session.queue'] = listed([mine('a', { version: 'v3', text: '又改过的' })])
  await press('a', '立即发送')
  assert.ok(toasts().some((text) => text?.includes('这条刚被改过')) && said()[0]!.includes('又改过的'), page.text())
})

// Guards 766b64ec: what was typed into a message of one session was put into the box of the one that was open when the answer came.
test('a change is saved, and its author opens another session before the answer is there: words that did not get in are in the box of their own session', async () => {
  const saved = held<{ lost: string; text: string }>()
  await opened(({ id }: { id: string }) => (id === 's1' ? listed([mine('a')]) : listed([])), { ...TWO, 'session.queueAct': ({ act }: QueueAsk) => (act === 'hold' ? { done: 'held', seen: 'S', text: '旧的' } : act === 'edit' ? saved.answer : { done: 'done' }) })
  await press('a', '编辑消息')
  await page.type('编辑消息', '改了很多')
  await page.click('保存')
  await page.click('[data-key="s2"]')
  saved.release({ lost: 'gone', text: '此消息已发送' })
  await settle()
  assert.equal(boxOf().value, '')
  assert.ok(toasts().some((text) => text?.includes('此消息已发送或移除')))
  await page.click('[data-key="s1"]')
  assert.equal(boxOf().value, '改了很多')
})

// Guards: a panel that nobody sees asked every 30 seconds, and with it the server had the owner's Orca read the queue every second.
test('while the panel is out of sight nobody asks what waits; back in sight it is read at once', async () => {
  await opened(listed([mine('a')]))
  await page.putAway(true)
  const asked = page.count('session.queue')
  await page.tick(120_000)
  await now(listed([]))
  assert.equal(page.count('session.queue'), asked)
  await page.putAway(false)
  assert.deepEqual([page.count('session.queue') > asked, list()], [true, null])
})

// Guards 5142d4a9 and before: words that are too long to be sent stood in the box, and the key for 立即发送 sent what waited first instead of them.
test('the key for 立即发送 with words in the box that are too long: nothing goes in, neither these nor what waits', async () => {
  const worker = messenger()
  await opened(listed([mine('a')]), worker.answers)
  await page.type('发话', '长'.repeat(10_001))
  await page.key('发话', 'Enter', { ctrlKey: true, shiftKey: true })
  assert.deepEqual([acts(), page.count('jobs.start'), boxOf().value.length], [[], 0, 10_001])
})

test('a queue whose owner went on outside the chat says why nothing of it goes in; one that is not told of to its end, how many follow', async () => {
  await opened(listed([entry('a')], { outside: true, more: 6 }))
  assert.ok(page.shows('这个会话现在开在聊天外面（比如终端里）。这些是以前排在聊天里的，博 回到那个聊天以前不会送'), page.text())
  assert.ok(page.shows('后面还有 6 条，这里没有列出来'))
})

// Guards: what waits for 继续 is on the server and not in Orca. Whoever wrote it reads what it waits for, and can take it back.
test('what a colleague wrote after a stop says that it waits for the owner; its author can take it back, and nobody can have it go in before', async () => {
  const waits = { place: 'stopped' as const, may: ['delete'] as QueueEntry['may'] }
  await opened(listed([mine('a', waits)], { paused: 'stopped', waitsForOwner: true }))
  assert.ok(page.shows('博 停止了智能体') || page.shows('要 博 点“继续”'), page.text())
  assert.equal(buttons(0).includes('立即发送') || buttons(0).includes('编辑消息'), false)
  assert.equal(page.find('继续'), null)
  inRow('a', buttons(0).at(-1)!).click()
  await settle()
  assert.deepEqual(acts(), [{ id: 's1', act: 'delete', entry: 'a' }])
})
