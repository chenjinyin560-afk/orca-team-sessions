/**
 * The files of a session on this computer, for the colleagues who may write into it: to be looked at in their own Orca, and to be
 * given to it. The team server asks for them and keeps nothing of it (server/session-files/index.mjs). It has looked whether
 * whoever asks may, and is asked that once more here, right before anything is read or written: what its owner changed a moment
 * ago holds. Which files these are, and which are given to nobody, is decided here alone, see place.mjs.
 */
import { homedir } from 'node:os'
import { createPortable } from '../clean.mjs'
import { sourceOf } from '../agents.mjs'
import { contentsOf, kindOf } from '../pictures.mjs'
import { findSession } from '../sessions.mjs'
import { FILE_CALLS } from './calls.mjs'
import { linksIn, madeBeside, madeFor, nameOfPlace, NotGiven, placeOf, touchedIn } from './place.mjs'
import { Received } from './received.mjs'
import { about, areThere, changedIn, comparedIn, found, keptIn, LARGEST, listed, PIECE, pieceAt, pieceOf } from './reading.mjs'

/** The server answers this at once, or not at all. */
const CLAIM_LIMIT = 10_000
/** A large file is asked for in a hundred pieces, and to find a session all files of Claude's are looked through. Where each path really leads is looked at every time. */
const PLACE_KEPT = 5_000
/** A picture comes in pieces, and to find one all of a session is read. */
const PICTURES_KEPT = 60_000
/** So much of a picture in a page goes in one answer, as letters: four of them are three bytes. */
const LETTERS = Math.floor(PIECE / 3) * 4
/** What Orca calls it that it has no such page; an Orca shows that in its place. */
const NO_PAGE = { ok: false, error: 'session_not_found' }
/** Only what somebody sees as one: anything else can be opened by its path. */
const SHOWN = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

/** @type {import('../blocks.mjs').HostBlock} */
export const sessionFiles = {
  name: 'files',
  create({ link, hostId, sharedIdOf, ownHere, chats }) {
    const received = new Received()
    const [places, pictures, links] = [new Map(), new Map(), new Map()]

    /** @param {string} callId */
    async function requireAllowed({ sessionId, mustClaim }, callId) {
      if (!sharedIdOf(sessionId)) throw new NotGiven('not_shared', '这个会话没有共享')
      if (!callId || !mustClaim) throw new NotGiven('forbidden', '没有问过团队服务器，不给看')
      await link.call('POST', `/api/calls/${callId}/claim`, {}, { timeout: CLAIM_LIMIT })
    }
    async function sessionOf(sessionId) {
      const session = await findSession(sessionId)
      if (!session) throw new NotGiven('no_file', '那台电脑上没有找到这个会话的文件')
      return session
    }
    const placeFor = (sessionId) => keptIn(places, PLACE_KEPT, sessionId, async () => {
      const place = await placeOf(await sessionOf(sessionId))
      return place.isWhole ? { ...place, touched: await touchedIn(await ownHere.items(sessionId, { limit: Infinity }), place) } : place
    })

    /** The one that stood in this place of an item. */
    const pictureOf = ({ sessionId, item, nth }) => keptIn(pictures, PICTURES_KEPT, [sessionId, item, nth].join('\0'), () => findPicture({ sessionId, item, nth }))
    async function findPicture({ sessionId, item, nth }) {
      const source = (await ownHere.pictures(sessionId)).get(item)?.[nth]
      const data = source && await contentsOf(source).catch(() => null)
      const type = data && SHOWN[kindOf(data, source)]
      if (!type) throw new NotGiven('no_file', '这张图片在那台电脑上已经没有了')
      if (data.length > LARGEST) throw new NotGiven('too_large', '这张图片太大了')
      return { data, type }
    }

    /** A page that its agent has put into the chat, and a picture in that: they are not in the files of the session, and its owner's Orca has them. @param {'visual' | 'visualImage'} what */
    async function fromChat(what, sessionId, about) {
      const chat = chats?.[what] ? await chats.find(sourceOf(sessionId).id) : null
      return chat ? chats[what](chat, Object.fromEntries(Object.entries(about).filter(([, value]) => value !== undefined))) : NO_PAGE
    }

    const does = {
      /** `id` is the same for sessions with the same files; `at`: where in them this one is. The folder itself is not told, but its name. */
      async place({ sessionId }) {
        const place = await placeFor(sessionId)
        return { id: nameOfPlace(place, hostId() ?? '', sessionId), name: place.root.split(/[\\/]/).findLast((part) => part !== '') ?? '', at: place.at, isWhole: place.isWhole }
      },
      stat: async ({ sessionId, path }) => about(await placeFor(sessionId), path),
      read: async ({ sessionId, path, offset, length }) => pieceOf(await placeFor(sessionId), path, { offset, length }),
      list: async ({ sessionId, path }) => listed(await placeFor(sessionId), path),
      exist: async ({ sessionId, paths }) => areThere(await placeFor(sessionId), Array.isArray(paths) ? paths : []),
      find: async ({ sessionId, query, most }) => found(await placeFor(sessionId), { query, most }),
      changed: async ({ sessionId }) => changedIn(await placeFor(sessionId)),
      compared: async ({ sessionId, path, staged, againstHead, oldPath }) => comparedIn(await placeFor(sessionId), { path, staged, againstHead, oldPath }),
      async picture({ offset, length, ...which }) {
        const { data, type } = await pictureOf(which)
        const [from, most] = [Math.max(0, Number(offset) || 0), Math.min(Number(length) || PIECE, PIECE)]
        const piece = data.subarray(from, from + most)
        return { data: piece.toString('base64'), bytesRead: piece.length, eof: from + piece.length >= data.length, size: data.length, type }
      },
      visual: ({ sessionId, file, knownRevision }) => fromChat('visual', sessionId, { file: String(file), knownRevision }),
      async visualImage({ sessionId, src, knownRevision, offset, maxBytes }) {
        const said = await fromChat('visualImage', sessionId, { src: String(src), knownRevision, offset, maxBytes })
        return said.base64 ? { ...said, base64: said.base64.slice(0, LETTERS) } : said // whoever asked goes on from there
      },
      /**
       * A file by its whole path, as its agent gave a link to it: what that made for this very chat, what is in the project, and what it made anywhere else, as on the desktop
       * of its owner. Only their Orca knows which chat of its own this is, and of no other chat anything is given.
       */
      async scratch({ sessionId, path, offset, length }) {
        const { id } = sourceOf(sessionId)
        const { cwd } = await sessionOf(sessionId)
        const unlessOutside = (error) => {
          if (error.code !== 'outside') throw error
          return null
        }
        const made = await madeFor({ chatId: (await chats?.find(id))?.id, sessionId: id, cwd }, path).catch(unlessOutside)
        const inProject = made ? null : await pieceOf(await placeFor(sessionId), path, { offset, length }).catch(unlessOutside)
        if (inProject) return inProject
        const linked = made ? null : await keptIn(links, PLACE_KEPT, sessionId, async () => linksIn(await ownHere.items(sessionId, { limit: Infinity }), cwd))
        return pieceAt(made ?? await madeBeside(linked, cwd, path), { offset, length })
      },
      received: (which) => received.pieceOf(which),
      /** `shown`: as its path stands in the conversation, for whoever reads that. */
      async begin(given) {
        const { cwd } = await sessionOf(given.sessionId)
        const { uploadId, path, atOnce } = await received.begin(given)
        return { uploadId, path, atOnce, shown: createPortable({ projectRoot: cwd, home: homedir() }).words(path) }
      },
      add: (piece) => received.add(piece),
      finish: (which) => received.finish(which),
      giveUp: (which) => received.giveUp(which)
    }
    return {
      methods: Object.fromEntries(FILE_CALLS.map((name) => [`files.${name}`, async (params, callId) => {
        await requireAllowed(params, callId)
        return does[name](params)
      }])),
      run: (signal) => received.keepTidy(signal)
    }
  }
}
