/** Somebody is removed from the team who has all that there is to have: what they share, a bot that answers in a group, and an iteration that is told of there. All of it goes, or nothing does. */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { SPACE, SPRINT } from '../../test/fake-meegle.mjs'
import { botTeam } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)

/** On the server's database, beside it. */
function beside(work) {
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  try {
    return work(db)
  } finally {
    db.close()
  }
}

const HELD = ['sessions', 'items', 'grants', 'feishu_bots', 'feishu_bot_places', 'feishu_bot_asks', 'feishu_project_subs']
const held = () => beside((db) => Object.fromEntries(HELD.map((table) => [table, db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n])))

test('86 号：小李 removes 小王, and one thing of his cannot be deleted: nothing is, whichever it is, and he and all of his go on as before; once it can be, all of it is gone in one', async () => {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await wang.session('订单', { access: { visibility: 'people', role: 'view', grants: [{ userId: zhou.id, role: 'view' }] } })
  const bot = await play.bot(wang, '小王的助手')
  const chat = await bot.group('支付群', [li, wang, zhou])
  await bot.connects(chat, orders)
  assert.equal(await bot.answered(bot.asks(zhou, chat, '以前问的')), '「订单」答：以前问的')
  await wang.link.call('POST', '/api/feishu/project/subs', { space: SPACE.key, iteration: SPRINT, name: '第一个迭代', link: '', id: null, kind: 'group', edit: { chat: chat.id, bot: bot.id } })
  const before = held()
  assert.ok(HELD.every((table) => before[table] > 0), JSON.stringify(before))
  assert.deepEqual(await li.link.call('GET', `/api/users/${wang.id}/leaving`), { sessions: 1, bots: 1, hasSubs: true })
  const removing = () => removeMember(li.link, wang.id)
  const isThere = async () => (await li.link.call('GET', '/api/users')).some(({ id }) => id === wang.id)

  for (const [when, table] of [['DELETE', 'sessions'], ['DELETE', 'feishu_bots'], ['DELETE', 'feishu_project_subs'], ['INSERT', 'deeds']]) {
    beside((db) => db.exec(`CREATE TRIGGER in_the_way BEFORE ${when} ON ${table} BEGIN SELECT RAISE(ABORT, 'not this one'); END`))
    await assert.rejects(removing(), undefined, table)
    beside((db) => db.exec('DROP TRIGGER in_the_way'))
    assert.deepEqual([held(), await isThere(), (await zhou.link.call('GET', '/api/sessions')).map(({ title }) => title)], [before, true, ['订单']], table)
  }
  assert.equal(await bot.answered(bot.asks(zhou, chat, '还在答吗')), '「订单」答：还在答吗', 'the bot was not let go, nor his computer')

  await removing()
  assert.deepEqual([held(), await isThere(), await zhou.link.call('GET', '/api/sessions')], [Object.fromEntries(HELD.map((table) => [table, 0])), false, []])
  const after = bot.asks(zhou, chat, '走了以后问的')
  await play.never(() => bot.says(after).length > 0, 10)
})
