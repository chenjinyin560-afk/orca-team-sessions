/**
 * What this person wrote into sessions and is nowhere but in this panel: the words in each box, and the messages that the
 * worker is not known to have. It is kept apart from where they were in the panel (kept.ts), and by session, each under
 * a key of its own: Orca takes no message over 64 KiB from a panel, and what is too long in one session is not to keep
 * the others from being saved.
 */
import type { OrcaFrameApi } from 'orca/frame'
import { DRAFT } from '../protocol'
import { patiently } from './ask'
import type { Begun, Message } from './logic/outgoing'
import type { State } from './store'

/** What a session is called, and what it is known by when it has another id. */
export type Named = { title: string; thread?: string }
/** Of one session, with its name. `was`: the message whose words the text is, see `takenBack` in the store. */
export type Unsent = { text: string; was?: Message; begun?: Begun[] } & Partial<Named>

/** null: there is nothing to keep of this session. */
export function unsentIn({ drafts, named, takenBack, begun: all }: State, id: string): Unsent | null {
  const [text, was, begun] = [drafts[id] ?? '', takenBack[id], all.filter((one) => one.id === id)]
  return text === '' && begun.length === 0 ? null : { text, ...(text !== '' && named[id]), ...(was && { was }), ...(begun.length > 0 && { begun }) }
}

/** Where all drafts were before, in one value with the rest that is kept. */
const BEFORE = 'panel'
/** How a session is written down of which nothing is kept. */
const NOTHING = 'null'

export type UnsentKeeper = {
  /** By session; what is there from before is taken over, once. */
  read(): Promise<Record<string, Unsent>>
  /** Writes it at once. @returns whether Orca has it by then */
  save(id: string, unsent: Unsent | null): Promise<boolean>
  /** The worker has deleted all of it, with the login. */
  forget(): void
}

export function createUnsentKeeper({ storage }: OrcaFrameApi, wait: (ms: number) => Promise<void>): UnsentKeeper {
  /** By session, as JSON: what Orca has, as far as it has said so, and what it is to have. */
  const [stored, wanted] = [new Map<string, string>(), new Map<string, string>()]
  /** By session, the writing that goes on. Another one waits for it, so that the last words are the ones that stay. */
  const writing = new Map<string, Promise<boolean>>()

  async function write(id: string): Promise<boolean> {
    const [key, text] = [`${DRAFT}${id}`, wanted.get(id) ?? NOTHING]
    if (text === (stored.get(id) ?? NOTHING)) return true
    return patiently(wait, () => (text === NOTHING ? storage.delete(key) : storage.set(key, JSON.parse(text)))).then(() => {
      stored.set(id, text)
      return true
    }, () => false)
  }

  function save(id: string, unsent: Unsent | null): Promise<boolean> {
    wanted.set(id, JSON.stringify(unsent))
    const written = (writing.get(id) ?? Promise.resolve()).then(() => write(id))
    writing.set(id, written)
    return written
  }

  async function takeOver(found: Record<string, Unsent>): Promise<void> {
    const { drafts, ...rest } = (await patiently(wait, () => storage.get(BEFORE)) ?? {}) as { drafts?: Record<string, string> }
    if (!drafts) return
    for (const [id, text] of Object.entries(drafts)) {
      if (found[id]) continue
      found[id] = { text }
      await save(id, found[id])
    }
    await patiently(wait, () => storage.set(BEFORE, rest))
  }

  return {
    save,
    async read() {
      const found: Record<string, Unsent> = {}
      const keys = (await patiently(wait, () => storage.keys())).filter((key) => key.startsWith(DRAFT))
      await Promise.all(keys.map(async (key) => {
        const [id, unsent] = [key.slice(DRAFT.length), await patiently(wait, () => storage.get(key)) as Unsent]
        found[id] = unsent
        stored.set(id, JSON.stringify(unsent))
      }))
      await takeOver(found)
      return found
    },
    forget() {
      stored.clear()
      wanted.clear()
    }
  }
}
