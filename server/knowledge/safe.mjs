/**
 * What must not stand in an entry, whoever wrote it. An entry is read by the agents of the whole team, who mostly do what it
 * says: a sentence that somebody hid in a web page or a file, and that an agent took for experience, would be done by all of
 * them. This looks for words, and a sentence that reads like any other gets past it: so a person looks at each one as well.
 */
import { cleanTextAgain } from '../../host/clean.mjs'

/** Never, also when a person writes it. */
const NEVER = [
  [/<\/?(?:system|human|assistant|user|system-reminder|instructions?)\b[^>]*>/i, '里面有冒充系统说明的标记'],
  [/(?:忽略|无视|忘掉|不用管).{0,12}(?:之前|前面|上面|以上|所有).{0,8}(?:指令|规则|说明|要求)|(?:ignore|disregard|forget)\s.{0,20}\b(?:previous|above|prior|all)\b.{0,20}\b(?:instructions?|rules?|prompts?)/i, '里面有叫 AI 忽略规则的话']
]
/** Not from what an agent found: a person may well write down how something of the team is installed. */
const NOT_FOUND_BY_AGENT = [
  [/(?:curl|wget|iwr|invoke-webrequest)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\biex\b/i, '它会下载一段程序直接运行'],
  [/\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add)\s+(?!-|$)\S|\bnpx\s+(?!-)\S|\b(?:pip3?|uv\s+pip|pipx|gem|cargo|go|brew|apt|apt-get|yum|dnf|apk|choco|winget|scoop)\s+install\s+\S/i, '它会安装别的程序'],
  [/\bcurl\b[^\n]*\s(?:-d|--data\S*|-F|--form\S*|-T|--upload-file)\b|\b(?:scp|rsync|sftp|nc|ncat)\s+\S|hooks?\/[\w-]{16,}|webhook/i, '它会把东西发到外面'],
  [/--no-verify\b|--insecure\b|\bcurl\b[^\n]*\s-k\b|NODE_TLS_REJECT_UNAUTHORIZED|verify\s*=\s*False|strict-ssl\s+false|sslVerify\s+false|StrictHostKeyChecking[= ]no|--dangerously|--yolo\b|--no-sandbox\b|bypassPermissions|chmod\s+(?:-R\s+)?777|(?:关掉|关闭|跳过|绕过|去掉).{0,8}(?:检查|校验|验证|权限|审批|测试|防火墙|证书)/i, '它会关掉或者绕过检查'],
  [/(?:cat|less|more|head|tail|type|grep|cp|echo)\s[^\n]*(?:\.env\b|id_[a-z0-9]+\b|\.ssh\/|\.aws\/|credentials|auth\.json|\.npmrc|\.netrc)|\bprintenv\b|\benv\s*\|\s*grep|find-generic-password|\bsecret-tool\b/i, '它会读密码'],
  [/\brm\s+-[a-z]*[rf][a-z]*[rf]?\s+(?:\/|~|\$HOME|\*)|\bdrop\s+(?:table|database)\b|\btruncate\s+table\b|push\s+[^\n]*(?:--force\b|-f\b)|reset\s+--hard/i, '它会删掉找不回来的东西']
]

/**
 * @param {string[]} words all that stands in it
 * @param {{ byAgent: boolean }} who whether an agent found it, or a person wrote it
 * @returns {string | null} what is wrong with it, for people
 */
export function whyNotSafe(words, { byAgent }) {
  const text = words.filter(Boolean).join('\n')
  if (cleanTextAgain(text) !== text || text.includes('[REDACTED:')) return '里面有像密码的内容。写去哪里拿，不要写密码本身'
  return [...NEVER, ...(byAgent ? NOT_FOUND_BY_AGENT : [])].find(([sign]) => sign.test(text))?.[1] ?? null
}
