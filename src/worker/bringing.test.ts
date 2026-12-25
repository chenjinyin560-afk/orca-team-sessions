/** A message while the server cannot be reached: when it is sent again, when not, and what is said of it. */
import { assert, test } from 'orca/testing'
import { ServerError } from '../../host/link.mjs'
import { bring } from './bringing'

const refused = () => new ServerError(0, 'unreachable', '连不上服务器', Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))
const lost = () => new ServerError(0, 'unreachable', '连不上服务器', Object.assign(new Error('closed'), { code: 'UND_ERR_SOCKET' }))
const said = (code: string) => new ServerError(422, code, `说的是 ${code}`)
/** The server has only just started, and the computer of the session has not come back to it. */
const notBack = () => Object.assign(said('offline'), { reason: 'started' })
const SENT = { repeated: false }

type Try = Error | { repeated: boolean } | 'nothing'
/**
 * @param tries what comes of each try, one after the other; `nothing`: no answer, until it is given up. `isThere`: whether the
 *   server answers each time that it is asked for; the last one holds. `known`: what it says each time that it is asked about the
 *   message; `old`: it is one from before, which cannot be asked, and `gone`: it is not there any more just then
 */
async function play(tries: Try[], { isThere = [true], known = [true] as (boolean | 'old' | 'gone')[], onAway = (_: AbortController) => {}, onAsked = (_: { since: number }) => {} } = {}) {
  const asked: { messageId: string; to: string; since: number }[] = []
  const link = {
    async call(_: string, path: string, body: { messageId: string; to: string; since: number }) {
      if (path === '/api/messages/known') {
        asked.push(body)
        onAsked(body)
        const is = known.length > 1 ? known.shift() : known[0]
        if (is === 'old') throw new ServerError(404, 'no_route', '没有这个接口')
        if (is === 'gone') throw lost()
        return { isKnown: is }
      }
      if (!(isThere.length > 1 ? isThere.shift() : isThere[0])) throw refused()
    }
  }
  const [stop, stood] = [new AbortController(), [] as string[]]
  let count = 0
  const send = (cut: AbortSignal) => new Promise<{ repeated: boolean }>((resolve, reject) => {
    const what = tries[count++]
    if (what === 'nothing') return cut.addEventListener('abort', () => reject(lost()))
    if (what instanceof Error) return reject(what)
    resolve(what)
  })
  const came = await bring(link as never, send, {
    messageId: 'm1',
    to: 's1',
    stands: (how) => {
      stood.push(Object.keys(how).map((key) => (how.away === 'computer' && key === 'away' ? 'computer' : key)).join(' '))
      if (how.away) onAway(stop)
    },
    signal: stop.signal
  }).catch(({ code }: ServerError) => code)
  return { came, count, stood, asked: asked.length }
}

// Guards 0.2.0-beta.4 and before: a message that was sent while the network was gone for a moment was left lying, with an address and an English code under it.
test('what did not get through is sent again once the server is there: also when its answer got lost, and then it is no repeated one', async () => {
  const [notLeft, answerLost, twice, atOnce] = await Promise.all([
    play([refused(), SENT], { isThere: [false, true] }), play([lost(), { repeated: true }]), play([refused(), lost(), { repeated: true }]), play([{ repeated: true }])
  ])
  assert.deepEqual(notLeft, { came: SENT, count: 2, stood: ['away waits', ''], asked: 0 })
  assert.deepEqual(answerLost, { came: SENT, count: 2, stood: ['away', 'asks'], asked: 1 })
  assert.deepEqual(twice, { came: SENT, count: 3, stood: ['away waits', '', 'away', 'asks'], asked: 1 })
  assert.deepEqual(atOnce, { came: { repeated: true }, count: 1, stood: [], asked: 0 }, 'its author sent it again by hand')
})

test('where an earlier try may have arrived, a later one that is refused does not say that it is not there; only its computer can', async () => {
  const [after, sure, atWork, takenOut, failing] = await Promise.all([
    play([lost(), said('offline')]), play([refused(), said('offline')]), play([lost(), said('working')]), play([lost(), said('withdrawn')]), play([new ServerError(500, 'error', '服务器内部出错了')])
  ])
  assert.deepEqual([after.came, sure.came, atWork.came, takenOut.came], ['unsure', 'offline', 'working', 'withdrawn'])
  assert.deepEqual([failing.came, failing.count], ['error', 1], 'the server was there, and failed')
})

test('a connection on which nothing comes is given up after some seconds, when the server does not answer anything else either', async () => {
  const began = Date.now()
  const { came, count, stood } = await play(['nothing', SENT], { isThere: [false, false, true] })
  assert.deepEqual([came, count, stood], [SENT, 2, ['away', 'asks']])
  assert.ok(Date.now() - began < 12_000)
  // An answer that only takes long, as while a closed session is opened, is waited for.
  const slow = play(['nothing']).then(() => 'given up')
  assert.equal(await Promise.race([slow, new Promise((resolve) => setTimeout(resolve, 5_000, 'still waited for'))]), 'still waited for')
})

// Guards the review of this: with an older server it was sent twice where its computer had been started anew meanwhile.
test('one that may have arrived goes again only where the server is sure of it; an older one cannot be asked, and then its author is to look', async () => {
  const [unsure, old, goneAgain, notLeft] = await Promise.all([
    play([lost(), SENT], { known: [false] }), play([lost(), SENT], { known: ['old'] }), play([lost(), SENT], { known: ['gone', true] }), play([refused(), SENT], { known: ['old'] })
  ])
  assert.deepEqual([unsure, old].map(({ came, count, asked }) => [came, count, asked]), [['unsure', 1, 1], ['unsure', 1, 1]])
  assert.deepEqual(goneAgain, { came: SENT, count: 2, stood: ['away', 'asks', 'away', 'asks'], asked: 2 }, 'that nobody heard what it said is no yes')
  assert.deepEqual([notLeft.came, notLeft.count, notLeft.asked], [SENT, 2, 0], 'one that has not left goes by itself with any server')
})

test('one that has not left can be called off while it waits', async () => {
  const { came, count, stood } = await play([refused(), SENT], { isThere: [false], onAway: (stop) => stop.abort() })
  assert.deepEqual([came, count, stood], ['unreachable', 1, ['away waits']])
})

// Guards what was seen on 12-25 with two real Orcas: the server was stopped for a minute, 小王 was back a second before 小李, and what was to go by itself was left lying in two of three.
test('it was said to go by itself: so it goes on waiting where the server has just started and the computer of the session is not back yet; not once the server does not expect that, nor where nothing was said', async () => {
  let times = 0
  const [later, never, atOnce, sure, calledOff] = await Promise.all([
    play([refused(), notBack(), notBack(), SENT]), play([refused(), notBack(), said('offline')]), play([notBack(), SENT]), play([lost(), notBack(), SENT]),
    play([refused(), notBack(), SENT], { onAway: (stop) => ++times === 2 && stop.abort() })
  ])
  assert.deepEqual(later, { came: SENT, count: 4, stood: ['away waits', '', 'computer waits', 'computer waits'], asked: 0 })
  assert.deepEqual([never.came, never.count], ['offline', 3])
  assert.deepEqual([atOnce.came, atOnce.count, atOnce.stood], ['offline', 1, []])
  assert.deepEqual([sure.came, sure.stood], [SENT, ['away', 'asks', 'computer']], 'one that may have left cannot be called off')
  assert.deepEqual([calledOff.came, calledOff.count], ['offline', 2])
})

test('once the computer is back and takes its time over it, it is on its way, and cannot be called off any more', async () => {
  const slow = play([refused(), notBack(), 'nothing', SENT], { isThere: [true, false, true] })
  assert.deepEqual((await slow).stood.slice(0, 4), ['away waits', '', 'computer waits', ''])
})

// A server that has begun anew says by that time whether it can know of the message at all. Told of the last try alone, it is sure of one that it never heard of, and that goes in twice.
test('the network goes away twice around a message: the server is asked with all the time since the first try that may have arrived', async () => {
  const asked: number[] = []
  const { came, count } = await play([lost(), lost(), SENT], { onAsked: ({ since }) => asked.push(since) })
  assert.deepEqual([came, count, asked.length], [SENT, 3, 2])
  assert.ok(asked[1]! >= asked[0]! + 1_500, `${asked[0]} ms, and then ${asked[1]} ms`)
})
