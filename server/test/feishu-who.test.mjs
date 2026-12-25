/**
 * What the team server still knows of who somebody is in Feishu Project once they have signed out there, or left the team:
 * nothing but that a login is over, and that for a day. Found when the words of the panel were held against the code
 * (12-24, “退出登录，看单子用的当场删掉”). What the bots keep is another matter, and is said on the card.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { LI } from '../../test/fake-meegle.mjs'
import { pass } from '../clock.mjs'
import { feishuTeam } from './feishu-team.mjs'
import { refused, teamServer, until } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const DAY = 86_400_000
const team = teamServer({ log: console.error })
const play = feishuTeam(team)
/** Every row in which the server has this person as Feishu Project calls them, or says one of their logins. */
function known(userId) {
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const people = database.prepare('SELECT key FROM feishu_project_people WHERE user_id = ?').all(userId).map(({ key }) => key)
  const logins = database.prepare('SELECT key, is_over AS isOver FROM feishu_project_logins WHERE user_id = ?').all(userId).map(({ key, isOver }) => [key, isOver])
  database.close()
  return { people, logins }
}

test('whoever signs out is nobody in there from that moment on; that their login is over is known for one day, and what comes late with it is refused', async () => {
  play.put()
  await play.li.round()
  const { id } = play.li.user
  assert.deepEqual(known(id), { people: [LI], logins: [[LI, 0]] })
  const old = play.li.login
  await play.li.leave()
  assert.deepEqual(known(id), { people: [], logins: [['', 1]] })
  await assert.rejects(play.li.link.call('POST', '/api/feishu/project/lists', { login: old, lists: [] }), refused('feishu_left'))
  pass(DAY + 1)
  await until(() => known(id).logins.length === 0)
})

test('signed out on one of two computers, they are still who they are by the other one', async () => {
  await play.li.round()
  await play.li.link.call('POST', '/api/feishu/project/rounds', { login: 'the-other-computer', me: { key: LI, name: '小李' } })
  await play.li.leave()
  const { people, logins } = known(play.li.user.id)
  assert.deepEqual([people, logins.sort(([, one], [, other]) => one - other)], [[LI], [[LI, 0], ['', 1]]])
})

test('whoever is taken out of the team is nobody in there either, on whichever computers they were signed in', async () => {
  await play.zhou.round()
  await play.zhou.link.call('POST', '/api/feishu/project/rounds', { login: 'the-other-computer', me: { key: play.zhou.key, name: '小周' } })
  await removeMember(play.li.link, play.zhou.user.id)
  assert.deepEqual(known(play.zhou.user.id), { people: [], logins: [['', 1], ['', 1]] })
})
