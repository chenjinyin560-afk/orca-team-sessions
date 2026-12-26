/**
 * A session of this person's own is not on the server any more while its page is open: that page stays, and has the session
 * as it is on its computer from then on. Whoever has just stopped sharing it here is not told that it is gone; whoever has
 * not is, as an administrator deleted it, or it was stopped on another computer.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Delivery, ListedSession, Session, SessionDetails } from '../../protocol'
import { fail, held, joined, open, opening, own, ownList, sample, session, settle, teamView, wordsIn, type Answers, type Page } from './kit'
import { messenger, pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const GONE = '「我的会话」已经不在服务器上了：可能停止共享了，也可能被删掉了。你电脑上的会话不受影响。'
const STOPPED = '已停止共享「我的会话」，同事不能再看了。服务器上的那份已经删掉。'

/** The server has it until `leaves`; what is read says under which name it was asked for. */
function server(where: { hostId: string; ownId?: string } = { hostId: 'h1', ownId: 'here own' }) {
  let isThere = true
  const known: Session = session({ id: 's9', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, sourceId: 'own', role: 'view', composer: { kind: 'own' }, here: true, ...where })
  const row = (): ListedSession => own({ ...where, ownId: 'here own', composer: { kind: 'own' }, here: true, ...(isThere ? { sharedId: 's9', visibility: 'team', role: 'view' } : { onlyOn: 'h1' }) })
  const answers: Answers = {
    'panel.open': () => opening(joined, teamView({ sessions: isThere ? [known] : [] })),
    'computers.allSessions': () => ownList(where.hostId === 'h1' ? [row()] : []),
    'session.get': (): SessionDetails | null => (isThere ? { ...known, grants: [] } : null),
    'session.page': ({ id }: { id: string }) => pageOf([turn('a', `读的是 ${id}`)])
  }
  return { answers, leaves: () => { isThere = false } }
}
const openAt = async (tab: 'mine' | 'team', answers: Answers) => {
  page = await open({ answers: sample(answers), storage: { panel: { tab } } })
  await page.click('我的会话')
  assert.ok(page.shows('读的是 s9'), page.text())
}
const head = () => wordsIn(page.root.querySelector('.right .u-head')!)
const button = (name: string) => [...page.root.querySelectorAll<HTMLButtonElement>('.right .u-head button')].find((one) => wordsIn(one) === name)
const share = async () => {
  button('共享设置')!.click()
  await settle()
}
const told = () => [...page.root.querySelectorAll('.toast .grow')].map((one) => one.textContent)
const dialog = () => page.root.querySelector('[role=dialog]')
const inDialog = async (selector: string) => {
  dialog()!.querySelector<HTMLButtonElement>(selector)!.click()
  await settle()
}
const heard = async () => {
  await page.post({ what: 'sessions', mine: true })
  await page.tick(3_000)
}
/** Its page is there, with what its computer has, and it can be shared. */
const isAtHome = () => {
  assert.ok(page.shows('读的是 here own') && !page.shows('读的是 s9'), page.text())
  assert.ok(head().includes('我的会话') && button('共享') && !button('共享设置'), head())
}

for (const isHeardFirst of [true, false]) {
  test(`7 号：whoever stops sharing the session that they have open stays on its page, and is told once that it is done; ${isHeardFirst ? 'the news of that came before the answer' : 'the answer came first'}`, async () => {
    const [{ answers, leaves }, answered] = [server(), held<null>()]
    await openAt('mine', { ...answers, 'session.setAccess': () => answered.answer })
    await share()
    await inDialog('.u-section .btn.danger')
    await inDialog('.df .pri')
    leaves()
    if (isHeardFirst) {
      await heard()
      isAtHome()
      assert.deepEqual([dialog(), told()], [null, []], 'nothing is asked of them any more, and nothing has gone away')
    }
    answered.release(null)
    await settle()
    if (!isHeardFirst) await heard()
    isAtHome()
    assert.deepEqual([dialog(), told()], [null, [STOPPED]])
  })
}

for (const tab of ['mine', 'team'] as const) {
  test(`somebody else has deleted it, or its owner has on another computer: that is said, and its page stays with what is on this one, and with what stands in its box; opened from ${tab}`, async () => {
    const { answers, leaves } = server()
    await openAt(tab, answers)
    await page.type('发话', '还没说完的半句')
    leaves()
    await heard()
    isAtHome()
    assert.deepEqual(told(), [GONE])
    assert.equal((page.find('发话') as HTMLTextAreaElement).value, '还没说完的半句')
    await page.click('[title="知道了"]')
    assert.equal((page.find('发话') as HTMLTextAreaElement).value, '还没说完的半句', 'to have read that takes nothing out of the box')
  })
}

test('it is on another computer, which is not connected: the page stays and says why it cannot be read now', async () => {
  const { answers, leaves } = server({ hostId: 'h3', ownId: 'at h3 own' })
  await openAt('team', { ...answers, 'session.page': ({ id }: { id: string }) => (id === 's9' ? pageOf([turn('a', '读的是 s9')]) : fail('unreachable', '那台电脑现在没有连上')) })
  leaves()
  await heard()
  assert.deepEqual([head().includes('我的会话'), page.shows('那台电脑现在没有连上'), told()], [true, true, [GONE]], page.text())
})

test('no computer is known to have it: there is nothing that its page could show, and it closes', async () => {
  const { answers, leaves } = server({ hostId: '' })
  await openAt('team', answers)
  leaves()
  await heard()
  assert.deepEqual([page.panel.store.get().open, told()], [null, [GONE]])
})

// What did not arrive has no other place than the notice. That it did not is only said of what surely did not: whoever reads it says it once more.
const DELIVERIES: Record<string, { hows: Delivery[]; said: string }> = {
  'did not arrive': { hows: [{ outcome: 'not_sent', why: '那台电脑没连上' }], said: '下面这几句还没送到：“第 1 句”复制' },
  'may have arrived': { hows: [{ outcome: 'unsure', why: '那台电脑没有回话' }], said: '下面这几句不确定送到没有：“第 1 句”复制' },
  'did not arrive, and one that may have': { hows: [{ outcome: 'not_sent', why: '那台电脑没连上' }, { outcome: 'unsure', why: '那台电脑没有回话' }], said: '下面这几句还没送到：“第 1 句”复制下面这几句不确定送到没有：“第 2 句”复制' }
}
for (const [what, { hows, said }] of Object.entries(DELIVERIES)) {
  test(`whoever stops sharing a session of theirs in which one of their messages ${what}: the notice has it, and says that they stopped, also after the panel was opened anew`, async () => {
    const [{ answers, leaves }, worker] = [server(), messenger()]
    const all: Answers = { ...answers, ...worker.answers, 'panel.open': () => ({ ...(answers['panel.open'] as () => object)(), jobs: worker.jobs() }), 'session.setAccess': () => { leaves(); return null } }
    await openAt('mine', all)
    for (const [nth, how] of hows.entries()) {
      await page.type('发话', `第 ${nth + 1} 句`)
      await page.key('发话', 'Enter', { ctrlKey: true })
      await worker.end(how)
      await page.post({ what: 'jobs' })
    }
    await share()
    await inDialog('.u-section .btn.danger')
    await inDialog('.df .pri')
    await heard()
    const warned = () => [...page.root.querySelectorAll('.toast.warn .grow')].map((one) => one.textContent!.replace(/\s+/g, ' ').trim())
    assert.deepEqual(warned(), [`「我的会话」已停止共享。${said}`])
    isAtHome()

    const { storage } = page
    page.close()
    page = await open({ answers: sample(all), storage })
    await page.tick(1_000)
    assert.deepEqual(warned(), [`「我的会话」已停止共享。${said}`])
    await page.click('[title="知道了"]')
    assert.deepEqual(warned(), [])
  })
}

test('the server says no after all: it is still shared, and whoever deletes it later is not taken for its owner', async () => {
  const { answers, leaves } = server()
  await openAt('mine', { ...answers, 'session.setAccess': fail('unreachable', '连不上团队服务器') })
  await share()
  await inDialog('.u-section .btn.danger')
  await inDialog('.df .pri')
  assert.ok(dialog()?.textContent?.includes('没有停止共享：连不上团队服务器'), dialog()?.textContent ?? '')
  await inDialog('[aria-label="关闭"]')
  leaves()
  await heard()
  isAtHome()
  assert.deepEqual(told(), [GONE])
})
