`readers.mjs` is Orca's own code for finding and reading the sessions of other agents (https://github.com/stablyai/orca, MIT,
see LICENSE), put together into one file by `tools/orca-readers/generate.mjs`. **Do not edit it.** Its first lines say from
which commit it is. A comment before each piece says which file of Orca it is from.

It only reads, and only on this computer: it opens files and databases of the agents, and has nothing to write with, no way to
a program and none to a connection. The generator refuses to make it otherwise.

What is not as in Orca, and why. Each is at its place in `tools/orca-readers/`, and nowhere else:

- Orca makes one text for its search of what was said in a message, what was thought, and each step. Here a message goes on in
  its parts, so that a step stays a step and what was thought can be left out (`CHANGES` in `generate.mjs`). Where a reader
  makes speech of what was thought, that part is dropped.
- Each text of a session of Hermes is read up to 1 MB, not 64 KB: our program cuts later, once passwords are out, and says so.
- Files are read with Node's plain reading, and not through the processes that Orca has for those of a WSL
  (`instead/file-access.mjs`). It notes which files a session was read from.
- Databases are opened to read, and nothing else can be asked of them (`instead/database.mjs`). They need Node 22.13. Orca
  reads them in another thread; here they are read where they are asked for (`instead/database-client.mjs`, `journal-client.mjs`).
- A database that nobody has open is read as a file that does not change, from Node 22.15 on: else SQLite leaves two files beside
  it, also in Orca's own folder. So none is kept open from one look to the next, as Orca does with that of Antigravity (`CHANGES`).
- Packed files need Node 22.15 (`instead/unpacking.mjs`). Without it, the file loads all the same.
- A session that is one JSON text is read as a whole, without the package that Orca has for it (`instead/document.mjs`).
- The command that opens a session again is left out (`instead/resume-command.mjs`). It draws in how each agent is started,
  and we do not use it. So is what `instead/not-here.mjs` names.

Used by `host/codex-conversation.mjs` for Codex, and by `host/orca-*.mjs` for all others. Every computer that is connected
downloads it with the rest of `host/`: 170 KB, compressed.

To make it again, or from a newer Orca (Node 22.13 or later, git and tar; on Linux, macOS or in WSL):

```bash
git clone --filter=blob:none --no-checkout https://github.com/stablyai/orca ~/orca   # any checkout will do that has the commit
cd tools/orca-readers && npm ci
node generate.mjs ~/orca
git diff ../../host/vendor/orca-readers
```

With the same commit, `git diff` shows nothing. For a newer Orca, change `COMMIT` in `generate.mjs` first. It writes nothing when
Orca has changed one of the places above, or when the result could start a program, open a connection or write a file; it says
which. Afterwards run the tests of `host/`, read what changed in the diff, and look through real sessions once more: the samples
in the tests are made up.

For one more agent: add what is needed beside Orca's general reader to `agents.mjs` there, an entry to `host/orca-agents.mjs`
and a sample to `test/agent-sessions.mjs`, and its name to `host/agents.mjs`.
Look first at how its detailed reader treats thinking inside an answer: several make speech of it.
