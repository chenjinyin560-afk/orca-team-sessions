/** What the panel knows of this person's accounts with the agents: those that are nearly used up, and which agent gets another one just now. */
import type { Short } from '../../accounts/protocol'

/** `switching`: the agent's name in the protocol, from the press until the worker has answered. */
export type AccountsState = { shorts: Short[]; switching: string | null }

export const initialAccounts = (): AccountsState => ({ shorts: [], switching: null })
