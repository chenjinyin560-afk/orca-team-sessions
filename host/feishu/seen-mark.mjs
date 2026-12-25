/**
 * What shows that somebody's computer really read a defect in Feishu Project: made of its number, its title and the moment
 * it was changed last, which nobody knows who only knows the number.
 */
import { createHash } from 'node:crypto'

/** To the second: a list and a page of the same defect give its time with other precision. @param {{ number: string, title: string, updatedAt: number }} defect */
export const seenMark = ({ number, title, updatedAt }) => createHash('sha256').update(JSON.stringify([number, title, Math.floor(updatedAt / 1_000)])).digest('hex').slice(0, 32)
