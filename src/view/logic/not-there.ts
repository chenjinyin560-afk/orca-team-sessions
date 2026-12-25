/**
 * What is said where a session is not to be found. The words are the same whether there is one that was not shared with
 * this person or none at all: the server does not tell, and nobody learns from them that a session exists.
 */
import type { Narrowing } from '../store'
import type { Rec } from './records'

/** @param person whom the list is narrowed down to, if to anybody; `isMe`: this person themselves */
export function nothingFound(searched: string, { project, agent }: Narrowing, person: { name: string; isMe: boolean } | null): { title: string; text: string } {
  const narrowed = '没有符合筛选的会话'
  const isOnlyPerson = !project && !agent
  if (searched) return { title: `没有找到“${searched}”`, text: '在共享出来的、你看得到的会话里搜过了，你自己共享出去的也在。没有共享给你的搜不到，命令输出里的字也搜不到；特别长的话和命令，只搜得到开头。换个词试试，文件名和命令也能搜。' }
  if (!person) return { title: narrowed, text: '找的是共享出来的、你看得到的会话，你自己共享出去的也在。没有共享给你的，这里不会说有没有。' }
  if (person.isMe) return { title: isOnlyPerson ? '你还没有共享会话' : narrowed, text: '没有共享的在“我的”里。' }
  return { title: isOnlyPerson ? `${person.name} 没有会话共享给你` : narrowed, text: `${isOnlyPerson ? '' : `找的是 ${person.name} 共享给你的。`}他有没有没共享的，这里不会说。想看他在做的，请他共享给你。` }
}

/** Of one of their own, for whoever has just stopped sharing it themselves. */
export const stoppedWords = ({ title }: Pick<Rec, 'title'>): string => `「${title}」已停止共享。`

/**
 * Of one that the server does not give this person any more; why, it does not say. Of whose session it was, nothing may be known by now but what it was called.
 * `ownerLeft`: its owner is not in the team any more, and with them went what they shared: see server/leaving.mjs.
 */
export function goneWords(rec: Pick<Rec, 'title'> & Partial<Pick<Rec, 'owner' | 'mine'>> | undefined, ownerLeft = false): string {
  if (!rec) return '这个会话已经看不到了：可能不再共享给你，也可能从服务器删掉了。'
  if (ownerLeft) return `${rec.owner} 已不在团队，这个会话已经删掉。`
  if (rec.mine) return `「${rec.title}」已经不在服务器上了：可能停止共享了，也可能被删掉了。你电脑上的会话不受影响。`
  if (!rec.owner) return `「${rec.title}」已经看不到了：可能停止共享了，也可能从服务器删掉了。`
  return `「${rec.title}」已经看不到了：${rec.owner} 可能不再共享给你，也可能从服务器删掉了。`
}
