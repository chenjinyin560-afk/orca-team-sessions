/** 成员: who is in the team, and what an administrator does about it. The server decides each of these by the rules that it has for the plugin. */
import { change, read, SERVER } from './asking.js'
import { button, copied, facts, h, muted, table, tag, wrong } from './parts.js'

/** In the place of a member: what lets somebody new in. */
const INVITE = 'invite'

const inviteWords = ({ code, hasPage, installFrom }) => (hasPage
  ? `点开这个链接，照两步做，就加入团队会话了：\n${SERVER}/join#${code}`
  : `先在 Orca 里装插件“团队会话”：${installFrom.at}\n再打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，填上你的名字，点“加入”。\n服务器地址：${SERVER}\n邀请码：${code}`)
const reloginWords = ({ code }) => `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。1 小时内有效。\n服务器地址：${SERVER}\n重新登录码：${code}`

/** What is asked before each is done, and what is said after it. */
const DEEDS = {
  promote: { name: '设为管理员', going: '正在设置…', done: (name) => `${name} 现在是管理员`, about: () => '管理员能邀请和移除成员、开关功能、看操作记录、进这个后台。以后可以随时取消。' },
  demote: { name: '取消管理员', going: '正在取消…', done: (name) => `${name} 不再是管理员`, about: ({ name }, isMe) => `${isMe ? '你' : name}不能再邀请和移除成员、开关功能、进这个后台，马上生效。${isMe ? '你' : '他'}的会话不受影响。` },
  remove: { name: '移除', going: '正在移除…', done: (name) => `${name} 已不能登录` }
}

export function members(app) {
  /** `asked`: what the next press does; `goes`: what is deleted with whoever is removed, null until that is known. `code`: what was made for whom is open. */
  let [opened, asked, goes, busy, failed, code] = ['', '', null, '', '', null]

  function open(id) {
    ;[opened, asked, goes, failed, code] = [id, '', null, '', null]
    app.draw()
  }

  /** Does one thing at a time. What did not work stands where it was tried, as long as that is open. @returns whether it worked */
  async function act(name, work) {
    if (busy) return false
    const id = opened
    ;[busy, failed] = [name, '']
    app.draw()
    try {
      const made = await work()
      if (opened === id && made?.code) code = made
      return true
    } catch (error) {
      if (opened === id) failed = error.message
      return false
    } finally {
      busy = ''
      app.draw()
    }
  }

  function invite() {
    open(INVITE)
    void act(INVITE, () => change('api/invites', { many: true })).then((isMade) => isMade && app.reload())
  }

  async function ask(deed, { id }) {
    ;[asked, goes, failed, code] = [deed, null, '', null]
    app.draw()
    if (deed === 'remove') await count(id)
  }

  /** What goes with them is read first, and said back to the server: where it is another number by then, nobody is removed. */
  async function count(id) {
    goes = null
    app.draw()
    const found = await read(`api/users/${encodeURIComponent(id)}/leaving`).catch(({ message }) => ({ failed: message }))
    if (opened !== id || asked !== 'remove') return
    if ('failed' in found) failed = `没能看到会一起删掉什么，先不能移除：${found.failed}`
    else goes = found
    app.draw()
  }

  async function carryOut({ id, name }) {
    const deed = asked
    const isDone = await act(deed, () => change(`api/users/${encodeURIComponent(id)}/${deed}`, deed === 'remove' ? { goes } : {}))
    if (!isDone) {
      const why = failed
      if (deed === 'remove' && opened === id) await count(id)
      if (opened === id) failed ||= why
      return app.draw()
    }
    if (deed === 'remove' && opened === id) opened = ''
    asked = ''
    app.tell(DEEDS[deed].done(name))
    app.reload()
  }

  return {
    name: 'members',
    title: '成员',
    async read() {
      const [all, invitations] = await Promise.all([read('api/overview'), read('api/invites')])
      return { all: all.filter(({ leftAt }) => !leftAt), invitations }
    },
    about: ({ all }) => `${all.length} 人，${all.filter(isThere).length} 人在线`,
    head: () => button({ name: '邀请', tone: 'pri', going: '正在生成…', isBusy: busy === INVITE, onDo: invite }),
    body: ({ all }) => table({
      label: '成员', columns: [['成员', ''], ['身份', 'w20'], ['连着的电脑', 'w20'], ['在线', 'w20']],
      rows: all.map((member) => ({
        key: member.id, isOpen: member.id === opened, onOpen: () => open(member.id),
        cells: [[member.name, member.id === app.me.id && muted('（你）')], member.isAdmin ? tag('info', '管理员') : muted('成员'), `${member.connected} 台`, isThere(member) ? h('span', { class: 'okfg' }, '在线') : muted('不在线')]
      }))
    }),
    side(data) {
      const member = data.all.find(({ id }) => id === opened)
      return opened === INVITE ? invitingSide() : member ? memberSide(member, data) : null
    },
    close: () => {
      ;[opened, asked, goes, failed, code] = ['', '', null, '', null]
    }
  }

  function invitingSide() {
    return {
      title: h('h2', null, '邀请同事'),
      body: h('section', { class: 'part' }, busy === INVITE && muted('正在生成…'), wrong(failed && `没有生成：${failed}`),
        code && [toPass(inviteWords(code)), h('p', { class: 'muted' }, '7 天内有效，几个人都用它。谁拿到都能进团队，只发给要进来的同事。要提前作废，到插件的“设置 → 团队”里。')])
    }
  }

  function toPass(words) {
    return [h('div', { class: 'pass' }, words), copied(words, { onDone: (isDone) => app.tell(isDone ? '已复制' : '没有复制成，选中上面的字按 Ctrl+C') })]
  }

  function memberSide(member, { invitations }) {
    const isMe = member.id === app.me.id
    const start = (deed, tone = '') => button({ name: DEEDS[deed].name, tone, isBusy: busy !== '', onDo: () => void ask(deed, member) })
    return {
      title: [h('h2', null, member.name), h('p', { class: 'muted' }, member.isAdmin ? '管理员' : '成员')],
      body: [
        h('section', { class: 'part' }, facts(['在线', isThere(member) ? '在线' : '不在线'], ['连着的电脑', `${member.connected} 台`])),
        asked ? question(member, isMe, invitations) : h('section', { class: 'part' }, h('h3', null, '能做的'),
          h('div', { class: 'acts' },
            !isMe && button({ name: '重新登录码', isBusy: busy !== '', going: busy === 'relogin' ? '正在生成…' : undefined, onDo: () => void act('relogin', () => change(`api/users/${encodeURIComponent(member.id)}/relogin`)) }),
            start(member.isAdmin ? 'demote' : 'promote'), !isMe && start('remove', 'danger')),
          wrong(failed && `没有做成：${failed}`),
          code && [toPass(reloginWords(code)), h('p', { class: 'muted' }, `只发给 ${member.name} 本人：谁用了它，谁就是他。`)])
      ]
    }
  }

  /** What follows is read before it is done, and a second press does it. */
  function question(member, isMe, invitations) {
    const { name, going, about } = DEEDS[asked]
    const isRemoving = asked === 'remove'
    return h('section', { class: `part ask ${isRemoving ? 'danger' : ''}` },
      h('h3', null, isRemoving ? `把 ${member.name} 移出团队？` : asked === 'promote' ? `把 ${member.name} 设为管理员？` : isMe ? '不再当管理员？' : `取消 ${member.name} 的管理员身份？`),
      isRemoving ? (goes ? h('ul', null, leavingWords(member, goes, invitations).map((words) => h('li', null, words))) : !failed && muted('正在看会一起删掉什么…')) : h('p', null, about(member, isMe)),
      wrong(failed),
      h('div', { class: 'acts' }, button({ name: '先不改', isBusy: busy !== '', onDo: () => { [asked, failed] = ['', '']; app.draw() } }),
        isRemoving && !goes && failed ? button({ name: '再看一次', onDo: () => { failed = ''; void count(member.id) } })
          : button({ name: `确定${name}`, tone: isRemoving ? 'danger' : 'pri', going: busy ? going : `确定${name}`, isBusy: busy !== '' || (isRemoving && !goes), onDo: () => void carryOut(member) })))
  }
}

/** Some only read along, with no computer connected. */
const isThere = ({ online, connected }) => online || connected > 0

/** What goes from the server with whoever is removed, as the settings of the plugin say it. */
function leavingWords({ id, name }, { sessions, bots, hasSubs, stillActs }, invitations) {
  const theirs = invitations.filter(({ by }) => by.id === id).length
  const cameBy = invitations.some(({ by, joined }) => by.id !== id && joined.some((one) => one.id === id))
  return [
    `${name} 不能再登录。`,
    sessions > 0 && `他共享的 ${sessions} 个会话会一起删掉，找不回来。他自己电脑上的不受影响。`,
    bots > 0 && `他的 ${bots} 个机器人会一起删掉，找不回来。飞书里的应用还在，要停得去飞书后台。`,
    hasSubs && '他订的迭代通知一起停掉、删掉。',
    '他报上来的运行日志一起删掉。',
    theirs > 0 && `他发出去的 ${theirs} 个邀请码一起作废。`,
    cameBy && '他进来时用的那个邀请码一起作废，还没进来的人要重新要一个。',
    stillActs && '群里能叫机器人动手的，请到飞书里把他移出群。'
  ].filter(Boolean)
}
