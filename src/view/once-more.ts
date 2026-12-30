/** What somebody said, and got no answer to, goes into its session once more, as it was. */
import { newId } from '../new-id'
import { canSend } from './logic/composer'
import type { Message } from './logic/outgoing'
import { readAs, type Rec } from './logic/records'
import type { Opened } from './opened'
import type { Store } from './store'

/** `begins`: it stands under the conversation. `save`: that is written down. `handOver`: the worker gets it. All three as for what is typed. */
type Needs = { get: Store['get']; recOf(): Rec | undefined; begins(message: Message, opened: Opened): void; save(id: string): Promise<unknown>; handOver(message: Message): Promise<void> }

/** It is a message of its own, as the first one arrived; what is typed in the box meanwhile stays there. */
export const onceMore = ({ get, recOf, begins, save, handOver }: Needs) => async (text: string): Promise<void> => {
  const [rec, { opened }] = [recOf(), get()]
  const id = rec && readAs(rec)
  if (!id || !opened || !canSend(text)) return
  const message: Message = { messageId: newId(), id, title: rec.title, text, ...(rec.thread && { thread: rec.thread }) }
  begins(message, opened)
  await save(id)
  await handOver(message)
}
