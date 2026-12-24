/**
 * 知识 on a computer: a copy of the entries, for an agent that looks something up while the team server cannot be reached, or from a
 * session that is nobody else's to know of. The way to them is the team's skill and the command `team know`
 * (`host/cli/know.mjs`). What a block is made of, `blocks.mjs` says.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { takeOutHooks } from './old-hooks.mjs'
import { beginCopy, forgetCopy, keepCopy } from './place.mjs'

const [SECOND, MINUTE] = [1_000, 60_000]
/** Changes come one after the other while somebody goes through what was found at night. */
const REFRESH_AFTER = 5 * SECOND
/** For the last question of a program that ends. */
const LAST_LIMIT = 3_000
/** What the server says when it does not have this block, or has it turned off. */
const NOT_THERE = ['no_route', 'signed_out']

/** @type {import('../blocks.mjs').HostBlock} */
export const knowledge = {
  name: 'knowledge',
  create({ link, log }) {
    let isStale = true
    return {
      methods: {},
      hear(type) {
        if (type === 'knowledge.changed') isStale = true
      },
      async run(signal) {
        beginCopy(link)
        takeOutHooks(log)
        for (let refreshedAt = 0; !signal.aborted; await sleep(SECOND, undefined, { signal }).catch(() => {})) {
          // Also once in a while without having heard of a change: the connection may have been away when there was one.
          const passed = Date.now() - refreshedAt
          if (!(isStale && passed > REFRESH_AFTER) && passed < 15 * MINUTE) continue
          refreshedAt = Date.now()
          await refresh().then(() => { isStale = false }, (error) => error.code === 'unreachable' || log(`没有取到团队知识：${error.message}`))
        }
        // Where this ends as the server has put this login out, only the server knows that: the copy goes then. Nothing new is kept any more.
        await handed(LAST_LIMIT).catch(() => {})
      }
    }

    async function refresh() {
      const given = await handed(MINUTE)
      if (given) keepCopy(link, given)
    }

    /** Without the block at the server, the copy goes: what is not looked after any more is not handed out. */
    async function handed(timeout) {
      try {
        return await link.call('GET', '/api/knowledge/handed', undefined, { timeout })
      } catch (error) {
        if (!NOT_THERE.includes(error.code)) throw error
        forgetCopy(link)
        return null
      }
    }
  }
}
