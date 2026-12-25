/** The messages that were sent from here and that the conversation does not show yet, under it: each with what became of it and, where it did not arrive, what to do now. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { isWritable } from '../logic/composer'
import { isAwayFrom, LOOKING, outgoingIn, type Outgoing } from '../logic/outgoing'
import { entriesOf, goesToQueue } from '../logic/queue'
import { readAs, type Rec } from '../logic/records'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import type { Opened } from '../opened'
import { Avatar } from '../parts/avatar'
import { Words } from '../parts/markdown'

/** What is on its way to others that wait is shown among them (queue.ts), and not here. */
export function outgoingOf(app: App, rec: Rec): Outgoing[] {
  const { state: { queue, jobs, opened } } = app
  const all = allOutgoingOf(app, rec)
  const here = goesToQueue(queue.value, rec.state) && !isAwayFrom(jobs, readAs(rec) ?? '') ? all.filter(({ tone, waits }) => tone !== 'going' || waits) : all
  return here.map((one) => (one.tone === 'unsure' && opened && isStillRead(opened, one.messageId) ? { ...one, ...LOOKING } : one))
}

/** Whether the conversation, where its author is to look for this message, is yet to be read as it is by now. */
const isStillRead = ({ conversation: { value, failure, reading }, lookedFor }: Opened, messageId: string): boolean => (
  !lookedFor.includes(messageId) && (value !== null || reading || failure?.kind === 'unreachable')
)

function allOutgoingOf({ state }: App, rec: Rec): Outgoing[] {
  const id = readAs(rec)
  if (!id) return []
  // What was sent before it was shared, or while it was, goes by the name from then.
  return [...rec.ownId && rec.ownId !== id ? outgoingIn(state, { ...rec, id: rec.ownId }, isWritable(rec)) : [], ...outgoingIn(state, { ...rec, id }, isWritable(rec))]
}

/** Whether what got no answer can go once more: something can be written now, and nothing is on its way or waits already. */
export const mayGoAgain = (app: App, rec: Rec): boolean => isWritable(rec) && allOutgoingOf(app, rec).length === 0 && entriesOf(app.state.queue.value).length === 0

const TONES: Record<Outgoing['tone'], string> = { going: 'muted', arrived: 'okfg', failed: 'dangerfg', unsure: 'warnfg' }

/**
 * What did not surely arrive, this person decides about, in the words of Orca's own chats. While nothing can be written
 * into the session, it stays here, and can be sent again once that is over. `onEdit`: its words are in the box again.
 */
export function OutgoingView({ app: { state, acts }, rec, one, onEdit }: { app: App; rec: Rec; one: Outgoing; onEdit: () => void }) {
  const me = state.status.value!.me!
  const { messageId, text, at, tone, note, waits } = one
  const isStuck = tone === 'failed' || tone === 'unsure'
  const edit = () => {
    void acts.takeBack(messageId, 'to change it')
    onEdit()
  }
  return html`
    <div class="turn">
      <div class="row gap6 said">
        <${Avatar} id=${me.id} name=${me.name} size=${22} />
        <div class="bubble" ...${menuOn({ kind: 'words', text })}><${More} />
          <div class="row gap6 tiny muted"><b class="who">我</b><span>${ago(at, state.now)}</span></div>
          <${Words} text=${text} sought=${[]} onLink=${acts.openLink} />
        </div>
      </div>
      <div class="delivery tiny" role=${isStuck ? 'alert' : 'status'}>
        <span class=${TONES[tone]}>${note}</span>
        ${waits && html`<button class="btn sm" title="放回输入框，不送了" onClick=${() => acts.callOff(messageId)}>不送了</button>`}
        ${isStuck && html`
          ${isWritable(rec) && html`
            <button class="btn sm" onClick=${() => acts.sendAgain(messageId)}>重试</button>
            <button class="btn sm ghost" title="把这句放回输入框" onClick=${edit}>编辑</button>`}
          <button class="btn sm ghost" title="把这句从这里去掉" onClick=${() => void acts.takeBack(messageId, 'for good')}>删除</button>`}
      </div>
    </div>`
}
