/**
 * What is said where a session is not to be found. The words are the same whether there is one that was not shared with
 * this person or none at all: the server does not tell, and nobody learns from them that a session exists.
 */
import type { Narrowing } from '../store'
import type { Rec } from './records'

/** @param person whom the list is narrowed down to, if to anybody; `isMe`: this person themselves */
export function nothingFound(searched: string, { project, agent, running, everyones }: Narrowing, person: { name: string; isMe: boolean } | null): { title: string; text: string } {
  const narrowed = '没有符合筛选的会话'
  const isOnlyPerson = !project && !agent && !running && !everyones
  if (searched) return { title: `没有找到“${searched}”`, text: '在你看得到的会话里搜过了：同事共享给你的，和你自己存在服务器上的。没有共享给你的搜不到，命令输出里的字也搜不到。换个词试试，文件名和命令也能搜。' }
  if (everyones) return { title: narrowed, text: '没共享的也算上了。没有存到服务器的，这里看不到。' }
  if (!person) return { title: narrowed, text: '找的是你看得到的会话：同事共享给你的，和你自己存在服务器上的。没有共享给你的，这里不会说有没有。' }
  if (person.isMe) return { title: isOnlyPerson ? '你在服务器上还没有会话' : narrowed, text: '没有共享、也没有自动存上去的，在“我的”里。' }
  return { title: isOnlyPerson ? `${person.name} 没有会话共享给你` : narrowed, text: `${isOnlyPerson ? '' : `找的是 ${person.name} 共享给你的。`}他有没有没共享的，这里不会说。想看他在做的，请他共享给你。` }
}

/** Of one that was open and that the server does not give this person any more; why, it does not say. */
export function goneWords(rec: Pick<Rec, 'title' | 'owner' | 'mine'> | undefined): string {
  if (!rec) return '这个会话已经看不到了：可能不再共享给你，也可能从服务器删掉了。'
  if (rec.mine) return `「${rec.title}」已经不在服务器上了：可能停止共享了，也可能被删掉了。你电脑上的会话不受影响。`
  return `「${rec.title}」已经看不到了：${rec.owner} 可能不再共享给你，也可能从服务器删掉了。`
}
