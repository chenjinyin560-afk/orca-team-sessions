/**
 * Instead of Orca's `session-document-stream.ts`, which reads a session that is one JSON text piece by piece, with a
 * package, as Orca goes through thousands of them. Our program reads the few that somebody shares or has listed.
 */
export async function readStreamedSessionDocument({ bytes, arrayKey, fields, objectFields = {}, create, consume }) {
  const parts = []
  for await (const part of bytes) parts.push(part)
  const all = JSON.parse(Buffer.concat(parts).toString('utf8'))
  if (all === null || typeof all !== 'object' || Array.isArray(all)) return null
  const state = create()
  for (const one of Array.isArray(all[arrayKey]) ? all[arrayKey] : []) consume(state, one)
  const wanted = [...fields, ...Object.keys(objectFields)].filter((key) => key !== arrayKey && Object.hasOwn(all, key))
  return { record: Object.fromEntries(wanted.map((key) => [key, all[key]])), state }
}
