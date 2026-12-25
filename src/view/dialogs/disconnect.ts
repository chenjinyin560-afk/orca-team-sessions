/**
 * Asked before a computer is disconnected, wherever that was pressed: it says how many shared sessions stop by it, which
 * is read when the question opens. How the disconnecting goes, the computer's row in the settings says.
 */
import type { App } from '../acts'
import { html, useLayoutEffect, useState } from '../lib/preact-htm.mjs'
import { hasOwnOrca } from '../logic/own-computers'
import { stopsThere } from '../settings/words'
import { Dialog } from '../parts/dialog'
import { Reading } from '../parts/reading'
import { unread, type Read } from '../store'

export function DisconnectDialog({ app: { state, acts }, place }: { app: App; place: string }) {
  const computer = state.computers.value?.find((one) => one.place === place)
  const hostId = computer?.hostId ?? null
  const [shared, setShared] = useState<Read<number>>(unread<number>())
  const [tries, setTries] = useState(0)
  useLayoutEffect(() => {
    if (!hostId) return undefined
    let isLate = false
    setShared({ value: null, reading: true, failure: null })
    void acts.settings.countShared(hostId).then((answer) => {
      if (!isLate) setShared({ value: answer.ok ? answer.value : null, reading: false, failure: answer.ok ? null : answer })
    })
    return () => { isLate = true }
  }, [hostId, tries])

  if (!computer || !hostId) return html`<${Dialog} title="断开" onClose=${acts.closeDialog}><div class="note plain">这台电脑已经断开了。</div><//>`
  const disconnect = () => {
    acts.closeDialog()
    void acts.settings.disconnect(computer)
  }
  return html`
    <${Dialog} title=${`断开：${computer.name}`} onClose=${acts.closeDialog}
      foot=${html`
        <button class="btn" onClick=${acts.closeDialog}>取消</button>
        <button class="btn pri danger" disabled=${shared.reading} onClick=${disconnect}>断开</button>`}>
      <${Reading} read=${shared} what="那里共享了几个会话" retry=${() => setTries(tries + 1)}>${(count: number) => html`<div>${stopsThere(count)}</div>`}<//>
      <div class="small muted mt8">断开以后，“我的”里看不到那里的会话，它的系统账号可以给别的同事连接。${hasOwnOrca(computer) ? '那台电脑上的 Orca 再打开时，会自己连回来。' : '还要用的话，再点“连接”。'}</div>
    <//>`
}
