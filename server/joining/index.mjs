/**
 * What makes joining easy: an address that is the invitation itself, `<server>/join#<code>`. Whoever opens it reads the two
 * steps, and whoever pastes it into the plugin has given the server and the code at once. What stands behind the `#` a
 * browser keeps to itself: neither the log of what is in front of the server has it, nor a chat that looks what is behind
 * the address. What a block is made of, `blocks.mjs` says. Joining goes on without this: with the address and the code, as
 * before.
 */
import { text } from '../http.mjs'
import { page } from './page.mjs'

/** Only what `newCode` makes is in such an address. */
const CODE = /^[\w-]{6,100}$/

/** @type {import('../blocks.mjs').Block} */
export const joining = {
  name: 'joining',
  create({ store }) {
    return {
      routes: [
        // It stands in the body: an address is written down by whatever is on the way.
        ['POST', '/api/joining/check', { open: true }, ({ body }) => goodFor(text(body.code, 'code'))],
        ['GET', '/join', { open: true, stream: true }, ({ response }) => page(response)]
      ]
    }

    /**
     * What a code is good for: `new`, whoever has it is new in the team and needs a name; `known`, it is a login of the one
     * with this `name`, who is told before it is used: it may be another person who has it here. null: for nothing, or it
     * is none of these, as the one that the first administrator has. It is only looked at, and not used up. That somebody
     * hears the name tells them nothing new: with the same code they could sign in as that person.
     */
    function goodFor(code) {
      const found = CODE.test(code) && (store.findCode('invite', code) ?? store.findCode('relogin', code))
      if (!found) return { kind: null }
      return found.userId ? { kind: 'known', name: store.findUser(found.userId).name } : { kind: 'new' }
    }
  }
}
