/** What is taken out of the rows of a chat of Orca's (`agent-session-journal-types.ts` in its source): when each turn went on, and the words being written now. */

type TurnBody = { state?: string; startedAt?: number; completedAt?: number; durationMs?: number; outcome?: string }
export type Row = {
  itemId: string
  observedAt: number
  /** A helper of the agent said or did it. */
  agentId?: string
  turnScope?: { kind: string; turnItemId?: string }
  body: TurnBody & { kind: string; role?: string; blocks?: { type: string; text?: string }[] }
}
export type Page = { items?: Row[]; latestTurn?: { itemId: string; turn: TurnBody } | null }
/** `to`: not there as long as it goes on, or where nobody saw its end. `how`: Orca's own word for how it ended. */
export type Turn = { from: number; to?: number; how?: string }
/** `at`: when it began to be written. */
export type Saying = { at: number; text: string } | null

/** What is being written ends in the middle of a word, and that may be the beginning of the name of a folder, which others are to read as another one: it comes once it is whole. */
const HALF_A_WORD = /[^\s\u3000-\u9fff\uff00-\uffef]+$/u

const turnOf = ({ state, startedAt, completedAt, durationMs, outcome }: TurnBody): Turn | null => {
  if (!startedAt) return null
  const to = completedAt ?? (durationMs === undefined ? undefined : startedAt + durationMs)
  return { from: startedAt, ...(state !== 'running' && to !== undefined && { to }), ...(state !== 'running' && outcome && { how: outcome }) }
}

/** By the name of each, the oldest first. The last one is told of also where its row is not among these. */
export function turnsIn({ items = [], latestTurn }: Page): [string, Turn][] {
  const rows = items.filter(({ body, agentId }) => body.kind === 'turn' && !agentId).map(({ itemId, body }) => ({ itemId, turn: body as TurnBody }))
  return [...rows, ...(latestTurn ? [latestTurn] : [])].flatMap(({ itemId, turn }) => {
    const known = turnOf(turn)
    return known ? [[itemId, known] as [string, Turn]] : []
  })
}

/**
 * The last thing that the agent says in the turn that goes on, or has just ended. `isOpen`: more of it may come. Only some agents' rows say
 * themselves whether they are whole; of the others it is taken that nothing more comes once something else stands behind it.
 */
export function sayingIn({ items = [], latestTurn }: Page): (NonNullable<Saying> & { isOpen: boolean }) | null {
  if (!latestTurn) return null
  const own = items.filter(({ body, agentId }) => body.kind !== 'turn' && !agentId)
  const row = own.findLast(({ body, turnScope }) => body.kind === 'message' && body.role === 'assistant' && (turnScope?.turnItemId ?? latestTurn.itemId) === latestTurn.itemId)
  if (!row) return null
  const isOpen = latestTurn.turn.state === 'running' && row.body.state !== 'completed' && row === own.at(-1)
  const all = (row.body.blocks ?? []).flatMap(({ type, text }) => (type === 'text' && text ? [text] : [])).join('\n\n')
  const text = isOpen ? all.replace(HALF_A_WORD, '') : all
  return text.trim() === '' ? null : { at: row.observedAt, text, isOpen }
}
