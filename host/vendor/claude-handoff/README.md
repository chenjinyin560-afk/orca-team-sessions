Copied from the npm package `@neoacar/claude-handoff` 0.4.1 (`dist/core/`, source map lines removed), MIT, see LICENSE.
Two changes:

- `redactor.js`: the rules that remove every email address and public IP address are left out. They are meant for
  sharing in public; inside a team these are part of the work, and a session that lacks them is hard to continue.
- `paths.js`: `PATH_END_CHARS` also has the punctuation of Chinese sentences. Without it, a folder that stands right
  before `，` or `。` is neither made a placeholder nor, in a copy, a folder again.

https://github.com/NeoAcar/claude-handoff

Used for: removing secrets and account identifiers, and turning local paths into portable ones.
To update: replace the four files with the same files of a newer release, make those two changes again, and run the tests.
