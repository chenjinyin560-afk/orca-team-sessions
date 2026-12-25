/** `team draft`: what became of what an agent wrote down for this person to send. Sending it is theirs: there is no command for that. */
import { ago, inLine } from './output.mjs'
import { TeamError } from './part.mjs'

const STATES = { waiting: '等他点', sending: '正在发', sent: '发出去了', dropped: '他不要了', failed: '没有发出去', unsure: '不确定发出去没有', taken: '收回了' }

/** @param {any} one */
function inFull({ said }, one) {
  const { name, state, title, to, text, sentText, facts = [], files = [], why, said: came, isChanged, at, endedAt, who } = one
  return [
    `第 ${name} 号：${title}`, `${STATES[state]}${endedAt ? `，${ago(endedAt)}` : ''}${why ? `：${inLine(why, 400)}` : ''}`,
    ...(state === 'sent' && came ? [`${came}${isChanged ? '。他改过几个字' : ''}`] : []),
    [to && `写给：${to}`, `放好的时间：${ago(at)}`, who && `谁写的：${who}`].filter(Boolean).join(' · '),
    ...(facts.length > 0 ? [facts.map(({ name, value }) => `${name}：${inLine(value, 120)}`).join('；')] : []), ...(files.length > 0 ? [`附件：${files.map(({ name }) => name).join('、')}`] : []),
    ...(state === 'sent' && sentText !== undefined && sentText !== text ? ['', said('他改过了，发出去的是', sentText)] : text ? ['', said('写的是', text)] : [])
  ].join('\n')
}

/** @type {import('./part.mjs').Part} */
export const draft = {
  name: 'draft', also: ['drafts', '草稿'], about: '放好的草稿，他发了没有',
  asks: ['cli.drafts', 'cli.takeBack'], asksFar: ['cli.drafts', 'cli.takeBack'],
  commands: [
    { name: '', use: '一份草稿现在怎样了；不写号，就是全部。', args: '[第几号]', does: 'reads', examples: ['team draft 12', 'team draft'],
      async run(given) {
        const [typed] = given.words
        const named = typed === undefined ? null : nameFrom(typed)
        const all = await given.ask('cli.drafts', named?.orca ? { orca: named.orca } : {})
        if (!named) return { text: all.length === 0 ? '没有草稿。' : all.map((one) => `${one.name}  ${STATES[one.state]} · ${inLine(one.title, 80)} · ${ago(one.endedAt ?? one.at)}`).join('\n'), data: all }
        const one = all.find(({ name }) => name === named.name)
        if (!one) throw new TeamError('nothing', `没有第 ${inLine(typed, 12)} 号草稿。${given.place === 'local' ? '' : '这里只看得到从这台电脑放的。'}发出去的只留三天。`, ['team draft'])
        return { text: inFull(given, one), data: one, next: one.state === 'waiting' ? [`team draft drop ${one.name}   不用发了，收回`] : [] }
      } },
    { name: 'drop', also: ['cancel', 'rm', '收回'], use: '把还没发的收回：不用发了，或者写错了。', args: '<第几号>', does: 'here', examples: ['team draft drop 12'],
      async run({ ask, words: [typed] }) {
        if (typed === undefined) throw new TeamError('usage', '要写第几号。', ['team draft', 'team draft drop 12'])
        const named = nameFrom(typed)
        const { title } = await ask('cli.takeBack', named)
        return { text: `收回了：${title}。`, data: { draft: named.name } }
      } }
  ]
}

/** Of one that was put from another computer, the name says in which Orca it is: `12-k3f9`. */
function nameFrom(typed) {
  const [, name, orca] = /^#?(\d+(?:-([a-z0-9]{4}))?)$/i.exec(typed) ?? []
  if (!name) throw new TeamError('usage', `“${inLine(typed, 20)}”不是草稿的号。`, ['team draft', 'team draft 12'])
  return { name: name.toLowerCase(), ...(orca && { orca: orca.toLowerCase() }) }
}
