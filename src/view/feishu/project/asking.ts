/** How the acts of 飞书项目 ask the worker: an answer that comes too late is dropped, also one that was meant for whoever was signed in before; a press counts once until it is answered; and why something did not work is said on top. */
import type { Answer } from '../../../protocol'
import type { Needs } from '../../shell/page'
import { withLast, type Read } from '../../store'
import type { ProjectState } from './state'

export type ProjectNeeds = Needs<ProjectState>
type ReadName = 'account' | 'spaces' | 'iterations' | 'defects' | 'sessions'
export type Asking = ReturnType<typeof createAsking>

/** `whenSignedOut`: something could not be read as nobody is signed in any more. */
export function createAsking({ get, set, tell }: ProjectNeeds, whenSignedOut: () => void) {
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest: Record<string, number> = {}
  const asking = (what: string) => {
    const mine = newest[what] = (newest[what] ?? 0) + 1
    return () => newest[what] === mine
  }
  /** Whose login it is, as the worker calls it; null: nobody's. undefined: that was not heard yet. */
  let login: string | null | undefined
  const loginNow = () => login ?? null
  /** @returns whether the same person is signed in still */
  const sameLogin = () => {
    const mine = login
    return () => login === mine
  }
  /** @returns whether somebody else is signed in now, or nobody any more: what was asked before is not for them, also what was asked while nobody was */
  function takeLogin(now: string | null): boolean {
    const isOther = login !== undefined && login !== now
    login = now
    if (isOther) for (const what of Object.keys(newest)) if (what !== 'account') newest[what]++
    return isOther
  }

  /** For what is there from the last time, before anybody has said who is signed in. @returns whether it is theirs, as far as is known */
  function isTheirs(owner: string): boolean {
    if (login === undefined) login = owner
    return login === owner
  }

  /** What was read before stays on screen until there is something newer, also beside why there is not. */
  async function read<K extends ReadName>(name: K, question: (show: (last: NonNullable<ProjectState[K]['value']>) => void) => Promise<Answer<NonNullable<ProjectState[K]['value']>>>): Promise<void> {
    const isNewest = asking(name)
    const patch = (change: Partial<Read<unknown>>) => set((now) => ({ [name]: { ...now[name], ...change } }) as Partial<ProjectState>)
    patch({ reading: true })
    const answer = await question((last) => { if (isNewest()) set((now) => ({ [name]: withLast<unknown>(now[name], last) }) as Partial<ProjectState>) })
    if (!isNewest()) return
    patch(answer.ok ? { value: answer.value, reading: false, failure: null, isLast: undefined } : { reading: false, failure: answer })
    if (!answer.ok && (answer.kind === 'tool_signed_out' || answer.kind === 'no_tool') && name !== 'account') whenSignedOut()
  }

  /** Asks for something once at a time, and says on top why it did not work. @returns the value; null when there is none */
  async function doing<T>(what: string, question: () => Promise<Answer<T>>, otherwise?: (text: string) => void): Promise<T | null> {
    if (get().doing.includes(what)) return null
    const isSame = sameLogin()
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const answer = await question()
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (!isSame()) return null
    if (answer.ok) return answer.value
    if (otherwise) otherwise(answer.text)
    else tell(answer.kind === 'unsure' ? 'warn' : 'danger', answer.text)
    return null
  }

  return { asking, read, doing, loginNow, sameLogin, takeLogin, isTheirs }
}
