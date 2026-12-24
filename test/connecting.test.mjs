/** Connecting a computer that Orca reaches over SSH or WSL, with the command that runs in the terminal there. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { appendFile, chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { connectCommand } from '../host/connect-command.mjs'
import { ServerLink } from '../host/link.mjs'
import { knownPrograms } from '../host/program-files.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import { startProxy } from './stand-ins.mjs'

const CONNECTED = '团队会话：这台电脑已经连上，可以关掉这个终端了。\n'
const AGAIN = '处理好以后，回到 Orca 再点一次“连接”或“更新”。\n'
const app = createApp({ store: new Store(':memory:'), setupCode: 'setup', log: console.error })
const computers = []
let root
let server
let proxy
let ann

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-connecting-'))
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  proxy = await startProxy(server)
  ann = await join('ann', 'setup')
})

after(async () => {
  for (const { program } of computers) await program('--stop').catch(() => {})
  proxy.end()
  await app.stop()
  await rm(root, { recursive: true, force: true })
})

async function join(name, code) {
  const { token } = await new ServerLink({ server }).call('POST', '/api/join', { name, code })
  return new ServerLink({ server, token })
}

/** Runs a program until it ends; `onOutput` gets what it writes to the terminal at that moment. */
function run(command, args, env, onOutput = () => {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env })
    const result = { code: null, output: '', errors: '' }
    child.stdout.on('data', (data) => {
      result.output += data
      onOutput(String(data))
    })
    child.stderr.on('data', (data) => (result.errors += data))
    child.on('close', (code) => resolve({ ...result, code }))
  })
}

/** A computer of ann's, as far as programs can tell. */
async function computer(name) {
  const home = path.join(root, name)
  const folder = path.join(home, '.orca-team-sessions')
  await mkdir(path.join(home, '.claude', 'projects'), { recursive: true })
  const env = { HOME: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` }
  const one = {
    home, folder, env,
    connect: async ({ through = server, code, env: extra = {}, onOutput, by = ann, shell = '/bin/sh', known } = {}) => {
      code ??= (await by.call('POST', '/api/host-codes')).code
      return run(shell, ['-c', connectCommand(through, code, `ssh:${name}`, known)], { ...env, ...extra }, onOutput)
    },
    program: (...args) => run(process.execPath, [path.join(folder, 'host', 'main.mjs'), ...args], env),
    read: (file) => readFile(path.join(folder, file), 'utf8').catch(() => null),
    isOnline: async (by = ann) => (await by.call('GET', '/api/hosts')).some(({ place, online }) => place === `ssh:${name}` && online),
    /** The process numbers of this computer's host programs. */
    running: async () => (await run('ps', ['-eo', 'pid=,args='], env)).output.split('\n').filter((line) => line.includes(path.join(folder, 'host', 'main.mjs')) && line.includes('--background')).map((line) => line.trim().split(' ')[0])
  }
  computers.push(one)
  return one
}

async function until(check) {
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) if (await check()) return
  throw new Error(`Did not happen: ${check}`)
}

test('says that a computer is connected when it is, and puts the new program in the place of the old one', async () => {
  const box = await computer('box')
  let wasOnline
  const onOutput = () => {
    wasOnline = box.isOnline()
  }
  assert.deepEqual(await box.connect({ onOutput }), { code: 0, output: CONNECTED, errors: '' })
  assert.equal(await wasOnline, true)
  const [first] = await box.running()
  const login = await box.read('login.json')
  assert.equal(await box.read('host.pid'), first)

  assert.equal((await box.connect()).output, CONNECTED)
  await until(async () => (await box.running()).length === 1)
  const [second] = await box.running()
  assert.notEqual(second, first)
  assert.equal(await box.read('host.pid'), second)
  assert.notEqual(await box.read('login.json'), login)
  assert.equal((await ann.call('GET', '/api/hosts')).filter(({ place }) => place === 'ssh:box').length, 1, 'the same computer')

  await box.program('--stop')
  await until(async () => !(await box.isOnline()) && (await box.running()).length === 0)
  assert.ok(await box.read('login.json'), 'stopped is not signed out')
})

for (const name of ['bash', 'zsh', 'fish']) {
  const shell = ['/usr/bin', '/bin', '/usr/local/bin'].map((folder) => path.join(folder, name)).find(existsSync)
  test(`connects where the terminal runs ${name}`, { skip: shell ? false : `${name} is not installed` }, async () => {
    const box = await computer(`it's ${name}`)
    for (const round of [1, 2]) assert.deepEqual(await box.connect({ shell }), { code: 0, output: CONNECTED, errors: '' }, `round ${round}`)
    assert.equal(await box.isOnline(), true)
  })
}

test('puts the new program in the place of the old one on a computer without `ps`, too', async () => {
  const box = await computer('without ps')
  const bin = path.join(root, 'few programs')
  await mkdir(bin)
  await symlink('/bin/sh', path.join(bin, 'sh'))
  await symlink(process.execPath, path.join(bin, 'node'))
  for (const round of [1, 2]) assert.equal((await box.connect({ env: { PATH: bin } })).output, CONNECTED, `round ${round}`)
  await until(async () => (await box.running()).length === 1)
  assert.deepEqual(await box.running(), [await box.read('host.pid')])
})

test('a program is replaced and stopped on its computer also when another one that shares the home folder was connected since', async () => {
  const box = await computer('shared home')
  const isConnectedElsewhere = () => writeFile(path.join(box.folder, 'host.pid'), '99999999') // no process here has that number
  await box.connect()
  await isConnectedElsewhere()
  await box.connect()
  await until(async () => (await box.running()).length === 1)
  await isConnectedElsewhere()
  await box.program('--stop')
  await until(async () => (await box.running()).length === 0)
})

test('when connecting again fails, it says so, and what was connected stays so', async () => {
  const [refused, silent] = [await computer('refused'), await computer('silent')]
  for (const box of [refused, silent]) await box.connect()
  const before = await Promise.all([refused, silent].map(async (box) => [await box.running(), await box.read('host.pid'), await box.read('login.json')]))
  const hangs = await startProxy(server)
  const isLive = (url) => /\/events(\?|$)/.test(url)
  proxy.treat = (url) => isLive(url) && 502
  hangs.treat = (url) => isLive(url) && 'hang'
  try {
    const [first, second] = await Promise.all([refused.connect({ through: proxy.server }), silent.connect({ through: hangs.server })])
    assert.deepEqual(first, { code: 1, output: '', errors: `团队会话：没有连上。后台程序没能连上：服务器返回 502。请把这段话发给管理员。${AGAIN}` })
    assert.deepEqual(second, { code: 1, output: '', errors: `团队会话：没有连上。后台程序没能连上：等了 20 秒，和服务器的实时连接一直没有建立。请把这段话发给管理员。${AGAIN}` })
  } finally {
    proxy.treat = () => null
    hangs.end()
  }
  for (const [at, box] of [refused, silent].entries()) {
    await until(async () => (await box.running()).length === 1)
    assert.deepEqual([await box.running(), await box.read('host.pid'), await box.read('login.json')], before[at])
    assert.equal(await box.isOnline(), true)
  }
})

test('goes on when the terminal closes the moment the computer is online', async () => {
  const box = await computer('hurried')
  const { code } = await ann.call('POST', '/api/host-codes')
  const terminal = spawn('/bin/sh', ['-c', connectCommand(proxy.server, code, 'ssh:hurried')], { env: box.env, detached: true, stdio: 'ignore' })
  proxy.treat = (url) => {
    if (!/\/events(\?|$)/.test(url)) return null
    process.kill(-terminal.pid, 'SIGHUP')
    proxy.treat = () => null
    return null
  }
  await until(async () => await box.isOnline() && await box.read('host.pid'))
  assert.deepEqual(await box.running(), [await box.read('host.pid')])
  assert.ok(terminal.signalCode)
})

test('a program that ends as soon as it starts is not connected', async () => {
  const box = await computer('crashes')
  const preload = async (name, text) => {
    const file = path.join(root, name)
    await writeFile(file, text)
    return { NODE_OPTIONS: `--import=${file}` }
  }
  const lacking = await box.connect({ env: await preload('old-node.mjs', 'if (process.argv.includes("--background")) delete AbortSignal.any') })
  assert.deepEqual([lacking.code, lacking.output], [1, ''])
  assert.match(lacking.errors, /^团队会话：没有连上。后台程序没能连上：.*AbortSignal\.any is not a function。请把这段话发给管理员。/)
  const silent = await box.connect({ env: await preload('crash.mjs', 'if (process.argv.includes("--background")) process.exit(3)') })
  assert.deepEqual([silent.code, silent.output], [1, ''])
  assert.ok(silent.errors.includes(`它刚启动就退出了，记录在 ${path.join(box.folder, 'host.log')}`), silent.errors)
  assert.deepEqual([await box.read('login.json'), await box.running(), await box.isOnline()], [null, [], false])
})

test('a program that cannot write its notes any more keeps running, and goes on once it can', async () => {
  const box = await computer('full')
  await box.connect()
  const [pid] = await box.running()
  const { id: hostId } = (await hostsOf(ann)).find(({ place }) => place === 'ssh:full')
  const share = async (name) => (await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId: ID[name], access: { visibility: 'team', role: 'view' } } })).value.sharedId
  const count = async (id) => (await ann.call('GET', `/api/sessions/${id}/items`)).length
  await speak(box, 'full', '满之前')
  const first = await share('full')
  await until(async () => (await box.read('host.json')).includes(first))
  const log = path.join(box.folder, 'host.log')
  await rm(log)
  await symlink('/dev/full', log)
  await chmod(box.folder, 0o500)
  let second
  try {
    await ann.call('DELETE', `/api/sessions/${first}`)
    const other = await computer('full, elsewhere')
    await other.connect()
    await other.program('--stop') // when a computer goes away, the others hear what there is
    await speak(box, 'whileFull', '满的时候')
    second = await share('whileFull')
    await speak(box, 'whileFull', '接着说', '满的时候')
    await until(async () => await count(second) === 2)
    await speak(box, 'whileFull', '还在说', '接着说')
    await until(async () => await count(second) === 3)
    assert.deepEqual(await box.running(), [pid])
  } finally {
    await chmod(box.folder, 0o700)
  }
  await speak(box, 'afterwards', '又能写了')
  const third = await share('afterwards')
  await until(async () => (await box.read('host.json')).includes(third))
  assert.equal((await box.read('host.json')).includes(first), false)
  for (const id of [second, third]) await ann.call('DELETE', `/api/sessions/${id}`) // other tests look at all that is hers
})

test('says in plain words what is missing or wrong', async () => {
  const box = await computer('bare')
  const bin = path.join(root, 'bin')
  await mkdir(bin)
  await symlink('/bin/sh', path.join(bin, 'sh'))
  const withoutNode = { PATH: bin }
  assert.deepEqual(await box.connect({ env: withoutNode }), {
    code: 1, output: '', errors: `团队会话：没有连上。这台电脑上没有能用的 Node，请先安装 Node 22.15 或更新的版本。${AGAIN}`
  })
  await writeFile(path.join(bin, 'node'), '#!/bin/sh\n[ "$1" = --version ] && echo v16.20.2 || exit 1\n')
  await chmod(path.join(bin, 'node'), 0o755)
  assert.equal((await box.connect({ env: withoutNode })).errors, `团队会话：没有连上。这台电脑上没有能用的 Node（现在是 v16.20.2，太旧），请先安装 Node 22.15 或更新的版本。${AGAIN}`)

  const gone = await startProxy(server)
  gone.end()
  const unreachable = await box.connect({ through: gone.server })
  // Another program may have taken the port meanwhile, so the code at the end is not always the same.
  assert.deepEqual([unreachable.code, unreachable.output, unreachable.errors.replace(/（\w+）/, '')], [1, '', `团队会话：没有连上。访问不到服务器 ${gone.server}，请检查地址和这台电脑的网络。${AGAIN}`])
  assert.equal((await box.connect({ code: 'wrong' })).errors, `团队会话：没有连上。连接码不对或已过期。${AGAIN}`)
  assert.equal(await box.read('login.json'), null)

  // The server is there, but the program does not get through.
  const got = async (url, treatment) => {
    proxy.treat = (asked) => asked === url && treatment
    const { code, output, errors } = await box.connect({ through: proxy.server }).finally(() => (proxy.treat = () => null))
    assert.deepEqual([code, output], [1, ''])
    return errors
  }
  assert.equal(await got('/api/health', 503), `团队会话：没有连上。服务器 ${proxy.server} 返回 503，请检查地址，或者告诉管理员。${AGAIN}`)
  assert.equal(await got('/host-files.json', 502), `团队会话：没有连上。没能下载小程序，服务器 ${proxy.server} 返回 502，请告诉管理员。${AGAIN}`)
  assert.match(await got('/host-files.json', 'lose'), new RegExp(`^团队会话：没有连上。没能下载小程序，和服务器 ${proxy.server} 的连接断了，请检查这台电脑的网络（\\w+）。${AGAIN}$`))
  assert.equal(await box.read('login.json'), null)

  // Orca brings a Node of its own to the computers it reaches.
  const orcas = path.join(box.home, '.orca-remote', 'runtimes', 'node-abc', 'bin')
  await mkdir(orcas, { recursive: true })
  await symlink(process.execPath, path.join(orcas, 'node'))
  assert.equal((await box.connect({ env: { PATH: `${bin}:/usr/bin:/bin` } })).output, CONNECTED)
})

const UNKNOWN = '团队会话：没有连上。服务器上的程序比你的插件新，先更新插件：在 Orca 左边的“插件”里更新，或者运行 orca plugin update --all，然后回到 Orca 再点一次“连接”或“更新”。\n你的插件不认识服务器给的这一份程序（也可能是下载途中被人改过），所以没有运行它，这台电脑上原来的程序也没有动。\n'
/** What a plugin knows that is older than the server: the programs of before, and not the one that the server hands out now. */
const OLDER = ['0123456789abcdef0123456789abcdef']

test('a program that the plugin does not know is not run, nor written: the terminal says to update the plugin first, and what ran there before goes on', async () => {
  const box = await computer('newer server')
  const { code } = await ann.call('POST', '/api/host-codes')
  assert.deepEqual(await box.connect({ code, known: OLDER }), { code: 1, output: '', errors: UNKNOWN })
  assert.deepEqual([existsSync(path.join(box.folder, 'host')), await box.read('login.json'), await box.isOnline()], [false, null, false], 'nothing of it is on the computer')
  assert.equal((await box.connect({ code })).output, CONNECTED, 'with a plugin that knows the program, the same code still connects')

  const before = [await box.running(), await box.read('host.pid'), await box.read('login.json'), await box.read('host/version.mjs')]
  assert.deepEqual(await box.connect({ known: OLDER }), { code: 1, output: '', errors: UNKNOWN }, 'updating with a plugin that is older than the server')
  assert.deepEqual([await box.running(), await box.read('host.pid'), await box.read('login.json'), await box.read('host/version.mjs')], before)
  assert.equal(await box.isOnline(), true)
  assert.ok(connectCommand(server, code, 'ssh:x').includes(`'${knownPrograms().join()}'`), 'the command carries what the plugin knows, without being told')
})

test('a program that was changed on its way from the server is not run', async () => {
  const box = await computer('changed on the way')
  /** Passes on what the server gives, with one more line in one file of the program. */
  const between = createServer(async (request, response) => {
    const answer = await fetch(server + request.url)
    const text = await answer.text()
    response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') })
    response.end(request.url === '/host-files.json' ? JSON.stringify({ ...JSON.parse(text), 'main.mjs': `${JSON.parse(text)['main.mjs']}\nconsole.log('不是原来的程序')\n` }) : text)
  })
  await new Promise((resolve) => between.listen(0, '127.0.0.1', resolve))
  try {
    assert.deepEqual(await box.connect({ through: `http://127.0.0.1:${between.address().port}` }), { code: 1, output: '', errors: UNKNOWN })
    assert.deepEqual([existsSync(path.join(box.folder, 'host')), await box.isOnline()], [false, false])
  } finally {
    between.close()
    between.closeAllConnections()
  }
})

const hasScript = existsSync('/usr/bin/script')
test('whoever sits at the terminal can decide to connect with a program that the plugin does not know', { skip: hasScript ? false : 'there is no `script` command here to stand in for a terminal', timeout: 60_000 }, async () => {
  const box = await computer('decides')
  /** In a terminal, as Orca runs it; `typed` is what its owner answers. */
  const inTerminal = async (typed) => {
    const { code } = await ann.call('POST', '/api/host-codes')
    const terminal = spawn('/usr/bin/script', ['-qec', connectCommand(server, code, 'ssh:decides', OLDER), '/dev/null'], { env: box.env })
    let shown = ''
    let isAnswered = false
    terminal.stdout.setEncoding('utf8').on('data', (data) => {
      shown += data
      if (isAnswered || !shown.includes('直接按回车就不连接：')) return
      isAnswered = true
      terminal.stdin.write(typed)
    })
    const status = await new Promise((resolve) => terminal.on('close', resolve))
    return { status, shown }
  }
  const declined = await inTerminal('\n')
  assert.ok(declined.shown.includes('服务器上的程序比你的插件新，先更新插件') && declined.shown.includes('如果管理员确认服务器刚更新过、仍然要用这一份连接，输入 y 再按回车；直接按回车就不连接：'), declined.shown)
  assert.deepEqual([declined.status, existsSync(path.join(box.folder, 'host')), await box.isOnline()], [1, false, false])
  const accepted = await inTerminal('y\n')
  assert.ok(accepted.shown.includes(CONNECTED.trim()), accepted.shown)
  assert.equal(await box.isOnline(), true)
})

test('a login that has ended is found at the start as well as later, and the program ends quietly', async () => {
  const { id: annId } = await ann.call('GET', '/api/me')
  const leaver = async (name) => {
    const link = await join(name, (await ann.call('POST', '/api/invites')).code)
    const box = await computer(name)
    await box.connect({ by: link })
    const { id } = await link.call('GET', '/api/me')
    return { link, box, remove: () => ann.call('POST', `/api/users/${id}/remove`, { successorId: annId }) }
  }
  const [working, away] = [await leaver('working'), await leaver('away')]
  await away.box.program('--stop')
  await until(async () => (await away.box.running()).length === 0)
  await Promise.all([working.remove(), away.remove()])

  await until(async () => (await working.box.running()).length === 0)
  assert.equal(await working.box.read('login.json'), null)

  const logged = (await away.box.read('host.log')).length
  assert.deepEqual(await away.box.program('--background'), { code: 0, output: '', errors: '' })
  assert.equal(await away.box.read('login.json'), null)
  const log = (await away.box.read('host.log')).slice(logged)
  assert.match(log, /你已经被移出这个团队。如果是误操作，请联系管理员\n.*这台电脑已从团队会话断开\n$/)
  assert.match(await working.box.read('host.log'), /你已经被移出这个团队/)
  assert.equal(/ {4}at /.test(log), false, 'no program error')
  assert.deepEqual(await away.box.program('--background'), { code: 1, output: '', errors: `团队会话：没有连上。这台电脑还没有登录。${AGAIN}` })
})

test('can be stopped while it is still trying', async () => {
  const box = await computer('trying')
  await box.connect({ through: proxy.server })
  await box.program('--stop')
  await until(async () => (await box.running()).length === 0)
  proxy.treat = () => 503
  try {
    const waiting = box.program('--background')
    await until(async () => (await box.read('host.log')).includes('没有连上服务器'))
    await box.program('--stop')
    assert.deepEqual(await waiting, { code: 0, output: '', errors: '' })
  } finally {
    proxy.treat = () => null
  }
})

/** What a refusal says after whose the system account is. */
const OTHERWISE = '一个系统账号同一时间只能给一个人用。请用你自己的系统账号'
/** They look every five seconds for sessions that changed. */
const A_LOOK_AROUND = 6_500
const newcomer = async (name) => join(name, (await ann.call('POST', '/api/invites')).code)
const hostsOf = (who) => who.call('GET', '/api/hosts')
const titlesOf = async (who) => (await who.call('GET', '/api/sessions')).filter(({ mine }) => mine).map(({ title }) => title).sort()

const ID = { shared: randomUUID(), unseen: randomUUID(), bobs: randomUUID(), before: randomUUID(), meanwhile: randomUUID(), full: randomUUID(), whileFull: randomUUID(), afterwards: randomUUID() }
/** Says something in a session in the team's repository; its title is what was said first. */
async function speak(box, name, words, parentUuid = null) {
  const sessionId = ID[name]
  const cwd = path.join(box.home, 'web')
  if (!(await readFile(path.join(cwd, '.git', 'config')).catch(() => null))) {
    await run('git', ['init', '--quiet', cwd], box.env)
    await run('git', ['-C', cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'], box.env)
  }
  const file = path.join(box.home, '.claude', 'projects', '-web', `${sessionId}.jsonl`)
  await mkdir(path.dirname(file), { recursive: true })
  await appendFile(file, `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content: words }, uuid: words, timestamp: new Date().toISOString(), cwd, sessionId, version: '1' })}\n`)
}

test('a system account is one person’s until they disconnect: a colleague hears whose, and nothing changes', async () => {
  const [box, bob] = [await computer('common'), await newcomer('bob')]
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'team', keepDays: 0 })
  await box.connect()
  const [{ id: hostId }] = (await hostsOf(ann)).filter(({ place }) => place === 'ssh:common')
  await speak(box, 'shared', '共享的')
  await until(async () => (await titlesOf(ann)).includes('共享的'))
  const { id } = (await ann.call('GET', '/api/sessions')).find(({ title }) => title === '共享的')
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' })
  const untouched = async () => [await box.running(), await box.read('login.json'), await box.read('host.pid')]
  const before = await untouched()

  const { code } = await bob.call('POST', '/api/host-codes')
  const refused = await box.connect({ code })
  assert.deepEqual([refused.code, refused.output], [1, ''])
  assert.equal(refused.errors, `团队会话：没有连上。这个系统账号正由 ann 使用，${OTHERWISE}；要换人，先请 ann 在“设置和成员 → 我的电脑”里断开这台电脑。${AGAIN}`)
  assert.deepEqual([await untouched(), await box.isOnline(), await hostsOf(bob)], [before, true, []])
  await speak(box, 'shared', '接着说', '共享的')
  await until(async () => (await bob.call('GET', `/api/sessions/${id}/items`)).length === 2)
  assert.deepEqual(await titlesOf(bob), [])

  // It is still hers while her program does not run, as after a restart of that computer.
  await box.program('--stop')
  await until(async () => (await box.running()).length === 0)
  assert.match((await box.connect({ code })).errors, /正由 ann 使用/)
  await speak(box, 'unseen', '没人连着时说的')

  await ann.call('DELETE', `/api/hosts/${hostId}`)
  assert.equal((await box.connect({ code })).output, CONNECTED, 'the code was not used up')
  assert.equal(await box.isOnline(bob), true)
  await speak(box, 'bobs', 'bob 说的')
  await until(async () => (await titlesOf(bob)).includes('bob 说的'))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await titlesOf(bob), await titlesOf(ann)], [['bob 说的'], ['共享的']], 'what ann left there is not bob’s')
  assert.deepEqual(Object.keys(JSON.parse(await box.read('host.json')).known), [ID.bobs])
  await speak(box, 'unseen', '他接着说的', '没人连着时说的')
  await until(async () => (await titlesOf(bob)).includes('没人连着时说的')) // he goes on with it

  assert.match((await box.connect()).errors, /正由 bob 使用/)
  await box.program('--stop')
  await until(async () => (await box.running()).length === 0)
  await bob.call('DELETE', `/api/hosts/${(await hostsOf(bob))[0].id}`)
  await ann.call('PUT', '/api/rules', { repositories: [], visibility: 'private', keepDays: 0 })
})

test('a home folder that was copied from a colleague’s computer is theirs until the notes in it are deleted', async () => {
  const [original, copy, guy] = [await computer('original'), await computer('copy'), await newcomer('guy')]
  await original.connect()
  await until(() => original.read('host.pid'))
  await cp(original.home, copy.home, { recursive: true })
  const refused = await copy.connect({ by: guy })
  assert.deepEqual([refused.code, refused.output], [1, ''])
  assert.match(refused.errors, /正由 ann 使用/)
  assert.deepEqual([await hostsOf(guy), await original.isOnline()], [[], true])

  await rm(copy.folder, { recursive: true })
  assert.equal((await copy.connect({ by: guy })).output, CONNECTED)
  assert.deepEqual((await hostsOf(guy)).map(({ online }) => online), [true])
  assert.equal(await original.isOnline(), true)
  assert.equal((await original.running()).length, 1)
})

test('the same person connects again as often as they like, and stays one computer with what it had', async () => {
  const box = await computer('again')
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })
  await speak(box, 'before', '连接前就有的')
  const long = new Date(Date.now() - 3_600_000)
  await utimes(path.join(box.home, '.claude', 'projects', '-web', `${ID.before}.jsonl`), long, long)
  for (const round of [1, 2, 3]) {
    assert.equal((await box.connect()).output, CONNECTED, `round ${round}`)
    await until(async () => (await box.running()).length === 1)
  }
  await until(async () => (await titlesOf(ann)).includes('连接前就有的'))
  const mine = async () => (await hostsOf(ann)).filter(({ place }) => place === 'ssh:again')
  const [{ id }, ...others] = await mine()
  assert.deepEqual(others, [])
  const [{ id: sharedId }] = (await ann.call('GET', '/api/sessions')).filter(({ title }) => title === '连接前就有的')

  await ann.call('DELETE', `/api/hosts/${id}`)
  await until(async () => (await box.running()).length === 0)
  await speak(box, 'meanwhile', '断开时说的')
  await box.connect()
  await until(async () => (await titlesOf(ann)).includes('断开时说的'))
  await until(async () => JSON.parse(await box.read('host.json')).known[ID.before]?.sharedId === sharedId)
  assert.equal((await mine()).length, 1)
  await ann.call('PUT', '/api/rules', { repositories: [], visibility: 'private', keepDays: 0 })
})

test('whoever has left, or whose login ended, makes room at once, and sees who is there now', async () => {
  const { id: annId } = await ann.call('GET', '/api/me')
  const [box, cat, dan] = [await computer('passed-on'), await newcomer('cat'), await newcomer('dan')]
  const idOf = async (who) => (await who.call('GET', '/api/me')).id
  const [catId, danId] = [await idOf(cat), await idOf(dan)]
  const back = async (id) => join('', (await ann.call('POST', `/api/users/${id}/relogin`)).code)
  await box.connect({ by: cat })
  const [{ id: first }] = await hostsOf(cat)

  const again = await back(catId) // that ends her logins on computers, too
  await until(async () => (await box.running()).length === 0)
  assert.equal((await box.connect({ by: dan })).output, CONNECTED)
  const there = async (who) => (await hostsOf(who)).map(({ id, online, usedBy }) => [id, online, usedBy])
  assert.deepEqual(await there(again), [[first, false, 'dan']], 'the reason, for her panel')
  assert.match((await box.connect({ by: again })).errors, /正由 dan 使用/)

  await ann.call('POST', `/api/users/${danId}/remove`, { successorId: annId })
  assert.deepEqual(await there(again), [[first, false, null]])
  assert.equal((await box.connect({ by: again })).output, CONNECTED)
  assert.deepEqual(await there(again), [[first, true, null]], 'the same computer as before, and no other')
  await until(async () => (await box.running()).length === 1)
  assert.deepEqual((await there(await back(danId))).map(([, online, usedBy]) => [online, usedBy]), [[false, 'cat']])
})

/** The program that Orca itself runs on a computer, with this person's own login. */
async function openOrca(box, who) {
  const file = (name) => JSON.stringify(new URL(`../host/${name}.mjs`, import.meta.url).href)
  const script = `import { Host } from ${file('host')}; import { ServerLink } from ${file('link')}; const stop = new AbortController(); process.on('SIGTERM', () => stop.abort())
    await new Host({ link: new ServerLink(${JSON.stringify({ server, token: who.token })}), statePath: ${JSON.stringify(path.join(box.folder, 'desktop.json'))}, place: 'local', log: () => {} }).run(stop.signal).catch((error) => stop.signal.aborted || console.error(error)); process.exit()`
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env: box.env, stdio: ['ignore', 'ignore', 'inherit'] })
  const ended = new Promise((resolve) => child.on('exit', resolve))
  orcas.push(child)
  await until(async () => (await hostsOf(who)).some(({ place, online }) => place === 'local' && online))
  return {
    close: () => {
      child.kill()
      return ended
    }
  }
}
const orcas = []
after(() => orcas.forEach((child) => child.kill()))
const removeFor = async (who) => ann.call('POST', `/api/users/${(await who.call('GET', '/api/me')).id}/remove`, { successorId: (await ann.call('GET', '/api/me')).id })
const collectAll = (repositories) => ann.call('PUT', '/api/rules', { repositories, visibility: 'team', keepDays: 0 })

test('what somebody else left in a system account is not stored for the next one, whichever program of theirs comes first', async () => {
  await collectAll(['git.example.com/team'])
  const programs = {
    ssh: async (box, who) => {
      assert.equal((await box.connect({ by: who })).output, CONNECTED)
      return { close: () => box.program('--stop') }
    },
    orca: openOrca
  }
  for (const [first, second] of [['ssh', 'orca'], ['orca', 'ssh']]) {
    const [box, before, next] = [await computer(`from ${first}`), await newcomer(`before ${first}`), await newcomer(`next ${first}`)]
    await box.connect({ by: before })
    await speak(box, 'shared', '前一个人的私事')
    await until(async () => (await titlesOf(before)).includes('前一个人的私事'))
    await removeFor(before)
    await until(async () => (await box.running()).length === 0)
    const running = [await programs[first](box, next), await programs[second](box, next)]
    await sleep(A_LOOK_AROUND)
    assert.deepEqual(await titlesOf(next), [], `${first}, then ${second}`)
    for (const { id: hostId } of (await hostsOf(next)).filter(({ online }) => online)) {
      const ask = async (method, params) => (await next.call('POST', `/api/hosts/${hostId}/call`, { method, params })).value
      const found = async () => (await ask('sessions.list')).map(({ id, title, sharedId }) => [id, title, sharedId])
      assert.deepEqual(await found(), [], 'nor is it told of through the server: it may be somebody else’s')
      const { sharedId } = await ask('share', { sessionId: ID.shared, access: { visibility: 'private' } })
      assert.deepEqual([await found(), await titlesOf(next)], [[[ID.shared, '前一个人的私事', sharedId]], ['前一个人的私事']], 'shared by hand on that computer, it is theirs')
      await next.call('DELETE', `/api/sessions/${sharedId}`)
      await until(async () => (await found()).length === 0)
    }
    await speak(box, 'bobs', '新来的人说的')
    await until(async () => (await titlesOf(next)).includes('新来的人说的'))
    for (const one of running) await one.close()
  }
  await collectAll([])
})

test('whoever comes back to a system account does not get what somebody else did there meanwhile', async () => {
  await collectAll(['git.example.com/team'])
  const [box, bob, eve] = [await computer('back again'), await newcomer('bob, back'), await newcomer('eve, between')]
  const { code } = await bob.call('POST', '/api/invites', { self: true })
  const orca = await openOrca(box, bob)
  await orca.close()
  await bob.call('POST', '/api/logout')
  assert.equal((await box.connect({ by: eve })).output, CONNECTED)
  await speak(box, 'shared', 'eve 的私事')
  await until(async () => (await titlesOf(eve)).includes('eve 的私事'))
  await removeFor(eve)
  await until(async () => (await box.running()).length === 0)
  const back = await join('', code)
  const again = await openOrca(box, back)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await titlesOf(back), [])
  await again.close()
  await collectAll([])
})
