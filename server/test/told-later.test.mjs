/**
 * What an administrator did to somebody while their Orca was closed, who is there though they only read along, and which of
 * what administrators do is written down. Function review of 12-24, 待办和加入 8, 17 and 23.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { teamServer, until } from './team-server.mjs'

const team = teamServer()
const { join } = team
const invited = async (admin, name) => join(name, (await admin.call('POST', '/api/invites')).code)

test('whoever had no Orca open hears once they open it what was done to them, once, and nobody else does; one that is open hears it at once', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await invited(ann, '博'), await invited(ann, '陈')]
  const noticesOf = async (who) => {
    const { heard } = await team.listening(who, '/api/events')
    return () => heard.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  }
  await ann.call('POST', `/api/users/${bob.user.id}/relogin`)
  const toBob = await noticesOf(bob)
  await until(() => toBob().length > 0)
  assert.deepEqual(toBob(), ['管理员 安 给你生成了重新登录的邀请码。用了它，你现在的登录都会失效；如果你没有要过，请问一下 安'])

  const toCat = await noticesOf(cat)
  await ann.call('POST', `/api/users/${cat.user.id}/promote`)
  await until(() => toCat().length > 0)
  const again = await noticesOf(cat)
  await ann.call('POST', `/api/users/${bob.user.id}/promote`)
  await until(() => toBob().length > 1)
  assert.deepEqual([toCat(), again(), toBob().at(-1)], [['管理员 安 把你设为管理员'], [], '管理员 安 把你设为管理员'], 'said once')
})

test('who joined without connecting a computer is online while their Orca is open', async () => {
  const ann = await join('安', 'setup')
  const bob = await invited(ann, '博')
  const isOnline = async () => {
    const [members, overview] = [await ann.call('GET', '/api/users'), await ann.call('GET', '/api/overview')]
    const [one, other] = [members, overview].map((all) => all.find(({ id }) => id === bob.user.id))
    return [one.online, other.online, other.connected]
  }
  assert.deepEqual(await isOnline(), [false, false, 0])
  const stop = new AbortController()
  await new Promise((resolve) => void bob.listen('/api/events', ({ type }) => type === 'connected' && resolve(), stop.signal))
  assert.deepEqual(await isOnline(), [true, true, 0])
  stop.abort()
  await until(async () => !(await isOnline())[0])
})

test('that somebody made an invitation is written down; a code for one’s own computers is nobody’s business', async () => {
  const ann = await join('安', 'setup')
  await ann.call('POST', '/api/invites', { self: true })
  assert.deepEqual((await ann.call('GET', '/api/log')).map(({ text }) => text), [])
  await ann.call('POST', '/api/invites', { self: false })
  assert.deepEqual((await ann.call('GET', '/api/log')).map(({ name, text }) => [name, text]), [['安', '生成了一个邀请码']])
})
