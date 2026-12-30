/** What a computer behind SSH or in WSL gets to hear of what is on this one. */
import { assert, test } from 'orca/testing'
import { goesFar, lookAtFar } from './far'
import { isGuarded } from './known-panels'
import { changing, reading } from '../worker/answers'

const nobody = async () => null

test('a skill is asked for by its number at the team alone: with the key of one on this computer nothing is answered', async () => {
  assert.deepEqual(await lookAtFar('skills.files', { id: 'k1' }, 'h', nobody), { id: 'k1' })
  await assert.rejects(async () => lookAtFar('skills.files', { id: 'k1', key: 'own claude weekly-report' }, 'h', nobody), /只在 Orca 那台电脑上/)
  await assert.rejects(async () => lookAtFar('skills.files', { key: 'own claude weekly-report' }, 'h', nobody), /只在 Orca 那台电脑上/)
})

test('of the skills on this computer it hears which of the team’s are there, and nothing that this person has made of them', async () => {
  const team = [{ id: 'k1', name: 'weekly-report', title: '周报', about: '团队里的说明', here: 'edited' }]
  const local = [
    { id: 'k1', key: 'secret-key', name: '改过的名字', about: '改过的说明', state: 'edited', group: 'team', where: '只在 秘密项目', lines: [{ place: 'local', computer: '我的电脑', words: '只在 秘密项目' }], folders: ['/home/me/x'] },
    { key: 'own-key', name: '只有我自己有的', about: '私事', state: 'none', group: 'own', where: '', lines: [] }
  ]
  const told = JSON.stringify(await goesFar('skills.list', { isAdmin: false, team, local, waiting: [], own: [], wanted: [], rest: ['其他'], news: ['新的'] }, 'h', nobody))
  assert.match(told, /weekly-report.*团队里的说明/)
  assert.equal(/secret-key|改过的|秘密|只有我自己有的|私事|home|其他|新的/.test(told), false, told)
})

test('what this person calls a session, and the group that they have it in, does not go there: what an agent reads may be shared with others', async () => {
  assert.deepEqual(await goesFar('sessions.list', [{ id: 's1', title: '你好', note: '生产告警', shelf: 'g1' }], 'h', nobody), [{ id: 's1', title: '你好' }])
})

test('the login that it hears of is a name, and not where that leads', async () => {
  assert.deepEqual(await goesFar('team.status', { me: { id: 'u', name: '小李' }, server: 'https://team.example.com', online: true, connects: true, problem: '…', blocks: ['cli'] }, 'h', nobody), { me: { id: 'u', name: '小李' }, online: true, connects: true, blocks: ['cli'] })
})

test('whatever changes something is for the open panel alone, also where it answers as something that only reads', () => {
  const [reads, changes] = [reading(() => null), changing(async () => null)]
  assert.deepEqual(['jobs.list', 'session.page', 'cli.drafts.list'].map((name) => isGuarded(name, reads)), [false, false, false])
  assert.deepEqual(['jobs.start', 'jobs.stop', 'jobs.dismiss', 'feishu.project.keepUnsent'].map((name) => isGuarded(name, reads)), [true, true, true, true])
  assert.equal(isGuarded('anything.new', changes), true)
})
