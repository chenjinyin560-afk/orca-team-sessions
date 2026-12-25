/**
 * What a press on 飞书项目 leads to. As everywhere in the panel, a press only asks the worker, and what is on screen changes
 * when that has answered.
 */
import type { DefectRef } from '../../../feishu/project/protocol'
import { createAccountActs } from './account-acts'
import { createAsking, type ProjectNeeds } from './asking'
import { createCommentActs } from './comment-acts'
import { createDefectActs } from './defect-acts'
import { failingIn, seeingWhenRead } from './failing'
import { createListActs } from './list-acts'
import { createMoveActs } from './move-acts'
import { NOTHING_SAID } from './state'
import { createToldActs } from './told-acts'

export type ProjectActs = ReturnType<typeof createProjectActs>

export function createProjectActs(given: ProjectNeeds) {
  const needs = { ...given, set: seeingWhenRead(given) }
  const { get, set, ask, openLink, tell, tellHere, isShown, around, panel } = needs
  const asking = createAsking(needs, () => void account.readAccount(true))
  const account = createAccountActs(needs, asking, () => {
    if (isShown()) void readIterations()
  })
  const lists = createListActs(needs, asking)
  const defect = createDefectActs(needs, asking)
  const comments = createCommentActs(needs, asking, defect)
  const told = createToldActs(needs, asking)
  const { readAccount } = account
  const { readIterations, readSpaces, readDefects } = lists
  const { readDefect, readComments, readHistory } = defect
  const { readTold } = told

  /** All that could not be read, once more. Whether somebody is signed in is not all that they want to know. */
  async function tryAgain(): Promise<void> {
    const { open, iteration } = get()
    const again = {
      account: () => readAccount(true), iterations: () => readIterations(true), spaces: readSpaces, defects: () => readDefects(true),
      page: () => open && readDefect(open.ref), comments: () => open && readComments(open.ref), history: () => open && readHistory(open.ref)
    }
    set(({ notRead }) => ({ notRead: { ...notRead, isClosed: false } }))
    const names = new Set(failingIn(get()).map(({ name }) => name))
    if (names.has('account')) names.add(iteration ? 'defects' : 'iterations')
    await Promise.all([...names].map((name) => again[name]()))
  }

  const isDoing = (what: string) => get().doing.includes(what)

  /** From a defect to the iteration that it is in: the list has that, and nothing else is open over it. */
  function showIn(iteration: { space: string; id: string; name: string }): void {
    lists.pickIteration(iteration)
    around.showPage('feishu', 'iterations')
  }

  /** What is open beside the lists now; what was read of it before stays known. */
  const isBeside = (kind: string) => panel().beside.at(-1)?.kind === kind

  function hear(about: string | undefined): void {
    if (about === 'account') {
      void readAccount()
      if (isShown()) void (get().iteration ? readDefects() : readIterations())
    }
    if (about === 'defects' && isShown()) {
      const { iteration, open } = get()
      void (iteration ? readDefects() : readIterations())
      if (open && isBeside('defect')) void readDefect(open.ref)
    }
    if (about === 'news') {
      const { told, iteration } = get()
      if (told && told.iteration === iteration?.iteration && isShown()) void readTold(told)
    }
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
    ...account, ...lists, ...defect, ...comments, ...createMoveActs(needs, asking, defect), ...told, opened, showIn, tryAgain, hear, openLink, tell, ask, loginNow: asking.loginNow, showPage: around.showPage, openSession: around.openSession,
    closeNotRead: () => set({ notRead: { ...NOTHING_SAID, isClosed: true } }), unfoldNotRead: () => set(({ notRead }) => ({ notRead: { ...notRead, isOpen: !notRead.isOpen } })),
    isDoing, askToLeave: () => around.openPageDialog('feishu', 'leave'), closeDialog: around.closeDialog,
    setMaking: (isMaking: boolean) => set({ isMaking }), copied: (isDone: boolean, what: string) => (isDone ? tell('ok', `已复制${what}。`) : tellHere('warn', '没有复制上，再试一次。'))
  }
}
