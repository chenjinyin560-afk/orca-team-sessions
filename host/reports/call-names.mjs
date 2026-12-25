/** What a request to the server is called where it is noted: which way it goes, without what is asked for. */

/** The words of our own ways are short and of small letters; an id has something else in it, or is longer. */
const OUR_WORD = /^[a-z]{1,14}(?:-[a-z]{1,14}){0,3}$/
/** Behind these stands what somebody can have called something. */
const NAMED_BY_PEOPLE = ['by-name', 'named', 'tags']
const METHOD = /^[a-z][\w.-]{0,40}$/i

/** @param {string} method @param {string} path @param {any} [body] @returns {string} as `POST /api/hosts/…/call skills.list` */
export function nameOfCall(method, path, body) {
  const parts = path.split(/[?#]/)[0].split('/')
  const way = parts.map((part, nth) => (part === '' || (OUR_WORD.test(part) && !NAMED_BY_PEOPLE.includes(parts[nth - 1])) ? part : '…')).join('/')
  return `${method} ${way}${parts.at(-1) === 'call' && METHOD.test(body?.method) ? ` ${body.method}` : ''}`
}
