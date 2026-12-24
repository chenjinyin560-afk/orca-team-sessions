/**
 * 知识 on a computer: a copy of the entries, for an agent that looks something up while the team server cannot be reached. The way
 * to them is the team's skill and the command `team know` (`host/cli/know.mjs`). What a block is made of, `blocks.mjs` says.
 */
import { rmSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { takeOutHooks } from './old-hooks.mjs'
import { LIST, writePrivately } from './place.mjs'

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
        takeOutHooks(log)
        for (let refreshedAt = 0; !signal.aborted; await sleep(SECOND, undefined, { signal }).catch(() => {})) {
          // Also once in a while without having heard of a change: the connection may have been away when there was one.
          const passed = Date.now() - refreshedAt
          if (!(isStale && passed > REFRESH_AFTER) && passed < 15 * MINUTE) continue
          refreshedAt = Date.now()
          await refresh().then(() => { isStale = false }, (error) => error.code === 'unreachable' || log(`没有取到团队知识：${error.message}`))
        }
        // Who has left the team has none of its knowledge any more. That is not known here by itself: the server says it.
        await refresh(LAST_LIMIT).catch(() => {})
      }
    }

    /** Without the block at the server, the copy goes: what is not looked after any more is not handed out. */
    async function refresh(timeout = MINUTE) {
      try {
        writePrivately(LIST, JSON.stringify(await link.call('GET', '/api/knowledge/handed', undefined, { timeout })))
      } catch (error) {
        if (!NOT_THERE.includes(error.code)) throw error
        rmSync(LIST, { force: true })
      }
    }
  }
}
