/**
 * MCP servers of the team, from the administrator who publishes one to the programs that start on somebody else's
 * computers. What they are started with is a stand-in that notes how: so it is seen here that none starts which nobody has
 * looked at, and where a key goes that somebody typed in.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test as declare } from 'orca/testing'
import { KEY, serverBody } from '../../test/skills-play.mjs'
import type { How, InstalledNow } from './protocol'
import { EVERYWHERE, skillsPlay, type Computer, type Play, within } from './testing'

const test = (name: string, run: () => Promise<void>) => declare(name, within(run))
let play: Play
beforeEach(async () => { play = await skillsPlay({ list: null }) })
afterEach(async () => { await play.end() })

const server = (version = '1.0.0', ...more: string[]) => ({ command: 'npx', args: ['-y', ...more, `log-search@${version}`], env: { LOG_TOKEN: 'x' } })
const onBox: How = { agents: 'all', where: 'everywhere', computers: ['ssh:box'] }
const adds = async (given: { how?: How; values?: Record<string, string>; replaces?: boolean; anyway?: boolean; as?: string } = {}): Promise<InstalledNow[]> => {
  const { id, fingerprint } = await play.inTeam('logs')
  return play.worker.request('skills.installServer', { id, fingerprint, how: EVERYWHERE, values: { LOG_TOKEN: KEY }, ...given })
}
const inClaude = (on: Computer) => (JSON.parse(on.read('.claude.json')) as { mcpServers?: Record<string, { command: string; args: string[]; env?: Record<string, string> }> }).mcpServers ?? {}
const starts = (on: Computer) => on.programs.started().map(({ args, env }) => [args.at(-1), env.LOG_TOKEN])

test('看不启动任何东西: neither the lists, nor a card, nor what somebody shares, nor what is different in a newer version starts a program or asks an address', async () => {
  const asked: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = (input, init) => { const url = String(input instanceof Request ? input.url : input); if (!url.startsWith(play.server)) asked.push(url); return real(input, init) }
  try {
    writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ mcpServers: { mine: { command: 'npx', args: ['-y', 'mine-own@1.2.3'], env: { A_TOKEN: KEY } }, there: { type: 'http', url: 'https://logs.example.com/mcp' } } }))
    await play.publish(serverBody('logs', server()))
    const { local } = await play.worker.request('skills.servers')
    for (const { key } of local) await play.worker.request('skills.card', { key })
    const { id } = await play.inTeam('logs')
    await play.worker.request('skills.serverName', { id, how: EVERYWHERE })
    const { key } = local.find(({ name }) => name === 'mine')!
    await play.worker.request('skills.shareServer', { key, hows: { A_TOKEN: '找管理员要' }, open: [], about: '查日志', tried: null, login: false, why: '大家都用得上' })
    await play.worker.request('skills.suggestion', { id: (await play.worker.request('skills.servers')).own[0].id })
    assert.deepEqual([play.here.programs.started(), asked], [[], []])
    // The press for it does.
    await play.worker.request('skills.tryOwn', { key })
    assert.deepEqual(play.here.programs.started().map(({ args, env }) => [args.at(-1), env.A_TOKEN]), [['mine-own@1.2.3', KEY]])
  } finally {
    globalThis.fetch = real
  }
  assert.ok(!play.everythingKept().includes(KEY), 'and what was shared of it has no key in it')
})

test('提了一个 MCP，被退回，照着改了: why it came back stands there still, until it is handed in once more', async () => {
  // Guards: the review of 技能 on 2026-12-25, #7.
  const writes = (version: string) => writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ mcpServers: { mine: { command: 'npx', args: ['-y', `mine-own@${version}`], env: { A_TOKEN: KEY } } } }))
  const mine = async () => (await play.worker.request('skills.servers')).local.find(({ name }) => name === 'mine')!
  const handsIn = async () => play.worker.request('skills.shareServer', { key: (await mine()).key, hows: { A_TOKEN: '找管理员要' }, open: [], about: '查日志', tried: null, login: false, why: '' })
  writes('1.2.3')
  const { suggestion } = await handsIn() as { suggestion: string }
  await play.boss.call('POST', `/api/skills/suggestions/${suggestion}/return`, { why: '这一版太旧' })
  await play.until(async () => (await mine()).state === 'returned')
  writes('2.0.0')
  await play.until(async () => (await mine()).line.includes('2.0.0'))
  assert.deepEqual([(await mine()).state, (await mine()).why], ['returned', '安：这一版太旧'])
  await handsIn()
  await play.until(async () => (await mine()).state === 'suggested')
})

test('装一个，先填错密钥再填对: it says that the key is wrong; with the right one it works; and the key is in the agents’ settings alone, not on the server, in no log and no note', async () => {
  await play.publish(serverBody('logs', server()))
  play.here.programs.mood({ key: { name: 'LOG_TOKEN', is: KEY } })
  const wrong = `${KEY.slice(0, -4)}zzzz`
  const [no] = await adds({ values: { LOG_TOKEN: wrong } })
  assert.deepEqual([no.put, no.tried?.kind, inClaude(play.here)], [null, 'ended', {}])
  assert.ok(!JSON.stringify(no).includes(wrong), JSON.stringify(no))
  const [yes] = await adds()
  assert.deepEqual([yes.put?.way, yes.tried?.kind, inClaude(play.here).logs.env], ['files', 'works', { LOG_TOKEN: KEY }])
  const kept = play.everythingKept()
  for (const key of [KEY, wrong]) assert.ok(!kept.includes(key))
  assert.ok(!JSON.stringify(play.worker.posts).includes(KEY) && !JSON.stringify(await play.worker.request('skills.servers')).includes(KEY), 'nor is it told to the panel again')
})

test('装到 SSH 和 WSL 的电脑: each starts it itself, with the key that was typed in here, which the server between them cannot read', async () => {
  const [box, wsl] = [await play.connect('ssh:box'), await play.connect('wsl:Ubuntu')]
  await play.publish(serverBody('logs', server()))
  const passed: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = async (input, init) => { if (typeof init?.body === 'string') passed.push(init.body); return real(input, init) }
  try {
    const done = await adds({ how: { ...EVERYWHERE, computers: ['ssh:box', 'wsl:Ubuntu'] } })
    assert.deepEqual(done.map(({ place, put }) => [place, put?.way]), [['ssh:box', 'files'], ['wsl:Ubuntu', 'files']], JSON.stringify(done))
  } finally {
    globalThis.fetch = real
  }
  for (const one of [box, wsl]) assert.deepEqual([starts(one), inClaude(one).logs.env], [[['log-search@1.0.0', KEY]], { LOG_TOKEN: KEY }])
  assert.deepEqual([starts(play.here), inClaude(play.here)], [[], {}], 'nothing of it is on this computer, for which it was not')
  assert.ok(passed.length > 0 && !passed.join().includes(KEY))
  assert.ok(!play.everythingKept().includes(KEY) && !box.read('.orca-team-sessions', 'host.log').includes(KEY) && !box.read('.orca-team-sessions', 'skills.json').includes(KEY))
})

test('只选了 SSH 的那台，点的时候它断了: it says so, and nothing starts or is written here in its place', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  await play.inTeam('logs')
  const { hostId } = (await play.worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  process.kill(Number(box.read('.orca-team-sessions', 'host.pid')), 'SIGKILL')
  await play.until(async () => !(await play.worker.request('computers.list')).find((one) => one.hostId === hostId)?.online)
  const [only, ...others] = await adds({ how: onBox })
  assert.deepEqual([others, only.place, only.put, /没连上/.test(only.text ?? '')], [[], 'ssh:box', null, true], JSON.stringify(only))
  // One that this person no longer has at all is no reason to take this computer, either.
  await play.worker.request('computers.disconnect', { hostId: hostId! })
  const [gone] = await adds({ how: onBox })
  assert.deepEqual([gone.put, /不在你连着的电脑里/.test(gone.text ?? '')], [null, true], JSON.stringify(gone))
  assert.deepEqual([starts(play.here), inClaude(play.here), play.notes().servers], [[], {}, []])
})

test('两台电脑上的版本不一样: the older ones go on until this person has seen the new command, and each computer is compared with what it has itself', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  await adds({ how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  await play.publish(serverBody('logs', server('2.0.0')))
  await play.until(async () => (await play.inTeam('logs')).here === 'update')
  const pid = Number(box.read('.orca-team-sessions', 'host.pid'))
  process.kill(pid, 'SIGKILL')
  await play.until(async () => !(await play.worker.request('computers.list')).find(({ place }) => place === 'ssh:box')?.online)
  const { id, fingerprint } = await play.inTeam('logs')
  const [only, ...others] = await play.worker.request('skills.updateServer', { id, fingerprint, values: {} })
  assert.deepEqual([others.length, only.put?.way, /那里还是旧版/.test(only.note ?? ''), inClaude(play.here).logs.args.at(-1), inClaude(box).logs.args.at(-1)], [0, 'files', true, 'log-search@2.0.0', 'log-search@1.0.0'], JSON.stringify(only))

  await play.connect('ssh:box')
  await play.publish(serverBody('logs', server('3.0.0')))
  await play.until(async () => (await play.inTeam('logs')).version === 3)
  const { on, isSame } = await play.worker.request('skills.serverChanges', { id })
  assert.deepEqual([isSame, on.map(({ before }) => before).sort()], [false, ['npx -y log-search@1.0.0', 'npx -y log-search@2.0.0']])
  assert.equal(starts(box).length, 1, 'to look starts nothing')
})

const moves = async (how: How, given: { values?: Record<string, string>; anyway?: boolean } = {}): Promise<InstalledNow[]> => {
  const { id, fingerprint } = await play.inTeam('logs')
  return play.worker.request('skills.installServer', { id, fingerprint, how, moves: true, values: { LOG_TOKEN: KEY }, ...given })
}
const inCursor = () => (JSON.parse(play.here.read('.cursor', 'mcp.json')) as { mcpServers?: Record<string, unknown> }).mcpServers ?? {}
const placesNoted = () => play.notes().servers.map(({ how: { agents, where } }) => [agents, where === 'everywhere' ? where : where.name])

test('改装法到另一台电脑，点的时候它断了: nothing went from here, where it goes on being used; and that is said', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  await adds()
  process.kill(Number(box.read('.orca-team-sessions', 'host.pid')), 'SIGKILL')
  await play.until(async () => !(await play.worker.request('computers.list')).find(({ place }) => place === 'ssh:box')?.online)
  const [only, ...others] = await moves(onBox)
  assert.deepEqual([others, only.put, /没连上/.test(only.text ?? ''), /这台电脑上原来的没有动/.test(only.note ?? '')], [[], null, true, true], JSON.stringify(only))
  assert.deepEqual([inClaude(play.here).logs.env, placesNoted()], [{ LOG_TOKEN: KEY }, [['all', 'everywhere']]])
})

test('改装法到另一台电脑，那里连不通: with a key that is wrong it is on neither the new one nor gone from here; with the right one it goes', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  await adds()
  box.programs.mood({ key: { name: 'LOG_TOKEN', is: KEY } })
  const [no] = await moves(onBox, { values: { LOG_TOKEN: 'typed-wrong-1' } })
  assert.deepEqual([no.put, no.tried?.kind, inClaude(box), Object.keys(inClaude(play.here))], [null, 'ended', {}, ['logs']])
  const [yes] = await moves(onBox)
  assert.deepEqual([yes.put?.way, yes.note, inClaude(box).logs.env, inClaude(play.here), inCursor(), play.notes().servers], ['files', undefined, { LOG_TOKEN: KEY }, {}, {}, []])
  assert.deepEqual((await play.until(async () => { const one = await play.inTeam('logs'); return one.mineOn.length === 1 ? one : null })).mineOn.length, 1)
})

test('改装法，还在这台电脑上: for other agents, and for one project alone; it is there once, and gone from where it is not to be', async () => {
  await play.publish(serverBody('logs', server()))
  await adds()
  assert.deepEqual([Object.keys(inClaude(play.here)), Object.keys(inCursor())], [['logs'], ['logs']])
  await moves({ ...EVERYWHERE, agents: ['claude'] })
  assert.deepEqual([Object.keys(inClaude(play.here)), inCursor(), placesNoted()], [['logs'], {}, [[['claude'], 'everywhere']]])
  await moves({ agents: ['claude'], where: { workspaceId: 'here', git: 'mine' }, computers: ['local'] })
  const { projects } = JSON.parse(play.here.read('.claude.json')) as { projects: Record<string, { mcpServers: Record<string, unknown> }> }
  assert.deepEqual([inClaude(play.here), Object.keys(projects[play.web].mcpServers), placesNoted()], [{}, ['logs'], [[['claude'], 'web']]])
  await play.worker.request('skills.removeServer', { id: (await play.inTeam('logs')).id })
  assert.ok(!play.here.read('.claude.json').includes('log-search') && play.notes().servers.length === 0)
})

test('改装法，新的写不进去: what is there of the same name is somebody’s own, and the one of before stays in use', async () => {
  await play.publish(serverBody('logs', server()))
  await adds({ how: { ...EVERYWHERE, agents: ['cursor'] } })
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'] }
  writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ mcpServers: { logs: own } }))
  const [only] = await moves({ ...EVERYWHERE, agents: ['claude'] })
  assert.deepEqual([only.put, /已经有一个同名的/.test(only.text ?? '')], [null, true], JSON.stringify(only))
  assert.deepEqual([inClaude(play.here).logs, Object.keys(inCursor()), placesNoted()], [own, ['logs'], [[['cursor'], 'everywhere']]])
})

test('SSH 的那台上已经有我自己的同名那个: that is said before anything is pressed, with a name that is free there; both are there then', async () => {
  const box = await play.connect('ssh:box')
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'] }
  writeFileSync(path.join(box.home, '.claude.json'), JSON.stringify({ mcpServers: { logs: own, 'logs-2': own } }))
  await play.publish(serverBody('logs', server()))
  const { id } = await play.inTeam('logs')
  assert.equal(await play.worker.request('skills.serverName', { id, how: EVERYWHERE }), null, 'on this computer there is none')
  const clash = await play.worker.request('skills.serverName', { id, how: onBox })
  assert.deepEqual([clash?.taken, clash?.free, clash?.mayReplace, /上也有一个同名的，在这里看不到它是什么/.test(clash?.why ?? '')], ['logs', 'logs-3', false, true], JSON.stringify(clash))
  const [done] = await adds({ how: onBox, as: clash!.free })
  assert.deepEqual([done.put?.way, inClaude(box).logs, inClaude(box)['logs-3'].env], ['files', own, { LOG_TOKEN: KEY }])
})

test('只给开发机上的一个项目装: it goes among the settings for that project there, and nothing of it is here', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  const [done] = await adds({ how: { agents: ['claude'], where: { workspaceId: 'there', git: 'mine' }, computers: ['ssh:box'] } })
  assert.equal(done.put?.way, 'files', JSON.stringify(done))
  const { projects } = JSON.parse(box.read('.claude.json')) as { projects: Record<string, { mcpServers: Record<string, { env: object }> }> }
  assert.deepEqual([projects[path.join(box.home, 'api')].mcpServers.logs.env, inClaude(box), inClaude(play.here)], [{ LOG_TOKEN: KEY }, {}, {}])
})

test('新版换了下载的地方: the key of before does not go along, on any computer, and is asked for again', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  const both = { ...EVERYWHERE, computers: ['local', 'ssh:box'] }
  await adds({ how: both })
  await play.publish(serverBody('logs', server('1.1.0', '--registry', 'https://packages.example.net')))
  const shared = await play.until(async () => { const one = await play.inTeam('logs'); return one.version === 2 ? one : null })
  const changes = await play.worker.request('skills.serverChanges', { id: shared.id })
  assert.deepEqual([changes.isElsewhere, changes.newKeys.map(({ name }) => name)], [true, ['LOG_TOKEN']])
  const done = await play.worker.request('skills.updateServer', { id: shared.id, fingerprint: shared.fingerprint, values: {} })
  assert.ok(done.length === 2 && done.every(({ put, text }) => put === null && /还没有填 LOG_TOKEN/.test(text ?? '')), JSON.stringify(done))
  for (const one of [play.here, box]) assert.deepEqual(starts(one), [['log-search@1.0.0', KEY]], 'the new one was not even started')
  await play.worker.request('skills.updateServer', { id: shared.id, fingerprint: shared.fingerprint, values: { LOG_TOKEN: 'typed-anew-2' } })
  for (const one of [play.here, box]) assert.deepEqual(starts(one).at(-1), ['log-search@1.1.0', 'typed-anew-2'])
})

test('换掉我自己的同名那个, and ⋯ 换回我原来的: command and key are there again, in each agent’s settings', async () => {
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'], env: { MY_TOKEN: 'only-mine-1' } }
  writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { logs: own } }))
  writeFileSync(path.join(play.here.home, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { logs: own } }))
  await play.publish(serverBody('logs', server()))
  const { id } = await play.inTeam('logs')
  const clash = await play.worker.request('skills.serverName', { id, how: EVERYWHERE })
  assert.deepEqual([clash?.taken, clash?.free, clash?.mayReplace], ['logs', 'logs-2', true])
  await adds({ replaces: true })
  assert.deepEqual(inClaude(play.here).logs.env, { LOG_TOKEN: KEY })
  assert.equal((await play.worker.request('skills.servers')).local.find(({ name }) => name === 'logs')?.hasOwn, true)
  await play.restart()
  assert.deepEqual(await play.worker.request('skills.putBackServer', { id }), { lost: null, left: [] })
  assert.deepEqual([inClaude(play.here).logs, JSON.parse(play.here.read('.cursor', 'mcp.json')).mcpServers.logs, play.notes().servers], [own, own, []])
})

test('移除: one that this person has put in its place by hand stays, and they are told', async () => {
  await play.publish(serverBody('logs', server()))
  await adds()
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'] }
  writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ mcpServers: { logs: own } }))
  const [done] = await play.worker.request('skills.removeServer', { id: (await play.inTeam('logs')).id })
  assert.deepEqual([done.text, /Claude 的配置里，那个名字下面的已经不是当初装的了，没有动/.test(done.note ?? '')], [null, true], JSON.stringify(done))
  assert.deepEqual([inClaude(play.here).logs, inCursor()], [own, {}])
})

test('移除以后，Orca 的别的账号里还有: every computer says so of its own, and none of them touches it', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  await adds({ how: { ...EVERYWHERE, agents: ['claude'], computers: ['local', 'ssh:box'] } })
  const files = [play.here, box].map(({ home }) => {
    const folder = path.join(home, '.orca', 'claude-profiles', 'b', 'home')
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, '.claude.json'), readFileSync(path.join(home, '.claude.json')))
    return path.join(folder, '.claude.json')
  })
  const was = files.map((file) => readFileSync(file, 'utf8'))
  const done = await play.worker.request('skills.removeServer', { id: (await play.inTeam('logs')).id })
  assert.deepEqual(done.map(({ place, text, accounts }) => [place, text, accounts]).toSorted(), [['local', null, ['logs']], ['ssh:box', null, ['logs']]])
  assert.ok(was.every((text) => text.includes(KEY)) && !JSON.stringify(done).includes(KEY))
  assert.deepEqual(files.map((file) => readFileSync(file, 'utf8')), was)
})

test('断电：an MCP that was half put in the place of my own is taken back when Orca is opened again', async () => {
  const own = { command: 'npx', args: ['-y', 'my-logs@3.0.0'], env: { MY_TOKEN: 'only-mine-1' } }
  const claude = path.join(play.here.home, '.claude.json')
  // As it is left right after the old entry was taken out: written down, and gone from the file.
  const aside = path.join(play.here.home, '.orca-team-sessions', 'replaced', 'mcp', 'logs-1.json')
  const file = { agent: 'claude', file: claude, format: 'json', dialect: 'json', under: ['mcpServers'] }
  writeFileSync(claude, JSON.stringify({ theme: 'dark', mcpServers: {} }))
  mkdirSync(path.join(play.here.home, '.orca-team-sessions'), { recursive: true }) // the worker may not have come to that yet
  writeFileSync(path.join(play.here.home, '.orca-team-sessions', 'unfinished.json'), JSON.stringify({ id: 'x', pid: 999_999, at: Date.now(), steps: [{ do: 'aside', at: aside }, { do: 'entry', file, name: 'logs', was: own, is: null }] }))
  await play.restart()
  await play.until(() => inClaude(play.here).logs && !play.here.has('.orca-team-sessions', 'unfinished.json'))
  assert.deepEqual([inClaude(play.here).logs, JSON.parse(play.here.read('.claude.json')).theme], [own, 'dark'])
  rmSync(claude)
})

test('移除，密钥从哪里没了: every computer says so of its own files, and none of them says what the key was', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(serverBody('logs', server()))
  await adds({ how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  const done = await play.worker.request('skills.removeServer', { id: (await play.inTeam('logs')).id })
  const gone = { from: 'files', left: [], elsewhere: [] }
  assert.deepEqual(done.map(({ place, text, keys }) => [place, text, keys]).toSorted(), [['local', null, gone], ['ssh:box', null, gone]])
  assert.ok(!JSON.stringify(done).includes(KEY))
  for (const on of [play.here, box]) assert.deepEqual(inClaude(on), {})
})
