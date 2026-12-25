/**
 * An earlier form of 知识 put hooks into the settings of agents, on computers where somebody had pressed for it. They are taken
 * out again, once, and the files are as they would be without them: knowledge comes to agents by the team's skill now. What was
 * noted down then says where there are any; without that, nothing is looked at and nothing is touched.
 */
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { isOrcasPlace } from '../agent-homes.mjs'
import { wentWrong } from '../reports/why.mjs'
import { FOLDER, readJson } from './place.mjs'

const NOTES = path.join(FOLDER, 'hooks.json')
/** By this a hook is known as ours. */
const OURS = /\.orca-team-sessions[\\/]+knowledge[\\/]+bin[\\/]+know(?:\.cmd)?/
const home = (...names) => path.join(homedir(), ...names)
const FILES = {
  claude: () => path.join(process.env.CLAUDE_CONFIG_DIR || home('.claude'), 'settings.json'), codex: () => path.join(process.env.CODEX_HOME || home('.codex'), 'hooks.json'),
  gemini: () => home('.gemini', 'settings.json'), cursor: () => home('.cursor', 'hooks.json'), codebuddy: () => home('.codebuddy', 'settings.json'), qoder: () => home('.qoder', 'settings.json')
}
const isOurs = (hook) => [hook?.command, ...(Array.isArray(hook?.args) ? hook.args : [])].some((word) => typeof word === 'string' && OURS.test(word))

/** @param {(line: string) => void} log */
export function takeOutHooks(log) {
  const notes = readJson(NOTES)
  if (!notes) return
  for (const [kind, had] of Object.entries(notes)) {
    try {
      if (Object.hasOwn(FILES, kind)) takeOut(FILES[kind](), had)
    } catch (error) {
      return wentWrong(log, `以前放进 ${kind} 设置里的钩子没有拿掉，下次再试`, error)
    }
  }
  for (const name of ['bin', 'given', 'out', 'runs', 'told.json', 'hooks.json']) rmSync(path.join(FOLDER, name), { recursive: true, force: true })
}

/** @param {{ file: boolean, hooks: boolean, events: string[] } | undefined} had what was there before our hooks came */
function takeOut(file, had) {
  if (!existsSync(file)) return
  const real = realpathSync(file) // some people keep their settings elsewhere, with a link here
  if ([file, real].some(isOrcasPlace)) return
  const text = readFileSync(real, 'utf8')
  const settings = JSON.parse(text)
  const { hooks, ...rest } = settings
  if (hooks === null || typeof hooks !== 'object') return
  const left = Object.entries(hooks).flatMap(([event, groups]) => {
    if (!Array.isArray(groups)) return [[event, groups]]
    const kept = groups.filter((one) => !isOurs(one)).flatMap((group) => {
      if (!Array.isArray(group?.hooks) || !group.hooks.some(isOurs)) return [group]
      const others = group.hooks.filter((hook) => !isOurs(hook))
      return others.length > 0 ? [{ ...group, hooks: others }] : []
    })
    return kept.length === 0 && groups.length > 0 && !had?.events?.includes(event) ? [] : [[event, kept]]
  })
  const now = left.length === 0 && !had?.hooks ? rest : { ...settings, hooks: Object.fromEntries(left) }
  if (had?.file === false && Object.keys(now).every((key) => key === 'version')) return rmSync(real, { force: true })
  const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? 2
  if (JSON.stringify(now) !== JSON.stringify(settings)) writeFileSync(real, `${JSON.stringify(now, null, indent)}${text.endsWith('\n') ? '\n' : ''}`)
}
