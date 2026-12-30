/**
 * One of Orca's terminals: what is on its screen, and keys for it. The program that runs in Orca itself asks Orca for that, as each start of its
 * command takes some tenths of a second, and more on a busy computer, and one message needs several. Every other program has only the command.
 */
import { parse } from './files.mjs'
import { DeliveryError, NOT_TAKEN } from './not-delivered.mjs'
import { askOrca } from './orca-command.mjs'

/**
 * Asks the Orca on this very computer (askRuntime in src/orca-runtime.ts).
 * @typedef {(method: string, params: object, limit: number) => Promise<any>} Itself
 * @typedef {import('./live-session.mjs').Place & { itself?: Itself }} Place
 */

const LIMIT = 30_000
/** With these, Orca has done nothing of it: so its command can be asked for the same. */
const NOT_DONE = ['not_running', 'method_not_found', 'unauthorized']

/** @param {Place} place @returns {Promise<{ source?: string, tail: string[], draft?: string } | undefined>} */
export async function screenOf(place) {
  const { terminal, itself } = place
  const said = await itself?.('terminal.read', { terminal, screen: true }, LIMIT).catch(() => null)
  return (said ?? parse(await askOrca(place, ['terminal', 'read', '--terminal', terminal, '--screen', '--json']))?.result)?.terminal
}

/**
 * For how many milliseconds nothing new has come up in there, not a letter that somebody typed either; 0 where Orca cannot be asked that itself. Its command
 * is not asked: it can be on another computer than Orca, with a clock of its own.
 * @param {Place} place
 */
export async function quietFor({ terminal, itself }) {
  const said = await itself?.('terminal.show', { terminal }, LIMIT).catch(() => null)
  const at = said?.terminal?.lastOutputAt
  return typeof at === 'number' ? Math.max(0, Date.now() - at) : 0
}

/**
 * @param {Place} place @param {{ text: string } | { enter: true }} keys
 * @throws with `isCutOff` when Orca did not end in time, and may have done it
 */
export async function press(place, keys) {
  const { terminal, itself } = place
  const failed = (why, isCutOff = false) => Object.assign(new DeliveryError('failed', NOT_TAKEN, `terminal.send：${why}`), { isCutOff })
  const said = await itself?.('terminal.send', { terminal, enter: false, interrupt: false, ...keys, client: { id: 'orca-cli', type: 'desktop' } }, LIMIT).catch(({ code }) => {
    if (NOT_DONE.includes(code)) return null
    throw failed(code, code === 'cut_off')
  })
  if (!said) await askOrca(place, ['terminal', 'send', '--terminal', terminal, ...('text' in keys ? ['--text', keys.text] : ['--enter']), '--json'])
  else if (!said.send?.accepted) throw failed(said.send?.refusedReason ?? 'not accepted')
}
