/** What one person sees on the left of their Orca, put together: which sessions (names.mjs), what is said in them (contents.mjs), the files of each (files.mjs), what waits for its turn in it (queues.mjs), what they can do there besides (acts.mjs) and open (previews.mjs), for machine.mjs. */
import { createActs } from './acts.mjs'
import { createChatNow } from './chat-now.mjs'
import { createContents } from './contents.mjs'
import { createFiles } from './files.mjs'
import { PATIENCE } from './machine.mjs'
import { createNames } from './names.mjs'
import { createPreviews } from './previews.mjs'
import { createQueues } from './queues.mjs'

export { openMachine, MACHINE, PATIENCE } from './machine.mjs'
export { isToken, newKeys, pairingCode } from './wire.mjs'

/**
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link signed in as this person
 * @param {{ id: string, name: string }} about.me
 * @param {import('./names.mjs').Hidden} [about.hidden] what they took off the left @param {(hidden: import('./names.mjs').Hidden) => void} [about.keep]
 * @returns {import('./machine.mjs').Person & { hear: (event: { type: string, data?: object }) => void, read: () => Promise<void>, readSoon: () => void, stop: () => void }}
 *   `readSoon` reads the list until it is there. `hear` is given whatever the server says to this person's Orca: one connection for that is there already, and with a second one the server would ask both
 */
export function personFor({ link, me, hidden, keep }) {
  const listeners = []
  const changed = (what) => { for (const listener of listeners) listener(what) }
  const contents = createContents({ link, me, changed })
  const names = createNames({ link, contents, changed, hidden, keep })
  const files = createFiles({ link, redraw: contents.restated, changed })
  const queues = createQueues({ link, me, contents, changed })
  const chatNow = createChatNow({ link, redraw: contents.restated, changed })
  let cut = null
  function lineIs(isThere) {
    if (!isThere) return void (cut ??= setTimeout(names.cut, PATIENCE.cut, true))
    clearTimeout(cut)
    cut = null
    names.cut(false)
  }
  return {
    names, contents, files, queues, chatNow, acts: createActs({ link, contents }), previews: createPreviews({ link, names, contents }), read: names.read, readSoon: () => names.readSoon(),
    stop() {
      clearTimeout(cut)
      names.stop()
      queues.stop()
      chatNow.stop()
    },
    onChange: (listener) => void listeners.push(listener),
    hear({ type, data = {} }) {
      const session = data.sessionId && names.called(data.sessionId)
      if (type === 'disconnected') lineIs(false)
      if (type === 'connected') {
        lineIs(true)
        names.readSoon()
        for (const one of names.all()) contents.heard(one, { isAnew: true }) // what was told meanwhile was missed
        queues.heardAll()
        chatNow.again()
      }
      if (type === 'sessions') names.readSoon()
      if (type === 'items' && session) {
        contents.heard(session, data)
        chatNow.mayHaveBegun(session)
      }
      if (type === 'queue' && session) queues.heard(session)
      if (type === 'chat-now.said' && session) chatNow.takes(session, data)
      if (type === 'waited' && session) {
        contents.became(session, data)
        queues.heard(session)
      }
    }
  }
}
