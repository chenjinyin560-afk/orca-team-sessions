/** What of 飞书项目 could not be read just now, and when it can be read again. How that is said, not-read.ts knows. */
import type { Failure } from '../../../protocol'
import type { Read } from '../../store'
import type { ProjectNeeds } from './asking'
import { NOTHING_SAID, type ProjectState } from './state'

/** Whatever is read from Feishu with a login, and what it is called. What is not on screen any more is empty there. */
const READS = {
  iterations: ['迭代', ({ iterations }) => iterations], spaces: ['你去过的空间', ({ spaces }) => spaces], defects: ['缺陷', ({ defects }) => defects],
  page: ['这张单', ({ open }) => open?.page], comments: ['评论', ({ open }) => open?.comments], history: ['改动记录', ({ open }) => open?.history]
} satisfies Record<string, [what: string, of: (state: ProjectState) => Read<unknown> | null | undefined]>
const NAMES = Object.keys(READS) as (keyof typeof READS)[]

export type Failing = { name: keyof typeof READS | 'account'; what: string; failure: Failure; isReading: boolean }
/** Whatever else goes wrong is about the one thing that was asked for, and is said there: that somebody may not see a defect, or that the team server is away. */
export const isOfFeishu = (failure: Failure | null | undefined): boolean => failure?.kind === 'no_feishu' || failure?.kind === 'odd_answer'

export function failingIn(state: ProjectState): Failing[] {
  const { account: { value, reading } } = state
  const parts = NAMES.flatMap((name): Failing[] => {
    const [what, of] = READS[name]
    const read = of(state)
    return read?.failure && isOfFeishu(read.failure) ? [{ name, what, failure: read.failure, isReading: read.reading }] : []
  })
  return value?.is === 'unreachable' ? [{ name: 'account', what: '登录状态', failure: value.failure, isReading: reading }, ...parts] : parts
}

/** Whether Feishu has answered something. */
const hasAnswered = (before: ProjectState, now: ProjectState): boolean => (before.account.value?.is === 'unreachable' && now.account.value?.is === 'in') || NAMES.some((name) => {
  const [, of] = READS[name]
  const read = of(now)
  return Boolean(read && read.value !== null && read.failure === null && read.value !== of(before)?.value)
})

/** For so long it says that it works again. */
const OVER_FOR = 4_000

/** `set` for all that is known of 飞书项目, which sees as well when it can be read again: then the line is over, also for whoever had closed it. */
export function seeingWhenRead({ get, set, clock }: ProjectNeeds): ProjectNeeds['set'] {
  return (change) => {
    const before = get()
    set(change)
    const now = get()
    if (failingIn(now).length > 0 || !hasAnswered(before, now)) return
    const { isClosed } = now.notRead
    const isOver = failingIn(before).length > 0 && !isClosed
    if (!isOver && !isClosed) return
    set({ notRead: { ...NOTHING_SAID, isOver } })
    if (isOver) clock.later(OVER_FOR, () => { if (get().notRead.isOver) set({ notRead: NOTHING_SAID }) })
  }
}
