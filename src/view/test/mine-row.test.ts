/** A row of 我的: a press unfolds what is known of the session, its title and its button do something at once, and the keyboard does all of it. */
import { afterEach, assert, test } from 'orca/testing'
import type { ListedSession } from '../../protocol'
import { NOON, about, fail, held, joined, listed, open, opening, own, ownList, sample, session, teamView, wordsIn, type Answers, type Page } from './kit'
import { menuIn, rightClick } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const mine = async (sessions: ListedSession[], more: Answers = {}) => {
  page = await open({ answers: sample({ 'computers.allSessions': ownList(sessions), ...more }), storage: { panel: { tab: 'mine' } } })
}
const row = (key: string) => page.root.querySelector<HTMLElement>(`.left [data-key="ann/${key}"]`)!
const unfolded = () => page.root.querySelector<HTMLElement>('.left .about')
/** A test that fails over a piece of the page would print all of it. */
const isUnfolded = () => unfolded() !== null
const buttonsIn = (element: Element) => [...element.querySelectorAll('.btn')].map(wordsIn)
const focused = () => page.root.ownerDocument.activeElement as HTMLElement
const codex = listed({ workspaceId: 'w1' })

test('a press anywhere on a row unfolds the folder, the first words, the last ones and the model; another press folds it', async () => {
  await mine([codex, own({ id: 'k', updatedAt: NOON - 3 * 3_600_000 })], { 'computers.aboutSession': about({ last: [{ who: 'person', text: '【陈工】再跑一遍测试' }, { who: 'agent', text: '都过了' }], model: 'gpt-6-astra' }) })
  assert.deepEqual([row('codex:codex').getAttribute('role'), row('codex:codex').getAttribute('aria-expanded'), isUnfolded()], ['button', 'false', false])
  await page.click('[data-key="ann/codex:codex"]')
  assert.deepEqual(page.last('computers.aboutSession'), { place: 'local', agent: 'codex', sessionId: 'codex' })
  assert.deepEqual([row('codex:codex').getAttribute('aria-expanded'), row('codex:codex').nextElementSibling === unfolded()], ['true', true])
  for (const words of ['文件夹 /work/web', '第一句 登录老是失败，看看为什么', '陈工： 再跑一遍测试', 'Codex： 都过了', '模型 gpt-6-astra']) assert.ok(wordsIn(unfolded()!).includes(words), wordsIn(unfolded()!))
  assert.equal(page.count('session.openInOrca'), 0, 'nothing was opened')
  await page.click('[data-key="ann/k"]')
  assert.equal(page.root.querySelectorAll('.about').length, 2, 'the one before stays')
  await page.click('[data-key="ann/codex:codex"]')
  await page.click('[data-key="ann/k"]')
  assert.equal(isUnfolded(), false)
})

test('unfolded, a row offers what holds for the session: opening it, sharing it, copying it', async () => {
  await mine([
    codex, own({ id: 'mine', here: true, state: 'closed' }), own({ id: 'shared', sharedId: 's9', visibility: 'team', here: true, state: 'closed' }), own({ id: 'far', sharedId: 's8', visibility: 'team', state: 'closed' }),
    listed({ id: 'cline', agent: { kind: 'cline', name: 'Cline' } })
  ])
  const offers: Record<string, string[]> = {}
  for (const key of ['codex:codex', 'mine', 'shared', 'far', 'cline:cline']) {
    await page.click(`[data-key="ann/${key}"]`)
    offers[key] = buttonsIn(unfolded()!)
    await page.click(`[data-key="ann/${key}"]`)
  }
  assert.deepEqual(offers, {
    'codex:codex': ['在 Orca 里打开'], mine: ['在 Orca 里打开', '共享'], shared: ['在 Orca 里打开', '共享设置', '复制会话'], far: ['打开', '共享设置', '复制会话'], 'cline:cline': []
  })
  await page.click('[data-key="ann/cline:cline"]')
  assert.ok(wordsIn(unfolded()!).startsWith('Orca 不替插件打开 Cline 的会话。'), 'what cannot be done says why')
})

test('the title and the button open at once, and unfold nothing', async () => {
  await mine([codex, own({ id: 'shared', title: '共享过的', sharedId: 's9', visibility: 'team' }), own({ id: 'mine', title: '没共享的', here: true, state: 'closed' })])
  await page.click('[data-key="ann/codex:codex"] .t')
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.deepEqual([page.count('session.openInOrca'), isUnfolded()], [2, false])
  await page.click('[data-key="ann/mine"] .t')
  assert.deepEqual([page.last('session.show'), isUnfolded()], [{ hostId: 'h1', sessionId: 'mine', way: 'chat' }, false], 'one that nobody else sees opens in Orca')
  await page.click('[data-key="ann/shared"] .t')
  assert.deepEqual([page.panel.store.get().open, isUnfolded()], ['ann/shared', false], 'one that is on the server opens here')
})

test('a session that is open in Orca says so, and its button reads as that of one that is closed; also one of Claude’s, beside 共享', async () => {
  await mine([listed({ state: 'idle', workspaceId: 'w1' }), listed({ id: 'busy', state: 'working', workspaceId: 'w1' }), listed({ id: 'shut' }), own({ here: true, state: 'idle' }), own({ id: 'shut', here: true, state: 'closed' }), own({ id: 'away', state: 'idle' })])
  assert.deepEqual(['codex:codex', 'codex:busy', 'codex:shut', 'own', 'shut', 'away'].map((key) => buttonsIn(row(key))), [['在 Orca 里打开'], ['在 Orca 里打开'], ['在 Orca 里打开'], ['在 Orca 里打开', '共享'], ['在 Orca 里打开', '共享'], ['共享']])
  assert.ok(wordsIn(row('codex:codex')).includes('在 Orca 里开着') && row('codex:busy').querySelector('[aria-label="正在运行"]') && wordsIn(row('own')).endsWith('开着'), page.text())
  const { answer, release } = held<unknown>()
  page.answers['session.openInOrca'] = answer
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.deepEqual(buttonsIn(row('codex:codex')), ['正在打开…'])
  release(null)
  await page.tick(0)
  assert.deepEqual(buttonsIn(row('codex:codex')), ['在 Orca 里打开'])
})

test('one that is shared and closed, opened from its menu, says in its row that it is being opened, in either list, and no more once it is there', async () => {
  const onServer = session({ id: 's9', title: '我的会话', mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', here: true, state: 'closed', composer: { kind: 'own' } })
  const { answer, release } = held<unknown>()
  await mine([own({ sharedId: 's9', visibility: 'team', here: true, state: 'closed' })], { 'session.show': answer, 'panel.open': opening(joined, teamView({ sessions: [onServer] })) })
  assert.deepEqual(buttonsIn(row('own')), ['共享设置'])
  await rightClick(page, row('own'))
  ;[...menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((one) => one.textContent === '在 Orca 里打开')!.click()
  await page.tick(0)
  assert.deepEqual(buttonsIn(row('own')), ['正在打开…', '共享设置'])
  await page.click('团队')
  await page.tick(0)
  assert.ok(wordsIn(row('own')).includes('正在打开…'), wordsIn(row('own')))
  release(null)
  await page.tick(0)
  assert.equal(wordsIn(row('own')).includes('正在打开…'), false)
  await page.click('我的')
  await page.tick(0)
  assert.deepEqual(buttonsIn(row('own')), ['共享设置'])
})

test('while it is read it says so; what could not be read is tried again; and of an agent that nothing of ours reads, that is said', async () => {
  const { answer, release } = held<unknown>()
  await mine([codex], { 'computers.aboutSession': answer })
  await page.click('[data-key="ann/codex:codex"]')
  assert.ok(wordsIn(unfolded()!).includes('正在读取') && buttonsIn(unfolded()!).includes('在 Orca 里打开'), 'what can be done need not wait')
  release(fail('offline', '那台电脑现在没有连上'))
  await page.tick(0)
  assert.ok(wordsIn(unfolded()!).includes('没读到这个会话的内容：那台电脑现在没有连上'))
  page.answers['computers.aboutSession'] = null
  await page.click('重试')
  assert.ok(wordsIn(unfolded()!).includes('插件读不到这个会话里说了什么'), wordsIn(unfolded()!))
})

test('what was said since is there as well, without the words before it going away meanwhile', async () => {
  await mine([codex])
  await page.click('[data-key="ann/codex:codex"]')
  const { answer, release } = held<unknown>()
  page.answers['computers.aboutSession'] = answer
  await page.post({ what: 'sessions', mine: true })
  assert.equal(page.count('computers.aboutSession'), 1, 'nothing was said since')
  page.answers['computers.allSessions'] = ownList([{ ...codex, updatedAt: NOON }])
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual([page.count('computers.aboutSession'), wordsIn(unfolded()!).includes('都过了')], [2, true])
  release(about({ last: [{ who: 'agent', text: '又改了一处' }] }))
  await page.tick(0)
  assert.ok(wordsIn(unfolded()!).includes('又改了一处') && !wordsIn(unfolded()!).includes('都过了'))
})

test('with the keyboard: the arrow keys go from row to row, also past one that is unfolded, the blank key unfolds, Enter opens, and one comes back to the row one came from', async () => {
  await mine([own({ id: 'shared', sharedId: 's9', visibility: 'team' }), codex, listed({ id: 'cline', agent: { kind: 'cline', name: 'Cline' } })])
  const at = () => focused().dataset.key
  row('codex:codex').focus()
  await page.press(' ')
  assert.ok(isUnfolded())
  await page.press('ArrowDown')
  assert.equal(at(), 'ann/cline:cline')
  await page.press('Enter')
  assert.equal(row('cline:cline').getAttribute('aria-expanded'), 'true', 'where there is no way to open it, it shows what there is')
  await page.press('ArrowUp')
  await page.press('Enter')
  assert.deepEqual([page.count('session.openInOrca'), at()], [1, 'ann/codex:codex'])
  await page.press('ArrowUp')
  await page.press('Enter')
  assert.equal(page.panel.store.get().open, 'ann/shared')
  await page.press('Escape')
  assert.deepEqual([page.panel.store.get().open, at()], [null, 'ann/shared'])
})

test('after 打开 the keyboard goes to the terminal, or to the chat: Orca is asked again while the panel still has it, and no more once it has gone, or once somebody goes on in the panel', async () => {
  await mine([codex, own({ id: 'k', here: true, state: 'closed' }), own({ id: 'far', hostId: 'h2', here: true, state: 'closed' })], { 'session.openInOrca': { said: '', copy: null }, 'session.show': null })
  page.hasKeys = true
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.deepEqual([page.count('session.openInOrca'), buttonsIn(row('codex:codex'))], [1, ['在 Orca 里打开']])
  await page.tick(250)
  assert.deepEqual(page.asked.filter(([name]) => name === 'session.openInOrca').map(([, input]) => input), [1, 2].map(() => ({ workspaceId: 'w1', agent: 'codex', sessionId: 'codex', way: 'chat' })))
  page.hasKeys = false
  await page.tick(5_000)
  assert.equal(page.count('session.openInOrca'), 2, 'it has gone')

  page.hasKeys = true
  await page.click('[data-key="ann/k"] .t')
  await page.tick(250)
  assert.equal(page.count('session.show'), 2)
  await page.key('找我的会话', 'a')
  await page.tick(5_000)
  assert.equal(page.count('session.show'), 2, 'somebody types here')

  await page.click('[data-key="ann/k"] .t')
  await page.tick(60_000)
  assert.equal(page.count('session.show'), 2 + 1 + 12, 'and not for ever')

  await page.click('[data-key="ann/far"] .t')
  await page.tick(5_000)
  assert.equal(page.count('session.show'), 2 + 1 + 12 + 1, 'on another computer it might be opened twice')
})

// Guards: on the real Orca, of two that were pressed within 150 ms the first was in front in the end, in 3 of 4 rounds. The panel had not noticed the second press, and asked for the first one again.
test('two are pressed one right after the other, before the first is in front: only the second is asked for again, so that it stays there', async () => {
  const first = held<{ said: string; copy: null }>()
  await mine([codex, own({ id: 'k', here: true, state: 'closed' })], { 'session.openInOrca': () => first.answer, 'session.show': null })
  page.hasKeys = true
  const press = async (what: string) => {
    const { Event: Any } = page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }
    page.find(what)!.dispatchEvent(new Any('pointerdown', { bubbles: true }))
    await page.click(what)
  }
  await press('[data-key="ann/codex:codex"] .btn')
  await press('[data-key="ann/k"] .t')
  first.release({ said: '', copy: null })
  await page.tick(5_000)
  assert.deepEqual([page.count('session.openInOrca'), page.count('session.show')], [1, 1 + 12])
})

test('what somebody wrote is shown as text, wherever it stands in what is unfolded', async () => {
  const evil = '<img src=x onerror=alert(1)>'
  await mine([codex], { 'computers.aboutSession': about({ folder: evil, first: evil, last: [{ who: 'agent', text: evil }], model: evil }) })
  await page.click('[data-key="ann/codex:codex"]')
  assert.deepEqual([page.root.querySelectorAll('.about img').length, wordsIn(unfolded()!).split(evil).length], [0, 5])
})
