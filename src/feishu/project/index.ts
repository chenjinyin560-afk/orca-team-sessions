/** 飞书项目 at the worker: what the panel asks about iterations and defects, and what goes on without being asked. */
import { wentWrong } from '../../../host/reports/why.mjs'
import type { Answer, Failure } from '../../protocol'
import { asReading, failureOf, failureOfChange, ok } from '../../worker/answers'
import { done } from '../../worker/parts'
import { Creating } from './create'
import { HandOver } from './hand-over'
import { lessAddition, lessComment } from './less'
import { FeishuProject, type Given } from './project'
import type { DefectRef, Unsent } from './protocol'
import { peopleCalled, pieceOf } from './read'
import { Rounds } from './rounds'
import type { SignIn } from './sign-in'
import { Subs } from './subs'
import { defectTools, type DefectTools } from './tools'
import { ToolError } from './tool'
import { filesOf, UnsentWords } from './unsent'
import { asksOf, movesOf } from './write'

/** What the tool said is a kind of trouble by itself; whatever else goes wrong is the team server's, as everywhere. */
const asFailure = (otherwise: (error: unknown) => Failure) => (error: unknown): Failure => (error instanceof ToolError ? { ok: false, kind: error.code, text: error.message, ...(error.detail && { detail: error.detail }) } : otherwise(error))

const answering = (otherwise: (error: unknown) => Failure) => <I, O>(work: (input: I) => O | Promise<O>) => async (input: I): Promise<Answer<O>> => {
  try {
    return ok(await work(input))
  } catch (error) {
    return asFailure(otherwise)(error)
  }
}
const reading = <I, O>(work: (input: I) => O | Promise<O>) => asReading(answering(failureOf)(work))
const changing = answering(failureOfChange)

export type ProjectAtWork = {
  /** The team server says that something is new. */
  heard(): void
  /** Who is signed in to Feishu on this computer: see sign-in.ts. */
  whenSignedIn: SignIn['whenSignedIn']
  /** For the rest of the worker: defects without the panel. */
  tools: DefectTools
  stop(): void
}

export function answerProject(given: Given): ProjectAtWork {
  const { orca, team } = given
  const project = new FeishuProject(given)
  const handOver = new HandOver(given, project)
  const subs = new Subs(given, project, handOver)
  const creating = new Creating(given, project)
  const rounds = new Rounds(given, project, async () => {
    await handOver.report()
    // What came while this Orca was closed, or was not told of, is there as well.
    void subs.heard()
    return (await subs.mine().catch(() => ({ following: [] }))).following.length > 0
  })
  const { signIn } = project
  const unsent = new UnsentWords(orca, () => signIn.login())
  /** It is in Feishu, whatever becomes of what is kept here: nobody is to write it a second time for that. */
  const sent = (owner: string, ref: DefectRef, less: (kept: Unsent) => Unsent) => unsent.sent(owner, ref, less).catch((error: Error) => wentWrong(orca.log, '写上去的话没有从草稿里清掉', error))
  const { panels } = orca

  panels.handle('feishu.project.account', reading(({ anew }) => signIn.account(anew)))
  panels.handle('feishu.project.getTool', reading(() => signIn.get()))
  panels.handle('feishu.project.signIn', changing(() => signIn.begin()))
  panels.handle('feishu.project.stopSignIn', reading(() => {
    signIn.stop()
    return signIn.account()
  }))
  panels.handle('feishu.project.signOut', changing(() => project.signOut()))

  panels.handle('feishu.project.spaces', reading(() => project.spaces()))
  panels.handle('feishu.project.findSpace', reading(({ typed }) => project.findSpace(typed)))
  panels.handle('feishu.project.chooseSpaces', reading(({ spaces }) => project.chooseSpaces(spaces)))
  panels.handle('feishu.project.iterations', reading(({ anew }) => project.iterations(anew)))
  panels.handle('feishu.project.defects', reading(({ anew, ...where }) => project.defects(where, anew)))
  panels.handle('feishu.project.defect', reading(({ isAlone, ...ref }) => (isAlone ? project.defect(ref) : project.wholeDefect(ref))))
  panels.handle('feishu.project.comments', reading((ref) => project.comments(ref)))
  panels.handle('feishu.project.names', reading(({ keys }) => project.names(keys)))
  panels.handle('feishu.project.group', reading((where) => project.group(where)))
  panels.handle('feishu.project.work', reading(({ numbers }) => project.working(numbers)))
  panels.handle('feishu.project.seenLists', reading(() => project.seenLists()))
  panels.handle('feishu.project.seenDefects', reading((where) => project.seenDefects(where)))
  panels.handle('feishu.project.seenDefect', reading((ref) => project.seenDefect(ref)))
  panels.handle('feishu.project.history', reading((ref) => project.history(ref)))
  panels.handle('feishu.project.piece', reading(({ address, from, ...ref }) => project.reading(() => pieceOf(ref, address, from))))
  panels.handle('feishu.project.people', reading(({ space, name }) => project.reading(async () => (await peopleCalled(space, [name])).map(({ key, name, email, english }) => ({ key, name, about: email ?? english })))))

  panels.handle('feishu.project.moves', reading((ref) => project.reading(() => movesOf(ref))))
  panels.handle('feishu.project.asks', reading(({ to, moveId, ...ref }) => project.reading(async () => asksOf(await project.form(ref), ref, to, moveId))))
  panels.handle('feishu.project.move', changing(({ from, move, filled, asIs, ...ref }) => project.move(ref, { from, move, filled, asIs })))
  panels.handle('feishu.project.choices', reading(({ what, ...ref }) => project.choices(ref, what)))
  panels.handle('feishu.project.change', changing(({ what, from, to, ...ref }) => project.change(ref, { what, from, to })))
  panels.handle('feishu.project.saveNote', changing(async ({ login, way, text, mark, asIs, ...ref }) => {
    const owner = await unsent.ownerOf(login)
    const saved = await project.saveNote(ref, { way, text, mark, asIs })
    if (saved.outcome === 'saved' && way === 'add') await sent(owner, ref, (kept) => lessAddition(kept, text))
    return saved
  }))
  panels.handle('feishu.project.say', changing(async ({ login, text, mentions, pictures = [], asIs, ...ref }) => {
    const owner = await unsent.ownerOf(login)
    const said = await project.say(ref, { text, mentions, asIs, pictures: filesOf(pictures) })
    if (said.outcome === 'written') await sent(owner, ref, (kept) => lessComment(kept, { text, pictures }))
    return said
  }))
  panels.handle('feishu.project.unsent', reading(async ({ login, ...ref }) => unsent.read(await unsent.ownerOf(login), ref)))
  panels.handle('feishu.project.keepUnsent', reading(async ({ login, unsent: words, ...ref }) => done(unsent.keep(await unsent.ownerOf(login), ref, words))))
  panels.handle('feishu.project.putPicture', reading(async ({ login, ...piece }) => {
    await unsent.ownerOf(login)
    return done(unsent.put(piece))
  }))
  panels.handle('feishu.project.ownPicture', reading(async ({ login, picture, from }) => {
    await unsent.ownerOf(login)
    return unsent.piece(picture, from)
  }))

  panels.handle('feishu.project.draft', reading((what) => creating.draft(what)))
  panels.handle('feishu.project.create', changing((what) => creating.create(what)))

  panels.handle('feishu.project.sessions', reading(() => subs.sessions()))
  panels.handle('feishu.project.told', reading((where) => subs.told(where)))
  panels.handle('feishu.project.setSub', changing(async (asked) => {
    const told = await subs.setSub(asked)
    rounds.soon()
    return told
  }))
  panels.handle('feishu.project.addHook', changing(async (asked) => {
    const tried = await subs.addHook(asked)
    rounds.soon()
    return tried
  }))
  panels.handle('feishu.project.removeSub', changing(({ id }) => subs.removeSub(id)))
  panels.handle('feishu.project.trySub', changing(({ id }) => done(subs.trySub(id))))
  panels.handle('feishu.project.sendAgain', changing(({ id }) => done(subs.sendAgain(id))))
  panels.handle('feishu.project.signKey', reading(({ id }) => subs.signKey(id)))
  panels.handle('feishu.project.lastSent', reading(({ id }) => subs.lastSent(id)))
  panels.handle('feishu.project.following', reading(() => subs.following()))
  panels.handle('feishu.project.settle', changing((which) => done(subs.settle(which))))

  rounds.start()
  void unsent.tidy().catch((error: Error) => wentWrong(orca.log, '没有清理草稿里的旧图', error))
  team.whenLoginEnds(async () => {
    await project.forget()
    await unsent.forget()
  })
  return { heard: () => void subs.heard(), whenSignedIn: signIn.whenSignedIn, tools: defectTools(project, handOver, creating), stop: () => { rounds.stop(); subs.stop(); signIn.stop(); void project.stop() } }
}
