/** Tells this Orca from another one of the same person, in a few signs: drafts are in the one that they were put into, and nowhere else. */
import type { OrcaWorkerApi } from 'orca/worker'

export const KEY = 'agent-drafts orca'

export async function orcaName({ storage }: Pick<OrcaWorkerApi, 'storage'>): Promise<string> {
  const known = await storage.get(KEY)
  if (typeof known === 'string') return known
  const name = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  await storage.set(KEY, name)
  return name
}
