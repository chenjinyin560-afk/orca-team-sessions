/** What is said where Orca took a message and could not give it to the agent: to its author, and to the owner of the session. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { through } from '../live-session.mjs'
import { notStarted } from '../not-delivered.mjs'

const said = (refused, agent) => through(Promise.reject(Object.assign(new Error(refused), { refused })), agent).then(() => assert.fail('it is no message that got in'), ({ code, message, toOwner }) => ({ code, message, toOwner }))

test('the folder of a session is gone: a colleague reads what they can do, the owner where to press; it did not get in', async () => {
  const { code, message, toOwner } = await said('launchFolderMissing')
  assert.equal(code, 'folder_gone', 'its owner’s Orca can have it go on elsewhere')
  assert.match(message, /^这个会话的文件夹不在了.*主人的 Orca 开不起它，话送不进去。可以接管一份，自己接着做$/)
  assert.match(toOwner, /^这个会话的文件夹不在了.*点它的“在 Orca 里打开”，会在别的工作区里带着全部对话接着用$/)
})

test('every reason that Orca gives before an agent is there has its sentence, with the name of the agent; one that is not known says where it stands', async () => {
  // Those with which a start can fail (agent-session-failure.ts in Orca's source).
  const reasons = ['notSignedIn', 'cliMissing', 'savedConversationMissing', 'historyInOtherAccount', 'accountSwitchInProgress', 'conversationOpenInTerminal', 'conversationOpenElsewhere', 'claudeBackgroundSessionOwned', 'agentCommandNotRunnable', 'runtimeNotInstalled', 'modelUnavailable', 'modelNotSelected']
  const other = notStarted('startFailed', 'Codex')
  assert.match(other.toOwner, /^Orca 没能把话交给 Codex。到 Orca 里打开这个会话，那里写着原因$/)
  for (const why of reasons) {
    const { message, toOwner } = await said(why, 'Codex')
    assert.ok(message.includes('Codex') && toOwner.includes('Codex') && message !== other.toColleague, `${why}: ${message}`)
    assert.ok(!toOwner.includes('主人'), toOwner)
  }
  for (const odd of ['constructor', '__proto__', '']) assert.deepEqual(notStarted(odd, 'Codex'), other)
})
