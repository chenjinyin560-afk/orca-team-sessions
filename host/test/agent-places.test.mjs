/**
 * Sessions that are in two places at once, or on their way between two computers. Reviews: Gemini, all agents, 5 (what Cursor
 * and Devin have both in their own files and in one of Orca's chats: which of the two is read), 7 (a copy for another agent
 * than Claude read `{{CLAUDE_STORE}}`) and 9 (for some seconds after a session was shared that is open in a chat, a colleague
 * was told that nothing can be said in there).
 */
import assert from 'node:assert/strict'
import { utimesSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { until } from '../../server/test/team-server.mjs'
import { ALL } from '../../test/agent-own.mjs'
import { localize } from '../clean.mjs'
import { CLAUDE_STORE_KEY_PLACEHOLDER, CLAUDE_STORE_PLACEHOLDER, HOME_PLACEHOLDER, PROJECT_ROOT_PLACEHOLDER } from '../vendor/claude-handoff/paths.js'
import { agentComputer } from './agent-computer.mjs'

const it = await agentComputer()
const begin = (name, more) => ALL[name].begin({ home: it.home, cwd: it.cwd, ...more })
const rows = async () => (await it.ask('sessions.list', { everyAgent: true })).sessions

test('one of Cursor’s that is in its own file and in one of Orca’s chats is one session, and what was said last is what others read, wherever that was', async () => {
  const files = begin('cursor')
  const id = files.id.slice('cursor:'.length)
  files.person('在终端里问的')
  files.agent('在终端里答的')
  const [place, before] = [path.join(it.home, '.cursor'), new Date(Date.now() - 600_000)]
  for (const file of [path.join(place, 'projects', 'home-shop', 'agent-transcripts', id, `${id}.jsonl`), path.join(place, 'chats', '0'.repeat(32), id, 'meta.json')]) utimesSync(file, before, before)
  const chat = begin('cursor, in one of Orca’s chats', { id })
  chat.person('在聊天里问的')
  chat.agent('在聊天里答的')
  assert.equal(chat.id, files.id, 'the same name in both')

  await it.start()
  assert.deepEqual((await rows()).map((row) => [row.id, row.title]), [[files.id, '在聊天里问的']])
  const { sharedId } = await it.share(files.id)
  assert.deepEqual(await it.read(sharedId), ['user: 在聊天里问的', 'assistant: 在聊天里答的'])
  chat.person('在聊天里又问')
  await until(async () => (await it.read(sharedId)).at(-1) === 'user: 在聊天里又问')
  files.person('回到终端里问')
  await until(async () => (await it.read(sharedId)).at(-1) === 'user: 回到终端里问', 20_000)
  assert.equal((await rows()).length, 1)
})

test('a session that is open in one of Orca’s chats is so for colleagues from the first moment on', async () => {
  for (const name of ['codex', 'gemini']) {
    const session = begin(name)
    session.person('修登录')
    session.agent('好了')
    const host = await it.start()
    host.hearOrca([{ id: session.id, state: 'idle', isInChat: true }])
    const { sharedId } = await it.share(session.id)
    const { inChat, state } = await it.seen(sharedId)
    assert.deepEqual([inChat, state], [true, 'idle'], name)
  }
})

test('the folder in which Claude keeps the sessions of a project is only one where Claude goes on with a copy; for another agent it is told in words that can be read', () => {
  const [project, home, store] = ['/work/web', '/home/bob', '/home/bob/.claude/projects/-work-web']
  const items = [{ id: '1', kind: 'user', blocks: [{ t: 'text', text: `看 ${CLAUDE_STORE_PLACEHOLDER}/memory/a.md、${PROJECT_ROOT_PLACEHOLDER}/src 和 ${HOME_PLACEHOLDER}/notes，还有 /tmp/claude-1/${CLAUDE_STORE_KEY_PLACEHOLDER}/x` }] }]
  const words = (places) => localize(items, places)[0].blocks[0].text
  assert.equal(words({ projectRoot: project, home, storeDir: store }), `看 ${store}/memory/a.md、${project}/src 和 ${home}/notes，还有 /tmp/claude-1/-work-web/x`)
  assert.equal(words({ projectRoot: project, home }), `看 ~/.claude/projects/…/memory/a.md、${project}/src 和 ${home}/notes，还有 /tmp/claude-1/…/x`)
})
