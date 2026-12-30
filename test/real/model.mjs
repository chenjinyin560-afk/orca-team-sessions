/**
 * In the place of Anthropic's servers, for the real Claude Code: so its files, its output and its tries are its own, no account is used
 * and nothing leaves this computer. What is asked for stands in the words: [[say]] an answer, [[work]] reads, changes a file, runs a command,
 * and answers; [[fail 401]] and the like: refused with that number, [[limit]] what an account has is used up, [[reset]] the connection breaks, [[slow 5]] an answer after so many seconds, [[ask]] a tool that needs to be allowed.
 */
import { createServer } from 'node:http'

const WORDS = { 400: ['invalid_request_error', 'prompt is too long: 208310 tokens > 200000 maximum'], 401: ['authentication_error', 'invalid x-api-key'], 403: ['permission_error', 'Your account does not have access to Claude Code'], 404: ['not_found_error', 'model: claude-nothing'], 429: ['rate_limit_error', 'This request would exceed your account’s rate limit. Please try again later.'], 500: ['api_error', 'Internal server error'], 529: ['overloaded_error', 'Overloaded'] }
/** @param {string} project where its files are */
export async function modelFor(project) {
  const asked = []
  let count = 0
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const piece of request) text += piece
    const body = text ? JSON.parse(text) : {}
    const flat = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : content ?? [])
    const messages = body.messages ?? []
    const at = messages.findLastIndex(({ role, content }) => role === 'user' && flat(content).some(({ type, text: said }) => type === 'text' && /\[\[\w/.test(said)))
    const [, what = 'say', more] = /\[\[(\w+)(?: (\w+))?\]\]/.exec(flat(messages[at]?.content).findLast(({ type, text: said }) => type === 'text' && /\[\[\w/.test(said))?.text ?? '') ?? []
    asked.push({ url: request.url, model: body.model, what, more, stream: body.stream, tools: (body.tools ?? []).map(({ name }) => name), key: request.headers['x-api-key'] ? 'x-api-key' : request.headers.authorization ? 'authorization' : 'none' })
    if (request.method !== 'POST' || !request.url.startsWith('/v1/messages')) return response.writeHead(404, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"not_found_error","message":"Not found"}}')
    if (request.url.includes('count_tokens')) return response.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1200}')
    if (what === 'fail') {
      const [type, message] = WORDS[more]
      return response.writeHead(Number(more), { 'content-type': 'application/json', 'request-id': 'req_sample' }).end(JSON.stringify({ type: 'error', error: { type, message }, request_id: 'req_sample' }))
    }
    if (what === 'reset') return request.socket.destroy()
    if (what === 'limit') {
      const at = Math.floor(Date.now() / 1000) + 3600
      return response.writeHead(429, { 'content-type': 'application/json', 'anthropic-ratelimit-unified-status': 'rejected', 'anthropic-ratelimit-unified-representative-claim': 'five_hour', 'anthropic-ratelimit-unified-reset': String(at), 'anthropic-ratelimit-unified-5h-reset': String(at), 'anthropic-ratelimit-unified-5h-status': 'rejected', 'anthropic-ratelimit-unified-5h-utilization': '1.0', 'retry-after': '3600' }).end(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'This request would exceed your account\u2019s rate limit. Please try again later.' } }))
    }
    if (what === 'slow') await new Promise((resolve) => setTimeout(resolve, Number(more) * 1000))
    const done = messages.slice(at + 1).flatMap(({ content }) => flat(content)).filter(({ type }) => type === 'tool_result').length
    const STEPS = {
      work: [['Read', { file_path: `${project}/src/a.ts` }], ['Edit', { file_path: `${project}/src/a.ts`, old_string: 'retry = 1', new_string: 'retry = 3' }], ['Bash', { command: 'cat src/a.ts && ls not-there', description: 'Look at it' }], ['TodoWrite', { todos: [{ content: '改重试次数', status: 'completed', activeForm: '正在改' }] }], ['Write', { file_path: `${project}/src/new.ts`, content: 'export const b = 2\n' }]],
      ask: [['Bash', { command: 'npm run deploy', description: 'Deploy' }]]
    }
    const has = new Set((body.tools ?? []).map(({ name }) => name))
    const step = (STEPS[what] ?? []).filter(([name]) => has.has(name))[done]
    const blocks = step ? [{ type: 'text', text: done === 0 ? '我先看一眼。' : '接着做。' }, { type: 'tool_use', id: `toolu_sample${++count}`, name: step[0], input: step[1] }] : [{ type: 'text', text: '看过了：重试次数改成 3 了。' }]
    const usage = { input_tokens: 1200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 40 }
    const message = { id: `msg_sample${++count}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage }
    if (!body.stream) return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...message, content: blocks, stop_reason: step ? 'tool_use' : 'end_turn' }))
    response.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'req_sample' })
    const event = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    event('message_start', { message })
    blocks.forEach((block, index) => {
      event('content_block_start', { index, content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} } })
      event('content_block_delta', { index, delta: block.type === 'text' ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
      event('content_block_stop', { index })
    })
    event('message_delta', { delta: { stop_reason: step ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } })
    event('message_stop', {})
    response.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, asked, end: () => { server.close(); server.closeAllConnections() } }
}
