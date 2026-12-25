/** After the server was away: the open conversation has what was said meanwhile, without anyone having told of it. */
import { afterEach, assert, test } from 'orca/testing'
import { fail, joined, NOON, open, opening, sample, session, teamView, type Page } from './kit'
import { pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** A server that goes away and comes back; the worker tells of that, and of nothing else. */
async function openWithServer() {
  const server = { isAway: false, turns: [turn('t1', '先跑测试')], updatedAt: NOON - 60_000 }
  const away = fail('unreachable', '连不上服务器')
  const now = () => session({ updatedAt: server.updatedAt })
  page = await open({
    answers: sample({
      'panel.open': () => (server.isAway ? opening({ ...joined, online: false }, away) : opening(joined, teamView({ sessions: [now()] }))),
      'team.status': () => ({ ...joined, online: !server.isAway }),
      'session.get': () => (server.isAway ? away : now()), 'session.page': () => (server.isAway ? away : pageOf(server.turns))
    })
  })
  await page.click('[data-key="s1"]')
  const turnTo = async (isAway: boolean) => {
    server.isAway = isAway
    await page.post({ what: 'status' })
    await page.tick(1_000)
  }
  const say = (id: string, text: string) => {
    server.turns = [turn(id, text), ...server.turns]
    server.updatedAt += 30_000
  }
  return { turnTo, say }
}

test('who is at the end of the conversation reads what was said while the server was away, and that it could not be read is not said any more', async () => {
  const { turnTo, say } = await openWithServer()
  await turnTo(true)
  await page.post({ what: 'items', sessionId: 's1' })
  await page.tick(1_000)
  assert.ok(page.root.querySelector('.right')!.textContent!.includes('对话没更新到'), page.text())
  say('t2', '断网时说的')
  await turnTo(false)
  assert.ok(page.shows('断网时说的') && !page.shows('没更新到'), page.text())
})

test('who has gone back to read is told that there is more, and keeps their place; with nothing new they are told nothing', async () => {
  const { turnTo, say } = await openWithServer()
  page.panel.acts.moved({ kind: 'scrolled', fromEnd: 400 })
  await turnTo(true)
  await turnTo(false)
  assert.equal(page.shows('有新内容'), false)
  await turnTo(true)
  say('t2', '断网时说的')
  await turnTo(false)
  assert.ok(page.shows('有新内容，回到最新') && !page.shows('断网时说的'), page.text())
})
