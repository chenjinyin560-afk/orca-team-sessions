/**
 * What goes into the team, and what becomes of it there. An administrator publishes; anybody else suggests it to them with
 * a word why. The buttons say which of the two it is; what it was, the server says when it is done.
 */
import type { Finding, Kind, PutIn, Suggestion, SuggestionInFull } from '../../skills/protocol'
import { TO_START, type Base } from './acts-base'
import { isAdminIn, localOf, teamOf, type Shared, type Way } from './state'

/** What a dialog of the page is about. `done`: what was published already, before the ones that are asked about. */
export type ShareAbout = { kind: Kind; doubts: { key: string; name: string; findings: Finding[] }[]; done: { name: string; from: string }[]; isUpdate: boolean }

const TO_ADMINS = '提给管理员了，他看过以后会告诉你'

export function createTeamActs({ get, set, ask, tell, around, say, during, readSuggestion, readVersions, hasGroups }: Base) {
  /** A word to the group is this person's to say: it is offered, and stands there to be read before it goes. */
  const toGroup = (ids: string[]): Way[] => (hasGroups() && ids.length > 0 ? [{ name: '告诉大家…', act: () => tellGroup(ids) }] : [])
  const tellGroup = (ids: string[]) => around.openPageDialog('skills', 'tellGroup', { ids })
  const named = (kind: Kind, key: string) => localOf(get(), kind).find((one) => one.key === key)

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
      else if (!answer.value.isPublished) say(TO_ADMINS)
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
      else say(`发布了 ${names}，全团队都能装${more}`, { name: '撤销', act: () => void stop(ids, true) }, ...toGroup(ids))
    }
    if (left.length > 0) around.openPageDialog('skills', 'share', { kind, isUpdate, done, doubts: left } satisfies ShareAbout)
  }

  /** How it went, for the dialog that sent several. */
  function saidOf(sent: PutIn[], isUpdate: boolean, left: number): void {
    const rest = left > 0 ? `，${left} 个没有` : ''
    if (sent.some(({ isPublished }) => !isPublished)) say(sent.length > 1 ? `${sent.length} 个提给管理员了${rest}，他看过以后会告诉你` : `${TO_ADMINS}${rest}`)
    else say(isUpdate ? '发布新版了' : `发布了 ${sent.length} 个${rest}`, ...toGroup(sent.flatMap((one) => (one.isPublished ? [one.id] : []))))
  }

  /** Others keep what they have, so it is done with one press, and can be taken back. */
  async function stop(ids: string[], isQuiet = false): Promise<void> {
    const users = [...teamOf(get(), 'skill'), ...teamOf(get(), 'mcp')].filter(({ id }) => ids.includes(id)).reduce((sum, one) => sum + one.users.length, 0)
    const answer = await ask('skills.stop', { ids })
    set({ picking: false, picked: [] })
    if (!answer.ok) return tell('danger', `没有下架：${answer.text}`)
    const { failed: left } = answer.value
    if (left.length > 0) tell('danger', `${left.length} 个没有下架：${left[0].text}`)
    const count = ids.length - left.length
    if (count > 0 && !isQuiet) say(`下架了${count > 1 ? ` ${count} 个` : ''}。${users ? '装着的人照样能用，不再更新' : '没有人装着'}`, { name: '撤销', act: () => void ask('skills.again', { ids }).then((again) => { if (!again.ok) tell('danger', `没有撤销：${again.text}`) }) })
  }

  // ----- what waits for an administrator -----

  /** @param files its words, where the administrator has changed them */
  async function publish(one: SuggestionInFull, files?: { path: string; text: string }[]): Promise<void> {
    const { id, name, fingerprint, against, by } = one
    const done = await during(id, '正在发布…', () => ask('skills.decide', { id, publish: true, fingerprint, against, ...(files && { files }) }), `没有发布 ${name}`)
    // Another administrator, or whoever suggested it, was there first: what there is now is read anew.
    if (!done) return void readSuggestion(id)
    around.closeBeside()
    say(`发布了 ${one.title}，现在是第 ${done.version} 版${by ? `，告诉 ${by.name} 了` : ''}`, ...toGroup([done.id]))
  }

  async function giveBack({ id, title, by }: Suggestion, why: string): Promise<boolean> {
    const answer = await ask('skills.decide', { id, publish: false, why })
    if (!answer.ok) tell('danger', `没有退回 ${title}：${answer.text}`)
    else {
      around.closeBeside()
      say(by ? `退回了，告诉 ${by.name} 为什么了` : '退回了，同样的不会再提')
    }
    return answer.ok
  }

  /** What this person suggested is not wanted any more, or they have read why it came back. */
  async function takeBackSuggestion(id: string, isRead = false): Promise<void> {
    const answer = await ask('skills.takeBackSuggestion', { id })
    if (!answer.ok) tell('danger', answer.text)
    else if (!isRead) say('收回来了，管理员那里没有它了')
  }

  // ----- what the team has -----

  async function goBack({ id, title }: Shared, version: number, why: string): Promise<boolean> {
    const answer = await ask('skills.goBack', { id, version, why })
    if (!answer.ok) tell('danger', `没有退回去：${answer.text}`)
    else {
      say(`${title} 退回到第 ${version} 版的样子，编号是第 ${answer.value.version} 版`)
      void readVersions(id)
    }
    return answer.ok
  }

  async function setNeeded(one: Shared, needed: boolean): Promise<void> {
    const answer = await ask('skills.setNeeded', { id: one.id, needed })
    if (!answer.ok) return tell('danger', `没有改 ${one.title}：${answer.text}`)
    say(needed ? `${one.title} 定为人人都要有了。${one.kind === 'mcp' ? '每个人看过会启动什么，才会加上' : '只有文字的自动装到每个人的电脑上，会运行东西的要他本人看一眼'}` : `${one.title} 改成自己选了。装着的人照样用，也能卸掉`)
  }

  async function agree(): Promise<void> {
    const left = await during('wanted', '正在装…', () => ask('skills.agree', undefined, TO_START), '没有装上')
    if (!left) return
    const more = left.filter(({ why }) => why)
    say(more.length > 0 ? `装好了，还有 ${more.length} 个要你看一眼` : '装好了，以后出了新版自动换')
  }

  // ----- what does not work -----

  async function trouble(one: Shared, words: string): Promise<boolean> {
    const answer = await ask('skills.trouble', { id: one.id, words })
    if (answer.ok) say('告诉管理员了')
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

  return { tellGroup, sayInGroup, shareNow, saidOf, stop, publish, giveBack, takeBackSuggestion, goBack, setNeeded, agree, trouble, troubleDone }
}
