/**
 * What an Orca Bot said to the words that it was asked, and to no others; and that it is clean before it leaves this computer.
 * Against: Codex 10, 12 and 13 of the first review of the bots.
 */
import { homedir } from 'node:os'
import { assert, test } from 'orca/testing'
import { OrcaCommandError, type askOrca } from '../../orca-command'
import { BegunError } from '../../worker/begun'
import { OrcaBots } from './orca-bots'

const user = (text: string) => ({ kind: 'message', role: 'user', text })
const bot = (text: string, more = {}) => ({ kind: 'message', role: 'assistant', text, ...more })
const isBegun = (error: unknown) => error instanceof BegunError
const ASKED = { bot: 'b1', chat: 'c1', title: '订单群：怎么退款', text: '怎么退款\n（这一句是从飞书里来的。）' }

/** `says`: what Orca answers to each of its commands, by the first two words. */
function here(says: Record<string, unknown> = {}) {
  const asked: string[] = []
  const all: Record<string, unknown> = {
    'bot list': { bots: [{ id: 'b1', name: '秘书' }, { id: 'b2', name: '停着的', paused: true }] }, 'agent send': { status: 'accepted', receipt: { requestId: 'r1' } }, 'agent wait': { status: 'done', outcome: 'success' },
    'agent read': { state: 'done', entries: [] }, 'orchestration send': { message: { to_handle: 'orca_session_id:c2' } }, ...says
  }
  const ask = (async (...words: string[]) => {
    const name = words.slice(0, 2).join(' ')
    asked.push(name)
    const said = all[name]
    if (said instanceof Error) throw said
    return said
  }) as unknown as typeof askOrca
  return { asked, bots: new OrcaBots(ask, () => {}), claim: async () => { asked.push('claim') } }
}

test('somebody else asked the same Bot before its answer is read: each gets what was said to their own words', async () => {
  const entries = [user('怎么退款（这一句是从飞书里来的。）'), { kind: 'tool', name: 'Read' }, bot('点退款按钮'), user('怎么改地址'), bot('去订单页改')]
  const { bots, claim } = here({ 'agent read': { state: 'done', entries } })
  assert.deepEqual(await bots.ask(ASKED, claim), { chat: 'c1', text: '点退款按钮', uses: [{ name: 'Read' }] })
  assert.equal((await bots.ask({ ...ASKED, text: '怎么改地址' }, claim)).text, '去订单页改')
})

test('its owner said something else before the Bot had answered, or these words are nowhere: that is said, and no other answer is taken for it', async () => {
  const between = here({ 'agent read': { state: 'done', entries: [user('怎么退款（这一句是从飞书里来的。）'), user('先别管这个'), bot('好的，不管了')] } })
  await assert.rejects(between.bots.ask(ASKED, between.claim), /接着跟这个 Bot 说了别的/)
  const nowhere = here({ 'agent read': { state: 'done', entries: [user('别的'), bot('别的回答')] } })
  await assert.rejects(nowhere.bots.ask(ASKED, nowhere.claim), /没认出/)
})

test('a password and the folder of this account do not leave the computer', async () => {
  const { bots, claim } = here({ 'agent read': { state: 'done', entries: [user('怎么退款（这一句是从飞书里来的。）'), bot(`密码是 hunter2-Zx81Kq77，在 ${homedir()}/shop/.env`)] } })
  const { text } = await bots.ask(ASKED, claim)
  assert.ok(!text.includes('hunter2-Zx81Kq77') && !text.includes(homedir()))
  assert.match(text, /~\/shop\/\.env/)
})

test('all Bots of this Orca are named, also the paused ones; to be asked something only the others are offered', async () => {
  assert.deepEqual(await here().bots.all(), { bots: [{ id: 'b1', name: '秘书', isPaused: false }, { id: 'b2', name: '停着的', isPaused: true }], why: '' })
  assert.deepEqual(await here().bots.list(), { bots: [{ id: 'b1', name: '秘书' }], why: '' })
  for (const [error, why] of [[new OrcaCommandError('unknown', 'unknown command bot'), /要更新 Orca/], [new OrcaCommandError('failed', 'no word'), /没能问到/]] as const) {
    const said = await here({ 'bot list': error }).bots.all()
    assert.equal(said.bots, null)
    assert.match(said.why, why)
  }
})

test('the Bot is not here, or paused: another computer may have it, and nothing is claimed', async () => {
  for (const id of ['b2', 'b3']) {
    const { bots, claim, asked } = here()
    await assert.rejects(bots.ask({ ...ASKED, bot: id }, claim), (error) => !isBegun(error))
    assert.deepEqual(asked, ['bot list'])
  }
})

test('once it has the question nobody else is asked, and neither when nobody knows whether it has', async () => {
  const stops = here({ 'agent wait': { status: 'done', outcome: 'failed' } })
  await assert.rejects(stops.bots.ask(ASKED, stops.claim), isBegun)
  assert.deepEqual(stops.asked.slice(0, 3), ['bot list', 'claim', 'agent send'])
  for (const code of ['cut_off', 'failed']) {
    const unsure = here({ 'agent send': new OrcaCommandError(code, 'no word') })
    await assert.rejects(unsure.bots.ask(ASKED, unsure.claim), isBegun)
    assert.ok(!unsure.asked.includes('orchestration send'), 'and it is not said a second time in another chat')
  }
})

test('the chat of before was closed: the question goes into a new one', async () => {
  const { bots, claim } = here({ 'agent send': new OrcaCommandError('agent_unknown', 'gone'), 'agent read': { state: 'done', entries: [user('订单群：怎么退款 怎么退款（这一句是从飞书里来的。）'), bot('点退款按钮')] } })
  assert.deepEqual(await bots.ask(ASKED, claim), { chat: 'c2', text: '点退款按钮', uses: [] })
})
