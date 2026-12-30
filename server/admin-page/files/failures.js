/** 运行日志: what went wrong, the same failure once, with all that helps to find it. */
import { readIfOn } from './asking.js'
import { choice, copied, empty, facts, h, muted, table, tag } from './parts.js'
import { ago, dayAndTime, toTheSecond } from './words.js'

const HOUR = 3_600_000
const LEVELS = { error: ['danger', '出错'], warn: ['warn', '有问题'], info: ['', '情况'] }
const SINCE = [['1', '1 小时以内'], ['24', '24 小时以内'], ['72', '3 天以内'], ['168', '7 天以内'], ['720', '30 天以内']]
const PARTS = { panel: '面板', worker: '插件后台', program: '电脑上的小程序', server: '团队服务器' }

export function failures(app) {
  const asked = { hours: '24', level: '', person: '', plugin: '' }
  let opened = ''
  const choose = (part) => (value) => {
    Object.assign(asked, { [part]: value })
    opened = ''
    app.reload()
  }
  return {
    name: 'log',
    title: '运行日志',
    async read() {
      const { hours, ...rest } = asked
      return { all: await readIfOn('api/reports/kinds', { since: Date.now() - Number(hours) * HOUR, ...rest }), level: asked.level }
    },
    about: (data) => (data.all ? aboutAll(listed(data)) : ''),
    bar: ({ all }) => all && [
      choice({ label: '多久以内', value: asked.hours, choices: SINCE, onChoose: choose('hours') }),
      choice({ label: '严重程度', value: asked.level, choices: [['', '出错和有问题'], ['error', '只看出错'], ['warn', '只看有问题'], ['info', '只看情况']], onChoose: choose('level') }),
      choice({ label: '谁的电脑', value: asked.person, choices: withChosen([['', '所有人'], ...all.people.map((one) => [one.id, nameOf(one)])], asked.person), onChoose: choose('person') }),
      choice({ label: '插件版本', value: asked.plugin, choices: withChosen([['', '所有版本'], ...all.versions.map((version) => [version, version])], asked.plugin), onChoose: choose('plugin') })
    ],
    body(data) {
      if (!data.all) return empty('运行日志这一块在服务器上关掉了。')
      const kinds = listed(data)
      if (kinds.length === 0) return empty('没有。')
      return table({
        label: '运行日志', columns: [['出了什么事', ''], ['次数', 'w8'], ['谁', 'w20'], ['版本', 'w20'], ['最近一次', 'w15']],
        rows: kinds.map(({ kind, called, times, people, versions, last, newest: { level, text } }) => ({
          key: kind, isOpen: kind === opened, onOpen: () => { opened = kind; app.draw() },
          cells: [[h('div', null, tag(LEVELS[level][0], LEVELS[level][1]), ` ${called}`), h('div', { class: 'muted one', title: text }, text)], times, whose(people), versions.join('、') || muted('不知道'), ago(last)]
        }))
      })
    },
    side(data) {
      const kind = data.all && listed(data).find((one) => one.kind === opened)
      if (!kind) return null
      const { called, times, people, versions, first, last, newest: { level, code, where, text, stack, ms, trail, person, from } } = kind
      return {
        title: [h('h2', null, called), h('p', { class: 'muted' }, `${code} · ${PARTS[where] ?? where}`)],
        body: [
          part('原因', h('p', { class: 'said' }, text || '没有说'), ms !== null && muted(`用了 ${ms} 毫秒`)),
          part('代码位置', stack ? h('pre', null, stack) : muted('没有记下')),
          part('出错前几步', trail.length > 0 ? h('ol', { class: 'steps' }, trail.map((step) => h('li', null, muted(toTheSecond(step.at)), ` ${step.what}`, step.ms !== undefined && muted(` ${step.ms} 毫秒`), step.ok === false && h('span', { class: 'dangerfg' }, ' 没成')))) : muted('没有记下')),
          part('有多少', facts(['严重程度', LEVELS[level][1]], ['次数', String(times)], ['谁', whose(people)], ['版本', versions.join('、') || '不知道'], ['第一次', dayAndTime(first)], ['最近一次', dayAndTime(last)])),
          part('最近这一次', facts(['谁的电脑', nameOf(person)], ...aboutComputer(from)))
        ],
        foot: copied(inWords(kind), { name: '复制这一条', onDone: (isDone) => app.tell(isDone ? '已复制' : '没有复制成，选中上面的字按 Ctrl+C') })
      }
    },
    close() {
      opened = ''
    }
  }
}

/** Without a choice, not what only says which versions there are. */
const listed = ({ all, level }) => all.kinds.filter(({ newest }) => level !== '' || newest.level !== 'info')
const aboutAll = (kinds) => (kinds.length === 0 ? '没有出错' : `${kinds.length} 种，${kinds.reduce((sum, { times }) => sum + times, 0)} 次。同一种错合成一行`)
const nameOf = ({ id, name }) => (id === 'server' ? '服务器自己' : name || '不在团队里的人')
const whose = (people) => people.map(nameOf).join('、') || '服务器自己'
const part = (title, ...children) => h('section', { key: title, class: 'part' }, h('h3', null, title), children)
/** What was chosen stays there also when there is nothing of it any more. */
const withChosen = (choices, chosen) => (choices.some(([value]) => value === chosen) ? choices : [...choices, [chosen, '选中的（这段时间没有）']])

const aboutComputer = ({ plugin, program, orca, os, tools }) => [['插件', plugin], ['小程序', program], ['Orca', orca], ['系统', os], ...Object.entries(tools ?? {})]
  .filter(([, value]) => value !== '' && value !== null && value !== undefined).map(([name, value]) => [name, String(value)])

/** All of it to be passed on, as `node server/reports.mjs` prints it. */
function inWords({ called, times, people, versions, last, newest: { level, code, where, text, stack, ms, trail, person, from } }) {
  const steps = trail.map((step) => ['  ', toTheSecond(step.at), step.what, step.ms !== undefined && `${step.ms} 毫秒`, step.ok === false && '没成'].filter(Boolean).join('  '))
  return [
    `${LEVELS[level][1]}  ${called}  ${code}（${where}）`, `${times} 次，${whose(people)}，版本 ${versions.join('、') || '不知道'}，最近 ${dayAndTime(last)}`,
    `原因：${text}${ms === null ? '' : `（${ms} 毫秒）`}`, ...(stack ? ['代码位置：', stack] : []), ...(steps.length > 0 ? ['出错前几步：', ...steps] : []),
    `最近这一次：${nameOf(person)}，${aboutComputer(from).map(([name, value]) => `${name} ${value}`).join('，')}`
  ].join('\n')
}
