/** `team say`: a word into a group in Feishu, by the bot that is in there. What Feishu does of it, the bots know: server/feishu/tell.mjs. */
import { randomUUID } from 'node:crypto'
import { inLine } from './output.mjs'
import { TeamError } from './part.mjs'

const EXAMPLE = 'team say "2.8 发布群" --file 通知.md'

async function groupCalled({ ask }, typed) {
  const groups = await ask('feishu.bot.groups')
  if (groups.length === 0) throw new TeamError('person', '机器人还不在任何群里。请他在“团队会话 → 飞书 → 机器人”里接一个群。', ['team setup'])
  const wanted = typed.trim().toLowerCase()
  const found = [groups.filter(({ name }) => name.toLowerCase() === wanted), groups.filter(({ name }) => name.toLowerCase().includes(wanted))].find(({ length }) => length > 0) ?? []
  if (found.length === 1) return found[0]
  const names = (found.length > 0 ? found : groups).slice(0, 12).map(({ name }) => `“${name}”`).join('、')
  throw new TeamError(found.length > 0 ? 'usage' : 'nothing', found.length > 0 ? `有好几个群对得上：${names}。写全名字。` : `机器人不在叫“${inLine(typed, 40)}”的群里。它在：${names}。`)
}

/** @type {import('./part.mjs').Part} */
export const say = {
  name: 'say', also: ['tell', 'group', '群'], about: '在飞书群里说一句',
  asks: ['feishu.bot.groups'], asksFar: ['feishu.bot.groups'], needs: ['feishu.bot.groups', 'feishu.bot.tell'],
  commands: [
    { name: 'groups', also: ['list', 'ls'], use: '机器人在哪些群里。', does: 'reads', examples: ['team say groups'],
      async run({ ask }) {
        const groups = await ask('feishu.bot.groups')
        return { text: groups.length > 0 ? groups.map(({ name, people, bot }) => `- ${inLine(name, 60)}${people ? `（${people} 人）` : ''}，机器人是 ${inLine(bot.name, 40)}`).join('\n') : '机器人还不在任何群里。', data: groups }
      } },
    { name: '', use: '以他的名义，由机器人在群里说一句。', args: '<群> "要说的话"', takesText: true, options: { file: '<路径> 要写的话在这个 UTF-8 文件里', link: '<网址> 带一个链接', about: '<一件事> 说的是哪件事；不写，就是这个会话接过的那张单。同一件事后写的换掉前写的' }, does: 'drafts', examples: [EXAMPLE, 'team say "2.8 发布群" -- "0003 改好了，测试环境可以复测"'],
      notes: ['他一点就马上发，不会和别的话合成一条。', '一小时内，在同一个群里为同一件事说一字不差的话（链接也一样），只算一次，不会再发。'],
      async run(given) {
        const { words: [name, ...rest], options, here } = given
        if (!name) throw new TeamError('usage', '没有写在哪个群里说。', [EXAMPLE, 'team say groups'])
        const [group, text] = await Promise.all([groupCalled(given, name), given.text(rest.join(' ') || undefined)])
        return given.draft({ kind: 'say.group', text, params: { chat: group.chat, by: here.session?.id ?? randomUUID(), about: typeof options.about === 'string' ? options.about : here.defect ? `defect ${here.defect}` : '', link: typeof options.link === 'string' ? options.link : '' } })
      } }
  ],
  drafts: {
    'say.group': {
      name: '在群里说一句',
      /** `by`: the session that says it. What two of them say of nothing in particular is not the same thing. */
      async card({ params: { chat, by = '', about, link } }, { ask }) {
        const group = (await ask('feishu.bot.groups')).find((one) => one.chat === chat)
        if (!group) throw new TeamError('nothing', '机器人已经不在那个群里了。', ['team say groups'])
        return {
          about: `group ${chat} ${about || `by ${by}`}`, title: `在「${inLine(group.name, 40)}」里说一句`, to: `飞书群「${group.name}」`, facts: link ? [{ name: '带的链接', value: link }] : [],
          effects: [`${group.people ? `群里 ${group.people} 个人` : '群里的人'}都会收到，撤不回来`], press: '发到群里', sends: { chat, name: group.name, about, link }
        }
      },
      async send({ text, sends: { chat, name, about, link } }, { ask }) {
        // The very same words within an hour are taken for the same message, and nothing is sent.
        const told = await ask('feishu.bot.tell', { chat, about, text, ...(link && { link }) })
        return told?.isNew === false ? `「${name}」里一小时内说过一模一样的，没有再发` : `发到「${name}」里了`
      }
    }
  },
  async setup({ look }) {
    const groups = await look('feishu.bot.groups')
    const name = '飞书机器人（群里能问、能通知）'
    if (!groups) return [{ name, state: 'cannot', said: '这一版的插件或服务器还没有机器人这一块', isExtra: true }]
    if (groups.length > 0) return [{ name, state: 'done', said: `在 ${groups.length} 个群里`, isExtra: true }]
    return [{ name, state: 'missing', person: '在“团队会话 → 飞书 → 机器人”里点“建一个”，飞书打开确认页，点一次确认；再选一个群', isExtra: true }]
  }
}
