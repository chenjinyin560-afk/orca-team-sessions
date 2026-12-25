/** 飞书 at the server: one block of two parts, 飞书项目 (`project.mjs`) and the bots (`bot.mjs`). What a block is made of, `blocks.mjs` says. */
import { bot } from './bot.mjs'
import { project } from './project.mjs'

/** @type {import('../blocks.mjs').Block} */
export const feishu = {
  name: 'feishu',
  create(needs) {
    const bots = bot(needs)
    // 飞书项目 has something to say in groups, which the bots do for it: their `tell` and `groups`, see tell.mjs.
    const parts = [project(needs, bots), bots]
    return {
      routes: parts.flatMap(({ routes = [] }) => routes),
      goesWith: (userId) => Object.assign({}, ...parts.map((part) => part.goesWith?.(userId))),
      stillActs: bots.stillActs,
      left: (userId, adminId) => parts.forEach((part) => part.left?.(userId, adminId)),
      deleted: (session) => parts.forEach((part) => part.deleted?.(session)),
      stop: () => parts.forEach((part) => part.stop?.())
    }
  }
}
