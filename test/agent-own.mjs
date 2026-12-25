/**
 * Claude Code and Codex, whose files our own code reads, as samples like those in agent-sessions.mjs: so that what holds for
 * every agent can be tried with all 26. All of it is made up. Both formats are the ones that the code was written after, from
 * files of Claude Code 2.1 and Codex 0.179; how both go on after a chat was rewound is known from there as well.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { add, clock, iso, never, put } from './agent-sample.mjs'
import { appendLines, codexFile, codexWriter } from './codex-sessions.mjs'
import { SAMPLES } from './agent-sessions.mjs'

/** @type {import('./agent-sample.mjs').Sample} */
const claude = {
  isNoted: true,
  hasSteps: true,
  hasResults: true,
  model: 'claude-opus-5-6',
  begin({ home, cwd, id = 'a0b2c3d4-0000-4000-8000-000000000001' }) {
    const now = clock()
    const file = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
    let last = null
    let count = 0
    let thinking = []
    const line = (type, message, more = {}) => {
      const uuid = `a0b2c3d4-0000-4000-9000-${String(++count).padStart(12, '0')}`
      add(file, { parentUuid: last, isSidechain: false, type, message, uuid, timestamp: iso(now()), cwd, sessionId: id, version: '2.1.354', gitBranch: 'main', ...more })
      last = uuid
    }
    const answers = (content) => line('assistant', { id: `m${count}`, type: 'message', role: 'assistant', model: claude.model, content })
    return {
      id,
      person: (text) => {
        line('user', { role: 'user', content: text })
        line('user', { role: 'user', content: never('system-reminder') }, { isMeta: true })
      },
      thinks: (text) => { thinking = [{ type: 'thinking', thinking: text, signature: never('account-signature') }] },
      agent: (text) => {
        answers([...thinking, { type: 'text', text }])
        thinking = []
      },
      step: (name, input, output, failed = false) => {
        const call = `toolu_${count}`
        answers([{ type: 'tool_use', id: call, name, input }])
        line('user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: call, content: output, is_error: failed }] })
      },
      named: (title) => add(file, { type: 'custom-title', customTitle: title, sessionId: id }),
      // What is said next comes after this one, in the same file; one that Orca's chats rewind goes on in a file of its own.
      mark: () => {
        const at = last
        return () => { last = at }
      }
    }
  },
  signIn({ home }) {
    const [secret, email, account] = ['Rt7-Qx81-Lm44-Zp90-Vv01', 'ann.private@example.com', '7c1d2e3f-1111-4222-8333-444444444444']
    put(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: secret, refreshToken: 'Rt7-Qx81-Lm44-Zp90-Vv02', expiresAt: 1 } }))
    put(path.join(home, '.claude.json'), JSON.stringify({ numStartups: 7, oauthAccount: { emailAddress: email, accountUuid: account }, projects: { '/x': { history: [{ display: '以前问过的话' }] } } }))
    return { secret, whose: [email, account] }
  }
}

/** @type {import('./agent-sample.mjs').Sample} */
const codex = {
  isNoted: true,
  hasSteps: true,
  hasResults: true,
  model: 'gpt-6',
  begin({ home, cwd, id = '01a00000-1111-7222-8333-444444444444' }) {
    const place = path.join(home, '.codex')
    let file = codexFile(place, id)
    let part = id
    let parts = 0
    let count = 0
    let w = codexWriter({ cwd, thread: id, begun: Date.now() - 60_000 })
    appendLines(file, w.begins(), w.starts(), w.turn())
    return {
      id: `codex:${id}`,
      person: (text) => appendLines(file, w.starts(), w.says(`u${parts}_${++count}`, text)),
      thinks: (text) => appendLines(file, w.forModel({ type: 'reasoning', id: `rs_${++count}`, summary: [{ type: 'summary_text', text }], encrypted_content: never('thinking-encrypted') })),
      agent: (text) => appendLines(file, w.replies(`a${parts}_${++count}`, text), w.ends()),
      step: (name, input, output, failed = false) => {
        const call = `c${parts}_${++count}`
        appendLines(file, w.calls(call, name, JSON.stringify(input)), w.gives(call, failed ? `${output}` : output))
      },
      mark: () => {
        const lines = readFileSync(file, 'utf8').split('\n').length - 1
        const [end, before] = [Buffer.byteLength(readFileSync(file, 'utf8')), part]
        return () => {
          part = `01a0000${++parts}-0000-7222-8333-${id.slice(-12)}`
          file = codexFile(place, id, part)
          w = codexWriter({ cwd, thread: id, from: lines, begun: Date.now() - 30_000 })
          appendLines(file, w.begins({ history_base: { thread_id: before, end_ordinal_exclusive: lines, end_byte_offset: end } }))
        }
      }
    }
  },
  signIn({ home }) {
    const [secret, account] = ['Rt7-Qx81-Lm44-Zp90-Vv03', 'acct-0f0f0f0f-1111-4222']
    put(path.join(home, '.codex', 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: secret, account_id: account }, last_refresh: '2026-12-24T03:00:00Z' }))
    return { secret, whose: [account] }
  }
}

/** Every agent that is shared, by what a test calls it; the first word is Orca's name of the agent. */
export const ALL = { claude, codex, ...SAMPLES }
/** One sample for each of the 26. */
export const EACH = Object.fromEntries(Object.entries(ALL).filter(([name]) => !name.includes(',')))
