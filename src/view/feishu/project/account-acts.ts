/** Signing in to 飞书项目, and out of it. What one person read and wrote here is not there for the next. */
import type { Account } from '../../../feishu/project/protocol'
import type { Asking, ProjectNeeds } from './asking'
import { initial, type ProjectState } from './state'

/** `readAnew`: somebody else is signed in, and what is on screen has to be asked for by them. */
export function createAccountActs({ get, set, ask, tell }: ProjectNeeds, { read, doing, takeLogin }: Asking, readAnew: () => void) {
  /** Before anything is shown to somebody else: they can also have signed in without the panel. While Feishu is not reached, or a login has run out, it is still theirs. */
  function noteWho(account: Account): void {
    if (account.is !== 'in' && account.is !== 'out' && account.is !== 'none') return
    const login = account.is === 'in' ? account.login : null
    if (!takeLogin(login)) return set({ login })
    const { account: _, ...rest } = initial
    set({ ...rest, login })
    if (account.is === 'in') readAnew()
  }

  const readAccount = (anew = false) => read('account', async () => {
    const answer = await ask('feishu.project.account', { anew })
    if (answer.ok) noteWho(answer.value)
    return answer
  })
  const takeAccount = (value: ProjectState['account']['value']) => set({ account: { value, reading: false, failure: null } })

  /** Whoever has no tool gets it first. Behind the address that Feishu gives then, they agree: the card shows the ways to it (../account.ts). */
  async function signIn(): Promise<void> {
    const isWithout = get().account.value?.is === 'none'
    const account = await doing('sign in', () => (isWithout ? ask('feishu.project.getTool') : ask('feishu.project.signIn')))
    if (!account) return
    takeAccount(account)
  }
  async function stopSignIn(): Promise<void> {
    const account = await doing('sign in', () => ask('feishu.project.stopSignIn'))
    if (account) takeAccount(account)
  }
  async function signOut(): Promise<void> {
    const account = await doing('sign out', () => ask('feishu.project.signOut'))
    if (!account) return
    noteWho(account)
    takeAccount(account)
    tell('ok', '退出了飞书。')
  }

  return { readAccount, signIn, stopSignIn, signOut }
}
