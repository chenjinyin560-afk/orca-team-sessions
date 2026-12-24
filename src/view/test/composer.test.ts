/** Writing into a session from its page: the box and what it says, sending, what stays when a message did not arrive, drafts, and why there is no box. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job, NoBox, Session } from '../../protocol'
import { ann, fail, joined, open, opening, sample, session, teamView, wordsIn, type Answers, type Page } from './kit'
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
const starts = () => page.asked.filter(([name]) => name === 'jobs.start').map(([, input]) => input)
const foot = () => page.root.querySelector('.foot')?.textContent ?? ''
/** This person's messages that have not arrived, each with what stands under it. */
const messages = () => [...page.root.querySelectorAll('.bubble')].filter((one) => one.querySelector('[role=status], [role=alert]')).map((one) => wordsIn(one).replace(/^⋯ /, '').replace(/^我 \S+( \S*前)? /, ''))
const toasts = () => [...page.root.querySelectorAll('.toast')].map((toast) => toast.textContent)

test('the box says whose agent the words go to and what happens to them there; Ctrl+Enter sends them, Enter alone and an Enter that picks a word do not', async () => {
  const worker = messenger()
  await opened(worker.answers)
  assert.equal(box()?.getAttribute('placeholder'), '对 博 的 Claude 说（Ctrl+Enter 发送）')
  assert.ok(foot().includes('马上在 博 的电脑上执行，他不会先看。') && foot().includes('以你的名字发出，博 会收到通知。'), foot())
  assert.equal((page.find('直接发给 博 的 Claude') as HTMLButtonElement).disabled, true, 'nothing to send yet')

  await page.type('发话', '再跑一遍')
  await page.key('发话', 'Enter')
  const Key = (page.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent
  box()!.dispatchEvent(Object.assign(new Key('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }), { isComposing: true }))
  await page.tick(0)
  assert.deepEqual(starts(), [])

  await send()
  assert.deepEqual(starts(), [{ kind: 'say', title: '修登录', id: 's1', text: '再跑一遍' }], 'the words as they are, and no id: the worker names them')
  assert.deepEqual([box()!.value, messages()], ['', ['再跑一遍 正在送…']], 'the box is free at once, and the words stand in the conversation')
  await send()
  assert.equal(starts().length, 1, 'an empty box sends nothing')
  await page.type('发话', '还有一句')
  await send()
  assert.deepEqual(messages(), ['再跑一遍 正在送…', '还有一句 排队中，等上一条送到'])
})

test('two presses at once send the words once; words that the worker did not take stay in the box, and it is said why', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await Promise.all([send(), send()])
  assert.deepEqual([starts().length, messages()], [1, ['在吗 正在送…']])
  page.answers['jobs.start'] = fail('unsure', '插件的后台程序没有及时回答')
  await page.type('发话', '这句没人接')
  await send()
  assert.deepEqual([box()!.value, messages().length, toasts().some((text) => text?.includes('插件的后台程序没有及时回答'))], ['这句没人接', 1, true])
})

test('a message that arrived stands under the conversation, until the conversation shows it', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '再跑一遍')
  await page.click('直接发给 博 的 Claude')
  await page.type('发话', '下一句，还没写完')
  worker.end({ outcome: 'sent', why: '' })
  await page.post({ what: 'jobs' })
  assert.equal(box()!.value, '下一句，还没写完')
  assert.deepEqual([...page.root.querySelectorAll('.turn')].at(-1)?.textContent?.includes('再跑一遍'), true)
  assert.ok(page.shows('已送进会话，等 Claude 回答。') && toasts().length === 0, page.text())
  assert.deepEqual([page.last('jobs.dismiss'), worker.jobs()], [{ id: 'j1' }, []], 'the worker need not keep it any longer')

  page.answers['session.page'] = pageOf([turn('t6', '再跑一遍', { by: ann }), ...talk().turns])
  await page.post({ what: 'items', sessionId: 's1' })
  assert.deepEqual([page.text().split('再跑一遍').length - 1, page.shows('已送进会话')], [2, false], 'once in the conversation, as the turn before it said the same')
})

test('into one’s own session it just says send: nobody else is told, and nothing runs on someone else’s computer', async () => {
  page = await open({ answers: sample({ ...one({ mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', composer: { kind: 'own' } }), 'session.page': talk() }) })
  await page.click('[data-key="ann/own"]')
  assert.equal(box()?.getAttribute('placeholder'), '对我的 Claude 说（Ctrl+Enter 发送）')
  assert.ok(page.find('发送') && !foot().includes('通知') && !foot().includes('不会先看'), foot())
})

test('a message that did not get in says so where it stands, with the reason; it can be sent again as it is, go back into the box, or be deleted', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await send()
  worker.end({ outcome: 'not_sent', why: '对方的 Orca 没有及时打开这个会话，这条没有送进去' })
  await page.post({ what: 'jobs' })
  const failed = '在吗 没送到：对方的 Orca 没有及时打开这个会话，这条没有送进去 重试 编辑 删除'
  assert.deepEqual([messages(), box()!.value, toasts()], [[failed], '', []], 'said once, where it stands')
  await page.post({ what: 'jobs' })
  assert.deepEqual([messages(), toasts(), page.count('jobs.dismiss')], [[failed], [], 0], 'it stays until this person decides, and the worker keeps it')

  await page.click('重试')
  assert.deepEqual([starts().at(-1), messages()], [{ kind: 'say', title: '修登录', id: 's1', text: '在吗', messageId: 'm1' }, ['在吗 正在送…']], 'under its name, so that it is not typed in twice')
  worker.end({ outcome: 'not_sent', why: '还是不行' })
  await page.post({ what: 'jobs' })
  await page.type('发话', '写到一半')
  await page.click('编辑')
  assert.deepEqual([box()!.value, messages(), worker.jobs().map(({ read }) => read)], ['写到一半\n在吗', [], [true]])
  await page.type('发话', '不要了')
  await send()
  worker.end({ outcome: 'not_sent', why: '还是不行' })
  await page.post({ what: 'jobs' })
  await page.click('删除')
  assert.deepEqual([box()!.value, messages(), page.last('jobs.dismiss')], ['', [], { id: 'j3', forget: true }], 'the same words are another message then')
})

test('when nobody knows whether a message got in, it says to look at the conversation first; sent again unchanged, it says that it was there already', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await send()
  worker.end({ outcome: 'unsure', why: '那台电脑断开了，不确定送到没有' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(messages(), ['在吗 那台电脑断开了，不确定送到没有。先看一眼上面的对话：已经有这条就删掉它，没有就重试 重试 编辑 删除'])

  await page.click('重试')
  worker.end({ outcome: 'repeated', why: '' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(messages(), [])
  assert.deepEqual(toasts().map((text) => text?.includes('这条之前已经送到了，没有再送一遍。')), [true])
  assert.ok(!page.shows('已送进会话'), 'it is in the conversation already')
})

test('where nothing can be written there is no box, and it says why and what to do about it', async () => {
  const cases: [why: NoBox, about: Partial<Session>, words: string][] = [
    ['view', { canEdit: false, role: 'view' }, '你只能看这个会话，不能往里发话。要发的话，请 博 在共享设置里选“还能往里发话”。'],
    ['left', { ownerLeft: true, state: 'closed' }, '博 已经离开团队，这个会话停在这里了。你能看；想在自己的电脑上接着做，点上面的“复制会话”。'],
    ['waiting', { state: 'waiting' }, '只有 博 本人能确认，别人不能替他点，也不能往里发话。'],
    ['disconnected', { state: 'closed', disconnected: true }, '那台电脑已经断开，话送不到。要发的话，请 博 重新连接那台电脑。']
  ]
  for (const [why, about, words] of cases) {
    await opened(one({ ...about, composer: { kind: 'none', why } }))
    assert.deepEqual([box(), page.root.querySelector('.foot textarea, .foot button')], [null, null], why)
    assert.ok(foot().includes(words), `${why}: ${foot()}`)
    page.close()
  }
  await opened(one({ canEdit: false, composer: { kind: 'none', why: 'view' } }), { panel: { drafts: { s1: '写了一半' } } })
  assert.ok(foot().includes('你写了一半的话还留着。'), foot())
})

test('one’s own closed session whose folder Orca does not know has no box: it names the folder and offers to add it, and then there is a box', async () => {
  const folder = 'C:\\Users\\Administrator'
  const mine = session({ mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', state: 'closed', composer: { kind: 'own' }, noWayIn: { folder } })
  const { noWayIn: _, ...listed } = mine
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [listed] })), 'session.get': mine, 'session.page': talk(), 'session.addFolder': fail('failed', 'Orca 没有加上文件夹') }) })
  await page.click('[data-key="ann/own"]')
  assert.ok(!box() && foot().includes(`它的文件夹 ${folder} 也没有加到 Orca 里`) && foot().includes('它会出现在 Orca 左边栏的项目里'), foot())
  await page.click('把文件夹 Administrator 加到 Orca')
  assert.ok(!box() && foot().includes('没有加上：Orca 没有加上文件夹'), foot())
  page.answers['session.addFolder'] = folder
  await page.click('把文件夹 Administrator 加到 Orca')
  assert.deepEqual([page.last('session.addFolder'), Boolean(box()), foot().includes('没开着')], [{ agent: 'claude', sessionId: 'own' }, true, false])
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
  worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上' })
  await page.post({ what: 'jobs' })
  assert.deepEqual(toasts().map((text) => text?.includes('发到「会话甲」的那句话没发出去：那台电脑现在没有连上')), [true], 'whoever is elsewhere reads on top which session it was')
  assert.deepEqual([box()!.value, messages()], ['给乙的话', []])
  await page.click('知道了')
  await page.post({ what: 'jobs' })
  assert.deepEqual([toasts(), messages()], [[], []])
  await page.click('[data-key="s1"]')
  assert.deepEqual([messages(), box()!.value], [['给甲的话，改过 没送到：那台电脑现在没有连上 重试 编辑 删除'], ''], 'that it was told on top does not take the words away')
})

test('what was typed is kept half a second after the last key, and is there again in its session when the panel is opened anew, as is that session', async () => {
  await opened()
  await page.type('发话', '写到一半')
  await page.tick(400)
  await page.type('发话', '写到一半，又一句')
  await page.tick(400)
  assert.equal((page.storage.panel as { drafts?: object } | undefined)?.drafts, undefined, 'not while the typing goes on')
  await page.tick(100)
  assert.deepEqual(page.storage.panel, { tab: 'team', inSettings: false, open: 's1', computer: null, typed: '', drafts: { s1: '写到一半，又一句' }, opensIn: 'chat' })
  const { storage } = page
  page.close()

  page = await open({ answers: sample({ 'session.page': talk() }), storage })
  assert.ok(page.shows('先跑测试'), 'the session it was written in is open')
  assert.deepEqual([box()!.value, foot().includes('这是你上次写了没发的话。')], ['写到一半，又一句', true])
  await page.type('发话', '')
  await page.tick(500)
  assert.deepEqual((page.storage.panel as { drafts: object }).drafts, {}, 'an emptied box leaves nothing behind')
})

test('a message that ended while the panel was closed: one that arrived is said no more of, one that did not stands in its session', async () => {
  const sent = (state: Job['state'], text: string): Job => ({
    id: 'j9', about: 's1 m', work: { kind: 'say', title: '修登录', id: 's1', text, messageId: 'm' }, startedAt: 1, endedAt: 2, state,
    ...(state === 'done' ? { result: { outcome: 'sent', why: '' } } : { result: { outcome: 'unsure', why: 'Orca 在中途关掉了，不知道这件事做完没有' }, failure: { ok: false, kind: 'unsure', text: 'Orca 在中途关掉了，不知道这件事做完没有' } })
  })
  const kept = { panel: { tab: 'team', open: 's1', drafts: { s1: '下一句' } } }
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), [sent('done', '在吗')]), 'session.page': talk() }), storage: structuredClone(kept) })
  assert.deepEqual([box()!.value, page.last('jobs.dismiss'), toasts(), messages()], ['下一句', { id: 'j9' }, [], []])
  page.close()

  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), [sent('failed', '在吗')]), 'session.page': talk() }), storage: structuredClone(kept) })
  assert.match(messages()[0], /^在吗 不确定送到没有：Orca 在中途关掉了，不知道这件事做完没有。/)
  assert.deepEqual([box()!.value, toasts()], ['下一句', []], 'in its session it is said where it stands, not on top as well')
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
  assert.deepEqual([box()!.value, messages()], ['', ['好了吗 正在送…']], 'what is on its way still stands there')
})
