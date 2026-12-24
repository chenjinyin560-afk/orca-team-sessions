import { assert, test } from 'orca/testing'
import type { Session } from '../../protocol'
import { nowLine } from './now-line'

type Told = Pick<Session, 'state' | 'lastState' | 'doing' | 'mine' | 'owner'>
const bobs: Told = { state: 'working', doing: { name: 'Bash', about: 'npm test' }, mine: false, owner: '博' }
const said = (told: Partial<Told>) => nowLine({ ...bobs, ...told })

test('says the step an agent is at while it runs, that it thinks between two, and nothing once it has stopped', () => {
  assert.deepEqual(said({}), { kind: 'running', text: '正在运行 npm test', note: '' })
  assert.deepEqual(said({ doing: null }), { kind: 'running', text: 'Claude 正在想', note: '' }, 'the command is over: the step before is not what it is at')
  assert.deepEqual(said({ state: 'starting', doing: undefined })?.text, 'Claude 正在想')
  assert.equal(said({ state: 'idle', doing: null }), null)
  assert.equal(said({ state: 'closed', doing: null }), null)
  // The server leaves out the step of a session that does not run; one that is still there from before says nothing either.
  assert.equal(said({ state: 'idle' }), null)
})

test('says whom an agent waits for and what for, and of a computer that is away what it was at when last heard of', () => {
  assert.deepEqual(said({ state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' } }), { kind: 'waiting', text: '等博本人确认：想运行 rm -rf build', note: '' })
  assert.equal(said({ state: 'waiting', doing: null, mine: true })?.text, '等你本人确认')
  assert.deepEqual(said({ state: 'closed', lastState: 'working', doing: null }), { kind: 'away', text: '没连上，最后看到时在运行', note: '博 的电脑关机、睡眠或者断网时会这样，连上后自动更新。' })
  assert.deepEqual(said({ state: 'closed', lastState: 'waiting', doing: null, mine: true }), { kind: 'away', text: '没连上，最后看到时在等人确认', note: '会话所在的电脑关机、睡眠或者断网时会这样，连上后自动更新。' })
})
