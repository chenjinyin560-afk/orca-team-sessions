/**
 * The words of a draft that an agent put on a computer behind SSH or in WSL (host/cli/words-here.mjs): they lie there until this person
 * opens it. They come by the team server then, which hands them on and keeps nothing; before that it has not seen them.
 * For which kinds this is so, their part of the command says (`staysThere` in host/cli/part.mjs).
 */
import { DRAFT_KINDS } from '../../host/cli/index.mjs'
import { sendable } from '../../host/quotable.mjs'

/** Where they lie. `hostId`: the computer that put the draft, and no other. */
export type There = { hostId: string; name: string }
export type Words = { text: string; params: Record<string, unknown> }
/** Asks one of this person's computers. */
export type AskHost = (hostId: string, method: string, params: object) => Promise<unknown>

const staysThere = (kind: string): string[] | undefined => (Object.hasOwn(DRAFT_KINDS, kind) ? DRAFT_KINDS[kind].staysThere : undefined)

/** What was said of a draft apart from its words, and where those are; null where they came along. */
export function wordsApart(kind: string, params: unknown, hostId: string | null): { params: unknown; there: There | null } {
  if (hostId === null || !staysThere(kind) || params === null || typeof params !== 'object' || !('words' in params)) return { params, there: null }
  const { words, ...rest } = params as { words: unknown }
  return { params: rest, there: { hostId, name: String(words) } }
}

/** Only what is meant to come from there is taken from what comes. */
export async function bringWords(ask: AskHost, kind: string, { hostId, name }: There): Promise<Words> {
  const came = await ask(hostId, 'cli.words', { name }) as Partial<Words> | null
  const params = Object.fromEntries((staysThere(kind) ?? []).map((one) => [one, readable(came?.params?.[one])]))
  return { text: readable(came?.text), params }
}
const readable = (value: unknown): string => sendable(typeof value === 'string' ? value : '').trim()

/** They are kept here now. Whether that is heard there makes no difference: they go there by themselves. */
export const forgetThere = (ask: AskHost, { hostId, name }: There): void => void ask(hostId, 'cli.forgetWords', { name }).catch(() => {})
