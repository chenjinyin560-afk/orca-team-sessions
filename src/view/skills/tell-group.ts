/** 告诉大家: what an administrator has just put into the team, said in a group in Feishu. The words stand here first, and go out in this person's name. */
import type { TellGroup as Group } from '../../feishu/bot/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { Dialog } from '../parts/dialog'
import type { Own } from '../shell/page'
import type { SkillsActs } from './acts'
import { Cancel } from './dialogs'
import { isServer, teamOf, type Shared, type SkillsState } from './state'
import { wordFor } from './words'

/** As somebody would say it who does not want to explain. */
function wordsAbout(all: Shared[]): string {
  const [one] = all
  if (!one) return ''
  const where = `在 Orca 的“团队会话 → 技能 → 团队”里点${all.every(isServer) ? '“添加”' : '“安装”'}就能用。`
  if (all.length > 1) return `团队里新放了 ${all.map(({ title }) => title).join('、')}。${where}`
  const what = one.version > 1 ? `${wordFor(one.kind)}「${one.title}」出了新的一版${one.note ? `：${one.note}` : ''}` : `团队里新放了${isServer(one) ? ' MCP' : '技能'}「${one.title}」${one.about ? `：${one.about}` : ''}`
  return `${what.replace(/[。.]$/, '')}。${one.needed ? (one.version > 1 ? '会自动换，不用管。' : '人人都会有，在“待办”里点一下“装上”。') : one.version > 1 ? '装着的在“技能”里点“更新”。' : where}`
}

export function TellGroup({ app, own: { state, acts }, about }: { app: App; own: Own<SkillsState, SkillsActs>; about: unknown }) {
  const { ids } = about as { ids: string[] }
  const all = [...teamOf(state, 'skill'), ...teamOf(state, 'mcp')].filter(({ id }) => ids.includes(id))
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [chat, setChat] = useState(state.group)
  /** null: as it is proposed. */
  const [typed, setTyped] = useState<string | null>(null)
  const [trouble, setTrouble] = useState('')
  const [isGoing, setGoing] = useState(false)
  const [isCopied, setCopied] = useState(false)
  useEffect(() => { void acts.ask('feishu.bot.groups', {}).then((answer) => (answer.ok ? setGroups(answer.value) : setTrouble(answer.text))) }, [])
  const words = typed ?? wordsAbout(all)
  const group = groups?.find((one) => one.chat === chat) ?? groups?.[0]
  const go = async () => {
    setGoing(true)
    setTrouble('')
    const why = await acts.sayInGroup(group!.chat, `skills ${all.map(({ id, version }) => `${id} ${version}`).join(' ')}`, words.trim(), group!.name)
    setGoing(false)
    if (why) return setTrouble(why)
    app.acts.closeDialog()
  }
  const hasNone = groups?.length === 0
  return html`
    <${Dialog} title="告诉大家" filled=${typed !== null} onClose=${app.acts.closeDialog} foot=${html`
      <${Cancel} app=${app} />${hasNone
        ? html`<button class="btn pri" onClick=${() => setCopied(copy(words))}>${isCopied ? '已复制' : '复制这段话'}</button>`
        : html`<button class="btn pri" disabled=${!group || !words.trim() || isGoing} onClick=${() => void go()}>${isGoing ? '正在发…' : '发到群里'}</button>`}`}>
      ${hasNone ? html`<div class="note plain">你还没有机器人在群里。在“飞书 → 机器人”里建一个、拉进群，以后就能从这里说。现在可以复制了自己发。</div>`
        : groups === null ? !trouble && html`<div class="small muted" role="status">正在看机器人在哪些群里……</div>`
          : html`<label class="lbl" for="skills-group">在哪个群里说</label>
            <select id="skills-group" class="input wide" value=${group!.chat} onChange=${(event: Event) => setChat((event.target as HTMLSelectElement).value)}>${groups.map((one) => html`<option key=${one.chat} value=${one.chat}>${one.name}${one.people ? `（${one.people} 人）` : ''}</option>`)}</select>`}
      <label class="lbl" for="skills-words">说什么</label>
      <textarea id="skills-words" class="input" rows="4" value=${words} onInput=${(event: Event) => setTyped((event.target as HTMLTextAreaElement).value)}></textarea>
      ${group && html`<div class="small muted mt4">由机器人“${group.bot.name}”说，前面写着你的名字。</div>`}
      ${trouble && html`<div class="note danger mt8" role="alert">${trouble}</div>`}
    <//>`
}
