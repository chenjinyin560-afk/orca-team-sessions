/**
 * What is taken of Orca's code. Each line is a file of Orca and what is taken from it; all that these need comes along by
 * itself.
 */

/**
 * How Orca reads the sessions of all agents: where their files are and which of them are sessions, one that grows line by
 * line, one that is read as a whole, and what is said of a session in other places than its own file. An agent that Orca
 * comes to know is in here without a line of ours.
 */
export const ALL = {
  'src/main/ai-vault/discovery/session-scanner-agent-sources.ts': ['AI_VAULT_AGENT_SOURCES'],
  'src/main/ai-vault/discovery/session-scanner-discovery.ts': ['discoverFiles'],
  'src/main/ai-vault/discovery/session-scanner-candidates.ts': ['sessionCandidatesFromDiscoveries'],
  'src/main/ai-vault/parse-cache/session-resume-state-factories.ts': ['resumableStateFactoryFor'],
  'src/main/ai-vault/parsing/session-scanner-agent-parser.ts': ['parseAgentSessionFile'],
  'src/main/ai-vault/parse-cache/session-scanner-sidecar-enrichment.ts': ['enrichSessionFromSidecar'],
  // What is said in Orca's own chats, which an agent need not write down itself.
  'src/main/ai-vault/scanners/orca-journal/session-scanner-orca-journal-worker.ts': ['captureOrcaJournalSessionViaWorker', 'discoverOrcaJournalRowsViaWorker'],
  'src/main/ai-vault/parsing/session-scanner-text-normalization.ts': ['isHiddenContextOpening', 'normalizeTitleText'],
  'src/shared/ai-vault/contracts/ai-vault-session-title.ts': ['generatedSessionTitle'],
  // What there is instead of Orca's way to files and to databases, see `instead/`.
  'src/main/native-chat/transcript-filesystem/wsl-transcript-fs-access.ts': ['whileNoting'],
  'src/main/sqlite/sync-database.ts': ['isSqliteAvailable', 'openToRead']
}

/** What is taken for one agent alone, by Orca's own names for them. */
export const AGENTS = {
  codex: {
    // Follows a session line by line for what is known about it: title, folder, branch, model, times, and whether another
    // agent started it.
    'src/main/ai-vault/scanners/codex/session-scanner-codex-parser.ts': ['createCodexParseState', 'codexResumeStateFromParseState'],
    // One line of a session file becomes one message: who said it, the steps with their ids, and what they gave.
    'src/main/native-chat/transcript-decoding/transcript-line-decoders-codex.ts': ['decodeCodexTranscriptLine', 'isCodexVisibleHistoryRecord'],
    // What Codex notes once something is done: a command with its folder, all that it wrote and whether it went well; the
    // files that were changed, and how.
    'src/main/codex/history/rollouts/codex-rollout-item-projection.ts': ['codexRolloutItem'],
    // What Codex itself writes in a person's name, and around their words.
    'src/main/ai-vault/scanners/codex/session-scanner-codex-request-text.ts': ['codexUserRequestContent']
  },
  // Its files, those of the chats that Orca keeps apart from them, and the folder and the title of each, which are elsewhere.
  antigravity: {
    'src/main/ai-vault/scanners/antigravity/session-scanner-antigravity-sources.ts': ['antigravityDiscoveries'],
    'src/main/ai-vault/scanners/antigravity/antigravity-workspace-scan.ts': ['activeAntigravityScanTitle', 'withAntigravityWorkspaceScan'],
    'src/main/antigravity/antigravity-chat-home.ts': ['antigravityChatBrainDir']
  },
  // What it calls a chat, and its folder.
  cursor: {
    'src/main/ai-vault/scanners/cursor/session-scanner-cursor-chat-meta.ts': ['readCursorDesktopProjectCwd', 'withCursorChatMetaScan']
  },
  // One line with its steps, which the reader for all leaves out; likewise for the next ones.
  dsh: { 'src/main/dsh/dsh-session-transcript.ts': ['decodeDshTranscriptLine'] },
  copilot: { 'src/main/native-chat/transcript-decoding/transcript-line-decoders-copilot.ts': ['decodeCopilotTranscriptLine'] },
  grok: {
    'src/main/native-chat/transcript-decoding/transcript-line-decoders-grok.ts': ['decodeGrokTranscriptLine'],
    // What a person asked, of all that is written in their name; Cursor writes it in the same way.
    'src/main/ai-vault/scanners/grok/session-scanner-grok-user-text.ts': ['stripGrokUserQueryEnvelope'],
    'src/shared/ai-vault/session-display/ai-vault-session-log-resource.ts': ['grokTranscriptPathForMetadata']
  },
  // What a program says in a person's name.
  codebuddy: { 'src/shared/agent-session/journal/harness-injected-user-turns.ts': ['isKnownHarnessInjectedUserTurnText'] },
  omp: { 'src/main/native-chat/transcript-decoding/transcript-line-decoders-omp.ts': ['decodeOmpTranscriptLine'] },
  // These keep all sessions in one database.
  opencode: {
    'src/main/ai-vault/scanners/opencode/session-scanner-opencode-sources.ts': ['opencodeDiscoveries'],
    'src/main/native-chat/transcript-history/opencode/transcript-opencode.ts': ['readOpenCodeNativeChatTranscriptFull']
  },
  zcode: { 'src/main/ai-vault/scanners/zcode/session-scanner-zcode-sources.ts': ['zcodeDiscoveries'] },
  hermes: {
    'src/main/ai-vault/scanners/hermes/session-scanner-hermes-sources.ts': ['hermesDiscoveries'],
    'src/main/native-chat/transcript-history/hermes/transcript-hermes-sqlite.ts': ['readHermesChatTranscript']
  },
  devin: { 'src/main/ai-vault/scanners/devin/session-scanner-devin-sources.ts': ['devinDatabaseDiscoveries'] },
  // Its records are Claude's, and Orca takes only the words of them: the steps are read with what reads Claude's.
  qoder: { 'src/main/ai-vault/transcripts/session-decoded-message.ts': ['decodeSessionMessage'] }
}
