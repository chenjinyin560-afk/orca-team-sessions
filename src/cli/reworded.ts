/**
 * What a draft comes to once this person has written other words into it. For most kinds nothing but the words is
 * different; of a comment, whom Feishu tells is in the words themselves (`counts` and `reworded` in host/cli/part.mjs).
 * What this finds is what stands on the card then, and what is sent.
 */
import { asJson } from '../worker/answers'
import { kindOf, type Ask, type View } from './cards'

type Comes = { effects: string[]; sends: unknown }
type Of = { id: number; kind: string; text: string }
/** On the card as long as nobody knows. */
export const NOT_KNOWN = ['改过 @ 的人，正在核对飞书会通知谁']

export class Reworded {
  readonly #ask: Ask
  /** For each draft, what was found last, and for what. */
  readonly #found = new Map<number, Comes & { seal: string; key: string }>()
  readonly #looking = new Set<number>()

  constructor(ask: Ask) {
    this.#ask = ask
  }

  /** What was made of these words; null as long as nobody has looked. */
  at({ of: { id, kind, text }, card, seal }: View<Of>, words: string): Comes | null {
    const { counts } = kindOf(kind)
    const key = counts?.(words)
    if (key === counts?.(text)) return card
    const found = this.#found.get(id)
    return found?.seal === seal && found.key === key ? found : null
  }

  async look(view: View<Of>, words: string): Promise<Comes> {
    const known = this.at(view, words)
    if (known) return known
    const { of: { id, kind }, card, seal } = view
    const { counts, reworded } = kindOf(kind)
    const ask = this.#ask
    const found = asJson(await reworded!({ text: words, sends: card.sends }, { ask, look: (name, input) => ask(name, input).catch(() => null) })) as Comes
    this.#found.set(id, { ...found, seal, key: counts!(words) })
    return found
  }

  /** One look at a time for each draft, however fast they type. `now`: the words as they are by then, or null when nothing is to be known any more. */
  async keepLooking(id: number, now: () => { view: View<Of>; words: string } | null): Promise<void> {
    if (this.#looking.has(id)) return
    this.#looking.add(id)
    try {
      for (let one = now(); one && !this.at(one.view, one.words); one = now()) await this.look(one.view, one.words)
    } finally {
      this.#looking.delete(id)
    }
  }

  forget(id: number): void {
    this.#found.delete(id)
  }

  clear(): void {
    this.#found.clear()
  }
}
