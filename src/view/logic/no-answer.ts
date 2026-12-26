/** Why an agent gave no answer, for whoever reads the session: its owner can do something about it, a colleague waits until they have. */
import { noAnswerIn, wordsFor } from '../../../host/no-answer.mjs'
import type { NoAnswer, Shortened } from '../../protocol'
import { atTime } from './time'

/** `owner`: whose session it is, '' for this person's own. */
export type NotAnswered = { kind: 'failed'; id: string; why: NoAnswer; owner: string } & Shortened

/** Each without its end. `is`: '' where only the agent's own words tell; then nobody knows what helps either. */
export function whyNot({ why, owner }: Pick<NotAnswered, 'why' | 'owner'>, now: number, { isTrying = false } = {}): { is: string; next: string } {
  return wordsFor(why, { now, owner, isTrying, clock: atTime }) ?? { is: '', next: '' }
}

/** The same for a list, in a few words. @param said the words of the agent's own program */
export const whyNotInShort = (said: string): string => `没能回答：${whyNot({ why: noAnswerIn(said, NaN), owner: '' }, 0).is || said}`
