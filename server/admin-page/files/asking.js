/** What the page asks of the server. All of it lies under the address of the page itself, wherever that is. */

/** `…/admin`, also where the address goes on behind that. */
const HERE = location.pathname.replace(/\/+$/, '')
/** What colleagues have as the address of the server. */
export const SERVER = `${location.origin}${HERE.replace(/\/admin$/, '')}`

/** `code`: what the server calls it; `away`: it was not reached; `no_route`: that part of the server is turned off. */
export class Failure extends Error {
  constructor(code, words) {
    super(words)
    this.code = code
  }
}

async function ask(method, path, body) {
  const answer = await fetch(`${HERE}/${path}`, { method, cache: 'no-store', ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
    .catch(() => { throw new Failure('away', '连不上团队服务器') })
  const said = await answer.json().catch(() => ({}))
  if (!answer.ok) throw new Failure(said.code ?? 'error', said.message ?? `团队服务器回了 ${answer.status}`)
  return said
}

/** @param {string} path as the plugin asks for it, without the `/` in front @param {Record<string, string | number>} [query] */
export const read = (path, query) => ask('GET', `${path}${query ? `?${new URLSearchParams(query)}` : ''}`)
/** The same of a part that can be turned off: null while it is. */
export const readIfOn = (path, query) => read(path, query).catch((error) => {
  if (error.code !== 'no_route') throw error
  return null
})

/** Changes one thing. What lets the page do so works once, and is asked for each time. */
export async function change(path, body = {}) {
  const { once } = await read('once')
  return ask('POST', path, { ...body, once })
}

export const enter = (pass) => ask('POST', 'enter', { pass })
