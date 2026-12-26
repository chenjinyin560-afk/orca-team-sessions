/**
 * The power goes in the middle of putting a skill or an MCP server on a computer, at every single step of it; and once more
 * in the middle of taking that back, at every step of that. Each is a program of its own that is ended for good
 * (`test/cut-off.mjs`), on a home folder of its own. Whenever it was, afterwards all of it is there or nothing of it, what
 * this person had themselves is not lost, and the same can be done again.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cardOf, markOfCard } from '../mcp/card.mjs'
import { readSettings } from '../mcp/edit.mjs'
import { main, writeSkill } from '../../test/skills-play.mjs'

const [CUT, STEPS] = ['cut-off.mjs', 'skills-steps.mjs'].map((name) => fileURLToPath(new URL(`../../test/${name}`, import.meta.url)))
const EVERYWHERE = { agents: 'all', where: 'everywhere' }
/** So many of these programs at once. */
const AT_ONCE = 6
let root
let nth = 0

before(() => { root = mkdtempSync(path.join(tmpdir(), 'skills-cut-')) })
after(() => rmSync(root, { recursive: true, force: true }))

/** @param {number} [cutAt] it is ended right before it changes something for this time @returns {Promise<{ isWhole: boolean, changes: number, output: string }>} */
const step = (home, what, given = {}, cutAt = 0) => new Promise((resolve) => {
  execFile(process.execPath, ['--import', pathToFileURL(CUT).href, STEPS, what, JSON.stringify(given)], { env: { PATH: process.env.PATH, HOME: home, CUT_AT: String(cutAt) } }, (error, output, errors) => {
    resolve({ isWhole: !error, isCut: error?.signal === 'SIGKILL', changes: Number(/^changes (\d+)$/m.exec(output)?.[1] ?? 0), output: output + errors })
  })
})
const whole = async (home, what, given) => {
  const { isWhole, output, changes } = await step(home, what, given)
  assert.ok(isWhole, `${what}: ${output}`)
  return changes
}
/** The same computer once more, in another folder: what this program has noted there names that one, too. */
function another(home) {
  const copy = path.join(root, `home-${++nth}`)
  cpSync(home, copy, { recursive: true, verbatimSymlinks: true })
  for (const name of Object.keys(existsSync(path.join(copy, OWN)) ? tree(copy, OWN) : {}).filter((one) => /^[^/]+\/[^/]+\.json$/.test(one))) {
    writeFileSync(path.join(copy, name), readFileSync(path.join(copy, name), 'utf8').replaceAll(`${home}/`, `${copy}/`))
  }
  return copy
}
async function atOnce(all, work) {
  const left = [...all]
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (left.length > 0) await work(left.shift()) }))
}

/** Every file, folder and link below a folder, with what is in it. */
function tree(folder, inside = '') {
  return Object.assign({}, ...readdirSync(path.join(folder, inside)).sort().map((name) => {
    const at = path.join(inside, name)
    const info = lstatSync(path.join(folder, at))
    if (info.isSymbolicLink()) return { [at]: `→ ${readlinkSync(path.join(folder, at))}` }
    return info.isDirectory() ? { [at]: '/', ...tree(folder, at) } : { [at]: readFileSync(path.join(folder, at), 'utf8') }
  }))
}
const OWN = '.orca-team-sessions'
/** What agents and their person see on a computer: all but what this program keeps for itself, and folders with nothing in them. Of a settings file, what it says. */
function seen(home) {
  const all = Object.entries(tree(home)).filter(([name, text]) => !name.startsWith(OWN) && text !== '/')
  return Object.fromEntries(all.map(([name, text]) => [name, /\.json$/.test(name) ? readSettings(text, 'json') : /\.toml$/.test(name) ? readSettings(text, 'toml') : text]))
}
function noted(home) {
  const file = path.join(home, OWN, 'skills.json')
  const { installed = [], servers = [] } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return [...installed.map(({ name, version, puts }) => ['skill', name, version, puts.length]), ...servers.map(({ name, version, files, aside }) => ['mcp', name, version, files.length, Boolean(aside)])]
}
/** All that says how a computer stands; and that nothing is still to be done. */
const standing = (home) => ({ seen: seen(home), noted: noted(home), isOpen: existsSync(path.join(home, OWN, 'unfinished.json')) })
const keptAnywhere = (home, words) => Object.values(tree(home)).some((text) => text.includes(words))

/**
 * Does it to its end once, and then again and again, ended at each step; each of those is taken up again, and some of them
 * are ended at each step of that as well: those with the most to take back, and a few before. `keeps`: words that this person wrote, which are somewhere on the computer whatever happens.
 */
async function endedEverywhere(t, home, what, given, keeps) {
  const [undone, last] = [standing(home), another(home)]
  const steps = await whole(last, what, given)
  const done = standing(last)
  assert.notDeepEqual(done, undone)
  assert.ok(steps > 3, `${steps} steps`)
  const [counts, ended] = [{ undone: 0, done: 0 }, []]
  const settled = async (one, when) => {
    await whole(one, 'recover')
    const now = standing(one)
    const isDone = JSON.stringify(now) === JSON.stringify(done)
    assert.deepEqual(now, isDone ? done : undone, when)
    assert.ok(keptAnywhere(one, keeps), `${when}: what this person wrote is lost`)
    return isDone
  }
  await atOnce(Array.from({ length: steps }, (_, at) => at + 1), async (at) => {
    const cut = another(home)
    const { isCut, output } = await step(cut, what, given, at)
    assert.ok(isCut, `not ended at ${at}: ${output}`)
    const again = another(cut)
    const isDone = await settled(cut, `${what} ended before step ${at}`)
    counts[isDone ? 'done' : 'undone']++
    for (let second = 1; at % 11 === 0 || at > steps - 4; second++) {
      const twice = another(again)
      const { isWhole } = await step(twice, 'recover', {}, second)
      if (!isWhole) {
        assert.equal(await settled(twice, `${what} ended before step ${at}, and taking it back before step ${second}`), isDone)
        ended.push([at, second])
      }
      rmSync(twice, { recursive: true, force: true })
      if (isWhole) break
    }
    // What was taken back can be done once more, as if nothing had been.
    if (!isDone) {
      await whole(cut, what, given)
      assert.deepEqual(standing(cut), done, `${what} once more, after it was ended before step ${at}`)
    }
    for (const one of [cut, again]) rmSync(one, { recursive: true, force: true })
  })
  assert.ok(counts.undone > 0 && ended.length > 0, 'it was taken back, and that was ended as well')
  t.diagnostic(`${what}: ended at ${steps} steps, ${counts.undone} taken back, ${counts.done} done already; taking back ended ${ended.length} times`)
}

/** A computer with these agents on it, and what this person has there. */
function computer(put = () => {}) {
  const home = path.join(root, `home-${++nth}`)
  for (const folder of ['.claude', '.codex', '.cursor']) mkdirSync(path.join(home, folder), { recursive: true })
  put(home)
  return home
}

// ----- skills -----

const V1 = { 'SKILL.md': main('weekly', '团队的第一版'), 'steps/one.md': '第一步' }
const V2 = { 'SKILL.md': main('weekly', '团队的第二版'), 'steps/two.md': '第二步' }
const skill = (version) => ({ id: 's1', name: 'weekly', version })

test('安装, in the place of this person’s own of the same name', async (t) => {
  const home = computer((at) => {
    writeSkill(path.join(at, '.agents', 'skills', 'weekly'), { 'SKILL.md': main('weekly', '我自己写的'), 'notes.md': '我的笔记' })
    writeSkill(path.join(at, '.claude', 'skills', 'weekly'), { 'SKILL.md': main('weekly', 'Claude 那边我又写了一份') })
  })
  await endedEverywhere(t, home, 'install', { skill: skill(1), files: V1, how: EVERYWHERE, replaces: true }, '我自己写的')
})

test('更新, of one that this person has changed', async (t) => {
  const home = computer()
  await whole(home, 'install', { skill: skill(1), files: V1, how: EVERYWHERE })
  writeFileSync(path.join(home, '.agents', 'skills', 'weekly', 'SKILL.md'), main('weekly', '我改过的'))
  await endedEverywhere(t, home, 'update', { skill: skill(2), files: V2, replaces: true }, '我改过的')
})

test('移除, and 换回原来那份', async (t) => {
  const home = computer((at) => writeSkill(path.join(at, '.agents', 'skills', 'weekly'), { 'SKILL.md': main('weekly', '我自己写的') }))
  await whole(home, 'install', { skill: skill(1), files: V1, how: EVERYWHERE, replaces: true })
  await endedEverywhere(t, home, 'takeAway', { id: 's1' }, '我自己写的')
  await endedEverywhere(t, home, 'putBack', { name: 'weekly' }, '我自己写的')
})

// ----- MCP servers -----

const MINE = { command: 'npx', args: ['-y', 'my-own-logs@3.1.0'], env: { MY_TOKEN: 'only-i-know-this-1' } }
const { card } = cardOf({ url: 'https://logs.invalid/mcp', headers: { Authorization: 'Bearer x' } })
const [shared, newer] = [card, { ...card, url: 'https://logs.invalid/v2/mcp' }].map((one) => ({ ...one, keys: one.keys.map((key) => ({ ...key, how: '找管理员要' })) }))
/** What works is not known without a network: this person said that it is to be put there all the same. */
const server = (one, version) => ({ skill: { id: 'm1', name: 'logs', version, shared: markOfCard(one) }, card: one, name: 'logs', how: EVERYWHERE, values: { Authorization: 'typed-in-here-2' }, anyway: true })
const withOwn = () => computer((at) => {
  writeFileSync(path.join(at, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' }, logs: MINE } }, null, 2))
  writeFileSync(path.join(at, '.codex', 'config.toml'), '# 我写的注释\nmodel = "o"\n\n[mcp_servers.logs]\ncommand = "npx"\nargs = ["-y", "my-own-logs@3.1.0"]\n\n[mcp_servers.logs.env]\nMY_TOKEN = "only-i-know-this-1"\n')
  writeFileSync(path.join(at, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { logs: MINE } }))
})

test('MCP：换掉自己的同名那个, in the settings of three agents', async (t) => {
  await endedEverywhere(t, withOwn(), 'installServer', { ...server(shared, 1), replaces: true }, 'only-i-know-this-1')
})

test('MCP：换回我原来的', async (t) => {
  const home = withOwn()
  await whole(home, 'installServer', { ...server(shared, 1), replaces: true })
  await endedEverywhere(t, home, 'putServerBack', {}, 'only-i-know-this-1')
})

test('MCP：改装法, from three agents to one', async (t) => {
  const home = withOwn()
  await whole(home, 'installServer', { ...server(shared, 1), replaces: true })
  await endedEverywhere(t, home, 'installServer', { ...server(shared, 1), how: { agents: ['claude'], where: 'everywhere' }, moves: true }, 'only-i-know-this-1')
})

test('MCP：换成新版', async (t) => {
  const home = withOwn()
  await whole(home, 'installServer', { ...server(shared, 1), replaces: true })
  await endedEverywhere(t, home, 'installServer', server(newer, 2), 'only-i-know-this-1')
})
