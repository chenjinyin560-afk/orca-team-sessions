/** 动态: who is there now and at which computers, and what was shared or is shared no longer since a moment. */
import { now } from '../clock.mjs'
import { hostProgram } from '../host-files.mjs'

/** Midnight is where the browser is. Nobody asks for more than what can be today somewhere. */
const LONGEST = 48 * 3_600_000
const MOST = 200

/** @param {{ store: import('../store.mjs').Store, live: import('../live.mjs').Live }} server */
export function createNow({ store, live }) {
  const { get } = store.tables('')
  return { people, sharing }

  /** As `online` in safety.mjs: some only read along, with no computer connected. `login`: by which `GET /api/reports/versions` says what runs there; behind SSH and in WSL that is only a program, which this server hands out: `isOld` as in computers.mjs. */
  function people() {
    return store.listMembers().map(({ id, name, isAdmin }) => {
      const computers = store.hostsOf(id).filter((host) => live.isOpen(`host:${host.id}`)).map((host) => ({
        name: host.name, place: host.place, login: loginAt(host.id), isOld: host.place !== 'local' && host.version !== hostProgram().version
      }))
      return { id, name, isAdmin, computers, online: computers.length > 0 || live.isOpen(`user:${id}`) }
    })
  }

  /** The login that the program on a computer connected with last: the server's own tables, only read. */
  function loginAt(hostId) {
    return get('SELECT l.id FROM host_programs p JOIN logins l ON l.hash = p.login WHERE p.host_id = ?', hostId)?.id ?? null
  }

  /** Of sessions that this administrator may not open there is nothing here, nor how many there are. */
  function sharing(user, since) {
    const from = Math.max(Number(since) || 0, now() - LONGEST)
    return store.readSharing({ userId: user.id, since: from, limit: MOST }).map(({ text, ...deed }) => ({ ...deed, ...wordsOf(text) }))
  }
}

/** As `#noteSharing` in store.mjs writes it: with whom from then on, or why no longer, and then with whom until then. */
function wordsOf(text) {
  const [what, before] = text.split('，之前是 ')
  if (!what.startsWith('共享给 ')) return { did: what.startsWith('停止共享') ? 'stopped' : 'left', to: '' }
  return { did: before ? 'changed' : 'shared', to: what.replace('共享给 ', '') }
}
