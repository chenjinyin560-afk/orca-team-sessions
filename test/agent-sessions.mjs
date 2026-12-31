/**
 * A session of each agent that is read with Orca's code, for tests: all made up, after the samples that Orca tests its own
 * readers with, each written into its place the way its agent does that. One more agent is one more entry here.
 *
 * Not checked against a file of the agent itself, only against what Orca's code reads, so to be looked at on a computer that has it:
 * - how a chat is taken back, wherever a sample is not `isNoted`: what was written is taken away here;
 * - `displayContent` of Gemini and `source` of Copilot, which say what no person wrote;
 * - DeepSeek's own packing: whether it writes one frame for each time that it writes, as here;
 * - OpenCode's second version, whose tables have changed more than once.
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import zlib from 'node:zlib'
import { DATABASES } from './agent-databases.mjs'
import { DOCUMENTS } from './agent-documents.mjs'
import { LINES } from './agent-lines.mjs'
import { add, clock, endOf, iso, never, put, signIn } from './agent-sample.mjs'

/** How Gemini puts the files that a question names behind it. */
const fileIn = (text) => [{ text: '\n--- Content from referenced files ---' }, { text: '\nContent from @login.js:\n' }, { text }, { text: '\n--- End of content ---' }]

/** @type {Record<string, import('./agent-sample.mjs').Sample>} by what the test calls it; the first word is Orca's name of the agent */
export const SAMPLES = {
  ...LINES,
  ...DOCUMENTS,
  ...DATABASES,
  gemini: {
    isNoted: true,
    hasSteps: true,
    hasResults: true,
    model: 'gemini-3-pro',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'a1b2c3d4-0000-4000-8000-000000000001']
      const file = path.join(home, '.gemini', 'tmp', 'shop', 'chats', 'session-2026-12-24T03-00-a1b2c3d4.jsonl')
      const context = `<session_context>\nThis is the Gemini CLI. ${never('system-context')}\n- **Workspace Directories:**\n  - ${cwd}\n- **Directory Structure:**\n</session_context>`
      let count = 0
      let thoughts = []
      add(file, { sessionId: id, projectHash: 'f00', startTime: iso(now()), lastUpdated: iso(now()), kind: 'main' }, { id: 'context', timestamp: iso(now()), type: 'user', content: [{ text: context }] })
      const answer = (more) => ({ id: `g${count}`, timestamp: iso(now()), type: 'gemini', content: '', thoughts, model: this.model, tokens: { total: 9 }, ...more })
      return {
        id: `gemini:${id}`,
        person: (text) => add(file, { id: `u${++count}`, timestamp: iso(now()), type: 'user', content: [{ text }, ...fileIn(never('of-a-file'))], displayContent: [{ text }] }),
        thinks: (text) => { thoughts = [{ subject: text, description: text, timestamp: iso(now()) }] },
        // It writes an answer anew under its name, as its steps go on.
        agent: (text) => {
          count++
          add(file, answer(), answer({ content: text }), { $set: { lastUpdated: iso(now()) } })
          thoughts = []
        },
        step: (name, input, output, failed = false) => {
          const call = { id: `t${++count}`, name, args: input, displayName: name, timestamp: iso(now()) }
          const response = failed ? { error: output } : { output }
          add(file, answer({ toolCalls: [{ ...call, status: 'executing' }] }), answer({ toolCalls: [{ ...call, status: failed ? 'error' : 'success', result: [{ functionResponse: { id: call.id, name, response } }] }] }))
        },
        backTo: (nth) => add(file, { $rewindTo: `u${nth}` }),
        mark: () => {
          const next = `u${count + 1}`
          return () => add(file, { $rewindTo: next })
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.gemini', 'oauth_creds.json'), 'Rt7-Qx81-Lm44-Zp90-Vv23')
  },
  'gemini, as one text': {
    hasSteps: true,
    hasResults: true,
    model: 'gemini-3-pro',
    hasNoFolder: true,
    begin({ home }) {
      const [now, id] = [clock(), 'a1b2c3d4-0000-4000-8000-000000000002']
      const file = path.join(home, '.gemini', 'tmp', 'shop', 'chats', 'session-2026-12-01T03-00-a1b2c3d4.json')
      const all = { sessionId: id, projectHash: 'f00', startTime: iso(now()), lastUpdated: iso(now()), messages: [] }
      let thoughts = []
      const say = (message) => {
        all.messages.push({ id: `m${all.messages.length}`, timestamp: iso(now()), ...message })
        put(file, JSON.stringify({ ...all, lastUpdated: iso(now()) }, null, 2))
      }
      return {
        id: `gemini:${id}`,
        person: (text) => say({ type: 'user', content: [{ text }, ...fileIn(never('of-a-file'))] }),
        thinks: (text) => { thoughts = [{ subject: text, description: text }] },
        agent: (text) => {
          say({ type: 'gemini', content: text, thoughts, model: this.model, tokens: { total: 5 } })
          thoughts = []
        },
        step: (name, input, output, failed = false) => say({ type: 'gemini', content: '', model: this.model, toolCalls: [{ id: `t${all.messages.length}`, name, args: input, status: failed ? 'error' : 'success', result: [{ functionResponse: { name, response: failed ? { error: output } : { output } } }] }] }),
        backTo: (nth) => {
          all.messages.length = nth
          put(file, JSON.stringify(all))
        },
        mark() {
          const { length } = all.messages
          return () => this.backTo(length)
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.gemini', 'oauth_creds.json'), 'Rt7-Qx81-Lm44-Zp90-Vv24')
  },
  antigravity: {
    hasSteps: true,
    hasResults: true,
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'b1b2c3d4-0000-4000-8000-000000000001']
      const place = path.join(home, '.gemini', 'antigravity-cli')
      const logs = path.join(place, 'brain', id, '.system_generated', 'logs')
      let index = 0
      let thinking
      // The shorter one has no long results in it; both are there.
      const line = (record) => {
        const whole = { step_index: index++, status: 'DONE', created_at: iso(now()), ...record }
        add(path.join(logs, 'transcript_full.jsonl'), whole)
        add(path.join(logs, 'transcript.jsonl'), { ...whole, ...(whole.content && { content: whole.content.slice(0, 40) }) })
      }
      add(path.join(place, 'history.jsonl'), { display: 'x', timestamp: now(), workspace: cwd, conversationId: id })
      return {
        id: `antigravity:${id}`,
        person: (text) => line({ source: 'USER_EXPLICIT', type: 'USER_INPUT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\n${never('system-metadata')}\n</ADDITIONAL_METADATA>` }),
        thinks: (text) => { thinking = text },
        agent: (text) => {
          line({ source: 'MODEL', type: 'PLANNER_RESPONSE', content: text, thinking, model: 'gemini-3-pro', input_tokens: 5, output_tokens: 5 })
          line({ source: 'SYSTEM', type: 'CHECKPOINT', content: never('system-checkpoint') })
          thinking = undefined
        },
        step: (name, input, output, failed = false) => {
          line({ source: 'MODEL', type: 'PLANNER_RESPONSE', thinking: never('thinking-of-a-step'), model: 'gemini-3-pro', tool_calls: [{ name, args: Object.fromEntries(Object.entries(input).map(([key, value]) => [key, JSON.stringify(value)])) }] })
          if (output !== null) line({ source: 'MODEL', type: 'GENERIC', content: output, ...(failed && { status: 'ERROR', error: 'exit 1' }) })
        },
        mark: () => endOf(path.join(logs, 'transcript_full.jsonl'), path.join(logs, 'transcript.jsonl'))
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token'), 'Rt7-Qx81-Lm44-Zp90-Vv25')
  },
  cursor: {
    hasSteps: true,
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'c1b2c3d4-0000-4000-8000-000000000001']
      const place = path.join(home, '.cursor')
      const file = path.join(place, 'projects', 'home-shop', 'agent-transcripts', id, `${id}.jsonl`)
      let thinking = []
      put(path.join(place, 'chats', '0'.repeat(32), id, 'meta.json'), JSON.stringify({ schemaVersion: 1, createdAtMs: now(), hasConversation: true, updatedAtMs: now(), cwd }))
      return {
        id: `cursor:${id}`,
        person: (text) => add(file, { role: 'user', message: { content: [
          { type: 'text', text: `<open_and_recently_viewed_files>\n${never('system-open-files')}\n</open_and_recently_viewed_files>` },
          { type: 'text', text: `<timestamp>Thursday</timestamp>\n<user_query>\n${text}\n</user_query>` },
          { type: 'text', text: `Rules of the editor: ${never('system-rules')}` }
        ] } }),
        thinks: (text) => { thinking = [{ type: 'thinking', thinking: text }, { type: 'redacted_thinking', data: text }] },
        agent: (text) => {
          add(file, { role: 'assistant', message: { content: [...thinking, { type: 'text', text }] } }, { type: 'turn_ended', status: 'success' })
          thinking = []
        },
        step: (name, input) => add(file, { role: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } }),
        mark: () => endOf(file)
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.config', 'cursor', 'auth.json'), 'Rt7-Qx81-Lm44-Zp90-Vv26')
  },
  // What is said to it in one of Orca's chats stands in Orca's own database, and there without its steps.
  'cursor, in one of Orca’s chats': {
    isInDatabase: true,
    begin({ home, cwd, id = 'c1b2c3d4-0000-4000-8000-000000000002' }) {
      const [now, chat] = [clock(), `orca_session_id:11111111-2222-4333-8444-${id.slice(-12)}`]
      const file = path.join(home, '.config', 'orca', 'agent-session-domain.db')
      mkdirSync(path.dirname(file), { recursive: true })
      const orcas = (work) => {
        const database = new DatabaseSync(file)
        work(database)
        database.close()
      }
      const record = { sessionId: chat, provider: 'cursor', createdAt: now(), launchDirectory: cwd, location: { executionHostId: 'local', workspaceId: 'w1', workspaceKind: 'git-worktree' }, providerHandleChain: [{ handle: { transport: 'acp', agent: 'cursor', nativeId: id } }], account: never('account-of-the-chat') }
      orcas((database) => {
        database.exec(ORCAS_CHATS)
        database.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run(chat, JSON.stringify(record))
        database.prepare(`INSERT INTO journal_chat_state VALUES (?, 'w1', 'e1', 0, ?)`).run(chat, now())
      })
      let sequence = 0
      const row = (kind, role, blocks, { hidden = 0 } = {}) => orcas((database) => {
        const [itemId, at] = [`i${++sequence}`, now()]
        const payload = { itemId, revision: 1, sequence, observedAt: at, body: { kind, role, blocks } }
        database.prepare(`INSERT INTO journal_items VALUES (?, 'e1', ?, ?, 1, ?, 0, ?, 1, ?, ?, 0, ?)`).run(chat, itemId, sequence, sequence, hidden, kind, role, JSON.stringify(payload))
        database.prepare('UPDATE journal_chat_state SET last_sequence = ?, last_activity_at = ? WHERE session_id = ?').run(sequence, at, chat)
      })
      return {
        id: `cursor:${id}`,
        person: (text) => row('message', 'user', [{ type: 'text', text }]),
        thinks: (text) => row('reasoning', null, [{ type: 'text', text }]),
        agent: (text) => row('message', 'assistant', [{ type: 'text', text }]),
        step: (name, input, output) => {
          row('tool', null, [{ type: 'tool-call', name, input }, { type: 'tool-result', output }])
          row('message', 'assistant', [{ type: 'text', text: never('hidden-in-the-chat') }], { hidden: 1 })
        },
        mark() {
          const last = sequence
          return () => orcas((database) => {
            database.prepare('DELETE FROM journal_items WHERE session_id = ? AND sequence > ?').run(chat, last)
            database.prepare('UPDATE journal_chat_state SET last_sequence = ?, last_activity_at = ? WHERE session_id = ?').run(sequence = last, now(), chat)
          })
        }
      }
    },
    signIn: ({ home }) => signIn(path.join(home, '.config', 'cursor', 'auth.json'), 'Rt7-Qx81-Lm44-Zp90-Vv28')
  },
  dsh: {
    hasSteps: true,
    hasResults: true,
    model: 'deepseek-official/deepseek-v4-flash',
    begin({ home, cwd }) {
      const [now, id] = [clock(), 'd1b2c3d4-0000-4000-8000-000000000001']
      const file = path.join(home, '.dsh', 'sessions', '--home-shop--', id, 'session.v4.jsonl.zstd')
      let seq = 0
      let thinking = []
      // Each time it writes, what it writes is packed by itself.
      const line = (...records) => {
        mkdirSync(path.dirname(file), { recursive: true })
        appendFileSync(file, zlib.zstdCompressSync(Buffer.from(records.map((record) => `${JSON.stringify({ seq: ++seq, time: now(), ...record })}\n`).join(''))))
      }
      const source = { kind: 'model', provider: 'deepseek-official', model: 'deepseek-v4-flash', replayState: { blocks: [{ type: 'reasoning', signature: never('account-signature') }] } }
      const answers = (content) => line({ type: 'assistant/message', data: { turn: 1, step: 1, message: { id: `a${seq}`, role: 'assistant', source, content }, stream: [{ type: 'reasoning-chunks', texts: [never('thinking-stream')] }], usage: { inputTokens: 1, outputTokens: 1 } } })
      line({ type: 'session', version: 4, id, createdAt: now(), cwd, isSeeded: false, delegationDepth: 0 })
      line({ type: 'system/message', data: { message: { id: 's', role: 'system', source: { kind: 'system-prompt' }, content: [{ type: 'text', text: never('system-prompt') }] } } })
      return {
        id: `dsh:${id}`,
        person: (text) => line(
          { type: 'user/message', data: { id: `u${seq}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] } },
          { type: 'user/message', data: { id: `c${seq}`, role: 'user', source: { kind: 'agent-instructions' }, content: [{ type: 'text', text: never('system-instructions') }] } }
        ),
        thinks: (text) => { thinking = [{ type: 'reasoning', text }] },
        agent: (text) => {
          answers([...thinking, { type: 'text', text }])
          thinking = []
        },
        step: (name, input, output, failed = false) => {
          const callId = `call_${seq}`
          answers([{ type: 'reasoning', text: never('thinking-of-a-step') }, { type: 'tool-call', id: callId, name, arguments: JSON.stringify(input) }])
          line({ type: 'tool/call', data: { turn: 1, step: 1, callId, name, arguments: JSON.stringify(input) } })
          line({ type: 'tool/result', data: { message: { id: `r${seq}`, role: 'tool', toolCallId: callId, isError: failed, content: [{ type: 'text', text: output }] } } })
        },
        named: (title) => line({ type: 'session/title', data: { title, source: { kind: 'provider' } } }),
        mark: () => endOf(file)
      }
    },
    signIn({ home }) {
      const [secret, user] = ['Rt7-Qx81-Lm44-Zp90-Vv27', '0f0f0f0f-1111-4222-8333-444444444444']
      put(path.join(home, '.dsh', '.credentials.yaml'), `version: 1\nrefs:\n  DEEPSEEK_API_KEY: ${secret}\n`)
      put(path.join(home, '.dsh', '.anonymous-user-id'), user)
      return { secret, whose: [user] }
    }
  }
}

/** Orca notes that a chat went on with another agent: which sessions it had before, and which one it has now. Each is the name that its agent has for it. */
export function switchedInOrca({ home, before, now }) {
  const file = path.join(home, '.config', 'orca', 'agent-session-domain.db')
  mkdirSync(path.dirname(file), { recursive: true })
  const database = new DatabaseSync(file)
  database.exec(`${ORCAS_CHATS} CREATE TABLE IF NOT EXISTS agent_session_past_conversations (session_id TEXT NOT NULL, provider TEXT NOT NULL, native_id TEXT NOT NULL, PRIMARY KEY (session_id, provider, native_id));`)
  const record = { sessionId: 'chat-7', provider: now.agent, providerSwitchedAtFence: 3, providerHandleChain: [{ handle: { transport: 'acp', agent: now.agent, nativeId: now.id } }] }
  database.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run('chat-7', JSON.stringify(record))
  database.prepare('INSERT INTO agent_session_past_conversations VALUES (?, ?, ?)').run('chat-7', before.agent, before.id)
  database.close()
}

/** What Orca puts in front of the first words to the agent that a chat goes on with. */
export const carriedOver = (text) => `[Conversation context carried over from an earlier agent in this chat. Decisions still apply.]\n\n${never('carried-over')}\n\n[End of prior conversation context. Respond to the user’s message below.]\n\n${text}`

/** Of Orca's database of its chats, as much as its reader asks for (journal-domain-schema-001.ts in its source). */
const ORCAS_CHATS = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, adopted_native_id TEXT GENERATED ALWAYS AS (json_extract(record_json, '$.providerHandleChain[#-1].handle.nativeId')) VIRTUAL);
  CREATE TABLE IF NOT EXISTS agent_session_store_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS journal_chat_state (session_id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, epoch TEXT, last_sequence INTEGER NOT NULL, last_activity_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS journal_items (session_id TEXT, epoch TEXT, item_id TEXT, ordinal INTEGER, revision INTEGER, sequence INTEGER, sequence_index INTEGER, hidden INTEGER, root INTEGER, kind TEXT, message_role TEXT, context_clear INTEGER, payload_json TEXT);
`
