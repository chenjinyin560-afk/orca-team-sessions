/**
 * Has the addresses in a colleague's session open (`http://localhost:3000`): Orca listens on that port here, as it does for any remote
 * machine, and brings each connection of the browser to this machine (tunnel.mjs), which has the team server pass it on to the
 * computer of the session (host/side-acts). Who may have what is decided there; what is said here is only why something does not open.
 *
 * An Orca names the port and nothing else, and all colleagues are one machine to it. So the session is the one that this person has in
 * front of them, if it speaks of that port, and else the one that the port was opened for last.
 */
import { joinPipe } from '../side-acts/pipe.mjs'
import { portsInText } from '../side-acts/ports.mjs'
import { whyMayNot, wordsOf } from './acts.mjs'
import { REFUSED, Refused } from './quiet.mjs'
import { tunnelOf } from './tunnel.mjs'

const LOOPBACK = ['localhost', '127.0.0.1', '::1', '[::1]']
const REMEMBERED = 40
/** A page asks for many things at once: why none of it came is said once under the conversation. */
const SAID_FOR = 10_000

/**
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link
 * @param {{ session: (id: string) => import('./machine.mjs').Session | null }} about.names
 * @param {{ remark: (session: object, text: string) => void }} about.contents
 */
export function createPreviews({ link, names, contents }) {
  /** The sessions that this person looked at, the last one last. */
  let looked = []
  /** Port -> the session that it was opened for last. @type {Map<number, string>} */
  const openedFor = new Map()
  const tunnels = new Map()
  let generation = 0
  let said = { text: '', at: 0 }

  function looksAt(id) {
    looked = [...looked.filter((one) => one !== id), id].slice(-REMEMBERED)
  }

  /** @param {(id: string) => boolean} isOnScreen */
  function sessionFor(port, isOnScreen) {
    const inFront = looked.toReversed().map(names.session).find((one) => one && !one.isGone && isOnScreen(one.id) && speaksOf(one, port))
    const session = inFront ?? names.session(openedFor.get(port) ?? '')
    if (!session || session.isGone) throw new Error(`没找到是哪个会话给的 localhost:${port}。先点开那个会话，再点一次它给的地址`)
    openedFor.set(port, session.id)
    return session
  }

  /** @param {{ host: string, port: number }} target @param {import('./tunnel.mjs').Side} side @param {(id: string) => boolean} isOnScreen */
  async function connect({ host, port }, side, isOnScreen) {
    if (!LOOPBACK.includes(host.toLowerCase())) throw new Error('只能打开 localhost 上的地址')
    const session = sessionFor(port, isOnScreen)
    try {
      const why = whyMayNot(session, '打开它给的预览')
      if (why) throw new Error(why)
      const { key } = await link.call('POST', `/api/side-acts/${encodeURIComponent(session.sharedId)}/previews`, { port }, { timeout: 25_000 })
      return joinPipe({ link, key, ...side })
    } catch (error) {
      const text = `localhost:${port} 没有打开：${wordsOf(error, session)}`
      if (said.text !== text || Date.now() - said.at > SAID_FOR) contents.remark(session, text)
      said = { text, at: Date.now() }
      throw new Error(wordsOf(error, session), { cause: error })
    }
  }

  return {
    looksAt,
    /**
     * An Orca wants to bring connections here. Where nothing was opened yet this is somebody's click, and why it cannot be is shown to them at once.
     * @param {{ sendBinary: (bytes: Buffer) => void, onBinary?: (bytes: Buffer) => void, close: (code?: number) => void }} caller @param {(id: string) => boolean} isOnScreen
     */
    begins(caller, isOnScreen) {
      const session = names.session(looked.at(-1) ?? '')
      const why = openedFor.size === 0 && session && isOnScreen(session.id) ? whyMayNot(session, '打开它给的预览') : ''
      if (why) throw new Refused(REFUSED, why)
      tunnels.get(caller)?.close()
      const tunnel = tunnelOf({ generation: ++generation, send: (frame) => caller.sendBinary(frame), connect: (target, side) => connect(target, side, isOnScreen), onBroken: () => caller.close(1002) })
      tunnels.set(caller, tunnel)
      caller.onBinary = tunnel.takes
      return { type: 'ready', tunnelGeneration: generation }
    },
    /** Its line is gone, or it wants no more. */
    ends(caller) {
      tunnels.get(caller)?.close()
      tunnels.delete(caller)
      caller.onBinary = undefined
    }
  }
}

const textsIn = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : [])
const speaksOf = ({ items = [] }, port) => items.some(({ body }) => textsIn(body).some((text) => portsInText(text).includes(port)))
