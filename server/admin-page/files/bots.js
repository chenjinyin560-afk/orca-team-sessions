/** 机器人: whose there are, whether each is connected, and why some did not answer lately. Never what was asked or answered. */
import { readIfOn } from './asking.js'
import { empty, facts, h, muted, table, tag } from './parts.js'
import { dayAndTime } from './words.js'

const STATES = {
  online: ['ok', '连着'], connecting: ['', '正在连'], away: ['danger', '连不上飞书'], refused: ['danger', '密钥不能用了'], locked: ['danger', '密钥要换一次'], stopped: ['', '停用了'], unmade: ['', '还没建完']
}

export function bots(app) {
  let opened = ''
  return {
    name: 'bots',
    title: '机器人',
    read: () => readIfOn('api/feishu/bot/overview').then((all) => ({ all })),
    about: ({ all }) => (all ? `${all.length} 个，${all.filter(({ state }) => state === 'online').length} 个连着` : ''),
    body({ all }) {
      if (!all) return empty('飞书这一块在服务器上关掉了。')
      if (all.length === 0) return empty('还没有人建机器人。')
      return table({
        label: '机器人', columns: [['机器人', ''], ['谁建的', 'w15'], ['连没连上', 'w20'], ['在几个群里', 'w15'], ['7 天里没答成', 'w15']],
        rows: all.map((bot) => ({
          key: bot.id, isOpen: bot.id === opened, onOpen: () => { opened = bot.id; app.draw() },
          cells: [bot.name, makerOf(bot), stateOf(bot), bot.isMine ? `${bot.groups} 个` : muted('—'), bot.failed > 0 ? h('span', { class: 'warnfg' }, `${bot.failed} 句`) : '没有']
        }))
      })
    },
    side({ all }) {
      const bot = all?.find(({ id }) => id === opened)
      if (!bot) return null
      return {
        title: [h('h2', null, bot.name), h('p', { class: 'muted' }, `${makerOf(bot)}建的`)],
        body: [
          h('section', { class: 'part' }, h('h3', null, '这个机器人'), facts(['连没连上', stateOf(bot), bot.isMine && bot.why && h('div', { class: 'muted' }, bot.why)], bot.isMine && ['在几个群里', `${bot.groups} 个`]),
            !bot.isMine && h('p', { class: 'muted' }, '在哪些群里、谁问的，只有建它的人看得到。')),
          h('section', { class: 'part' }, h('h3', null, '7 天里没答成的'), bot.failed === 0 ? muted('没有') : bot.isMine ? oneByOne(bot) : counted(bot))
        ]
      }
    },
    close() {
      opened = ''
    }
  }
}

const makerOf = ({ isMine, by }) => (isMine ? '你' : by.name)
const stateOf = ({ state }) => tag(...STATES[state] ?? STATES.connecting)
const oneByOne = ({ last, failed }) => [h('ul', { class: 'lines' }, last.map(({ at, why }) => h('li', null, muted(dayAndTime(at)), h('div', null, why)))), failed > last.length && h('p', { class: 'muted' }, `只列最近 ${last.length} 句。问了什么、答了什么，在插件的“飞书 → 消息”里看。`)]
const counted = ({ reasons }) => h('ul', { class: 'lines' }, reasons.map(({ why, times }) => h('li', { key: why }, why, muted(` ${times} 次`))))
