/** How a session that goes on from a record is told from all others. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { localToPortable } from '../vendor/claude-handoff/paths.js'
import { handOffPrompt } from '../hand-off-prompt.mjs'
import { recordFolder, recordIn, recordName } from '../record-file.mjs'

const said = (kind, text, more = {}) => ({ kind, blocks: [{ t: 'text', text }], ...more })
const session = { owner: '小李', isMine: false, agent: 'Claude', title: '修登录', project: 'web', branch: '', commit: '' }
const promptFor = (file, how = {}) => handOffPrompt({ gets: 'latest', file, record: { lines: 9, leftOut: 0 }, entries: [], session, warnings: [], isSameFolder: false, ...how })

test('every prompt names the record that it leads to, whatever the project is called', () => {
  for (const project of ['web', '登录 页面', '', '--x', '../../etc', 'a.b/c', 'x'.repeat(154), '😀']) {
    const name = recordName(project)
    const prompt = promptFor(path.join(recordFolder(), name))
    assert.equal(recordIn([said('user', prompt)]), name, project)
    assert.equal(recordIn([said('user', promptFor(path.join(recordFolder(), name), { gets: 'full', session: { ...session, isMine: true } }))]), name)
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
