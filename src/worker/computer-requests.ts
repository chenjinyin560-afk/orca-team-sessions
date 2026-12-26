/** What the panel asks about this person's computers, and about the workspaces Orca has open on them. */
import { changing, reading } from './answers'
import { done, type Parts } from './parts'

export function answerComputers(parts: Parts): void {
  const { orca, computers, older, opener, waitingInOrca } = parts
  orca.panels.handle('computers.list', reading(() => computers.list()))
  orca.panels.handle('computers.here', reading(async () => computers.thisOne()))
  orca.panels.handle('computers.disconnect', changing(({ hostId }) => done(computers.disconnect(hostId))))
  orca.panels.handle('computers.allSessions', reading(({ hostId, soon }) => computers.allSessions(hostId, { soon })))
  orca.panels.handle('computers.olderSessions', reading(({ place, before, limit }) => older.list(place, before, limit)))
  orca.panels.handle('computers.olderInOrca', reading(({ place, before }) => older.inOrcaAlone(place, before)))
  orca.panels.handle('session.openInOrca', changing((session) => opener.open(session)))
  orca.panels.handle('session.goTo', changing(({ workspaceId, terminalId, ...session }) => waitingInOrca.goTo({ workspaceId, terminalId }, session)))
  orca.panels.handle('sessions.waiting', reading(() => waitingInOrca.list()))
  orca.panels.handle('workspaces.list', reading(({ project, soon }) => computers.placesFor(project, soon)))
  orca.panels.handle('workspaces.agents', reading(({ workspaceId }) => computers.agents(workspaceId)))
  orca.panels.handle('workspaces.models', reading(({ workspaceId, agent }) => computers.models(workspaceId, agent)))
}
