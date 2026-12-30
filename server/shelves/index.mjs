/**
 * Groups of their own that somebody puts the team's sessions into, and what they call a session. Both are theirs alone: the list
 * says them to nobody else (`../listing.mjs`), nobody hears of a change but the panels of the same person, and it is no deed that
 * anybody could read of. What a block is made of, `../blocks.mjs` says.
 */
import { Refusal } from '../http.mjs'

/** So many letters at most: more is no name, and does not fit into a row. */
const [NAME, NOTE, MOST] = [40, 60, 100]
/** Nothing that cannot be seen, and one line. Brackets stay, as people write 【告警】 in both. */
const oneLine = (typed) => (typeof typed === 'string' ? typed.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim() : '')
const tooLong = (words, most) => [...words].length > most

/** @type {import('../blocks.mjs').Block} */
export const shelves = {
  name: 'shelves',
  create({ store, access, shelves: kept, tell }) {
    const app = { kind: 'app' }
    /** Their panels read the list anew, and what Orca has on its left. */
    const changed = (user, value) => {
      tell([user.id], 'sessions')
      return value
    }
    const need = (user, id) => kept.find(user.id, String(id)) ?? gone()
    const gone = () => { throw new Refusal(404, 'not_found', '这个分组已经不在了，可能在别处删掉了') }
    function nameFrom(user, typed, own) {
      const name = oneLine(typed)
      if (!name) throw new Refusal(400, 'bad_input', '给分组起个名字')
      if (tooLong(name, NAME)) throw new Refusal(400, 'bad_input', `分组名字太长了，最多 ${NAME} 个字`)
      if (kept.list(user.id).some((one) => one.name === name && one.id !== own)) throw new Refusal(409, 'name_taken', `已经有一个分组叫“${name}”了`)
      return name
    }
    return {
      routes: [
        ['GET', '/api/shelves', app, ({ user }) => kept.list(user.id)],
        ['POST', '/api/shelves', app, ({ user, body }) => {
          const name = nameFrom(user, body.name)
          if (kept.list(user.id).length >= MOST) throw new Refusal(409, 'too_many', `最多 ${MOST} 个分组，先删掉不用的`)
          const session = body.session ? access.allowed(user, body.session, 'view') : null
          return changed(user, store.inOneStep(() => {
            const made = kept.make(user.id, name)
            if (session) kept.put(user.id, session, made.id)
            return made
          }))
        }],
        ['POST', '/api/shelves/order', app, ({ user, body }) => {
          if (!Array.isArray(body.ids)) throw new Refusal(400, 'bad_input', '没有说顺序')
          return changed(user, kept.order(user.id, body.ids.slice(0, MOST).map(String)))
        }],
        ['PUT', '/api/shelves/:id', app, ({ user, params, body }) => {
          const { id } = need(user, params.id)
          return changed(user, kept.name(user.id, id, nameFrom(user, body.name, id)))
        }],
        ['DELETE', '/api/shelves/:id', app, ({ user, params }) => changed(user, kept.remove(user.id, need(user, params.id).id))],
        ['PUT', '/api/shelves/sessions/:id', app, ({ user, params, body }) => {
          const session = access.allowed(user, params.id, 'view')
          return changed(user, kept.put(user.id, session, body.shelf === null ? null : need(user, body.shelf).id))
        }],
        ['PUT', '/api/shelves/notes/:id', app, ({ user, params, body }) => {
          const [session, note] = [access.allowed(user, params.id, 'view'), oneLine(body.note)]
          if (tooLong(note, NOTE)) throw new Refusal(400, 'bad_input', `备注太长了，最多 ${NOTE} 个字`)
          return changed(user, kept.note(user.id, session, note))
        }]
      ],
      left: (userId) => kept.forget(userId),
      deleted: (session) => kept.lost(session)
    }
  }
}
