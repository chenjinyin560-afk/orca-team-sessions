/**
 * Presses everything that can be pressed, from every screen in several states, and from what each press leads to, three
 * presses deep. A press must do something: change what is on screen, ask the worker, bring the keyboard somewhere else, or lead to another
 * place in a conversation, which only a real page can show. Nothing may go wrong on the way,
 * nothing may read “undefined”, and what colleagues wrote must stay text. That takes minutes, so the screens are shared
 * out among the test files that call `pressing`, which run side by side.
 */
import { assert, test } from 'orca/testing'
import type { Computer, Job, Member, Status, Work } from '../../protocol'
import { NOON, admin, ann, bob, colleague, fail, focusElsewhere, installed, joined, listed, longHistory, nameOf, narrow, nobody, open, opening, own, ownList, PRESSABLE, sample, session, settle, teamView, thisComputer, wordsIn, type Answers, type Page } from './kit'
import { chooseIn, menuIn, rightClick } from './pointing'
import { HOSTILE, NEWER } from './pressing-newer'
import { call, calls, pageOf, talk, text, turn } from './talk'

const NOW = NOON
const DAY = 86_400_000
const box: Computer = { place: 'ssh:box', hostId: null, name: '开发机', online: false }

const sessions = [
  session({ id: 'run', title: `正在跑的 ${HOSTILE}`, state: 'working', doing: { name: 'Bash', about: 'npm test' } }),
  session({ id: 'wait', title: '等确认的', state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' }, composer: { kind: 'none', why: 'waiting' } }),
  session({ id: 'idle', title: '开着的', state: 'idle' }),
  session({ id: 'closed', title: '关着的', state: 'closed', canEdit: false, updatedAt: NOW - 2 * DAY, composer: { kind: 'none', why: 'view' } }),
  session({ id: 'lost', title: '断开的', state: 'closed', lastState: 'working', updatedAt: NOW - 9 * DAY }),
  session({ id: 'mine', title: '我自己的', owner: '安', ownerId: 'ann', mine: true, visibility: 'private', hostId: 'h1', sourceId: 'own2', composer: { kind: 'own' }, here: true })
]
const people = [colleague(ann, { isAdmin: true, online: true }), colleague(bob, { online: true }), colleague({ id: 'x', name: HOSTILE }, { online: false })]
const full = () => teamView({ people, projects: ['web', 'api'], sessions, active: sessions.slice(0, 3) })
const ownSessions = [
  own({ id: 'own2', title: '我自己的', sharedId: 'mine', visibility: 'private' }),
  own({ id: 'own3', title: '共享给大家的', sharedId: 'srv3', visibility: 'team', role: 'edit', state: 'working' }),
  own({ id: 'own4', title: `没共享的 ${HOSTILE}`, state: 'waiting' }),
  own({ id: 'own5', title: '很久以前的', updatedAt: NOW - 60 * DAY })
]

const computers: Computer[] = [
  thisComputer, box, { place: 'ssh:old', hostId: 'h2', name: `旧版的 ${HOSTILE}`, online: true, outdated: true },
  { place: 'ssh:shared', hostId: 'h3', name: '共用的', online: false, usedBy: HOSTILE }
]
const code = { server: 'https://team.example.com', code: HOSTILE }
const member = (id: string, name: string, about: Partial<Member> = {}): Member => ({ id, name, isAdmin: false, leftAt: null, sessions: 2, working: 0, lastActive: null, connected: 0, ...about })
/** Of a server that takes another name, and turns pages off. */
const ABLE: Status = { ...admin, blocks: ['settings', 'my-computers'] }
/** What the worker answers an administrator in the settings. */
const managing: Answers = {
  'team.members': [member('ann', '安', { isAdmin: true, connected: 1 }), member('bob', '博', { working: 1 }), member('x', HOSTILE), member('gone', '走了的', { leftAt: 1 }), member('late', HOSTILE, { leftAt: 2 })],
  'team.goesWith': { sessions: 3, bots: 2, hasSubs: true },
  'team.log': Array.from({ length: 8 }, (_, nth) => ({ at: NOW - nth * DAY, name: HOSTILE, text: ` 移除了 ${HOSTILE}` })),
  'team.invite': code, 'team.relogin': code, 'team.promote': null, 'team.rename': fail('refused', HOSTILE), 'team.pages': [{ name: 'feishu', label: HOSTILE, isOn: true }], 'team.demote': fail('refused', HOSTILE), 'team.callOff': fail('refused', HOSTILE),
  'team.invitations': [{ id: 'i1', by: { id: 'x', name: HOSTILE }, at: 1, until: NOON + 86_400_000, joined: [{ id: 'bob', name: HOSTILE }] }], 'team.turnPage': fail('refused', HOSTILE), 'team.removeMember': fail('refused', HOSTILE),
  'sessions.list': sessions, 'computers.disconnect': fail('unreachable', HOSTILE)
}
/** What the sessions' conversations answer: one with everything in it, which leads to an older page with page code in it. */
const talking: Answers = {
  'session.get': ({ id }: { id: string }) => sessions.find((one) => one.id === id) ?? null,
  'session.page': ({ before }: { before?: number }) => (before
    ? pageOf([turn('o1', `更早的 ${HOSTILE}`, { steps: [calls(call('Bash', HOSTILE, HOSTILE, true)), text(`[${HOSTILE}](https://example.com) ${HOSTILE}`)] })])
    : pageOf(talk().turns, 7))
}
const notArrived: Job = {
  id: 'm', about: 'run m', work: { kind: 'say', title: '正在跑的', id: 'run', text: '写了一半', messageId: 'm' }, startedAt: 1, endedAt: 2, state: 'failed',
  result: { outcome: 'unsure', why: HOSTILE }, failure: fail('unsure', HOSTILE)
}

/** A worker that begins what it is asked to, and keeps it going. */
function working(): Answers {
  let jobs: Job[] = []
  return {
    'jobs.start': (work: Work) => {
      const job: Job = { id: `j${jobs.length + 1}`, about: work.kind === 'connect' ? work.place : 'x', work, startedAt: 1, state: 'running' }
      jobs = [...jobs, job]
      return job
    },
    'jobs.list': () => jobs
  }
}

const SCENARIOS: Record<string, () => Promise<Page>> = {
  'not joined': () => open({ answers: sample({ 'panel.open': opening({ ...nobody, problem: '登录已失效。请管理员在“成员”里给你“重新登录码”' }, null), 'team.join': fail('refused', '邀请码不对或已过期') }) }),
  'the join form filled in': async () => {
    const page = await open({ answers: sample({ 'panel.open': opening(nobody, null), 'team.join': fail('unsure', '连不上服务器。也可能已经加入了，只是没收到回音') }) })
    await page.click('分开填')
    for (const field of ['#join-server', '#join-name', '#join-code']) await page.type(field, 'http://sessions.example.com')
    return page
  },
  'the team’s list for a member': () => open({ answers: sample({ ...working(), 'panel.open': opening(joined, full()), 'computers.list': [thisComputer, box], 'computers.sessions': ownSessions }) }),
  'the team’s list for an administrator, with what ended meanwhile': () => open({
    answers: sample({
      ...working(), 'computers.list': [thisComputer, box], 'computers.sessions': ownSessions,
      'panel.open': opening({ ...admin, online: false, problem: '没能写入 desktop.json' }, full(), [
        { id: 'a', about: 'ssh:box', work: { kind: 'connect', title: HOSTILE, place: 'ssh:box' }, startedAt: 1, endedAt: 2, state: 'failed', failure: fail('failed', HOSTILE) },
        { id: 'b', about: 'h1/own4', work: { kind: 'share', title: '没共享的', hostId: 'h1', sessionId: 'own4', access: { visibility: 'team', role: 'view', grants: [] } }, startedAt: 1, state: 'running' }
      ])
    })
  }),
  'a team of one': () => open({ answers: sample({ 'panel.open': opening(admin, teamView({ people: [colleague(ann)], projects: [], sessions: [] })) }) }),
  'what a search found': async () => {
    const page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ people, sessions: sessions.map((one) => ({ ...one, excerpt: `…${HOSTILE}…` })) })) }) })
    await page.type('搜索', '登录')
    await page.key('搜索')
    return page
  },
  'a search that found nothing, narrowed down': async () => {
    const page = await open({ answers: sample({ 'panel.open': opening(admin, teamView({ people, sessions: [] })) }) })
    await page.type('搜索', '没有的词')
    await page.key('搜索')
    await narrow(page, '谁的', '博')
    await page.click('筛选 1') // which closes it
    return page
  },
  'one’s own sessions on two computers': () => open({ answers: sample({ ...working(), 'panel.open': opening(joined, full()), 'computers.list': [thisComputer, box, { ...box, place: 'ssh:shared', name: '共用的', usedBy: '博' }], 'computers.sessions': ownSessions }), storage: { panel: { tab: 'mine' } } }),
  'one’s own sessions, those of other agents among them, when Orca could not list them the last time': () => open({
    answers: sample({
      ...working(), 'panel.open': opening(joined, full()),
      'computers.allSessions': ownList([...ownSessions, listed({ title: HOSTILE, branch: HOSTILE, state: 'waiting' }), listed({ id: 'old', updatedAt: NOW - 60 * DAY })], { orca: { kind: 'failed', why: HOSTILE } })
    }),
    storage: { panel: { tab: 'mine' } }
  }),
  'one’s own sessions, looked for with a word, when older ones could not be read': async () => {
    const page = await open({
      answers: sample({ ...working(), 'panel.open': opening(joined, full()), ...longHistory([ownSessions[1], ownSessions[3]], 1), 'computers.olderSessions': fail('failed', HOSTILE) }),
      storage: { panel: { tab: 'mine' } }
    })
    await page.type('找我的会话', '的')
    await page.tick(250)
    return page
  },
  'this computer not connected': () => open({ answers: sample({ ...working(), 'panel.open': opening({ ...joined, connects: false }), 'computers.list': [{ ...thisComputer, hostId: null, online: false }] }), storage: { panel: { tab: 'mine' } } }),
  'nothing could be read': () => open({ answers: sample({ 'panel.open': opening(joined, fail('unreachable', '连不上服务器')), 'computers.list': fail('failed', '服务器内部出错了') }) }),
  'one’s own session is open, with its conversation': () => open({ answers: sample({ ...working(), ...talking, 'panel.open': opening(joined, full()), 'computers.sessions': ownSessions }), storage: { panel: { tab: 'team', open: 'ann/own2' } } }),
  'a colleague’s running session is open, with a draft whose message may not have arrived': () => open({
    answers: sample({ ...working(), ...talking, 'panel.open': opening(joined, full(), [notArrived]), 'computers.sessions': ownSessions }), storage: { panel: { tab: 'team', open: 'run' }, 'draft run': { text: '写了一半' } }
  }),
  'a session that can only be read is open, and its conversation cannot be read': () => open({
    answers: sample({ ...talking, 'panel.open': opening(joined, full()), 'session.page': fail('unreachable', HOSTILE) }), storage: { panel: { tab: 'team', open: 'closed' } }
  }),
  'the dialog about sharing a session that is not shared': async () => {
    const page = await open({ answers: sample({ ...working(), 'panel.open': opening(joined, full()), 'computers.sessions': [ownSessions[2]] }), storage: { panel: { tab: 'mine' } } })
    await chooseIn(page, '[data-key="ann/own4"]', '共享…')
    return page
  },
  'how a session is shared, with who came by': async () => {
    const details = {
      ...session({ id: 'srv3', title: '共享给大家的', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own3', visibility: 'people' }),
      grants: [{ userId: 'bob', role: 'view' }, { userId: 'x', role: 'edit' }], visits: [{ name: HOSTILE, kind: 'view', at: NOW - DAY }, { name: '博', kind: 'takeover', at: NOW - 60_000 }]
    }
    const page = await open({
      answers: sample({ 'panel.open': opening(joined, full()), 'computers.sessions': [ownSessions[1]], 'session.get': details, 'session.setAccess': null, 'session.remove': fail('unsure', HOSTILE) }),
      storage: { panel: { tab: 'mine' } }
    })
    await chooseIn(page, '[data-key="ann/own3"]', '共享设置…')
    return page
  },
  'the dialog about continuing a session': async () => {
    const place = { id: 'w1', name: 'main', project: 'web', branch: 'main', computer: '笔记本（这台）', ready: true }
    const choices = [place, { ...place, id: 'w2', name: HOSTILE, branch: 'fix' }, { ...place, id: 'w3', project: 'api' }, { ...place, id: 'w4', computer: '开发机', ready: false }]
    const page = await open({ answers: sample({ ...working(), 'panel.open': opening(joined, teamView({ people, sessions: sessions.slice(2, 3) })), 'workspaces.list': choices, 'workspaces.agents': [...installed, { kind: 'x', name: HOSTILE, isDefault: false }] }), storage: { panel: { tab: 'team', open: 'idle' } } })
    await page.click('接管')
    return page
  },
  'the dialog about continuing a session whose agent Orca did not start, and the notice of one that may not have its prompt': async () => {
    const place = { id: 'w1', name: 'main', project: 'web', branch: 'main', computer: HOSTILE, ready: true }
    const [agent, prompt] = [{ kind: 'codex', name: HOSTILE }, HOSTILE]
    const jobs: Job[] = [
      { id: 'a', about: 'idle w1', work: { kind: 'takeOver', title: HOSTILE, id: 'idle', workspaceId: 'w1', agent }, startedAt: 1, endedAt: 2, state: 'failed', failure: fail('failed', HOSTILE), result: { warnings: [], handedOff: { agent, began: 'no', prompt } } },
      { id: 'b', about: 'run w1', work: { kind: 'takeOver', title: HOSTILE, id: 'run', workspaceId: 'w1', agent }, startedAt: 1, endedAt: 2, state: 'done', result: { warnings: [HOSTILE], handedOff: { agent, began: 'unsure', prompt } } }
    ]
    const page = await open({
      answers: sample({ ...working(), 'panel.open': opening(joined, teamView({ people, sessions: sessions.slice(2, 3) }), jobs), 'workspaces.list': [place], 'workspaces.agents': fail('failed', HOSTILE) }),
      storage: { panel: { tab: 'team', open: 'idle' } }
    })
    await page.click('接管')
    return page
  },
  'continuing a session where no workspace can be used: before this computer is connected, and after': async () => {
    const page = await open({ answers: sample({ ...working(), 'panel.open': opening({ ...joined, connects: false }, teamView({ people, sessions: sessions.slice(2, 3) })), 'workspaces.list': [] }), storage: { panel: { tab: 'team', open: 'idle' } } })
    await page.click('接管')
    return page
  },
  'the settings of an administrator': () => open({
    answers: sample({
      ...working(), ...managing, 'computers.list': computers,
      'team.status': ABLE, 'panel.open': opening(ABLE, full(), [{ id: 'a', about: 'ssh:box', work: { kind: 'connect', title: HOSTILE, place: 'ssh:box' }, startedAt: 1, endedAt: 2, state: 'failed', failure: fail('failed', HOSTILE) }])
    }),
    storage: { panel: { tab: 'team', inSettings: true } }
  }),
  'the settings of a member': () => open({
    answers: sample({ ...working(), 'computers.list': computers, 'team.invite': code, 'team.leave': fail('failed', HOSTILE) }),
    storage: { panel: { tab: 'mine', inSettings: true } }
  }),
  ...NEWER,
  'the settings when nothing in them could be read or done': () => open({ answers: sample({ 'panel.open': opening(admin, full()), 'computers.list': fail('failed', '服务器内部出错了') }), storage: { panel: { tab: 'team', inSettings: true } } })
}

/** The menu of what this finds on a screen from above, open: which thing on which screen. */
const MENUS: Record<string, [scenario: string, find: (page: Page) => Element | null | undefined]> = {
  'a colleague’s session': ['the team’s list for a member', (page) => page.find('[data-key="idle"]')],
  'one’s own session that is shared': ['one’s own sessions on two computers', (page) => page.find('[data-key="ann/own3"]')],
  'one’s own session that is not shared': ['one’s own sessions on two computers', (page) => page.find('[data-key="ann/own4"]')],
  'a session that Orca alone lists': ['one’s own sessions, those of other agents among them, when Orca could not list them the last time', (page) => page.find('[data-key="ann/codex:codex"]')],
  'the head of a session’s page': ['one’s own session is open, with its conversation', (page) => page.find('.right .u-head')],
  'a member with a hostile name, for an administrator': ['the settings of an administrator', (page) => [...page.root.querySelectorAll('.settings-row')].findLast((one) => wordsIn(one).includes(HOSTILE))],
  'who has left the team, in the settings': ['the settings of an administrator', (page) => [...page.root.querySelectorAll('.settings-row')].find((one) => wordsIn(one).includes('走了的'))],
  'a computer whose program is old': ['the settings of a member', (page) => page.root.querySelectorAll('.settings-row')[2]],
  'the empty part of a list that is narrowed down': ['a search that found nothing, narrowed down', (page) => page.find('.left .body')],
  'a piece of code, with some of it selected': ['a colleague’s running session is open, with a draft whose message may not have arrived', (page) => {
    const code = page.find('.md pre')!
    page.root.ownerDocument.getSelection()!.selectAllChildren(code)
    return code
  }]
}
for (const [name, [scenario, find]] of Object.entries(MENUS)) {
  SCENARIOS[`the menu of ${name}`] = async () => {
    const page = await SCENARIOS[scenario]()
    assert.equal(await rightClick(page, find(page)!), true, `${name} has a menu`)
    return page
  }
}

/** Something that can be pressed, and a name for it that is the same in a new page: what it is and what it says. */
type Press = { name: string; press(page: Page): Promise<HTMLElement> }

/** What a person could press if no menu were open. A dialog lies over everything else in the panel: while one is open, only what is in it. */
const underMenu = (page: Page) => [...(page.root.querySelector('[aria-modal=true]') ?? page.root).querySelectorAll<HTMLElement>(PRESSABLE)].filter((element) => !(element as HTMLButtonElement).disabled && !element.closest('[role=menu]'))
/** What a person could press now. While a menu is open, that is what stands in it: a press beside it closes it. */
const pressable = (page: Page) => (menuIn(page) ? [...menuIn(page)!.querySelectorAll<HTMLElement>('button:not([disabled])')] : underMenu(page))

/** Its name, and of one of a few choices also what they are about, as there can be the same ones for each of several people. */
const calledIn = (element: HTMLElement) => [element.closest('[role=radiogroup]')?.getAttribute('aria-label'), nameOf(element)].filter(Boolean).join(': ')

function presses(page: Page, elements = pressable(page)): Press[] {
  const all: Press[] = []
  const seen = new Map<string, number>()
  for (const element of elements) {
    // A choice that is made already, and the session that is open already, have nothing to do; every other one has.
    if ((element.getAttribute('role') === 'radio' && element.getAttribute('aria-checked') === 'true') || element.getAttribute('aria-current') === 'true') continue
    // A row that says already why it did not open says it again.
    if (element.dataset.key && element.querySelector('.u-below [role=alert]')) continue
    const label = calledIn(element)
    const nth = seen.get(label) ?? 0
    seen.set(label, nth + 1)
    const again = (now: Page) => pressable(now).filter((one) => calledIn(one) === label)[nth]
    if (element.tagName === 'SELECT') {
      for (const option of [...(element as HTMLSelectElement).options].filter(({ value }) => value !== (element as HTMLSelectElement).value)) {
        all.push({
          name: `${label} → ${option.value}`,
          async press(now) {
            const select = again(now) as HTMLSelectElement
            select.value = option.value
            select.dispatchEvent(new (now.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('change', { bubbles: true }))
            await settle()
            return select
          }
        })
      }
      continue
    }
    all.push({
      name: `${label}${nth ? ` #${nth + 1}` : ''}`,
      async press(now) {
        const element = again(now)
        element.focus() // as a mouse does it
        element.click()
        await settle()
        return element
      }
    })
  }
  return all
}

/** What is on screen, what the worker was asked, and what a field says that the page's code does not show: the form for joining, and how 我的 is put. */
const snapshot = (page: Page) => {
  const { join, ownView, opened } = page.panel.store.get()
  return `${page.root.innerHTML}\n${page.asked.length}\n${JSON.stringify([join, ownView, opened?.place])}`
}
const screenOf = (page: Page) => {
  const { tab, inSettings } = page.panel.store.get()
  return inSettings ? 'settings' : tab
}

/** Presses `path` in a new page, and says what is wrong after its last press; '' when nothing is. */
async function tryPath(scenario: string, path: Press[]): Promise<{ trouble: string; next: Press[] }> {
  const page = await SCENARIOS[scenario]()
  try {
    for (const one of path.slice(0, -1)) await one.press(page)
    const [before, screen] = [snapshot(page), screenOf(page)]
    const known = new Set([...presses(page), ...presses(page, underMenu(page))].map(({ name }) => name))
    const element = await path.at(-1)!.press(page)
    await page.tick(0)
    const text = page.text()
    const trouble = page.errors.length > 0 ? `went wrong: ${page.errors[0]}`
      : /undefined|NaN|\[object|\bnull\b/.test(text) ? `reads: ${/.{0,30}(undefined|NaN|\[object|\bnull\b).{0,30}/.exec(text)![0]}`
        : page.root.querySelector('img, script, iframe, object, embed, link, style') ? 'something a colleague wrote became part of the page'
          : snapshot(page) === before && focusElsewhere(page, element) === '' ? 'nothing happened: nothing on screen changed, and the worker was not asked for anything' : ''
    // Another of the three screens is gone through from there, see SCENARIOS, and not again from each that leads to it.
    return { trouble, next: screenOf(page) === screen ? presses(page).filter(({ name }) => !known.has(name)) : [] }
  } finally {
    page.close()
  }
}

/** @param part of how many: the tests of every so many-th screen, from this one on */
export const pressing = (part: number, parts: number) => Object.keys(SCENARIOS).filter((_, nth) => nth % parts === part).forEach((scenario) => {
  test(`every press does something and nothing goes wrong, three presses deep: ${scenario}`, async () => {
    const first = await SCENARIOS[scenario]()
    const start = presses(first)
    assert.deepEqual(first.errors, [])
    assert.equal(/undefined|NaN|\[object/.test(first.text()), false, first.text())
    first.close()
    assert.ok(start.length > 0, 'something can be pressed')
    const troubles: string[] = []
    let pressed = 0
    const walk = async (path: Press[], depth: number): Promise<void> => {
      const { trouble, next } = await tryPath(scenario, path)
      pressed++
      if (trouble) troubles.push(`${path.map(({ name }) => name).join(' → ')}: ${trouble}`)
      // Deeper, only what the last press brought on screen is pressed: the rest was pressed from where it was before. The
      // menu that a ⋯ opens is the same as with a right-click, and gone through from there (see MENUS).
      if (depth > 1 && !trouble && !path.at(-1)!.name.includes('更多操作')) for (const one of next) await walk([...path, one], depth - 1)
    }
    for (const one of start) await walk([one], 3)
    assert.deepEqual(troubles, [])
    assert.ok(pressed >= start.length)
  })
})
