/** What the panel asks about this person's computers, and about the workspaces Orca has open on them. */
import { changing, reading } from './answers'
import { finished } from './job-requests'
import { done, type Parts } from './parts'

export function answerComputers({ orca, computers, opener, jobs }: Parts): void {
  orca.panels.handle('computers.list', reading(() => computers.list()))
  // Takes long: waits for the end here, for the panel of before; the new one begins it as a job.
  orca.panels.handle('computers.connect', (input) => finished(jobs, { kind: 'connect', title: '', ...input }))
  orca.panels.handle('computers.disconnect', changing(({ hostId }) => done(computers.disconnect(hostId))))
  orca.panels.handle('computers.sessions', reading(({ hostId }) => computers.sessions(hostId)))
  orca.panels.handle('computers.allSessions', reading(({ hostId }) => computers.allSessions(hostId)))
  orca.panels.handle('session.openInOrca', changing(({ way, ...session }) => opener.open(session, way)))
  orca.panels.handle('session.copyInTerminal', changing((session) => done(opener.copy(session))))
  orca.panels.handle('session.addFolder', changing((session) => opener.addFolder(session)))
  orca.panels.handle('workspaces.list', reading(({ project }) => computers.workspaces(project)))
  orca.panels.handle('workspaces.agents', reading(({ workspaceId }) => computers.agents(workspaceId)))
}
