/** How an agent types `team`, for whoever writes something that is handed to one. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { BIN, TEAM } from '../../host/cli/place.mjs'
import type { Parts } from '../worker/parts'

/**
 * The command as it can be typed on the computer that a session is on: `teamCommandAt(parts, 'ssh:box')` gives
 * `~/.orca-team-sessions/bin/team`. It is written with the `~`, as nobody here knows where the home folder is on another
 * computer, and the shells that agents use all put it in: sh, bash, zsh and Git Bash take the program without an ending
 * from there, PowerShell the one with `.cmd` beside it. Windows' own cmd.exe does not know the `~`; no agent uses that.
 * @param place as Orca calls the computer: `local`, `ssh:…`, `wsl:…`
 * @returns '' where the command is not there, or nobody can tell: then nothing is to be said of it
 */
export async function teamCommandAt({ computers, team }: Pick<Parts, 'computers' | 'team'>, place: string): Promise<string> {
  if (place === 'local') return existsSync(path.join(BIN, 'team')) ? TEAM : ''
  if (!team.status.me) return ''
  const there = (await computers.list().catch(() => [])).find((one) => one.place === place)
  // The command comes with the program there, and one from before has none.
  return there?.online && !there.outdated && !there.usedBy ? TEAM : ''
}
