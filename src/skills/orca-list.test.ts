/**
 * MCP servers in the list that Orca itself keeps, which hands them to all agents in it. Orca tells nobody the keys in it and
 * forgets them once something else is there. So when it goes off in the middle of putting one there, this is either taken
 * back or brought to its end, and never half of each.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, test as declare } from 'orca/testing'
import { KEY, serverBody } from '../../test/skills-play.mjs'
import { EVERYWHERE, skillsPlay, type Play, within } from './testing'

const test = (name: string, run: () => Promise<void>) => declare(name, within(run))
let play: Play
afterEach(async () => { await play.end() })

const TEAMS = { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: 'x' } }
const MINE = { command: 'npx', args: ['-y', 'my-logs@3.0.0'], env: { MY_TOKEN: 'only-mine-1' } }
const inClaude = () => (JSON.parse(play.here.read('.claude.json')) as { mcpServers?: Record<string, unknown> }).mcpServers ?? {}
/** 小李 has one of that name in Orca's list (`inOrca`), or in the settings of an agent, or in both. */
async function begin({ inOrca = false, inFile = false } = {}) {
  play = await skillsPlay({ list: inOrca ? [{ name: 'logs', ...MINE }] : [] })
  if (inFile) writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { logs: MINE } }))
  await play.publish(serverBody('logs', TEAMS))
}
const adds = async (given = {}) => {
  const { id, fingerprint } = await play.inTeam('logs')
  return play.worker.request('skills.installServer', { id, fingerprint, how: EVERYWHERE, values: { LOG_TOKEN: KEY }, ...given })
}
/** Orca goes off once it is asked for this, and is opened again. */
async function goesOffAt(method: string, when: 'before' | 'after', work: () => Promise<unknown>) {
  play.orca.breaks = { [method]: when }
  const asked = play.orca.asked.filter((one) => one === method).length
  void work().catch(() => {})
  await play.until(() => play.orca.asked.filter((one) => one === method).length > asked)
  play.orca.breaks = {}
  await play.restart()
  await play.until(() => !play.here.has('.orca-team-sessions', 'unfinished.json'))
}
const noted = () => play.notes().servers.map(({ name, way, inOrca, version, aside }) => [name, way, inOrca === play.orca.named('logs')?.id, version, Boolean(aside)])

test('加进 Orca 的列表: with its key, which the plugin keeps nowhere; and what is there is told as added', async () => {
  await begin()
  const [{ put, tried }] = await adds()
  assert.deepEqual([put?.way, tried?.kind, play.orca.keysOf('logs'), noted()], ['orca', 'works', { LOG_TOKEN: KEY }, [['logs', 'orca', true, 1, false]]])
  assert.ok(!play.everythingKept().includes(KEY))
  assert.equal((await play.inTeam('logs')).here, 'installed')
  assert.deepEqual(inClaude(), {}, 'and it is there once, and not a second time in the settings of an agent')
})

for (const [name, given] of [['one in Orca’s list', { inOrca: true }], ['one in the settings of an agent', { inFile: true }], ['both', { inOrca: true, inFile: true }]] as const) {
  test(`换掉 ${name}, and Orca goes off before it has the new one: mine is as it was, everywhere`, async () => {
    await begin(given)
    await goesOffAt('inOrca' in given ? 'mcpServers.update' : 'mcpServers.add', 'before', () => adds({ replaces: true }))
    assert.deepEqual([play.orca.keysOf('logs'), inClaude().logs, noted()], ['inOrca' in given ? MINE.env : {}, 'inFile' in given ? MINE : undefined, []])
    await adds({ replaces: true })
    assert.deepEqual([play.orca.keysOf('logs'), inClaude(), noted()], [{ LOG_TOKEN: KEY }, {}, [['logs', 'orca', true, 1, true]]], 'and the same can be done again')
  })

  test(`换掉 ${name}, and Orca goes off right after it has the new one: that counts, and 换回我原来的 is offered`, async () => {
    await begin(given)
    await goesOffAt('inOrca' in given ? 'mcpServers.update' : 'mcpServers.add', 'after', () => adds({ replaces: true }))
    assert.deepEqual([play.orca.keysOf('logs'), inClaude(), noted()], [{ LOG_TOKEN: KEY }, {}, [['logs', 'orca', true, 1, true]]])
    const own = (await play.worker.request('skills.servers')).local.find((one) => one.name === 'logs')!
    assert.deepEqual([own.hasOwn, own.state], [true, 'installed'])
    const { lost, left } = await play.worker.request('skills.putBackServer', { id: own.id! })
    // What was in Orca's list had a key that Orca told nobody: this person hears how to add it again.
    assert.deepEqual([lost?.keys, lost?.line, left], 'inOrca' in given ? [['MY_TOKEN'], 'npx -y my-logs@3.0.0', []] : [undefined, undefined, []])
    assert.deepEqual([inClaude().logs, play.orca.named('logs'), noted()], ['inFile' in given ? MINE : undefined, undefined, []])
  })
}

test('改装法: from Orca’s list to one agent alone and back; it is in one of the two, and when Orca says no, it stays where it was', async () => {
  await begin()
  await adds()
  const [one] = await adds({ moves: true, how: { ...EVERYWHERE, agents: ['claude'] } })
  assert.deepEqual([one.put?.way, play.orca.named('logs'), Object.keys(inClaude()), noted()], ['files', undefined, ['logs'], [['logs', 'files', true, 1, false]]])
  play.orca.breaks = { 'mcpServers.add': 'refuses' }
  const [no] = await adds({ moves: true })
  assert.deepEqual([no.put, play.orca.named('logs'), Object.keys(inClaude()), noted()], [null, undefined, ['logs'], [['logs', 'files', true, 1, false]]])
  play.orca.breaks = {}
  const [again] = await adds({ moves: true })
  assert.deepEqual([again.put?.way, play.orca.keysOf('logs'), inClaude(), noted()], ['orca', { LOG_TOKEN: KEY }, {}, [['logs', 'orca', true, 1, false]]])
})

test('Orca says no: all of mine is back at once, and this person reads that it did not work', async () => {
  await begin({ inFile: true })
  play.orca.breaks = { 'mcpServers.add': 'refuses' }
  const [{ put, text }] = await adds({ replaces: true })
  assert.deepEqual([put, Boolean(text), inClaude().logs, noted(), play.here.has('.orca-team-sessions', 'unfinished.json')], [null, true, MINE, [], false])
})

test('换新版, and Orca goes off on the way: before it, the one of before is noted and works; after it, the new one is', async () => {
  await begin()
  await adds()
  await play.publish(serverBody('logs', { ...TEAMS, args: ['-y', 'log-search@1.1.0'] }))
  const update = async () => {
    const { id, fingerprint } = await play.inTeam('logs')
    return play.worker.request('skills.updateServer', { id, fingerprint, values: {} })
  }
  await play.until(async () => (await play.inTeam('logs')).here === 'update')
  await goesOffAt('mcpServers.update', 'before', update)
  assert.deepEqual([play.orca.named('logs')?.config.args.at(-1), noted()], ['log-search@1.0.0', [['logs', 'orca', true, 1, false]]])
  await goesOffAt('mcpServers.update', 'after', update)
  assert.deepEqual([play.orca.named('logs')?.config.args.at(-1), play.orca.keysOf('logs'), noted()], ['log-search@1.1.0', { LOG_TOKEN: KEY }, [['logs', 'orca', true, 2, false]]])
  assert.equal((await play.inTeam('logs')).here, 'installed')
})

test('移除: it goes out of Orca’s list; one that this person made something else of stays, and that is told', async () => {
  await begin()
  await adds()
  await play.worker.request('skills.removeServer', { id: (await play.inTeam('logs')).id })
  assert.equal(play.orca.named('logs'), undefined)
  await adds()
  play.orca.named('logs')!.config.args = ['-y', 'my-own-now@1.0.0']
  const [{ note }] = await play.worker.request('skills.removeServer', { id: (await play.inTeam('logs')).id })
  assert.ok(play.orca.named('logs') && /Orca 的列表里，那个名字下面的已经不是当初装的了，没有动/.test(note ?? ''), note)
})

test('while Orca cannot say what is in its list, what was begun waits: nothing is taken back on a guess', async () => {
  await begin({ inFile: true })
  play.orca.breaks = { 'mcpServers.add': 'after' }
  void adds({ replaces: true }).catch(() => {})
  await play.until(() => play.orca.named('logs'))
  play.orca.breaks = {}
  play.orca.hasList = false
  await play.restart()
  await play.until(() => /问不到 Orca 的 MCP 列表/.test(play.logs()))
  assert.deepEqual([inClaude().logs, noted(), play.here.has('.orca-team-sessions', 'unfinished.json')], [undefined, [], true])
  play.orca.hasList = true
  await play.restart()
  // The last thing to go is what was written down to begin with.
  await play.until(() => noted().length === 1 && !play.here.has('.orca-team-sessions', 'unfinished.json'))
  assert.deepEqual(noted(), [['logs', 'orca', true, 1, true]])
})
