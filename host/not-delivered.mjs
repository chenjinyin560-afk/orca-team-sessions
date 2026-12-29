/** Why a message did not get into a session, as whoever wrote it reads it. */

/**
 * `code` says why: `closed` (its owner's Orca can open it), `folder_gone` (that can have it go on elsewhere), `not_in_orca`, `not_in_chat`, `busy` (it cannot take words right now), `working` (see `AT_WORK`), `not_safe` (see `ONLY_ENTER`), `not_claimed`, `lost` (see `LOST`) or `failed`;
 * only with `unsure` the words may be there all the same.
 * The message is for whoever wrote the words: a teammate, or the session's owner, who reads `toOwner`, as they can do
 * something about it in Orca. `detail` stays on this computer.
 */
export class DeliveryError extends Error {
  /** @param {string | { toColleague: string, toOwner: string }} message one for both where the same is true for both */
  constructor(code, message, detail = '') {
    super(message.toColleague ?? message)
    this.code = code
    this.toOwner = message.toOwner ?? message
    this.detail = detail
  }
}

/** Claude waits for its owner to allow a step. */
export const DECISION = {
  toColleague: '这个会话正在等它的主人确认一步操作，确认之后才能送消息',
  toOwner: '这个会话正在等你确认一步操作。先到 Orca 里打开它、确认完，再发这条'
}
/**
 * Claude is at work and asks its owner before it runs something. That question can come up at any moment, and the Enter
 * of a message would answer it. The code is `working`: whoever sent the message can wait until Claude rests.
 */
export const AT_WORK = {
  toColleague: '这个会话的 Claude 正在干活，随时可能停下来等它的主人确认，这时候送话进去，会被当成主人按了“同意”。等它停下来再发',
  toOwner: '这个会话的 Claude 正在干活，随时可能停下来等你确认，这时候从这里送话进去，会被当成你按了“同意”。等它停下来再发，或者直接到它的终端里说'
}
/** Nothing but Enter would send words there, which can take what is chosen in a question of Claude's: see `whyOnlyEnter` in send-key.mjs. */
export const ONLY_ENTER = {
  old: {
    toColleague: '主人的 Claude 版本太旧，话送不进他的终端，没有送。请他更新 Claude，或者在 Orca 里用聊天打开这个会话',
    toOwner: '你的 Claude 版本太旧，话从这里送不进终端，没有送。更新 Claude，或者在 Orca 里用聊天打开这个会话；直接到终端里说也行'
  },
  changed: {
    toColleague: '主人改过 Claude 的快捷键（Ctrl+S 或者 Ctrl+X），话送不进他的终端，没有送。请他改回来，或者在 Orca 里用聊天打开这个会话',
    toOwner: '你改过 Claude 的快捷键（Ctrl+S 或者 Ctrl+X），话从这里送不进终端，没有送。改回来，或者在 Orca 里用聊天打开这个会话；直接到终端里说也行'
  }
}
export const NOT_OPEN = {
  toColleague: '这个会话没有打开，等它的主人在 Orca 里打开以后再发',
  toOwner: '这个会话没有打开，先在 Orca 里打开它再发'
}
/** Claude starts, or shows something else than its input box. */
export const NOT_NOW = {
  toColleague: '这个会话现在收不了消息，稍后再发一次',
  toOwner: '这个会话现在收不了消息：它还在启动，或者屏幕上开着菜单。到 Orca 里看一眼，回到输入框再发'
}
export const WORDS_THERE = {
  toColleague: '这个会话的输入框里有还没发出去的字，等它的主人处理完再发',
  toOwner: '这个会话的输入框里有你还没发出去的字。先到 Orca 里发掉或者删掉，再发这条'
}
/** Its owner has put words away themselves: Claude keeps one such draft, and putting away another one would bring that out. */
export const DRAFT_PUT_AWAY = {
  toColleague: '这个会话的主人收起过一份草稿，还没放回来，现在送会和它搅在一起，所以没有送。等它的主人处理完再发',
  toOwner: '你在这个会话里用 Ctrl+S 收起过一份草稿。先到 Orca 里按 Ctrl+S 放回来，发掉或者删掉，再发这条'
}
/** Its owner may be typing right now. */
export const BEING_TYPED = {
  toColleague: '这个会话的输入框刚刚还在变，它的主人可能正在打字。过一会儿再发',
  toOwner: '这个会话的输入框刚刚还在变，可能你正在打字。打完发掉或者删掉，再发这条'
}
/** The sign that was typed there does not show, or something came after it, so it was not taken back. */
export const BOX_UNCLEAR = {
  toColleague: '没能确认这个会话的输入框空着，话没有送：它的主人可能正在打字，前面开着的也可能不是 Claude。过一会儿再发',
  toOwner: '没能确认这个会话的输入框空着，话没有送。到 Orca 里看一眼那个终端：多出来的“·”是刚才试探留下的，删掉再发；前面开着的不是 Claude 的话，先回到 Claude'
}
export const NOT_TAKEN = '那台电脑上的 Orca 没有接受这条消息，稍后再发一次'
const both = (words) => ({ toColleague: words, toOwner: words })
/** By Orca's own names for why it could not start the agent of a chat, or give it the words (agent-session-failure.ts in its source). @type {Record<string, (agent: string) => { toColleague: string, toOwner: string }>} */
const NOT_STARTED = {
  launchFolderMissing: () => ({
    toColleague: '这个会话的文件夹不在了，可能删掉、改名或者挪走了，主人的 Orca 开不起它，话送不进去。可以接管一份，自己接着做',
    toOwner: '这个会话的文件夹不在了，可能删掉、改名或者挪走了，它在 Orca 里的聊天开不起来。在“团队会话”里点它的“在 Orca 里打开”，会在别的工作区里带着全部对话接着用'
  }),
  // Orca says this as well where the command of the agent is gone (seen on Windows, 1.4.320), so it stands there as Orca's word.
  notSignedIn: (agent) => ({
    toColleague: `主人的 Orca 说 ${agent} 没有登录，开不起来。请主人看一下，弄好以后再发`,
    toOwner: `Orca 说 ${agent} 没有登录，开不起来。到 Orca 里打开这个会话，照那里写的做，再发`
  }),
  cliMissing: (agent) => ({
    toColleague: `主人的电脑上没找到 ${agent} 的程序，会话开不起来。请主人装好它，再发`,
    toOwner: `没找到 ${agent} 的程序，会话开不起来。装好它，或者到 Orca 设置的“智能体”里看它的命令写得对不对，再发`
  }),
  savedConversationMissing: (agent) => ({
    toColleague: `主人的 ${agent} 找不到这个会话的记录了，接不下去。可以接管一份，自己接着做`,
    toOwner: `${agent} 找不到这个会话的记录了，可能已经清掉，接不下去。在“团队会话”里点“接管”，带着这里的对话另开一份`
  }),
  historyInOtherAccount: (agent) => ({
    toColleague: `这个会话的记录在主人的另一个 ${agent} 账号里，现在开不起来。请主人在 Orca 里切回那个账号，再发`,
    toOwner: `这个会话的记录在另一个 ${agent} 账号里，现在开不起来。在 Orca 里切回那个账号，再发`
  }),
  accountSwitchInProgress: (agent) => both(`那台电脑上的 ${agent} 正在换账号。过一会儿再发`),
  conversationOpenInTerminal: (agent) => ({
    toColleague: `主人正在另一个终端里用 ${agent} 开着这个会话，话送不进去。主人关掉那个终端以后，再发`,
    toOwner: `${agent} 正在另一个终端里开着这个会话。先关掉那个终端，再发`
  }),
  modelUnavailable: (agent) => ({
    toColleague: `这个会话选的模型，主人的 ${agent} 现在用不了。请主人给它换一个模型，再发`,
    toOwner: `这个会话选的模型，${agent} 现在用不了。到 Orca 里给它换一个模型，再发`
  }),
  contextFull: (agent) => both(`这个会话太长了，${agent} 装不下更多的话。先在 Orca 里对它说 /compact，再发`),
  cancelled: () => both('这条在 Orca 里被撤掉了')
}
const SAME_AS = { conversationOpenElsewhere: 'conversationOpenInTerminal', claudeBackgroundSessionOwned: 'conversationOpenInTerminal', agentCommandNotRunnable: 'cliMissing', runtimeNotInstalled: 'cliMissing', modelNotSelected: 'modelUnavailable' }
/**
 * Orca took the words, and then could not start the agent, or did not get them to it. Where there is no sentence for the reason,
 * it is said where that stands: Orca's own words for it can have anything in them.
 * @param {string} why Orca's name for the reason @param {string} agent its name
 */
export const notStarted = (why, agent) => {
  const words = Object.hasOwn(NOT_STARTED, SAME_AS[why] ?? why) && NOT_STARTED[SAME_AS[why] ?? why]
  return words ? words(agent) : {
    toColleague: `主人的 Orca 没能把话交给 ${agent}。请主人到 Orca 里打开这个会话，看那里写的原因`,
    toOwner: `Orca 没能把话交给 ${agent}。到 Orca 里打开这个会话，那里写着原因`
  }
}
/** With `unsure`: Orca did not end in time, or does not know itself whether its chat took the words. */
export const NO_ANSWER = '那台电脑上的 Orca 没有及时回应，不确定送到没有'
export const WHICH_CHAT = '没能问出这个会话现在在 Orca 的哪个聊天里，所以没有送，免得送进别的会话。稍后再发一次'
/** Right before the words go in: the chat may be at another session, which nobody shared. */
export const CHAT_MOVED_ON = '正要送的时候，没能确认这个会话还在原来的那个聊天里：可能刚在那里开了新的会话，或者它正在另一个 Orca 里开着。没有送，免得送进别的会话。请主人看一眼它开在哪里，再发'
/** Another program than Orca has it open. @param {string} program for a sentence, see `programOf` in live-session.mjs */
export const openIn = (program) => ({
  toColleague: `这个会话正在${program}里开着，不在 Orca 里，消息送不进去。它的主人在那边关掉它以后，再发`,
  toOwner: `这个会话正在${program}里开着，不在 Orca 里，消息送不进去。先在那边关掉它，再发`
})
/** That happened while Orca was asked which chat has it. */
export const OPENED_OUTSIDE = {
  toColleague: '这个会话刚刚在 Orca 外面打开了，消息没有送进去。它的主人在那边关掉它以后，再发',
  toOwner: '这个会话刚刚在 Orca 外面打开了，消息没有送进去。先在那边关掉它，再发'
}
/** Of another agent than Claude: nothing is typed into its terminal, and a second one is not begun beside it. @param {string} agent its name */
export const inTerminal = (agent) => ({
  toColleague: `这个 ${agent} 会话正开在它主人的一个终端里，话送不进终端里的 ${agent}。等他关掉那个终端再发，它会自己在 Orca 的聊天里接着`,
  toOwner: `这个 ${agent} 会话正开在一个终端里，话送不进终端里的 ${agent}。先关掉那个终端再发，它会自己在 Orca 的聊天里接着`
})
/** The same where Orca has nothing but terminals: on a computer that it reaches over SSH, or in WSL. @param {string} agent its name */
export const onlyTerminals = (agent) => ({
  toColleague: `这个 ${agent} 会话在它主人经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话送不进去。可以接管，自己接着做`,
  toOwner: `这个 ${agent} 会话在经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话从这里送不进去。直接到那个终端里说`
})
/** Why nothing can be typed: there is no terminal to type into, or something else would get it. */
export const NOT_DIRECTLY = {
  toColleague: '这个会话没有直接开在 Orca 的终端里，话送不进去。可以接管，自己接着做',
  toOwner: '这个会话没有直接开在 Orca 的终端里，话送不进去。先关掉它，再到 Orca 的终端里运行 claude --resume 打开，就能发了'
}
/** Orca does not know of it: it is open somewhere else, or in its floating workspace, of which it tells no plugin, or Orca's status scripts are switched off, or its line there was dismissed. */
export const UNKNOWN_TO_ORCA = {
  toColleague: '这个会话在它主人那里开着，但 Orca 没有说它在哪个终端里，话送不进去。可以接管，自己接着做',
  toOwner: '这个会话开着，但 Orca 没有说它在哪个终端里，话送不进去。直接到那个终端里说就行。以后也想从这里说的话，到 Orca 设置的“智能体”里打开“智能体状态钩子”，再把这个会话关掉、重新打开'
}
export const NO_ORCA_COMMAND = {
  toColleague: '那台电脑上没找到 Orca 自带的命令 orca.exe，话送不进去。可以接管，自己接着做',
  toOwner: '没找到 Orca 自带的命令 orca.exe，话送不进去。重新安装 Orca，再发这条'
}
export const SEVERAL = {
  toColleague: '这个会话在它主人的 Orca 里开着不止一处，不知道该送到哪一处。等多余的关掉以后再发',
  toOwner: '这个会话在 Orca 里开着不止一处，不知道该送到哪一处。先关掉多余的再发'
}
/** With `unsure`: the words were pasted, and stand nowhere on the screen, or among words that its owner types; Enter was not pressed. */
export const NOT_SEEN = {
  toColleague: '话贴进去以后，没有在这个会话的输入框里原样看到，所以没有按回车：它的主人可能正好在打字。这句话可能还在他的输入框里，重发之前，先请他看一眼',
  toOwner: '话贴进去以后，没有在这个会话的输入框里原样看到，所以没有按回车：你可能正好在打字。这句话可能还在输入框里，先到 Orca 里看一眼，再决定要不要重发'
}
/** With `unsure`: the words and the key that sends them went to Claude, which is at work or asks something, and they are not in the session yet. */
export const NOT_FOUND = '话已经交给 Claude 了，会话里还没有看到它，不确定送到没有'
/**
 * With `lost`: the same, and Claude rests: they are neither in the session nor in its box, and nothing brings them there any more. A question that came up right when they were typed takes
 * neither words nor that key, and both are gone. Sent once more they go in, and it is looked first whether they are there after all.
 */
export const LOST = {
  toColleague: 'Claude 没有收到这句话，多半是它正好停下来问主人',
  toOwner: 'Claude 没有收到这句话，多半是它正好停下来问你'
}
/** With `unsure`: Enter was pressed twice, and the words still stand in the box. */
export const NOT_SENT_OFF = {
  toColleague: '话贴进了这个会话的输入框，按了回车却没有发出去，还留在里面。重发之前，先请它的主人看一眼',
  toOwner: '话贴进了这个会话的输入框，按了回车却没有发出去，还留在里面。先到 Orca 里看一眼，再决定要不要重发'
}
/** With `unsure`: a question came up right when the words were pasted. Enter was not pressed, and the box under the question cannot be reached. */
export const ASKED_MEANWHILE = {
  toColleague: '正要送的时候，这个会话停下来等它的主人确认一步操作。这句话可能已经在他的输入框里，只是没发出去。重发之前，先请他看一眼',
  toOwner: '正要送的时候，这个会话停下来等你确认一步操作。这句话可能已经在你的输入框里，只是没发出去。先到 Orca 里确认完，看一眼输入框，再决定要不要重发'
}
/** With `unsure`: right before Enter it turned out that the words are not to go in any more, and they could not be taken out of the box. */
export const NOT_TAKEN_OUT = {
  toColleague: '正要送的时候，这句话不该再送了，所以没有按回车；但没能把它从这个会话的输入框里拿出来。请它的主人看一眼，把它删掉',
  toOwner: '正要送的时候，这句话不该再送了，所以没有按回车；但没能把它从输入框里拿出来。到 Orca 里看一眼，把它删掉'
}
/** With `unsure`: Claude was left right then, and the words stand behind the prompt of a shell that did not let go of them. */
export const LEFT_IN_SHELL = {
  toColleague: '正要送的时候，这个会话的终端里前面开着的已经不是 Claude，是命令行。这句话贴在了那里，没有按回车，但没能拿掉。请它的主人先把它删掉：在那里按回车，会被当成命令执行',
  toOwner: '正要送的时候，这个会话的终端里前面开着的已经不是 Claude，是命令行。这句话贴在了那里，没有按回车，但没能拿掉。先到 Orca 里把它删掉：在那里按回车，会被当成命令执行'
}
export const NOT_IN_FRONT = {
  toColleague: '这个会话的终端里，前面开着的不是 Claude，话送不进去。等它的主人回到 Claude 再发',
  toOwner: '这个会话的终端里，前面开着的不是 Claude，话送不进去。到 Orca 里打开那个终端，回到 Claude 再发'
}
