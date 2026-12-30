/** What people asked in a conversation, as places to go to in it. */
import type { Exchange } from './conversation'

export type Question = { id: string; at: number; who: string; text: string }

/** Oldest first, each in one line. */
export const questionsIn = (exchanges: Exchange[]): Question[] => exchanges.flatMap(({ id, at, said }) => {
  if (said.kind !== 'person') return []
  const words = said.parts.map((part) => (part.kind === 'words' ? part.text : '')).join(' ').replace(/\s+/g, ' ').trim()
  return [{ id, at, who: said.isMe ? '我' : said.name, text: words || '一张图片' }]
})

/** The one that is being read about: the last that was asked by then. -1: what is read is from before the first one. */
export const currentOf = (questions: Question[], at: number): number => questions.findLastIndex((question) => question.at <= at)

/** So many marks at most, as in Orca's chat: of more questions, some are left out. */
const MOST_MARKS = 20

/** Those that get a mark: evenly from the first to the last one, the current one always. */
export function marked(questions: Question[], current: number): Question[] {
  if (questions.length <= MOST_MARKS) return questions
  const last = questions.length - 1
  const chosen = new Set(Array.from({ length: MOST_MARKS }, (_, nth) => Math.round((nth * last) / (MOST_MARKS - 1))))
  if (current > 0 && !chosen.has(current)) {
    chosen.delete([...chosen].filter((nth) => nth !== 0 && nth !== last).reduce((near, nth) => (Math.abs(nth - current) < Math.abs(near - current) ? nth : near)))
    chosen.add(current)
  }
  return questions.filter((_, nth) => chosen.has(nth))
}
