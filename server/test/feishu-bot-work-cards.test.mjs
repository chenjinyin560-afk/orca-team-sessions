/** How often the card of an answer that is worked on is changed: each time counts towards what all apps of a company may ask of Feishu in a month. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWorkCards } from '../feishu/bot/work-cards.mjs'

/** One question that is worked on, whose card is there already. @returns what the card was changed to, each time */
function atWork(cardId) {
  const changes = []
  const ask = { id: 'a1', botId: 'b1', chatId: 'c1', placeId: 'g1', replyId: 'om_1', cardId, how: 'going', toName: '小李' }
  const cards = createWorkCards({
    records: { ask: () => ask, place: () => ({ id: 'g1', style: cardId ? 'stream' : 'steps', color: 'blue', head: '' }) },
    outbox: { quietly: async (work) => work(), change: async (...given) => void changes.push(JSON.stringify(given[3])) },
    standing: { still: () => () => {} }, clientOf: () => ({ putText: async (card, element, words) => void changes.push(words) }),
    log: assert.fail, headOf: () => '小李 的 AI', whereTo: () => ({}), keepTopic: () => {}
  })
  const uses = (name) => cards.progress(ask, { text: '', use: { name, input: {} }, steps: { count: 1, lines: [] }, isWaiting: false })
  const says = (text) => cards.progress(ask, { text, use: null, steps: null, isWaiting: false })
  /** One thing after the other: what it says grows, or it goes from one kind of step to the next, and searches in the end. */
  const looks = (nth) => (cardId ? says(Array.from({ length: nth }, (_, one) => `第 ${one + 1} 段。`).join('')) : uses(nth === 14 ? 'WebSearch' : nth % 2 ? 'Read' : 'Edit'))
  return { changes, looks, uses, last: cardId ? '第 14 段。' : '正在上网查' }
}

// Against: up to 600 requests for ten minutes of work, of the 10 000 that a company has in a month with the free version.
for (const [name, cardId] of [['流式卡片', 'card-1'], ['分步折叠', null]]) {
  test(`${name}: fourteen changes within five seconds are one of the card, and the last of them stands there`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 24) })
    const { changes, looks, last } = atWork(cardId)
    looks(1)
    assert.equal(changes.length, 1, 'the first is there at once')
    for (let nth = 2; nth <= 14; nth++) {
      t.mock.timers.tick(350)
      looks(nth)
    }
    assert.equal(changes.length, 1)
    t.mock.timers.tick(449)
    assert.equal(changes.length, 1)
    t.mock.timers.tick(1)
    assert.equal(changes.length, 2)
    assert.ok(changes[1].includes(last), changes[1])
    t.mock.timers.tick(60_000)
    assert.equal(changes.length, 2, 'nothing new came')
  })
}

// Against: the card said for minutes what had been over within the same few seconds.
test('it does something else for a moment and goes on as before: the card stays as it is, and does not say later what is over', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 24) })
  const { changes, uses } = atWork(null)
  for (const name of ['Read', 'Edit', 'Read']) {
    uses(name)
    t.mock.timers.tick(1_000)
  }
  t.mock.timers.tick(60_000)
  assert.equal(changes.length, 1)
  assert.ok(changes[0].includes('正在看文件'), changes[0])
})
