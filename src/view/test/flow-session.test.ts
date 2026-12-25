/** Whole flows through a session's page with the real worker and a real team server behind it: writing into a colleague's session, sending again what may not have arrived, and a session that stops being shared. */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { ServerLink } from '../../../host/link.mjs'
import { openFlow, until, type Flow } from './flow'
import type { Page } from './kit'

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
 */
async function sharing(colleague: ServerLink, title: string) {
  const { id: hostId } = await colleague.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const { id } = await colleague.call('POST', '/api/sessions', { hostId, sourceId: title, title, project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
  const items = [{ id: 'i0', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }]
  const bring = () => colleague.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items })
  const heard: Heard[] = []
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    void colleague.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call') return
      if (data.method === 'say') {
        const { from, text, messageId } = data.params as Heard
        heard.push({ from, text, messageId })
        items.push({ id: `i${items.length}`, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: `【${from}】${text}` }] })
      }
      void colleague.call('POST', `/api/calls/${data.callId}`, { value: null }).then(() => (data.method === 'say' ? bring() : null)).catch(() => {})
    }, stop.signal)
  })
  await bring()
  await colleague.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'idle' })
  return { id, hostId, heard, leave: () => stop.abort() }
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

test('a message of which nobody knows whether it arrived still stands in its session after the panel was closed; sent again as it is, it has the id it had', async () => {
  let { page } = flow
  const shared = await sharing(await flow.colleague('博'), '博的会话')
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
    assert.ok(page.shows('先看一眼上面的对话') && box(page).value === '', page.text())
    await until(() => (page.storage.panel as { open?: string } | undefined)?.open === shared.id, page)

    page = await flow.reopen()
    await until(() => page.find('重试') && page.shows('不确定送到没有'), page)
    await page.click('重试')
    await until(() => shared.heard.length === 2)
    assert.equal(shared.heard[1].messageId, shared.heard[0].messageId, 'his computer can tell that it is the same message')
    await until(() => !page.shows('不确定送到没有'), page)
  } finally {
    flow.store.noteVisit = note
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
      const { id } = await bob.call('POST', '/api/sessions', { hostId: shared.hostId, sourceId: '博的会话', title: '博的会话', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
      const last = await flow.reopen()
      await until(() => last.shows('写了一半还没'), last)
      if (id === shared.id) return
      await last.click('[title="知道了"]')
      const none = await flow.reopen()
      await until(() => none.find('团队'), none)
      assert.ok(!none.shows('写了一半还没'), none.text())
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
