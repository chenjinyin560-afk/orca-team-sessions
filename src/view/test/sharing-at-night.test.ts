/**
 * The dialog about sharing, for the whole team, when an agent on the server goes through the team's sessions at night: it says
 * whose AI gets to read this one, and has the switch for that beside it. The worker is a stand-in; that it counts from the
 * same moment on as the sharing is tested in test/read-at-night.test.mjs. The coordinator's decision of 12-24.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { KnowledgePage } from '../../knowledge/protocol'
import type { Access, Job, SessionDetails, Status, Work } from '../../protocol'
import { bob, colleague, ann, fail, joined, NOON, open, opening, own, sample, session, settle, teamView, type Answers, type Page } from './kit'
import { chooseIn } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const known: Status = { ...joined, blocks: ['knowledge'] }
const pageWith = (kind: 'claude' | 'codex' | null): KnowledgePage => ({
  entries: [], groups: [], proposals: [], version: null, repositories: [], skill: null, night: {
    isOn: true, at: '02:00', monthly: { dollars: 30, yuan: 100, tokens: 50 }, now: null, last: null, month: { spent: 0, isOver: false }, admins: ['博'],
    agent: kind && { kind, name: kind === 'claude' ? 'Claude' : 'Codex', state: 'ok', unit: 'dollars', isPlan: false, by: bob, at: NOON }
  }
})
let jobs: Job[]
const worker = (special: Answers = {}, status = known): Answers => {
  jobs = []
  return sample({
    'panel.open': () => opening(status, teamView({ people: [colleague(ann), colleague(bob)] }), jobs), 'team.status': status, 'knowledge.page': pageWith('claude'), 'knowledge.reading': [], 'knowledge.isRead': true,
    'jobs.start': (work: Work) => {
      const job: Job = { id: `j${jobs.length + 1}`, about: 'h1/own', work, startedAt: 1, state: 'running' }
      jobs = [job]
      return job
    },
    'jobs.list': () => jobs, 'jobs.dismiss': null, 'session.setAccess': null, ...special
  })
}
const openMine = async (answers: Answers) => { page = await open({ answers, storage: { panel: { tab: 'mine' } } }) }
const share = () => chooseIn(page, '[data-key="ann/own"]', '共享')
const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const words = () => dialog()?.textContent ?? ''
const toggle = () => dialog()?.querySelector<HTMLButtonElement>('[role=switch]') ?? null
const isOn = () => toggle()?.getAttribute('aria-checked')
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element && !(element as HTMLButtonElement).disabled, `nothing to press. In the dialog: ${words()}`)
  element.click()
  await settle()
}
const choice = (name: string) => [...dialog()?.querySelectorAll<HTMLButtonElement>('[role=radio]') ?? []].find((one) => one.querySelector('span span')?.textContent === name)
const pickTeam = () => press(choice('全团队'))
/** The only colleague there is. */
const pickBob = async () => {
  await press(choice('只给这几个人'))
  await press(dialog()?.querySelector<HTMLElement>('.share-one'))
}
const asked = () => (page.last('jobs.start') as { access: Access }).access
/** 安's session as the server tells her alone about it. */
const details = (about: Partial<SessionDetails> = {}): SessionDetails => ({
  ...session({ id: 's9', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', visibility: 'team', role: 'view' }), grants: [], ...about
})

test('it is said once the whole team is chosen, and whose AI it is; not for some colleagues, not without an agent on the server, and not by a server that has no such page', async () => {
  await openMine(worker())
  await share()
  assert.equal(toggle(), null, 'nobody is chosen yet')
  await pickBob()
  assert.equal(toggle(), null)
  await pickTeam()
  assert.ok(words().includes('每晚整理时，内容（去掉认得出的密码以后）会发给 Anthropic 的 AI。'), words())
  assert.equal(isOn(), 'true')
  page.close()

  for (const [special, status, isSaid] of [[{ 'knowledge.page': pageWith('codex') }, known, true], [{ 'knowledge.page': pageWith(null) }, known, false], [{}, joined, false]] as const) {
    await openMine(worker(special, status))
    await share()
    await pickTeam()
    assert.deepEqual([words().includes('会发给 OpenAI 的 AI'), toggle() !== null], [isSaid, isSaid], words())
    page.close()
  }
  await openMine(worker())
})

test('what is chosen goes with the sharing, and is still so when that came to nothing; whoever says nothing sends nothing', async () => {
  await openMine(worker())
  await share()
  await pickTeam()
  await press(toggle())
  assert.equal(isOn(), 'false')
  await press(dialog()!.querySelector<HTMLElement>('.df .pri'))
  assert.deepEqual(asked(), { visibility: 'team', role: 'view', grants: [], isRead: false })
  assert.equal(toggle()?.disabled, true, 'it is on its way')
  jobs = jobs.map((job) => ({ ...job, state: 'failed', endedAt: 2, failure: fail('failed', '断了') }))
  await page.post({ what: 'jobs' })
  assert.equal(isOn(), 'false')
  await page.click('关闭')
  if (dialog()) await page.click('不保存，关掉')
  await share()
  assert.deepEqual([choice('全团队')?.getAttribute('aria-checked'), isOn()], ['true', 'false'])
  await pickBob()
  await press(dialog()!.querySelector<HTMLElement>('.df .pri'))
  assert.equal('isRead' in asked(), false, 'for some colleagues it is not read anyway, and was not on screen')
  page.close()

  await openMine(worker())
  await share()
  await pickTeam()
  await press(dialog()!.querySelector<HTMLElement>('.df .pri'))
  assert.deepEqual(asked(), { visibility: 'team', role: 'view', grants: [] })
})

test('of one that is shared it says how that is on the server, and a change of it alone changes nothing else', async () => {
  await openMine(worker({ 'computers.sessions': [own({ sharedId: 's9', visibility: 'team', role: 'view' })], 'session.get': details(), 'knowledge.isRead': false }))
  await share()
  assert.deepEqual([page.last('knowledge.isRead'), isOn()], [{ sessionId: 's9' }, 'false'])
  await press(toggle())
  await page.click('保存')
  const { access } = page.last('session.setAccess') as { access: Access }
  assert.deepEqual(access, { visibility: 'team', role: 'view', grants: [], isRead: true })
})
