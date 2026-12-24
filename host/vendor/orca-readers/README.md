`readers.mjs` is Orca's own code for reading the session files of other agents (https://github.com/stablyai/orca, MIT, see
LICENSE), put together into one file by `tools/orca-readers/generate.mjs`. **Do not edit it.** Its first lines say from which
commit it is, for which agents, and where Orca looks for their files. A comment before each piece says which file of Orca it is from.

What is not as in Orca, and why (each is at its place in `tools/orca-readers/`, and nowhere else):

- Reading files: Orca reads those of a WSL through processes of its own. Here it is Node's plain reading (`instead/file-access.mjs`).
- Thinking and speech: `session-transcript-message-content.ts` puts both into one text. Here thinking is a message of its own,
  with the role `reasoning`, so that it can be left out.
- Files compressed with zstd: Node reads them from 22.15 on. Orca's code asks for that by name, and an older Node could
  not load the whole file then. Here it says so only when such a file is read (`ZSTD_NOT_SUPPORTED`).
- The command that opens a session again: left out (`instead/resume-command.mjs`). It draws in how each agent is started, a
  fifth of the whole, and we do not use it.

Used by `host/codex-conversation.mjs`. Every computer that is connected downloads it with the rest of `host/`.

To make it again, or from a newer Orca (Node 22.13 or later, git and tar; on Linux, macOS or in WSL):

```bash
git clone --filter=blob:none --no-checkout https://github.com/stablyai/orca ~/orca   # any checkout will do that has the commit
cd tools/orca-readers && npm ci
node generate.mjs ~/orca
git diff ../../host/vendor/orca-readers
```

With the same commit, `git diff` shows nothing. For a newer Orca, change `COMMIT` in `generate.mjs` first. It writes nothing when
Orca has changed one of the places above, or when the result could start a program or open a connection; it says which.
Afterwards run the tests of `host/`, read what changed in the diff, and look through real sessions once more: the samples in the
tests are made up. For one more agent, add its readers to `agents.mjs`. Look first at how its detailed reader treats thinking
inside an answer: `claudeContentBlocks` makes speech of it.
