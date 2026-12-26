/**
 * Whether a reader stays with the newest words of a conversation. Who is there sees what comes in; who has gone back
 * to read keeps their place, hears that there is more, and gets to it by asking or by going down to the end.
 */

/** `atNewest`: after each drawing, the end of the conversation is shown. `news`: more was said that is not read yet. */
export type Following = { atNewest: boolean; news: boolean }

/** A session opens at what was said last. */
export const START: Following = { atNewest: true, news: false }

/** Closer to the end than this, in pixels, is at the end. */
const NEAR = 8

/**
 * `scrolled`: the reader moved the conversation; `fromEnd` is how much of it is below what they see. `changed`: more
 * was said in the session. `more`: they asked for more of what was said already, as the page before or all of a long
 * text; a page that is read by itself moves nobody. `toNewest`: they asked for the newest words, or sent some of their own.
 */
export type Moved = { kind: 'scrolled'; fromEnd: number } | { kind: 'changed' | 'more' | 'toNewest' }

/** @returns `read`: the newest page is to be read now, and shown in the place of the one that is */
export function follow(now: Following, moved: Moved): { next: Following; read: boolean } {
  if (moved.kind === 'more') return { next: { ...now, atNewest: false }, read: false }
  if (moved.kind === 'changed') return now.atNewest ? { next: now, read: true } : { next: { ...now, news: true }, read: false }
  const atNewest = moved.kind !== 'scrolled' || moved.fromEnd < NEAR
  return atNewest ? { next: START, read: now.news } : { next: { ...now, atNewest }, read: false }
}

/** What the button that leads to the end says; nothing for whoever is there. */
export const wayToNewest = ({ atNewest, news }: Following): string => (atNewest ? '' : news ? '有新内容，回到最新' : '回到最新')
