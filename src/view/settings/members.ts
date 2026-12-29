/** 成员, for administrators: who is in the team, a code for whoever is to come in, and what can be done about each. What cannot be taken back is asked first. */
import type { Member } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Avatar } from '../parts/avatar'
import { CodeToPass } from '../parts/code'
import { Tick } from '../parts/dialog'
import { useInSight } from '../parts/in-sight'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { Held, Section } from '../ui/form'
import { Tag } from '../ui/states'
import { Invitations } from './invitations'
import { Question } from './question'
import { canChange } from './state'
import { isOnline, isOnlyAdmin, madeBy, memberFacts, ONLY_ADMIN, questionFor, wayInOf } from './words'

/** Where the members begin, for whoever opens the settings to manage them. */
export const MEMBERS_AT = 'settings-members'

export function Members({ app }: { app: App }) {
  const { state, acts } = app
  return html`
    <div id=${MEMBERS_AT}>
      <${Section} title="成员" why="点“邀请同事”会给你一串，几个人都用它：贴到 Orca 里就能加入。" end=${html`<${InviteButton} app=${app} />`}>
        <${Invited} app=${app} />
        <${Reading} read=${state.settings.members} what="成员" retry=${acts.settings.readMembers}>${(all: Member[]) => html`<div class="settings-box">${all.map((member) => html`<${MemberRow} key=${member.id} app=${app} member=${member} />`)}</div>`}<//>
        <${Invitations} app=${app} />
      <//>
    </div>`
}

function MemberRow({ app: { state, acts }, member }: { app: App; member: Member }) {
  const { id, name, isAdmin, leftAt } = member
  const { codes, failed, doing } = state.settings
  const isMe = id === state.status.value!.me!.id
  const hasMenu = !isMe || canChange(state)
  const failure = failed[`code ${id}`]
  const string = useInSight(codes[id]?.code)
  const about = (codes[id] || failure || doing.includes(`code ${id}`)) && html`
    ${doing.includes(`code ${id}`) && html`<span role="status">正在生成…</span>`}
    ${codes[id] && html`<div ref=${string}><${CodeToPass} code=${codes[id]} onCopied=${(done: boolean) => acts.settings.copied(id, done)} /></div>`}
    <${NotDone} what="没有生成" failure=${failure} />`
  return html`
    <div class="settings-row" title=${memberFacts(member)} ...${hasMenu ? menuOn({ kind: 'member', id }, state.menu) : {}}>
      <${Held} label=${name} lead=${html`<${Avatar} id=${id} name=${name} size=${28} online=${leftAt ? undefined : isOnline(member)} />`} about=${about} change=${html`${leftAt ? html`<${Tag}>已离开<//>` : isAdmin && html`<span class="small muted">管理员</span>`}${hasMenu && html`<${More} />`}`}>
        <span class=${leftAt ? 'muted' : ''}>${name}${isMe ? '（你）' : ''}</span>
      <//>
    </div>`
}

function InviteButton({ app: { state: { settings: { doing, codes } }, acts } }: { app: App }) {
  const isMaking = doing.includes('code colleague')
  return html`<button class="btn sm pri" disabled=${isMaking} onClick=${() => acts.settings.invite('colleague')}>${isMaking ? '正在生成…' : codes.colleague ? '再生成一个' : '邀请同事'}</button>`
}

/** What to pass on, right under the button that made it. */
function Invited({ app: { state, acts } }: { app: App }) {
  const { failed, codes, invitations } = state.settings
  // Another administrator can have called it off, or its time is over.
  const isOver = codes.colleague?.id !== undefined && !invitations.reading && !invitations.failure && !invitations.value?.some(({ id }) => id === codes.colleague.id)
  const string = useInSight(codes.colleague?.code)
  return html`
    <${NotDone} what="没有生成" failure=${failed['code colleague']} />
    ${codes.colleague && !isOver && html`<div ref=${string}><${CodeToPass} code=${codes.colleague} onCopied=${(done: boolean) => acts.settings.copied('colleague', done)} /></div>`}`
}

/** Before somebody becomes an administrator, is none any more, or is removed. */
export function AboutMember({ app: { state, acts } }: { app: App }) {
  const { managing, members, doing, failed } = state.settings
  const member = members.value?.find(({ id }) => id === managing?.id)
  if (!member) return null
  const { deed, keepsInvitations, keepsWayIn, goes } = managing!
  const [isCounting, unread] = [deed === 'remove' && goes === undefined, goes?.ok === false ? goes : undefined]
  const { stopManaging, keep, carryOut } = acts.settings
  if (deed === 'demote' && isOnlyAdmin(member.id, members.value!)) return html`<${Question} title="现在取消不了" stay="知道了" onClose=${stopManaging}>${ONLY_ADMIN}<//>`
  const invitations = state.settings.invitations.value ?? []
  const me = state.status.value!.me!
  const [theirs, wayIn] = [madeBy(member, invitations).length, wayInOf(member, invitations)]
  const { title, button, doing: going, text, stay } = questionFor(deed, member, { isMe: member.id === me.id, invitations, goes: goes?.ok ? goes.value : {} })
  return html`
    <${Question} title=${title} button=${unread ? '再看一次' : button} doing=${going} stay=${stay} isDanger=${deed === 'remove' && !unread} isWaiting=${isCounting} isBusy=${doing.includes(`deed ${member.id}`)} failure=${failed[`deed ${member.id}`]} onDo=${() => void carryOut()} onClose=${stopManaging}>
      ${text}
      ${isCounting && html`<div class="small muted" role="status">正在看会一起删掉什么…</div>`}
      <${NotDone} what="没能看到会一起删掉什么，先不能移除" failure=${unread} />
      ${deed === 'remove' && wayIn && html`<div class="mt8"><${Tick} on=${!keepsWayIn} title=${`作废${wayIn.by.id === me.id ? '你' : ` ${wayIn.by.name} `}发的那个邀请码，他就是用它进来的`} about="不作废，他拿着那一串能换个名字再进来。作废以后，还没进来的人要重新要一个。" onChange=${(on: boolean) => keep({ keepsWayIn: !on })} /></div>`}
      ${deed === 'remove' && theirs > 0 && html`<div class="mt8"><${Tick} on=${!keepsInvitations} title=${`作废他发出去的 ${theirs} 个邀请码`} about="不作废，拿着它们的人还能进团队。" onChange=${(on: boolean) => keep({ keepsInvitations: !on })} /></div>`}
    <//>`
}
