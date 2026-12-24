/** What the panel asks about this person's computers, and about the workspaces Orca has open on them. */
import { aboutSession } from '../about-session'
import { changing, reading } from './answers'
import { done, type Parts } from './parts'

export function answerComputers(parts: Parts): void {
  const { orca, computers, older, opener, waitingInOrca } = parts
  orca.panels.handle('computers.list', reading(() => computers.list()))
  orca.panels.handle('computers.here', reading(async () => computers.thisOne()))
  orca.panels.handle('computers.disconnect', changing(({ hostId }) => done(computers.disconnect(hostId))))
  orca.panels.handle('computers.allSessions', reading(({ hostId, soon }) => computers.allSessions(hostId, { soon })))
  orca.panels.handle('computers.olderSessions', reading(({ place, before, limit }) => older.list(place, before, limit)))
  orca.panels.handle('computers.aboutSession', reading((session) => aboutSession(parts, session)))
  orca.panels.handle('session.openInOrca', changing(({ way, ...session }) => opener.open(session, way)))
  orca.panels.handle('session.goTo', changing(({ workspaceId, terminalId, ...session }) => waitingInOrca.goTo({ workspaceId, terminalId }, session)))
  orca.panels.handle('sessions.waiting', reading(() => waitingInOrca.list()))
  orca.panels.handle('session.copyInTerminal', changing((session) => done(opener.copy(session))))
  orca.panels.handle('session.addFolder', changing((session) => opener.addFolder(session)))
  orca.panels.handle('workspaces.list', reading(({ project }) => computers.workspaces(project)))
  orca.panels.handle('workspaces.agents', reading(({ workspaceId }) => computers.agents(workspaceId)))
  orca.panels.handle('workspaces.models', reading(({ workspaceId, agent }) => computers.models(workspaceId, agent)))
}
