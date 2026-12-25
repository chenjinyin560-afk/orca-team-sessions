/** What a session is called that is only on this computer: the team server does not know it, and its owner reads it all the same. */
import { assert, test } from 'orca/testing'
import type { Parts } from '../../worker/parts'
import { Titles } from './titles'

const WORDS = '你电脑上的一个会话'
/** `titles`: by the name of the session, as this computer lists them now; null: it cannot. */
function computer(titles: Record<string, string> | null) {
  const one = { titles, asked: 0, now: 0 }
  const parts = { orca: { log() {} }, team: { hostId: 'h1' }, computers: { async allSessions() {
    one.asked++
    if (!one.titles) throw new Error('读不到')
    return { sessions: Object.entries(one.titles).map(([id, title]) => ({ id, title })) }
  } } } as unknown as Parts
  return { one, titles: new Titles(parts, () => one.now) }
}
const page = (here: string) => ({ groups: [{ id: 'g1', answerer: { key: 'here:x', here, title: WORDS } }, { id: 'g2', answerer: null }], log: [{ answerer: { key: 's1', title: '共享的' } }] })

test('its title stands wherever the server says which one it is, and nothing else is changed', async () => {
  const { titles } = computer({ own: '只在这里的' })
  const { groups, log } = await titles.put(page('own'))
  assert.deepEqual([groups[0].answerer!.title, groups[1].answerer, log[0].answerer.title], ['只在这里的', null, '共享的'])
})

test('it is on another computer of theirs, or this one cannot say it: the words of the server stay', async () => {
  for (const known of [{ own: '只在这里的' }, null]) assert.equal((await computer(known).titles.put(page('elsewhere'))).groups[0].answerer!.title, WORDS)
})

test('this computer is asked only where there is such a one, and not each time; one that has come since is looked for soon', async () => {
  const { one, titles } = computer({ own: '只在这里的' })
  await titles.put({ log: [{ answerer: { key: 's1', title: '共享的' } }] })
  assert.equal(one.asked, 0)
  await Promise.all([titles.put(page('own')), titles.put(page('own'))])
  await titles.put(page('own'))
  assert.equal(one.asked, 1)
  one.titles = { own: '改过名的', later: '后来的' }
  one.now += 3_000
  assert.equal((await titles.put(page('later'))).groups[0].answerer!.title, '后来的')
  one.now += 1_000
  assert.equal((await titles.put(page('own'))).groups[0].answerer!.title, '改过名的')
  assert.equal(one.asked, 2)
})
