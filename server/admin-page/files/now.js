/** 动态: who is there now, at which computer and with which versions, and what was shared today. */
import { read, readIfOn } from './asking.js'
import { empty, h, muted, section, table, tag } from './parts.js'
import { dayAndTime, kindOfPlace, midnight } from './words.js'

const DID = { shared: '共享了', changed: '改了给谁看', stopped: '停止共享', left: '移除同事，跟着删掉了' }

export const now = () => ({
  name: 'now',
  title: '动态',
  async read() {
    const [people, versions, shared] = await Promise.all([read('api/admin-page/now'), readIfOn('api/reports/versions'), read('api/admin-page/sharing', { since: midnight() })])
    return { people, versions, shared }
  },
  about: ({ people }) => `${people.length} 人，${people.filter(({ online }) => online).length} 人在线`,
  body: ({ people, versions, shared }) => [
    section('现在在线', null, people.some(({ online }) => online)
      ? table({ label: '现在在线', columns: [['成员', 'w25'], ['电脑', 'w25'], ['插件', 'w25'], ['Orca', 'w25']], rows: people.filter(({ online }) => online).flatMap((person) => rowsOf(person, versions)) })
      : empty('现在没有人在线。')),
    section('今天的共享', '只列你打得开的会话。停止共享的，名字也跟着删掉了。', shared.length > 0
      ? table({ label: '今天的共享', columns: [['时间', 'w15'], ['谁', 'w15'], ['做了什么', 'w20'], ['会话', ''], ['给谁看', 'w25']], rows: shared.map(sharedRow) })
      : empty('今天还没有。'))
  ]
})

/** One for each computer. Some only read along, with none connected. */
function rowsOf({ id, name, computers }, versions) {
  if (computers.length === 0) return [{ key: id, cells: [name, muted('开着 Orca，没连电脑'), '', ''] }]
  return computers.map((computer, nth) => ({ key: `${id} ${nth} ${computer.name}`, cells: [nth === 0 ? name : '', ...cellsOf(computer, versions)] }))
}

function cellsOf({ name, place, login, isOld }, versions) {
  const kind = kindOfPlace(place)
  // No plugin runs there, and no Orca: only the program that the plugin has put there.
  if (kind) return [[name, muted(` ${kind}`)], [muted('小程序'), isOld && h('span', null, ' ', tag('warn', '旧了'))], '']
  const { plugin = '', orca = '', isPluginOld, isOrcaOld } = versions?.logins[login] ?? {}
  return [name, versionOf(plugin, isPluginOld, versions?.newest.plugin), versionOf(orca, isOrcaOld, versions?.newest.orca)]
}

const versionOf = (version, isOld, newest) => (version === '' ? muted('不知道') : [version, isOld && h('span', null, ' ', tag('warn', `旧了，最新 ${newest}`))])

const sharedRow = ({ id, at, name, did, title, to }) => ({ key: String(id), cells: [dayAndTime(at), name, DID[did], title ?? muted('一个会话'), to || muted('没有人了')] })
