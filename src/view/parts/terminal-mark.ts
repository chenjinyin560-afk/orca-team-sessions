/** Behind the title of a session that is open in a terminal. One in a chat has nothing: nearly all are, and a sign on each would tell nobody anything. */
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { Prompt } from './icons'

export const TerminalMark = ({ rec }: { rec: Rec }) => rec.inTerminal && html`<span class="u-shared" role="img" aria-label="开在命令行里" title="开在命令行里"><${Prompt} /></span>`
