/** What was sent goes out of what was written, and nothing else: whatever came to it while that was on its way was never sent. Also used by the panel, so nothing of Node's own is in here. */
import type { Unsent } from './protocol'

const lessText = (now: string, sent: string) => (now.trim() === sent.trim() ? '' : sent.trim() ? now.replace(sent.trim(), () => '') : now)

/** `sent`: the comment as it went to Feishu. */
export function lessComment(now: Unsent, sent: Pick<Unsent, 'text' | 'pictures'>): Unsent {
  const text = lessText(now.text, sent.text)
  return { ...now, text, mentions: now.mentions.filter(({ name }) => text.includes(`@${name}`)), pictures: now.pictures.filter(({ id }) => !sent.pictures.some((one) => one.id === id)) }
}

export const lessAddition = (now: Unsent, sent: string): Unsent => ({ ...now, addition: lessText(now.addition, sent) })
