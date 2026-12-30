/** What of 飞书项目 could not be read just now, and when it can be read again. How that is said, not-read.ts knows. */
import type { Failure } from '../../../protocol'
import type { Read } from '../../store'
import type { ProjectNeeds } from './asking'
import { isAway, NOTHING_SAID, type ProjectState } from './state'

/** Whatever is read from Feishu with a login. What is not on screen any more is empty there. */
const READS = {
  iterations: ({ iterations }) => iterations, spaces: ({ spaces }) => spaces, defects: ({ defects }) => defects,
  page: ({ open }) => open?.page, comments: ({ open }) => open?.comments, names: ({ open }) => open?.names, history: ({ open }) => open?.history
} satisfies Record<string, (state: ProjectState) => Read<unknown> | null | undefined>
const NAMES = Object.keys(READS) as (keyof typeof READS)[]

export type Failing = { name: keyof typeof READS | 'account'; failure: Failure; isReading: boolean }
/** Whatever else goes wrong is about the one thing that was asked for, and says itself what to do: that somebody may not see a defect, or that the team server is away. */
export const isOfFeishu = (failure: Failure | null | undefined): boolean => failure?.kind === 'no_feishu' || failure?.kind === 'odd_answer'

export function failingIn(state: ProjectState): Failing[] {
  const { account: { value, reading } } = state
  const parts = NAMES.flatMap((name): Failing[] => {
    const read = READS[name](state)
    return read?.failure && isOfFeishu(read.failure) ? [{ name, failure: read.failure, isReading: read.reading }] : []
  })
  return value?.is === 'unreachable' ? [{ name: 'account', failure: value.failure, isReading: reading }, ...parts] : parts
}

/** Whether Feishu has answered something. */
const hasAnswered = (before: ProjectState, now: ProjectState): boolean => (before.account.value?.is === 'unreachable' && now.account.value?.is === 'in') || NAMES.some((name) => {
  const read = READS[name](now)
  return Boolean(read && read.value !== null && read.failure === null && !read.reading && read.value !== READS[name](before)?.value)
})
const hasCut = (state: ProjectState): boolean => failingIn(state).some(({ failure }) => failure.kind === 'no_feishu')

/** For so long it says that it works again. */
const OVER_FOR = 4_000

/**
 * `set` for all that is known of 飞书项目, which sees as well when Feishu can be reached again: then the line that it cannot
 * is over, also for whoever had closed it. `askAnew`: asks whether anybody is signed in. That something was not read can be
 * that thing alone; that answer tells whether it is all of Feishu.
 */
export function seeingWhenRead({ get, set, clock }: ProjectNeeds, askAnew: () => void): ProjectNeeds['set'] {
  return (change) => {
    const before = get()
    set(change)
    const now = get()
    const isIn = now.account.value?.is === 'in'
    const isBack = hasAnswered(before, now)
    if ((isIn && !hasCut(before) && hasCut(now)) || (now.account.value?.is === 'unreachable' && !now.account.reading && isBack)) askAnew()
    if (!isBack || isAway(now)) return
    const { isClosed } = now.notRead
    const isOver = isAway(before) && !isClosed
    if (!isOver && !isClosed) return
    set({ notRead: { ...NOTHING_SAID, isOver } })
    if (isOver) clock.later(OVER_FOR, () => { if (get().notRead.isOver) set({ notRead: NOTHING_SAID }) })
  }
}
