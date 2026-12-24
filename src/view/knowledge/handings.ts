/**
 * What of the team's knowledge goes into a session of this person's: an entry to go by, one to try out, something to be changed
 * so that it does not happen any more; and to a session, that it writes down what it has found out. The words are as if this
 * person had written them, and they see them before they are sent.
 */
import { KNOW } from '../../../host/knowledge/know-name.mjs'
import type { Along, Handing } from '../../hand-to-session'
import type { InOrca } from '../../protocol'
import type { Entry, Root } from '../../knowledge/protocol'
import { shorten } from './words'

const alongOf = ({ id, when, do: act }: Pick<Entry, 'id' | 'when' | 'do'>): Along => ({ kind: 'knowledge', id: String(id), name: `知识：${shorten(when, 14)}`, about: `${when} → ${act}` })
const projectOf = (repository: string): Pick<Handing, 'project'> => (repository ? { project: repository } : {})

export const toUse = (entry: Entry): Handing => ({
  about: `entry ${entry.id}`, title: shorten(entry.when, 40), words: `${entry.when}。照团队的做法来。`, along: [alongOf(entry)], into: 'last', ...projectOf(entry.repository)
})

/** Done for real on this computer: that is what tells whether it still holds. */
export const toTry = (entry: Entry): Handing => ({
  about: `try ${entry.id}`, title: `查一遍：${shorten(entry.when, 30)}`, along: [{ ...alongOf(entry), stays: true }], into: 'new', ...projectOf(entry.repository),
  words: `照这条团队知识在这台电脑上真做一遍，看它还对不对。只做它写的这几步，别的不要动。\n做完，对的话运行：${KNOW} checked ${entry.id} ok\n不对的话运行：${KNOW} checked ${entry.id} bad "哪里不对" --do "应该怎么做" --good "怎样算成了"`
})

export const toCure = (root: Root, entry: Entry | undefined): Handing => ({
  about: root.about, title: `根治：${shorten(root.name, 30)}`, into: 'same', ...(entry && { along: [alongOf(entry)], ...projectOf(entry.repository) }),
  words: `根治这个坑：${root.name}。${root.how}。\n改完跑测试，开一个合并请求给我看。合进去以后运行：${KNOW} cured ${root.id}\n我点一下，才算改好了。`
})

/** `session`: one of this person's own that is open, or can be opened. Its own agent knows best what was found out in there. */
export const toWriteDown = (session: InOrca & { title: string; hostId?: string | null }, key: string): Handing => ({
  about: `note ${key}`, title: '把这次记下来', into: { session }, send: true,
  words: `把这次弄明白的事记下来，给团队里别人的 AI 用。只写这次真的做成过的，一件事一条，最多两条：\n${KNOW} add --when "什么时候（碰到什么情况、报错里的哪几个字）" --do "照这个做（命令写完整，文件写路径）" --good "怎样算成了（看得见的结果）"\n不分仓库都用得上的，加 --all。没有值得记的，就说没有，不要硬写。`
})
