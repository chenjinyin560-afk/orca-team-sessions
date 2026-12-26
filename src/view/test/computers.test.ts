/**
 * ＋ 添加电脑: which kind it is, and then all that is to be done for it, in one place; how connecting one goes, and giving it a
 * name. The worker is a stand-in. Reviews: Codex, accounts, 7 (a WSL of the same name on another computer stood there as
 * connected), 9 and 10 (connected was said too early, and failed while somebody was asked); what to test, accounts: adding a
 * computer.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { ConnectStep, Reachable } from '../../own-computers/protocol'
import type { Computer, Job, Status, Work } from '../../protocol'
import { fail, joined, open, opening, own, sample, settle, thisComputer, wordsIn, type Answers, type Page } from './kit'

let page: Page
let jobs: Job[] = []
/** How many were begun: no two have the same id, also after one is gone. */
let begun = 0
afterEach(() => {
  jobs = []
  assert.deepEqual(page.errors, [])
  page.close()
})

const reachable = (about: Partial<Reachable> = {}): Reachable => ({ place: 'ssh:box', hostId: null, name: '开发机', kind: 'ssh', online: false, needsFolder: false, usedBy: null, ...about })
const code = { server: 'https://team.example.com', code: 'a1B2c3', hasPage: false }
/** The settings are open, and there ＋ 添加电脑. */
const adding = async (special: Answers = {}, status: Status = joined) => {
  const answers = sample({
    'panel.open': () => opening(status, undefined, jobs), 'team.status': status, 'computers.reachable': [], 'team.invite': code, 'sessions.list': [],
    'jobs.list': () => jobs, 'jobs.start': (work: Work) => jobs[jobs.push({ id: `j${++begun}`, about: work.kind === 'connect' ? work.place : '', work, startedAt: 1, state: 'running' }) - 1],
    'jobs.dismiss': ({ id }: { id: string }) => { jobs = jobs.filter((job) => job.id !== id); return null }, ...special
  })
  page = await open({ answers, storage: { panel: { inSettings: true } } })
  await page.click('#settings-computers .btn[aria-expanded]')
  return answers
}
const job = async (about: Partial<Job>) => {
  jobs = jobs.map((one) => ({ ...one, ...about }))
  await page.post({ what: 'jobs' })
}
const connected = (place: string, name: string): Computer => ({ place, hostId: `h ${place}`, name, online: true })
const row = (name: string) => [...page.root.querySelectorAll<HTMLElement>('.card .item')].find((one) => wordsIn(one).startsWith(name))!

test('a computer with an Orca of its own gets one string, a new one each time; once it is there, that is said here, with the way to its sessions', async () => {
  const answers = await adding({ 'computers.allSessions': ({ hostId }: { hostId: string }) => ({ sessions: hostId === 'h other:2' ? ['one', 'two'].map((id) => own({ id, hostId })) : [own()], agents: ['claude'], others: {}, orca: { kind: 'elsewhere' } }) })
  assert.ok(page.shows('那台也装了 Orca') && page.count('team.invite') === 0, page.text())
  await page.click('那台也装了 Orca')
  assert.deepEqual([page.count('team.invite'), page.last('team.invite')], [1, { self: true }])
  assert.ok(page.root.querySelector('.card .code')?.textContent?.includes('登录码：a1B2c3') && page.shows('等那台电脑连上…'), page.text())
  answers['computers.list'] = [thisComputer, connected('other:2', '家里的电脑')]
  await page.tick(5_000)
  assert.ok(page.shows('家里的电脑 连上了') && page.find('看这台的 2 个会话'), page.text())
  await page.click('看这台的 2 个会话')
  await page.tick(0)
  const { tab, inSettings, ownView: { open } } = page.panel.store.get()
  assert.deepEqual([tab, inSettings, open.some((id) => id.includes('other:2'))], ['mine', false, true], 'the place there is open')
})

test('of what Orca reaches, each says what is to be done: connect it, or open a folder there first, which shows by itself once it was done', async () => {
  const answers = await adding({ 'computers.list': [thisComputer, connected('ssh:on', '连着的')], 'computers.reachable': [reachable(), reachable({ place: 'wsl:Ubuntu', name: 'WSL Ubuntu', kind: 'wsl' }), reachable({ place: 'ssh:lab', name: '实验室', needsFolder: true }), reachable({ place: 'ssh:shared', name: '共用的', hostId: 'h9', usedBy: '博' }), reachable({ place: 'ssh:on', name: '连着的', online: true, hostId: 'h1' })] })
  await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
  assert.deepEqual([row('开发机'), row('WSL Ubuntu'), row('实验室'), row('连着的')].map((one) => one.querySelector('.btn')?.textContent), ['连接', '连接', undefined, undefined])
  assert.ok(wordsIn(row('实验室')).includes('主机选「实验室」，挑一个文件夹') && wordsIn(row('连着的')).includes('已连接') && wordsIn(row('共用的')).includes('现在由 博 使用'), page.text())
  answers['computers.reachable'] = [reachable({ place: 'ssh:lab', name: '实验室' })]
  await page.tick(5_000)
  assert.equal(row('实验室').querySelector('.btn')?.textContent, '连接')
})

test('connecting one is three steps, each told when it is reached; waiting for somebody at the terminal there is neither done nor failed', async () => {
  const answers = await adding({ 'computers.reachable': [reachable()] })
  await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
  row('开发机').querySelector<HTMLElement>('.btn')!.click()
  await settle()
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '开发机', place: 'ssh:box' })
  /** Each step with its mark: done, going on, or still to come. */
  const steps = () => [...row('开发机').querySelectorAll('[role=status] > .row')].map((one) => (one.querySelector('.spin') ? '…' : one.querySelector('span')?.textContent))
  for (const [step, marks] of [['opening', ['…', '·', '·']], ['loading', ['✓', '…', '·']], ['asking', ['✓', '…', '·']], ['joining', ['✓', '✓', '…']]] as [ConnectStep, string[]][]) {
    await job({ step })
    assert.deepEqual([steps(), page.shows('等你确认：服务器上的程序比你的插件新')], [marks, step === 'asking'], step)
  }
  answers['computers.reachable'] = [reachable({ online: true, hostId: 'h ssh:box' })]
  answers['computers.list'] = [thisComputer, connected('ssh:box', '开发机')]
  await job({ state: 'done', result: null, endedAt: 2 })
  await page.tick(5_000)
  assert.ok(wordsIn(row('开发机')).includes('已连接') && row('开发机').querySelector('.btn')?.textContent?.startsWith('看这台的'), page.text())
})

test('why one was not connected stands at that one until it is read, or until it is tried again', async () => {
  await adding({ 'computers.reachable': [reachable(), reachable({ place: 'ssh:other', name: '另一台' })] })
  await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
  row('开发机').querySelector<HTMLElement>('.btn')!.click()
  await settle()
  await job({ state: 'failed', endedAt: 2, failure: fail('failed', '这台电脑上没有能用的 Node') })
  assert.ok(wordsIn(row('开发机')).includes('没有连上：这台电脑上没有能用的 Node') && !wordsIn(row('另一台')).includes('没有连上'), page.text())
  assert.equal(row('开发机').querySelector('.btn')?.textContent, '再试一次')
  row('开发机').querySelector<HTMLElement>('.btn')!.click()
  await settle()
  assert.deepEqual([page.count('jobs.start'), wordsIn(row('开发机')).includes('没有连上')], [2, false])
})

test('an Orca without any such computer says where one is added, and one that could not be asked says why', async () => {
  await adding()
  await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
  assert.ok(page.shows('你的 Orca 里还没有 SSH 主机。') && page.shows('主机那里选“添加 SSH 主机”'), page.text())
  page.close()
  await adding({ 'computers.reachable': fail('failed', 'Orca 没有回答') })
  await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
  assert.ok(page.shows('Orca 没有回答') && page.find('重试'), page.text())
})

test('nobody is asked for anything once it is closed again, or while the panel is out of sight', async () => {
  await adding({ 'computers.reachable': [reachable()] })
  await page.click('通过 SSH 连的开发机，或者这台电脑里的 WSL')
  await page.putAway(true)
  const away = page.count('computers.reachable')
  await page.tick(30_000)
  assert.equal(page.count('computers.reachable'), away)
  await page.putAway(false)
  await page.click('收起')
  await page.tick(10_000)
  const closed = page.count('computers.reachable')
  await page.tick(30_000)
  assert.equal(page.count('computers.reachable'), closed)
})

test('a computer gets a name where the server keeps one, and goes by its own again when that is taken away', async () => {
  const named: Status = { ...joined, blocks: ['my-computers'] }
  const list = (name: string, ownName?: string): Computer[] => [{ ...thisComputer, name, ...(ownName && { ownName }) }]
  const answers = await adding({ 'computers.list': list('LAPTOP-7F（这台）'), 'computers.rename': null }, named)
  const field = '[aria-label="给这台电脑起个名字"]'
  const rename = async () => {
    await page.click('#settings-computers .more')
    await page.click('改名')
  }
  await rename()
  answers['computers.list'] = list('办公室的（这台）', 'LAPTOP-7F')
  await page.type(field, ' 办公室的 ')
  await page.key(field)
  assert.deepEqual(page.last('computers.rename'), { hostId: 'h1', name: '办公室的' })
  assert.ok(page.shows('办公室的') && !page.find(field), page.text())
  await rename()
  assert.equal((page.find(field) as HTMLInputElement).value, '办公室的', 'without the words that say which it is')
  await page.key(field, 'Escape')
  assert.deepEqual([page.count('computers.rename'), page.find(field), page.panel.store.get().inSettings], [1, null, true])
  answers['computers.rename'] = fail('refused', '名字太长了')
  await rename()
  await page.type(field, '')
  await page.click('保存')
  assert.ok(page.shows('没有改成：名字太长了') && page.find(field), page.text())
})
