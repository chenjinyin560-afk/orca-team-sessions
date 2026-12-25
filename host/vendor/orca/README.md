Taken over from Orca (https://github.com/stablyai/orca), commit 302b45e6e3, MIT, see LICENSE:

- `continuation.js`: the sentences of `src/shared/agent-session/conversation-context/agent-session-continuation.ts`, with
  which Orca hands a session off to another agent, and its `markdownFenceFor`. They are word for word the ones Orca uses
  for a saved chat (`sourceKind: 'chat'`), as what is handed off here is a saved record, too. What Orca says of its own
  panes is left out.

`host/hand-off-prompt.mjs` puts them together, with what only a session of a team has.
To update: compare with the same file of a newer Orca, and run the tests.
