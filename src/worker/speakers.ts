/**
 * Who wrote a message into a session through the team. Such a message stands there with its writer's name in front,
 * 【name】, and no server says more: a name counts if someone in the team has it now. This is the one place where that
 * is decided; both panels show what is said here. Someone who has left since is not known by name any more, so their
 * words stay as they stand, name and all, among the owner's.
 */
import { signatureOf } from '../../host/message.mjs'
import type { Page, Person } from '../protocol'

/** @param members who is in the team now; asked for only when a page has a message with a name in front */
export async function withSpeakers(page: Page, members: () => Promise<Person[]>): Promise<Page> {
  const signed = page.turns.map((turn) => (turn.from === 'person' ? signatureOf(turn.text) : null))
  if (signed.every((signature) => !signature)) return page
  const people = await members()
  const turns = page.turns.map((turn, at) => {
    const signature = signed[at]
    const by = signature && people.find(({ name }) => name === signature.name)
    return by ? { ...turn, by: { id: by.id, name: by.name }, text: signature.words } : turn
  })
  return { ...page, turns }
}
