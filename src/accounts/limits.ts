/**
 * The accounts that Orca knows of each agent, and how much of each is used. Orca is asked as its own app for phones does it
 * (`accounts.list`, src/main/runtime/rpc/methods/accounts in its source): it says what it knows, and reads nothing anew for
 * us. The answer is not made for plugins, so it is taken apart with care: what is not as expected is left out.
 */
import type { Span } from './forecast'
import { listIn, numberIn, recordIn, textIn } from './unknown'

type Known = Record<string, unknown>
/** `key`: by which Orca notes it down, see readings.ts. `of`: which models it is for, where an agent counts them apart. */
export type Window = { key: string; span: Span; of: string; used: number; resetsAt: number | null; at: number }
/** `provider`: Orca's word for whose limits these are. `isUsed`: what is started now runs on it. `canBeUsed`: it is signed in, as far as Orca knows. `home`: its folder, of Claude's. */
export type Account = { agent: string; provider: string; id: string | null; name: string; isUsed: boolean; canBeUsed: boolean; home: string; windows: Window[] }

/** What Orca was told longer ago than this says nothing about now. */
const LATELY = 3 * 3_600_000
/** Agents with one login for all: whose limits, by the name that Orca's answer has for them. */
const WITH_ONE: Record<string, [agent: string, provider: string]> = {
  gemini: ['gemini', 'gemini'], opencodeGo: ['opencode', 'opencode-go'], kimi: ['kimi', 'kimi'], grok: ['grok', 'grok'], cursor: ['cursor', 'cursor'],
  copilot: ['copilot', 'copilot'], zcode: ['zcode', 'zcode'], muse: ['muse', 'muse']
}
/** Under this name Orca notes what the login outside its own accounts used. */
export const DEFAULT = 'default'

export function accountsIn(answer: unknown, now: number): Account[] {
  const { claude, codex, opencode, devin, rateLimits } = recordIn(answer)
  const limits = recordIn(rateLimits)
  const taken = (one: unknown) => windowsIn(one, now)
  /** Of an account that is not the one in use, the last that Orca heard. */
  const inactive = (list: unknown) => {
    const all = new Map(listIn(list).map(recordIn).map((one) => [textIn(one.accountId), taken(one.rateLimits)]))
    return (id: string) => all.get(id) ?? []
  }
  return [
    ...managed('claude', recordIn(claude), isHere(limits.claudeTarget) ? taken(limits.claude) : [], inactive(limits.inactiveClaudeAccounts), systemOfClaude(recordIn(claude))),
    ...managed('codex', recordIn(codex), isHere(limits.codexTarget) ? taken(limits.codex) : [], inactive(limits.inactiveCodexAccounts), systemOfCodex(recordIn(codex))),
    ...listIn(limits.antigravityAccounts).map(recordIn).map((one) => ({
      agent: 'antigravity', provider: 'antigravity', id: textIn(one.accountId), name: textIn(one.displayName) || textIn(one.email), isUsed: (one.selected ?? one.active) === true, canBeUsed: true, home: '', windows: taken(one.rateLimits)
    })),
    ...withProfiles('opencode', recordIn(opencode)), ...withProfiles('devin', recordIn(devin)),
    ...Object.entries(WITH_ONE).map(([key, [agent, provider]]) => ({ agent, provider, id: null, name: '', isUsed: true, canBeUsed: true, home: '', windows: taken(limits[key]) }))
  ]
}

/** On Windows, Orca can be set to those in a WSL: those are not of the sessions that are listed here. */
const isHere = (target: unknown) => textIn(recordIn(target).runtime) !== 'wsl'

type System = Pick<Account, 'name' | 'canBeUsed' | 'home'> | null

/** Claude's and Codex's: Orca keeps several, and beside them there is the login that was there before. */
function managed(agent: 'claude' | 'codex', state: Known, active: Window[], inactive: (id: string) => Window[], system: System): Account[] {
  const { host } = recordIn(state.activeAccountIdsByRuntime)
  const used = textIn(host === undefined ? state.activeAccountId : host) || null
  const accounts = listIn(state.accounts).map(recordIn).filter((one) => textIn(one.managedAuthRuntime) !== 'wsl' && textIn(one.managedHomeRuntime) !== 'wsl' && textIn(one.id))
  const own = accounts.map((one): Account => {
    const id = textIn(one.id)
    const canBeUsed = !one.needsSignIn && !one.mismatchedLogin && !one.runsOnSystemDefault
    return { agent, provider: agent, id, name: textIn(one.displayName) || textIn(one.email), isUsed: id === used, canBeUsed, home: textIn(one.home), windows: id === used ? active : inactive(id) }
  })
  return system || used === null
    ? [...own, { agent, provider: agent, id: null, name: system?.name ?? '', isUsed: used === null, canBeUsed: system?.canBeUsed ?? false, home: system?.home ?? '', windows: used === null ? active : inactive(`${agent}-system-default`) }]
    : own
}

function systemOfClaude({ systemDefaultEmail, systemDefaultNeedsSignIn, systemDefaultHome }: Known): System {
  return textIn(systemDefaultEmail) ? { name: textIn(systemDefaultEmail), canBeUsed: !systemDefaultNeedsSignIn, home: textIn(systemDefaultHome) } : null
}

function systemOfCodex({ systemDefault }: Known): System {
  const { hasAuth, authKind, email } = recordIn(systemDefault)
  return hasAuth === true ? { name: textIn(email), canBeUsed: textIn(authKind) !== 'none', home: '' } : null
}

/** Those of which Orca knows no limits: they can be chosen, no more. */
function withProfiles(agent: string, { accounts, activeAccountId }: Known): Account[] {
  return listIn(accounts).map(recordIn).filter((one) => textIn(one.id)).map((one) => ({
    agent, provider: agent, id: textIn(one.id), name: textIn(one.label), isUsed: textIn(one.id) === textIn(activeAccountId), canBeUsed: !one.signedOutAt, home: '', windows: []
  }))
}

function windowsIn(value: unknown, now: number): Window[] {
  const limits = recordIn(value)
  const at = numberIn(limits.updatedAt) ?? 0
  if (now - at > LATELY) return []
  const window = (key: string, one: Known, of = ''): Window[] => {
    const [used, minutes, resetsAt] = [numberIn(one.usedPercent), numberIn(one.windowMinutes), numberIn(one.resetsAt)]
    // What has begun anew since Orca looked is not known.
    if (used === null || !minutes || (resetsAt !== null && resetsAt <= now)) return []
    return [{ key, span: minutes <= 24 * 60 ? 'hours' : minutes <= 8 * 24 * 60 ? 'week' : 'month', of, used: Math.min(Math.max(used, 0), 100), resetsAt, at }]
  }
  const whole = ['session', 'weekly', 'monthly'].flatMap((key) => window(key, recordIn(limits[key])))
  if (whole.length > 0) return whole
  return listIn(limits.buckets).map(recordIn).flatMap((one) => window(textIn(one.id) || textIn(one.name), one, textIn(one.group) || textIn(one.name)))
}
