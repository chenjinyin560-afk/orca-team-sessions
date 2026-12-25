/**
 * 技能 on a computer that is reached over SSH or in WSL: what its owner's panel asks of it, and what it does by itself when
 * something is taken back. On the computer that Orca itself runs on, the plugin does the same without this, as it also does
 * where that computer was not connected to the team (src/skills/). What a block is made of, `blocks.mjs` says.
 */
import { hostname } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { SkillsComputer } from './computer.mjs'

/** How often it asks by itself how things stand: what it was told while the connection was gone, it did not hear. */
const EVERY = 10 * 60_000

/** @type {import('../blocks.mjs').HostBlock} */
export const skills = { name: 'skills', create }

/** @param {import('../blocks.mjs').HostNeeds} needs @returns {import('../blocks.mjs').HostBegun} */
function create({ link, place, folder, log }) {
  if (place === 'local') return {}
  // Only while its owner asks this computer to install it does the server give it the files.
  const computer = new SkillsComputer({ folder, log, fetch: (id, version) => link.call('GET', `/api/skills/${id}/files?version=${version}`) })
  let going = Promise.resolve()
  /** One after the other: two at once would take the same thing away twice. */
  const settle = () => (going = going.then(async () => {
    const { computer: own } = await computer.about()
    await computer.settle(link.server, (ids) => link.call('POST', '/api/skills/states', { ids }), (id, version, state) => link.call('POST', `/api/skills/${id}/installed`, { computer: own, name: hostname(), version, state }), async ({ standing, others, copies }) => {
      if (others.length > 0) log(`技能：下架 ${standing.name} 时，${others.join('、')} 的配置里那一条已经不是当初装的了，没有动`)
      if (copies.length > 0) log(`技能：下架 ${standing.name} 时，插件的备份没改成，里面可能还有密钥：${copies.join('、')}`)
    })
  }).catch((error) => {
    if (error.code !== 'no_route') log(`技能：${error.message}`) // a server from before this block, or with it turned off
  }))
  return {
    methods: {
      'skills.about': () => computer.about(),
      'skills.clash': (what) => computer.clash(what),
      'skills.asksForGit': ({ folder: at }) => computer.asksForGit(at),
      'skills.install': (what) => computer.install(what),
      'skills.update': (what) => computer.update(what),
      'skills.rearrange': ({ key, how }) => computer.installer.rearrange(key, how),
      'skills.takeAway': (which) => computer.takeAway(which),
      'skills.putBack': ({ name }) => computer.installer.putBack(name),
      'skills.leave': (what) => computer.leave(what),
      'skills.lock': () => computer.lock(),
      'skills.installServer': (what) => computer.installServer(what),
      'skills.namesTaken': (what) => computer.namesTaken(what),
      'skills.compareServer': (what) => computer.compareServer(what),
      'skills.renoteServer': (what) => computer.renoteServer(what),
      'skills.takeAwayServer': async (which) => {
        const { others, copies, elsewhere } = await computer.takeAwayServer(which)
        return { others, copies, elsewhere }
      }
    },
    async run(signal) {
      // What was begun when this program ended is not left half done.
      await computer.whole.recover().catch((error) => log(`技能：上次没装完的没能还原：${error.message}`))
      while (!signal.aborted) {
        await settle()
        await sleep(EVERY, undefined, { signal }).catch(() => {})
      }
    },
    hear: (type) => {
      if (type === 'skills.changed') void settle()
    }
  }
}
