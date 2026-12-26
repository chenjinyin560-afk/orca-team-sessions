/**
 * Who is signed in at the page of administrators. The way in is a pass that their Orca asks for: it works once, within a minute. The page
 * gives it back for a cookie, which works for eight hours at most. It belongs to the login of the Orca that asked: once that has ended, as when they leave the
 * team there or sign in anew, so has this. Whether they are in the team and an administrator is asked again with every request. Of a pass and of a
 * cookie no more is kept than what each can be known by.
 */
import { randomBytes } from 'node:crypto'
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { hashOf } from '../store.mjs'

const [MINUTE, HOUR] = [60_000, 3_600_000]
const [PASS_LASTS, LOGIN_LASTS] = [MINUTE, 8 * HOUR]
/** For one change each: so many can be out at once for one login, the oldest goes first. */
const [ONCE_LASTS, MOST_ONCE] = [5 * MINUTE, 20]

const COOKIE = 'team_sessions_admin'
const IN_COOKIE = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`)
export const WAY_IN = '从插件里点“打开管理后台”进来'

/** `origin`: the address that the page was opened at, as the browser says it. Of a proxy in front of this server nobody has to say what it is called there. */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS admin_page_logins (hash TEXT PRIMARY KEY, login_id TEXT NOT NULL REFERENCES logins (id) ON DELETE CASCADE, origin TEXT NOT NULL, until INTEGER NOT NULL);
`
/** The administrator with the login `l`, as long as they are one. */
const ADMINISTRATOR = 'FROM logins l JOIN tokens t ON t.hash = l.hash JOIN users u ON u.id = t.user_id AND u.is_admin = 1 AND u.left_at IS NULL'

const secret = () => randomBytes(32).toString('base64url')

/** @param {import('../store.mjs').Store} store */
export function createPageLogins(store) {
  const { get, run } = store.tables(SCHEMA)
  /** Hash of a pass -> of which login it is, and until when it works. */
  const passes = new Map()
  /** Hash of a cookie -> what lets it change one thing each, with until when. @type {Map<string, Map<string, number>>} */
  const once = new Map()
  return { passFor, enter, whoAsks, onceFor, spend, leave }

  /** @param {{ loginId: string }} user in their Orca */
  function passFor({ loginId }) {
    for (const [hash, { until }] of passes) if (until < now()) passes.delete(hash)
    const pass = secret()
    passes.set(hashOf(pass), { loginId, until: now() + PASS_LASTS })
    return pass
  }

  /** @param {string | undefined} origin as the browser says it of the page that asks @returns {string} the cookie */
  function enter(pass, origin) {
    const hash = hashOf(pass)
    const { loginId, until = 0 } = passes.get(hash) ?? {}
    passes.delete(hash)
    if (until < now() || !get(`SELECT 1 ${ADMINISTRATOR} WHERE l.id = ?`, loginId)) throw new Refusal(403, 'bad_pass', `这个链接用过了，或者过了一分钟。再${WAY_IN}`)
    if (!URL.canParse(origin ?? '')) throw new Refusal(403, 'forbidden', '浏览器没有说这一页是从哪里打开的，换一个浏览器试试')
    const token = secret()
    run('DELETE FROM admin_page_logins WHERE until < ?', now())
    run('INSERT INTO admin_page_logins VALUES (?, ?, ?, ?)', hashOf(token), loginId, origin, now() + LOGIN_LASTS)
    return cookie(token, origin, LOGIN_LASTS)
  }

  /**
   * In the place of a login in the head of a request, for what the page asks. What changes something has to come from that page itself.
   * @param {import('node:http').IncomingMessage} request
   */
  function whoAsks({ method, headers }) {
    const token = IN_COOKIE.exec(headers.cookie ?? '')?.[1]
    const [hash, who] = token ? [hashOf(token), find(hashOf(token))] : []
    if (!who) throw new Refusal(401, 'signed_out', WAY_IN)
    const { origin, ...user } = who
    if (method !== 'GET' && headers.origin !== origin) throw new Refusal(403, 'forbidden', '这个请求不是从管理后台发来的，没有做')
    return { ...user, isAdmin: true, kind: 'app', page: hash }
  }

  function find(hash) {
    const who = get(`SELECT u.id, u.name, l.id AS loginId, p.origin ${ADMINISTRATOR} JOIN admin_page_logins p ON p.login_id = l.id WHERE p.hash = ? AND p.until >= ?`, hash, now())
    if (!who && get('SELECT 1 FROM admin_page_logins WHERE hash = ?', hash)) end(hash) // it does not work again once they are an administrator again
    return who
  }

  /** With this, the page may change one thing. Another site can have a browser ask for it, and does not get to read it. */
  function onceFor({ page }) {
    const mine = once.get(page) ?? new Map()
    for (const [value, until] of mine) if (until < now() || mine.size >= MOST_ONCE) mine.delete(value)
    const value = secret()
    once.set(page, mine.set(value, now() + ONCE_LASTS))
    return value
  }

  function spend({ page }, value) {
    const until = once.get(page)?.get(value) ?? 0
    once.get(page)?.delete(value)
    if (until < now()) throw new Refusal(403, 'not_once', '没有做：这一下已经点过，或者放得太久了。再点一次')
  }

  /** @returns {string} what takes the cookie away */
  function leave({ page }, origin) {
    end(page)
    return cookie('', origin, 0)
  }

  function end(hash) {
    once.delete(hash)
    run('DELETE FROM admin_page_logins WHERE hash = ?', hash)
  }
}

/** Without a path: so a browser gives it back under `…/admin` alone, wherever that is, and nothing else of this server ever gets it. */
function cookie(token, origin, lasts) {
  return `${COOKIE}=${token}; Max-Age=${lasts / 1_000}; HttpOnly; SameSite=Strict${origin?.startsWith('https:') ? '; Secure' : ''}`
}
