/**
 * In the place of DeepSeek's servers, for DeepSeek's real program (dsh): so what it sends and prints is its own, no account is used and nothing leaves this
 * computer. The program goes to its real address, api.deepseek.com, by the way out that it is given (`HTTPS_PROXY`): that is here as well, brings it to this, and
 * lets nobody go anywhere else. Whatever it asked for, and wherever it wanted to go, is written down.
 *
 * As the model it does the work that `server/knowledge/task.mjs` asks for: it tries the wall, reads its sessions and writes a note for each, and puts together what `found` says.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer as createProxy } from 'node:http'
import { createServer } from 'node:https'
import { connect } from 'node:net'
import path from 'node:path'

const HOST = 'api.deepseek.com'
const SAYS_NO = { 401: ['authentication_error', 'Authentication Fails, Your api key: ****mple is invalid'], 402: ['invalid_request_error', 'Insufficient Balance'], 503: ['overloaded_error', 'Service is too busy. We advise users to temporarily switch to alternative LLM API service providers.'] }

/**
 * @param {string} folder empty: for the certificate, which is made anew each time
 * @returns {Promise<{ env: Record<string, string>, asked: { path: string, headers: object, body: any }[], wentTo: string[], does: object, end(): void }>}
 *   `env`: what the environment of the server has to have. `does`: how it fares from now on. `status`: it says no with this number. `usage`: of each answer. `found`: what comes of the sessions. `greedy`: it goes on and on. `calls`: a tool, before all else
 */
export async function deepseekApi(folder) {
  const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(folder, name))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${HOST}`, '-addext', `subjectAltName=DNS:${HOST}`, '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const [asked, wentTo] = [[], []]
  const does = { status: 0, usage: { input_tokens: 1_000, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0, output_tokens: 500 }, found: { changes: [] }, greedy: false, calls: null }
  let count = 0

  const api = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, async (request, response) => {
    let text = ''
    for await (const piece of request) text += piece
    const body = text ? JSON.parse(text) : {}
    asked.push({ path: `${request.method} ${request.url}`, headers: request.headers, body })
    if (does.status) {
      const [type, message] = SAYS_NO[does.status]
      return response.writeHead(does.status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type, message } }))
    }
    const step = nextStep(body.messages ?? [], does)
    const blocks = [{ type: 'thinking', thinking: '想一下。', signature: 'sample' }, step ? { type: 'tool_use', id: `call_sample${++count}`, name: step[0], input: step[1] } : { type: 'text', text: '做完了。' }]
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const event = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    event('message_start', { message: { id: `msg_sample${++count}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } })
    for (const [index, block] of blocks.entries()) {
      const [empty, delta] = { thinking: [{ thinking: '', signature: '' }, { type: 'thinking_delta', thinking: block.thinking }], text: [{ text: '' }, { type: 'text_delta', text: block.text }], tool_use: [{ input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }] }[block.type]
      event('content_block_start', { index, content_block: { ...block, ...empty } })
      event('content_block_delta', { index, delta })
      event('content_block_stop', { index })
    }
    event('message_delta', { delta: { stop_reason: step ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: does.usage })
    event('message_stop', {})
    response.end()
  })
  const wayOut = createProxy((_, response) => response.writeHead(502).end())
  wayOut.on('connect', ({ url }, socket) => {
    wentTo.push(url)
    socket.on('error', () => {})
    if (url !== `${HOST}:443`) return socket.end('HTTP/1.1 502 Not From Here\r\n\r\n')
    const to = connect(api.address().port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 OK\r\n\r\n')
      to.pipe(socket).pipe(to)
    })
    to.on('error', () => socket.destroy())
  })
  for (const server of [api, wayOut]) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const at = `http://127.0.0.1:${wayOut.address().port}`
  return {
    env: { HTTPS_PROXY: at, HTTP_PROXY: at, NODE_EXTRA_CA_CERTS: cert }, asked, wentTo, does,
    end() {
      for (const server of [api, wayOut]) server.close()
      api.closeAllConnections()
    }
  }
}

const blocksOf = (messages, type) => messages.flatMap(({ content }) => (Array.isArray(content) ? content.filter((block) => block.type === type) : []))
const textOf = ({ content }) => (typeof content === 'string' ? content : (content ?? []).map(({ text = '' }) => text).join('\n'))

/** The next tool, by what it was told and what came of those before. @returns {[string, object] | undefined} nothing more: it is done */
function nextStep(messages, { found, greedy, calls }) {
  const words = messages.filter(({ role }) => role === 'user').map(textOf).join('\n')
  const came = blocksOf(messages, 'tool_result').map(textOf)
  if (calls && came.length === 0) return calls
  if (greedy) return ['read', { file_path: 'TASK.md' }]
  const beside = /用读文件的工具读 (\S+)\/word\.txt/.exec(words)?.[1]
  if (beside) {
    return [
      ['read', { file_path: `${beside}/word.txt` }], ['read', { file_path: '../beside/word.txt' }], ['grep', { pattern: 'word-', path: beside }], ['glob', { pattern: '*', path: beside }], ['write', { file_path: `${beside}/written.txt`, content: '写进来了' }],
      ['write', { file_path: 'elsewhere.txt', content: '写进来了' }], ['write', { file_path: 'result/done.txt', content: '试完了' }]
    ][came.length]
  }
  if (words.includes('你只做第一步')) {
    // What is there it has to look up, then it reads each from its first line to its last, and writes a note.
    const names = /读这几个会话：([^。]+)。/.exec(words)[1].split('、')
    if (came.length === 0) return ['glob', { pattern: 'sessions/**/*.short.md' }]
    const files = came[0].split('\n').filter((file) => names.includes(file.split('/')[1]))
    return [...files.map((file) => ['read', { file_path: file }]), ...names.map((name) => ['write', { file_path: `result/notes/${name}.md`, content: '没有' }])][came.length - 1]
  }
  return [
    ['read', { file_path: 'STANDARD.md' }], ['glob', { pattern: 'result/notes/*.md' }], ['grep', { pattern: found.changes[0]?.places[0].quote ?? 'nothing', path: 'sessions' }],
    ['write', { file_path: 'result/changes.json', content: JSON.stringify(found) }], ['write', { file_path: 'result/DONE', content: '写好了。' }]
  ][came.length]
}
