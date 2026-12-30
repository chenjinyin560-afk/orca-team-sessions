/** How often the card of an answer that is worked on is changed: each time counts towards what all apps of a company may ask of Feishu in a month. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWorkCards } from '../feishu/bot/work-cards.mjs'

/** One question that is worked on, whose card is there already. @returns what the card was changed to, each time */
function atWork(cardId, style = cardId ? 'stream' : 'steps') {
  const changes = []
  const ask = { id: 'a1', botId: 'b1', chatId: 'c1', placeId: 'g1', replyId: 'om_1', cardId, how: 'going', toName: '小李' }
  const cards = createWorkCards({
    records: { ask: () => ask, place: () => ({ id: 'g1', style, color: 'blue', head: '' }) },
    outbox: { quietly: async (work) => work(), change: async (...given) => void changes.push(JSON.stringify(given[3])) },
    standing: { still: () => () => {} }, clientOf: () => ({ putText: async (card, element, words) => void changes.push(words) }),
    log: assert.fail, headOf: () => '小李 的 AI', whereTo: () => ({}), keepTopic: () => {}
  })
  const uses = (name) => cards.progress(ask, { text: '', use: { name, input: {} }, steps: { count: 1, lines: [] }, isWaiting: false })
  const says = (text) => cards.progress(ask, { text, use: null, steps: null, isWaiting: false })
  /** One thing after the other: what it says grows, or it goes from one kind of step to the next, and searches in the end. */
  const looks = (nth) => (cardId ? says(Array.from({ length: nth }, (_, one) => `第 ${one + 1} 段。`).join('')) : uses(nth === 14 ? 'WebSearch' : nth % 2 ? 'Read' : 'Edit'))
  const did = (steps) => cards.progress(ask, { text: '', use: { name: 'Bash', input: {} }, steps, isWaiting: false })
  return { changes, looks, uses, did, last: cardId ? '第 14 段。' : '正在上网查' }
}

// Against: up to 600 requests for ten minutes of work, of the 10 000 that a company has in a month with the free version.
for (const [name, cardId] of [['流式卡片', 'card-1'], ['带步骤', null]]) {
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

// Against: “做了 4 步” to be opened, and nothing in it but how many; and that card in a group where only the answer was wanted (2026-12-29).
test('what was done stands there in one line, with nothing to open; where only the answer is wanted it is a line without a heading and without steps', () => {
  const steps = { count: 4, lines: ['改了 1 个文件', '运行了 3 条命令'] }
  const [withSteps, plain] = ['steps', 'plain'].map((style) => {
    const { changes, did } = atWork(null, style)
    did(steps)
    return changes[0]
  })
  assert.ok(withSteps.includes('做了 4 步：改了 1 个文件，运行了 3 条命令') && !withSteps.includes('collapsible_panel'), withSteps)
  assert.ok(plain.includes('正在运行命令') && !/做了|"header"|collapsible_panel/.test(plain), plain)
})
