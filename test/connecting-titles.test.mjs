/**
 * What a terminal is called while a computer is connected in it, with a real terminal, the real program and a real server:
 * that is all that the plugin hears of it. Reviews: Codex, accounts, 9 (connected was said before the login was kept) and 10
 * (it was said to have failed while somebody was asked). How the plugin reads the titles: src/own-computers/connecting.test.ts.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { connectCommand, connectScript } from '../host/connect-command.mjs'
import { ASKING, CONNECTED, DONE, FAILED, JOINING, LOADING, STAYS } from '../host/connect-titles.mjs'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'

const inTerminals = { skip: existsSync('/usr/bin/script') ? false : 'there is no `script` command here to stand in for a terminal', timeout: 60_000 }
/** What a plugin knows that is older than the server: none of the programs of now. */
const OLDER = ['0123456789abcdef0123456789abcdef']
const app = createApp({ store: new Store(':memory:'), setupCode: 'setup', log: console.error })
const homes = []
let root
let server
let ann

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-titles-'))
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  ann = new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/join', { name: '安', code: 'setup' })).token })
})
after(async () => {
  for (const home of homes) await ends(spawn(process.execPath, [path.join(home, '.orca-team-sessions', 'host', 'main.mjs'), '--stop'], { env: envOf(home), stdio: 'ignore' }))
  await app.stop()
  await rm(root, { recursive: true, force: true })
})

const ends = (child) => new Promise((resolve) => child.on('close', resolve))
const envOf = (home, more = {}) => ({ HOME: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, SHELL: '/bin/sh', ...more })
const newCode = async () => (await ann.call('POST', '/api/host-codes')).code
async function computer(name) {
  const home = path.join(root, name)
  await mkdir(path.join(home, '.claude', 'projects'), { recursive: true })
  homes.push(home)
  return home
}

/**
 * Connects that computer in a terminal, after `prepare` was done to its home folder. `typed`: what whoever sits there answers when asked.
 * @returns the titles in the order that they came, each once; how it ended, and for how long the last one stood there
 */
async function connected(name, { code, known, env, typed = '\n', prepare = () => {} } = {}) {
  const home = await computer(name)
  await prepare(home)
  const terminal = spawn('/usr/bin/script', ['-qec', connectCommand(server, code ?? await newCode(), `ssh:${name}`, known), '/dev/null'], { env: envOf(home, env) })
  let [shown, isAnswered, lastAt] = ['', false, 0]
  const titles = () => [...shown.matchAll(/\u001b\]0;([^\u0007]*)\u0007/g)].map(([, title]) => title).filter((title, nth, all) => title !== all[nth - 1])
  terminal.stdout.setEncoding('utf8').on('data', (data) => {
    const before = titles().length
    shown += data
    if (titles().length > before) lastAt = Date.now()
    if (isAnswered || !shown.includes('直接按回车就不连接：')) return
    isAnswered = true
    terminal.stdin.write(typed)
  })
  const status = await ends(terminal)
  return { home, status, titles: titles(), stood: Date.now() - lastAt }
}

test('the title says each step, and that it is connected only once the login is kept there; that stands long enough to be read', inTerminals, async () => {
  const { home, status, titles, stood } = await connected('box')
  assert.deepEqual([status, titles], [0, [LOADING, JOINING, CONNECTED]])
  assert.ok(stood > (STAYS - 0.5) * 1_000, `${stood} ms`)
  assert.ok(existsSync(path.join(home, '.orca-team-sessions', 'login.json')))
})

test('a login that cannot be kept is no connected computer, though the server had it for a moment: the title says why', inTerminals, async () => {
  // Where the login is to be written there is a folder.
  const { status, titles } = await connected('full', { prepare: (home) => mkdir(path.join(home, '.orca-team-sessions', 'login.json'), { recursive: true }) })
  assert.equal(status, 1)
  assert.deepEqual(titles.slice(0, -1), [LOADING, JOINING])
  assert.match(titles.at(-1), new RegExp(`^${FAILED}后台程序没能连上：没能写入 .*login\\.json`))
})

test('while somebody is asked, the title says that, and not that it failed: with a yes it goes on, with Enter alone it ends', inTerminals, async () => {
  const [yes, no] = [await connected('says yes', { known: OLDER, typed: 'y\n' }), await connected('says no', { known: OLDER })]
  assert.deepEqual([yes.status, yes.titles], [0, [LOADING, ASKING, JOINING, CONNECTED]])
  assert.deepEqual([no.status, no.titles], [1, [LOADING, ASKING, `${FAILED}你没有确认，这台电脑上什么都没动`]])
  assert.equal(existsSync(path.join(no.home, '.orca-team-sessions', 'host')), false)
})

test('what is wrong stands in the title as well: a code that is over, and a computer without Node', inTerminals, async () => {
  assert.deepEqual((await connected('late', { code: 'over' })).titles, [LOADING, JOINING, `${FAILED}连接码不对或已过期`])
  const bin = path.join(root, 'without node')
  await mkdir(bin)
  for (const name of ['sh', 'sleep']) await symlink(`/bin/${name}`, path.join(bin, name))
  const { titles, stood } = await connected('bare', { env: { PATH: bin } })
  assert.deepEqual(titles, [LOADING, `${FAILED}这台电脑上没有能用的 Node，请先安装 Node 22.15 或更新的版本`])
  assert.ok(stood > (STAYS - 0.5) * 1_000, `${stood} ms`)
})

for (const shell of ['/bin/sh', '/bin/bash']) {
  test(`in a WSL no terminal is needed: ${shell} reads the command from its input, and says that it is connected without waiting for anybody`, { skip: existsSync(shell) ? false : `${shell} is not installed` }, async () => {
    const home = await computer(`wsl ${path.basename(shell)}`)
    const code = await newCode()
    // `detached`: like what Orca starts in a WSL, it has no terminal of its own. With that of whoever runs the tests, an interactive shell in the background stops everything that was started with it.
    const child = spawn('/bin/sh', ['-s'], { env: envOf(home, { SHELL: shell }), detached: true })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (data) => { said += data })
    child.stdin.end(connectScript(server, code, `wsl:${path.basename(shell)}@desk`, undefined, 'orca-1'))
    assert.equal(await ends(child), 0, said)
    assert.ok(said.includes(DONE), said)
    assert.equal(/\u001b\]0;/.test(said), false, 'there is no title where there is no terminal')
    const login = JSON.parse(await readFile(path.join(home, '.orca-team-sessions', 'login.json'), 'utf8'))
    assert.deepEqual([login.place, login.orca, said.includes(code)], [`wsl:${path.basename(shell)}@desk`, 'orca-1', false])
  })
}
