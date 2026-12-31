/** Asked before a group is taken away: it is gone for everybody, and who had put what into it is nowhere else. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { Dialog } from '../parts/dialog'

export function RemoveShelfDialog({ app: { state, acts }, id }: { app: App; id: string }) {
  const shelf = state.team.value?.shelves?.find((one) => one.id === id)
  if (!shelf) return html`<${Dialog} title="删除分组" onClose=${acts.closeDialog}><div class="note plain">这个分组已经不在了。</div><//>`
  const count = Object.values(state.records).filter((rec) => rec.shelf === id).length
  const remove = () => {
    acts.closeDialog()
    void acts.removeShelf(id)
  }
  return html`
    <${Dialog} title=${`删除分组：${shelf.name}`} onClose=${acts.closeDialog}
      foot=${html`<button class="btn" data-first onClick=${acts.closeDialog}>取消</button><button class="btn pri danger" onClick=${remove}>删除分组</button>`}>
      <div>全团队都不再有这个分组。${count > 0 ? `里面的 ${count} 个会话都还在，回到下面，按时间排。` : '里面没有你看得到的会话。'}</div>
    <//>`
}
