/**
 * 管理后台, for administrators in a browser, at `<server>/admin`: who is there, what went wrong, the members, and the bots. It is
 * opened from the settings of the plugin, which brings a pass along behind the `#`, where neither this server's log nor that of a proxy has it; see `logins.mjs`.
 *
 * It has no rules of its own. What it asks and does are the routes that the plugin has as well, as far as each says `onPage`: they are there
 * once more under `/admin`, for whoever is signed in at the page. So what an administrator may not read there stays as it is: what others share with others,
 * and what bots are asked. What a block is made of, `../blocks.mjs` says.
 */
import { text } from '../http.mjs'
import { createPageLogins } from './logins.mjs'
import { createNow } from './now.mjs'
import { FILES, page, sendFile } from './page.mjs'

/** Nothing that the page sends is large. */
const MOST = 16 * 1024

/** @type {import('../blocks.mjs').Block} */
export const adminPage = { name: 'admin-page', create }

/** @param {import('../blocks.mjs').Needs} needs */
function create({ store, live }) {
  const logins = createPageLogins(store)
  const { people, sharing } = createNow({ store, live })
  const [ADMIN, SIGNED_IN] = [{ kind: 'app', admin: true, onPage: true }, { whoAsks: logins.whoAsks, most: MOST }]
  return {
    routes: [
      ['POST', '/api/admin-page/pass', { kind: 'app', admin: true }, ({ user }) => ({ pass: logins.passFor(user) })],
      ['GET', '/api/admin-page/now', ADMIN, people],
      ['GET', '/api/admin-page/sharing', ADMIN, ({ user, query }) => sharing(user, query.since)],

      ['GET', '/admin', { open: true, stream: true }, ({ response }) => page(response)],
      // What the page loads lies under this address, and not beside it.
      ['GET', '/admin/', { open: true, stream: true }, ({ response }) => response.writeHead(302, { location: '../admin' }).end()],
      ...FILES.map((name) => ['GET', `/admin/${name}`, { open: true, stream: true }, ({ response }) => sendFile(response, name)]),
      ['POST', '/admin/enter', { open: true }, ({ body, response }) => {
        response.setHeader('set-cookie', logins.enter(text(body.pass, 'pass'), response.req.headers.origin))
      }],
      ['GET', '/admin/once', SIGNED_IN, ({ user, response }) => {
        response.setHeader('cache-control', 'no-store')
        return { once: logins.onceFor(user) }
      }],
      ['POST', '/admin/leave', SIGNED_IN, ({ user, body, response }) => {
        logins.spend(user, body.once)
        response.setHeader('set-cookie', logins.leave(user, response.req.headers.origin))
      }]
    ],
    onPage: (routes) => routes.filter(([, , options]) => options.onPage).map(([method, path, options, handle]) => [method, `/admin${path}`, { ...SIGNED_IN, off: options.off }, asPage(method, handle)])
  }

  /** The same, for the page. Whatever changes something needs what `/admin/once` gave for it, which works once. */
  function asPage(method, handle) {
    return (asked) => {
      const { once, ...body } = asked.body
      if (method !== 'GET') logins.spend(asked.user, once)
      asked.response.setHeader('cache-control', 'no-store')
      return handle({ ...asked, body })
    }
  }
}
