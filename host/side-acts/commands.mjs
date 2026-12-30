/**
 * Which commands of an agent (`/review`) a colleague who may write into a session can give it: those that its owner added, as skills and
 * commands of their own. What changes the owner's login, settings or rights, or takes away what was said, stays theirs, however it is called there.
 */
const THE_OWNERS = new Set([
  'add-dir', 'agents', 'allowed-tools', 'approvals', 'bashes', 'branch', 'bug', 'clear', 'compact', 'config', 'cost', 'doctor', 'effort', 'exit', 'export', 'fast', 'feedback', 'hooks', 'ide', 'install-github-app', 'keybindings', 'login', 'logout',
  'mcp', 'memory', 'migrate-installer', 'model', 'new', 'output-style', 'permissions', 'plugin', 'plugins', 'privacy-settings', 'quit', 'reload-plugins', 'remote-control', 'reset', 'resume', 'rewind', 'sandbox', 'settings', 'status', 'statusline', 'terminal-setup', 'upgrade', 'usage', 'vim'
])
const COMMAND = /^\/([a-z][\w:-]*)(?=\s|$)/i

/** The name of the command that these words begin with; '' where they are none. @param {string} words */
export const commandIn = (words) => COMMAND.exec(words.trim())?.[1] ?? ''

/** @param {string} name */
export const isForOthers = (name) => commandIn(`/${name}`) === name && !THE_OWNERS.has(name.toLowerCase())
