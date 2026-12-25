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
  assert.deepEqual([box().value, outgoing()], ['', [['再跑一遍', '不确定送到没有：送的时候面板关掉了。再发一次的话，要是上一句其实进去了，AI 会听到两遍。']]])
  const worker = messenger()
  Object.assign(page.answers, worker.answers)
  await page.click('再发一次')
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
  assert.deepEqual(notices(), ['「会话甲」已经看不到了：可能停止共享了，也可能从服务器删掉了。你没送到的话：“第一句”复制不确定送到没有的话：“第二句”复制'])

  clipboard(page, false)
  await page.click('复制')
  assert.ok(notices()[0].includes('“第一句”') && worker.jobs().length === 1, page.text())
  const board = clipboard(page)
  await page.click('复制')
  assert.deepEqual([board.text, page.shows('已复制')], ['第一句', true])
  await again()
  assert.ok(notices()[0].includes('“第一句”') && notices()[0].includes('“第二句”') && worker.jobs().length === 1, 'whatever is copied next takes their place')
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

/** The same as the server does it: shared anew, a session has another id, and is found by its thread. */
async function sharedAnewLater(about: { canEdit?: boolean } = {}) {
  const worker = messenger()
  const now: { id: string | null } = { id: 's1' }
  const jia = () => session({ id: now.id!, thread: 'jia', title: '会话甲', canEdit: about.canEdit ?? true })
  const list = () => [...(now.id ? [now.id === 's1' ? session({ id: 's1', thread: 'jia', title: '会话甲' }) : jia()] : []), session({ id: 's2', title: '会话乙' })]
  await opened({
    ...worker.answers, 'panel.open': () => ({ ...opening(joined, teamView({ sessions: list() })), jobs: worker.jobs() }), 'sessions.list': list,
    'session.get': ({ id, thread }: { id: string; thread?: string }) => (id === 's2' ? session({ id }) : now.id && (id === now.id || thread === 'jia') ? jia() : null)
  })
  return { worker, now }
}
const changed = async () => { await page.post({ what: 'sessions', mine: false }); await page.tick(3_100) }

for (const isOpenedAnew of [false, true]) {
  test(`words that came back as the session stopped being shared, and it is shared anew${isOpenedAnew ? ', while Orca was closed' : ''}: the notice says that it is there again, and one press has them go in, under the name that they had, once`, async () => {
    // Guards: the second round of exploring, 11b. It was tried here with a session that kept its id, which none does.
    const { worker, now } = await sharedAnewLater()
    await page.type('发话', '先别合并')
    await send()
    now.id = null
    await changed()
    await worker.end({ outcome: 'not_sent', why: '这个会话不再共享给你，或者已经从服务器删掉' }, '先别合并')
    await page.post({ what: 'jobs' })
    const { messageId } = starts()[0]!
    assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*你没送到的话：“先别合并”复制$/)
    now.id = 's1-anew'
    await (isOpenedAnew ? again() : changed())
    assert.deepEqual(notices(), ['「会话甲」现在又看得到了。你没送到的话：“先别合并”重试复制'])
    await changed()
    assert.equal(notices().length, 1, 'it is said once')

    await page.click('重试')
    const onceMore = starts().filter(({ id }) => id !== 's1')
    assert.deepEqual(onceMore.map((one) => [one.id, one.messageId, one.text, one.ago]), [['s1-anew', messageId, '先别合并', undefined]])
    assert.deepEqual([notices(), worker.jobs().map(({ work }) => (work as Extract<Work, { kind: 'say' }>).id), page.panel.store.get().open], [[], ['s1-anew'], 's1-anew'])
    await worker.end({ outcome: 'sent', why: '' }, '先别合并')
    await page.post({ what: 'jobs' })
    await again()
    assert.deepEqual([notices(), starts()], [[], []], 'and never again')
  })
}

test('the same of words of which nobody knows whether they arrived: that is said, and their computer is told when that was; and where one may only read now, there is nothing to press', async () => {
  const { worker, now } = await sharedAnewLater()
  await page.type('发话', '在吗')
  await send()
  now.id = null
  await changed()
  await worker.end({ outcome: 'unsure', why: '那台电脑没有及时回应' }, '在吗')
  await page.post({ what: 'jobs' })
  now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), ['「会话甲」现在又看得到了。有的不确定送到没有：再发一次的时候会先在里面找，已经有的不会再送。不确定送到没有的话：“在吗”再发一次复制'])
  await page.click('再发一次')
  assert.equal(typeof starts().at(-1)!.ago, 'number', JSON.stringify(starts()))
  page.close()

  const other = await sharedAnewLater({ canEdit: false })
  await page.type('发话', '在吗')
  await send()
  other.now.id = null
  await changed()
  await other.worker.end({ outcome: 'not_sent', why: '这个会话不再共享给你，或者已经从服务器删掉' }, '在吗')
  await page.post({ what: 'jobs' })
  other.now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), ['「会话甲」现在又看得到了，不过只能看，话送不进去。你没送到的话：“在吗”复制'])
  other.now.id = null
  await changed()
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*“在吗”复制$/, 'gone once more')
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
  // Shared anew it has another id on the server, and one of before says nowhere that it is the same: these words stay where they are to be seen.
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

for (const isOpenedAnew of [false, true]) {
  test(`half a sentence, and the session is shared anew${isOpenedAnew ? ', while Orca was closed' : ''}: it is in the box again, which the notice says, and to have read that takes nothing out of it`, async () => {
    const { now } = await sharedAnewLater()
    await page.type('发话', '先别上线，等我')
    now.id = null
    await changed()
    assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*你写了一半的话：“先别上线，等我”复制$/)
    now.id = 's1-anew'
    await (isOpenedAnew ? again() : changed())
    assert.deepEqual(notices(), ['「会话甲」现在又看得到了。你写了一半的话在它的框里。'])
    await changed()
    assert.equal(notices().length, 1, 'it is said once, and stays until it was read')
    assert.ok(page.find('打开看看'))
    assert.deepEqual([page.storage['draft s1'], page.storage['draft s1-anew']], [undefined, { text: '先别上线，等我', title: '会话甲', thread: 'jia' }])
    await page.click(isOpenedAnew ? '打开看看' : '[title="知道了"]')
    if (!isOpenedAnew) await page.click('[data-key="s1-anew"]')
    assert.deepEqual([notices(), box().value], [[], '先别上线，等我'])
    await changed()
    await again()
    assert.deepEqual([notices(), page.storage['draft s1-anew']], [[], { text: '先别上线，等我', title: '会话甲', thread: 'jia' }])
  })
}

test('the same where one may only read now: there is no box, so the half sentence stays in the notice; and it goes into the box once one may write', async () => {
  const about = { canEdit: false }
  const { now } = await sharedAnewLater(about)
  await page.type('发话', '先别上线，等我')
  now.id = null
  await changed()
  now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), ['「会话甲」现在又看得到了，不过只能看，话送不进去。你写了一半的话：“先别上线，等我”复制'])
  await page.click('打开看看')
  assert.equal(notices().length, 1, 'it is still nowhere else')
  about.canEdit = true
  await changed()
  assert.deepEqual([notices(), box().value], [[], '先别上线，等我'], 'the box is open: that says it')
})

test('half a sentence in a session that is not the open one, which stops being shared: it is said once the list has it no longer', async () => {
  const { now } = await sharedAnewLater()
  await page.type('发话', '先别上线，等我')
  await page.click('[data-key="s2"]')
  now.id = null
  await changed()
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*你写了一半的话：“先别上线，等我”复制$/)
})

// Guards: a test of the whole way that failed now and then, 9 times out of 144 on a busy machine: the notice had the words, and nothing else did.
test('the list says that a session is gone before its open page has heard of it, within half a second after the last key, and the page ends the moment that is told: the half sentence is there again', async () => {
  const { now } = await sharedAnewLater()
  const get = page.answers['session.get'] as (input: { id: string; thread?: string }) => unknown
  page.answers['session.get'] = (input: { id: string; thread?: string }) => (input.thread ? get(input) : new Promise(() => {}))
  await page.type('发话', '先别上线，等我')
  now.id = null
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.match(notices().join('|'), /你写了一半的话：“先别上线，等我”复制$/)
  assert.equal(page.panel.store.get().open, 's1', 'its page has not heard of that yet')
  await again({ ...page.answers, 'session.get': get })
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*你写了一半的话：“先别上线，等我”复制$/)
})

// Guards: the whole way tried in every order, 3 times out of 576: the words were in the box of the session as it is now, and the notice said that it is gone, and nothing of them.
test('a session is shared anew, and only then comes an answer from before that it is gone: the notice goes on saying that it is there, and where the half sentence is', async () => {
  const { now } = await sharedAnewLater()
  const get = page.answers['session.get'] as (input: { id: string; thread?: string }) => unknown
  const slow: (() => void)[] = []
  /** Asked for by its name alone, or, second, by those who look after what was written: the answer is from when it was asked, and comes when the test says. */
  const heldUp = (which: (input: { thread?: string }) => boolean) => (input: { id: string; thread?: string }) => {
    const said = get(input)
    return which(input) ? new Promise((resolve) => slow.push(() => resolve(said))) : said
  }
  const BACK = '「会话甲」现在又看得到了。你写了一半的话在它的框里。'
  await page.type('发话', '先别上线，等我')
  now.id = null
  page.answers['session.get'] = heldUp(({ thread }) => !thread)
  await changed()
  assert.match(notices().join('|'), /你写了一半的话：“先别上线，等我”复制$/)
  let isFirst = true
  page.answers['session.get'] = heldUp(({ thread }) => !thread || (isFirst && !(isFirst = false)))
  await changed() // one more that is asked while it is gone still, and is slow
  now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), [BACK])
  for (const answers of slow) {
    answers()
    await page.tick(0)
    assert.deepEqual(notices(), [BACK])
  }
  await page.click('打开看看')
  assert.equal(box().value, '先别上线，等我')
})

test('one that did not arrive and half a sentence, and the session is shared anew: one notice for both, the half one is in the box, and once the other went in, all of it is read', async () => {
  const { worker, now } = await sharedAnewLater()
  await page.type('发话', '第一句')
  await send()
  await page.type('发话', '第二句还没')
  now.id = null
  await changed()
  await worker.end({ outcome: 'not_sent', why: '这个会话不再共享给你，或者已经从服务器删掉' }, '第一句')
  await page.post({ what: 'jobs' })
  now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), ['「会话甲」现在又看得到了。你写了一半的话在它的框里。你没送到的话：“第一句”重试复制'])
  await page.click('重试')
  assert.deepEqual([notices(), box().value, starts().at(-1)!.text], [[], '第二句还没', '第一句'])
  now.id = null
  await changed()
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*你写了一半的话：“第二句还没”复制$/, 'gone once more')
})

test('a session stops being shared while a colleague only reads it: once it is shared anew, nothing says any more that it is not to be seen', async () => {
  // Guards: in real Orca, two notices of the same session said the opposite of each other.
  const { now } = await sharedAnewLater()
  now.id = null
  await changed()
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*$/)
  now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), [])

  await page.click('[data-key="s1-anew"]')
  now.id = null
  await changed()
  now.id = 's1-once-more'
  await changed()
  await page.click('[data-key="s1-once-more"]')
  await page.type('发话', '先别上线，等我')
  now.id = null
  await changed()
  assert.equal(notices().length, 1)
  now.id = 's1-at-last'
  await changed()
  assert.deepEqual(notices(), ['「会话甲」现在又看得到了。你写了一半的话在它的框里。'], 'also where it was gone more than once')
})

test('nobody knew what became of words as their session stopped being shared: that is said of them, and once it is known that they did not go in, that', async () => {
  const { worker, now } = await sharedAnewLater()
  await page.type('发话', '先别合并')
  await send()
  now.id = null
  await changed()
  await worker.end({ outcome: 'unsure', why: '这个会话不再共享给你，或者已经从服务器删掉' }, '先别合并')
  await page.post({ what: 'jobs' })
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*掉了。不确定送到没有的话：“先别合并”复制$/)
  worker.arrived('先别合并')
  await page.post({ what: 'jobs' })
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*掉了。$/, 'it was there after all: there is nothing left of it to say')
})

test('the same of words that waited in the queue, and were taken out there later: they did not go in, and can once the session is shared anew', async () => {
  const { worker, now } = await sharedAnewLater()
  now.id = null
  const work = { kind: 'say', title: '会话甲', id: 's1', text: '先别合并', messageId: 'm1', thread: 'jia' } as const
  await worker.cameBack(work, { ok: false, kind: 'unsure', text: '这个会话不再共享给你，或者已经从服务器删掉' }, 'card-1')
  await changed()
  await page.post({ what: 'jobs' })
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*不确定送到没有的话：“先别合并”复制$/)
  worker.heardOf('card-1', { fate: 'withdrawn', why: '这个会话不再共享给你，或者已经从服务器删掉' })
  await page.post({ what: 'jobs' })
  assert.match(notices().join('|'), /^「会话甲」已经看不到了：[^|]*你没送到的话：“先别合并”复制$/)
  now.id = 's1-anew'
  await changed()
  assert.deepEqual(notices(), ['「会话甲」现在又看得到了。你没送到的话：“先别合并”重试复制'])
  await page.click('重试')
  assert.deepEqual(starts().map(({ id, text, ago }) => [id, text, ago]), [['s1-anew', '先别合并', undefined]], 'it is sure not to be there: it need not be looked for')
  assert.notEqual(starts()[0]!.messageId, 'm1')
})
