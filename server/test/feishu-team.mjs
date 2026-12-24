/** For tests of 飞书项目 at the team server: people with their computers, a made-up Feishu behind those, and addresses that something is sent to. */
import { mkdirSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { afterEach, beforeEach } from 'node:test'
import { fakeFeishu, LI, SPACE, SPRINT, WANG, ZHOU } from '../../test/fake-meegle.mjs'
import { computerOf } from '../../test/feishu-colleague.mjs'
import { now, pass } from '../clock.mjs'

export const MINUTE = 60_000
export const HERE = { space: SPACE.key, iteration: SPRINT }
/** What is chosen where nothing is said, but that it does not wait for the morning: tests run at any time of the day. */
const AT_ONCE = { quiet: false, merged: false }

/** Call it once in a file, with what `teamServer` gave. The clock of the server is ahead of the real one once a test has let time pass: what happens in Feishu has its time. */
export function feishuTeam(team) {
  const play = { feishu: null, li: null, wang: null, zhou: null, put, does, hears, sends, listen, watch, hook }
  const listeners = []
  beforeEach(async () => {
    const folder = path.join(team.folder, 'feishu')
    mkdirSync(folder)
    play.feishu = fakeFeishu(folder)
    // 小李 is the administrator, repairs, and is first; 小王 tests; 小周 is a colleague like any other.
    const li = await team.join('小李', 'setup')
    const code = async () => (await li.call('POST', '/api/invites')).code
    const [wang, zhou] = [await team.join('小王', await code()), await team.join('小周', await code())]
    for (const [name, link, key] of [['li', li, LI], ['wang', wang, WANG], ['zhou', zhou, ZHOU]]) play[name] = Object.assign(computerOf(link, play.feishu, key), { link, user: link.user })
  })
  afterEach(() => {
    for (const listener of listeners.splice(0)) listener.close()
  })
  return play

  /** A list tells of a change to the second: what happens here happens some seconds after what was before. */
  function put(about) {
    pass(2_000)
    return play.feishu.put({ updatedAt: now(), ...about })
  }

  function does(by, number, what) {
    pass(2_000)
    play.feishu.does(by, number, { at: now(), ...what })
  }

  /** What somebody reads of an iteration: what happened there, in short. */
  async function hears(who, iteration = SPRINT) {
    return (await who.toldIn(iteration, SPACE.key)).changes.map(({ number, what }) => `${number.slice(-1)} ${what}`)
  }

  /** What one of their sessions is to be told: `place` is what the server calls that session. @returns the id of it */
  async function watch(who, edit = {}, { iteration = SPRINT, kind = 'session', id = null } = {}) {
    const { subId } = await who.link.call('POST', '/api/feishu/project/subs', { ...HERE, iteration, name: '第一个迭代', link: 'https://project.feishu.cn/demo/sprint/detail/1', id, kind, edit: { ...(kind === 'session' ? { place: 'place-1' } : AT_ONCE), ...edit } })
    return subId
  }

  /** An address that takes what is sent there. `treat` says what it answers: a status, 'hang', or a promise of one of these; `body` what it says with that. */
  async function listen(treat = () => 200, body = '{}') {
    const heard = []
    const listener = http.createServer((request, response) => {
      let text = ''
      request.on('data', (chunk) => { text += chunk })
      request.on('end', async () => {
        heard.push({ headers: request.headers, body: JSON.parse(text) })
        const status = await treat(heard.length)
        if (status !== 'hang') response.writeHead(status, { 'content-type': 'application/json' }).end(body)
      })
    })
    await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
    listeners.push({ close: () => { listener.closeAllConnections(); listener.close() } })
    return { heard, port: listener.address().port, address: `http://127.0.0.1:${listener.address().port}/hook` }
  }

  /** Has an iteration told to an address. It is inside, so an administrator says first that it may be; what was sent to try it is forgotten. */
  async function hook(who, to, edit = {}) {
    const add = async (by, allow) => (await by.link.call('POST', '/api/feishu/project/hooks', { ...HERE, name: '第一个迭代', link: '', address: to.address, allow })).id
    const first = await add(play.li, true)
    await watch(play.li, { on: false }, { kind: 'webhook', id: first })
    await play.li.link.call('POST', `/api/feishu/project/subs/${first}/remove`)
    const id = await add(who, false)
    await watch(who, edit, { kind: 'webhook', id })
    to.heard.length = 0
    return id
  }

  /** Lets the server send what is due: it looks every minute. */
  async function sends(minutes = 1) {
    for (let count = 0; count < minutes; count++) {
      pass(MINUTE)
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
  }
}
