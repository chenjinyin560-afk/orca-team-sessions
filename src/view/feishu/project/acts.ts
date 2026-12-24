/**
 * What a press on 飞书项目 leads to. As everywhere in the panel, a press only asks the worker, and what is on screen changes
 * when that has answered.
 */
import type { DefectRef } from '../../../feishu/project/protocol'
import { createAccountActs } from './account-acts'
import { createAsking, type ProjectNeeds } from './asking'
import { createCommentActs } from './comment-acts'
import { createDefectActs } from './defect-acts'
import { createListActs } from './list-acts'
import { createMoveActs } from './move-acts'
import { createToldActs } from './told-acts'

export type ProjectActs = ReturnType<typeof createProjectActs>

export function createProjectActs(needs: ProjectNeeds) {
  const { get, set, ask, openLink, tell, isShown, around, panel } = needs
  const asking = createAsking(needs, () => void account.readAccount(true))
  const account = createAccountActs(needs, asking, () => {
    void readTodo()
    void readNews()
    if (isShown()) void readIterations()
  })
  const lists = createListActs(needs, asking)
  const defect = createDefectActs(needs, asking, lists)
  const comments = createCommentActs(needs, asking, defect)
  const told = createToldActs(needs, asking, lists.readTodo)
  const { readAccount } = account
  const { readIterations, readDefects, readTodo, readNews } = lists
  const { intoBox, readDefect } = defect
  const { readTold } = told

  /** `doIt`: it goes into its session, by way of the box. */
  async function takeNews(subId: string, changeId: string, doIt: boolean): Promise<void> {
    const isSame = asking.sameLogin()
    const answer = await ask('feishu.project.takeNews', { subId, changeId, doIt })
    if (!isSame()) return
    if (!answer.ok) return tell('danger', answer.text)
    const left = <T extends { change: { id: string } }>(all: T[]) => all.filter(({ change }) => subId !== 'asked' || change.id !== changeId)
    set(({ news, todo }) => ({
      news: news.filter((one) => one.subId !== subId || one.change.id !== changeId),
      ...(todo.value && { todo: { ...todo, value: { ...todo.value, asked: left(todo.value.asked), closed: left(todo.value.closed) } } })
    }))
    if (answer.value) intoBox(answer.value)
  }

  /** What is open beside the lists now; what was read of it before stays known. */
  const isBeside = (kind: string) => panel().beside.at(-1)?.kind === kind

  function hear(about: string | undefined): void {
    if (about === 'account') {
      void readAccount()
      void readTodo()
      if (isShown()) void (get().iteration ? readDefects() : readIterations())
    }
    if (about === 'defects' && isShown()) {
      const { iteration, open } = get()
      void (iteration ? readDefects() : readIterations())
      if (open && isBeside('defect')) void readDefect(open.ref)
    }
    if (about === 'news') {
      void readNews()
      void readTodo()
      const { told } = get()
      if (told && isShown() && isBeside('told')) void readTold(told)
    }
    if (about === 'todo') void readTodo()
  }

  /** Its page is on screen, with what this person has written there before. @returns ends that */
  function opened(ref: DefectRef): () => void {
    void comments.readUnsent(ref)
    const close = defect.opened(ref)
    return () => {
      close()
      comments.keepNow()
    }
  }

  return {
    ...account, ...lists, ...defect, ...comments, ...createMoveActs(needs, asking, defect), ...told, opened, takeNews, hear, openLink, tell, ask, loginNow: asking.loginNow, showPage: around.showPage, openSession: around.openSession,
    /** 迭代 is the part of the page that is on screen, or was last. */
    isOnLists: () => (panel().halves.feishu ?? 'iterations') === 'iterations',
    setMaking: (isMaking: boolean) => set({ isMaking }), copied: (isDone: boolean, what: string) => tell(isDone ? 'ok' : 'warn', isDone ? `已复制${what}。` : '没有复制上，再试一次。')
  }
}
