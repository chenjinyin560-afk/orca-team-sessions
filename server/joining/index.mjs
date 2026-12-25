/**
 * What makes joining easy: an address that is the invitation itself, `<server>/join#<code>`. Whoever opens it reads the two
 * steps, and whoever pastes it into the plugin has given the server and the code at once. What stands behind the `#` a
 * browser keeps to itself: neither the log of what is in front of the server has it, nor a chat that looks what is behind
 * the address. What a block is made of, `blocks.mjs` says. Joining goes on without this: with the address and the code, as
 * before; what a code is good for, the server says either way (`/api/join/whose`).
 */
import { page } from './page.mjs'

/** @type {import('../blocks.mjs').Block} */
export const joining = {
  name: 'joining',
  create: ({ store }) => ({ routes: [['GET', '/join', { open: true, stream: true }, ({ response }) => page(response, { storesSome: store.getRules().repositories.length > 0 })]] })
}
