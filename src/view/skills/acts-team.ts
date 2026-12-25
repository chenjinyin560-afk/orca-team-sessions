/**
 * What goes into the team, and what becomes of it there. An administrator publishes; anybody else suggests it to them. The
 * buttons say which of the two it is; what it was, the server says when it is done.
 */
import type { Checked, PutIn, Suggestion, SuggestionInFull } from '../../skills/protocol'
import type { Base } from './acts-base'
import { adminsIn, isServer, KINDS, kindOf, localOf, type Shared } from './state'
import { deciders } from './words'

/** Skills that are to go into the team, each with what was found in it on this computer. `servers`: MCP servers that come after them, by their keys. */
export type ShareAbout = { doubts: Checked[]; servers: string[] }

export function createTeamActs({ get, set, ask, tell, around, say, during, notAsSeen, readSuggestion, readVersions }: Base) {
  const localBy = (key: string) => KINDS.flatMap((kind) => localOf(get(), kind)).find((one) => one.key === key)
  /** 撤销 of several: each that was not taken back is said by its name. */
  const undone = async (work: Promise<Awaited<ReturnType<typeof ask<'skills.again'>>>>, all: { id: string; title: string }[]) => {
    const answer = await work
    if (!answer.ok) return tell('danger', `没有撤销：${answer.text}`)
    for (const { id, text } of answer.value.failed) tell('danger', `${all.find((one) => one.id === id)?.title ?? ''} 没有撤销：${text}`)
  }

  /** Skills are looked through on this computer first. Of an MCP server a card is made, on which its owner fills in where the others get a key. */
  async function shareNow(keys: string[]): Promise<void> {
    set({ picked: [] })
    const servers = keys.filter((key) => { const one = localBy(key); return one && isServer(one) })
    const skills = keys.filter((key) => !servers.includes(key))
    if (skills.length === 0) return around.openPageDialog('skills', 'cards', { keys: servers })
    const checked = await during(skills[0], '正在查有没有密码…', () => ask('skills.check', { keys: skills }), '没有查成')
    if (checked) around.openPageDialog('skills', 'share', { doubts: checked, servers } satisfies ShareAbout)
  }

  /** How it went, for the dialog that sent them. */
  function saidOf(sent: PutIn[], isUpdate: boolean): void {
    if (sent.length === 0) return
    const count = sent.length > 1 ? `${sent.length} 个` : ''
    if (sent.some(({ isPublished }) => !isPublished)) say(`${count}提给 ${deciders(adminsIn(get()))} 了`)
    else say(isUpdate ? '发布新版了' : `发布了${count && ` ${count}`}，全团队都能装`)
  }

  /** Out of the team, with a word why or without. Those who have it keep it, and it can be taken back with one press. @returns what kept it from that; '' when it is done */
  async function stop(all: Shared[], why: string): Promise<string> {
    const ids = all.map(({ id }) => id)
    const isOther = (await Promise.all(KINDS.map((kind) => notAsSeen(kind, all.filter((one) => kindOf(one) === kind).map(({ id }) => id))))).find((why) => why !== null)
    const answer = isOther ?? await ask('skills.stop', { ids, why })
    if (!answer.ok) return answer.text
    const { failed: [bad] } = answer.value
    if (bad) return `${all.find(({ id }) => id === bad.id)?.title ?? ''}：${bad.text}`
    set({ isPicking: false, picked: [] })
    say(`下架了 ${all.length > 1 ? `${all.length} 个` : all[0].title}`, { name: '撤销', act: () => void undone(ask('skills.again', { ids }), all) })
    return ''
  }

  /** It is asked first why. */
  const takeOff = (ids: string[]) => around.openPageDialog('skills', 'takeOff', { ids })

  /** It is in the team again as it was, for everybody. */
  async function again(id: string, title: string): Promise<void> {
    const done = await during(id, '正在放回…', () => ask('skills.again', { ids: [id] }), `${title} 没有放回团队`)
    const [bad] = done?.failed ?? []
    if (bad) tell('danger', `${title} 没有放回团队：${bad.text}`)
    else if (done) say(`${title} 又在团队里了`)
  }

  // ----- what waits for an administrator -----

  /** Just as it came. */
  async function publish(one: SuggestionInFull): Promise<void> {
    const { id, title, fingerprint, against } = one
    const done = await during(id, '正在发布…', () => ask('skills.decide', { id, publish: true, fingerprint, against }), `没有发布 ${title}`)
    // Another administrator, or whoever suggested it, was there first: what there is now is read anew.
    if (!done) return void readSuggestion(id)
    around.closeBeside()
    say(`发布了 ${title}，${against > 0 ? '装着的人看得到有新版' : '全团队都能装'}`)
  }

  async function giveBack({ id, title, by }: Suggestion, why: string): Promise<boolean> {
    const answer = await ask('skills.decide', { id, publish: false, why })
    if (!answer.ok) tell('danger', `没有退回 ${title}：${answer.text}`)
    else {
      around.closeBeside()
      say(by ? `退回了，${by.name} 看得到${why && '原因'}` : '退回了，同样的不会再提')
    }
    return answer.ok
  }

  /** What this person suggested is not wanted any more, also once it came back. */
  async function takeBackSuggestion(id: string): Promise<void> {
    const answer = await ask('skills.takeBackSuggestion', { id })
    if (!answer.ok) tell('danger', answer.text)
    else say('不提了')
  }

  /** What an older version said is said again, under a new number: so this can be gone back from in the same way. */
  async function goBack({ id, title }: Shared, version: number): Promise<void> {
    const done = await during(`${id} ${version}`, '正在退回…', () => ask('skills.goBack', { id, version }), `没有退回 ${title}`)
    if (!done) return
    say(`${title} 退回到第 ${version} 版的内容了，装着的人看得到有新版`)
    void readVersions(id)
  }

  return { shareNow, saidOf, stop, takeOff, again, publish, giveBack, takeBackSuggestion, goBack }
}
