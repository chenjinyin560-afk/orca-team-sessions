/**
 * The groups into which the team puts its shared sessions, and what each member calls a session. The groups are the same for everybody: whoever
 * sees a session may put it into one, or out of it, and anybody may make one; to name it anew or take it away is for whoever made it and for
 * administrators. What somebody calls a session is theirs alone: the list says it to nobody else (`../listing.mjs`). What a block is made of, `../blocks.mjs` says.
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
    /** Their panels read the list anew, and what Orca has on its left. @template T @param {T} value @returns {T} */
    const changed = (value, whose = store.listUsers().map(({ id }) => id)) => {
      tell(whose, 'sessions')
      return value
    }
    const mayChange = (user, { by }) => user.isAdmin || by === user.id
    const nameOf = (userId) => store.findUser(userId)?.name ?? '已经离开的同事'
    /** `by`: who made it, by name. `canChange`: whether this person may name it anew and take it away. */
    const shown = (user, shelf) => ({ id: shelf.id, name: shelf.name, by: nameOf(shelf.by), canChange: mayChange(user, shelf) })
    const need = (id) => kept.find(String(id)) ?? gone()
    const gone = () => { throw new Refusal(404, 'not_found', '这个分组已经不在了，可能被删掉了') }
    function needOwn(user, id) {
      const shelf = need(id)
      if (!mayChange(user, shelf)) throw new Refusal(403, 'forbidden', `分组“${shelf.name}”是 ${nameOf(shelf.by)} 建的，只有 ${nameOf(shelf.by)} 和管理员能改名、删除`)
      return shelf
    }
    function nameFrom(typed, own) {
      const name = oneLine(typed)
      if (!name) throw new Refusal(400, 'bad_input', '给分组起个名字')
      if (tooLong(name, NAME)) throw new Refusal(400, 'bad_input', `分组名字太长了，最多 ${NAME} 个字`)
      if (kept.list().some((one) => one.name === name && one.id !== own)) throw new Refusal(409, 'name_taken', `已经有一个分组叫“${name}”了`)
      return name
    }
    return {
      routes: [
        ['GET', '/api/shelves', app, ({ user }) => kept.list().map((shelf) => shown(user, shelf))],
        ['POST', '/api/shelves', app, ({ user, body }) => {
          const name = nameFrom(body.name)
          if (kept.list().length >= MOST) throw new Refusal(409, 'too_many', `最多 ${MOST} 个分组，先删掉不用的`)
          const session = body.session ? access.allowed(user, body.session, 'view') : null
          return changed(shown(user, store.inOneStep(() => {
            const made = kept.make(user.id, name)
            if (session) kept.put(session, made.id)
            return made
          })))
        }],
        ['POST', '/api/shelves/order', app, ({ body }) => {
          if (!Array.isArray(body.ids)) throw new Refusal(400, 'bad_input', '没有说顺序')
          return changed(kept.order(body.ids.slice(0, MOST).map(String)))
        }],
        ['PUT', '/api/shelves/:id', app, ({ user, params, body }) => {
          const { id } = needOwn(user, params.id)
          return changed(kept.name(id, nameFrom(body.name, id)))
        }],
        ['DELETE', '/api/shelves/:id', app, ({ user, params }) => changed(kept.remove(needOwn(user, params.id).id))],
        ['PUT', '/api/shelves/sessions/:id', app, ({ user, params, body }) => {
          const session = access.allowed(user, params.id, 'view')
          return changed(kept.put(session, body.shelf === null ? null : need(body.shelf).id))
        }],
        ['PUT', '/api/shelves/notes/:id', app, ({ user, params, body }) => {
          const [session, note] = [access.allowed(user, params.id, 'view'), oneLine(body.note)]
          if (tooLong(note, NOTE)) throw new Refusal(400, 'bad_input', `备注太长了，最多 ${NOTE} 个字`)
          return changed(kept.note(user.id, session, note), [user.id])
        }]
      ],
      left: (userId) => kept.forget(userId),
      deleted: (session) => kept.lost(session)
    }
  }
}
