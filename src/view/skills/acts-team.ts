/**
 * What goes into the team, and what becomes of it there. An administrator publishes; anybody else suggests it to them with
 * a word why. The buttons say which of the two it is; what it was, the server says when it is done.
 */
import type { Finding, Kind, PutIn, Suggestion, SuggestionInFull } from '../../skills/protocol'
import { TO_START, type Base } from './acts-base'
import { adminsIn, isAdminIn, localOf, type Shared, type Way } from './state'
import { deciders, howToAll } from './words'

/** What a dialog of the page is about. `done`: what was published already, before the ones that are asked about. */
export type ShareAbout = { kind: Kind; doubts: { key: string; name: string; findings: Finding[] }[]; done: { name: string; from: string }[]; isUpdate: boolean }

export function createTeamActs({ get, set, ask, tell, around, say, during, readSuggestion, readVersions, readSkills, readServers, hasGroups }: Base) {
  /** A word to the group is this person's to say: it is offered, and stands there to be read before it goes. */
  const toGroup = (ids: string[]): Way[] => (hasGroups() && ids.length > 0 ? [{ name: '告诉大家…', act: () => tellGroup(ids) }] : [])
  /** 撤销 of several: each that was not taken back is said by its name. */
  const undone = async (work: Promise<Awaited<ReturnType<typeof ask<'skills.again'>>>>, all: { id: string; name: string }[]) => {
    const answer = await work
    if (!answer.ok) return tell('danger', `没有撤销：${answer.text}`)
    for (const { id, text } of answer.value.failed) tell('danger', `${all.find((one) => one.id === id)?.name ?? ''} 没有撤销：${text}`)
  }
  const tellGroup = (ids: string[]) => around.openPageDialog('skills', 'tellGroup', { ids })
  const named = (kind: Kind, key: string) => localOf(get(), kind).find((one) => one.key === key)
  const toAdmins = (): string => `提给 ${deciders(adminsIn(get()))} 了，他看过会告诉你`

  /** Looks through them on this computer first. What is fine, an administrator has published at once; of the others it is asked, and anybody else says why. */
  async function shareNow(kind: Kind, keys: string[]): Promise<void> {
    const isUpdate = keys.every((key) => named(kind, key)?.state === 'changed')
    set({ picking: false, picked: [] })
    if (kind === 'mcp') {
      return around.openPageDialog('skills', 'share', { kind, isUpdate, done: [], doubts: keys.flatMap((key) => { const one = named(kind, key); return one ? [{ key, name: one.name, findings: [] }] : [] }) } satisfies ShareAbout)
    }
    say(keys.length > 1 ? `正在这台电脑上查这 ${keys.length} 个……` : '正在这台电脑上查有没有密码……')
    const checked = await ask('skills.check', { keys })
    if (!checked.ok) return tell('danger', `没有查成：${checked.text}`)
    set({ said: null })
    if (!isAdminIn(get())) return around.openPageDialog('skills', 'share', { kind, isUpdate, done: [], doubts: checked.value } satisfies ShareAbout)
    const isInTheWay = ({ kind: found }: Finding) => found !== 'note'
    const [fine, doubts] = [checked.value.filter(({ findings }) => !findings.some(isInTheWay)), checked.value.filter(({ findings }) => findings.some(isInTheWay))]
    const [done, left, notes] = [[] as { name: string; from: string; id: string }[], [...doubts], new Set<string>()]
    for (const { key, name, from } of fine) {
      const answer = await ask('skills.share', { key })
      if (!answer.ok) left.push({ key, name, from, findings: [{ kind: 'stop', what: 'refused', text: answer.text }] })
      else if (!answer.value.isPublished) say(toAdmins())
      else {
        done.push({ name, from, id: answer.value.id })
        for (const { text } of answer.value.findings) notes.add(text)
      }
    }
    if (done.length > 0) {
      const names = done.length > 3 ? `${done.slice(0, 2).map(({ name }) => name).join('、')} 等 ${done.length} 个` : done.map(({ name }) => name).join('、')
      const borrowed = done.filter(({ from }) => from).length
      const more = [borrowed > 0 && `${borrowed} 个不是你写的，写明了从哪来`, ...(done.length === 1 ? notes : [])].filter(Boolean).map((words) => `。${words}`).join('')
      const ids = done.map(({ id }) => id)
      if (isUpdate) say(`发布新版了${more}`, ...toGroup(ids))
      else say(`发布了 ${names}，全团队都能装${more}`, { name: '撤销', act: () => void undone(ask('skills.stop', { ids, why: '刚发布就撤销了', isAway: false }), done) }, ...toGroup(ids))
    }
    if (left.length > 0) around.openPageDialog('skills', 'share', { kind, isUpdate, done, doubts: left } satisfies ShareAbout)
  }

  /** How it went, for the dialog that sent several. */
  function saidOf(sent: PutIn[], isUpdate: boolean, left: number): void {
    const rest = left > 0 ? `，${left} 个没有` : ''
    if (sent.some(({ isPublished }) => !isPublished)) say(`${sent.length > 1 ? `${sent.length} 个` : ''}${toAdmins()}${rest}`)
    else say(isUpdate ? '发布新版了' : `发布了 ${sent.length} 个${rest}`, ...toGroup(sent.flatMap((one) => (one.isPublished ? [one.id] : []))))
  }

  /**
   * Out of the team, with a word why. Those who have it keep it, and then it can be taken back with one press; or it goes
   * off their computers as well, which the dialog goes on to show. @returns what kept it from that; '' when it is done
   */
  async function stop(all: Shared[], why: string, isAway: boolean): Promise<string> {
    const ids = all.map(({ id }) => id)
    const answer = await ask('skills.stop', { ids, why, isAway })
    if (!answer.ok) return answer.text
    const { failed: [bad] } = answer.value
    if (bad) return `${all.find(({ id }) => id === bad.id)?.title ?? ''}：${bad.text}`
    set({ picking: false, picked: [] })
    if (isAway) return ''
    const hasUsers = all.some(({ users }) => users.length > 0)
    say(`下架了 ${all.length > 1 ? `${all.length} 个` : all[0].title}。${hasUsers ? '装着的人照样能用，不再更新' : '没有人装着'}`, { name: '撤销', act: () => void undone(ask('skills.again', { ids }), all) })
    return ''
  }

  /** It is asked first what becomes of those who have them, and why. */
  const takeOff = (ids: string[]) => around.openPageDialog('skills', 'takeOff', { ids })

  // ----- what waits for an administrator -----

  /** @param needed whether everybody is to have it @param files its words, where the administrator has changed them */
  async function publish(one: SuggestionInFull, needed: boolean, files?: { path: string; text: string }[]): Promise<void> {
    const { id, name, fingerprint, against, by } = one
    const done = await during(id, '正在发布…', () => ask('skills.decide', { id, publish: true, fingerprint, against, needed, ...(files && { files }) }), `没有发布 ${name}`)
    // Another administrator, or whoever suggested it, was there first: what there is now is read anew.
    if (!done) return void readSuggestion(id)
    around.closeBeside()
    say(`发布了 ${one.title}，${needed ? '人人都会有' : against > 0 ? '装着的人看得到有新版' : '全团队都能装'}${by ? `。告诉 ${by.name} 了` : ''}`, ...toGroup([done.id]))
  }

  async function giveBack({ id, title, by }: Suggestion, why: string): Promise<boolean> {
    const answer = await ask('skills.decide', { id, publish: false, why })
    if (!answer.ok) tell('danger', `没有退回 ${title}：${answer.text}`)
    else {
      around.closeBeside()
      say(by ? `退回了，原因告诉 ${by.name} 了` : '退回了，同样的不会再提')
    }
    return answer.ok
  }

  /** What this person suggested is not wanted any more, or they have read why it came back. */
  async function takeBackSuggestion(id: string, isRead = false): Promise<void> {
    const answer = await ask('skills.takeBackSuggestion', { id })
    if (!answer.ok) tell('danger', answer.text)
    else if (!isRead) say('不提了')
  }

  // ----- what the team has -----

  /** What an older version said is said again, under a new number: so this can be gone back from in the same way. */
  async function goBack({ id, title, needed }: Shared, version: number): Promise<void> {
    const done = await during(`${id} ${version}`, '正在退回…', () => ask('skills.goBack', { id, version }), `没有退回 ${title}`)
    if (!done) return
    say(`${title} 退回到第 ${version} 版的内容了，${needed ? '每个人的电脑自动换上' : '装着的人看得到有新版'}`)
    void readVersions(id)
  }

  async function setNeeded(one: Shared, needed: boolean): Promise<void> {
    const done = await during(`needed ${one.id}`, '正在改…', async () => {
      const answer = await ask('skills.setNeeded', { id: one.id, needed })
      if (!answer.ok) return answer
      // Until it is read anew, the switch would stand where it was before.
      await (one.kind === 'mcp' ? readServers() : readSkills())
      return { ok: true as const, value: true }
    }, `没有改 ${one.title}`)
    if (done) say(needed ? `${one.title} 人人都要有了。${howToAll({ kind: one.kind, isWords: 'isWords' in one && one.isWords })}` : `${one.title} 改成各人自己选，已经装着的不动`)
  }

  async function agree(): Promise<void> {
    const left = await during('wanted', '正在装…', () => ask('skills.agree', undefined, TO_START), '没有装上')
    if (!left) return
    const more = left.filter(({ why }) => why)
    say(more.length > 0 ? `装好了，还有 ${more.length} 个要你看一眼` : '装好了，以后出了新版自动换')
  }

  // ----- what does not work -----

  /** @param who hears of it, in words */
  async function trouble(one: Shared, words: string, who: string): Promise<boolean> {
    const answer = await ask('skills.trouble', { id: one.id, words })
    if (answer.ok) say(`告诉 ${who} 了`)
    else tell('danger', `没有说出去：${answer.text}`)
    return answer.ok
  }

  async function troubleDone(id: string): Promise<void> {
    const answer = await ask('skills.troubleDone', { id })
    if (!answer.ok) tell('danger', answer.text)
  }

  /** @returns what kept it from being said, for the dialog in which the words stand; '' when it was */
  async function sayInGroup(chat: string, about: string, text: string, name: string): Promise<string> {
    set({ group: chat })
    const answer = await ask('feishu.bot.tell', { chat, about, text }, { timeoutMs: 100_000 })
    if (!answer.ok) return answer.text
    say(answer.value.isNew ? `在“${name}”里说了` : `“${name}”里刚说过一样的，没有再说一遍`)
    return ''
  }

  return { tellGroup, sayInGroup, shareNow, saidOf, stop, takeOff, publish, giveBack, takeBackSuggestion, goBack, setNeeded, agree, trouble, troubleDone }
}
