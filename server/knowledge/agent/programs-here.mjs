/** The kinds of agents that can be connected, for administrators: each with whether its program is on this server, and which version. */
import { KINDS } from './kinds.mjs'
import { findProgram, isEnough, versionOf, whyNotHere } from './program.mjs'

/** @param {{ root: string | null, changed: (about: string) => void }} server */
export function createProgramsHere({ root, changed }) {
  /** As they were seen last. @type {Map<string, { version: string, isOurs: boolean, isEnough: boolean } | null>} */
  const seen = new Map()

  /** To ask a program for its version takes a moment: the page hears of it. @param {import('./kinds.mjs').Kind} def */
  async function look(def) {
    const program = whyNotHere(def) ? null : findProgram(root, def)
    const version = program ? await versionOf(root, def, program).catch(() => '') : ''
    seen.set(def.kind, version ? { version, isOurs: program.isOurs, isEnough: isEnough(version, def) } : null)
    changed('ai')
  }

  function list() {
    for (const def of KINDS) if (root && !seen.has(def.kind)) void look(def)
    return KINDS.map((def) => ({
      kind: def.kind, name: def.name, isAdvised: def.isAdvised, about: def.about, installs: def.version, isExact: def.isExact === true, size: def.size ?? '', whyNot: whyNotHere(def), models: def.models, program: seen.get(def.kind) ?? null, isLooking: !seen.has(def.kind),
      ways: def.ways.map(({ id, name, about, hint = '', env }) => ({ id, name, about, hint, isLink: env === undefined }))
    }))
  }

  return { look, list }
}
