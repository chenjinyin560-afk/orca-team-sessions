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

const box = async (words: string) => {
  (await until(() => row(words)?.querySelector<HTMLElement>('.skills-box'), flow.page)).click()
  await settle()
}
/** The one button in a row: 安装, 添加 or 更新. */
const pressIn = async (words: string) => {
  (await until(() => row(words)?.querySelector<HTMLButtonElement>('.btn:not([disabled])'), flow.page)).click()
  await settle()
}

/** 小李 joins, and is on 技能, on what the team has, what is on this computer, or what an administrator looks after. */
async function join({ side = '团队', isAdmin = false } = {}) {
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
  const half = await until(() => [...page.root.querySelectorAll<HTMLElement>('[role=radio]')].find((one) => one.textContent?.startsWith(side)), page)
  half.click()
  await settle()
}

test('提一个，被退回，改好再提: at each step it stands in its row whom it waits for, and why it came back', async () => {
  writeSkill(mine('daily'), { 'SKILL.md': main('daily', '一步一步') })
  await join({ side: '本机' })
  await open('daily')
  await press('提给管理员')
  await shows('把 daily 提给 老板')
  await shows('没查到密码')
  await flow.page.type('#skills-why', '每天都要做一次')
  await pressInDialog('提给管理员')
  await shows('提给 老板 了')
  await until(() => row('daily')?.textContent?.includes('等管理员看'), flow.page)
  assert.deepEqual((await team()).waiting.map(({ name, why }) => [name, why]), [['daily', '每天都要做一次']])

  const id = (await team()).waiting[0].id
  await flow.boss.call('POST', `/api/skills/suggestions/${id}/return`, { why: '第 3 步在 Windows 上做不了' })
  await until(() => row('daily')?.textContent?.includes('老板：第 3 步在 Windows 上做不了'), flow.page)
  await until(() => beside().includes('退回了：老板：第 3 步在 Windows 上做不了。改好再提一次。'), flow.page)
  writeSkill(mine('daily'), { 'SKILL.md': main('daily', '一步一步，Windows 上也能做') })
  // Guards: the review of 技能 on 2026-12-25, #7: once it was changed as was asked for, the reason was gone.
  const { value: { local } } = await flow.ask('skills.list') as { value: { local: { name: string; state: string; why?: string }[] } }
  assert.deepEqual(local.filter(({ name }) => name === 'daily').map(({ state, why }) => [state, why]), [['returned', '老板：第 3 步在 Windows 上做不了']])
  await press('提给管理员')
  await shows('把 daily 提给 老板')
  // Nobody has to say why, neither of the two.
  assert.equal(flow.page.root.querySelector<HTMLTextAreaElement>('#skills-why')!.placeholder.startsWith('可以不写'), true)
  await pressInDialog('提给管理员')
  const again = await until(async () => (await team()).waiting[0])
  assert.equal(again.why, '')
  await flow.boss.call('POST', `/api/skills/suggestions/${again.id}/return`, {})
  await until(() => row('daily')?.textContent?.includes('管理员退回了，没有写原因'), flow.page)
  await until(() => beside().includes('管理员退回了，没有写原因。改好再提一次。'), flow.page)
})

test('断开的那一会儿有人提了一个: it stands there as soon as the server is back', async () => {
  await join({ side: '管理', isAdmin: true })
  const wang = await flow.colleague('小王')
  await until(async () => (await flow.ask('skills.list') as { value: { isAdmin: boolean } }).value.isAdmin)
  // What is open is cut, as also when somebody is made an administrator, and a moment later it is there again: only what was told meanwhile is lost.
  flow.away()
  flow.back()
  await wang.call('GET', '/api/me').catch(() => {}) // the connection that 小王 had open is cut as well
  await wang.call('PUT', '/api/skills', { ...skillBody('daily'), why: '大家都用得上' })
  await until(() => row('daily'), flow.page)
})

test('提了以后: 不提了 takes it away from the administrator', async () => {
  writeSkill(mine('daily'), { 'SKILL.md': main('daily') })
  await join({ side: '本机' })
  const { value: { local } } = await flow.ask('skills.list') as { value: { local: { name: string; key: string }[] } }
  await flow.ask('skills.share', { key: local.find(({ name }) => name === 'daily')!.key, why: '大家都用得上' })
  await until(() => row('daily')?.textContent?.includes('等管理员看'), flow.page)
  await open('daily')
  await until(() => beside().includes('管理员看过以后会发布或者退回'), flow.page)
  await press('不提了')
  await until(async () => (await team()).waiting.length === 0)
  await until(() => !row('daily')?.textContent?.includes('等管理员看'), flow.page)
})

test('管理员看提议: it is published as it came; 退回 asks why in the same place, and goes without an answer', async () => {
  await join({ side: '管理', isAdmin: true })
  const wang = await flow.colleague('小王')
  for (const name of ['daily', 'weekly', 'monthly']) await wang.call('PUT', '/api/skills', { ...skillBody(name), why: `${name} 大家都用得上` })
  await shows('等你看的提议')
  await open('daily')
  await until(() => beside().includes('daily 大家都用得上'), flow.page)
  assert.ok(beside().includes('发布以后，全团队都能装。') && !flow.page.shows('改几个字再发布'))
  await press('发布给团队')
  await until(async () => (await team()).skills.some(({ name }) => name === 'daily'))
  await open('weekly')
  await press('退回…')
  await flow.page.type('为什么退回', '和另一个重复了')
  await press('退回')
  await shows('退回了，小王 看得到原因')
  await open('monthly')
  await press('退回…')
  await press('退回')
  await until(async () => (await team()).waiting.length === 0)
  assert.deepEqual((await wang.call('GET', '/api/skills')).own.map(({ name, said: why }: { name: string; said: string }) => [name, why]).sort(), [['monthly', ''], ['weekly', '和另一个重复了']])
})

test('团队页: 退回这一版 brings the older one back; 下架 asks why, those who have it keep it, and 重新放回团队 undoes it', async () => {
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }, { note: '快一点' }))
  await join({ isAdmin: true })
  await until(() => flow.page.find('选几个'), flow.page)
  await open('daily')
  const now = async () => (await team()).skills.find(({ name }) => name === 'daily')
  await press('退回这一版')
  await until(async () => (await now()).version === 3)
  await until(() => beside().includes('退回到第 1 版的内容'), flow.page)

  const { id } = await now()
  const wang = await flow.colleague('小王')
  await wang.call('GET', `/api/skills/${id}/files?version=3`)
  await wang.call('POST', `/api/skills/${id}/installed`, { computer: 'w1', name: '小王的电脑', version: 3, state: 'installed' })
  await press('.right [aria-label*="更多操作"]')
  await press('下架…')
  await shows('下架 daily？')
  await shows('装着的人照样能用，不再更新。')
  await flow.page.type('#skills-why', '会清错库')
  await pressInDialog('下架')
  await shows('下架了 daily')
  assert.deepEqual([(await now()).state, (await now()).why], ['stopped', '会清错库'])
  assert.deepEqual((await wang.call('GET', '/api/skills')).skills.filter(({ name }: { name: string }) => name === 'daily').map(({ why }: { why: string }) => why), ['会清错库'])
  await press('管理')
  await press('重新放回团队')
  await until(async () => (await now()).state === 'shared')
})

test('多选下架, and 撤销: those who have them keep them', async () => {
  for (const name of ['daily', 'weekly', 'monthly']) await publish(skillBody(name))
  await join({ isAdmin: true })
  await until(() => row('monthly') && flow.page.find('选几个'), flow.page)
  await press('选几个')
  await box('daily')
  await box('weekly')
  await press('下架 2 个')
  await shows('下架 2 个？')
  await pressInDialog('下架')
  const there = async () => (await team()).skills.filter(({ state, isTeams }) => state === 'shared' && !isTeams).map(({ name }) => name).sort()
  await until(async () => (await there()).join() === 'monthly')
  await shows('下架了 2 个')
  await press('撤销')
  await until(async () => (await there()).length === 3)
})

test('本机已有同名、内容不同的: 不装, and 两个都留', async () => {
  writeSkill(mine('daily'), { 'SKILL.md': main('daily', '我自己写的') })
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '团队的') }))
  await join()
  await pressIn('daily')
  await shows('你已经有一个叫 daily 的')
  await pressInDialog('不装留着你原来那份')
  await pressInDialog('不装了')
  assert.deepEqual([dialog(), said('daily')], [null, main('daily', '我自己写的')])
  await pressIn('daily')
  await shows('团队的这份叫 daily-2')
  await pressInDialog('安装')
  await until(() => said('daily-2'), flow.page)
  assert.equal(said('daily'), main('daily', '我自己写的'))
  await until(async () => { const { value } = await flow.ask('skills.list') as { value: { local: { name: string }[] } }; return value.local.some(({ name }) => name === 'daily-2') })
})

test('添加 MCP 的框开着，管理员又发了一版: the press does nothing before the new command was looked at', async () => {
  await publish(serverBody('logs', { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: {} }))
  await join()
  await pressIn('logs')
  await shows('会启动这个程序')
  await publish(serverBody('logs', { command: 'npx', args: ['-y', 'log-search@2.0.0'], env: {} }))
  await shows('它刚有了新的一版。')
  assert.equal(inDialog('添加并试一下')!.disabled, true)
  await pressInDialog('看现在的')
  await until(() => dialog()?.textContent?.includes('log-search@2.0.0'), flow.page)
  assert.deepEqual(programs.started(), [])
  await pressInDialog('添加并试一下')
  await until(() => programs.started().length === 1, flow.page)
  await until(() => readFileSync(home('.claude.json'), 'utf8').includes('log-search@2.0.0'), flow.page)
  await shows('logs 能用了')
})

const servers = () => (JSON.parse(readFileSync(home('.claude.json'), 'utf8')) as { mcpServers?: Record<string, { args: string[] }> }).mcpServers ?? {}
const oneOf = (name: string, version = '1.0.0') => serverBody(name, { command: 'npx', args: ['-y', `${name}@${version}`], env: {} })

test('选中三个有新版的 MCP，点“更新 3 个”: they come one after the other, each to be looked at, and all three are brought up to date', async () => {
  const names = ['alpha', 'beta', 'gamma']
  for (const name of names) await publish(oneOf(name))
  await join({ side: '本机' })
  const { value: { team: all } } = await flow.ask('skills.servers') as { value: { team: { id: string; fingerprint: string }[] } }
  for (const { id, fingerprint } of all) await flow.ask('skills.installServer', { id, fingerprint, values: {}, how: { agents: 'all', where: 'everywhere', computers: ['local'] } })
  for (const name of names) await publish(oneOf(name, '2.0.0'))
  await until(() => names.every((name) => row(name)?.textContent?.includes('有新版')), flow.page)
  for (const name of names) await box(name)
  await press('更新 3 个')
  for (const left of [2, 1, 0]) {
    await until(() => { const title = dialog()?.textContent ?? ''; return title.includes('有新版') && (left === 0 ? !title.includes('后面还有') : title.includes(`后面还有 ${left} 个`)) }, flow.page)
    await pressInDialog('更新并试一下')
  }
  await until(() => dialog() === null, flow.page)
  assert.deepEqual(names.map((name) => servers()[name].args.at(-1)), names.map((name) => `${name}@2.0.0`))
})

test('几个一起装，一个启动不了: the window stays, with why under that one, and it can be tried again there', async () => {
  for (const name of ['alpha', 'beta']) await publish(oneOf(name))
  programs.mood({ ends: 'beta' })
  await join()
  await until(() => row('beta') && flow.page.find('选几个'), flow.page)
  await press('选几个')
  for (const name of ['alpha', 'beta']) await box(name)
  await press('安装 2 个')
  await shows('2 个要你看一下')
  const tick = async (count: number) => {
    const boxes = [...dialog()!.querySelectorAll<HTMLElement>('[role=checkbox][aria-checked=false]')].filter((one) => one.textContent?.includes('看过了'))
    assert.equal(boxes.length, count)
    boxes.forEach((one) => one.click())
    await settle()
  }
  await tick(2)
  await pressInDialog('安装这 2 个')
  await until(() => dialog()?.textContent?.includes('启动以后马上退出了'), flow.page)
  await until(() => Object.keys(servers()).join() === 'alpha', flow.page)
  programs.mood()
  await tick(1)
  await pressInDialog('安装这 1 个')
  await until(() => dialog() === null, flow.page)
  assert.deepEqual(Object.keys(servers()).sort(), ['alpha', 'beta'])
})

test('一次移除几个 MCP: that Claude keeps copies of its own is said at the end as well, and only where a key was seen in one', async () => {
  const names = ['alpha', 'beta', 'gamma', 'delta']
  for (const name of names) await publish(serverBody(name, { command: 'npx', args: ['-y', `${name}@1.0.0`], env: { LOG_TOKEN: 'x' } }))
  await join({ side: '本机' })
  const { value: { team: all } } = await flow.ask('skills.servers') as { value: { team: { id: string; name: string; fingerprint: string }[] } }
  const add = async (name: string) => {
    const { id, fingerprint } = all.find((one) => one.name === name)!
    await flow.ask('skills.installServer', { id, fingerprint, values: { LOG_TOKEN: `the-key-of-${name}` }, how: { agents: 'all', where: 'everywhere', computers: ['local'] } })
  }
  const removeBoth = async (two: string[]) => {
    for (const name of two) await box(name)
    await press('移除 2 个')
    await until(() => two.every((name) => !(name in servers())), flow.page)
  }
  const words = () => [...flow.page.root.querySelectorAll('[role=status]')].map((one) => one.textContent?.trim()).find((text) => text?.startsWith('移除了 2 个'))
  for (const name of ['alpha', 'beta']) await add(name)
  mkdirSync(home('.claude', 'backups'), { recursive: true })
  writeFileSync(home('.claude', 'backups', '.claude.json.backup.1798138410477'), readFileSync(home('.claude.json')))
  for (const name of ['gamma', 'delta']) await add(name)
  await removeBoth(['gamma', 'delta'])
  assert.equal(await until(words, flow.page), '移除了 2 个')
  await removeBoth(['alpha', 'beta'])
  await until(() => words()?.includes('备份'), flow.page)
  assert.equal(words(), '移除了 2 个。Claude 自己也会留备份，我们删不了，要紧的密钥请换一个。')
})

test('移除一个 MCP，Orca 的另一个 Claude 账号里还有: the notice stays, says what to run there, and has it to be copied', async () => {
  await publish(serverBody('alpha', { command: 'npx', args: ['-y', 'alpha@1.0.0'], env: { LOG_TOKEN: 'x' } }))
  await join({ side: '本机' })
  const { value: { team: [{ id, fingerprint }] } } = await flow.ask('skills.servers') as { value: { team: { id: string; fingerprint: string }[] } }
  await flow.ask('skills.installServer', { id, fingerprint, values: { LOG_TOKEN: 'the-key-of-alpha' }, how: { agents: ['claude'], where: 'everywhere', computers: ['local'] } })
  mkdirSync(home('.orca', 'claude-profiles', 'b', 'home'), { recursive: true })
  writeFileSync(home('.orca', 'claude-profiles', 'b', 'home', '.claude.json'), readFileSync(home('.claude.json')))
  await box('alpha')
  await press('移除 1 个')
  await shows('alpha 移除了。密钥已经从配置和插件的备份里删掉。Orca 里另外 1 个 Claude 账号也有一份，我们不动 Orca 的文件。不想留的话，在 Orca 里换到那个账号，开一个新终端，运行 claude mcp remove --scope user alpha，要紧的密钥请换一个。')
  await press('复制命令')
  assert.equal(flow.page.root.querySelector('.toast pre')?.textContent, 'claude mcp remove --scope user alpha', 'this page cannot copy, so the command is there to be selected')
})

test('更新技能的框开着，又出了一版: what was looked at was the one before, so the press waits until the new one was', async () => {
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await join()
  await pressIn('daily')
  await pressInDialog('安装')
  await until(() => said('daily'), flow.page)
  await publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版 !`git log`') }))
  await until(() => row('daily')?.textContent?.includes('有新版'), flow.page)
  await pressIn('daily')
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

test('团队自带的: it stands first with 安装, goes in from the drawer, and ⋯ takes it off again', async () => {
  await join()
  await until(() => row('团队助手'), flow.page)
  assert.equal(said('team-helper'), null)
  await pressIn('团队助手')
  await pressInDialog('安装')
  await until(() => said('team-helper'), flow.page)
  await until(() => row('团队助手')?.textContent?.includes('已安装'), flow.page)
  await open('团队助手')
  await press('.right [aria-label*="更多操作"]')
  await press('从这台电脑移除')
  await until(() => said('team-helper') === null, flow.page)
})
