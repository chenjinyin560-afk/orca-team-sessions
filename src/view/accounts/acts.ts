/**
 * Reads now and then which of this person's accounts are nearly used up, and puts another one in the place of one. Nobody
 * asked for the first: where it does not work out there is nothing to show, and nothing is said about it.
 */
import type { OtherAccount, Short } from '../../accounts/protocol'
import type { Asker } from '../ask'
import type { Clock } from '../clock'
import { fromOwn, withRecords } from '../logic/records'
import type { Notice, Store } from '../store'
import { doneWords } from './words'

/** Orca itself looks at the limits about this often. */
const READ_EVERY = 5 * 60_000

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  /** Somebody who is in the team looks at the panel. */
  isWanted(): boolean
  tell(tone: Notice['tone'], text: string, way?: Notice['way']): void
}

export function createAccountActs({ store: { get, set }, asker, clock, isWanted, tell }: Needs) {
  let [newest, readAt] = [0, -Infinity]

  async function read(): Promise<void> {
    const mine = ++newest
    readAt = clock.now()
    const answer = await asker.ask('accounts.short')
    const me = get().status.value?.me
    if (mine !== newest || !me) return
    const shorts = answer.ok ? answer.value : []
    // They can be opened and handed over from its row, also before 我的 was looked at.
    const read = shorts.flatMap(({ sessions }) => sessions).map((session) => fromOwn(session, me))
    set(({ accounts, records }) => ({ accounts: { ...accounts, shorts }, records: withRecords(records, read) }))
  }

  /** `short`: what was nearly used up; `other` takes its place. What was chosen can be taken back at once. */
  async function switchAccount(short: Short, other: OtherAccount): Promise<void> {
    if (get().accounts.switching) return
    set(({ accounts }) => ({ accounts: { ...accounts, switching: short.agent.kind }, dialog: null }))
    const answer = await asker.ask('accounts.switch', { agent: short.agent.kind, accountId: other.id })
    // It is another one now, also before Orca is asked again.
    set(({ accounts: { shorts } }) => ({ accounts: { shorts: answer.ok ? shorts.filter(({ agent }) => agent.kind !== short.agent.kind) : shorts, switching: null } }))
    if (!answer.ok) return tell(answer.kind === 'unsure' ? 'warn' : 'danger', `没有换成「${other.name}」账号：${answer.text}`, { name: '再试一次', act: () => void switchAccount(short, other) })
    const before: OtherAccount = { id: short.accountId, name: short.name, left: short.left }
    tell(answer.value.apart.length > 0 ? 'warn' : 'ok', doneWords(short, other, answer.value), { name: '换回来', act: () => void switchAccount({ ...short, accountId: other.id, name: other.name, left: other.left ?? 100 }, before) })
    await read()
  }

  return {
    lookAgain(): void {
      if (isWanted() && clock.now() - readAt >= READ_EVERY) void read()
    },
    acts: {
      switchAccount: (short: Short, other: OtherAccount) => void switchAccount(short, other)
    }
  }
}
