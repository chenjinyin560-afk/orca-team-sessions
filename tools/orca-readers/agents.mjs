/**
 * Which of Orca's readers are taken, by agent (Orca's own names for them). One more agent is one more entry here.
 * Each line is a file of Orca and what is taken from it; all that these need comes along by itself.
 */
export const AGENTS = {
  codex: {
    // Follows a session line by line for what is known about it: title, folder, branch, model, times, and whether another
    // agent started it. `parseCodexSessionFile` does so for a whole file, also a compressed one.
    'src/main/ai-vault/scanners/codex/session-scanner-codex-parser.ts': ['createCodexParseState', 'codexResumeStateFromParseState', 'parseCodexSessionFile'],
    // One line of a session file becomes one message: who said it, the steps with their ids, and what they gave.
    'src/main/native-chat/transcript-decoding/transcript-line-decoders-codex.ts': ['decodeCodexTranscriptLine', 'isCodexVisibleHistoryRecord'],
    // What Codex itself writes in a person's name, and around their words.
    'src/main/ai-vault/scanners/codex/session-scanner-codex-request-text.ts': ['codexUserRequestContent'],
    'src/main/ai-vault/parsing/session-scanner-text-normalization.ts': ['isHiddenContextOpening']
  }
}
