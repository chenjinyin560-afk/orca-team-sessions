/**
 * Instead of files of Orca about what there is not here: sessions that are inside a WSL as seen from Windows (our program
 * runs in there, too), where OpenCode has its databases as one of Orca's chats looks for them, the accounts that Orca has
 * for Claude, whose files are read without Orca's code, and rows of Orca's own chats that are nobody's words.
 */
export const openCodeWslPath = () => null
export const openCodeWslClient = () => Promise.reject(new Error('Nothing is read out of a WSL from here'))
export const existingOpenCodeWslClient = () => undefined
export const mapOpenCodeWslSession = (session) => session
export const configureOpenCodeWslReaders = () => {}
export const discoverOpenCodeTranscriptDatabase = async () => null
export const claudeProfileHistoryDirs = () => []
export const agentSessionCompactionRow = () => ({})
export const structuredAgentSessionStatusBlock = () => ({ type: 'text', text: '' })
export const decodeKnownCustomMessageBlocks = () => []
