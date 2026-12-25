/**
 * More screens for `pressing.ts` to press everything on: how somebody gets in and comes back, two copies of the plugin,
 * adding a computer, and what is said of the night as a session is shared.
 */
import type { KnowledgePage } from '../../knowledge/protocol'
import type { Reachable } from '../../own-computers/protocol'
import type { LastTeam, Status } from '../../protocol'
import { admin, ann, bob, colleague, fail, joined, nobody, NOON, open, opening, sample, teamView, thisComputer, type Answers, type Page } from './kit'
import { chooseIn } from './pointing'

export const HOSTILE = '<img src=x onerror=alert(1)><script>alert(2)</script>'

const SERVER = 'https://team.example.com'
const out = (about: Partial<Status> = {}, special: Answers = {}) => open({ answers: sample({ 'panel.open': opening({ ...nobody, ...about }, null), 'team.checkCode': null, 'team.join': fail('refused', HOSTILE), ...special }) })
const before: LastTeam = { server: 'http://old.example.com:7420', name: HOSTILE, isAdmin: false, admins: [HOSTILE, '陈'], others: [] }


const reachable = (about: Partial<Reachable>): Reachable => ({ place: 'ssh:box', hostId: null, name: '开发机', kind: 'ssh', online: false, needsFolder: false, usedBy: null, ...about })
const inSettings = (special: Answers = {}) => open({
  answers: sample({
    'computers.reachable': [reachable({ name: HOSTILE }), reachable({ place: 'wsl:Ubuntu', name: 'WSL Ubuntu', kind: 'wsl' }), reachable({ place: 'ssh:lab', name: '实验室', needsFolder: true }), reachable({ place: 'ssh:shared', name: '共用的', usedBy: HOSTILE })],
    'team.invite': { server: SERVER, code: 'a1B2c3', hasPage: false }, 'sessions.list': [], 'jobs.start': fail('failed', HOSTILE), ...special
  }),
  storage: { panel: { inSettings: true } }
})

export const NEWER: Record<string, () => Promise<Page>> = {
  'joining with the login of somebody whom the team knows': async () => {
    const page = await out({}, { 'team.checkCode': { id: 'x', name: HOSTILE } })
    await page.type('#join-link', `${SERVER}/join#a1B2-c3_d4`)
    return page
  },
  'joining again, a member who was here before': () => out({ before }),
  'joining again, the only administrator, with another computer that is still in': () => out({ before: { ...before, isAdmin: true, admins: [], others: [HOSTILE] } }),
  'a login that turned out to be somebody else’s': () => out({ unsure: { name: HOSTILE, server: SERVER, connect: true } }, { 'team.settle': fail('unsure', HOSTILE) }),
  'another copy of the plugin is connected': () => out({}, { 'copies.other': { version: HOSTILE, from: 'folder', isConnected: true }, 'copies.showOther': null, 'copies.turnOff': fail('failed', HOSTILE) }),
  'two copies, over the lists': () => open({ answers: sample({ 'copies.other': { version: '0.1.0', from: 'address', isConnected: true }, 'copies.showOther': null, 'copies.turnOff': fail('failed', HOSTILE) }) }),
  'adding a computer with an Orca of its own': async () => {
    const page = await inSettings()
    await page.click('＋ 添加电脑')
    await page.click('那台也装了 Orca')
    return page
  },
  'adding a computer that Orca reaches': async () => {
    const page = await inSettings()
    await page.click('＋ 添加电脑')
    await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
    return page
  },
  'sharing with the whole team, when an agent reads at night': async () => {
    const status: Status = { ...joined, blocks: ['knowledge'] }
    const night = { isOn: true, at: '02:00', monthly: { dollars: 30, yuan: 100, tokens: 50 }, now: null, last: null, month: { spent: 0, isOver: false }, admins: [HOSTILE], agent: { kind: 'other', name: HOSTILE, state: 'ok', unit: 'dollars', isPlan: false, by: bob, at: NOON } } satisfies KnowledgePage['night']
    const page = await open({
      answers: sample({
        'panel.open': opening(status, teamView({ people: [colleague(ann), colleague(bob)] })), 'team.status': status, 'computers.list': [thisComputer], 'knowledge.reading': [], 'jobs.start': fail('failed', HOSTILE),
        'knowledge.page': { entries: [], groups: [], proposals: [], version: null, repositories: [], skill: null, night } satisfies KnowledgePage
      }),
      storage: { panel: { tab: 'mine' } }
    })
    await chooseIn(page, '[data-key="ann/own"]', '共享') // that it is for the whole team is one of the presses
    return page
  },
  'the settings of an administrator at a server from before the pages, with one of them turned off': () => {
    const status: Status = { ...admin, blocks: ['feishu'], off: ['knowledge'] }
    return inSettings({ 'panel.open': opening(status), 'team.status': status, 'team.members': [] })
  },
  'what there is to do first': () => open({ answers: sample({ 'sessions.list': [], 'computers.list': [thisComputer] }) })
}
