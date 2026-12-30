// Takes what a real Orca answers, as it is: run at a seat of a scene (sample-orca.js), or on any computer with a made-up home.
//   node take-orca.mjs <orca program> <read|write|bot> <folder of a project>      one JSON on stdout
// "read" only looks, or asks for what does not exist. "write" makes a terminal, a chat and an MCP server, and takes them away again.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'

const [program, set, project] = process.argv.slice(2)
const all = []
const run = (name, words, { ms = 40_000 } = {}) => new Promise((resolve) => {
  const at = performance.now()
  execFile(program, words, { timeout: ms, maxBuffer: 32e6, cwd: homedir(), windowsHide: true }, (error, stdout, stderr) => {
    const one = { name, words, code: error ? error.code ?? error.signal : 0, ms: Math.round(performance.now() - at), stdout, stderr }
    all.push(one)
    let result = null
    try { result = JSON.parse(stdout) } catch { /* it is not JSON: that is what the sample shows */ }
    resolve(result)
  })
})
const folders = [process.env.ORCA_USER_DATA_PATH, path.join(homedir(), '.config', 'orca'), path.join(homedir(), '.config', 'Orca'), path.join(homedir(), 'AppData', 'Roaming', 'orca'), path.join(homedir(), 'Library', 'Application Support', 'orca')].filter(Boolean)
const noted = folders.map((folder) => path.join(folder, 'orca-runtime.json')).find((file) => existsSync(file))
/** The runtime behind the command, as src/orca-runtime.ts asks it. The key is in no sample. */
const ask = (name, method, params) => new Promise((resolve) => {
  if (!noted) return resolve(null)
  const { authToken, transports } = JSON.parse(readFileSync(noted, 'utf8'))
  const { endpoint } = transports.find(({ kind }) => kind === 'unix' || kind === 'named-pipe')
  const at = performance.now(); let text = ''
  const socket = createConnection(endpoint)
  const over = (said) => { clearTimeout(timer); socket.destroy(); all.push({ name, method, params, ms: Math.round(performance.now() - at), said }); try { resolve(JSON.parse(said.trim().split('\n').at(-1))) } catch { resolve(null) } }
  const timer = setTimeout(() => over(`${text}<no answer>`), 20_000)
  socket.setEncoding('utf8').on('error', ({ message }) => over(`<${message}>`)).on('connect', () => socket.write(`${JSON.stringify({ id: 'sample', authToken, method, params })}\n`)).on('data', (piece) => {
    text += piece
    const lines = text.split('\n').slice(0, -1).filter(Boolean)
    if (lines.some((line) => !line.includes('"_keepalive"'))) over(text)
  })
})
const [NOBODY, J] = [randomUUID(), '--json']
const tree = `path:${project}`

const { result: { terminals = [] } = {} } = await run('terminal list', ['terminal', 'list', J]) ?? {}
if (set === 'read') {
  await run('status', ['status', J])
  await run('plugin list', ['plugin', 'list', J])
  await run('plugin open, no such plugin', ['plugin', 'open', 'nobody.nothing', '--panel', 'sessions', J])
  await run('plugin disable, no such plugin', ['plugin', 'disable', 'nobody.nothing', J])
  await run('environment list', ['environment', 'list', J])
  await run('environment rm, no such one', ['environment', 'rm', '--environment', NOBODY, J])
  await run('environment add, not a code', ['environment', 'add', '--name', 'sample', '--pairing-code', 'orca://pair?code=bm90', J])
  await run('host list', ['host', 'list', J])
  await run('repo list', ['repo', 'list', J])
  await run('worktree list', ['worktree', 'list', J])
  await run('repo add, no such folder', ['repo', 'add', '--path', path.join(homedir(), 'not-there'), '--kind', 'git', J])
  await run('repo add, there already', ['repo', 'add', '--path', project, '--kind', 'git', J])
  for (const [n, { handle }] of terminals.slice(0, 3).entries()) await run(`terminal read --screen ${n + 1}`, ['terminal', 'read', '--terminal', handle, '--screen', J])
  await run('terminal read, no such one', ['terminal', 'read', '--terminal', `term_${NOBODY}`, '--screen', J])
  await run('terminal send, no such one', ['terminal', 'send', '--terminal', `term_${NOBODY}`, '--text', 'x', J])
  await run('agent installed', ['agent', 'installed', '--worktree', tree, J])
  await run('agent installed, no such worktree', ['agent', 'installed', '--worktree', 'id:nothing', J])
  for (const agent of ['claude', 'codex', 'nothing']) await run(`agent models ${agent}`, ['agent', 'models', '--agent', agent, '--worktree', tree, J])
  await run('agent show, nobody knows it', ['agent', 'show', NOBODY, J])
  await run('agent show, not an id', ['agent', 'show', 'not an id!', J])
  await run('agent show, no such chat', ['agent', 'show', `orca_session_id:${NOBODY}`, J])
  await run('agent send, no such chat', ['agent', 'send', `orca_session_id:${NOBODY}`, '--text', 'x', J])
  await run('agent read, no such chat', ['agent', 'read', `orca_session_id:${NOBODY}`, '--limit', '5', J])
  await run('agent wait, no such request', ['agent', 'wait', NOBODY, '--timeout', '1', J])
  await run('bot list', ['bot', 'list', J])
  await run('no such command', ['nothing', 'here', J])
  await run('a flag that is missing', ['terminal', 'read', J])
  for (const [method, params] of [['status.get'], ['plugins.list'], ['window.list'], ['ssh.listTargets'], ['host.wsl.listDistros'], ['mcpServers.list'], ['mcpServers.details', { id: NOBODY }], ['agentSession.createSupport', { worktree: tree, agent: 'claude' }], ['agentSession.createSupport', { worktree: tree, agent: 'gemini' }], ['agentSession.history', { sessionId: NOBODY, direction: 'tail', limit: 1 }], ['agentSession.reveal', { sessionId: NOBODY }], ['session.tabs.activate', { worktree: tree, tabId: `agent-session:${NOBODY}` }], ['nothing.here']]) await ask(method + (params?.agent ? ` ${params.agent}` : ''), method, params)
}
if (set === 'write') {
  const made = await run('terminal create', ['terminal', 'create', '--worktree', tree, '--command', 'cat', J])
  const handle = made?.result?.terminal?.handle
  if (handle) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await run('terminal send --text', ['terminal', 'send', '--terminal', handle, '--text', 'one 一', J])
    await run('terminal send, a paste', ['terminal', 'send', '--terminal', handle, '--text', '\x1b[200~two 二\x1b[201~', J])
    await run('terminal send --enter', ['terminal', 'send', '--terminal', handle, '--enter', J])
    await run('terminal read of ours', ['terminal', 'read', '--terminal', handle, '--screen', J])
    await run('terminal close', ['terminal', 'close', '--terminal', handle, '--tab', J])
    await run('terminal read, closed', ['terminal', 'read', '--terminal', handle, '--screen', J])
    await run('terminal send, closed', ['terminal', 'send', '--terminal', handle, '--text', 'x', J])
  }
  const begun = await run('agent launch chat', ['agent', 'launch', '--agent', 'claude', '--worktree', tree, '--surface', 'chat', '--prompt', '样本：看看这里', J])
  await new Promise((resolve) => setTimeout(resolve, 6000))
  const chat = /orca_session_id:([\w-]+)|"sessionId":\s*"([\w-]+)"/.exec(JSON.stringify(begun ?? ''))
  const id = chat?.[1] ?? chat?.[2]
  if (id) {
    const shown = await run('agent show, a chat', ['agent', 'show', `orca_session_id:${id}`, J])
    const history = await ask('agentSession.history, a chat', 'agentSession.history', { sessionId: id, direction: 'tail', limit: 5 })
    const own = history?.result?.providerSession?.id ?? /provider_session_id:([\w-]+)/.exec(JSON.stringify(shown ?? ''))?.[1]
    if (own) await run('agent show, the agent’s own id of a chat', ['agent', 'show', own, J])
    const sent = await run('agent send, a chat', ['agent', 'send', `orca_session_id:${id}`, '--text', '样本：再看一眼', J])
    const request = sent?.result?.receipt?.requestId
    if (request) await run('agent wait, that request', ['agent', 'wait', request, '--timeout', '20', J])
    await run('agent read, a chat', ['agent', 'read', `orca_session_id:${id}`, '--limit', '10', J])
    await run('agent send to one that is at work', ['agent', 'send', `orca_session_id:${id}`, '--text', '样本：慢慢来', J])
    await run('agent send, waits behind it', ['agent', 'send', `orca_session_id:${id}`, '--text', '样本：然后这个', J])
  }
}
if (set === 'bot') {
  // A Bot of its own, asked as src/feishu/bot/orca-bots.ts does; it is deleted again.
  const made = await ask('bots.create', 'bots.create', { name: '样本秘书', agent: 'claude', permissionMode: 'default' })
  const bot = made?.result?.bot
  await new Promise((resolve) => setTimeout(resolve, 8000))
  await run('bot list, one', ['bot', 'list', J])
  if (bot) {
    const letter = ['orchestration', 'send', '--from', 'plugin:team-sessions', '--to', `bot:${bot.id}`, '--chat', 'new', '--type', 'handoff', '--subject', '样本', '--body', '今天有什么事？', '--full', J]
    const sent = await run('orchestration send, to a Bot', letter)
    const chat = /orca_session_id:([\w-]+)/.exec(sent?.result?.message?.to_handle ?? '')?.[1]
    for (const after of chat ? [1000, 4000, 8000] : []) {
      await new Promise((resolve) => setTimeout(resolve, after))
      await run(`agent read, the chat of a Bot, ${after} ms later`, ['agent', 'read', `orca_session_id:${chat}`, '--limit', '100', J])
    }
    if (chat) {
      const more = await run('agent send, the chat of a Bot', ['agent', 'send', `orca_session_id:${chat}`, '--text', '样本：再说一遍', J])
      if (more?.result?.receipt) await run('agent wait, the chat of a Bot', ['agent', 'wait', more.result.receipt.requestId, '--timeout', '20', J])
      await run('agent read, the chat of a Bot, in the end', ['agent', 'read', `orca_session_id:${chat}`, '--limit', '100', J])
    }
    await ask('bots.update, paused', 'bots.update', { botId: bot.id, updates: { paused: true } })
    await run('bot list, one is paused', ['bot', 'list', J])
    await run('orchestration send, to a Bot that is paused', letter)
    await ask('bots.delete', 'bots.delete', { botId: bot.id, deleteFolder: true })
    await run('orchestration send, to a Bot that is gone', letter)
  }
  await run('orchestration send, no such Bot', ['orchestration', 'send', '--from', 'plugin:team-sessions', '--to', 'bot:nobody', '--chat', 'new', '--type', 'handoff', '--subject', '样本', '--body', 'x', '--full', J])
}
process.stdout.write(JSON.stringify({ taken: new Date().toISOString(), platform: process.platform, set, all }))
