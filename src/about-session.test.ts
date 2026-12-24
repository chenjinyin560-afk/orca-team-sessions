/** What a row shows when it is unfolded, asked in the worker: of sessions on this computer, whichever agent had them. Files are as each agent writes them. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { aboutSession } from './about-session'
import type { Parts } from './worker/parts'

const ID = '019f0000-1111-7222-8333-444444444444'
let home: string

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-sessions-about-'))
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.CLAUDE_CONFIG_DIR
})
afterEach(() => {
  asked.length = 0
  rmSync(home, { recursive: true, force: true })
})

function put(way: string[], ...lines: unknown[]): void {
  const file = path.join(home, ...way)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n') + '\n')
}
const asked: [computer: string, id: string][] = []
/** Stands for the team server and this person's other computers. */
const parts = {
  computers: { hostIdAt: async (place: string) => `the one at ${place}` },
  team: { ask: async (hostId: string, _method: string, { sessionId }: { sessionId: string }) => { asked.push([hostId, sessionId]); return { about: { folder: '/there', first: null, last: [], model: null } } } }
} as unknown as Parts
const about = (agent: string, place = 'local') => aboutSession(parts, { place, agent, sessionId: ID })

test('the other agents’ sessions are told of from their files: the words of a person and the agent, not what tools gave, what the agent thought, or what nobody said', async () => {
  const text = (words: string, type = 'text') => [{ type, text: words }]
  const said = (role: string, words: string, more = {}) => ({ type: 'message', message: { role, content: text(words), ...more } })
  const long = { type: 'message', message: { role: 'toolResult', content: text('x'.repeat(700_000)) } }
  const LINES: Record<string, [way: string[], lines: unknown[]]> = {
    codebuddy: [['.codebuddy', 'projects', 'web', `${ID}.jsonl`], [
      { type: 'message', role: 'user', content: '环境说明', cwd: '/web', providerData: { skipRun: true } }, { type: 'message', role: 'user', content: text('第一问', 'input_text'), cwd: '/web' },
      { type: 'function_call_result', content: text('工具的结果') }, { type: 'message', role: 'assistant', content: text('最后答', 'output_text'), providerData: { model: 'm-1' } }
    ]],
    qoder: [['.qoder', 'projects', '-web', `${ID}.jsonl`], [
      { type: 'workspace-directories', directories: ['/web'] }, { type: 'runtime-config', model: 'm-1' }, { type: 'user', isMeta: true, message: { role: 'user', content: '说明' } },
      { type: 'user', message: { role: 'user', content: '<system-reminder>提醒</system-reminder>第一问' } }, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '工具的结果' }] } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', thinking: '想的' }, ...text('最后答')] } }
    ]],
    droid: [['.factory', 'sessions', '-web', `${ID}.jsonl`], [
      { type: 'session_start', id: ID, cwd: '/web' }, said('user', '没有订阅', { visibility: 'user_only' }), said('user', '工具说明', { visibility: 'llm_only' }), said('user', '第一问'), said('assistant', '最后答')
    ]],
    copilot: [['.copilot', 'session-state', ID, 'events.jsonl'], [
      { type: 'session.start', data: { sessionId: ID, context: { cwd: '/web' } } }, { type: 'user.message', data: { content: '', source: 'memory', transformedContent: '记忆' } }, { type: 'user.message', data: { content: '别的智能体说的', source: 'agent-1' } },
      { type: 'user.message', data: { content: '第一问' } }, { type: 'session.model_change', data: { newModel: 'm-1' } }, { type: 'assistant.message', data: { content: '子智能体说的', parentToolCallId: 't' } }, { type: 'assistant.message', data: { content: '最后答' } }
    ]],
    ...Object.fromEntries([['pi', '.pi'], ['omp', '.omp'], ['prime-agent', '.prime']].map(([kind, folder]) => [kind, [[folder, 'agent', 'sessions', '--web--', `2026-12-20T09-15-48-000Z_${ID}.jsonl`], [
      { type: 'session', id: ID, cwd: '/web' }, { type: 'model_change', modelId: 'm-0' }, said('user', '第一问'), long, 'not JSON', said('assistant', '最后答', { model: 'm-1' })
    ]]]))
  }
  for (const [kind, [way, lines]] of Object.entries(LINES)) {
    put(way, ...lines)
    const { last = [], ...rest } = await about(kind).catch((error: Error) => { throw new Error(`${kind}: ${error.message}`) }) ?? {}
    assert.deepEqual([rest, last.at(-1)], [{ folder: '/web', first: '第一问', model: kind === 'droid' ? null : 'm-1' }, { who: 'agent', text: '最后答' }], kind)
    assert.equal(last.length, kind.startsWith('p') || kind === 'omp' ? 1 : 2, `${kind}: ${JSON.stringify(last)}`)
  }
  assert.deepEqual(asked, [], 'nobody else is asked for any of them')
})

test('a password is left out of those as well, and of an agent whose files nobody here reads there is nothing', async () => {
  put(['.pi', 'agent', 'sessions', '--web--', `1_${ID}.jsonl`], { type: 'session', id: ID, cwd: '/web' }, { type: 'message', message: { role: 'user', content: '密码：Abc12345 不对' } })
  assert.equal((await about('pi'))?.first, '密码：[REDACTED:password] 不对')
  assert.equal(await about('brand-new'), null)
  // Every other agent that Orca knows is read by now, on other computers as well: the program there is asked.
  assert.equal((await about('pi', 'ssh:box'))?.folder, '/there')
  assert.deepEqual(asked, [['the one at ssh:box', `pi:${ID}`]])
  for (const kind of ['droid', 'gemini']) await assert.rejects(about(kind), /没有读到这个会话的内容/)
})

test('one of Claude’s on this computer is read here, and one on another computer by the program there, under the name that it goes by on the server', async () => {
  put(['.claude', 'projects', '-web', `${ID}.jsonl`], { type: 'user', uuid: 'u', parentUuid: null, cwd: '/web', message: { role: 'user', content: '修登录' } })
  assert.deepEqual(await about('claude'), { folder: '/web', first: '修登录', last: [{ who: 'person', text: '修登录' }], model: null })
  assert.deepEqual(asked, [])
  assert.equal((await about('codex', 'ssh:box'))?.folder, '/there')
  await about('claude', 'wsl:Ubuntu')
  assert.deepEqual(asked, [['the one at ssh:box', `codex:${ID}`], ['the one at wsl:Ubuntu', ID]])
})
