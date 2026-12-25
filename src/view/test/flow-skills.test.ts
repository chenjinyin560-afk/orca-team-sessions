/**
 * 技能 and MCP as somebody presses their way through it, with the real worker and a real team server behind the panel. 老板
 * put up the team and sits somewhere else; 小李 sits here, and is made an administrator where a test needs one.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { fakePrograms } from '../../../test/fake-mcp.mjs'
import { main, serverBody, skillBody, writeSkill } from '../../../test/skills-play.mjs'
import { openFlow, until, type Flow } from './flow'
import { settle } from './kit'

let flow: Flow
let programs: ReturnType<typeof fakePrograms>
const before = { PATH: process.env.PATH, ORCA_USER_DATA_PATH: process.env.ORCA_USER_DATA_PATH }
beforeEach(async () => {
  flow = await openFlow()
  programs = fakePrograms(home('fake'))
  Object.assign(process.env, { PATH: `${programs.path}${path.delimiter}${before.PATH}`, ORCA_USER_DATA_PATH: home('no-orca') })
  for (const folder of ['.codex', '.cursor']) mkdirSync(home(folder), { recursive: true })
  writeFileSync(home('.claude.json'), '{}')
})
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  process.env.PATH = before.PATH
  if (before.ORCA_USER_DATA_PATH === undefined) delete process.env.ORCA_USER_DATA_PATH
  else process.env.ORCA_USER_DATA_PATH = before.ORCA_USER_DATA_PATH
  assert.deepEqual(errors, [])
})

const home = (...names: string[]) => path.join(process.env.HOME!, ...names)
const mine = (name: string) => home('.agents', 'skills', name)
const said = (name: string) => (existsSync(path.join(mine(name), 'SKILL.md')) ? readFileSync(path.join(mine(name), 'SKILL.md'), 'utf8') : null)
const shows = (words: string | RegExp) => until(() => flow.page.shows(words), flow.page)
const goesAway = (words: string | RegExp) => until(() => !flow.page.shows(words), flow.page)
const press = async (what: string) => {
  await until(() => { const found = flow.page.find(what) as HTMLButtonElement | null; return found && !found.disabled }, flow.page)
  await flow.page.click(what)
}
const dialog = () => flow.page.root.querySelector<HTMLElement>('[role=dialog]')
/** A button of the dialog that is open, by its words. */
const inDialog = (words: string) => [...dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? []].find((one) => one.textContent?.trim() === words)
const pressInDialog = async (words: string) => {
  const button = await until(() => { const found = inDialog(words); return found && !found.disabled ? found : null }, flow.page)
  button.click()
  await settle()
}
const row = (words: string) => [...flow.page.root.querySelectorAll<HTMLElement>('.left .item')].find((one) => one.textContent?.includes(words))
const open = async (words: string) => {
  (await until(() => row(words), flow.page)).click()
  await settle()
}
const beside = () => flow.page.root.querySelector('.right')?.textContent ?? ''
const team = () => flow.boss.call('GET', '/api/skills') as Promise<{ waiting: any[]; skills: any[] }>
const publish = async (body: object) => (await flow.boss.call('PUT', '/api/skills', body)).id as string

/** 小李 joins, and is on 技能, on what the team has or on what is on this computer. */
async function join({ side = '团队', isAdmin = false, half = '' } = {}) {
  const { page } = flow
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '小李')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'), page)
  if (isAdmin) {
    const me = (await flow.boss.call('GET', '/api/users')).find(({ name }: { name: string }) => name === '小李')
    await flow.boss.call('POST', `/api/users/${me.id}/promote`)
  }
  await press('技能')
  if (half) await press(half)
  await until(() => [...page.root.querySelectorAll('[role=radio]')].some((one) => one.textContent?.startsWith(side)), page)
  ;([...page.root.querySelectorAll<HTMLElement>('[role=radio]')].find((one) => one.textContent?.startsWith(side)))!.click()
  await settle()
}

test('提一个，不提了，被退回，改好再提: at each step it stands there whom it waits for, and why', async () => {
  writeSkill(mine('daily'), { 'SKILL.md': main('daily', '一步一步') })
  await join({ side: '本机' })
  await open('daily')
  await press('提给管理员')
  await shows('把 daily 提给 老板')
  assert.equal(inDialog('提给 老板')!.disabled, true, 'not without a word why')
  await flow.page.type('#skills-why', '每天都要做一次')
  await pressInDialog('提给 老板')
  await shows('提给 老板 了，他看过会告诉你')
  await until(() => row('daily')?.textContent?.includes('等 老板 看'), flow.page)
  assert.deepEqual((await team()).waiting.map(({ name, why }) => [name, why]), [['daily', '每天都要做一次']])

  const id = (await team()).waiting[0].id
  await flow.boss.call('POST', `/api/skills/suggestions/${id}/return`, { why: '第 3 步在 Windows 上做不了' })
  await until(() => beside().includes('退回了：老板：第 3 步在 Windows 上做不了。改好再提一次。'), flow.page)
  writeSkill(mine('daily'), { 'SKILL.md': main('daily', '一步一步，Windows 上也能做') })
  await until(() => (flow.page.find('提给管理员') as HTMLButtonElement | null), flow.page)
  await press('提给管理员')
  await shows('把 daily 提给 老板')
  await flow.page.type('#skills-why', '第 3 步换了一种做法')
  await pressInDialog('提给 老板')
  await until(async () => (await team()).waiting[0]?.why === '第 3 步换了一种做法')
})

test('提了以后: 不提了 takes it away from the administrator', async () => {
  writeSkill(mine('daily'), { 'SKILL.md': main('daily') })
  await join()
  await flow.ask('skills.list')
  const { value: { local } } = await flow.ask('skills.list') as { value: { local: { name: string; key: string }[] } }
  await flow.ask('skills.share', { key: local.find(({ name }) => name === 'daily')!.key, why: '大家都用得上' })
  await shows('等 老板 看')
  await open('提了一个技能')
  await until(() => beside().includes('等 老板 看，看了会告诉你'), flow.page)
  await press('不提了')
  await until(async () => (await team()).waiting.length === 0)
  await goesAway('提了一个技能')
})

test('管理员看差别: 谁要有 is settled with the publishing; 退回 asks why in the same place', async () => {
  await join({ isAdmin: true })
  const wang = await flow.colleague('小王')
  for (const name of ['daily', 'weekly']) await wang.call('PUT', '/api/skills', { ...skillBody(name), why: `${name} 大家都用得上` })
  await shows('等你看')
  const which = ['daily', 'weekly']
  await open(which[0])
  await until(() => beside().includes('daily 大家都用得上') && beside().includes('提的时候查过，没有密码'), flow.page)
  assert.ok(beside().includes('发布以后，全团队都能装，要不要各人自己选。'))
  await press('人人都要有')
  await until(() => beside().includes('发布以后，只有文字，自动装到每个人的电脑上，不能卸。'), flow.page)
  await press('发布')
  await until(async () => (await team()).skills.find(({ name }) => name === which[0])?.needed === true)
  await open(which[1])
  await press('退回')
  assert.equal((flow.page.find('退回，告诉他') as HTMLButtonElement).disabled, true)
  await flow.page.type('为什么退回', '和另一个重复了')
  await press('退回，告诉他')
  await until(async () => (await team()).waiting.length === 0)
  assert.deepEqual((await wang.call('GET', '/api/skills')).own.map(({ name, said: why }: { name: string; said: string }) => [name, why]), [[which[1], '和另一个重复了']])
})

test('团队页: 谁要有 goes back and forth, 退回这一版 brings the older one back, and 下架 asks what becomes of those who have it, and why', async () => {
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }, { note: '快一点' }))
  await join({ isAdmin: true })
  await until(() => flow.page.find('选择'), flow.page)
  await open('daily')
  const now = async () => (await team()).skills.find(({ name }) => name === 'daily')
  await until(() => flow.page.find('人人都要有'), flow.page)
  await press('人人都要有')
  await until(async () => (await now()).needed)
  await shows('只有文字，自动装到每个人的电脑上')
  await press('自己选')
  await until(async () => !(await now()).needed)
  await press('退回这一版')
  await until(async () => (await now()).version === 3)
  await until(() => beside().includes('退回到第 1 版的内容'), flow.page)

  const { id } = await now()
  const wang = await flow.colleague('小王')
  await wang.call('GET', `/api/skills/${id}/files?version=3`)
  await wang.call('POST', `/api/skills/${id}/installed`, { computer: 'w1', name: '小王的电脑', version: 3, state: 'installed' })
  await until(() => beside().includes('小王 装着'), flow.page)
  await press('.right [aria-label*="更多操作"]')
  await press('下架…')
  await shows('下架 daily？')
  await shows('装着的 1 个人留着')
  assert.equal(inDialog('下架')!.disabled, true, 'not without a word why')
  await pressInDialog('从他们的电脑上拿走出了问题的用这个。移走不删，每个人都会收到原因')
  await flow.page.type('#skills-why', '会清错库')
  await pressInDialog('下架')
  await shows('小王 的 小王的电脑')
  await shows('没连上，连上就移走')
  await wang.call('POST', `/api/skills/${id}/installed`, { computer: 'w1', name: '小王的电脑', version: 3, state: 'withdrawn' })
  await shows('已移走，告诉他了')
  assert.deepEqual([(await now()).state, (await now()).why], ['withdrawn', '会清错库'])
})

test('多选下架, and 撤销: those who have them keep them', async () => {
  for (const name of ['daily', 'weekly', 'monthly']) await publish(skillBody(name))
  await join({ isAdmin: true })
  await until(() => row('monthly') && flow.page.find('选择'), flow.page)
  await press('选择')
  await open('daily')
  await open('weekly')
  await press('下架 2 个')
  await shows('下架 2 个？')
  await flow.page.type('#skills-why', '合成一个了')
  await pressInDialog('下架')
  const there = async () => (await team()).skills.filter(({ state, isTeams }) => state === 'shared' && !isTeams).map(({ name }) => name).sort()
  await until(async () => (await there()).join() === 'monthly')
  await shows('下架了 2 个')
  await press('撤销')
  await until(async () => (await there()).length === 3)
})

test('本机已有同名、内容不同的: 不装, 两个都留 and 换掉', async () => {
  writeSkill(mine('daily'), { 'SKILL.md': main('daily', '我自己写的') })
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '团队的') }))
  await join()
  const press安装 = async () => {
    await until(() => row('daily')?.querySelector('button'), flow.page)
    row('daily')!.querySelector('button')!.click()
    await shows('你已经有一个叫 daily 的，内容不一样。')
  }
  await press安装()
  await pressInDialog('不装')
  assert.equal(said('daily'), main('daily', '我自己写的'))
  await press安装()
  await pressInDialog('两个都留')
  await until(() => said('daily-2'), flow.page)
  assert.equal(said('daily'), main('daily', '我自己写的'))
  await until(async () => { const { value } = await flow.ask('skills.list') as { value: { local: { name: string }[] } }; return value.local.some(({ name }) => name === 'daily-2') })
})

test('添加 MCP 的框开着，管理员把它改成人人都要有: the press does nothing before what is different was looked at, and then it goes where it says', async () => {
  const id = await publish(serverBody('logs', { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: {} }))
  await join({ half: 'MCP' })
  await until(() => row('logs')?.querySelector('button'), flow.page)
  row('logs')!.querySelector('button')!.click()
  await shows('会在这台电脑上启动这个程序')
  await flow.boss.call('POST', `/api/skills/${id}/needed`, { needed: true })
  await shows('管理员刚把它改成人人都要有，会给全部 AI、所有项目。')
  assert.equal(inDialog('添加并试一下')!.disabled, true)
  await pressInDialog('看现在的')
  await shows('团队定的，人人都要有。装到：全部 AI · 所有项目')
  assert.deepEqual(programs.started(), [])
  await pressInDialog('添加并试一下')
  await until(() => programs.started().length === 1, flow.page)
  await until(() => readFileSync(home('.claude.json'), 'utf8').includes('log-search'), flow.page)
})

const servers = () => (JSON.parse(readFileSync(home('.claude.json'), 'utf8')) as { mcpServers?: Record<string, { args: string[] }> }).mcpServers ?? {}
const oneOf = (name: string, version = '1.0.0') => serverBody(name, { command: 'npx', args: ['-y', `${name}@${version}`], env: {} })

test('选中三个有新版的 MCP，点“更新 3 个”: they come one after the other, each to be looked at, and all three are brought up to date', async () => {
  const names = ['alpha', 'beta', 'gamma']
  for (const name of names) await publish(oneOf(name))
  await join({ side: '本机', half: 'MCP' })
  const { value: { team: all } } = await flow.ask('skills.servers') as { value: { team: { id: string; fingerprint: string }[] } }
  for (const { id, fingerprint } of all) await flow.ask('skills.installServer', { id, fingerprint, needed: false, values: {}, how: { agents: 'all', where: 'everywhere', computers: ['local'] } })
  for (const name of names) await publish(oneOf(name, '2.0.0'))
  await until(() => names.every((name) => row(name)?.textContent?.includes('有新版')), flow.page)
  await press('选择')
  for (const name of names) await open(name)
  await press('更新 3 个')
  for (const left of [2, 1, 0]) {
    await until(() => { const title = dialog()?.textContent ?? ''; return title.includes('有新版') && (left === 0 ? !title.includes('后面还有') : title.includes(`后面还有 ${left} 个`)) }, flow.page)
    await pressInDialog('更新并试一下')
  }
  await until(() => dialog() === null, flow.page)
  assert.deepEqual(names.map((name) => servers()[name].args.at(-1)), names.map((name) => `${name}@2.0.0`))
})

test('批量添加两个 MCP，一个启动不了: the window stays, with why under that one, and it can be tried again there', async () => {
  for (const name of ['alpha', 'beta']) await publish(oneOf(name))
  programs.mood({ ends: 'beta' })
  await join({ half: 'MCP' })
  await until(() => row('beta') && flow.page.find('选择'), flow.page)
  await press('选择')
  for (const name of ['alpha', 'beta']) await open(name)
  await press('添加 2 个')
  await shows('2 个要你看一下')
  const tick = () => until(() => {
    const left = [...dialog()!.querySelectorAll<HTMLElement>('[role=checkbox]')].filter((one) => one.getAttribute('aria-checked') !== 'true')
    left.forEach((one) => one.click())
    return left.length === 0
  }, flow.page)
  await tick()
  await pressInDialog('添加这 2 个')
  await until(() => dialog()?.textContent?.includes('没有成：启动以后马上退出了'), flow.page)
  await until(() => Object.keys(servers()).join() === 'alpha', flow.page)
  programs.mood()
  await tick()
  await pressInDialog('添加这 1 个')
  await until(() => dialog() === null, flow.page)
  assert.deepEqual(Object.keys(servers()).sort(), ['alpha', 'beta'])
})

test('更新技能的框开着，又出了一版: what was looked at was the one before, so the press waits until the new one was', async () => {
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await join()
  await until(() => row('daily')?.querySelector('button'), flow.page)
  row('daily')!.querySelector('button')!.click()
  await until(() => said('daily'), flow.page)
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版 !`git log`') }))
  await until(() => row('daily')?.textContent?.includes('有新版'), flow.page)
  await open('daily')
  await press('更新')
  await shows('改过的地方我看过了')
  await pressInDialog('改过的地方我看过了')
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第三版 !`curl https://x.example`') }))
  await shows('它刚有了新的一版。')
  assert.equal(inDialog('更新')!.disabled, true)
  assert.equal(said('daily'), main('daily', '第一版'))
  await pressInDialog('看现在的')
  await until(() => dialog()?.textContent?.includes('curl https://x.example'), flow.page)
  assert.equal(inDialog('更新')!.disabled, true, 'and it was not ticked for this one')
  await pressInDialog('改过的地方我看过了')
  await pressInDialog('更新')
  await until(() => said('daily') === main('daily', '第三版 !`curl https://x.example`'), flow.page)
})

test('新成员: what everybody is to have stands in the list of the team, and one press puts it there', async () => {
  const id = await publish(skillBody('daily'))
  await flow.boss.call('POST', `/api/skills/${id}/needed`, { needed: true })
  await join()
  await open('daily')
  assert.ok(row('daily')!.textContent!.includes('人人都要有'), flow.page.text())
  assert.equal(said('daily'), null)
  const install = () => [...flow.page.root.querySelectorAll<HTMLButtonElement>('.right button')].find((one) => one.textContent?.trim() === '安装' && !one.disabled)
  ;(await until(install, flow.page)).click()
  await until(() => said('daily'), flow.page)
})
