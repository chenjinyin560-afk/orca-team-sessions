/** Why an agent gave no answer, for whoever reads the session: its owner can do something about it, a colleague waits until they have. */
import { noAnswerIn, wordsFor } from '../../../host/no-answer.mjs'
import type { NoAnswer, Shortened } from '../../protocol'
import { atTime } from './time'

/** `owner`: whose session it is, '' for this person's own. */
export type NotAnswered = { kind: 'failed'; id: string; why: NoAnswer; owner: string } & Shortened

/** Each without its end. `is`: '' where only the agent's own words tell; then nobody knows what helps either. */
export function whyNot({ why, owner }: Pick<NotAnswered, 'why' | 'owner'>, now: number): { is: string; next: string } {
  const told = wordsFor(why)
  if (!told) return { is: '', next: '' }
  const { resetsAt } = why
  if (resetsAt !== null && resetsAt <= now) return { is: `${told.is}，${atTime(resetsAt, now)} 已经恢复`, next: '现在再发一次就行' }
  if (resetsAt !== null) return { is: `${told.is}，${atTime(resetsAt, now)} 恢复`, next: owner ? '等恢复了再发一次' : told.next }
  return { is: told.is, next: owner ? `要等 ${owner} 在自己的电脑上弄好，再发一次` : told.next }
}

/** The same for a list, in a few words. @param said the words of the agent's own program */
export const whyNotInShort = (said: string): string => `没能回答：${wordsFor(noAnswerIn(said, NaN))?.is ?? said}`
