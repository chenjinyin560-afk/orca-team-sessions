/** Sessions of the agents that write one line after the other, as the samples in agent-sessions.mjs. */
import path from 'node:path'
import { add, clock, endOf, iso, never, put, signIn } from './agent-sample.mjs'

/** Of an agent that writes as Pi does: a chat is a tree, and each line says after which one it comes. `folder`: where its sessions are. */
const likePi = (kind, folder, account, secret) => ({
  isNoted: true,
  hasSteps: true,
  hasResults: true,
  model: 'kimi-k3',
  begin({ home, cwd }) {
    const [now, id] = [clock(), 'e1b2c3d4-0000-4000-8000-000000000001']
    const file = path.join(home, ...folder, `2026-12-24T03-00-00-000Z_${id}.jsonl`)
    let last = null
    let count = 0
    let thinking = []
    const line = (record) => {
      const name = `n${++count}`
      add(file, { id: name, parentId: last, timestamp: iso(now()), ...record })
      last = name
      return name
    }
    const says = (message) => line({ type: 'message', message })
    add(file, { type: 'session', version: 3, id, timestamp: iso(now()), cwd })
    line({ type: 'model_change', provider: 'moonshot', modelId: 'kimi-k3' })
    line({ type: 'custom_message', customType: 'extension', content: never('of-an-extension'), display: false })
    return {
      id: `${kind}:${id}`,
      person: (text) => says({ role: 'user', content: [{ type: 'text', text }], timestamp: now() }),
      thinks: (text) => { thinking = [{ type: 'thinking', thinking: text, thinkingSignature: never('account-signature') }] },
      agent: (text) => {
        says({ role: 'assistant', content: [...thinking, { type: 'text', text }], provider: 'moonshot', model: 'kimi-k3', usage: { input: 1, output: 1 }, stopReason: 'stop' })
        thinking = []
      },
      step: (name, input, output, failed = false) => {
        says({ role: 'assistant', content: [{ type: 'thinking', thinking: never('thinking-of-a-step') }, { type: 'toolCall', id: `call${count}`, name, arguments: input }], model: 'kimi-k3', stopReason: 'toolUse' })
        says({ role: 'toolResult', toolCallId: `call${count - 1}`, toolName: name, content: [{ type: 'text', text: output }], isError: failed })
      },
      /** Somebody goes back to a line, and goes on from there. */
      backTo: (name) => { last = name },
      mark: () => {
        const at = last
        return () => { last = at }
      }
    }
  },
  signIn: ({ home }) => signIn(path.join(home, ...account), secret)
})

export const LINES = {
  copilot: {
    hasSteps: true,
    hasResults: true,
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'e1b2c3d4-0000-4000-8000-000000000002']
      const file = path.join(home, '.copilot', 'session-state', id, 'events.jsonl')
      let count = 0
      const line = (type, data) => add(file, { type, id: `e${++count}`, timestamp: iso(now()), data })
      line('session.start', { sessionId: id, version: 1, startTime: iso(now()), context: { cwd, branch: 'main' } })
      line('system.message', { content: never('system-prompt') })
      return {
        id: `copilot:${id}`,
        person: (text) => {
          line('user.message', { content: text, transformedContent: `<current_datetime>${never('system-context')}</current_datetime>\n${text}` })
          line('user.message', { content: '', source: 'memory', transformedContent: never('system-memory') })
          line('user.message', { content: `<skill-context name="review">\n${never('of-a-skill')}\n</skill-context>`, source: 'skill-review' })
        },
        thinks: (text) => line('assistant.reasoning', { content: text }),
        agent: (text) => line('assistant.message', { content: text, reasoningText: never('thinking'), toolRequests: [] }),
        step: (name, input, output, failed = false) => {
          const toolCallId = `call${count}`
          line('assistant.message', { content: '', toolRequests: [{ toolCallId, name, arguments: input }] })
          line('tool.execution_start', { toolCallId, toolName: name, arguments: input })
          line('tool.execution_complete', { toolCallId, success: !failed, ...(failed ? { error: { message: output } } : { result: { content: output } }) })
        },
        mark: () => endOf(file)
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.copilot', 'config.json'), 'Rt7-Qx81-Lm44-Zp90-Vv31')
  },
  pi: likePi('pi', ['.pi', 'agent', 'sessions', '--home-shop--'], ['.pi', 'agent', 'auth.json'], 'Rt7-Qx81-Lm44-Zp90-Vv32'),
  omp: { ...likePi('omp', ['.omp', 'agent', 'sessions', '-code-shop'], ['.omp', 'agent', 'models.yml'], 'Rt7-Qx81-Lm44-Zp90-Vv33') },
  'prime-agent': likePi('prime-agent', ['.prime', 'agent', 'sessions', '--home-shop--'], ['.prime', 'agent', 'auth.json'], 'Rt7-Qx81-Lm44-Zp90-Vv34'),
  openclaw: likePi('openclaw', ['.openclaw', 'agents', 'main', 'sessions'], ['.openclaw', 'openclaw.json'], 'Rt7-Qx81-Lm44-Zp90-Vv35'),
  droid: {
    hasSteps: true,
    hasResults: true,
    model: 'glm-6',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'e1b2c3d4-0000-4000-8000-000000000006']
      const file = path.join(home, '.factory', 'sessions', '-home-shop', `${id}.jsonl`)
      let count = 0
      let thinking = []
      const says = (role, content, more = {}) => add(file, { type: 'message', id: `d${++count}`, timestamp: iso(now()), message: { role, content, ...more } })
      add(file, { type: 'session_start', id, title: '', cwd })
      put(file.replace('.jsonl', '.settings.json'), JSON.stringify({ model: 'glm-6' }))
      says('user', [{ type: 'text', text: never('system-context') }], { visibility: 'llm_only' })
      return {
        id: `droid:${id}`,
        person: (text) => says('user', [{ type: 'text', text }]),
        thinks: (text) => { thinking = [{ type: 'thinking', thinking: text, signature: never('account-signature') }] },
        agent: (text) => {
          says('assistant', [...thinking, { type: 'text', text }])
          thinking = []
        },
        step: (name, input, output, failed = false) => {
          says('assistant', [{ type: 'tool_use', id: `call${count}`, name, input }])
          says('user', [{ type: 'tool_result', tool_use_id: `call${count - 1}`, content: output, is_error: failed }])
        },
        mark: () => endOf(file)
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.factory', 'auth.json'), 'Rt7-Qx81-Lm44-Zp90-Vv36')
  },
  qoder: {
    hasSteps: true,
    hasResults: true,
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'e1b2c3d4-0000-4000-8000-000000000007']
      const file = path.join(home, '.qoder', 'projects', '-home-shop', `${id}.jsonl`)
      let count = 0
      let thinking = []
      const says = (type, content, more = {}) => add(file, { type, uuid: `q${++count}`, sessionId: id, cwd, timestamp: iso(now()), message: { role: type, content }, ...more })
      add(file, { type: 'runtime-config', sessionId: id, model: 'qwen4', timestamp: iso(now()) })
      says('user', [{ type: 'text', text: never('system-context') }], { isMeta: true })
      return {
        id: `qoder:${id}`,
        person: (text) => says('user', [{ type: 'text', text }]),
        thinks: (text) => { thinking = [{ type: 'thinking', thinking: text }] },
        agent: (text) => {
          says('assistant', [...thinking, { type: 'text', text }])
          thinking = []
        },
        step: (name, input, output, failed = false) => {
          says('assistant', [{ type: 'tool_use', id: `call${count}`, name, input }])
          says('user', [{ type: 'tool_result', tool_use_id: `call${count - 1}`, content: output, is_error: failed }])
        },
        mark: () => endOf(file)
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.qoder', 'settings.json'), 'Rt7-Qx81-Lm44-Zp90-Vv37')
  },
  codebuddy: {
    model: 'hunyuan-3',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'e1b2c3d4-0000-4000-8000-000000000008']
      const file = path.join(home, '.codebuddy', 'projects', 'home-shop', `${id}.jsonl`)
      const line = (record) => add(file, { sessionId: id, cwd, timestamp: now(), ...record })
      return {
        id: `codebuddy:${id}`,
        person: (text) => {
          line({ type: 'message', role: 'user', content: [{ type: 'input_text', text: never('not-answered') }], providerData: { skipRun: true } })
          line({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
          line({ type: 'message', role: 'user', content: [{ type: 'input_text', text: `<task-notification>\n<summary>${never('of-the-background')}</summary>\n</task-notification>` }] })
        },
        thinks: (text) => line({ type: 'reasoning', rawContent: [{ type: 'reasoning_text', text }] }),
        agent: (text) => line({ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }], providerData: { model: 'hunyuan-3' } }),
        step: (name, input, output) => {
          line({ type: 'function_call', callId: 'c1', name, arguments: JSON.stringify(input) })
          line({ type: 'function_call_result', callId: 'c1', name, output: { type: 'text', text: output } })
        },
        mark: () => endOf(file)
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.codebuddy', 'settings.json'), 'Rt7-Qx81-Lm44-Zp90-Vv38')
  }
}
