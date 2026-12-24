/** 全部 N 人: everyone in the team, for every member; a press on one of them lists only their sessions. The numbers count the sessions this person may see, nothing else. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Avatar } from '../parts/avatar'
import { Dialog } from '../parts/dialog'
import { pressed } from '../parts/rows'

export function PeopleDialog({ app: { state, acts } }: { app: App }) {
  const me = state.status.value?.me
  /** Closes this and goes on where that leads to. */
  const leaveTo = (act: () => void) => () => {
    acts.closeDialog()
    act()
  }
  return html`
    <${Dialog} title=${`团队里的 ${state.people.length} 人`} onClose=${acts.closeDialog}
      foot=${me?.isAdmin && html`<button class="btn sm" onClick=${leaveTo(acts.inviteColleague)}>邀请同事</button><button class="btn sm" onClick=${leaveTo(acts.manageMembers)}>管理成员</button>`}>
      ${state.people.map(({ id, name, isAdmin, online, sessions, running, waiting }, at) => html`
        <div key=${id} class=${`item ${at === 0 ? 'first' : ''} ${state.narrowing.ownerId === id ? 'cur' : ''}`} title=${`只看 ${name} 的会话`} ...${menuOn({ kind: 'member', id }, state.menu)} ...${pressed(leaveTo(() => acts.narrow({ ownerId: id })))}>
          <${Avatar} id=${id} name=${name} online=${online} />
          <div class="col grow">
            <div class="row gap6"><span class="t cut" title=${name}>${name}${id === me?.id ? '（我）' : ''}</span>${isAdmin && html`<span class="chip">管理员</span>`}</div>
            <div class="tiny muted">${[online === undefined ? '' : online ? '在线' : '不在线', `${sessions} 个会话`, running > 0 && `${running} 个在运行`, waiting > 0 && `${waiting} 个在等人确认`].filter(Boolean).join(' · ')}</div>
          </div>
          <${More} />
        </div>`)}
      <div class="tiny muted mt12">数的是你看得到的会话。没有共享给你的不算在里面。</div>
    <//>`
}
