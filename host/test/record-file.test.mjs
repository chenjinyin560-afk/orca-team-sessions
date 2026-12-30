/** How a session that goes on from a record is told from all others. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { localToPortable } from '../vendor/claude-handoff/paths.js'
import { handOffPrompt, promptInALine } from '../hand-off-prompt.mjs'
import { calledAfter, isOpening, recordFolder, recordIn, recordName } from '../record-file.mjs'

const said = (kind, text, more = {}) => ({ kind, blocks: [{ t: 'text', text }], ...more })
const session = { owner: '小李', isMine: false, agent: 'Claude', title: '修登录', project: 'web', branch: '', commit: '' }
const promptFor = (file, how = {}) => handOffPrompt({ file, pictures: file.replace(/\.md$/, ''), record: { lines: 9, from: 1, summaryAt: null, list: null }, entries: [], session, warnings: [], isSameFolder: false, ...how })

test('every prompt names the record that it leads to, whatever the project is called', () => {
  for (const project of ['web', '登录 页面', '', '--x', '../../etc', 'a.b/c', 'x'.repeat(154), '😀']) {
    const name = recordName(project)
    const prompt = promptFor(path.join(recordFolder(), name))
    assert.equal(recordIn([said('user', prompt)]), name, project)
    assert.equal(recordIn([said('user', promptFor(path.join(recordFolder(), name), { session: { ...session, isMine: true } }))]), name)
    // As the server has it, and as a person's own words can stand round it.
    assert.equal(recordIn([said('user', `先看这个：\r\n${localToPortable(prompt, '/code/web', process.env.HOME)}\n谢谢`)]), name)
  }
  assert.equal(recordIn([said('user', promptFor('C:\\Users\\王 小\\.orca-team-sessions\\hand-offs\\web-1a2b3c4d-5e6f.md'))]), 'web-1a2b3c4d-5e6f.md')
})

test('it does not matter when the agent got it, nor who gave it: a person, a program, or a summary of what was before', () => {
  const prompt = promptFor('/home/wang/.orca-team-sessions/hand-offs/web-1a2b3c4d-5e6f.md')
  const talk = [said('user', '在吗'), said('assistant', '在')]
  for (const given of [said('user', prompt), said('user', prompt, { auto: true }), said('summary', '之前让我读 ~/.orca-team-sessions/hand-offs/web-1a2b3c4d-5e6f.md，接着做')]) {
    assert.equal(recordIn([...talk, given, ...talk]), 'web-1a2b3c4d-5e6f.md')
  }
})

test('nothing else is taken for one: not what an agent says or finds, nor another file of this program’s', () => {
  const file = '/home/wang/.orca-team-sessions/hand-offs/web-1a2b3c4d-5e6f.md'
  assert.equal(recordIn([]), null)
  assert.equal(recordIn([
    said('user', '看看 ~/.orca-team-sessions/hand-offs 里有什么，还有 ~/.orca-team-sessions/desktop.json'),
    said('assistant', `有 ${file}`),
    { kind: 'assistant', blocks: [{ t: 'use', id: 'a', name: 'Write', input: { file_path: file } }] },
    { kind: 'user', blocks: [{ t: 'result', id: 'a', text: file }, { t: 'image' }] }
  ]), null)
})

// Against: in 我的, what Codex went on with was called “Continue work from the prior Orca session using…” (2026-12-25).
test('a session that goes on with another one is called after that, as its agent was told; what else begins like that is not (item 4)', () => {
  const orcas = 'Continue work from the prior Orca session using the context below.\nThe prior provider session is read-only context; do not resume or modify it.\n\nOriginal agent: claude\nSession: 修登录\n\nLast user prompt: 改吧'
  assert.deepEqual([promptFor('/a.md'), promptFor('/a.md', { session: { ...session, isMine: true } }).replaceAll('\n', '\r\n'), orcas].map(calledAfter), ['接自 小李：修登录', '接自 小李：修登录', '修登录'])
  // Orca's own without a title, and what a person writes themselves.
  assert.deepEqual([orcas.replace('Session: 修登录\n', ''), 'Continue work from yesterday', '修登录\nSession: 别的'].map(calledAfter), [null, null, null])
  // What the conversation says stands further down, and names nothing.
  const talk = [{ from: 'person', who: '小李', at: '', words: 'Session: 假的' }]
  assert.equal(calledAfter(promptFor('/a.md', { entries: talk, session: { ...session, title: '' } })), null)
  assert.equal(calledAfter(promptInALine('/etc/passwd')), '接自以前的会话', 'nothing is read but a record')
  assert.deepEqual(['Continue work from the prior Orca session using…', 'Continue work from the prior Orca session,…', 'Continue work', '修登录'].map(isOpening), [true, true, false, false])
})
