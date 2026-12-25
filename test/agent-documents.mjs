/**
 * Sessions of the agents that keep one in several files, or write it anew each time, as the samples in agent-sessions.mjs.
 */
import path from 'node:path'
import { add, clock, endOf, iso, never, put, signIn } from './agent-sample.mjs'

/** No file is known in which these keep their account: what is written like a key is taken out all the same. */
const withoutAccount = () => ({ secret: `ghp_${'a1B2c3D4e5'.repeat(4).slice(0, 36)}`, whose: [] })

export const DOCUMENTS = {
  grok: {
    hasSteps: true,
    hasResults: true,
    model: 'grok-5',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'f1b2c3d4-0000-4000-8000-000000000001']
      const place = path.join(home, '.grok', 'sessions', 'home-shop', id)
      const begun = iso(now())
      const line = (...records) => {
        add(path.join(place, 'chat_history.jsonl'), ...records.map((record) => ({ timestamp: iso(now()), ...record })))
        put(path.join(place, 'summary.json'), JSON.stringify({ info: { id, cwd }, created_at: begun, updated_at: iso(now()), current_model_id: 'grok-5', head_branch: 'main' }))
      }
      line({ type: 'system', content: never('system-prompt') }, { type: 'user', content: `<user_info>\n${never('system-context')}\n</user_info>` })
      return {
        id: `grok:${id}`,
        person: (text) => line({ type: 'user', content: [{ type: 'text', text: `Current directory: ${never('system-place')}` }, { type: 'text', text: `<user_query>\n${text}\n</user_query>` }] }, { type: 'user', synthetic_reason: 'reminder', content: never('system-reminder') }),
        thinks: (text) => line({ type: 'reasoning', summary: [{ type: 'summary_text', text }] }),
        agent: (text) => line({ type: 'assistant', content: text }),
        step: (name, input, output, failed = false) => line({ type: 'assistant', content: '', tool_calls: [{ id: 'c', name, arguments: JSON.stringify(input) }] }, ...(output === null ? [] : [{ type: 'tool_result', content: output, is_error: failed }])),
        mark: () => {
          const goBack = endOf(path.join(place, 'chat_history.jsonl'))
          return () => {
            goBack()
            line() // its summary is written anew
          }
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.grok', 'auth.json'), 'Rt7-Qx81-Lm44-Zp90-Vv41')
  },
  kimi: {
    model: 'kimi-k3',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'session_f1b2c3d4-0000-4000-8000-000000000002']
      const root = path.join(home, '.kimi-code')
      const place = path.join(root, 'sessions', 'wd_shop', id)
      const begun = now()
      let title = ''
      const line = (...records) => {
        add(path.join(place, 'agents', 'main', 'wire.jsonl'), ...records.map((record) => ({ time: now(), ...record })))
        put(path.join(place, 'state.json'), JSON.stringify({ title, createdAt: begun, updatedAt: now(), agents: { main: { type: 'main', parentAgentId: null } } }))
      }
      const part = (one) => ({ type: 'context.append_loop_event', event: { type: 'content.part', uuid: `p${now()}`, part: one } })
      const ended = { type: 'context.append_loop_event', event: { type: 'step.end' } }
      add(path.join(root, 'session_index.jsonl'), { sessionId: id, workDir: cwd, sessionDir: place })
      line({ type: 'config.update', modelAlias: 'kimi-k3' }, { type: 'context.append_message', message: { id: 'r', role: 'user', origin: { kind: 'injection' }, content: [{ type: 'text', text: never('system-reminder') }] } })
      return {
        id: `kimi:${id}`,
        person: (text) => line({ type: 'context.append_message', message: { id: `m${now()}`, role: 'user', origin: { kind: 'user' }, content: [{ type: 'text', text }] } }),
        thinks: (text) => line(part({ type: 'think', think: text })),
        // It writes what is said in pieces, as it comes.
        agent: (text) => line(part({ type: 'text', text: text.slice(0, 4) }), part({ type: 'text', text: text.slice(4) }), ended),
        step: (name, input, output) => line({ type: 'context.append_loop_event', event: { type: 'tool.call', name, args: input } }, { type: 'context.append_loop_event', event: { type: 'tool.result', output } }, ended),
        named: (text) => { title = text },
        mark: () => {
          const goBack = endOf(path.join(place, 'agents', 'main', 'wire.jsonl'))
          return () => {
            goBack()
            line()
          }
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.kimi-code', 'credentials', 'kimi-code.json'), 'Rt7-Qx81-Lm44-Zp90-Vv42')
  },
  rovo: {
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'f1b2c3d4-0000-4000-8000-000000000003']
      const place = path.join(home, '.rovodev', 'sessions', id)
      const begun = iso(now())
      const all = []
      const line = (kind, ...parts) => {
        all.push({ kind, timestamp: iso(now()), parts })
        save()
      }
      const save = () => {
        put(path.join(place, 'session_context.json'), JSON.stringify({ message_history: all }))
        put(path.join(place, 'metadata.json'), JSON.stringify({ workspace_path: cwd, created_at: begun, updated_at: iso(now()) }))
      }
      return {
        id: `rovo:${id}`,
        person: (text) => line('request', { part_kind: 'system-prompt', content: never('system-prompt') }, { part_kind: 'user-prompt', content: text }),
        thinks: (text) => line('response', { part_kind: 'thinking', content: text }),
        agent: (text) => line('response', { part_kind: 'text', content: text }),
        step: (name, input, output) => {
          line('response', { part_kind: 'tool-call', tool_name: name, args: input })
          line('request', { part_kind: 'tool-return', tool_name: name, content: output })
        },
        mark: () => {
          const { length } = all
          return () => {
            all.length = length
            save()
          }
        }
      }
    },
    signIn: withoutAccount
  },
  cline: {
    hasSteps: true,
    hasResults: true,
    model: 'claude-sonnet-5',
    begin({ home, cwd }) {
      const [now, id] = [clock(), '1766545200000_shop']
      const place = path.join(home, '.cline', 'data', 'sessions', id)
      const messages = []
      let thinking = []
      put(path.join(place, `${id}.json`), JSON.stringify({ session_id: id, cwd, model: 'claude-sonnet-5', started_at: iso(now()), system_prompt: never('system-prompt') }))
      const save = () => put(path.join(place, `${id}.messages.json`), JSON.stringify({ updated_at: iso(now()), messages }))
      const says = (role, content) => {
        messages.push({ role, content, ts: now() })
        save()
      }
      return {
        id: `cline:${id}`,
        person: (text) => says('user', [{ type: 'text', text }]),
        thinks: (text) => { thinking = [{ type: 'thinking', thinking: text }] },
        agent: (text) => {
          says('assistant', [...thinking, { type: 'text', text }])
          thinking = []
        },
        step: (name, input, output, failed = false) => {
          says('assistant', [{ type: 'tool_use', id: `c${messages.length}`, name, input }])
          says('user', [{ type: 'tool_result', tool_use_id: `c${messages.length - 1}`, content: output, is_error: failed }])
        },
        mark: () => {
          const { length } = messages
          return () => {
            messages.length = length
            save()
          }
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.cline', 'data', 'secrets.json'), 'Rt7-Qx81-Lm44-Zp90-Vv44')
  },
  muse: {
    model: 'muse-2',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'f1b2c3d4-0000-4000-8000-000000000005']
      const file = path.join(home, '.local', 'share', 'muse', 'sessions', id, 'session.jsonl')
      const line = (type, payload) => add(file, { payload_type: type, recorded_at: now(), payload })
      line('runtime.session.metadata', { record: { workspace_root: cwd } })
      line('run.model.configured', { record: { model_id: 'muse-2', system: never('system-prompt') } })
      return {
        id: `muse:${id}`,
        person: (text) => line('runtime.user_intent.accepted', { refill_blocks: [{ text }] }),
        thinks: (text) => line('runtime.session', { event: { kind: 'reasoning_delta', text } }),
        agent: (text) => line('runtime.session', { event: { kind: 'assistant_message_committed', text } }),
        step: (name, input, output) => line('runtime.session', { event: { kind: 'tool_completed', name, input, output } }),
        mark: () => endOf(file)
      }
    },
    signIn: withoutAccount
  },
  jcode: {
    hasSteps: true,
    hasResults: true,
    model: 'gpt-6',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'session_shop_1766545200000']
      const messages = []
      const begun = iso(now())
      let thinking = []
      const save = () => put(path.join(home, '.jcode', 'sessions', `${id}.json`), JSON.stringify({ id, model: 'gpt-6', working_dir: cwd, created_at: begun, updated_at: iso(now()), messages }))
      const says = (role, content, more = {}) => {
        messages.push({ role, content, timestamp: iso(now()), ...more })
        save()
      }
      says('user', [{ type: 'text', text: never('system-context') }], { display_role: 'system' })
      return {
        id: `jcode:${id}`,
        person: (text) => says('user', [{ type: 'text', text }]),
        thinks: (text) => { thinking = [{ type: 'reasoning', text }] },
        agent: (text) => {
          says('assistant', [...thinking, { type: 'text', text }])
          thinking = []
        },
        step: (name, input, output, failed = false) => {
          says('assistant', [{ type: 'tool_use', id: `c${messages.length}`, name, input }])
          says('user', [{ type: 'tool_result', tool_use_id: `c${messages.length - 1}`, content: output, is_error: failed }])
        },
        mark: () => {
          const { length } = messages
          return () => {
            messages.length = length
            save()
          }
        }
      }
    },
    signIn: withoutAccount
  },
  kiro: {
    hasSteps: true,
    hasResults: true,
    saysNoFailure: true,
    model: 'claude-sonnet-5',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'f1b2c3d4-0000-4000-8000-000000000007']
      const file = path.join(home, '.kiro', 'sessions', 'cli', `${id}.json`)
      const begun = iso(now())
      const text = (data) => ({ kind: 'text', data })
      const line = (kind, content, meta) => {
        add(`${file}l`, { version: 'v1', kind, data: { message_id: `k${now()}`, content, ...(meta && { meta }) } })
        save()
      }
      const save = () => {
        put(file, JSON.stringify({ session_id: id, cwd, title: '', created_at: begun, updated_at: iso(now()), session_state: { rts_model_state: { model_info: { model_id: 'claude-sonnet-5' } }, prompt: never('system-prompt') } }))
      }
      return {
        id: `kiro:${id}`,
        person: (words) => line('Prompt', [text(words)], { timestamp: Math.floor(now() / 1000) }),
        thinks: (words) => line('Thinking', [text(words)]),
        agent: (words) => line('AssistantMessage', [{ kind: 'thinking', data: never('thinking-of-an-answer') }, text(words)]),
        step: (name, input, output) => {
          line('AssistantMessage', [{ kind: 'toolUse', data: { toolUseId: 't1', name, input } }])
          line('ToolResults', [{ kind: 'toolResult', data: { toolUseId: 't1', content: [text(output)], status: 'success' } }])
        },
        mark: () => {
          const goBack = endOf(`${file}l`)
          return () => {
            goBack()
            save()
          }
        }
      }
    },
    signIn: withoutAccount
  }
}
