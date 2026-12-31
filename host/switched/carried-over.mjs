/**
 * What Orca tells the next agent when its owner has a chat go on with another one: all that was said before, or as much as fits, in
 * front of the person's first words to it (structured-agent-session-provider-handoff.ts in its source). The agent has that in its
 * own file as if the person had said it.
 */
const BEGINS = '[Conversation context carried over from an earlier agent in this chat.'
const ENDS = '[End of prior conversation context. Respond to the user’s message below.]'

/** The person's own words alone. One that has no such end stays as it is: it is not known what is whose. @param {string} text */
export function withoutCarriedOver(text) {
  if (!text.trimStart().startsWith(BEGINS)) return text
  const end = text.lastIndexOf(ENDS)
  return end === -1 ? text : text.slice(end + ENDS.length).trimStart()
}
