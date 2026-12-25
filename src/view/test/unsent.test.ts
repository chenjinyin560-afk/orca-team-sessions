/** What this person wrote into sessions and what only the panel has: it is there again after the page has ended at any moment, once, and where Orca does not take it that is said. */
import { afterEach, assert, test } from 'orca/testing'
import type { Work } from '../../protocol'
import { joined, open, opening, sample, session, teamView, type Answers, type Page } from './kit'
import { clipboard } from './pointing'
import { messenger, talk } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const two = () => opening(joined, teamView({ sessions: [session({ id: 's1', title: '会话甲' }), session({ id: 's2', title: '会话乙' })] }))
async function opened(special: Answers = {}, storage: Record<string, unknown> = {}): Promise<void> {
  page = await open({ answers: sample({ 'panel.open': two(), 'session.page': talk(), ...special }), storage })
  await page.click('[data-key="s1"]')
}
/** Ends the page as it is, without a word, and opens the panel again; the session that was open is open again. */
async function again(answers: Answers = page.answers): Promise<void> {
  const { storage } = page
  page.close()
  page = await open({ answers, storage: { ...storage, panel: { tab: 'team', open: 's1', ...(storage.panel as object) } } })
}
const box = () => page.find('发话') as HTMLTextAreaElement
const send = () => page.key('发话', 'Enter', { ctrlKey: true })
const foot = () => page.root.querySelector('.foot')?.textContent ?? ''
const outgoing = () => [...page.root.querySelectorAll('.delivery')].map((delivery) => [delivery.parentElement!.querySelector('.words')?.textContent, delivery.querySelector('span')?.textContent])
const starts = () => page.asked.filter(([name]) => name === 'jobs.start').map(([, input]) => input as Extract<Work, { kind: 'say' }>)
/** What a worker of `messenger` has the panel open with. */
const withJobs = (worker: ReturnType<typeof messenger>) => sample({ ...worker.answers, 'session.page': talk(), 'panel.open': () => ({ ...two(), jobs: worker.jobs() }) })

test('what was typed is saved half a second after the last key, by session, and is there again in its session when the panel is opened anew', async () => {
  await opened()
  await page.type('发话', '写到一半')
  await page.tick(400)
  await page.type('发话', '写到一半，又一句')
  await page.tick(400)
  assert.equal(page.storage['draft s1'], undefined, 'not while the typing goes on')
  await page.tick(100)
  assert.deepEqual(page.storage['draft s1'], { text: '写到一半，又一句', title: '会话甲' })
  await page.click('[data-key="s2"]')
  await page.type('发话', '给乙的')
  await page.tick(500)
  assert.deepEqual([page.storage['draft s2'], 'drafts' in (page.storage.panel as object)], [{ text: '给乙的', title: '会话乙' }, false], 'apart from where one was in the panel')
  await page.click('[data-key="s1"]')
  await page.tick(500)

  await again()
  assert.ok(page.shows('先跑测试'), 'the session it was written in is open')
  assert.deepEqual([box().value, foot().includes('这是你上次写了没发的话。')], ['写到一半，又一句', true])
  await page.type('发话', '')
  await page.tick(500)
  assert.deepEqual([Object.keys(page.storage).filter((key) => key.startsWith('draft'))], [['draft s2']], 'an emptied box leaves nothing behind')
})

test('what was typed last is not lost when Orca is closed right after it, or this person goes to something else in Orca: it is written down at once', async () => {
  // Guards: the review of all functions, 会话 #8 (the last sentence was gone, without a word).
  for (const leaves of ['blur', 'pagehide']) {
    await opened()
    await page.type('发话', `最后一句，${leaves}`)
    assert.equal(page.storage['draft s1'], undefined)
    const window = page.root.ownerDocument.defaultView as Window & { Event: typeof Event }
    window.dispatchEvent(new window.Event(leaves))
    await page.tick(0)
    assert.deepEqual(page.storage['draft s1'], { text: `最后一句，${leaves}`, title: '会话甲' })
    page.close()
  }
})

test('a page that ends right after 发送, before the worker has the words: they stand in the session as a message of which nobody knows, once, and go under the id they had', async () => {
  await opened({ 'jobs.start': () => new Promise(() => {}) })
  await page.type('发话', '再跑一遍')
  await page.tick(500)
  await send()
  const [{ messageId }] = starts()

  await again()
  assert.deepEqual([box().value, outgoing()], ['', [['再跑一遍', '不确定送到没有：送的时候面板关掉了。先看一眼上面的对话：已经有这条就删掉它，没有就重试']]])
  const worker = messenger()
  Object.assign(page.answers, worker.answers)
  await page.click('重试')
  assert.deepEqual([starts()[0].messageId, outgoing()], [messageId, [['再跑一遍', '正在送…']]])
  assert.equal(page.storage['draft s1'], undefined, 'the worker has it')
})

test('a page that ends right after 发送, when the worker has the words already: they are not offered a second time, whether they are on their way or have arrived', async () => {
  for (const hasArrived of [false, true]) {
    const worker = messenger()
    const start = worker.answers['jobs.start'] as (work: unknown) => Promise<unknown>
    await opened({ ...worker.answers, 'jobs.start': async (work: unknown) => { await start(work); return new Promise(() => {}) } })
    await page.type('发话', '再跑一遍')
    await page.tick(500)
    await send()
    if (hasArrived) await worker.end({ outcome: 'sent', why: '' })
    await again(withJobs(worker))
    assert.deepEqual([box().value, outgoing()], ['', hasArrived ? [] : [['再跑一遍', '正在送…']]])
    assert.equal(page.storage['draft s1'], undefined)
    page.close()
  }
  await opened()
})

test('编辑 writes the words down here before the worker lets go of them', async () => {
  const worker = messenger()
  const kept: unknown[] = []
  const dismiss = worker.answers['jobs.dismiss'] as (asked: unknown) => unknown
  await opened({ ...worker.answers, 'jobs.dismiss': (asked: unknown) => { kept.push(structuredClone(page.storage['draft s1'])); return dismiss(asked) } })
  await page.type('发话', '在吗')
  await send()
  await worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上' })
  await page.post({ what: 'jobs' })
  await page.click('编辑')
  const [{ kind: _, ...message }] = starts()
  assert.deepEqual(kept, [undefined, { text: '在吗', title: '会话甲', was: message }], 'the first time it was read, the second time taken back')
  assert.deepEqual(worker.jobs(), [])

  await again(withJobs(worker))
  assert.equal(box().value, '在吗')
  await send()
  assert.equal(starts()[0].messageId, message.messageId, 'not changed, it is the same message also after the panel was closed')
})

test('what Orca does not take because it is too long is said to be gone with the panel, until it is short enough; it keeps no other session from being saved', async () => {
  await opened()
  const warned = () => foot().includes('这段话没存下来，关掉面板就没了。先复制到别处。')
  await page.type('发话', '长'.repeat(20_000))
  await page.tick(500)
  assert.equal(warned(), false)
  await page.click('[data-key="s2"]')
  await page.type('发话', '长'.repeat(20_000))
  await page.tick(500)
  assert.deepEqual([warned(), 'draft s1' in page.storage, 'draft s2' in page.storage], [false, true, true], 'together they are more than Orca takes at once')
  await page.type('发话', '长'.repeat(22_000))
  await page.tick(500)
  assert.equal(warned(), true)
  await page.click('[data-key="s1"]')
  assert.equal(warned(), false, 'that is about the other session')
  await page.click('[data-key="s2"]')
  await page.type('发话', '短了')
  await page.tick(500)
  assert.deepEqual([warned(), page.storage['draft s2']], [false, { text: '短了', title: '会话乙' }])
})

test('while Orca lets the panel ask no more, what was typed waits, and is saved as soon as it does', async () => {
  await opened()
  await page.tick(10_000)
  for (let nth = 0; nth < 120; nth++) void page.panel.acts.readTeam()
  await page.type('发话', '写到一半')
  await page.tick(500)
  assert.deepEqual([page.storage['draft s1'], page.refused > 0, foot().includes('没存下来')], [undefined, true, false])
  await page.tick(10_000)
  assert.deepEqual([page.storage['draft s1'], foot().includes('没存下来')], [{ text: '写到一半', title: '会话甲' }, false])
})

test('where the words cannot be saved in the box, 编辑 leaves them with the worker as well, so that they are not gone with the panel', async () => {
  const worker = messenger()
  await opened(worker.answers)
  await page.type('发话', '在吗')
  await send()
  await worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上' })
  await page.post({ what: 'jobs' })
  await page.type('发话', '长'.repeat(22_000))
  await page.click('编辑')
  assert.ok(box().value.endsWith('\n\n在吗') && foot().includes('这段话没存下来'), foot())
  assert.deepEqual([worker.jobs().length, outgoing()], [1, [['在吗', '没送到：那台电脑现在没有连上']]])
})

test('drafts of the panel of before are taken over once, and not again after they are gone', async () => {
  await opened({}, { panel: { tab: 'team', open: null, drafts: { s1: '以前写的', s2: '给乙的' } }, 'draft s2': { text: '后来写的' } })
  assert.equal(box().value, '以前写的')
  assert.deepEqual([page.storage['draft s1'], page.storage['draft s2'], 'drafts' in (page.storage.panel as object)], [{ text: '以前写的' }, { text: '后来写的' }, false])
  await page.type('发话', '')
  await page.tick(500)
  await again()
  assert.equal(box().value, '')
})

test('a draft found here whose words the worker is sending, or has sent, is not offered again', async () => {
  const worker = messenger()
  await opened({ ...worker.answers })
  await (worker.answers['jobs.start'] as (work: unknown) => Promise<unknown>)({ kind: 'say', title: '会话甲', id: 's1', text: '在吗', messageId: 'm' })
  await worker.end({ outcome: 'sent', why: '' })
  page.storage['draft s1'] = { text: '在吗' }
  await again(withJobs(worker))
  assert.deepEqual([box().value, page.storage['draft s1']], ['', undefined])
  // The same words that are typed now are meant.
  await page.type('发话', '在吗')
  await page.post({ what: 'jobs' })
  assert.equal(box().value, '在吗')
})

/** 甲, which its owner stops sharing when the test says so, and a worker that keeps what was written into it. */
async function unsharedLater() {
  const worker = messenger()
  const now = { isShared: true }
  const answers = {
    ...worker.answers, 'session.get': ({ id }: { id: string }) => (id !== 's1' || now.isShared ? session({ id, title: id === 's1' ? '会话甲' : '会话乙' }) : null),
    'panel.open': () => ({ ...(now.isShared ? two() : opening(joined, teamView({ sessions: [session({ id: 's2', title: '会话乙' })] }))), jobs: worker.jobs() })
  }
  await opened(answers)
  const refuse = async (text: string) => {
    await worker.end({ outcome: 'not_sent', why: '这个会话不再共享给你，或者已经从服务器删掉' }, text)
    await page.post({ what: 'jobs' })
  }
  return { worker, now, refuse }
}
const notices = () => [...page.root.querySelectorAll('.toast.warn .grow, .toast.danger .grow')].map((one) => one.textContent!.replace(/\s+/g, ' ').trim())

test('words that did not arrive as the session stopped being shared: one notice says that, with the words; to have been shown settles nothing, and only once it is closed are they told of no more', async () => {
  // Guards: the second round of exploring (shown once, they were gone after Orca was closed, three times out of three).
  const { worker, now, refuse } = await unsharedLater()
  await page.type('发话', '先别合并，等我看完')
  await send()
  now.isShared = false
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.deepEqual(notices(), ['「会话甲」已经看不到了：博 可能不再共享给你，也可能从服务器删掉了。'], 'they are on their way still')
  await refuse('先别合并，等我看完')
  assert.deepEqual(notices(), ['「会话甲」已经看不到了：博 可能不再共享给你，也可能从服务器删掉了。你没送到的话：“先别合并，等我看完”复制'], 'one, not two')

  for (const _ of ['closed and opened', 'and once more']) {
    await again()
    assert.deepEqual([notices(), worker.jobs().length], [['「会话甲」已经看不到了：可能停止共享了，也可能从服务器删掉了。你没送到的话：“先别合并，等我看完”复制'], 1])
  }
  await page.click('[title="知道了"]')
  assert.deepEqual([notices(), worker.jobs()], [[], []])
  await again()
  assert.deepEqual(notices(), [])
})

test('words of a session that is gone were read in their notice before this one was: they are told of when the panel is opened, with one that nobody took, and stay when they were copied, too', async () => {
  const { worker, now, refuse } = await unsharedLater()
  await page.type('发话', '第一句')
  await send()
  await refuse('第一句') // it stands in the session, and was read there
  assert.deepEqual([notices(), worker.jobs()[0].read], [[], true])
  page.answers['jobs.start'] = () => new Promise(() => {})
  await page.type('发话', '第二句')
  await send()
  now.isShared = false
  await again()
  assert.deepEqual(notices(), ['「会话甲」已经看不到了：可能停止共享了，也可能从服务器删掉了。你没送到的话：“第一句” “第二句”复制'])

  clipboard(page, false)
  await page.click('复制')
  assert.ok(notices()[0].includes('“第一句”') && worker.jobs().length === 1, page.text())
  const board = clipboard(page)
  await page.click('复制')
  assert.deepEqual([board.text, page.shows('已复制')], ['第一句\n\n第二句', true])
  await again()
  assert.ok(notices()[0].includes('“第一句” “第二句”') && worker.jobs().length === 1, 'whatever is copied next takes their place')
  await page.click('[title="知道了"]')
  assert.deepEqual([notices(), worker.jobs(), page.storage['draft s1']], [[], [], undefined])
})

test('a notice about a message that did not arrive makes way for the one that has its words; once the session is shared again, they stand in it as before', async () => {
  const { worker, now, refuse } = await unsharedLater()
  await page.type('发话', '在吗')
  await send()
  await page.click('[data-key="s2"]')
  page.answers['session.get'] = { ok: false, kind: 'unreachable', text: '连不上服务器' }
  await refuse('在吗')
  assert.deepEqual(notices().length, 1)
  assert.match(notices()[0], /^发到「会话甲」的那句话没发出去/)
  now.isShared = false
  page.answers['session.get'] = ({ id }: { id: string }) => (id !== 's1' || now.isShared ? session({ id }) : null)
  await page.click('去看看')
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*“在吗”复制$/)

  now.isShared = true
  await again()
  assert.deepEqual([notices(), worker.jobs().length], [[], 1])
  await page.click('[data-key="s1"]')
  assert.deepEqual(outgoing().map(([words]) => words), ['在吗'])
})

// Guards: the second round of exploring, 12: half a sentence was nowhere any more, two times out of two.
test('half a sentence stands in the box as its session stops being shared: the notice has it, also after Orca was closed and when the session is shared anew, and only once that is closed is it gone', async () => {
  const { now } = await unsharedLater()
  await page.type('发话', '先别上线，等我')
  now.isShared = false
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.deepEqual(notices(), ['「会话甲」已经看不到了：博 可能不再共享给你，也可能从服务器删掉了。你写了一半的话：“先别上线，等我”复制'])
  const board = clipboard(page)
  await page.click('复制')
  assert.equal(board.text, '先别上线，等我')

  await again()
  const LATER = '「会话甲」已经看不到了：可能停止共享了，也可能从服务器删掉了。你写了一半的话：“先别上线，等我”复制'
  assert.deepEqual(notices(), [LATER])
  // Shared anew it has another id on the server: these words stay where they are to be seen.
  page.answers['panel.open'] = opening(joined, teamView({ sessions: [session({ id: 's1-anew', title: '会话甲' }), session({ id: 's2', title: '会话乙' })] }))
  await again()
  assert.deepEqual(notices(), [LATER])

  await page.click('[title="知道了"]')
  await page.tick(500)
  assert.deepEqual([notices(), page.storage['draft s1']], [[], undefined])
  await again()
  assert.deepEqual(notices(), [])
})

test('half a sentence beside one that did not arrive: both stand in the one notice, each as what it is; under the id that it had, the session has the half one in its box again', async () => {
  const { now, refuse } = await unsharedLater()
  await page.type('发话', '第一句')
  await send()
  await page.type('发话', '第二句还没')
  now.isShared = false
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  await refuse('第一句')
  assert.deepEqual(notices().map((one) => one.split('掉了。')[1]), ['你没送到的话：“第一句”复制你写了一半的话：“第二句还没”复制'])
  now.isShared = true
  await again()
  await page.click('[data-key="s1"]')
  assert.deepEqual([page.shows('已经看不到了'), box().value, outgoing().map(([words]) => words)], [false, '第二句还没', ['第一句']])
})
