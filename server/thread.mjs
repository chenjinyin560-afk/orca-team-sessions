import { createHash } from 'node:crypto'

/** What stays the same of a session when its owner stops sharing it, which deletes it here, and shares it anew. What it is called on their computer, nobody learns from it. */
export const threadOf = ({ ownerId, sourceId }) => createHash('sha256').update(`${ownerId}\n${sourceId}`).digest('base64url').slice(0, 22)
