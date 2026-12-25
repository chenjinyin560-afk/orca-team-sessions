/**
 * Takes what the real Codex says and writes, with the options that this plugin gives it: codex.json and codex-session.jsonl beside this
 * file. To be run anew for each version that is supported; what the stand-ins say is held against it (like.mjs).
 *
 *   node test/real/take-codex.mjs [the program]        a few minutes, on Linux with bubblewrap
 *
 * It runs in a home that is thrown away: the real one is covered, so that nothing of it can be read or written. No account is used, and
 * nothing leaves this computer: the model is made up here, and where a way out is asked for, there is no network at all.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { onlyAnswers } from '../../host/feishu/codex-reach.mjs'

const program = realpathSync(process.argv[2] ?? path.join(homedir(), '.local/bin/codex'))
const root = mkdtempSync(path.join(homedir(), '.cache/real-codex.'))
const [home, project, codexHome, there] = ['home', 'shop', 'home/.codex', 'program'].map((name) => path.join(root, name))
for (const folder of [codexHome, path.join(project, 'src'), there]) mkdirSync(folder, { recursive: true })
writeFileSync(path.join(project, 'src/a.ts'), 'export const retry = 1\n')
for (const words of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=xiaoli', '-c', 'user.email=xiaoli@example.com', 'commit', '-qm', 'first']]) execFileSync('git', ['-C', project, ...words])

const KEY = `sk-EXAMPLE${'0'.repeat(40)}` // not one of anybody's
const since = (at) => Math.round(performance.now() - at)

// ----- in the place of OpenAI's servers -----

const NO = {
  400: ['invalid_request_error', 'context_length_exceeded', 'Your input exceeds the context window of this model. Please adjust your input and try again.'], 401: ['invalid_request_error', 'invalid_api_key', 'Incorrect API key provided: sk-EXAMP***0000.'],
  403: ['invalid_request_error', 'unsupported_country_region_territory', 'Country, region, or territory not supported'], 404: ['invalid_request_error', 'model_not_found', 'The model `gpt-nothing` does not exist or you do not have access to it.'],
  429: ['requests', 'rate_limit_exceeded', 'Rate limit reached for requests'], 500: ['server_error', null, 'The server had an error while processing your request. Sorry about that!'], 503: ['server_error', 'server_is_overloaded', 'The engine is currently overloaded, please try again later'],
  quota: ['insufficient_quota', 'insufficient_quota', 'You exceeded your current quota, please check your plan and billing details.']
}
const asked = []
let [count, droppedUntil] = [0, 0]
const server = createServer(async (request, response) => {
  const pieces = []
  for await (const piece of request) pieces.push(piece)
  let body = {}
  try { body = JSON.parse(Buffer.concat(pieces).toString('utf8')) } catch { /* packed, or nothing */ }
  const input = Array.isArray(body.input) ? body.input : []
  const wordsIn = ({ role, content }) => (role === 'user' ? [content].flat().map((one) => (typeof one === 'string' ? one : one?.text ?? '')).join('\n') : '')
  const at = input.findLastIndex((one) => /\[\[\w/.test(wordsIn(one)))
  const [, what = 'say', more] = /\[\[(\w+)(?: (\w+))?\]\]/.exec(at < 0 ? '' : wordsIn(input[at])) ?? []
  // What it lets its model call stands in the first piece of the conversation, a list for each part of it.
  const tools = input.filter(({ type }) => type === 'additional_tools').flatMap((one) => one.tools).flatMap((one) => one.tools ?? [one]).map(({ name }) => name)
  asked.push({ method: request.method, url: request.url, encoding: request.headers['content-encoding'], what, more, tools, model: body.model })
  // It tries a WebSocket first; told that there is none, it goes on with plain requests.
  if (request.method === 'GET' && request.url.endsWith('/responses')) return response.writeHead(426).end()
  if (request.url.endsWith('/responses') && !request.headers.authorization) return response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"message":"Missing bearer or basic authentication in header","type":"invalid_request_error","param":null,"code":null}}')
  if (request.method !== 'POST' || !request.url.endsWith('/responses')) return response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":{"message":"Not found","type":"invalid_request_error","code":null}}')
  if (what === 'fail') {
    const [type, code, message] = NO[more]
    return response.writeHead(more === 'quota' ? 429 : Number(more), { 'content-type': 'application/json', 'x-request-id': 'req_sample' }).end(JSON.stringify({ error: { message, type, param: null, code } }))
  }
  if (what === 'reset') return request.socket.destroy()
  // For a few seconds nobody gets through, and then it goes on.
  if (what === 'drops' && Date.now() < (droppedUntil ||= Date.now() + 5_000)) return request.socket.destroy()
  if (what === 'slow') await new Promise((resolve) => setTimeout(resolve, Number(more) * 1000))
  const done = input.slice(at + 1).filter(({ type }) => /_output$/.test(type)).length
  asked.at(-1).done = done
  const inCode = (code) => ({ type: 'custom_tool_call', name: 'exec', input: code })
  const runs = (command) => inCode(`const { output } = await tools.exec_command({ cmd: ${JSON.stringify(command)} })\ntext(output)`)
  const patch = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-export const retry = 1\n+export const retry = 3\n*** Add File: src/new.ts\n+export const b = 2\n*** End Patch\n'
  const works = [runs('cat src/a.ts'), inCode(`text(await tools.apply_patch(${JSON.stringify(patch)}))`), runs('ls not-there'), runs('mkdir -p result && echo done > result/a.md')]
  const STEPS = { work: works, lists: [inCode('text(JSON.stringify(await tools.list_mcp_resources({})))')] }
  const steps = tools.includes('exec') ? STEPS[what] ?? [] : []
  const step = steps[done]
  const items = [
    { type: 'reasoning', id: `rs_${++count}`, summary: [{ type: 'summary_text', text: '**想一想**' }], encrypted_content: 'c2FtcGxl' },
    step ? { ...step, id: `fc_${++count}`, call_id: `call_sample${count}`, status: 'completed' }
      : { type: 'message', id: `msg_${++count}`, role: 'assistant', status: 'completed', phase: 'final_answer', content: [{ type: 'output_text', text: '看过了：重试次数改成 3 了。', annotations: [] }] }
  ]
  response.writeHead(200, { 'content-type': 'text/event-stream', 'x-request-id': 'req_sample' })
  let sequence = 0
  const event = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence++, ...data })}\n\n`)
  const whole = { id: `resp_${++count}`, object: 'response', created_at: Math.floor(Date.now() / 1000), model: body.model, status: 'in_progress', output: [] }
  event('response.created', { response: whole })
  items.forEach((item, index) => {
    event('response.output_item.added', { output_index: index, item: item.type === 'message' ? { ...item, status: 'in_progress', content: [] } : item })
    if (item.type === 'message') event('response.output_text.delta', { item_id: item.id, output_index: index, content_index: 0, delta: item.content[0].text })
    event('response.output_item.done', { output_index: index, item })
  })
  event('response.completed', { response: { ...whole, status: 'completed', output: items, usage: { input_tokens: 1200, input_tokens_details: { cached_tokens: 400 }, output_tokens: 40, output_tokens_details: { reasoning_tokens: 10 }, total_tokens: 1240 } } })
  response.end()
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = `http://127.0.0.1:${server.address().port}/v1`

// ----- the real one -----

const inside = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', homedir(), '--bind', root, root, '--ro-bind', path.dirname(path.dirname(program)), there, '--unshare-pid', '--die-with-parent', '--chdir', project]
const ENV = { HOME: home, CODEX_HOME: codexHome, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TERM: 'xterm-256color', TZ: 'Asia/Shanghai', CODEX_API_KEY: KEY }
const OURS = ['-c', `openai_base_url="${address}"`]

/** @returns what it wrote, line by line with the moment, and how it ended */
const run = (name, args, words, { env = {}, limit = 260_000, isOffline = false } = {}) => new Promise((resolve) => {
  const at = performance.now()
  const child = spawn('bwrap', [...(isOffline ? ['--unshare-net'] : []), ...inside, path.join(there, 'bin/codex'), ...args], { env: { ...ENV, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
  const lines = []
  let [rest, beside] = ['', '']
  child.stdout.setEncoding('utf8').on('data', (piece) => {
    const all = `${rest}${piece}`.split('\n')
    rest = all.pop()
    for (const line of all) lines.push({ ms: since(at), line })
  })
  child.stderr.setEncoding('utf8').on('data', (piece) => { beside += piece })
  const timer = setTimeout(() => child.kill('SIGKILL'), limit)
  child.on('close', (code, signal) => {
    clearTimeout(timer)
    if (rest) lines.push({ ms: since(at), line: rest })
    console.log(`${name}: ${code ?? signal}, ${lines.length} lines, ${since(at)} ms`)
    resolve({ name, code: code ?? signal, ms: since(at), beside, lines })
  })
  child.stdin.on('error', () => {})
  child.stdin.end(words)
})

const version = (await run('version', ['--version'], '')).lines[0].line.split(' ').at(-1)
const features = (await run('features', ['features', 'list'], '')).lines.map(({ line }) => line)
// A session of its own, with everything that a conversation has.
const works = await run('works', ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'danger-full-access', '-c', 'model_reasoning_effort="high"', ...OURS, '-'], '把重试次数改成 3 [[work]]')
const parsed = (line) => {
  try { return JSON.parse(line) } catch { return line }
}
const id = parsed(works.lines[0]?.line)?.thread_id
await run('goes on', ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'danger-full-access', ...OURS, 'resume', id, '-'], '再看一下 [[say]]')
for (const what of ['fail 503', 'fail quota']) await run(`is refused, ${what}`, ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'danger-full-access', ...OURS, 'resume', id, '-'], `在吗 [[${what}]]`)
const sessions = path.join(codexHome, 'sessions')
const file = path.join(sessions, readdirSync(sessions, { recursive: true }).map(String).find((one) => one.endsWith('.jsonl')))
/** As host/feishu/read-only.mjs starts it, with what host/feishu/codex-reach.mjs says; only where its model is, stands there besides. */
const lineFor = (_, args, env) => ['bwrap', [...inside, path.join(there, 'bin/codex'), ...args], { env: { ...ENV, ...env } }]
const COPY = (thread = id, more = OURS) => ['exec', '--json', '--skip-git-repo-check', ...only, ...more, '-c', 'model_reasoning_effort=low', '--cd', project, 'fork', thread, '-']
const only = await onlyAnswers(program, path.join(root, 'kept'), lineFor)
const runs = await Promise.all([
  run('copy answers', COPY(), '现在重试几次 [[work]]'),
  run('copy, looks for what is connected', COPY(), '有什么能查的 [[lists]]'),
  run('copy, slow', COPY(), '现在重试几次 [[slow 8]]'),
  run('copy, no such session', COPY('11111111-2222-7333-8444-555555555555'), '在吗 [[say]]'),
  run('copy, an option it does not know', ['exec', '--no-such-option', ...COPY().slice(1)], '在吗 [[say]]'),
  run('copy, not signed in', COPY(), '在吗 [[say]]', { env: { CODEX_API_KEY: undefined } }),
  run('copy, all is used up', COPY(), '在吗 [[fail quota]]'),
  run('copy, its gateway is not on', COPY(id, ['-c', 'openai_base_url="http://127.0.0.1:7899/v1"']), '在吗 [[say]]', { isOffline: true }),
  // Nothing comes back, not even a no: so it is with a port where nobody listens in WSL, where the network is that of Windows. Take it there.
  run('copy, its gateway does not answer', COPY(id, ['-c', 'openai_base_url="http://127.0.0.1:7899/v1"']), '在吗 [[say]]'),
  // Its own server, from a place without a way there: in a network of its own, in which there is nothing.
  run('copy, the proxy is not on', COPY(id, []), '在吗 [[say]]', { env: { HTTPS_PROXY: 'http://127.0.0.1:7890' }, isOffline: true }),
  run('copy, no network', COPY(id, []), '在吗 [[say]]', { isOffline: true }),
  run('copy, the connection breaks', COPY(), '在吗 [[reset]]'),
  ...[400, 401, 403, 404, 429, 500, 503].map((code) => run(`copy, refused with ${code}`, COPY(), `在吗 [[fail ${code}]]`)),
  run('works, and is cut off for a while', ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'danger-full-access', ...OURS, '-'], '读一遍 [[drops]]')
])
server.close()
server.closeAllConnections()

// ----- what is kept of it -----

/** What is long is nobody's concern here: instructions of the program, and lists of all its tools. */
const MOST = 400
const short = (value) => {
  if (typeof value === 'string') return value.length > MOST ? `${value.slice(0, 80)}…` : value
  if (Array.isArray(value)) return value.map(short)
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, short(one)])) : value
}
const madeUp = (text) => text.replaceAll(root, '/home/xiaoli/sample').replaceAll(homedir(), '/home/xiaoli').replaceAll(address, 'https://api.openai.com/v1').replaceAll(KEY, 'sk-EXAMPLE…')
const here = path.dirname(fileURLToPath(import.meta.url))
const all = [works, ...runs].map(({ lines, beside, ...one }) => ({ ...one, beside: beside.slice(-2_000), lines: lines.map(({ ms, line }) => ({ ms, said: short(parsed(line)) })) }))
writeFileSync(path.join(here, 'codex.json'), `${madeUp(JSON.stringify({ from: `Codex ${version}`, taken: new Date().toISOString().slice(0, 10), features, runs: all }, null, 1))}\n`)
writeFileSync(path.join(here, 'codex-session.jsonl'), `${madeUp(readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.stringify(short(JSON.parse(line)))).join('\n'))}\n`)
rmSync(root, { recursive: true, force: true })
process.exit(0)
