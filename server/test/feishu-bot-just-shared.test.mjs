/**
 * Its owner shares a session, or stops sharing it, while a question from Feishu is with it. That is the same session as before:
 * the question has its answer where it was asked, once, and is not to be asked again, or its agent would do it twice.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
/** What is said of a question that nobody answers any more, as somebody else does there. */
const VOID = '这一句作废'

/** What its owner does in the middle, and as what it begins. */
const CHANGES = {
  'shares it': { isHere: true, change: (orders) => orders.upload() },
  'stops sharing it': { isHere: false, change: (orders) => orders.stopsSharing() }
}

/** 小李 has a session that is their own bot's; 小王 and 小周 are in a group with it. Each answer says how often the session was told something by then. */
async function scene({ isHere = false, access } = {}) {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await li.session('订单', { isHere, ...(access && { access }) })
  orders.answersWith = (question) => `「订单」答：${question}（${orders.heard.length + orders.copies.length}）`
  const bot = await play.bot(li)
  /** The agent is at the last question, and will be until `goesOn`. */
  const isAtWork = () => play.soon(async () => orders.state === 'working' && (!orders.id || (await li.link.call('GET', `/api/sessions/${orders.id}`)).state === 'working'))
  /** The bots know it by now as what it is since the change. */
  const isNoted = () => play.soon(async () => {
    const { groups, people } = await bot.page()
    const known = [...groups, ...people].map(({ answerer }) => answerer).filter(Boolean)
    return known.length > 0 && known.every(({ key, here }) => (orders.id ? key === orders.id : here === orders.sourceId))
  })
  const isAnsweredOnce = async (asked, answer) => {
    assert.equal(await bot.answered(asked), answer)
    await play.never(() => bot.answers(asked).length !== 1 || bot.says(asked).some((said) => said.includes(VOID)), 10)
  }
  return { li, wang, zhou, orders, bot, isAtWork, isNoted, isAnsweredOnce }
}

for (const [what, { isHere, change }] of Object.entries(CHANGES)) {
  // Against: 小李 shared the session that answers them in private, asked at once, and read “这一句作废”, though their agent was at it.
  test(`21 号：its owner ${what} while it is at what they asked in private: that is answered, and not with what it said to the same words before`, async () => {
    const { li, orders, bot, isAtWork, isNoted, isAnsweredOnce } = await scene({ isHere })
    await bot.privately(li, orders)
    await isAnsweredOnce(bot.asks(li, null, '再跑一遍'), '「订单」答：再跑一遍（1）')
    orders.holds()
    const asked = bot.asks(li, null, '再跑一遍')
    await play.soon(() => orders.heard.length === 2)
    await isAtWork()
    await change(orders)
    await isNoted()
    orders.goesOn()
    await isAnsweredOnce(asked, '「订单」答：再跑一遍（2）')
    await isAnsweredOnce(bot.asks(li, null, '再跑一遍'), '「订单」答：再跑一遍（3）')
    assert.equal(orders.heard.length, 3)
  })

  test(`2 号、21 号：nobody knows whether what they asked got into it, and its owner ${what}: 再发一次 brings it to where the session is now, whose computer hears when it was tried, and it is answered once`, async () => {
    const { li, orders, bot, isNoted, isAnsweredOnce } = await scene({ isHere })
    await bot.privately(li, orders)
    await isAnsweredOnce(bot.asks(li, null, '先问一句'), '「订单」答：先问一句（1）')
    assert.equal(orders.ago, undefined)
    const { takes } = orders
    orders.takes = () => { throw Object.assign(new Error('打到一半断了'), { code: 'unsure' }) }
    const asked = bot.asks(li, null, '说不准的')
    await play.soon(() => bot.says(asked).some((said) => said.includes('不确定送到没有')))
    await change(orders)
    await isNoted()
    orders.takes = takes
    await bot.presses(li, asked, '再发一次')
    await isAnsweredOnce(asked, '「订单」答：说不准的（2）')
    assert.ok(orders.ago >= 0, String(orders.ago))
  })

  // Against: the same in a group.
  test(`21 号：its owner ${what} while it does something for a group, and another question waits behind that: each has its own answer`, async () => {
    const { li, wang, zhou, orders, bot, isAtWork, isNoted, isAnsweredOnce } = await scene({ isHere })
    const chat = await bot.group('订单群', [li, wang, zhou], { session: orders, hands: true })
    orders.holds()
    const one = bot.asks(wang, chat, '改一下')
    await play.soon(() => orders.heard.length === 1)
    await isAtWork()
    const two = bot.asks(zhou, chat, '再改一处')
    await play.soon(() => bot.says(two).some((said) => said.includes('前面还有 1 句')))
    await change(orders)
    await isNoted()
    assert.equal(orders.heard.length, 1)
    orders.goesOn()
    await isAnsweredOnce(one, '「订单」答：改一下（1）')
    await isAnsweredOnce(two, '「订单」答：再改一处（2）')
    assert.ok(!play.feishu.messagesIn(chat).some((said) => said.includes(VOID)))
  })

  test(`21 号：its owner ${what} while a copy of it answers a group: that answer gets there`, async () => {
    const { li, wang, orders, bot, isNoted, isAnsweredOnce } = await scene({ isHere })
    const chat = await bot.group('订单群', [li, wang], { session: orders })
    orders.holds()
    const asked = bot.asks(wang, chat, '怎么退款')
    await play.soon(() => orders.copies.length === 1)
    await change(orders)
    await isNoted()
    orders.goesOn()
    await isAnsweredOnce(asked, '「订单」答：怎么退款（1）')
    assert.deepEqual([orders.copies.length, orders.heard.length], [1, 0])
  })

  test(`21 号：its owner ${what} while an answer of it stands in line behind another message: it goes out`, async () => {
    const { li, wang, orders, bot, isNoted, isAnsweredOnce } = await scene({ isHere })
    const chat = await bot.group('订单群', [li, wang], { session: orders })
    const before = play.feishu.hold(({ method, path }) => method === 'POST' && /\/reply$/.test(path))
    const first = bot.asks(wang, chat, '在前面的')
    await before.reached
    const second = bot.asks(wang, chat, '在后面的')
    await play.soon(async () => (await bot.page()).log.find(({ words }) => words === '在后面的')?.how === 'unsent')
    await change(orders)
    await isNoted()
    before.release()
    await isAnsweredOnce(first, '「订单」答：在前面的（1）')
    await isAnsweredOnce(second, '「订单」答：在后面的（2）')
  })

  test(`21 号：its owner ${what} while a question is on its way into it, as it is being opened for that: it gets there once, and is answered`, async () => {
    const { li, orders, bot, isNoted, isAnsweredOnce } = await scene({ isHere })
    await bot.privately(li, orders)
    await orders.closes()
    const { opens } = orders
    let [isOpening, open] = [false, () => {}]
    const isOpen = new Promise((resolve) => { open = resolve })
    orders.opens = async (how) => {
      isOpening = true
      await isOpen
      return opens(how)
    }
    const asked = bot.asks(li, null, '接着改')
    await play.soon(() => isOpening)
    await change(orders)
    await isNoted()
    open()
    await isAnsweredOnce(asked, '「订单」答：接着改（1）')
    assert.deepEqual([orders.heard.length, orders.copies.length], [1, 0])
  })
}

// Against: a question that quotes an answer goes to the session that gave it, which may answer nowhere else any more.
test('21 号：its owner stops sharing a session that answers nowhere, while it is at the one question that quotes it: that is answered', async () => {
  const { li, orders, bot, isAtWork, isAnsweredOnce } = await scene()
  await bot.privately(li, orders)
  const first = bot.asks(li, null, '先问订单')
  await bot.answered(first)
  await bot.privately(li, await li.session('登录'))
  orders.holds()
  const asked = bot.asks(li, null, '引用订单答的那句', { quotes: bot.answerTo(first) })
  await play.soon(() => orders.heard.length === 2)
  await isAtWork()
  await orders.stopsSharing()
  orders.goesOn()
  await isAnsweredOnce(asked, '「订单」答：引用订单答的那句（2）')
})

test('its owner stops sharing it while a question waits in Orca behind their own words: what somebody asked whom they have let in there goes in and is answered', async () => {
  const { li, wang, orders, bot, isNoted, isAnsweredOnce } = await scene()
  const chat = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  orders.holds()
  orders.ownerSays('主人在做的事')
  const asked = bot.asks(wang, chat, '排着的')
  await play.soon(() => orders.cards.length === 1 && bot.says(asked).some((said) => said.includes('正在做别的')))
  await orders.stopsSharing()
  await isNoted()
  orders.goesOn()
  await isAnsweredOnce(asked, '「订单」答：排着的（2）')
})

// What a colleague has waiting in a session that is not shared with them any more, is taken out there.
test('the same with what a colleague asked who could write there themselves: their Orca takes that out, so it is not in, and whoever asked reads so', async () => {
  const { li, wang, orders, bot } = await scene()
  await orders.share({ visibility: 'team', role: 'view', ...mayWrite(wang) })
  const chat = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  orders.holds()
  orders.ownerSays('主人在做的事')
  const asked = bot.asks(wang, chat, '排着的')
  await play.soon(() => orders.cards.length === 1 && bot.says(asked).some((said) => said.includes('正在做别的')))
  await orders.stopsSharing()
  await play.soon(() => bot.says(asked).some((said) => said.includes('主人撤回了这句')))
  orders.goesOn()
  await play.never(() => bot.answers(asked).length > 0 || bot.says(asked).some((said) => said.includes(VOID)))
  assert.deepEqual(orders.heard, ['主人在做的事'])
})

test('its owner has stopped the agent, a question waits until they have it go on, and they stop sharing it: the question does not get in, and whoever asked reads so', async () => {
  const { li, wang, orders, bot } = await scene()
  const chat = await bot.group('订单群', [li, wang], { session: orders, hands: true })
  await orders.stops()
  const asked = bot.asks(wang, chat, '停下以后问的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('他点“继续”以后才轮到')))
  await orders.stopsSharing()
  await play.soon(() => bot.says(asked).some((said) => said.includes('主人撤回了这句')))
  await play.never(() => orders.heard.length > 0 || bot.says(asked).some((said) => said.includes(VOID)))
})
