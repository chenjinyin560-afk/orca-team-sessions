/** What this person wrote into sessions and what only the panel has: it is there again after the page has ended at any moment, once, and where Orca does not take it that is said. */
import { afterEach, assert, test } from 'orca/testing'
import type { Work } from '../../protocol'
import { joined, open, opening, sample, session, teamView, type Answers, type Page } from './kit'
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
  page = await open({ answers, storage: { panel: { tab: 'team', open: 's1' }, ...storage } })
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
  assert.deepEqual(page.storage['draft s1'], { text: '写到一半，又一句' })
  await page.click('[data-key="s2"]')
  await page.type('发话', '给乙的')
  await page.tick(500)
  assert.deepEqual([page.storage['draft s2'], 'drafts' in (page.storage.panel as object)], [{ text: '给乙的' }, false], 'apart from where one was in the panel')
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
    assert.deepEqual(page.storage['draft s1'], { text: `最后一句，${leaves}` })
    page.close()
  }
  await opened()
  await page.type('发话', '最后一句')
  const { storage } = page
  page.close()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await opened({}, storage)
  assert.equal(box().value, '最后一句', 'nor when the page is closed')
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
  assert.deepEqual(kept, [undefined, { text: '在吗', was: message }], 'the first time it was read, the second time taken back')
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
  assert.deepEqual([warned(), page.storage['draft s2']], [false, { text: '短了' }])
})

test('while Orca lets the panel ask no more, what was typed waits, and is saved as soon as it does', async () => {
  await opened()
  await page.tick(10_000)
  for (let nth = 0; nth < 120; nth++) void page.panel.acts.readTeam()
  await page.type('发话', '写到一半')
  await page.tick(500)
  assert.deepEqual([page.storage['draft s1'], page.refused > 0, foot().includes('没存下来')], [undefined, true, false])
  await page.tick(10_000)
  assert.deepEqual([page.storage['draft s1'], foot().includes('没存下来')], [{ text: '写到一半' }, false])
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
