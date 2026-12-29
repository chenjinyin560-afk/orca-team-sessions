/**
 * `team` on a computer behind SSH or in WSL, where this program runs and no Orca: a command is answered here, and what it
 * asks for goes by the team server to the Orca of this person. On the computer that Orca runs on, the plugin does the
 * same itself (src/cli/index.ts). What a block is made of, `../blocks.mjs` says.
 */
import { once } from 'node:events'
import { writeCommand } from './command.mjs'
import { mayHaveArrived } from '../link.mjs'
import { wentWrong } from '../reports/why.mjs'
import { openDoor } from './door.mjs'

/** As long as the server waits for an Orca, and a little. */
const LIMIT = 60_000
/** The codes of the server that a command does something of its own about: see `TROUBLES` in index.mjs. */
const KINDS = { no_route: 'old_server', signed_out: 'signed_out', offline: 'offline', unreachable: 'unreachable' }
/** What changes something: when nobody heard how it went, it may have been done. A draft can be asked for again, as it has the name of its call. */
const [CHANGES, AGAIN] = [['cli.draft', 'cli.takeBack'], ['cli.draft']]
const TRIES = 3
const UNSURE = { ok: false, kind: 'said', as: 'unsure', text: '没有等到回答，不确定做了没有。先用 team draft 看一眼，没有的话再来一次。', next: ['team draft'] }

/**
 * Asks the Orca of this person, by the team server.
 * @param {import('../link.mjs').ServerLink} link @param {string | null} orca the Orca that connected this computer (src/cli/orca-name.ts); it is asked first
 */
const asking = (link, orca) => async (asked) => {
  // A draft is in one Orca: its name says in which.
  const only = asked.input?.orca
  for (let tries = 1; ; tries++) {
    try {
      return (await link.call('POST', '/api/cli/ask', { ...asked, ...((only ?? orca) && { orca: only ?? orca, isOnlyThere: Boolean(only) }) }, { timeout: LIMIT })).answer
    } catch (error) {
      const isLost = mayHaveArrived(error) || ['timeout', 'unsure'].includes(error.code)
      if (!isLost || !CHANGES.includes(asked.name)) return { ok: false, kind: KINDS[error.code] ?? 'failed', text: error.message }
      if (!AGAIN.includes(asked.name) || tries === TRIES) return UNSURE
    }
  }
}

/** The server is told of a WSL on which computer it is as well (src/own-computers/wsl.ts); the Orca there calls it by its name alone, and so do its projects. */
const asOrcaCalls = (place) => (place.startsWith('wsl:') ? place.replace(/@.*$/, '') : place)

/** @type {import('../blocks.mjs').HostBlock} */
export const cli = {
  name: 'cli',
  create({ link, place, orca, log }) {
    if (place === 'local') return {}
    return {
      async run(signal) {
        await writeCommand().catch((error) => wentWrong(log, '命令 team 没有放好', error))
        const close = await openDoor({ send: asking(link, orca ?? null), place: asOrcaCalls(place), log })
        try {
          if (!signal.aborted) await once(signal, 'abort')
        } finally {
          close()
        }
      }
    }
  }
}
