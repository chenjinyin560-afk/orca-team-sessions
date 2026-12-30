/** What colleagues wrote is shown as text and is never part of the page: no title, name or message becomes an element or asks the worker for anything. */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, assert, test } from 'orca/testing'
import { colleague, fail, joined, listed, open, opening, own, ownList, sample, session, teamView, type Page } from './kit'
import { chooseIn } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const HOSTILE = '<img src=x onerror="orca.plugin.request(\'team.leave\')"><script>orca.plugin.request("team.leave")</script><b>粗</b>'
const ALLOWED = ['DIV', 'SPAN', 'BUTTON', 'INPUT', 'SELECT', 'OPTION', 'LABEL', 'B', 'I', 'svg', 'path', 'circle', 'rect', 'TEXTAREA', 'P', 'PRE', 'CODE', 'MARK', 'A', 'UL', 'OL', 'LI', 'TABLE', 'TR', 'TH', 'TD', 'H2', 'H3', 'HEADER', 'SECTION']

/** Nothing on the page that the panel's own code did not put there. */
function assertOnlyOurs(): void {
  const strange = [...page.root.querySelectorAll('*')].filter((element) => !ALLOWED.includes(element.tagName) || [...element.attributes].some(({ name }) => name.startsWith('on')))
  assert.deepEqual(strange.map((element) => element.outerHTML.slice(0, 120)), [])
  assert.deepEqual(page.asked.map(([name]) => name).filter((name) => name === 'team.leave'), [])
}

test('page code in a title, a name, a project, a message or a reason is shown as the text it is, in every list and dialog', async () => {
  const bad = session({ title: HOSTILE, owner: HOSTILE, project: HOSTILE, preview: { from: 'person', text: `【${HOSTILE}】${HOSTILE}` }, state: 'working', doing: { name: HOSTILE, about: HOSTILE } })
  const lost = session({ id: 's2', title: `${HOSTILE}2`, excerpt: HOSTILE })
  const people = [colleague({ id: 'ann', name: '安' }), colleague({ id: 'bob', name: HOSTILE })]
  const jobs = [{ id: 'j', about: 'x', work: { kind: 'connect' as const, title: HOSTILE, place: 'ssh:x' }, startedAt: 1, endedAt: 2, state: 'failed' as const, failure: fail('failed', HOSTILE) }]
  const answers = sample({
    'panel.open': opening({ ...joined, problem: HOSTILE }, teamView({ people, projects: [HOSTILE], sessions: [bad, lost], active: [bad] }), jobs),
    'computers.list': [{ place: 'local', hostId: 'h1', name: HOSTILE, online: true }, { place: 'ssh:x', hostId: null, name: HOSTILE, online: false, usedBy: HOSTILE }],
    'computers.sessions': [own({ title: HOSTILE, project: HOSTILE, preview: { from: 'agent', text: HOSTILE } })]
  })
  page = await open({ answers })
  assert.ok(page.root.textContent?.includes('<img src=x onerror='), 'it is there to read')
  assertOnlyOurs()
  for (const press of ['筛选', '[data-key="s1"]', '接管', '取消', '返回', '我的']) {
    await page.click(press)
    assertOnlyOurs()
  }
  await chooseIn(page, '.left [data-key]', '共享')
  assertOnlyOurs()
  for (const press of ['取消', '设置']) {
    await page.click(press)
    assertOnlyOurs()
  }
})

test('page code in what Orca says of a session, its title, branch or agent, and in why it lists none, is text', async () => {
  const lists = [ownList([listed({ title: HOSTILE, branch: HOSTILE, agent: { kind: HOSTILE, name: HOSTILE }, state: 'idle' })]), ownList([own()], { orca: { kind: 'failed', why: HOSTILE } })]
  page = await open({ answers: sample({ 'computers.allSessions': () => lists.shift() }), storage: { panel: { tab: 'mine' } } })
  assert.equal(page.root.querySelector('.item .t')?.textContent, HOSTILE)
  assert.equal(page.root.querySelector('.item .u-agent')?.getAttribute('aria-label'), HOSTILE, 'the agent goes by what Orca calls it')
  assertOnlyOurs()
  await page.post({ what: 'sessions', mine: true })
  assert.ok(page.shows(`（${HOSTILE}）`), page.text())
  assertOnlyOurs()
})

test('when reading fails with page code in the reason, the reason is text', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(joined, fail('failed', HOSTILE)), 'computers.list': fail('failed', HOSTILE) }) })
  assertOnlyOurs()
  await page.click('我的')
  assert.ok(page.shows('没读到你的电脑') && page.shows('<img src=x'), page.text())
  assertOnlyOurs()
})

test('nowhere in the panel’s code is text put into the page as page code', () => {
  const folder = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
  const files = (readdirSync(folder, { recursive: true }) as string[]).filter((name) => /\.(ts|html)$/.test(name) && !name.endsWith('.test.ts') && !name.startsWith('lib') && !name.startsWith('test'))
  assert.ok(files.length > 15, String(files))
  const FORBIDDEN = /innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write|\beval\(|new Function|srcdoc|javascript:/
  assert.deepEqual(files.filter((name) => FORBIDDEN.test(readFileSync(path.join(folder, name), 'utf8'))), [])
})
