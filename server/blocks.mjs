/**
 * The blocks of the server that have a folder of their own, one line each. A block is turned off and on by itself (see
 * `features.mjs`), and a plugin does not show what needs it where it is not there. Everything it has lies in its folder:
 * its routes (`/api/feishu/project/…`, `/api/feishu/bot/…`, `/api/skills/…`, `/api/knowledge/…`), its tables, each called
 * after it, and whatever it does by itself.
 */
import { adminPage } from './admin-page/index.mjs'
import { chatNow } from './chat-now/index.mjs'
import { cli } from './cli/index.mjs'
import { feishu } from './feishu/index.mjs'
import { Refusal } from './http.mjs'
import { joining } from './joining/index.mjs'
import { knowledge } from './knowledge/index.mjs'
import { myComputers } from './my-computers/index.mjs'
import { own } from './own/index.mjs'
import { reports } from './reports/index.mjs'
import { sessionCircle } from './session-circle/index.mjs'
import { sessionFiles } from './session-files/index.mjs'
import { settings } from './settings/index.mjs'
import { shelves } from './shelves/index.mjs'
import { sideActs } from './side-acts/index.mjs'
import { skills } from './skills/index.mjs'

/**
 * @typedef {object} Needs what a block is given
 * @property {import('./store.mjs').Store} store what the server knows of people and sessions; `store.tables(schema)` gives the block tables of its own
 * @property {import('./live.mjs').Live} live `send('user:<id>', 'skills.changed', data)` tells somebody's Orca something; `call('user:<id>', 'skills.do', params)` asks it to do something, and `call('host:<id>', …)` a computer
 * @property {ReturnType<typeof import('./access.mjs').createAccess>} access who may do what with a session
 * @property {(userIds: string[], type: string, data?: object) => void} tell to all that these people have open; `notice` with `text` shows a notification in Orca
 * @property {ReturnType<typeof import('./messenger.mjs').createMessenger>['send']} send puts a message of somebody's into a session, as `POST /api/sessions/:id/messages` does; whether they may write there is to be asked before. What becomes of one that has to wait, its `how.became` hears
 * @property {ReturnType<typeof import('./messenger.mjs').createMessenger>['hasArrived']} hasArrived what is known by now of one that `send` failed for with `unsure`: nothing is sent for that
 * @property {ReturnType<typeof import('./once.mjs').createOnce>} once has a message go to its computer once, however often it is brought
 * @property {(userId: string, id: string) => { fate: 'in' | 'withdrawn' | 'unknown', why: string } | null} fateOf what became of a message that waited, by the `id` that `send` gave for it; null while nobody knows
 * @property {(session: object) => Promise<unknown>} followQueue has the owner's Orca tell what becomes of what waits in a session, for a minute from now on: whoever waits for a `fateOf` asks for it again and again
 * @property {(session: object, turnId: string) => void} stoppedByColleague somebody who may write there had the agent stop in that turn, and not its owner: so nobody's words wait for the owner to go on
 * @property {Function} noteDeed what administrators read of what people did, and who is told of it: see `notices.mjs`
 * @property {ReturnType<typeof import('./inbox.mjs').createInbox>} inbox what waits for one person until they have seen it or done something about it, also while their Orca is closed: `put(userIds, note)` and `done(key)`
 * @property {ReturnType<typeof import('./shelves/kept.mjs').createShelves>} shelves what each member has put in order for themselves, which the lists of sessions say to them
 * @property {(line: string) => void} log never anything secret
 * @property {ReturnType<typeof import('./features.mjs').createFeatures>} features which blocks are turned off
 * @property {() => boolean} isOn whether the block is turned on now: what it does by itself rests while it is not
 */
/**
 * @typedef {object} Begun what a block does
 * @property {[method: string, path: string, options: object, handle: Function][]} [routes] as in `app.mjs`; that they are not there while the block is turned off is seen to
 * @property {(routes: [method: string, path: string, options: object, handle: Function][]) => [method: string, path: string, options: object, handle: Function][]} [onPage] given all routes of the server, those that are there once more by this block; likewise
 * @property {(userId: string) => Promise<boolean>} [stillActs] whether somebody could have a colleague's agent do something also after they were removed, where this server cannot end it
 * @property {(userId: string) => { [what: string]: number | boolean }} [goesWith] what `left` would delete now, for whoever is about to remove them: how much, and nothing else of it
 * @property {(userId: string, adminId: string) => void} [left] somebody was removed from the team, and by whom
 * @property {(session: object, before: { userId: string, role: 'view' | 'edit' }[], said: { isRead?: boolean }) => void} [shared] its owner decided who may open it, and in the same step this writes down what goes with that: when it throws, nothing was decided; `before`: the chosen people until then; `said`: what the owner wants besides
 * @property {(session: object) => void} [leaves] a session is about to be deleted from this server, in the same step: what was said in it is here for the last time. Also a block that is turned off hears it
 * @property {(session: object) => void} [deleted] a session is not on this server any more, and in the same step this forgets what it kept of it: also a block that is turned off
 * @property {(user: object, session: object) => void} [opened] somebody reads a session
 * @property {(line: string, code?: string) => void} [logged] the server wrote this into its log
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
export const BLOCKS = [feishu, joining, knowledge, myComputers, skills, sessionCircle, cli, own, sessionFiles, settings, shelves, reports, sideActs, chatNow, adminPage]

/** @param {Omit<Needs, 'isOn'>} needs */
export function createBlocks({ features, ...needs }) {
  const begun = BLOCKS.map(({ name, create, ownerCalls = [] }) => {
    const { off } = features.optionsOf(name)
    return { off, ownerCalls, ...create({ ...needs, features, isOn: () => !off() }) }
  })
  const on = () => begun.filter(({ off }) => !off())
  return {
    routes: begun.flatMap(({ off, routes = [] }) => routes.map(([method, path, options, handle]) => [method, path, { ...options, off }, handle])),
    onPage: (all) => begun.flatMap(({ off, onPage }) => (onPage?.(all) ?? []).map(([method, path, options, handle]) => [method, path, { ...options, off: () => off() || Boolean(options.off?.()) }, handle])),
    ownerCalls: begun.flatMap(({ ownerCalls }) => ownerCalls),
    isClaimed: (ownerCall) => BLOCKS.some(({ claimed = [] }) => claimed.includes(ownerCall)),
    /** To be asked each time that one of these is passed on: as with its routes, it is not there while its block is turned off. */
    requireOn(ownerCall) {
      if (begun.some(({ off, ownerCalls }) => off() && ownerCalls.includes(ownerCall))) throw new Refusal(404, 'no_route', '没有这个接口')
    },
    goesWith: (userId) => Object.assign({}, ...begun.map((one) => one.goesWith?.(userId))),
    stillActs: async (userId) => (await Promise.all(on().map((one) => one.stillActs?.(userId)))).includes(true),
    left: (userId, adminId) => begun.forEach((one) => one.left?.(userId, adminId)),
    leaves: (session) => begun.forEach((one) => one.leaves?.(session)),
    deleted: (session) => begun.forEach((one) => one.deleted?.(session)),
    // A block that is turned off hears of nothing else: neither does it tell anybody, nor is anything done with what it keeps.
    shared: (...decided) => on().forEach((one) => one.shared?.(...decided)),
    opened: (user, session) => on().forEach((one) => one.opened?.(user, session)),
    logged: (...line) => on().forEach((one) => one.logged?.(...line)),
    stop: () => Promise.all(begun.map((one) => one.stop?.()))
  }
}
