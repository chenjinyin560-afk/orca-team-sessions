/**
 * What people change in the settings about themselves and, as administrators, about the team: the name they are called by,
 * and which pages there are. `node server/switch.mjs` turns every block off and on, this only those that are a page. For
 * the panel, and for the pages of administrators in a browser. What a block is made of, `blocks.mjs` says.
 */
import { Refusal } from '../http.mjs'
import { nameFrom } from '../names.mjs'
import { RENAMED } from '../store.mjs'

/** The blocks that are a page of the panel, as their tabs say. */
const PAGES = [['feishu', '飞书'], ['knowledge', '知识'], ['skills', '技能']]

/** @type {import('../blocks.mjs').Block} */
export const settings = {
  name: 'settings',
  create({ store, features, tell, noteDeed }) {
    const everyone = () => store.listUsers().map(({ id }) => id)
    return {
      routes: [
        ['PUT', '/api/settings/name', { kind: 'app' }, ({ user, body }) => rename(user, body.name)],
        ['GET', '/api/settings/pages', { kind: 'app', admin: true }, () => PAGES.map(([name, label]) => ({ name, label, isOn: !features.isOff(name) }))],
        ['PUT', '/api/settings/pages/:name', { kind: 'app', admin: true }, ({ user, params, body }) => turn(user, params.name, body.isOn)]
      ]
    }

    /** People are told apart by their names: nobody gets one that somebody has, or had. */
    function rename(user, typed) {
      const name = nameFrom(typed)
      if (name === user.name) return { name }
      const namesake = store.findUserByName(name)
      if (namesake && namesake.id !== user.id) throw new Refusal(409, 'name_taken', '这个名字有人在用，或者以前用过，换一个')
      store.renameUser(user.id, name)
      store.note(user.id, `${RENAMED} ${user.name}`)
      tell([user.id], 'me')
      tell(everyone(), 'sessions')
      return { name }
    }

    /** What is there already stays, and is there again once it is on. */
    function turn(admin, name, isOn) {
      const label = new Map(PAGES).get(name)
      if (!label || typeof isOn !== 'boolean') throw new Refusal(400, 'bad_input', '没有这一块功能')
      if (features.isOff(name) !== isOn) return
      store.turnFeature(name, isOn)
      const deed = `${isOn ? '打开' : '关掉'}了${label}`
      noteDeed(admin, deed, [{ to: everyone(), text: isOn ? deed : `${deed}，以前的都还在，再打开就有` }])
      tell(everyone(), 'features')
    }
  }
}
