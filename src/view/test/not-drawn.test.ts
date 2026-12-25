/**
 * Something in the panel cannot be drawn. That part alone says so, and everything else is there: before 0.2.0-beta.7 one
 * such error, on whatever page, left the tabs with nothing under them on all pages, until Orca was started anew.
 */
import { afterEach, assert, test } from 'orca/testing'
import { answers, defectPage, defects, inTeam, ONE, openDefect, painted, told } from '../feishu/project/testing'
import type { StandardPage } from '../../knowledge/protocol'
import type { LocalSkill, ServersView, SkillsView, TeamSkill } from '../../skills/protocol'
import { html, render } from '../lib/preact-htm.mjs'
import { Safe } from '../parts/safe'
import { known } from './knowledge-kit'
import { ann, open, opening, own, session, settle, teamView, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** What somebody sees where the panel has room for one side: all of its height is for the first thing in it, and what is open lies over the lists. */
function seen(): string {
  const all = [...page.root.querySelectorAll('.app')]
  assert.equal(all.length, 1, 'there is one page, and not another one below it that nobody sees')
  const screen = all[0].cloneNode(true) as HTMLElement
  for (const hidden of screen.querySelectorAll(`.divider, .unchosen, .shut${screen.classList.contains('detail') ? ', .left' : ''}`)) hidden.remove()
  return wordsIn(screen)
}

/** The same thing, but whoever wants to draw it gets an error, for as long as `isBroken` says so. */
const broken = <T extends object>(one: T, name: keyof T & string, isBroken: () => boolean = () => true): T => {
  const { [name]: value } = one
  return Object.defineProperty({ ...one }, name, {
    enumerable: true, get: () => {
      if (isBroken()) throw new TypeError(`cannot draw ${value}`)
      return value
    }
  })
}

const skill = (about: Partial<TeamSkill> = {}): TeamSkill => ({
  id: 'k1', kind: 'skill', name: 'daily', title: '每日小结', isTeams: false, about: '每天都要做的', owner: '博', ownerId: 'bob', ownerLeft: false, mine: false, state: 'shared', version: 1, at: 1, note: '', fingerprint: 'f1',
  why: '', by: null, publisher: '安', changedAt: 1, mineOn: [], here: 'no', files: [], scripts: [], asksNothingFor: '', runsAtOnce: false, isWords: true, license: '', needs: '', source: '', ...about
})
const own1 = (name: string): LocalSkill => ({ key: name, name, about: '自己写的', state: 'none', group: 'own', where: '', lines: [], folders: [], agents: 'all', scripts: [], size: 1, changedAt: 1, license: '', needs: '', source: '', hasOwn: false })
const skillsView = (team: TeamSkill[]): SkillsView => ({ isAdmin: true, admins: [ann], local: [], ended: [], team, waiting: [], own: [] })
const servers: ServersView = { isAdmin: true, admins: [ann], local: [], ended: [], team: [], waiting: [], own: [] }

const standard: StandardPage = { standard: { keep: '- 坑和解法：说明', leave: '', shape: '', focus: '', good: '', bad: '' }, additions: [], headings: [{ id: 'keep', name: '留什么', about: '一行一种' }] }

async function opens(special: Answers = {}, storage: Record<string, unknown> = {}): Promise<void> {
  const status = { ...inTeam(true), blocks: ['feishu', 'knowledge', 'skills'] }
  const team = teamView({ sessions: [session(), session({ id: 's2', title: '改报表' })] })
  page = await open({
    storage, answers: answers({
      'panel.open': opening(status, team), 'session.get': ({ id }: { id: string }) => team.sessions.find((one) => one.id === id), 'computers.sessions': [own()],
      'skills.list': skillsView([skill()]), 'skills.servers': servers, 'skills.versions': [], 'skills.files': [], 'cli.drafts.list': [], 'knowledge.page': known(), 'knowledge.standard': standard, 'knowledge.standardHistory': { changes: [], hasMore: false }, ...special
    }, status)
  })
}
const toProject = async () => {
  await page.click('飞书')
  await page.click('项目')
}

/** Every page has what is its own. */
async function allPagesAreThere(): Promise<void> {
  for (const [tab, words] of [['技能', '本机 团队 管理'], ['会话', '我的 团队 筛选'], ['飞书', '消息 机器人 项目 账号'], ['知识', '全部 要看的 标准 每晚整理'], ['待办', '现在没有等你的事'], ['技能', '本机 团队 管理']]) {
    await page.click(tab)
    assert.ok(seen().includes(words), `on ${tab}: ${seen()}`)
  }
}

test('what is opened on the right cannot be drawn, and the lists lie under it: it says so with a way back, and 技能, 会话 and 飞书 are there as always', async () => {
  // A kind of change that this panel does not know, as from a newer worker: 订阅 of the iteration cannot be drawn.
  const changes = [{ id: 'c1', number: ONE, title: '第三方登录报错', at: 1, by: null, what: 'something new', waits: [] }] as never
  await opens({ 'feishu.project.told': told([], { changes }) })
  await toProject()
  await page.click('.feishu-subline')
  await painted(page)
  assert.match(seen(), /“飞书”打开的这一个没画出来 插件自己出了错（TypeError），不是你点错了。 重新打开/)
  await allPagesAreThere()
  await toProject()
  await page.click('返回')
  assert.ok(seen().includes('第三方登录报错'), seen())
})

// As it was seen on 2026-12-25, in a panel wide enough for both sides: the list was that of 技能, and beside it stood the words of 标准 for good.
test('a standard that is just opened cannot be drawn, with room for both sides: on the next page the right side is that of the next page', async () => {
  await opens({ 'knowledge.standard': { ...standard, standard: broken(standard.standard, 'keep') } })
  await page.click('知识')
  await page.click('标准')
  /** Both sides are in sight, or what there is of them. */
  const right = () => [...page.root.querySelectorAll('.right, .unchosen')].map((one) => wordsIn(one)).join(' | ')
  assert.equal(right(), '选一份标准')
  await page.click('[data-key="knowledge standard "]')
  assert.match(right(), /^没画出来 “知识”打开的这一个没画出来 .* 重新打开$/)
  await page.click('技能')
  assert.equal(right(), '选一个技能或 MCP')
  assert.equal(page.root.querySelectorAll('.app').length, 1)
  await page.click('知识')
  assert.match(right(), /没画出来/, 'it is still open there, and still cannot be drawn')
  await page.click('关闭')
  assert.equal(right(), '选一份标准')
})

const PLACES: Record<string, () => Promise<void>> = {
  async 'a defect that is just opened'() {
    await opens({ 'feishu.project.defect': broken(defectPage(ONE), 'title') })
    await toProject()
    await openDefect(page, ONE)
  },
  async 'a defect that was open, once it was read anew'() {
    await opens()
    await toProject()
    await openDefect(page, ONE)
    page.answers['feishu.project.defect'] = broken(defectPage(ONE), 'title')
    await page.click('刷新')
    await page.post({ what: 'page', page: 'feishu', about: 'defects' })
    await page.tick(400)
  },
  async 'the list of defects'() {
    const { defects: [one] } = defects()
    await opens({ 'feishu.project.defects': defects({ defects: [broken(one, 'priority')] }) })
    await toProject()
  },
  async 'the list of the team’s sessions'() {
    let isBroken = true
    await opens()
    page.panel.store.set(({ records }) => ({ records: Object.fromEntries(Object.entries(records).map(([key, one]) => [key, broken(one, 'title', () => isBroken)])) }))
    await page.tick(0)
    isBroken = false
    await page.click('待办')
  },
  async 'the list of skills'() {
    await opens({ 'skills.list': skillsView([broken(skill(), 'here')]) })
    await page.click('技能')
    await page.click('团队')
    await page.click('会话')
  }
}
for (const [what, breaks] of Object.entries(PLACES)) {
  test(`${what} cannot be drawn: whatever is pressed next, what belongs there is in sight`, async () => {
    await breaks()
    const failed = [...page.root.querySelectorAll('.u-problem')].length
    assert.ok(failed <= 1, `it is said once: ${page.text()}`)
    await allPagesAreThere()
  })
}

test('重新打开 lets go of how somebody left the page, reads it anew, and the page is there again', async () => {
  let isBroken = true
  const [one, two] = [own1('daily'), broken(own1('weekly'), 'about', () => isBroken)]
  await opens({ 'skills.list': () => ({ ...skillsView([skill()]), local: [one, two] }) }, { panel: { tab: 'team', page: 'skills', pageStates: { skills: { filter: 'skill' } } } })
  assert.match(seen(), /本机 团队 管理/, 'the switch stays')
  assert.match(seen(), /“技能”这一页没画出来/)
  const reads = page.count('skills.list')
  await page.click('重新打开')
  assert.match(seen(), /“技能”这一页没画出来/, 'nothing is better yet, and it says so')
  isBroken = false
  await page.click('重新打开')
  assert.ok(page.count('skills.list') > reads, 'read anew')
  assert.equal(page.root.querySelectorAll('.u-problem').length, 0, page.text())
  assert.equal((page.panel.store.get().pageStates.skills as { filter?: string }).filter, 'all')
  assert.ok(seen().includes('daily') && seen().includes('weekly'), seen())
})

test('a dot on a tab that nobody can tell is not there, and the tabs are', async () => {
  await opens({ 'skills.list': { ...skillsView([skill()]), local: [broken(own1('daily'), 'state')] } })
  await allPagesAreThere()
})

test('what goes wrong is told once with the error and the part that it was in, nothing of what stands there; another thing in the same place is tried', async () => {
  await opens()
  const noted: unknown[][] = []
  const app = { note: (...said: unknown[]) => noted.push(said) } as never
  const box = page.root.ownerDocument.createElement('div')
  const Bad = ({ name }: { name: string }) => {
    if (name === '客户甲') throw new RangeError(`no way to draw ${name}`)
    return html`<b>${name}</b>`
  }
  const draw = (name: string) => render(html`<p>before</p><${Safe} app=${app} part="这一块" of=${name}><${Bad} name=${name} /><//><p>after</p>`, box)
  draw('一')
  draw('客户甲')
  await settle()
  draw('客户甲')
  assert.match(wordsIn(box), /^before 这一块没画出来 插件自己出了错（RangeError），不是你点错了。 重新打开 after$/)
  assert.deepEqual(noted.map(([code, error, about]) => [code, (error as Error).name, about]), [['panel.draw', 'RangeError', { text: '这一块' }]])
  draw('二')
  assert.equal(wordsIn(box), 'before 二 after')
  render(null, box)
})
