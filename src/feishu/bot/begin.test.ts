/**
 * A question begins one agent, whatever goes wrong after that: only what was surely not begun may be done on another
 * computer of this person's.
 * Against: Codex 13 of the first review of the bots.
 */
import { assert, test } from 'orca/testing'
import type { Handing, Ready, Sent } from '../../hand-to-session'
import { BegunError } from '../../worker/begun'
import type { Parts } from '../../worker/parts'
import { Beginning } from './begin'

type Does = { workspaceId?: string | null; state?: Ready['state']; why?: string; isNamed?: boolean; share?: () => Promise<{ sharedId: string | null }> }

/** What happens, in its order: `claim`, `hand`, `drop`, `share`. */
function here({ workspaceId = 'w1', state = 'sent', why, isNamed = true, share = async () => ({ sharedId: 's1' }) }: Does = {}) {
  const [happened, handed]: [string[], Handing[]] = [[], []]
  let tell: (sent: Sent) => void = () => {}
  const parts = {
    hands: {
      whenSent(listener: (sent: Sent) => void) { tell = listener },
      async hand(what: Handing) {
        happened.push('hand')
        handed.push(what)
        const ready = { ...what, id: 'h', at: 1, along: [], state, why } as unknown as Ready
        if (isNamed) queueMicrotask(() => tell({ ready, place: { agent: { kind: 'codex', name: 'Codex' }, title: '', session: { sessionId: 'one' }, hostId: 'h1' } } as unknown as Sent))
        return ready
      },
      async drop() { happened.push('drop') }
    },
    team: { async ask(hostId: string, method: string, params: object) { happened.push(`${method} ${hostId} ${JSON.stringify(params)}`); return share() } }
  } as unknown as Pick<Parts, 'hands' | 'team'>
  return { happened, handed, beginning: new Beginning(parts, { all: async () => ({ workspaces: [], workspaceId }) }), claim: async () => { happened.push('claim') } }
}
const QUESTION = { title: '订单群 问的', text: '【小王】怎么退款' }

test('it is asked for right before the agent is started, and shared with nobody but its owner', async () => {
  const { beginning, claim, happened, handed } = here()
  assert.deepEqual(await beginning.begin(QUESTION, claim), { sharedId: 's1' })
  assert.deepEqual(happened, ['claim', 'hand', 'share h1 {"sessionId":"codex:one","access":{"visibility":"people","role":"view","grants":[]},"askFirst":true}'])
  assert.deepEqual([handed[0].words, handed[0].into, handed[0].send], ['【小王】怎么退款', { newIn: 'w1' }, true])
})

test('its owner has nothing open in Orca where it could begin: whoever asks hears what is to be done, and nothing is started', async () => {
  const { beginning, claim, happened } = here({ workspaceId: null })
  await assert.rejects(beginning.begin(QUESTION, claim), /主人的 Orca 里没有能用的工作区/)
  assert.deepEqual(happened, [])
})

test('the server does not want it any more: nothing is started', async () => {
  const { beginning, happened } = here()
  await assert.rejects(beginning.begin(QUESTION, async () => { throw new Error('这里已经不由它来答') }))
  assert.deepEqual(happened, [])
})

test('it surely did not begin: another computer may do it, and nothing is left in the box of this one', async () => {
  const { beginning, claim, happened } = here({ state: 'failed', why: '没有工作区' })
  await assert.rejects(beginning.begin(QUESTION, claim), (error) => error instanceof Error && !(error instanceof BegunError) && error.message.includes('没有工作区'))
  assert.deepEqual(happened, ['claim', 'hand', 'drop'])
})

test('it began, and cannot be brought to the server: no other computer does it once more', async () => {
  const { beginning, claim } = here({ share: async () => ({ sharedId: null }) })
  await assert.rejects(beginning.begin(QUESTION, claim), (error) => error instanceof BegunError && error.code === 'unsure')
})
