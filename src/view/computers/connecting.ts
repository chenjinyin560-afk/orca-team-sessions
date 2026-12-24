/** How connecting a computer goes, where that was begun: its steps, why it did not work, and what is there once it did. */
import { STEPS, type ConnectStep } from '../../own-computers/protocol'
import type { Computer, Job } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect } from '../lib/preact-htm.mjs'

const WORDS: Record<Exclude<ConnectStep, 'asking'>, string> = { opening: '在那台电脑上开一个终端', loading: '下载小程序，启动它', joining: '让它连上团队服务器' }

/** The job that connects a computer now, or failed to. */
export const connectingOf = (jobs: Job[], place: string): Job | undefined => jobs.findLast((job) => job.work.kind === 'connect' && job.about === place && job.state !== 'done')

export function Steps({ job }: { job: Job }) {
  const isAsking = job.step === 'asking'
  const at = STEPS.indexOf(isAsking ? 'loading' : (job.step as typeof STEPS[number] | undefined) ?? 'opening')
  return html`
    <div class="small mt4" role="status">
      ${STEPS.map((step, nth) => html`<div key=${step} class=${`row gap6 ${nth > at ? 'muted' : ''}`}><span style="flex:none;width:14px;text-align:center">${nth < at ? '✓' : nth === at ? html`<span class="spin"></span>` : '·'}</span><span>${WORDS[step]}</span></div>`)}
      ${isAsking && html`<div class="note warn mt4">等你确认：服务器上的程序比你的插件新。最好先更新插件（Orca 的“设置 → 插件”），再点一次“连接”。管理员说过就用这一份的，在刚切过去的那个终端里输入 y，按回车。</div>`}
    </div>`
}

/** Once it is connected: what one wanted it for. */
export function LookThere({ app: { state, acts }, computer }: { app: App; computer: Pick<Computer, 'place' | 'hostId'> }) {
  const { place, hostId } = computer
  const count = state.computersMore.counts[place]
  useLayoutEffect(() => {
    void acts.countSessions(computer)
  }, [place, hostId])
  return html`<button class="btn sm" onClick=${() => {
    acts.chooseComputer(place)
    acts.closeAdding()
  }}>${count ? `看这台的 ${count} 个会话` : '看这台的会话'}</button>`
}

/** Orca opens a folder on another computer only by its own window. */
export const folderWords = (name: string): string => `先在 Orca 里打开它上面的一个文件夹：左边栏点“添加项目”，主机选「${name}」，挑一个文件夹。打开以后，这里会自己变成“连接”。`
