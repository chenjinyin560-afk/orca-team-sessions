/**
 * The blocks of the server that have a folder of their own, one line each. A block is turned off and on by itself (see
 * `features.mjs`), and a plugin does not show what needs it where it is not there. Everything it has lies in its folder:
 * its routes (`/api/feishu/project/…`, `/api/feishu/bot/…`, `/api/skills/…`, `/api/knowledge/…`), its tables, each called
 * after it, and whatever it does by itself.
 */
import { cli } from './cli/index.mjs'
import { feishu } from './feishu/index.mjs'
import { Refusal } from './http.mjs'
import { joining } from './joining/index.mjs'
import { knowledge } from './knowledge/index.mjs'
import { myComputers } from './my-computers/index.mjs'
import { own } from './own/index.mjs'
import { sessionCircle } from './session-circle/index.mjs'
import { skills } from './skills/index.mjs'

/**
 * @typedef {object} Needs what a block is given
 * @property {import('./store.mjs').Store} store what the server knows of people and sessions; `store.tables(schema)` gives the block tables of its own
 * @property {import('./live.mjs').Live} live `send('user:<id>', 'skills.changed', data)` tells somebody's Orca something; `call('user:<id>', 'skills.do', params)` asks it to do something, and `call('host:<id>', …)` a computer
 * @property {ReturnType<typeof import('./access.mjs').createAccess>} access who may do what with a session
 * @property {(userIds: string[], type: string, data?: object) => void} tell to all that these people have open; `notice` with `text` shows a notification in Orca
 * @property {ReturnType<typeof import('./messenger.mjs').createMessenger>['send']} send puts a message of somebody's into a session, as `POST /api/sessions/:id/messages` does; whether they may write there is to be asked before. What becomes of one that has to wait, its `how.became` hears
 * @property {(userId: string, id: string) => { fate: 'in' | 'withdrawn' | 'unknown', why: string } | null} fateOf what became of a message that waited, by the `id` that `send` gave for it; null while nobody knows
 * @property {(session: object) => Promise<unknown>} followQueue has the owner's Orca tell what becomes of what waits in a session, for a minute from now on: whoever waits for a `fateOf` asks for it again and again
 * @property {Function} noteDeed what administrators read of what people did, and who is told of it: see `notices.mjs`
 * @property {ReturnType<typeof import('./inbox.mjs').createInbox>} inbox what waits for one person until they have seen it or done something about it, also while their Orca is closed: `put(userIds, note)` and `done(key)`
 * @property {(session: object, audience?: string[]) => void} tellOf to all who can see a session: something about it changed
 * @property {(user: object, session: object, access: object) => void} setSharing its owner decides who may open a session, as `PATCH /api/sessions/:id` does
 * @property {(sourceId: string, then: string) => void} requireTaken refuses what adds to a session of an agent that is turned off, or lets somebody do more there; `then`: what that means, as the end of a sentence
 * @property {(line: string) => void} log never anything secret
 * @property {() => boolean} isOn whether the block is turned on now: what it does by itself rests while it is not
 */
/**
 * @typedef {object} Begun what a block does
 * @property {[method: string, path: string, options: object, handle: Function][]} [routes] as in `app.mjs`; that they are not there while the block is turned off is seen to
 * @property {(userId: string, successorId: string) => void} [left] somebody was removed from the team, and who has their sessions now
 * @property {(sessionId: string) => void} [changed] something was said in a session, or what it is at, or what is known of it, is something else now. Often: this only looks whether it waits for that
 * @property {(user: object, access: object) => void} [wants] somebody is about to share a session like this, which can take a while: throws what is wrong with it
 * @property {(session: object, before: { userId: string, role: 'view' | 'edit' }[], said: { note?: string, pass?: object, isRead?: boolean }, wasShared: boolean) => object | void} [shared] its owner decided who may open it, and in the same step this writes down what goes with that: when it throws, nothing was decided. What it gives back, the panel gets that asked for it; `before`: the chosen people until then; `said`: what the owner wants besides; `wasShared`: somebody could open it before
 * @property {(session: object, byOwner: boolean) => void} [leaving] a session is about to be deleted from the server, in the same step, and with it all that is kept about it; `byOwner`: they stopped sharing it, or deleted it
 * @property {(user: object, session: object) => void} [opened] somebody reads a session
 * @property {(user: object, session: object, text: string) => () => void} [writing] somebody is about to write into a session; what is given back is called once it is there
 * @property {() => void | Promise<unknown>} [stop] the data is there until this is done
 */
/**
 * @typedef {object} Block
 * @property {string} name small letters and hyphens; the plugin knows it by this
 * @property {string[]} [ownerCalls] what a person may ask their own computers by it, as `skills.list`: see `host/blocks.mjs`
 * @property {string[]} [claimed] those of them that change something there: the computer asks right before it does whether it still should
 * @property {(needs: Needs) => Begun} create
 */

/** @type {Block[]} */
export const BLOCKS = [feishu, joining, knowledge, myComputers, skills, sessionCircle, cli, own]

/** @param {Omit<Needs, 'isOn'> & { features: ReturnType<typeof import('./features.mjs').createFeatures> }} needs */
export function createBlocks({ features, ...needs }) {
  const begun = BLOCKS.map(({ name, create, ownerCalls = [] }) => {
    const { off } = features.optionsOf(name)
    return { off, ownerCalls, ...create({ ...needs, isOn: () => !off() }) }
  })
  const on = () => begun.filter(({ off }) => !off())
  return {
    routes: begun.flatMap(({ off, routes = [] }) => routes.map(([method, path, options, handle]) => [method, path, { ...options, off }, handle])),
    ownerCalls: begun.flatMap(({ ownerCalls }) => ownerCalls),
    isClaimed: (ownerCall) => BLOCKS.some(({ claimed = [] }) => claimed.includes(ownerCall)),
    /** To be asked each time that one of these is passed on: as with its routes, it is not there while its block is turned off. */
    requireOn(ownerCall) {
      if (begun.some(({ off, ownerCalls }) => off() && ownerCalls.includes(ownerCall))) throw new Refusal(404, 'no_route', '没有这个接口')
    },
    left: (userId, successorId) => begun.forEach((one) => one.left?.(userId, successorId)),
    // A block that is turned off hears of nothing: neither does it tell anybody, nor is anything done with what it keeps.
    changed: (sessionId) => on().forEach((one) => one.changed?.(sessionId)),
    wants: (user, access) => on().forEach((one) => one.wants?.(user, access)),
    shared: (...decided) => Object.assign({}, ...on().map((one) => one.shared?.(...decided))),
    leaving: (session, byOwner) => on().forEach((one) => one.leaving?.(session, byOwner)),
    opened: (user, session) => on().forEach((one) => one.opened?.(user, session)),
    writing(user, session, text) {
      const arrived = on().flatMap((one) => one.writing?.(user, session, text) ?? [])
      return () => arrived.forEach((note) => note())
    },
    stop: () => Promise.all(begun.map((one) => one.stop?.()))
  }
}
