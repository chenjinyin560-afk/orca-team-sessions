/** What can be done on the page 技能, all of it together. */
import type { Needs } from '../shell/page'
import { createBase } from './acts-base'
import { createInstallActs } from './acts-install'
import { createTeamActs } from './acts-team'
import { createUseActs } from './acts-use'
import type { SkillsState } from './state'

export type { ManyAbout } from './acts-install'
export type { ShareAbout } from './acts-team'
export type SkillsActs = ReturnType<typeof createActs>

export function createActs(needs: Needs<SkillsState>) {
  const base = createBase(needs)
  const using = createUseActs(base)
  return { ...base, ...using, ...createInstallActs(base, using), ...createTeamActs(base) }
}
