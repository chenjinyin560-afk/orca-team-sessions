/** Whole flows through a session's page with the real worker and a real team server behind it: writing into a colleague's session, sending again what may not have arrived, a session that stops being shared, and one whose owner is removed from the team. */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { ServerLink } from '../../../host/link.mjs'
import { openFlow, until, type Flow } from './flow'
import type { Page } from './kit'
import { removeMember } from '../../../server/test/removing.mjs'

let flow: Flow
beforeEach(async () => {
  flow = await openFlow()
})
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

type Heard = { from: string; text: string; messageId: string }

/**
 * A computer of a colleague's that stays connected, with one session the whole team may write into. What it is asked to
 * type it puts into the session under the writer's name, as the real program does, and says that it did.
 * `isOld`: it does not know of a message by its name whether it had it.
 */
async function sharing(colleague: ServerLink, title: string, takes: (id: string) => Promise<boolean | 'unheard'> = async () => true, { isOld = false } = {}) {
  const { id: hostId } = await colleague.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const shares = async (): Promise<string> => (await colleague.call('POST', '/api/sessions', { hostId, sourceId: title, title, project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })).id
  let id = await shares()
  const first = id
  const items = [{ id: 'i0', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }]
  const bring = () => colleague.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items })
  const heard: Heard[] = []
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    void colleague.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call') return
      void (async () => {
        if (data.method === 'say') {
          const { from, text, messageId } = data.params as Heard
          heard.push({ from, text, messageId })
          const how = await takes(id)
          if (!how) return colleague.call('POST', `/api/calls/${data.callId}`, { error: { code: 'failed', message: '这个会话没有共享' } })
          items.push({ id: `i${items.length}`, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: `【${from}】${text}` }] })
          if (how === 'unheard') return colleague.call('POST', `/api/calls/${data.callId}`, { error: { code: 'unsure', message: '不确定送到没有' } })
        }
        if (data.method === 'say.hasArrived') return colleague.call('POST', `/api/calls/${data.callId}`, { value: !isOld && heard.some(({ messageId }) => messageId === data.params.messageId) })
        await colleague.call('POST', `/api/calls/${data.callId}`, { value: null })
        if (data.method === 'say') await bring()
      })().catch(() => {})
    }, stop.signal)
  })
  const settle = async () => {
    await bring()
    await colleague.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'idle' })
  }
  await settle()
  /** Once more, after its owner had stopped: the server gives it another id. */
  const sharesAnew = async () => {
    id = await shares()
    await settle()
    return id
  }
  return { id: first, hostId, heard, bring, sharesAnew, leave: () => stop.abort() }
}

/** Joins as 安, and opens the one session a colleague shares. */
async function reading(page: Page): Promise<void> {
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '安')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.find('团队'), page)
  await page.click('团队')
  await until(() => page.shows('博的会话'), page)
  await page.click('[data-key]')
  // Its row in the list says these words, too: here they are to stand in the conversation.
  await until(() => page.root.querySelector('.turn .bubble') && page.find('发话'), page)
}

const box = (page: Page) => page.find('发话') as HTMLTextAreaElement
/** What people said in the conversation on screen, and who. */
const said = (page: Page) => [...page.root.querySelectorAll('.turn .bubble')].map((bubble) => [bubble.querySelector('.who')?.textContent, bubble.querySelector('.words')?.textContent])

test('someone writes into a colleague’s session from its page: his computer types it under her name, the box is empty again, and the conversation shows it as hers', async () => {
  const { page } = flow
  const shared = await sharing(await flow.colleague('博'), '博的会话')
  try {
    await reading(page)
    assert.deepEqual(said(page), [['博', '先跑测试']])
    await page.type('发话', '再跑一遍')
    await page.key('发话', 'Enter', { ctrlKey: true })
    await until(() => shared.heard.length === 1)
    assert.deepEqual(shared.heard.map(({ from, text }) => [from, text]), [['安', '再跑一遍']])
    await until(() => box(page).value === '', page)
    await until(() => !page.root.querySelector('.delivery') && said(page).length === 2, page)
    assert.deepEqual(said(page), [['博', '先跑测试'], ['我', '再跑一遍']], 'once, as hers, without her name in front')
    assert.equal(page.root.querySelectorAll('.toast.warn, .toast.danger').length, 0, page.text())
  } finally {
    shared.leave()
  }
})

test('小李’s connection breaks just as the words of 小王 were typed there: that nobody knows it is said, and once the conversation shows them, they stand there alone', async () => {
  // Guards: the second round of exploring: the same words stood twice, and the second ones were for their author to delete.
  const { page } = flow
  const shared = await sharing(await flow.colleague('博'), '博的会话', async () => 'unheard')
  try {
    await reading(page)
    await page.type('发话', '再跑一遍')
    await page.key('发话', 'Enter', { ctrlKey: true })
    await until(() => page.shows('不确定送到没有') && page.find('再发一次'), page)
    await shared.bring()
    await until(() => said(page).length === 2, page)
    await until(() => !page.find('再发一次') && !page.root.querySelector('.delivery'), page)
    assert.deepEqual([said(page), shared.heard.length], [[['博', '先跑测试'], ['我', '再跑一遍']], 1])
  } finally {
    shared.leave()
  }
})

test('a message of which nobody knows whether it arrived still stands in its session after the panel was closed; sent again as it is, it has the id it had', async () => {
  let { page } = flow
  const shared = await sharing(await flow.colleague('博'), '博的会话', undefined, { isOld: true })
  const note = flow.store.noteVisit
  try {
    await reading(page)
    // The server fails after his computer has typed the message: she never hears how it went.
    flow.store.noteVisit = () => {
      throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR' })
    }
    await page.type('发话', '在吗')
    await page.key('发话', 'Enter', { ctrlKey: true })
    await until(() => page.shows('不确定送到没有'), page)
    flow.store.noteVisit = note
    assert.ok(page.shows('要是上一句其实进去了，AI 会听到两遍') && box(page).value === '', page.text())
    await until(() => (page.storage.panel as { open?: string } | undefined)?.open === shared.id, page)

    page = await flow.reopen()
    await until(() => page.find('再发一次') && page.shows('不确定送到没有'), page)
    await page.click('再发一次')
    await until(() => shared.heard.length === 2)
    assert.equal(shared.heard[1].messageId, shared.heard[0].messageId, 'his computer can tell that it is the same message')
    await until(() => !page.shows('不确定送到没有'), page)
  } finally {
    flow.store.noteVisit = note
    shared.leave()
  }
})

test('小王 sends in the very moment in which 小李 stops sharing, 小李 shares it with the whole team again, and 小王 opens it: the notice says that it is there again, and 重试 puts the words in, once', async () => {
  // Guards: the second round of exploring, 11b, in its three steps.
  const { page } = flow
  const bob = await flow.colleague('博')
  let isUnshared = false
  const shared = await sharing(bob, '博的会话', async (id) => {
    if (isUnshared) return true
    isUnshared = true
    await bob.call('DELETE', `/api/sessions/${id}`)
    return false
  })
  try {
    await reading(page)
    await page.type('发话', '退回来的一句')
    await page.key('发话', 'Enter', { ctrlKey: true })
    await until(() => page.shows('已经看不到了') && page.shows('“退回来的一句”'), page)
    const again = await shared.sharesAnew()
    assert.notEqual(again, shared.id)
    await until(() => page.shows('「博的会话」现在又看得到了'), page)
    assert.ok(!page.shows('已经看不到了'), page.text())
    await page.click('打开看看')
    await until(() => page.root.querySelector('.turn .bubble') && page.find('发话'), page)
    assert.ok(page.shows('现在又看得到了'), 'it stays until these words are settled')
    await page.click('重试')
    await until(() => said(page).length === 2, page)
    assert.deepEqual(said(page), [['博', '先跑测试'], ['我', '退回来的一句']])
    const [first, second, ...others] = shared.heard
    assert.deepEqual([first!.messageId === second!.messageId, others, page.shows('现在又看得到了')], [true, [], false])
  } finally {
    shared.leave()
  }
})

// Guards: the second round of exploring, 12, in its three steps; and the same where the owner is removed, or takes her from the chosen people.
for (const [how, ends] of Object.entries({
  '停止共享': (bob: ServerLink, id: string) => bob.call('DELETE', `/api/sessions/${id}`),
  '只给别人看了': (bob: ServerLink, id: string) => bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
})) {
  test(`小王 has written half a sentence and not sent it, ${how}, and 小李 shares it anew: her words are on screen all the time, also after Orca was closed`, async () => {
    const bob = await flow.colleague('博')
    const shared = await sharing(bob, '博的会话')
    try {
      await reading(flow.page)
      await flow.page.type('发话', '写了一半还没')
      await ends(bob, shared.id)
      await until(() => flow.page.shows('「博的会话」已经看不到了') && flow.page.shows(/你写了一半的话：\s*“写了一半还没”/), flow.page)
      const again = await flow.reopen()
      await until(() => again.shows('「博的会话」已经看不到了') && again.shows(/你写了一半的话：\s*“写了一半还没”/), again)
      await shared.sharesAnew()
      await until(() => again.shows('「博的会话」现在又看得到了。你写了一半的话在它的框里。'), again)
      await again.click('打开看看')
      await until(() => again.root.querySelector('.turn .bubble') && again.find('发话'), again)
      assert.equal((again.find('发话') as HTMLTextAreaElement).value, '写了一半还没')
      assert.ok(!again.shows('现在又看得到了'), again.text())
    } finally {
      shared.leave()
    }
  })
}

test('a session that its owner stops sharing while a colleague reads it closes in her panel, which says which session it was', async () => {
  const { page } = flow
  const bob = await flow.colleague('博')
  const shared = await sharing(bob, '博的会话')
  try {
    await reading(page)
    await bob.call('DELETE', `/api/sessions/${shared.id}`)
    await until(() => page.shows('「博的会话」已经看不到了'), page)
    assert.ok(page.panel.store.get().open === null && !page.root.querySelector('.talk'), page.text())
    await until(() => !page.root.querySelector('[data-key]'), page)
  } finally {
    shared.leave()
  }
})

test('86 号：an administrator removes somebody while a colleague has their session open and has just written into it: the page closes and says why, her words come back to her, and the session is in no list', async () => {
  const { page } = flow
  const bob = await flow.colleague('博')
  const shared = await sharing(bob, '博的会话')
  try {
    await bob.call('PUT', `/api/sessions/${shared.id}/state`, { hostId: shared.hostId, state: 'waiting' }) // so that her words wait until he is through with what his agent asks
    await reading(page)
    await page.type('发话', '先用分页')
    await page.key('发话', 'Enter', { ctrlKey: true })
    await until(() => page.shows('先用分页') && box(page).value === '', page)
    const { id } = (await flow.boss.call('GET', '/api/users')).find(({ name }: { name: string }) => name === '博')
    await removeMember(flow.boss, id)
    await until(() => page.panel.store.get().open === null && page.shows('博 已不在团队，这个会话已经删掉。'), page)
    assert.ok(!page.root.querySelector('.talk'), page.text())
    await until(() => page.shows('先用分页') && !page.root.querySelector('[data-key]'), page)
    assert.deepEqual([shared.heard, await flow.ask('sessions.list', {})], [[], { ok: true, value: [] }], 'nothing of hers went in')
    await assert.rejects(bob.call('GET', '/api/me'), (error) => (error as { code: string }).code === 'signed_out')
  } finally {
    shared.leave()
  }
})
