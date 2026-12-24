/** What only administrators see in the settings: the members and what can be done about each, what is stored by itself, and what administrators did. */
import type { LogEntry, Member, Rules } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { canManage, deedButton, deedsFor, isLeftAlone, isOnline, memberFacts, rulesForm } from '../logic/settings'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { Avatar } from '../parts/avatar'
import { CodeToPass } from '../parts/code'
import { Dialog } from '../parts/dialog'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import type { Managing } from '../settings-acts'

/** Where the members begin, for whoever opens the settings to manage them. */
export const MEMBERS_AT = 'settings-members'
/** The server keeps this many entries of the log in sight; so many of them are shown before more are asked for. */
const [LOG_LISTED, LOG_FIRST] = [50, 6]

export function TeamSettings({ app }: { app: App }) {
  const { state, acts } = app
  const { members, rules, log } = state.settings
  const present = members.value?.filter(({ leftAt }) => !leftAt).length
  return html`
    <div class="sec" id=${MEMBERS_AT}>成员${present !== undefined && html`<span class="n">${present}</span>`}<span class="grow"></span><span class="chip">只有管理员能看到</span></div>
    <${Reading} read=${members} what="成员" retry=${acts.settings.readMembers}>${(all: Member[]) => html`<${Members} app=${app} all=${all} />`}<//>
    <${Invite} app=${app} />
    <div class="sec">自动存到服务器</div>
    <${Reading} read=${rules} what="自动存到服务器的范围" retry=${acts.settings.readRules}>${(saved: Rules) => html`<${RulesBlock} app=${app} saved=${saved} />`}<//>
    <div class="sec">操作记录</div>
    <${Reading} read=${log} what="操作记录" retry=${acts.settings.readLog}>${(entries: LogEntry[]) => html`<${Log} app=${app} entries=${entries} />`}<//>`
}

function Members({ app, all }: { app: App; all: Member[] }) {
  const { state, acts } = app
  const myId = state.status.value!.me!.id
  const { managing } = state.settings
  const managed = managing && all.find(({ id }) => id === managing.id)
  return html`
    ${all.map((member, at) => html`
      <div key=${member.id} class=${`item plain ${at === 0 ? 'first' : ''}`} ...${menuOn({ kind: 'member', id: member.id }, state.menu)}>
        <${Avatar} id=${member.id} name=${member.name} size=${26} online=${member.leftAt ? undefined : isOnline(member)} />
        <div class="col grow">
          <span class=${`cut ${member.leftAt ? 'muted' : ''}`} title=${member.name}>${member.name}${member.id === myId ? '（我）' : ''}</span>
          <span class="tiny muted">${memberFacts(member)}</span>
          ${isLeftAlone(member) && html`<span class="tiny warnfg">留下的会话现在没人负责，请重新交接给一位同事</span>`}
        </div>
        ${canManage(member, myId) && html`<button class="btn sm" style="align-self:center" aria-label=${`管理 ${member.name}`} onClick=${() => acts.settings.manage(member.id)}>管理</button>`}
      </div>`)}
    ${managed && html`<${MemberDialog} app=${app} member=${managed} managing=${managing} others=${all.filter(({ id, leftAt }) => !leftAt && id !== managed.id)} />`}`
}

/** What to do about one member is chosen first and done with a press of its own, which says what it does. */
function MemberDialog({ app: { state, acts }, member, managing, others }: { app: App; member: Member; managing: Managing; others: Member[] }) {
  const { doing, failed, codes } = state.settings
  const { deed, successorId } = managing
  const givesAway = deed === 'remove' || deed === 'handOver'
  const code = codes[member.id]?.kind === deed ? codes[member.id] : undefined
  const button = deedButton(deed, others.find(({ id }) => id === successorId)?.name ?? '', Boolean(code))
  const isBusy = doing.includes(`deed ${member.id}`)
  /** Escape closes this, and nothing beneath it. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.stopPropagation()
    event.preventDefault()
    acts.settings.stopManaging()
  }
  const foot = html`
    <button class="btn" onClick=${acts.settings.stopManaging}>${code ? '好了' : '取消'}</button>
    <button class=${`btn pri ${button?.danger ? 'danger' : ''}`} title=${button?.text} disabled=${!button || isBusy} onClick=${() => acts.settings.carryOut()}>
      ${isBusy && button ? button.busy : button?.text ?? (givesAway ? '先选交给谁' : '先选要做什么')}
    </button>`
  return html`
    <div onKeyDown=${onKey}>
      <${Dialog} title=${`成员：${member.name}`} onClose=${acts.settings.stopManaging} filled=${deed !== null} foot=${foot}>
        <div class="row gap6">
          <${Avatar} id=${member.id} name=${member.name} size=${32} online=${member.leftAt ? undefined : isOnline(member)} />
          <div class="col"><b class="anywhere">${member.name}</b><span class="tiny muted">${memberFacts(member)}</span></div>
        </div>
        <div class="lbl">要做什么</div>
        <div role="radiogroup" aria-label="要做什么">
          ${deedsFor(member).map((one) => html`
            <button key=${one.deed} class=${`opt ${deed === one.deed ? 'on' : ''}`} role="radio" aria-checked=${deed === one.deed} onClick=${() => acts.settings.choose({ deed: one.deed })}>
              <span class="r"></span><span class="col"><b>${one.title}</b><span class="small muted anywhere">${one.about}</span></span>
            </button>`)}
        </div>
        ${givesAway && html`
          <label class="lbl" for="member-successor">交给谁</label>
          <select id="member-successor" class="input" value=${successorId} onChange=${(event: Event) => acts.settings.choose({ successorId: (event.target as HTMLSelectElement).value })}>
            <option value="" selected=${successorId === ''}>选一位同事</option>
            ${others.map(({ id, name }) => html`<option key=${id} value=${id} selected=${successorId === id}>${name}</option>`)}
          </select>
          ${others.length === 0 && html`<div class="tiny muted mt4">团队里没有别的成员可以交。</div>`}`}
        <${NotDone} what="没有做成" failure=${failed[`deed ${member.id}`]} />
        ${code && html`<${CodeToPass} code=${code} onCopied=${(done: boolean) => acts.settings.copied(member.id, done)} />`}
      <//>
    </div>`
}

function Invite({ app: { state, acts } }: { app: App }) {
  const { doing, failed, codes } = state.settings
  const isMaking = doing.includes('code colleague')
  return html`
    <div class="mt8 inset">
      <button class="btn sm" disabled=${isMaking} onClick=${() => acts.settings.invite('colleague')}>${isMaking ? '正在生成…' : codes.colleague ? '再生成一个邀请码' : '邀请同事'}</button>
      <${NotDone} what="没有生成" failure=${failed['code colleague']} />
      ${codes.colleague && html`<${CodeToPass} code=${codes.colleague} onCopied=${(done: boolean) => acts.settings.copied('colleague', done)} />`}
    </div>`
}

/** The form shows what is saved, with what was changed in it on top: what others save meanwhile does not take that away. */
function RulesBlock({ app: { state, acts }, saved }: { app: App; saved: Rules }) {
  const { draft, doing, failed } = state.settings
  const form = rulesForm(saved, draft)
  const isSaving = doing.includes('rules')
  const typed = (key: 'repositories' | 'keepDays') => (event: Event) => acts.settings.draft({ [key]: (event.target as HTMLInputElement).value })
  const choice = (value: Rules['visibility'], title: string, about: string) => html`
    <button class=${`opt ${form.visibility === value ? 'on' : ''}`} role="radio" aria-checked=${form.visibility === value} onClick=${() => acts.settings.draft({ visibility: value })}>
      <span class="r"></span><span class="col"><b>${title}</b><span class="small muted">${about}</span></span>
    </button>`
  return html`
    <div class="inset">
      <div class="small muted">这些仓库里的会话，每个人的电脑会自动存到服务器，不用一个个共享。一保存就开始，先存最近 30 天用过的。开着 Orca 的人会马上收到通知。</div>
      <label class="lbl" for="rules-repositories">仓库</label>
      <textarea id="rules-repositories" class="input" placeholder=${'一行一个，可以只写到服务器或分组，例如\ngit.example.com\ngithub.com/acme'} value=${form.repositories} onInput=${typed('repositories')}></textarea>
      <div class="lbl">刚存上来时谁能看</div>
      <div role="radiogroup" aria-label="刚存上来时谁能看">
        ${choice('private', '只有本人', '要给别人看，由本人共享')}
        ${choice('team', '全团队', '一存上来全团队就能看，本人只能事后改')}
      </div>
      <label class="lbl" for="rules-days">多少天没用就从服务器删除（0 是一直留着）</label>
      <input id="rules-days" class="input" inputmode="numeric" style="width:96px" value=${form.keepDays} onInput=${typed('keepDays')} />
      <div class="tiny muted mt4">天数对服务器上所有会话都算，包括大家自己共享的。各人电脑上的不受影响。</div>
      ${form.problem && html`<div class="note danger mt8" role="alert">${form.problem}</div>`}
      ${form.deletesAfter > 0 && html`<div class="note warn mt8" role="alert"><b>保存后，超过 ${form.deletesAfter} 天没用的会话马上从服务器删除。</b>删了找不回来，只能由本人重新共享。</div>`}
      <${NotDone} what="没有保存" failure=${failed.rules} />
      <div class="row gap6 mt8">
        <button class=${`btn sm pri ${form.deletesAfter > 0 ? 'danger' : ''}`} disabled=${!form.toSave || isSaving} onClick=${() => acts.settings.saveRules()}>${isSaving ? '正在保存…' : form.deletesAfter > 0 ? '保存并删除' : '保存'}</button>
        ${Object.keys(draft).length > 0 && html`<button class="btn sm ghost" disabled=${isSaving} onClick=${acts.settings.dropDraft}>取消</button>`}
      </div>
    </div>`
}

function Log({ app: { state, acts }, entries }: { app: App; entries: LogEntry[] }) {
  if (entries.length === 0) return html`<div class="small muted inset">还没有记录。移除、交接、设管理员、重新登录码、改自动存到服务器的范围，都会记在这里。</div>`
  const shown = state.settings.wholeLog ? entries : entries.slice(0, LOG_FIRST)
  return html`
    ${shown.map((entry, nth) => html`<${LogLine} key=${`${entry.at} ${nth}`} entry=${entry} now=${state.now} />`)}
    ${shown.length < entries.length && html`<button class="btn sm ghost" onClick=${acts.settings.showWholeLog}>再看 ${entries.length - shown.length} 条</button>`}
    ${entries.length >= LOG_LISTED && state.settings.wholeLog && html`<div class="tiny muted mt4 inset">只列出最近 ${LOG_LISTED} 条。</div>`}`
}

/**
 * One thing that was done. Two lines of it are shown, so that a long one (the server writes every repository into a
 * change of what is stored) does not push the others apart; 展开 shows all of it. Whether it is longer than two lines
 * depends on how wide the panel is, so that is measured: when it is drawn, and again whenever its room changes.
 */
function LogLine({ entry: { at, name, text }, now }: { entry: LogEntry; now: number }) {
  const words = useRef<HTMLElement | null>(null)
  const [isWhole, setWhole] = useState(false)
  const [isCut, setCut] = useState(false)
  useLayoutEffect(() => {
    if (isWhole) return // nothing is cut then: 收起 stays, and what fits is measured once it is folded again
    const shown = words.current!
    const measure = () => setCut(shown.scrollHeight > shown.clientHeight + 1)
    measure()
    const watcher = new (shown.ownerDocument.defaultView!.ResizeObserver)(measure)
    watcher.observe(shown)
    return () => watcher.disconnect()
  }, [isWhole, name, text])
  return html`
    <div class="row gap6 small logline">
      <span class=${`grow anywhere ${isWhole ? '' : 'lines2'}`} ref=${words}>${name}${text}</span>
      <span class="col tiny" style="flex:none;align-items:flex-end">
        <span class="muted" style="white-space:nowrap">${ago(at, now)}</span>
        ${isCut && html`<button class="link" aria-expanded=${isWhole} onClick=${() => setWhole(!isWhole)}>${isWhole ? '收起' : '展开'}</button>`}
      </span>
    </div>`
}
