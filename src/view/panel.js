// All of src/view/main.ts and what it needs in one file, made of the source beside it by esbuild 0.28.2 for 0.2.0-beta.50: do not change it here.
// src/unshared.ts
var [HERE, ELSEWHERE] = ["here", "at"];
function unsharedIn(id) {
  const [where, ...rest] = id.split(" ");
  if (where === HERE && rest.length > 0) return { hostId: null, sourceId: rest.join(" ") };
  return where === ELSEWHERE && rest.length > 1 ? { hostId: rest[0], sourceId: rest.slice(1).join(" ") } : null;
}
var isUnshared = (id) => unsharedIn(id) !== null;

// src/view/clock.ts
var LIST_EVERY = 3e3;
var SEARCH_AFTER = 250;
var realClock = {
  now: () => Date.now(),
  later(ms, work) {
    const timer = setTimeout(work, ms);
    return () => clearTimeout(timer);
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};
var isInTime = (clock, work, within2) => Promise.race([work.then(() => true, () => true), clock.wait(within2).then(() => false)]);
function pacer(clock, every) {
  let next = -Infinity;
  return () => {
    const now = clock.now();
    if (next <= now) next = Math.max(now, next + every);
    return next - now;
  };
}
function paced(clock, every, work) {
  const dueIn = pacer(clock, every);
  let waiting = false;
  return () => {
    if (waiting) return;
    const wait = dueIn();
    if (wait <= 0) return work();
    waiting = true;
    clock.later(wait, () => {
      waiting = false;
      work();
    });
  };
}
function atLatest(clock, work) {
  let due = null;
  return (within2) => {
    const at = clock.now() + within2;
    if (due && due.at <= at) return;
    due?.callOff();
    due = {
      at,
      callOff: clock.later(within2, () => {
        due = null;
        work();
      })
    };
  };
}
function onceQuiet(clock, quiet, work) {
  let callOff = () => {
  };
  return {
    ask() {
      callOff();
      callOff = clock.later(quiet, work);
    },
    callOff: () => callOff()
  };
}
function everySecond(clock, work) {
  let callOff = () => {
  };
  const tick = () => {
    callOff = clock.later(1e3, tick);
    work(clock.now());
  };
  tick();
  return () => callOff();
}
function stoppable(clock) {
  let waiting = /* @__PURE__ */ new Set();
  const later = (ms, work) => {
    if (!waiting) return () => {
    };
    const callOff = clock.later(ms, () => {
      waiting?.delete(callOff);
      work();
    });
    waiting.add(callOff);
    return () => {
      waiting?.delete(callOff);
      callOff();
    };
  };
  return {
    now: clock.now,
    later,
    wait: (ms) => new Promise((resolve) => later(ms, resolve)),
    stop() {
      for (const callOff of waiting ?? []) callOff();
      waiting = null;
    }
  };
}

// src/view/computers/acts.ts
var LOOK_EVERY = 5e3;
var OTHER = "other:";
function createComputerActs({ store: { get, set }, asker, clock, isWanted, tell, invite, readComputers }) {
  const change = (part) => set(({ computersMore }) => ({ computersMore: { ...computersMore, ...part } }));
  const now = () => get().computersMore;
  let isLooking = false;
  async function readReachable() {
    change({ reachable: { ...now().reachable, reading: true } });
    const answer = await asker.ask("computers.reachable");
    change({ reachable: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...now().reachable, reading: false, failure: answer } });
  }
  async function look() {
    const kind = now().adding?.kind;
    if (!kind) {
      isLooking = false;
      return;
    }
    if (isWanted()) await Promise.all([readComputers(), kind === "reached" && readReachable()]);
    clock.later(LOOK_EVERY, () => void look());
  }
  function chooseKind(kind) {
    const { adding } = now();
    if (!adding) return;
    change({ adding: { ...adding, kind } });
    if (kind === "orca" && adding.kind !== "orca") void invite();
    if (isLooking) return;
    isLooking = true;
    void look();
  }
  async function saveName() {
    const { naming } = now();
    if (!naming || naming.isSaving) return;
    change({ naming: { ...naming, isSaving: true } });
    const answer = await asker.ask("computers.rename", { hostId: naming.hostId, name: naming.name.trim() });
    change({ naming: answer.ok ? null : { ...naming, isSaving: false } });
    if (!answer.ok) return tell("danger", `没有改成：${answer.text}`);
    await readComputers();
  }
  return {
    /** Opens it, or closes it. */
    addComputer() {
      const { computersMore: { adding }, computers } = get();
      change({ adding: adding ? null : { kind: null, before: computers.value ?? [] }, counts: {} });
    },
    closeAdding: () => change({ adding: null }),
    chooseKind,
    readReachable: () => void readReachable(),
    /** Another string, as the one before was used or has run out. */
    newString: () => void invite(),
    async countSessions({ place: place2, hostId }) {
      const answer = hostId ? await asker.ask("computers.allSessions", { hostId }) : null;
      if (answer?.ok) change({ counts: { ...now().counts, [place2]: answer.value.sessions.length } });
    },
    /** null: it keeps the name it has. */
    nameComputer(naming) {
      change({ naming: naming && { ...naming, isSaving: false } });
    },
    saveName: () => void saveName()
  };
}
function newOnes(all, { computersMore: { adding } }) {
  if (!adding) return [];
  const { kind, before } = adding;
  const asBefore2 = (place2) => before.find((one) => one.place === place2);
  if (kind === "reached") return all.filter(({ place: place2, online }) => online && place2 !== "local" && !asBefore2(place2)?.online);
  return all.filter(({ place: place2, online, joinedAt }) => online && place2.startsWith(OTHER) && (!asBefore2(place2) || asBefore2(place2).joinedAt !== joinedAt));
}

// src/view/countdown.ts
function createCountdown(clock, lasting2, end) {
  const running = /* @__PURE__ */ new Map();
  let isHeld = false;
  function run2(id, left2) {
    const callOff = isHeld ? () => {
    } : clock.later(left2, () => {
      running.delete(id);
      end(id);
    });
    running.set(id, { left: left2, since: clock.now(), callOff });
  }
  return {
    begin: (id) => run2(id, lasting2),
    /** For all of them together: they go on from where they were. */
    hold(on) {
      if (on === isHeld) return;
      isHeld = on;
      for (const [id, { left: left2, since, callOff }] of [...running]) {
        callOff();
        run2(id, on ? left2 - (clock.now() - since) : left2);
      }
    }
  };
}

// host/agents.mjs
var NAMES = new Map(Object.entries({
  claude: "Claude",
  codebuddy: "CodeBuddy",
  qoder: "Qoder",
  codex: "Codex",
  hermes: "Hermes",
  pi: "Pi",
  omp: "OMP",
  "prime-agent": "Prime Agent",
  cursor: "Cursor",
  gemini: "Gemini",
  antigravity: "Antigravity",
  rovo: "Rovo Dev",
  copilot: "GitHub Copilot",
  opencode: "OpenCode",
  opencode2: "OpenCode 2",
  zcode: "ZCode",
  grok: "Grok",
  openclaw: "OpenClaw",
  devin: "Devin",
  droid: "Droid",
  cline: "Cline",
  kimi: "Kimi",
  muse: "Muse",
  jcode: "Jcode",
  kiro: "Kiro",
  dsh: "DeepSeek Harness"
}));
var WITH_KIND = /^([a-z][a-z0-9-]*):(.+)$/;
var agentOf = (kind) => ({ kind, name: NAMES.get(kind) ?? kind });
var CLAUDE = agentOf("claude");
var OTHERS = [...NAMES.keys()].filter((kind) => kind !== CLAUDE.kind);
var isClaude = ({ kind }) => kind === CLAUDE.kind;
var GO_ON_IN_CHATS = /* @__PURE__ */ new Set([CLAUDE.kind, "codex", "antigravity", "copilot", "droid", "dsh", "grok", "hermes", "kimi", "omp", "opencode", "opencode2", "pi"]);
var goesOnInChat = ({ kind }) => GO_ON_IN_CHATS.has(kind);
function sourceOf(sourceId) {
  const [, kind, id] = WITH_KIND.exec(sourceId) ?? [];
  return kind ? { agent: agentOf(kind), id } : { agent: CLAUDE, id: sourceId };
}

// src/agents.ts
var WRITTEN = /* @__PURE__ */ new Set([CLAUDE.kind, "codex"]);
var goesOnAsItIs = (one, other) => one.kind === other.kind && WRITTEN.has(one.kind);

// src/view/logic/states.ts
var shortModel = (model) => model?.replace(/^claude-/, "");
var isOpen = (state) => state !== "closed" && state !== "unknown";
var isRunning = (state) => state === "working" || state === "starting";
var isAtWork = ({ state, doing, preview }) => isRunning(state) && (Boolean(doing) || !preview?.failed || Boolean(preview.retry));
var LAST_SEEN = { starting: "在运行", working: "在运行", waiting: "在等人确认", idle: "开着", closed: "没打开", unknown: "不知道开没开着" };
var lastSeen = (state) => `最后看到时${LAST_SEEN[state]}`;
var takenBy = (name) => `这台电脑上的系统账号现在由 ${name} 使用，你原来的连接已经停了。请换成你自己的系统账号；要用回这个，先请 ${name} 断开`;

// src/view/logic/records.ts
var readAs = ({ id, ownId }) => id ?? ownId ?? null;
var isCalled = ({ id, ownId }, name) => name === id || name === ownId;
var titleOf = ({ title, note: note2 }) => note2 || title;
var keysOf = (recs) => recs.map(({ key }) => key);
var keyOfOwn = (ownerId, id, onlyOn = null) => `${ownerId}/${id}${onlyOn === null ? "" : `${ON}${onlyOn}`}`;
var ON = " @";
var sharedKeyOf = (key) => key.split(ON)[0];
var sessionIdOf = ({ key, ownerId }) => sourceOf(sharedKeyOf(key).slice(ownerId.length + 1)).id;
var ownOf = ({ mine, hostId, sourceId }) => mine && hostId && sourceId ? { hostId, id: sourceId } : null;
function keyOf(session) {
  const own = ownOf(session);
  return own ? keyOfOwn(session.ownerId, own.id) : session.id;
}
function fromServer(session) {
  const { id, thread, ownId, agent, title, note: note2, shelf, owner, ownerId, mine, project: project2, branch, state, lastState, disconnected = false, updatedAt, visibility, role, earlier, canOpen, canEdit, grants, preview, doing, mode, messages: messages2, model, composer, here, needsPlace } = session;
  return {
    key: keyOf(session),
    id,
    thread,
    ...ownId && { ownId },
    own: ownOf(session),
    agent,
    title,
    note: note2 || null,
    shelf: shelf ?? null,
    owner,
    ownerId,
    mine,
    project: project2,
    branch,
    state,
    inTerminal: isOpen(state) && !session.inChat,
    lastState,
    disconnected,
    updatedAt,
    visibility,
    role,
    earlier,
    grants,
    canOpen,
    canEdit,
    preview,
    doing,
    mode: mode ?? null,
    messages: messages2,
    model,
    composer,
    here,
    needsPlace
  };
}
function fromOwn(session, me) {
  const { id, hostId, agent, title, state, lastState, disconnected = false, updatedAt, project: project2 = "", branch = "", sharedId, stored, visibility, role, earlier, grants, preview, doing, messages: messages2, model, composer, workspaceId, workspace, space, here, byBot = false, byProgram, inChat, ownId, isAt, waitsFrom, hasTwin = false, noWay, was, isBranch } = session;
  const step = doing ?? (state === "waiting" ? void 0 : null);
  return {
    key: keyOfOwn(me.id, id, session.onlyOn),
    id: sharedId,
    stored,
    ownId,
    own: hostId ? { hostId, id } : null,
    agent,
    title,
    owner: me.name,
    ownerId: me.id,
    mine: true,
    project: project2,
    branch,
    state,
    inTerminal: isOpen(state) ? session.inChat === void 0 ? void 0 : !session.inChat : false,
    lastState,
    disconnected,
    updatedAt,
    visibility,
    role,
    earlier,
    grants,
    canOpen: Boolean(sharedId ?? ownId),
    canEdit: Boolean(sharedId),
    preview,
    doing: step,
    messages: messages2,
    model,
    composer,
    workspaceId,
    workspace,
    space,
    here,
    byBot,
    byProgram,
    inChat: inChat ?? null,
    isAt,
    waitsFrom,
    hasTwin,
    noWay,
    was,
    isBranch
  };
}
function fromDetails(before, details) {
  const { grants = [], decision } = details;
  return { ...fromServer(details), key: before.key, own: before.own, grants, decision };
}
var offServer = (rec) => ({ ...rec, id: null, visibility: "private", earlier: void 0, canOpen: rec.ownId !== void 0, canEdit: false, grants: [], decision: void 0 });
function withoutServer(records, key) {
  const { [key]: rec, ...others } = records;
  return rec?.own ? { ...others, [key]: offServer(rec) } : others;
}
function withRecords(records, read) {
  const next = { ...records };
  for (const rec of read) {
    const before = next[rec.key];
    const said = Object.fromEntries(Object.entries(rec).filter(([, value]) => value !== void 0 && value !== ""));
    next[rec.key] = before ? { ...before, ...said, id: rec.id, stored: rec.stored, lastState: rec.lastState, own: rec.own ?? before.own } : rec;
  }
  return pointingToNow(next, read);
}
function pointingToNow(records, read) {
  const nowOf2 = new Map(read.flatMap((rec) => rec.id && rec.own ? [[rec.id, rec]] : []));
  for (const rec of Object.values(records)) {
    const now = rec.id ? nowOf2.get(rec.id) : void 0;
    if (!now || !rec.own || rec.own.id === now.own.id) continue;
    records[rec.key] = { ...rec, goesOnAs: now.key };
    if (records[now.key].goesOnAs) records[now.key] = { ...records[now.key], goesOnAs: void 0 };
  }
  return records;
}
var isOnlyListed = ({ id, own }) => !id && !own;
var isOnlyRead = ({ canEdit }) => !canEdit;
var isToldByOrca = (rec) => isOnlyListed(rec) || !isClaude(rec.agent);
var isShared = ({ id, visibility }) => Boolean(id) && visibility !== "private";

// src/view/logic/share-form.ts
var ROLES = {
  view: { label: "只能看，也能接管", short: "只能看", about: "接管是带走对话，用他自己的 AI 继续，不会动到你的电脑" },
  edit: { label: "还能往里发话", short: "能发话", about: "他的话直接进这个会话，和你自己输入的一样；会话关着时，会在你的电脑上先打开它。他也能看这个会话文件夹里的文件（放密钥的除外）。他也能让它停下、换模型，打开它给出的本地预览（localhost 的地址）。一直有效，直到你改掉" }
};
var OPEN_IN_CHAT = "他的话直接进这个会话，和你自己输入的一样；这种 AI 的旧会话 Orca 开不成聊天，要你自己在 Orca 的聊天里开着它时才送得进去。他也能看这个会话文件夹里的文件（放密钥的除外）。他也能让它停下、换模型，打开它给出的本地预览（localhost 的地址）。一直有效，直到你改掉";
var rolesFor = (agent) => goesOnInChat(agent) ? ROLES : { ...ROLES, edit: { ...ROLES.edit, about: OPEN_IN_CHAT } };
var SEEN_BY = { private: "只有我", people: "指定同事", team: "全团队" };
var NOT_GIVEN = "不给看";
function sharingOf(jobs, { hostId, sessionId }) {
  return jobs.filter((job) => job.work.kind === "share").findLast(({ work }) => work.hostId === hostId && work.sessionId === sessionId);
}
function opened({ sharedId, access }, job) {
  const isOpen3 = job !== void 0 && !sharedId && job.state !== "done";
  return { seen: access, edits: isOpen3 ? asEdits(job.work.access) : {}, isStopping: false };
}
var asEdits = ({ visibility, role, grants, isRead }) => ({ visibility: visibility === "team" ? "team" : "people", role, grants: Object.fromEntries(grants.map((grant) => [grant.userId, grant.role])), ...isRead !== void 0 && { isRead } });
function edited(form, { grants, ...rest }) {
  return { ...form, edits: { ...form.edits, ...rest, ...grants && { grants: { ...form.edits.grants, ...grants } } } };
}
var roleIn = ({ grants }, userId) => grants.find((grant) => grant.userId === userId)?.role ?? null;
function accessIn({ edits }, now) {
  const given = edits.grants ?? {};
  const others = now.grants.filter(({ userId }) => !(userId in given));
  const mine = Object.entries(given).flatMap(([userId, role]) => role ? [{ userId, role }] : []);
  return { visibility: edits.visibility ?? now.visibility, role: edits.role ?? now.role, grants: [...others, ...mine], ...edits.isRead !== void 0 && { isRead: edits.isRead } };
}
function asSent({ isRead, ...access }) {
  if (access.visibility !== "team") return access;
  const writers = access.grants.filter(({ role }) => role === "edit").map(({ userId }) => userId);
  return { ...access, ...writers.length > 0 && { writers }, ...isRead !== void 0 && { isRead } };
}
function formShown(form, target, people, me, job, saving = false) {
  const access = accessIn(form, target.access);
  const colleagues = people.filter(({ id }) => id !== me).map(({ id, name }) => ({ id, name, role: roleIn(access, id) }));
  const isShared2 = target.access.visibility !== "private";
  const isUploading = job?.state === "running";
  const why = whyNot(access, colleagues);
  return {
    title: isShared2 ? "共享设置" : "共享这个会话",
    access,
    colleagues,
    why,
    stillWrite: stillWriting(access, colleagues),
    button: { text: isUploading ? "正在共享…" : saving ? "正在保存…" : isShared2 ? "保存" : "共享", disabled: isUploading || saving || why !== "" },
    uploading: isUploading ? "正在共享。可以先去做别的，好了会告诉你。" : "",
    problem: job?.state === "failed" ? job.failure?.text ?? "" : "",
    canStop: isShared2 && !saving,
    canForget: !isShared2 && isStored(target) && !isUploading
  };
}
var isStored = ({ access, sharedId, stored }) => stored !== void 0 || sharedId !== null && access.visibility === "private";
var stillWriting = ({ visibility, role }, colleagues) => visibility === "team" && role === "view" ? colleagues.filter((one) => one.role === "edit") : [];
function whyNot({ visibility }, colleagues) {
  if (visibility === "private") return "还没选给谁看。";
  if (visibility === "team") return "";
  if (colleagues.length === 0) return "团队里还没有别的同事。";
  return colleagues.some(({ role }) => role) ? "" : "还没选给哪位同事看。";
}
function beforeSaving(form, { access: now }, people) {
  const { seen, edits } = form;
  const nameOf6 = (userId) => people.find(({ id }) => id === userId)?.name ?? "一位同事";
  const wordFor2 = (role) => role ? ROLES[role].label : NOT_GIVEN;
  const lines = [];
  const note2 = (what, mine, [before, theirs], word) => {
    if (mine !== void 0 && theirs !== before && theirs !== mine) lines.push(`${what}在别处改成了“${word(theirs)}”，你这里选的是“${word(mine)}”。`);
  };
  note2("“给谁看”", edits.visibility, [seen.visibility, now.visibility], (value) => SEEN_BY[value]);
  note2("全团队能做什么，", edits.role, [seen.role, now.role], wordFor2);
  for (const [userId, mine] of Object.entries(edits.grants ?? {})) note2(`${nameOf6(userId)} 能做什么，`, mine, [roleIn(seen, userId), roleIn(now, userId)], wordFor2);
  return { form: { ...form, seen: now }, changedElsewhere: lines };
}
function requestOf(form, { title, sharedId, hostId, sessionId, access: now }) {
  const access = asSent(accessIn(form, now));
  if (sharedId) return { kind: "setAccess", id: sharedId, access };
  return { kind: "share", title, hostId, sessionId, access };
}
var shareTold = (title, { id }) => id ? { told: `已共享「${title}」。`, caution: "" } : { told: "", caution: `「${title}」还没有共享。还要共享的话，再点一次“共享”。` };
var askedToStop = (form) => ({ ...form, isStopping: true });
var keptShared = (form) => ({ ...form, isStopping: false });
var FORGET = "从服务器删掉";
function stoppingShown(form, target) {
  if (!form.isStopping) return null;
  const stays = "同事已经接管走的，收不回来。里面要是有密码，请把密码改掉。";
  if (isStored(target)) return { name: FORGET, text: "服务器上的这一份马上删掉。它现在只有你自己看得到。你电脑上的会话不受影响。", stays };
  return { name: "停止共享", text: "停止共享会从团队服务器删掉这个会话，你电脑上的不受影响。", stays };
}
function stopRequest(target) {
  const id = target.sharedId ?? target.stored;
  return isStored(target) ? { kind: "remove", id, ifPrivate: true } : { kind: "setAccess", id, access: { ...target.access, visibility: "private", grants: [] } };
}
var stopped = (target) => isStored(target) ? `已从服务器删掉「${target.title}」。你电脑上的不受影响。` : `已停止共享「${target.title}」，同事不能再看了。服务器上的那份已经删掉。`;

// host/not-delivered.mjs
var both = (words) => ({ toColleague: words, toOwner: words });
var NOT_STARTED = {
  launchFolderMissing: () => ({
    toColleague: "这个会话的文件夹不在了，或者从主人的 Orca 里去掉了，主人的 Orca 开不起它，话送不进去。可以接管一份，自己接着做",
    toOwner: "这个会话的文件夹不在了，或者从 Orca 里去掉了，它在 Orca 里的聊天开不起来。在“团队会话”里点它的“在 Orca 里打开”，会带着全部对话接着用"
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
  cancelled: () => both("这条在 Orca 里被撤掉了")
};
var SAME_AS = { conversationOpenElsewhere: "conversationOpenInTerminal", claudeBackgroundSessionOwned: "conversationOpenInTerminal", agentCommandNotRunnable: "cliMissing", runtimeNotInstalled: "cliMissing", modelNotSelected: "modelUnavailable" };
var notStarted = (why, agent) => {
  const words = Object.hasOwn(NOT_STARTED, SAME_AS[why] ?? why) && NOT_STARTED[SAME_AS[why] ?? why];
  return words ? words(agent) : {
    toColleague: `主人的 Orca 没能把话交给 ${agent}。请主人到 Orca 里打开这个会话，看那里写的原因`,
    toOwner: `Orca 没能把话交给 ${agent}。到 Orca 里打开这个会话，那里写着原因`
  };
};
var UNKNOWN_TO_ORCA = {
  toColleague: "这个会话在它主人那里开着，但 Orca 没有说它在哪个终端里，话送不进去。可以接管，自己接着做",
  toOwner: "这个会话开着，但 Orca 没有说它在哪个终端里，话送不进去。直接到那个终端里说就行。以后也想从这里说的话，到 Orca 设置的“智能体”里打开“智能体状态钩子”，再把这个会话关掉、重新打开"
};
var SEVERAL = {
  toColleague: "这个会话在它主人的 Orca 里开着不止一处，不知道该送到哪一处。等多余的关掉以后再发",
  toOwner: "这个会话在 Orca 里开着不止一处，不知道该送到哪一处。先关掉多余的再发"
};

// src/view/logic/queue.ts
var NO_QUEUE = { value: null, folded: null, doing: {}, editing: null };
var ROOMY = 480;
var PAUSED = { stopped: "有人停止了智能体", failed: "上一轮出错了", restarted: "Orca 重新打开过" };
var entriesOf = (queue) => queue && "entries" in queue ? queue.entries : [];
var waitsForOwner = (queue) => queue?.kind === "listed" && Boolean(queue.waitsForOwner);
var isInChat = (queue) => queue?.kind === "listed" && !queue.outside;
var isTold = (queue) => isInChat(queue) && !queue.away;
var goesOn = ({ stuck }) => !stuck;
var isFolded = ({ folded, value }, width) => folded ?? (width > 0 && width < ROOMY && entriesOf(value).every(goesOn));
var goesToQueue = (queue, state) => isTold(queue) && (isRunning(state) || state === "waiting" || waitsForOwner(queue) || entriesOf(queue).some((entry) => entry.place === "queue" && goesOn(entry)));
function shownEntries(queue, going, me, state) {
  const isOnItsWay = ({ by, place: place2 }) => by?.id === me.id && !["queue", "stopped"].includes(place2);
  if (!goesToQueue(queue, state)) return entriesOf(queue).filter((entry) => !isOnItsWay(entry));
  const known = entriesOf(queue).filter(isOnItsWay).map(({ text }) => text);
  const ids = entriesOf(queue).map(({ sentAs }) => sentAs);
  const unheard = going.filter(({ messageId, text }) => !ids.includes(messageId) && !known.includes(text.trim()));
  return [...entriesOf(queue), ...unheard.map(({ messageId, text, at }) => ({ id: messageId, place: "way", by: me, text, at, may: [] }))];
}
function headOf(queue, count, folded) {
  const paused = queue.kind === "listed" && queue.paused ? `已暂停：${PAUSED[queue.paused]}` : "";
  const isOver = count > 0 && entriesOf(queue).filter((entry) => !goesOn(entry)).length === count;
  if (isOver) return { title: folded ? `${count} 条没送进去` : "没送进去的消息", paused };
  return { title: folded || count === 0 ? `${count} 条排队中` : "排队的消息", paused };
}
function whyAllWait(queue, { owner, mine, state }) {
  const whose3 = mine ? "你" : ` ${owner} `;
  const decides = `智能体在等${whose3}批准或者回答，处理完之前谁的话都送不进去`;
  if (queue.kind === "terminal") return state === "waiting" ? decides : isRunning(state) ? "智能体在终端里干活，停下来以后按顺序送进去" : "";
  if (queue.kind !== "listed") return "";
  if (queue.outside) return `这个会话现在开在聊天外面（比如终端里）。这些是以前排在聊天里的，${mine ? "你" : `${owner} `}回到那个聊天以前不会送`;
  if (queue.away) return `${mine ? "你" : `${owner} `}的 Orca 现在没连上，这是最后看到的样子。连上以后才能动`;
  if (state === "waiting") return decides;
  if (queue.paused && !queue.mayResume) return `要${whose3}点“继续”，才会接着送`;
  return "";
}
var inTerminal = (queue, { owner, mine, state }) => queue.kind === "terminal" && !mine && isRunning(state) ? `${owner} 自己在终端里排着的，这里看不到。` : "";
function noteOf(entry, { owner, mine, agent = "AI" }) {
  const muted = (text) => ({ text, tone: "muted" });
  if (entry.stuck) {
    const { toOwner, toColleague } = notStarted(entry.whyStuck ?? "", agent);
    const why = entry.whyStuck ? `：${mine ? toOwner : toColleague.replaceAll("主人", () => ` ${owner} `)}` : "";
    return { text: `${entry.stuck === "returned" ? "没送进去" : "发送失败"}，不会自己再送${why}`, tone: "danger" };
  }
  if (entry.editedBy) return muted(`${entry.editedBy} 正在改这条，改完之前，它和后面的都先等着`);
  if (entry.place === "opening") return muted(`会话没开着，${mine ? "你" : `${owner} `}的 Orca 正在打开它，开好就送`);
  if (entry.place === "way" || entry.place === "in") return muted("正在送过去…");
  if (entry.passed) return { text: entry.passed.how === "now" ? `${entry.passed.by} 让这条先走，智能体一能收就送` : `${entry.passed.by} 把这条移到了前面`, tone: "warn" };
  return null;
}
var authorOf = ({ by, from: from2 }, me) => by ? by.id === me ? "我" : by.name : from2 === "automation" ? "自动化" : "别的智能体";
var wordsOf = ({ text }, { owner, mine }) => text ?? `${mine ? "你" : `${owner} `}在 Orca 里写的，送进去以后才看得到内容`;
var wentFirstWords = ({ by, of }) => `${by} 让${of ? ` ${of} 的那条` : "自己的一条"}先走了`;
var NOW_HINT = "马上送进去，不等前面排着的。智能体手上这一步会停下，先看这句，再接着做；它这会儿收不了的，就排到最前面";
var nowWords = (state) => isRunning(state) || state === "waiting" ? { label: "立即发送", hint: NOW_HINT } : { label: "发送", hint: "立即发送此消息" };
function placeWords(queue, me, draft, state) {
  if (!isTold(queue)) return "";
  const waiting = entriesOf(queue).filter(goesOn);
  if (draft.trim() === "") {
    const mine = waiting.flatMap(({ by }, at) => by?.id === me ? [at + 1] : []);
    return mine.length === 0 ? "" : mine.length === 1 ? `你的话排在第 ${mine[0]} 个。` : `你有 ${mine.length} 条在排，最前面的排在第 ${mine[0]} 个。`;
  }
  return isRunning(state) || state === "waiting" || waiting.length > 0 || waitsForOwner(queue) ? `发出去会排在第 ${waiting.length + 1} 个。` : "";
}
var firstToGo = (queue) => isTold(queue) ? entriesOf(queue).find(({ may }) => may.includes("now"))?.id ?? null : null;
var sendsNowOn = ({ key, ctrlKey, metaKey, shiftKey, isComposing }) => key === "Enter" && shiftKey && (ctrlKey || metaKey) && !isComposing;
function besides(entries, id, where) {
  const kind = entries.find((one) => one.id === id)?.place;
  const movable = entries.filter(({ place: place2 }) => place2 === kind && ["queue", "stopped"].includes(place2));
  const at = movable.findIndex((one) => one.id === id);
  const to = typeof where === "object" ? movable.findIndex((one) => one.id === where.on) : at + (where === "up" ? -1 : 1);
  const neighbour = movable[to];
  if (at === -1 || !neighbour || to === at) return null;
  return to < at ? { before: neighbour.id } : { after: neighbour.id };
}
var isStillThere = (queue, { id }) => queue?.kind !== "listed" || entriesOf(queue).some((entry) => entry.id === id);
var LOST_EDIT = {
  gone: "此消息已发送或移除，你编辑的内容已放入聊天输入框",
  changed: "你编辑时此消息已更改，你编辑的内容已放入聊天输入框"
};

// src/place-ids.ts
var NEW = "new:";
var isNewPlace = (workspaceId) => workspaceId.startsWith(NEW);

// src/view/logic/agent-picker.ts
var BY_ITSELF = "默认";
var setupWords = ({ model, effort }) => model ? [model.name, ...effort ? [effort.name] : []] : [];
function fitting({ model, effort }, models) {
  if (!model) return {};
  if (!models) return { model, ...effort && { effort } };
  const found2 = models.find(({ id }) => id === model.id);
  if (!found2) return {};
  const level = found2.efforts.find(({ id }) => id === effort?.id);
  return { model: { id: found2.id, name: found2.name }, ...level && { effort: level } };
}
function found(query, agents, modelsOf) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const has2 = (...names) => words.every((word) => names.some((name) => name.toLowerCase().includes(word)));
  return agents.flatMap((agent) => [
    ...has2(agent.name, agent.kind) ? [{ agent, model: null }] : [],
    ...(modelsOf(agent.kind) ?? []).filter((model) => has2(agent.name, agent.kind, model.name, model.id)).map((model) => ({ agent, model }))
  ]);
}

// src/view/logic/waits-for-all.ts
var WAITS_FOR_ALL = "更早的对话还在传，传完自己接着接管…";

// src/view/logic/take-over-form.ts
var TAKE_OVER = "接管";
var takeOverHint = ({ mine, owner }) => mine ? "另开一份，带着整段对话接着往下做；原来的会话不动" : `在你的电脑上另开一份，带着整段对话接着往下做；${owner} 那边的会话不动`;
function takingOverOf(jobs, { id }) {
  return jobs.filter((job) => job.work.kind === "takeOver").findLast(({ work }) => work.id === id);
}
var NO_COPY = { way: "chat", agent: null, setups: {} };
var opened2 = () => ({ workspaceId: null, agent: null, way: null, setups: {} });
var isFilled = ({ workspaceId, agent, way, setups }) => [workspaceId, agent, way].some((one) => one !== null) || Object.keys(setups).length > 0;
function withinReach({ id }, choices) {
  const own = unsharedIn(id);
  if (!own) return choices;
  const there = choices.filter(({ here, hostId }) => here || own.hostId !== null && hostId === own.hostId);
  return own.hostId === null ? there.map((one) => ({ ...one, ready: one.ready || one.reads === true })) : there;
}
var lastTry = ({ job }) => job && job.state !== "done" ? job.work : null;
function workspaceIn(form, session, known) {
  const { project: project2, branch } = session;
  const choices = withinReach(session, known.choices);
  const wanted = form.workspaceId ?? lastTry(known)?.workspaceId;
  const found2 = wanted && choices.find(({ id }) => id === wanted);
  if (found2 || wanted && !isNewPlace(wanted)) return found2 || void 0;
  const fits = choices.filter((one) => one.ready && one.project === project2);
  return fits.find((one) => one.branch === branch) ?? fits[0];
}
function offered({ agent }, { agents, agentsFailure }) {
  if (!agents) return agentsFailure === void 0 ? [] : [agent];
  const isOwn = ({ kind }) => kind === agent.kind;
  return [...agents.filter(isOwn), ...agents.filter((one) => !isOwn(one))];
}
function agentIn(form, session, known) {
  const there = offered(session, known);
  const at = (wants) => there.find(({ kind }) => kind === wants);
  return at(form.agent ?? lastTry(known)?.agent?.kind) ?? at(session.agent.kind) ?? at(known.last.agent) ?? known.agents?.find(({ isDefault }) => isDefault) ?? there[0];
}
function setupIn(form, agent, known) {
  const tried = lastTry(known);
  return fitting(form.setups[agent] ?? (tried?.agent?.kind === agent ? tried.setup : void 0) ?? known.last.setups[agent] ?? {}, known.modelsOf(agent));
}
var wantedWay = (form, known) => form.way ?? lastTry(known)?.way ?? known.last.way;
var wayIn = (form, { noChat }, known) => noChat ? "terminal" : wantedWay(form, known);
var takesSetup = (session, agent, way) => !goesOnAsItIs(session.agent, agent) || way === "chat";
var placeOf = ({ project: project2, name, branch, computer, isNew }) => `${project2} / ${name}${branch && branch !== name ? `（${branch}）` : ""} · ${computer}${isNew ? "，还没加到 Orca，接管时会加上" : ""}`;
function takeOverShown(form, session, known) {
  const { project: project2, branch } = session;
  const { connected, job } = known;
  const choices = withinReach(session, known.choices);
  const place2 = workspaceIn(form, session, known);
  const usable = place2?.ready ? place2 : void 0;
  const ready = choices.filter((one) => one.ready);
  const hasProject = ready.some((one) => one.project === project2);
  const isStuck = !usable && (form.workspaceId !== null || job?.state === "failed");
  const agent = usable && agentIn(form, session, known);
  const failed = job?.state === "failed" && job.work.workspaceId === place2?.id ? job : void 0;
  const mayBeTooOld = usable?.outdated && agent && !(isClaude(session.agent) && isClaude(agent));
  return {
    title: `${TAKE_OVER}：${session.title}`,
    about: aboutTakingOver(session),
    connect: ready.length === 0 && !connected ? "要接管，得先连接这台电脑：新会话是开在你自己的电脑上的。" : "",
    nothing: ready.length === 0 && connected ? `没有能用的工作区，也没找到 ${project2} 在这台电脑上的文件夹，所以没法替你加到 Orca。代码在的话，在 Orca 里打开它再回来；如果项目在别的电脑上，到“设置和成员 → 我的电脑”里连接那台电脑。` : "",
    places: { options: choices.map((one) => ({ id: one.id, label: `${placeOf(one)}${one.ready ? "" : "，没连接"}`, disabled: !one.ready })), chosen: place2?.id ?? null },
    placeholder: `你没有打开 ${project2}，选一个工作区`,
    advice: ready.length > 0 && !hasProject ? `没找到 ${project2} 在这台电脑上的文件夹，所以没法替你加到 Orca。选别的项目也能继续，但那里的代码和对话对不上。` : "",
    notes: [
      isStuck ? "选的工作区现在用不了：它所在的电脑没连接，或者已经关掉了。换一个，或者连接以后再来。" : "",
      usable && usable.project !== project2 ? `这个工作区是 ${usable.project}，会话原来在 ${project2}。` : "",
      usable?.project === project2 && branch && usable.branch && usable.branch !== branch ? `会话原来在分支 ${branch}，这个工作区在 ${usable.branch}。` : "",
      mayBeTooOld ? `${usable.computer}上的程序是旧版，可能只会把 Claude 的会话交给 Claude，别的会把对话记录截短。先到“设置和成员 → 我的电脑”里点它旁边的“更新”。` : ""
    ].filter(Boolean),
    recheck: !hasProject,
    agents: usable ? agentsShown(usable, agent, session, form, known) : null,
    way: usable && agent ? wayShown(usable, agent, form, known) : null,
    brings: !agent ? "" : goesOnAsItIs(session.agent, agent) ? "对话原样带过去，接着往下聊。" : `${agent.name} 会新开一个会话，从对话记录接着做：先读最近的，要查以前的自己往回翻。`,
    lacks: usable && agent ? lacksWords(session, usable, agent, known) : "",
    problem: failed?.failure?.text ?? "",
    prompt: failed?.result?.handedOff?.prompt ?? "",
    button: buttonFor(agent, job)
  };
}
function aboutTakingOver({ id, owner, mine }) {
  const whose3 = mine ? "另开一份，带着整段对话，让你选的 AI 工具从停下的地方接着做。原来的会话不动。" : `在你的电脑上另开一份，带着整段对话，用你自己的 AI 和账号从停下的地方接着做。${owner} 那边的会话不动。`;
  const own = unsharedIn(id);
  const only2 = !own ? "" : own.hostId === null ? "这个会话没有共享，只能放到这台电脑的工作区里，内容不经过团队服务器。" : "这个会话没有共享，只能放到这台电脑，或者它自己那台电脑的工作区里。放到这台，内容经过团队服务器转一下，不保存。";
  return `${whose3}${only2}只带对话，不带代码：没推送的改动、项目里的 .env 要另外拿。`;
}
function lacksWords(session, place2, agent, { leftBehind }) {
  if (leftBehind === void 0) return "";
  if (leftBehind === null) return "图片带不过去，特别长的内容可能只有开头。";
  const { pictures, cut, hasEarlier } = leftBehind;
  const asItIs = goesOnAsItIs(session.agent, agent);
  const lacks = [
    pictures > 0 && (asItIs || !isOnItsComputer(session, place2)) && `${pictures} 张图片`,
    cut > 0 && `${cut} 处太长的内容，只有开头`,
    hasEarlier && asItIs && "压缩以前的对话，只有摘要"
  ].filter(Boolean);
  return lacks.length > 0 ? `带不过去的：${lacks.join("；")}。` : "";
}
function isOnItsComputer({ id, mine, hostId }, place2) {
  const own = unsharedIn(id);
  if (own) return own.hostId === null ? place2.here === true : own.hostId === place2.hostId;
  return mine && hostId !== void 0 && hostId === place2.hostId;
}
function agentsShown({ computer }, chosen, session, form, known) {
  const { agents, agentsFailure } = known;
  const options = offered(session, known).map(({ kind, name }) => ({ kind, name, isOwn: kind === session.agent.kind }));
  const isFixed = chosen && !takesSetup(session, chosen, wayIn(form, chosen, known));
  const note2 = agentsFailure !== void 0 ? `没问到${computer}上装了哪些 AI 工具：${agentsFailure}。先只能用这个会话原来的 ${session.agent.name}。` : agents?.length === 0 ? `${computer}上没有能用的 AI 工具：没有装，或者在 Orca 的设置里关掉了。装好再来，或者换一个工作区。` : "";
  return {
    options,
    chosen: chosen ? { kind: chosen.kind, name: chosen.name } : null,
    setup: chosen ? setupIn(form, chosen.kind, known) : {},
    isReading: !agents && agentsFailure === void 0,
    note: note2,
    fixed: isFixed ? `开在终端里时，用的是 ${chosen.name} 默认的模型。想自己选，打开方式换成“聊天”。` : ""
  };
}
function wayShown({ computer }, agent, form, known) {
  const { noChat, name } = agent;
  const note2 = noChat === "place" ? `${computer}在 SSH 或 WSL 上，在那里只能开终端。` : noChat ? `Orca 里没有 ${name} 的聊天，会开在终端里。` : "";
  return { chosen: wayIn(form, agent, known), chat: !noChat, note: note2 };
}
function buttonFor(agent, job) {
  if (job?.state === "running" && job.waits) return { text: WAITS_FOR_ALL, disabled: true };
  if (job?.state === "running") return { text: job.work.agent ? `正在接管，用 ${job.work.agent.name}…` : "正在接管…", disabled: true };
  return { text: agent ? `接管，用 ${agent.name} 接着做` : "接管", disabled: !agent };
}
function toTakeOver(form, session, known) {
  const place2 = workspaceIn(form, session, known);
  const agent = place2?.ready && agentIn(form, session, known);
  if (!agent) return null;
  const { kind, name } = agent;
  const [way, setup] = [wayIn(form, agent, known), setupIn(form, kind, known)];
  return { kind: "takeOver", title: session.title, id: session.id, workspaceId: place2.id, agent: { kind, name }, way, ...setup.model && takesSetup(session, agent, way) && { setup } };
}
function lastCopyOf(form, session, known) {
  const agent = agentIn(form, session, known);
  if (!agent) return known.last;
  return { way: wantedWay(form, known), agent: agent.kind, setups: { ...known.last.setups, [agent.kind]: setupIn(form, agent.kind, known) } };
}
var IN = { chat: "在聊天里", terminal: "在终端里" };
function takenOverTold({ title }, choices, { work, result }) {
  const place2 = choices.find(({ id }) => id === work.workspaceId);
  const taken = `「${title}」已经接管到${place2 ? ` ${place2.project} / ${place2.name}` : "你选的工作区"}，`;
  const { opened: opened4, said, warnings = [], handedOff } = result ?? {};
  const differs = [said, ...warnings].filter(Boolean).map((one) => `${one}。`).join("");
  const { agent, began, prompt } = handedOff ?? {};
  const where = opened4 ? IN[opened4] : "在那里";
  if (!agent) return { told: `${taken}${where}用 ${work.agent?.name ?? "Claude"} 打开了。`, caution: differs };
  if (began === "yes") return { told: `${taken}${agent.name} 正${where}接着做。`, caution: differs };
  if (opened4 === null) return { told: `${taken}但 Orca 没有说清楚 ${agent.name} 开了没有。`, caution: `先到那个工作区里看一眼：开着的话，它要是没收到提示，就点“复制提示”，粘进去；没有的话再接管一次。${differs}`, prompt };
  if (opened4 === "chat") return { told: `${taken}${agent.name} 的聊天也打开了，但不确定它收到提示没有。`, caution: `看一眼那个聊天：里面没有提示，就点“复制提示”，粘进去再发。${differs}`, prompt };
  return {
    told: `${taken}${agent.name} 的终端也打开了，但没看到它开始干活，可能没收到提示。`,
    caution: `看一眼那个终端：它在问你什么，就先回答；${agent.name} 的输入框空着，就点“复制提示”，粘进去再回车。只剩一行命令行，就是 ${agent.name} 已经退出了，别往那里粘。${differs}`,
    prompt
  };
}

// src/view/settings/state.ts
var BLOCK = "settings";
var canChange = ({ status }) => status.value?.blocks?.includes(BLOCK) ?? false;
function changesIn({ status, settings: { name: typed } }) {
  const name = typed === null || typed.trim() === status.value?.me?.name ? null : typed.trim();
  return { name, isChanged: name !== null, ...name === "" && { why: "名字不能空着" } };
}

// src/view/settings/words.ts
var SETTINGS = "设置";
var cameIn = (joined2) => joined2.length === 0 ? "还没有人用" : `进来了 ${joined2.length} 人：${joined2.map(({ name }) => name).join("、")}`;
var [HOUR, DAY] = [36e5, 864e5];
var stillFor = (until, now) => until - now > DAY ? `还能用 ${Math.ceil((until - now) / DAY)} 天` : `还能用 ${Math.max(1, Math.ceil((until - now) / HOUR))} 小时`;
var stopsThere = (shared) => shared > 0 ? `你在那里共享的 ${shared} 个会话会停住：不再更新，同事也发不进消息。已经存到服务器的内容还在，同事照样能看。` : "那里没有你共享的会话。";
var isOnline = ({ leftAt, online, connected }) => !leftAt && (online === true || connected > 0);
function memberFacts(member) {
  const { isAdmin: isAdmin2, leftAt, connected } = member;
  const isThere3 = leftAt ? "已离开" : !isOnline(member) ? "不在线" : connected > 0 ? "在线" : "在线，没连电脑";
  return [isAdmin2 && "管理员", isThere3].filter(Boolean).join(" · ");
}
function deedsFor({ leftAt, isAdmin: isAdmin2 }, { isMe, canDemote }) {
  if (leftAt) return [{ deed: "return", title: "让他回来" }];
  const demoting = isAdmin2 && canDemote ? [{ deed: "demote", title: "取消管理员" }] : [];
  if (isMe) return demoting;
  return [{ deed: "relogin", title: "重新登录码" }, ...isAdmin2 ? demoting : [{ deed: "promote", title: "设为管理员" }], { deed: "remove", title: "移除" }];
}
var isAskedFirst = (deed) => deed === "promote" || deed === "demote" || deed === "remove";
function questionFor(deed, member, { isMe, invitations, goes = {} }) {
  const { name } = member;
  if (deed === "remove") return { title: `把 ${name} 移出团队？`, button: "移除", doing: "正在移除…", done: `${name} 已不能登录。`, text: leavingWords(name, goes) };
  if (deed === "promote") return { title: `把 ${name} 设为管理员？`, button: "设为管理员", doing: "正在设置…", done: `${name} 现在是管理员。`, text: "管理员能邀请和移除成员、开关功能、看操作记录。以后可以随时取消。" };
  const theirs = madeBy(member, invitations).length;
  const stays = theirs > 0 && `${isMe ? "你" : "他"}发出去的 ${theirs} 个邀请码还能用，不要的，在“还能用的邀请”里作废。`;
  return {
    title: isMe ? "不再当管理员？" : `取消 ${name} 的管理员身份？`,
    button: "取消管理员",
    stay: "先不改",
    doing: "正在取消…",
    done: isMe ? "你不再是管理员。" : `${name} 不再是管理员。`,
    text: [`${isMe ? "你" : `${name} `}不能再邀请和移除成员、开关功能、看操作记录，马上生效。${isMe ? "你" : "他"}的会话不受影响。`, isMe && "以后要再当，得由别的管理员来设。", stays].filter(Boolean).join("")
  };
}
var ONLY_ADMIN = "你是唯一的管理员，取消以后没有人能邀请同事、管成员。先把另一位同事设为管理员。";
var isOnlyAdmin = (id, members) => members.filter(({ isAdmin: isAdmin2, leftAt }) => isAdmin2 && !leftAt).every((one) => one.id === id);
var madeBy = ({ id }, invitations) => invitations.filter(({ by }) => by.id === id);
var wayInOf = ({ id }, invitations) => invitations.find(({ joined: joined2 }) => joined2.some((one) => one.id === id));
function leavingWords(name, { sessions, bots: bots2, hasSubs, stillActs }) {
  const counted = [sessions && `他共享的 ${sessions} 个会话`, bots2 && `${sessions ? "" : "他的 "}${bots2} 个机器人`].filter(Boolean).join("、");
  return [
    `${name} 不能再登录。`,
    counted && `${counted}会一起删掉，找不回来。`,
    hasSubs && "他订的迭代通知也一起停掉、删掉。",
    sessions && "他自己电脑上的会话不受影响。",
    bots2 && "飞书里的应用还在，要停得去飞书后台。",
    stillActs && "群里能叫机器人动手的，请到飞书里把他移出群。"
  ].filter(Boolean).join("");
}

// src/view/still-so.ts
var CHANGED = { ok: false, kind: "refused", text: "刚读到的和你刚才看到的不一样，所以没有做。看一眼现在的，还要的话再按一次" };
var NOT_READ = { ok: false, kind: "unreachable", text: "没读到现在是什么样，所以没有做。过一会儿再按一次" };
async function notSo(seen, read) {
  const { isLast, what } = seen();
  if (!isLast) return null;
  const before = JSON.stringify(what);
  await read();
  const now = seen();
  return now.isLast ? NOT_READ : JSON.stringify(now.what) === before ? null : CHANGED;
}

// src/view/settings/acts.ts
var unread = { value: null, reading: false, failure: null };
var initialSettings = () => ({
  members: unread,
  invitations: unread,
  pages: unread,
  log: unread,
  name: null,
  saved: 0,
  doing: [],
  failed: {},
  codes: {},
  isLeaving: false,
  managing: null,
  wholeLog: false,
  half: "me",
  wanted: null
});
var without = (failed, name) => Object.fromEntries(Object.entries(failed).filter(([one]) => one !== name));
var ALL = 1e3;
var READS = { members: "team.members", invitations: "team.invitations", pages: "team.pages", log: "team.log" };
function createSettingsActs(store, asker, tell, takeStatus) {
  const { get, set } = store;
  const newest = { computers: 0, members: 0, invitations: 0, pages: 0, log: 0 };
  const change = (part) => set(({ settings }) => ({ settings: { ...settings, ...typeof part === "function" ? part(settings) : part } }));
  const me = () => get().status.value?.me;
  async function read(what) {
    const mine = ++newest[what];
    change((now) => ({ [what]: { ...now[what], reading: true } }));
    const answer = await asker.askWithLast(READS[what], void 0, (last) => {
      if (mine === newest[what] && me()) change((now) => ({ [what]: withLast(now[what], last) }));
    });
    if (mine !== newest[what] || !me()) return;
    change((now) => ({ [what]: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...now[what], reading: false, failure: answer } }));
  }
  async function readComputers() {
    const mine = ++newest.computers;
    set(({ computers }) => ({ computers: { ...computers, reading: true } }));
    const answer = await asker.ask("computers.list");
    if (mine !== newest.computers || !me()) return;
    set(({ computers }) => ({ computers: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...computers, reading: false, failure: answer } }));
  }
  const notAsSeen = (what, of) => notSo(() => {
    const { value, isLast } = get().settings[what];
    return { isLast, what: value === null ? null : of(value) };
  }, () => read(what));
  const readTeam = () => me()?.isAdmin ? Promise.all([read("members"), read("log"), read("invitations"), ...canChange(get()) ? [read("pages")] : []]) : Promise.resolve();
  const readAll = () => Promise.all([readComputers(), readTeam()]);
  async function act(name, ask) {
    if (get().settings.doing.includes(name)) return null;
    change(({ doing, failed }) => ({ doing: [...doing, name], failed: without(failed, name) }));
    const answer = await ask();
    change(({ doing, failed }) => ({ doing: doing.filter((one) => one !== name), failed: answer.ok ? failed : { ...failed, [name]: answer } }));
    return answer.ok ? { value: answer.value } : null;
  }
  async function disconnect({ place: place2, hostId, name }) {
    if (!hostId || !await act(`disconnect ${place2}`, () => asker.ask("computers.disconnect", { hostId }))) return;
    tell("ok", `${name} 已断开。`);
    await readComputers();
  }
  async function countShared(hostId) {
    const answer = await asker.ask("sessions.list", { ownerId: me()?.id ?? "", limit: ALL });
    return answer.ok ? { ok: true, value: answer.value.filter((one) => one.hostId === hostId && isShared(one)).length } : answer;
  }
  async function invite(kind) {
    const made = await act(`code ${kind}`, () => asker.ask("team.invite", { self: kind === "self" }));
    if (!made) return;
    change(({ codes }) => ({ codes: { ...codes, [kind]: { kind, ...made.value, copied: null } } }));
    if (made.value.id) void read("invitations");
  }
  async function callOff(id) {
    if (!await act(`call off ${id}`, async () => await notAsSeen("invitations", (all) => all.some((one) => one.id === id)) ?? asker.ask("team.callOff", { id }))) return;
    change(({ codes, invitations }) => ({
      codes: Object.fromEntries(Object.entries(codes).filter(([, code]) => code.id !== id)),
      invitations: { ...invitations, value: invitations.value?.filter((one) => one.id !== id) ?? null }
    }));
    tell("ok", "作废了，拿着那一串的人进不来了。");
    void read("log");
  }
  async function leave() {
    const left2 = await act("leave", () => asker.ask("team.leave"));
    if (left2) takeStatus(left2.value);
  }
  async function saveName() {
    const { name } = changesIn(get());
    if (!name || !await act("name", () => asker.ask("team.rename", { name }))) return;
    set(({ status }) => ({ status: { ...status, value: status.value?.me ? { ...status.value, me: { ...status.value.me, name } } : status.value } }));
    change(({ saved }) => ({ name: null, saved: saved + 1 }));
  }
  async function turnPage(name, isOn) {
    if (!await act(`page ${name}`, async () => await notAsSeen("pages", (all) => all.find((one) => one.name === name)?.isOn) ?? asker.ask("team.turnPage", { name, isOn }))) return;
    change(({ pages }) => ({ pages: { ...pages, value: pages.value?.map((one) => one.name === name ? { ...one, isOn } : one) ?? null } }));
    void read("log");
  }
  async function openAdminPage() {
    const made = await act("admin page", () => asker.ask("team.adminPage"));
    if (made && !await asker.openLink(made.value.address)) tell("warn", "浏览器没有打开，过几秒再点一次。");
  }
  async function giveCode(id, kind) {
    const made = await act(`code ${id}`, () => asker.ask("team.relogin", { userId: id }));
    if (!made) return;
    change(({ codes }) => ({ codes: { ...codes, [id]: { kind, ...made.value, hasPage: false, copied: null } } }));
    void read("log");
  }
  function manage(id, deed) {
    if (!isAskedFirst(deed)) return void giveCode(id, deed);
    change(({ failed }) => ({ managing: { id, deed, keepsInvitations: false, keepsWayIn: false }, failed: without(failed, `deed ${id}`) }));
    if (deed === "remove") void countWhatGoes(id);
  }
  async function countWhatGoes(id, isAnew = false) {
    const know = (goes) => change(({ managing }) => ({ managing: managing?.id === id && managing.deed === "remove" ? { ...managing, goes } : managing }));
    know();
    know(await (isAnew ? asker.ask("team.goesWith", { userId: id }) : asker.askWithLast("team.goesWith", { userId: id }, (last) => know({ ok: true, value: last }))));
  }
  async function carryOut() {
    const { managing, members, invitations } = get().settings;
    const member = members.value?.find(({ id }) => id === managing?.id);
    if (!managing || !member) return;
    const { deed, keepsInvitations, keepsWayIn, goes } = managing;
    const { id: userId } = member;
    const isMe = userId === me()?.id;
    if (deed === "remove" && !goes?.ok) return countWhatGoes(userId);
    const isAsSeen = (all) => all.filter((one) => one.id === userId).map(({ isAdmin: isAdmin2, leftAt }) => [isAdmin2, leftAt]);
    const does = async () => await notAsSeen("members", isAsSeen) ?? (goes?.ok ? asker.ask("team.removeMember", { userId, goes: goes.value, keepsInvitations, keepsWayIn }) : asker.ask(deed === "promote" ? "team.promote" : "team.demote", { userId }));
    if (!await act(`deed ${userId}`, does)) {
      if (deed === "remove" && get().settings.failed[`deed ${userId}`]?.kind === "refused") await countWhatGoes(userId, true);
      return;
    }
    if (deed === "remove") change(({ codes }) => ({ codes: Object.fromEntries(Object.entries(codes).filter(([whose3, { kind, id }]) => whose3 !== userId && (kind !== "colleague" || id))) }));
    tell("ok", questionFor(deed, member, { isMe, invitations: invitations.value ?? [] }).done);
    change(({ managing: now }) => ({ managing: now?.id === userId ? null : now }));
    if (isMe) set(({ status }) => ({ status: { ...status, value: status.value?.me ? { ...status.value, me: { ...status.value.me, isAdmin: false } } : status.value } }));
    await readTeam();
  }
  return {
    readAll,
    readComputers,
    readMembers: () => read("members"),
    readInvitations: () => read("invitations"),
    readPages: () => read("pages"),
    readLog: () => read("log"),
    /** The settings were opened; `wanted`: for this block. */
    opened(wanted = null) {
      change({ wanted, half: wanted === "members" ? "team" : "me" });
      void readAll();
    },
    disconnect,
    countShared,
    invite,
    callOff,
    leave,
    saveName,
    manage,
    carryOut,
    openAdminPage,
    turnPage: (name, isOn) => void turnPage(name, isOn),
    showHalf: (half) => change({ half, wanted: null }),
    typeName: (name) => change(({ failed }) => ({ name, failed: without(failed, "name") })),
    copied: (whose3, done) => change(({ codes }) => ({ codes: codes[whose3] ? { ...codes, [whose3]: { ...codes[whose3], copied: done } } : codes })),
    setLeaving: (isLeaving) => change(({ failed }) => ({ isLeaving, failed: without(failed, "leave") })),
    stopManaging: () => change({ managing: null }),
    keep: (keeps) => change(({ managing }) => ({ managing: managing && { ...managing, ...keeps } })),
    dropName: () => change({ name: null }),
    toggleWholeLog: () => change(({ wholeLog }) => ({ wholeLog: !wholeLog }))
  };
}

// src/view/logic/time.ts
var [MINUTE, HOUR2, DAY2] = [6e4, 36e5, 864e5];
function ago(at, now) {
  const passed = now - at;
  if (passed < MINUTE) return "刚刚";
  if (passed < HOUR2) return `${Math.floor(passed / MINUTE)} 分钟前`;
  if (passed < DAY2) return `${Math.floor(passed / HOUR2)} 小时前`;
  return `${Math.floor(passed / DAY2)} 天前`;
}
function lasting(from2, now) {
  const seconds = Math.max(0, Math.floor((now - from2) / 1e3));
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : minutes > 0 ? `${minutes} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
}
var inFull = (at) => new Date(at).toLocaleString("zh-CN", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
var DAYS = ["今天", "昨天", "最近 7 天", "更早"];
function dayOf(at, now) {
  const today = new Date(now).setHours(0, 0, 0, 0);
  return at >= today ? "今天" : at >= today - DAY2 ? "昨天" : at >= today - 6 * DAY2 ? "最近 7 天" : "更早";
}
function dateOf(at, now) {
  const [day, today] = [new Date(at), new Date(now)];
  return `${day.getFullYear() === today.getFullYear() ? "" : `${day.getFullYear()} 年 `}${day.getMonth() + 1} 月 ${day.getDate()} 日`;
}
var isAfterToday = (at, now) => new Date(at).setHours(0, 0, 0, 0) > now;
function atTime(at, now) {
  const [day, then] = [isAfterToday(at, now) ? null : dayOf(at, now), new Date(at)];
  return `${day === "今天" || day === "昨天" ? day : `${then.getMonth() + 1}月${then.getDate()}日`} ${then.getHours()}:${String(then.getMinutes()).padStart(2, "0")}`;
}

// src/view/logic/groups.ts
var RUNNING_SHOWN = 6;
var [WAITING, RUNNING] = ["等人确认", "忙碌"];
var ranByItself = ({ byBot, byProgram }) => Boolean(byBot || byProgram);
var ORDER = [WAITING, RUNNING, ...DAYS];
var withRows = (groups) => groups.filter(({ keys }) => keys.length > 0);
var byDay = (recs, now) => DAYS.map((day) => ({ name: day, keys: keysOf(recs.filter(({ updatedAt }) => dayOf(updatedAt, now) === day)) }));
function groupTeam(listed, active, now) {
  const waiting = active.filter(({ state }) => state === "waiting");
  const running = active.filter(({ state }) => isRunning(state));
  const above = new Set(keysOf([...waiting, ...running]));
  const rest = listed.filter(({ key }) => !above.has(key));
  return withRows([{ name: WAITING, keys: keysOf(waiting) }, { name: RUNNING, keys: keysOf(running) }, ...byDay(rest, now)]);
}
function inTheirOrder(before, next, runs2) {
  const running = next.filter(runs2);
  const held = [...before.filter((one) => running.includes(one)), ...running.filter((one) => !before.includes(one))];
  return next.map((one) => runs2(one) ? held.shift() : one);
}
function heldGroups(before, next, isEngaged, runs2) {
  const keysIn = (groups, name) => groups.find((group3) => group3.name === name)?.keys ?? [];
  if (!isEngaged) {
    const names2 = inTheirOrder(before.map(({ name }) => name), next.map(({ name }) => name), (name) => keysIn(next, name).some(runs2));
    return names2.map((name) => ({ name, keys: inTheirOrder(keysIn(before, name), keysIn(next, name), runs2) }));
  }
  const [known, listed] = [before, next].map((groups) => new Set(groups.flatMap(({ keys }) => keys)));
  const names = [...new Set([...before, ...next].map(({ name }) => name))].sort((a2, b2) => ORDER.indexOf(a2) - ORDER.indexOf(b2));
  return withRows(names.map((name) => {
    const keys = keysIn(before, name).filter((key) => listed.has(key));
    const wanted = keysIn(next, name);
    for (const [nth, key] of wanted.entries()) if (!known.has(key)) keys.splice(nth === 0 ? 0 : keys.indexOf(wanted[nth - 1]) + 1, 0, key);
    return { name, keys };
  }));
}

// src/view/logic/markdown.ts
var FENCE = /^\s*```/;
var HEADING = /^(#{1,6})\s+/;
var HEADING_SIGNS = /^\s*#{1,6}\s+|(\s)#{2,6}\s+/gm;
var ITEM = /^\s*(\d+\.|[-*])\s+/;
var ADDRESS = /https?:\/\/[^\s<>"'`\u0080-\uffff]+/g;
var INLINE = new RegExp(`\`([^\`]+)\`|(?<![\\w/.])\\*\\*([^*]+)(?<!\\s)\\*\\*(?![\\w/])|\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)|${ADDRESS.source}`, "g");
var bareAddress = (found2) => found2.replace(/[.,;:!?)\]}]+$/, "");
function markdown(text) {
  const blocks = [];
  const codeOf = (lines) => ({ kind: "code", runs: [{ text: lines.join("\n") }] });
  let code = null;
  let open = null;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      if (code) blocks.push(codeOf(code));
      code = code ? null : [];
      open = null;
    } else if (code) code.push(line);
    else if (ITEM.test(line)) {
      const item = runsOf(line.replace(ITEM, ""));
      if (open?.kind === "list") open.items.push(item);
      else blocks.push(open = { kind: "list", ordered: /^\s*\d/.test(line), items: [item] });
    } else if (line.startsWith("|")) {
      const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
      if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;
      if (open?.kind === "table") open.rows.push(cells.map(runsOf));
      else blocks.push(open = { kind: "table", rows: [cells.map(runsOf)] });
    } else if (line.trim() === "") {
      if (open?.kind === "table") open = null;
    } else {
      const [marks, hashes] = HEADING.exec(line) ?? [];
      blocks.push(marks ? { kind: "heading", level: hashes.length, runs: runsOf(line.slice(marks.length)) } : { kind: "paragraph", runs: runsOf(line) });
      open = null;
    }
  }
  if (code) blocks.push(codeOf(code));
  return blocks;
}
function runsOf(text) {
  const runs2 = [];
  const add = (run2) => {
    if (run2.text !== "") runs2.push(run2);
  };
  let at = 0;
  for (const found2 of text.matchAll(INLINE)) {
    const [all, code, bold, words, address] = found2;
    add({ text: text.slice(at, found2.index) });
    at = found2.index + all.length;
    if (code) add({ text: code, code: true });
    else if (bold) for (const run2 of runsOf(bold)) add({ ...run2, bold: true });
    else if (words) for (const run2 of runsOf(words)) add({ ...run2, href: address });
    else {
      const bare = bareAddress(all);
      add({ text: bare, href: bare });
      at -= all.length - bare.length;
    }
  }
  add({ text: text.slice(at) });
  return runs2;
}
var HALF_A_PAIR = /(^|[^\w/.*`])(?:\*\*|`)(?=[^\s/.*`])/g;
function plainLine(text, mayBeCut = false) {
  const words = runsOf(text.replace(HEADING_SIGNS, "$1")).map((run2) => mayBeCut && !run2.code ? run2.text.replace(HALF_A_PAIR, "$1") : run2.text);
  return words.join("").replace(/\s+/g, " ").trim();
}
function finder(words) {
  const sought = words.filter(Boolean).sort((a2, b2) => b2.length - a2.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return sought.length > 0 ? new RegExp(sought.join("|"), "gi") : null;
}
function withHits(run2, find) {
  const runs2 = [];
  let at = 0;
  for (const found2 of run2.text.matchAll(find)) {
    if (found2.index > at) runs2.push({ ...run2, text: run2.text.slice(at, found2.index) });
    runs2.push({ ...run2, text: found2[0], hit: true });
    at = found2.index + found2[0].length;
  }
  if (at < run2.text.length || runs2.length === 0) runs2.push({ ...run2, text: run2.text.slice(at) });
  return runs2;
}
function plainRuns(text, words) {
  const runs2 = [];
  let at = 0;
  for (const { 0: found2, index } of text.matchAll(ADDRESS)) {
    const address = bareAddress(found2);
    if (index > at) runs2.push({ text: text.slice(at, index) });
    runs2.push({ text: address, href: address });
    at = index + address.length;
  }
  if (at < text.length || runs2.length === 0) runs2.push({ text: text.slice(at) });
  const find = finder(words);
  return find ? runs2.flatMap((run2) => withHits(run2, find)) : runs2;
}
function markedText(text, words) {
  const find = finder(words);
  return find ? withHits({ text }, find) : [{ text }];
}
function marked(blocks, words) {
  const find = finder(words);
  if (!find) return blocks;
  const mark2 = (runs2) => runs2.flatMap((run2) => withHits(run2, find));
  return blocks.map((block2) => {
    if (block2.kind === "list") return { ...block2, items: block2.items.map(mark2) };
    if (block2.kind === "table") return { ...block2, rows: block2.rows.map((row) => row.map(mark2)) };
    return { ...block2, runs: mark2(block2.runs) };
  });
}
var wordsIn = (search) => search.split(/\s+/).filter(Boolean);
var BEFORE = 12;
var SHOWN = 84;
function excerpt(text, words) {
  const plain3 = plainLine(text);
  const found2 = finder(words)?.exec(plain3)?.index ?? 0;
  const from2 = whole(plain3, Math.max(0, found2 - BEFORE));
  const to = whole(plain3, Math.min(plain3.length, from2 + SHOWN));
  return `${from2 > 0 ? "…" : ""}${plain3.slice(from2, to)}${to < plain3.length ? "…" : ""}`;
}
function whole(text, index) {
  const code = text.charCodeAt(index);
  return index > 0 && code >= 56320 && code <= 57343 ? index - 1 : index;
}

// src/view/own.ts
var NONE_OLDER = { keys: [], failure: null };
var initialOwn = () => ({ typed: null, older: {}, reading: false, isStopped: false, rows: {} });

// src/view/logic/own-computers.ts
var isHere = ({ place: place2 }) => place2 === "local";
var hasOwnOrca = ({ place: place2 }) => place2.startsWith("other:");
var isThere = ({ hostId, online, reads }) => hostId !== null && (online || reads === true);
var listedOf = ({ computers, mine }) => (computers.value ?? []).filter(({ place: place2 }) => mine[place2]?.value);
var olderOn = ({ own }, place2) => own.older[place2] ?? NONE_OLDER;
var keysOn = (state, place2) => [...state.mine[place2]?.value?.keys ?? [], ...olderOn(state, place2).keys];
function sinceOn(state, place2) {
  const { since } = olderOn(state, place2);
  return since === void 0 ? state.mine[place2]?.value?.allSince ?? null : since;
}
var isPassedOver = (state, { place: place2 }) => {
  const { failure, asked: asked3 } = olderOn(state, place2);
  return failure !== null || asked3 === "late";
};
function knownSince(state) {
  const listed = listedOf(state);
  const saying = listed.filter((one) => !isPassedOver(state, one));
  const ends = (saying.length > 0 ? saying : listed).map(({ place: place2 }) => sinceOn(state, place2)).filter((since) => since !== null);
  const { end } = state.own;
  if (ends.length === 0 || end === null) return null;
  return Math.min(Math.max(...ends), end ?? Infinity);
}
function isBehind(state) {
  const end = knownSince(state);
  return listedOf(state).some((one) => {
    const since = sinceOn(state, one.place);
    return !isPassedOver(state, one) && since !== null && (end === null || since > end);
  });
}
function nextOlder(state) {
  const open = listedOf(state).flatMap(({ place: place2 }) => {
    const [before, { failure, asked: asked3 }] = [sinceOn(state, place2), olderOn(state, place2)];
    return before === null || failure || asked3 ? [] : [{ place: place2, before }];
  });
  return open.toSorted((a2, b2) => b2.before - a2.before)[0] ?? null;
}
function computerOf(state, { key, own }) {
  if (own) return state.computers.value?.find(({ hostId }) => hostId === own.hostId);
  return listedOf(state).find(({ place: place2 }) => keysOn(state, place2).includes(key));
}
function counting(state, place2, read) {
  const all = state.computers.value ?? [];
  const elsewhere = new Set(all.filter((one) => one.place !== place2).flatMap((one) => keysOn(state, one.place)));
  const here = all.find(isHere)?.hostId;
  return read.filter(({ key, own }) => {
    const before = elsewhere.has(key) ? state.records[key]?.own : null;
    return !before || own !== null && (isHere({ place: place2 }) || before.hostId !== here);
  });
}
function olderBeside(state, place2, listed, allSince = 0) {
  const isListed = new Set(keysOf(listed));
  const before = state.mine[place2]?.value?.keys ?? [];
  if (!before.some((key) => isListed.has(key))) return NONE_OLDER;
  const older = olderOn(state, place2);
  return { ...older, keys: [...older.keys, ...before.filter((key) => !isListed.has(key) && state.records[key].updatedAt < allSince)] };
}

// src/view/logic/own-view.ts
var FIRST_VIEW = { words: "", open: [], folded: [] };
var BATCH = 50;
var [FIRST_ROWS, MORE_ROWS] = [5, 50];
function remembered(work, from2) {
  let last = null;
  return (state) => {
    const now = from2(state);
    if (!last || now.some((one, nth) => one !== last.from[nth])) last = { from: now, is: work(state) };
    return last.is;
  };
}
var sinceEnd = (known, since) => known.filter(({ updatedAt }) => updatedAt >= (since ?? 0) - 1);
var whatIsKnown = ({ computers, mine, own, records }) => [computers.value, mine, own.older, own.end, records];
var knownOwn = remembered((state) => {
  const listed = listedOf(state);
  const keys = new Set(listed.flatMap(({ place: place2 }) => keysOn(state, place2)));
  const isReadThere = new Set([...keys].filter((key) => sharedKeyOf(key) !== key).map(sharedKeyOf));
  const known = [...keys].map((key) => state.records[key]).filter((rec) => rec && (rec.own || rec.ownId || !isReadThere.has(rec.key))).toSorted((a2, b2) => b2.updatedAt - a2.updatedAt);
  return listed.length > 1 ? sinceEnd(known, knownSince(state)) : known;
}, whatIsKnown);
var knownForGood = remembered((state) => sinceEnd(knownOwn(state), knownSince(state)), whatIsKnown);
var foundIn = /* @__PURE__ */ new WeakMap();
function foundOwn(state, known = knownOwn(state)) {
  const { words } = state.ownView;
  const before = foundIn.get(known);
  if (before?.words === words) return before.found;
  const wanted = wordsIn(words.toLowerCase());
  const found2 = known.filter((rec) => {
    if (wanted.length === 0) return !ranByItself(rec);
    const said = [rec.title, rec.branch, rec.project, rec.space?.project, rec.space?.name, rec.space?.folder, rec.agent.name].join("\n").toLowerCase();
    return wanted.every((word) => said.includes(word));
  });
  foundIn.set(known, { words, found: found2 });
  return found2;
}
var wordsOf2 = ({ name, project: project2 }) => project2 && project2 !== name ? { title: project2, under: name } : { title: name, under: "" };
var partsOf = (folder) => folder.split(/[\\/]+/).filter(Boolean);
function around(folder, others) {
  const over = partsOf(folder).slice(0, -1);
  const enough = over.findIndex((_2, nth) => others.every((other) => partsOf(other).slice(0, -1).slice(-(nth + 1)).join("/") !== over.slice(-(nth + 1)).join("/")));
  return (enough < 0 ? over : over.slice(-(enough + 1))).join("/");
}
function placesOf(found2, state) {
  const by = /* @__PURE__ */ new Map();
  for (const rec of found2) {
    const there = computerOf(state, rec);
    const [on, folder] = [there?.place ?? "local", rec.space?.folder ?? ""];
    const id = `${on} ${folder}`;
    const { title, under } = wordsOf2(rec.space ?? { name: "" });
    if (!by.has(id)) by.set(id, { on, name: title, under, folder, computer: there && !isHere(there) ? there.name : "", keys: [] });
    by.get(id).keys.push(rec.key);
  }
  const all = [...by].map(([id, one]) => ({ id, ...one }));
  return [...all.filter(({ folder }) => folder), ...all.filter(({ folder }) => !folder)].map(({ id, on, name, under, folder, computer, keys }) => {
    const others = all.filter((one) => one.id !== id && one.name === name && one.under === under && one.computer === computer).map((one) => one.folder);
    return {
      id,
      on,
      keys,
      name: name || "不知道哪个文件夹",
      note: [under, folder && others.length > 0 ? around(folder, others) : "", computer].filter(Boolean).join(" · "),
      whole: folder ? `${folder}${computer ? `（在${computer}）` : ""}` : "Orca 没有说这几个会话在哪个文件夹里"
    };
  });
}
function rowsOf({ id, keys }, { ownView: { words, open }, own: { rows } }) {
  const isFolded2 = !words && !open.includes(id);
  const shown3 = isFolded2 ? [] : keys.slice(0, (words ? MORE_ROWS : FIRST_ROWS) + (rows[id] ?? 0));
  return { isFolded: isFolded2, keys: shown3, left: isFolded2 ? 0 : Math.min(keys.length - shown3.length, MORE_ROWS) };
}
function withTopOpen(view, places) {
  const [top] = places;
  return !top || view.words || view.open.includes(top.id) || view.folded.includes(top.id) ? view : { ...view, open: [...view.open, top.id] };
}
var toggled = (view, id) => view.open.includes(id) ? { ...view, open: view.open.filter((one) => one !== id), folded: [...view.folded, id] } : { ...view, open: [...view.open, id], folded: view.folded.filter((one) => one !== id) };
var withMore = (rows, id) => ({ ...rows, [id]: (rows[id] ?? 0) + MORE_ROWS });

// src/view/orca-side/acts.ts
var initialLeft = () => ({ value: null, going: null, failure: null });
var NOT = { show: "没有显示到左边", takeAway: "没有从左边去掉" };
function createLeftActs({ store, asker }) {
  const set = (change) => store.set(({ left: left2 }) => ({ left: { ...left2, ...change } }));
  async function readLeft() {
    const answer = await asker.ask("orca-side.shown");
    if (answer.ok && store.get().left.going === null) set({ value: answer.value });
  }
  async function pressed2(what, ask) {
    if (store.get().left.going !== null) return;
    set({ going: what, failure: null });
    const answer = await ask();
    set(answer.ok ? { going: null, value: answer.value } : { going: null, failure: { what: NOT[what], why: answer } });
    if (!answer.ok) void readLeft();
  }
  async function closeLeftWhy() {
    const { value } = store.get().left;
    if (!value?.why) return;
    set({ value: { ...value, isRead: true } });
    await asker.ask("orca-side.read", { why: value.why });
  }
  return {
    hear(change) {
      if (change.what === "page" && change.page === "orca-side") void readLeft();
    },
    acts: {
      readLeft,
      closeLeftWhy,
      showOnLeft: () => pressed2("show", () => asker.ask("orca-side.show")),
      takeOffLeft: () => pressed2("takeAway", () => asker.ask("orca-side.takeAway"))
    }
  };
}

// src/view/agent-drafts/state.ts
var initialAgentDrafts = () => ({ drafts: [], unread: null, typed: {}, notKept: [], doing: [] });
var OPEN = ["waiting", "sending", "failed", "unsure"];
var isOpen2 = ({ state }) => OPEN.includes(state);
function wordsIn2({ typed }, draft) {
  const own = typed[draft.id];
  return own?.seal === draft.seal ? own.text : draft.typed ?? draft.text;
}
function wordsBefore({ typed }, { id, seal, typedBefore }) {
  const own = typed[id];
  return own !== void 0 && own.seal !== seal ? own.text : typedBefore ?? null;
}

// src/view/joining/copies.ts
var initialCopies = () => ({ other: null, isMoving: false, doing: null, failure: null });
function createCopyActs({ get, set }, asker) {
  const change = (part) => set(({ copies }) => ({ copies: { ...copies, ...part } }));
  async function readCopies() {
    const answer = await asker.ask("copies.other");
    if (answer.ok) change({ other: answer.value });
  }
  async function doIt(doing) {
    if (get().copies.doing) return;
    change({ doing, failure: null });
    const answer = await (doing === "show" ? asker.ask("copies.showOther") : asker.ask("copies.turnOff", { which: doing }));
    const isGone = doing === "this" && !answer.ok && answer.kind === "unsure";
    change({ doing: null, failure: answer.ok || isGone ? null : answer });
    if (doing === "other") await readCopies();
  }
  return {
    readCopies: () => void readCopies(),
    moveHere: () => change({ isMoving: !get().copies.isMoving }),
    showOtherCopy: () => void doIt("show"),
    turnOffCopy: (which) => void doIt(which)
  };
}

// src/view/computers/state.ts
var initialAdding = () => ({ adding: null, reachable: { value: null, reading: false, failure: null }, counts: {}, naming: null });
var NAMES_BLOCK = "my-computers";

// src/view/session-circle/state.ts
var initialCircle = () => ({ inbox: [], isInboxKnown: false, unread: null, ready: [], places: {}, doing: [] });
var BLOCK2 = "session-circle";
var hasCircle = ({ status }) => Boolean(status.value?.blocks?.includes(BLOCK2));

// src/view/store.ts
var unread2 = () => ({ value: null, reading: false, failure: null });
var withLast = (read, value) => read.value === null && read.reading ? { ...read, value, isLast: true } : read;
var PAGE = 40;
function initialState(now) {
  return {
    circle: initialCircle(),
    agentDrafts: initialAgentDrafts(),
    now,
    status: unread2(),
    join: { pasted: "", isApart: false, server: "", reach: null, name: "", code: "", whose: null, connect: true, busy: false, failure: null },
    page: "sessions",
    tab: "mine",
    halves: {},
    beside: [],
    cameFrom: null,
    pageStates: {},
    inSettings: false,
    scrolled: {},
    listWidth: null,
    refreshing: false,
    open: null,
    opened: null,
    queue: NO_QUEUE,
    seen: {},
    drafts: {},
    named: {},
    takenBack: {},
    begun: [],
    sent: [],
    notKept: [],
    stoppedHere: [],
    marks: {},
    dialog: null,
    menu: null,
    records: {},
    people: [],
    projects: [],
    team: unread2(),
    isServerSlow: false,
    typed: "",
    search: "",
    narrowing: {},
    limit: PAGE,
    older: { reading: false, failure: null },
    allRunning: false,
    foldedShelves: [],
    shelfField: null,
    computers: unread2(),
    computersMore: initialAdding(),
    mine: {},
    following: [],
    ownView: FIRST_VIEW,
    own: initialOwn(),
    workspaces: unread2(),
    agents: { ...unread2(), workspaceId: null },
    models: {},
    leftBehind: {},
    lastCopy: NO_COPY,
    showing: [],
    notShown: {},
    inChats: {},
    settings: initialSettings(),
    copies: initialCopies(),
    firsts: "unknown",
    left: initialLeft(),
    jobs: [],
    notices: []
  };
}
function createStore(initial5) {
  let state = initial5;
  const listeners = /* @__PURE__ */ new Set();
  return {
    get: () => state,
    set(change) {
      state = { ...state, ...typeof change === "function" ? change(state) : change };
      for (const listener of [...listeners]) listener();
    },
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

// src/view/dialogs/acts.ts
function targetOf({ agent, title, own, id, stored, visibility, role = "view", grants = [] }) {
  return { agent, title, hostId: own.hostId, sessionId: own.id, sharedId: id, stored, access: { visibility, role, grants } };
}
function saidInDialog({ dialog, records }, job) {
  const rec = dialog && "key" in dialog ? records[dialog.key] : void 0;
  if (!dialog || !rec) return false;
  const { work } = job;
  if (dialog.kind === "share" && work.kind === "share") {
    return rec.own?.hostId === work.hostId && rec.own.id === work.sessionId && (job.state === "failed" || job.state === "done" && job.result.id === null);
  }
  return dialog.kind === "takeOver" && work.kind === "takeOver" && isCalled(rec, work.id) && job.state === "failed";
}
function endsDialog({ dialog, records }, { work, state }) {
  const rec = dialog?.kind === "takeOver" ? records[dialog.key] : void 0;
  return rec !== void 0 && work.kind === "takeOver" && state === "done" && isCalled(rec, work.id);
}
var DECIDED_ELSEWHERE = "给谁看、能做什么，刚刚改过，可能是在另一个窗口里。这次还没有保存，这里已经换成现在的样子。";
var FOLLOW_EVERY = 3e3;
function createDialogActs({ store: { get, set }, asker, clock, tell, begin, offServer: { goesOn: goesOn2, stopsHere }, tellOfWords, readShown }) {
  let newest = 0;
  let newestAgents = 0;
  const owned = (key) => {
    const rec = get().records[key];
    return rec?.own ? rec : null;
  };
  const closeShare = (key) => {
    const { dialog } = get();
    if (dialog?.kind === "share" && sharedKeyOf(dialog.key) === sharedKeyOf(key)) set({ dialog: null });
  };
  async function readAccess(key) {
    const id = get().records[key]?.id;
    if (!id) return null;
    const answer = await asker.ask("session.get", { id });
    if (!answer.ok) return answer;
    const details = answer.value;
    const before = get().records[key];
    if (before?.id !== id) return null;
    if (!details) tellOfWords(id);
    if (!details && goesOn2(key)) return null;
    set(({ records }) => ({ records: details ? withRecords(records, [fromDetails(before, details)]) : withoutServer(records, key) }));
    return null;
  }
  async function readAsking({ hostId, id }) {
    const answer = await asker.ask("session.asking", { hostId, sessionId: id });
    return answer.ok ? answer.value : null;
  }
  async function readCode({ hostId, id }) {
    const answer = await asker.ask("session.code", { hostId, sessionId: id });
    return answer.ok ? answer.value : null;
  }
  const refreshSharing = paced(clock, FOLLOW_EVERY, () => {
    const { dialog } = get();
    if (dialog?.kind === "share") void readAccess(dialog.key);
  });
  function followSharing(change) {
    if (get().dialog?.kind !== "share") return;
    if (change.what === "sessions" && change.mine) refreshSharing();
  }
  async function share(key, form) {
    const before = get().records[key];
    const wasOnServer = Boolean(before?.id);
    const failure = await readAccess(key);
    if (failure) return { failure };
    const rec = owned(key);
    if (!rec) return null;
    if (wasOnServer && !rec.id) {
      tell("warn", `「${rec.title}」已经不在服务器上了，没有保存。还要共享的话，再点一次“共享”。`);
      return null;
    }
    const target = targetOf(rec);
    const checked = beforeSaving(form, target, get().people);
    if (checked.changedElsewhere.length > 0) return checked;
    if (before?.decision !== void 0 && rec.decision !== before.decision) return { form: checked.form, changedElsewhere: [DECIDED_ELSEWHERE] };
    const request = requestOf(checked.form, target);
    if (request.kind === "share") await begin(request);
    if (request.kind !== "setAccess") return null;
    const answer = await asker.ask("session.setAccess", { id: request.id, access: request.access, ...rec.decision !== void 0 && { decision: rec.decision } });
    if (!answer.ok) return { failure: answer };
    const notRead2 = await readAccess(key);
    if (answer.value === "changed") {
      const now = owned(key);
      if (notRead2 || !now) return notRead2 && { failure: notRead2 };
      const again = beforeSaving(checked.form, targetOf(now), get().people);
      return { form: again.form, changedElsewhere: again.changedElsewhere.length > 0 ? again.changedElsewhere : [DECIDED_ELSEWHERE] };
    }
    closeShare(key);
    tell("ok", target.access.visibility === "private" ? `已共享「${rec.title}」。` : `已保存「${rec.title}」的共享设置。`);
    void readShown();
    return null;
  }
  async function stopSharing(key) {
    const rec = owned(key);
    if (!rec?.id && !rec?.stored) return null;
    const target = targetOf(rec);
    const request = stopRequest(target);
    if (request.kind !== "remove" && request.kind !== "setAccess") return null;
    stopsHere(request.id, true);
    const answer = request.kind === "remove" ? await asker.ask("session.remove", { id: request.id, ...request.ifPrivate && { ifPrivate: true } }) : await asker.ask("session.setAccess", { id: request.id, access: request.access });
    const isGone = rec.id !== null && !Object.values(get().records).some(({ id }) => id === rec.id);
    if (!answer.ok && !isGone) {
      stopsHere(request.id, false);
      void readAccess(key);
      return answer;
    }
    await readAccess(key);
    closeShare(key);
    tell("ok", stopped(target));
    void readShown();
    return null;
  }
  async function readWorkspaces(project2, anew = false) {
    const mine = ++newest;
    set(({ workspaces }) => ({ workspaces: { value: anew ? null : workspaces.value, reading: true, failure: null } }));
    const first2 = await asker.askWithLast("workspaces.list", { project: project2, soon: true }, (last) => {
      if (mine === newest) set(({ workspaces }) => ({ workspaces: withLast(workspaces, last) }));
    });
    if (mine !== newest) return;
    if (first2.ok) set({ workspaces: { value: first2.value, reading: true, failure: null } });
    const answer = await asker.ask("workspaces.list", { project: project2 });
    if (mine !== newest) return;
    set(({ workspaces }) => ({ workspaces: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...workspaces, reading: false, failure: answer } }));
  }
  async function readAgents(workspaceId) {
    const mine = ++newestAgents;
    set(({ agents }) => ({ agents: { value: agents.workspaceId === workspaceId ? agents.value : null, reading: true, failure: null, workspaceId } }));
    const answer = await asker.askWithLast("workspaces.agents", { workspaceId }, (last) => {
      if (mine === newestAgents) set(({ agents }) => ({ agents: { ...withLast(agents, last), workspaceId } }));
    });
    if (mine !== newestAgents) return;
    set({ agents: { value: answer.ok ? answer.value : null, reading: false, failure: answer.ok ? null : answer, workspaceId } });
  }
  async function goToWaiting(key) {
    const rec = get().records[key];
    if (!rec?.isAt) return;
    const answer = await asker.ask("session.goTo", { ...rec.isAt, agent: rec.agent.kind, sessionId: sessionIdOf(rec) });
    if (answer.ok) return;
    tell("warn", `没有转到「${rec.title}」：${answer.text}。`);
    void readShown();
  }
  async function readModels(workspaceId, agent) {
    const key = `${agent} ${workspaceId}`;
    const now = get().models[key];
    if (now?.reading || now?.value) return;
    const put = (models) => set((state) => ({ models: { ...state.models, [key]: models } }));
    put({ value: null, reading: true, failure: null });
    const answer = await asker.askWithLast("workspaces.models", { workspaceId, agent }, (last) => put({ value: last, reading: true, failure: null, isLast: true }));
    put(answer.ok ? { value: answer.value, reading: false, failure: null } : { value: null, reading: false, failure: answer });
  }
  async function readLeftBehind(id) {
    const answer = await asker.ask("session.leftBehind", { id });
    set(({ leftBehind }) => ({ leftBehind: { ...leftBehind, [id]: answer.ok ? answer.value : null } }));
  }
  return {
    readLeftBehind,
    readModels,
    keepLastCopy: (lastCopy) => set({ lastCopy }),
    readAccess,
    readAsking,
    readCode,
    refreshSharing,
    followSharing,
    share,
    stopSharing,
    readWorkspaces,
    readAgents,
    goToWaiting
  };
}

// src/view/first-steps/acts.ts
var MANY = 200;
function createFirstActs({ get, set }, asker) {
  return {
    async readFirsts() {
      const me = get().status.value?.me;
      if (!me || get().firsts !== "unknown") return;
      const answer = await asker.ask("sessions.list", { ownerId: me.id, limit: MANY });
      if (answer.ok && get().status.value?.me?.id === me.id) set({ firsts: answer.value.some(isShared) ? "over" : "open" });
    },
    firstConnects: () => set({ firsts: "connecting" }),
    endFirsts: () => set({ firsts: "over" })
  };
}

// src/view/hand-over.ts
var [EVERY, TIMES] = [250, 12];
async function handOver(clock, brought, again) {
  let isUsed = false;
  const use = () => {
    isUsed = true;
  };
  const used = ["pointerdown", "keydown"];
  for (const what of used) document.addEventListener(what, use, true);
  const isThere3 = await brought;
  for (let nth = 0; isThere3 && nth < TIMES; nth++) {
    await clock.wait(EVERY);
    if (isUsed || !document.hasFocus()) break;
    await again();
  }
  for (const what of used) document.removeEventListener(what, use, true);
}

// src/view/logic/asks-first.ts
var MODES = new Map(Object.entries({
  bypassPermissions: (who) => `它会直接做，不问${who}`,
  auto: (who) => `它大多数事不会先问${who}，自己判断`,
  acceptEdits: (who) => `它改文件不会先问${who}，运行命令一般会先问`,
  default: (who) => `它运行命令、改文件以前一般会先问${who}`,
  plan: (who) => `它运行命令、改文件以前会先问${who}`,
  dontAsk: (who) => `它不会先问${who}，${who}没有提前允许的就不做`
}));
var isModeKnown = (asking) => Boolean(asking?.isOpen && MODES.has(asking.mode));
function asksWords(asking, who) {
  if (asking && !asking.isOpen) return `会话现在关着，打开以后它问不问${who}，看${who}的 Orca 怎么设。`;
  return `${MODES.get(asking?.mode ?? "")?.(who) ?? `它会不会先问${who}，这里看不出来`}。`;
}

// src/view/logic/sentences.ts
var inSentences = (parts) => parts.filter((part) => Boolean(part)).map((part, nth, all) => nth === all.length - 1 || /[。！？!?…]”?$/.test(part) ? part : `${part}。`).join("");

// src/view/logic/work.ts
var DELEGATES = "task agent workflow browsersubagent spawnagent";
var isDelegated = ({ name }) => DELEGATES.split(" ").includes(plain(name));
var KINDS = [
  ["bash bashoutput killshell shell shellcommand execcommand runcommand runshellcommand runterminalcommand runterminalcmd execute powershell terminal", (count) => `运行 ${count} 条命令`, "正在运行", "想运行"],
  ["exec", (count) => `运行 ${count} 段脚本`, "正在运行", "想运行"],
  // a step of Codex, until its commands are known
  ["edit write multiedit notebookedit applypatch patch create delete writefile editfile writetofile replace replacefilecontent multireplacefilecontent strreplace strreplacefile strreplaceeditor searchreplace", (count) => `改了 ${count} 个文件`, "正在改", "想改"],
  ["read readfile readmanyfiles viewfile view", (count) => `读了 ${count} 个文件`, "正在读", "想读"],
  ["grep glob toolsearch grepsearch searchfilecontent filesearch codebasesearch semanticsearch findbyname find ls list listdir listdirectory", (count) => `搜索 ${count} 次`, "正在搜索", "想搜索"],
  // These themselves need nobody's consent: when their session waits, it is a step of theirs that does.
  [DELEGATES, (count) => `派出 ${count} 个子智能体`, "正在让子智能体做", "子智能体有一步要批准，它在做"],
  ["webfetch websearch googlewebsearch searchweb readurlcontent fetchurl", (count) => `查了 ${count} 次网页`, "正在查网页", "想查网页"],
  ["askuserquestion askquestion askuser question", (count) => `提问 ${count} 次`, "正在提问", "有问题要问"]
];
var plain = (name) => name.toLowerCase().replace(/[^a-z]/g, "");
var BY_NAME = new Map(KINDS.flatMap((kind) => kind[0].split(" ").map((name) => [name, kind])));
var kindOf = (name) => BY_NAME.get(plain(name));
var ASKS = kindOf("AskUserQuestion");
function workIn(calls) {
  const counted = KINDS.map((kind) => ({ count: calls.filter(({ name }) => kindOf(name) === kind).length, done: kind[1] }));
  const rest = calls.length - counted.reduce((sum, { count }) => sum + count, 0);
  return [...counted.filter(({ count }) => count > 0).map(({ count, done }) => done(count)), ...rest > 0 ? [`其他操作 ${rest} 次`] : []].join("、");
}
function activity({ name, about }, isWaiting) {
  const kind = kindOf(name);
  const verb = kind ? kind[isWaiting ? 3 : 2] : `${isWaiting ? "想用" : "正在用"} ${name}`;
  return about && kind !== ASKS ? `${verb} ${about}` : verb;
}

// src/view/logic/waiting.ts
var isAsking = (step) => step?.name === "AskUserQuestion";
var nameOf = ({ mine, owner }) => mine ? "你" : owner;
var waitsAt = ({ agent, doing }) => isClaude(agent) ? doing : null;
function waitsWords(session) {
  const [who, step] = [nameOf(session), waitsAt(session)];
  if (!step) return `在等${who}`;
  return isAsking(step) ? `AI 在问${who}` : `要${who}本人批准`;
}
function waitsHint(session) {
  const [{ mine, owner, inChat }, step] = [session, waitsAt(session)];
  const there = typeof inChat === "boolean" ? `到这个会话的${inChat ? "聊天" : "终端"}里` : "到 Orca 的这个会话里";
  if (isAsking(step)) return mine ? `${there}回答，它才往下做。` : `只有 ${owner} 能在自己的电脑上回答。知道答案的话，直接告诉他。`;
  if (!step) return mine ? `${there}看它在等什么。` : `只有 ${owner} 能在自己的电脑上处理，别人不能替。`;
  return mine ? `${there}点同意，它才往下做。` : `只有 ${owner} 能在自己的电脑上点同意，别人不能替。`;
}
var numbered = (words) => words.length > 1 ? words.map((one, at) => `${at + 1}. ${one}`).join(" ") : words[0] ?? "";
var asked = (asks) => numbered(asks.map(({ text }) => text).filter(Boolean));
function waitsSince(session) {
  const step = waitsAt(session);
  return step && !isDelegated(step) ? step.at : void 0;
}
function waitingLine(session, now) {
  const [who, { agent, doing }] = [nameOf(session), session];
  const [asks, at] = [doing?.asks ?? [], waitsSince(session)];
  const question = asked(asks);
  const choices = asks.every(({ options }) => options.length > 0) ? numbered(asks.map(({ options }) => options.join(" / "))) : "";
  return {
    text: question ? `AI 在问${who}：${question}` : isAsking(doing) ? `AI 有问题要问${who}` : `${isClaude(agent) ? `等${who}本人确认` : `在等${who}本人`}${doing ? `：${activity(doing, true)}` : ""}`,
    note: inSentences([choices && `可以选：${choices}`, at && `${ago(at, now)}开始等的`])
  };
}

// src/view/logic/composer.ts
function boxOf(session, draft) {
  const { agent, composer, owner, mine } = session;
  if (composer.kind === "none") return { kind: "none", text: noBox(composer.why, session, draft) };
  if (session.needsPlace && session.state === "closed") return { kind: "none", text: `这个会话没开着，它原来的文件夹不在了，可能删掉、改名或者挪走了，话送不进去。点上面的“在 Orca 里打开”，它会开在别的工作区里，再到那里接着说。${keptWords(draft)}` };
  const then = whatBecomesOf(session);
  const box = (line, about = "") => ({ kind: "box", line, about, placeholder: `写一句话，${SENDS}`, warning: lineBreakNote(draft, isInChat2(session)) });
  if (composer.kind === "own" && composer.waits) return box(`它在等你${isAsking(session.doing) ? "回答" : "批准"}。写了先排着，你处理完它就送进去。`);
  if (composer.kind === "direct" && composer.waits) return box(`它在等 ${owner} ${isAsking(session.doing) ? "回答" : "批准"}。你写的先排着，他处理完就送进去。`, "以你的名字发出。他处理完之前不会送进去，也不会被当成对这一步的回答。");
  if (mine) return box(then || `会送进你的 ${agent.name}。`);
  if (session.waitsForOwner) return box(`${owner} 停止了智能体。发出去先排着，等他点“继续”才会送进去。`);
  const isSaidAtOnce = asksNobody(session);
  return box(session.lastState ? then : `会送进 ${owner} 的 ${agent.name}，用他的电脑和额度${isSaidAtOnce ? `；${asksThere(session)}` : "。"}${then}`, `以你的名字发出。${isSaidAtOnce ? "" : asksThere(session)}`);
}
var isWritable = (rec) => rec.composer !== void 0 && boxOf({ ...rec, composer: rec.composer }, "").kind === "box";
var keptWords = (draft) => draft.trim() ? "你写了一半的话还留着。" : "";
var isInChat2 = ({ agent, inChat }) => Boolean(inChat) || !isClaude(agent);
var lineBreakNote = (draft, inChat = false) => !inChat && draft.trim().includes("\n") ? "发到终端里，换行会变成空格。" : "";
function noBox(why, { agent, owner, mine, doing }, draft) {
  const kept3 = keptWords(draft);
  if (why === "terminal") return `这个 ${agent.name} 会话正开在终端里，话送不进终端里的 ${agent.name}。${mine ? "关掉那个终端" : `请 ${owner} 关掉那个终端`}以后就能往里发话，它会自己在 Orca 的聊天里接着。${kept3}`;
  if (why === "far") return `这个 ${agent.name} 会话在经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话从这里送不进去。直接到那个终端里说。${kept3}`;
  if (why === "program") return "这个会话是程序自己跑的，只能看，不能往里发话。想接着做，点上面的“接管”。";
  if (why === "waiting" && isAsking(doing)) return `${mine ? "到你的会话里回答之后，才能往里发话。" : `只有 ${owner} 本人能回答，别人不能替他选，也不能往里发话。知道答案的话，直接告诉他。`}${kept3}`;
  if (why === "waiting") return `${mine ? "到你的会话里确认之后，才能往里发话。" : `只有 ${owner} 本人能确认，别人不能替他点，也不能往里发话。`}${kept3}`;
  if (why === "disconnected") return `那台电脑已经断开，话送不到。要发的话，${mine ? "先在“设置和成员 → 我的电脑”里重新连接它" : `请 ${owner} 重新连接那台电脑`}。${kept3}`;
  if (why === "old") return `${mine ? `你的 ${agent.name} 版本太旧，话从这里送不进终端。更新它` : `${owner} 的 ${agent.name} 版本太旧，话送不进他的终端。请他更新 ${agent.name}`}，或者在 Orca 里用聊天打开这个会话。${mine ? "直接到终端里说也行。" : ""}${kept3}`;
  if (why === "changed") return `${mine ? "你" : `${owner} `}改过 ${agent.name} 的快捷键（Ctrl+S 或者 Ctrl+X），话${mine ? "从这里送不进终端。改回来" : "送不进他的终端。请他改回来"}，或者在 Orca 里用聊天打开这个会话。${mine ? "直接到终端里说也行。" : ""}${kept3}`;
  if (why === "outside") return `${UNKNOWN_TO_ORCA.toOwner}。${kept3}`;
  if (why === "several") return `${SEVERAL.toOwner}。${kept3}`;
  return `只能看。要发话，请 ${owner} 在共享设置里选“${ROLES.edit.label}”。${kept3}`;
}
var asksThere = ({ state, lastState, mode }) => asksWords(lastState ? null : { isOpen: state !== "closed" && state !== "unknown", mode: mode ?? "" }, "他");
var asksNobody = ({ state, lastState, mode }) => !lastState && state !== "closed" && state !== "unknown" && mode === "bypassPermissions";
var TAKES_AT_WORK = ["bypassPermissions", "dontAsk"];
function whatBecomesOf(session) {
  const { agent, state, lastState, queues, mode } = session;
  if (lastState) return "那台电脑没连上，现在送不到。";
  if (queues) return "这一轮做完以后，按顺序送进去。";
  if (!isRunning(state)) return "";
  if (isInChat2(session)) return `${agent.name} 忙完这一步就会看到。`;
  return `${agent.name} 正在干活，${TAKES_AT_WORK.includes(mode ?? "") ? "也马上送进去，正在跑的命令不会停" : "可能要等它停下来才送进去"}。`;
}
var SENDS = "回车发送，Shift+回车换行";
var sendsOn = ({ key, ctrlKey, metaKey, shiftKey = false, altKey = false, isComposing }) => key === "Enter" && !isComposing && (ctrlKey || metaKey || !shiftKey && !altKey);
var MAX_LENGTH = 1e4;
var tooLong = (draft) => draft.length > MAX_LENGTH ? `超过一万字了，多了 ${draft.length - MAX_LENGTH} 个字。删掉一些才能发。` : "";
var canSend = (draft) => draft.trim() !== "" && draft.length <= MAX_LENGTH;
var draftOpened = (kept3 = "") => ({ text: kept3, fromBefore: kept3 !== "" });
var draftTyped = (text) => ({ text, fromBefore: false });
var draftNote = ({ fromBefore }) => fromBefore ? "这是你上次写了没发的话。" : "";
function draftUnder(drafts, rec) {
  const id = readAs(rec);
  return rec.ownId && id !== null && id !== rec.ownId && drafts[id] === void 0 && drafts[rec.ownId] !== void 0 ? rec.ownId : id;
}
var draftIn = (drafts, rec) => drafts[draftUnder(drafts, rec) ?? ""] ?? "";
var wasPrivate = (drafts, rec) => draftUnder(drafts, rec) !== readAs(rec);
function withDraft(drafts, sessionId, text) {
  const { [sessionId]: _2, ...others } = drafts;
  return text === "" ? others : { ...others, [sessionId]: text };
}
var withWordsBack = (draft, words) => ["", words.trim()].includes(draft.trim()) ? words : `${draft.trimEnd()}

${words}`;

// src/view/logic/jobs.ts
var DOING = { share: "正在共享", takeOver: "正在接管", connect: "正在连接", say: "正在送" };
var doingWords = (job) => job.work.kind === "takeOver" && job.waits ? WAITS_FOR_ALL : `${DOING[job.work.kind]}…`;
var goingOn = (jobs, kind, about) => jobs.find((job) => job.state === "running" && job.work.kind === kind && job.about === about);
function wordsOf3(job, choices = []) {
  const { title } = job.work;
  const name = title ? `「${title}」` : "";
  if (job.state === "failed") {
    const { kind, text } = job.failure ?? { kind: "failed", text: "没有做成" };
    const tone = kind === "unsure" ? "warn" : "danger";
    if (job.work.kind === "say") return { tone, text: kind === "unsure" ? `不确定发到${name}的那句话送到没有：${text}。先看一眼对话，再决定要不要重发` : `发到${name}的那句话没发出去：${text}` };
    if (job.work.kind === "connect") return { tone, text: `${name}没有连上：${text}` };
    const prompt = job.work.kind === "takeOver" ? job.result?.handedOff?.prompt : void 0;
    return { tone, text: `${name}${text}`, ...prompt && { prompt } };
  }
  if (job.work.kind === "share") {
    const { told, caution } = shareTold(title, job.result);
    return { tone: caution ? "warn" : "ok", text: `${told}${caution}` };
  }
  if (job.work.kind === "takeOver") {
    const { told, caution, prompt } = takenOverTold({ title }, choices, job);
    return { tone: caution ? "warn" : "ok", text: `${told}${caution}`, ...prompt && { prompt } };
  }
  if (job.work.kind === "connect") return { tone: "ok", text: `${name}已连接。` };
  return job.result.outcome === "repeated" ? { tone: "ok", text: `发到${name}的那句话之前已经送到了，没有再送一遍。` } : null;
}

// host/seen-by.mjs
function seenBy({ visibility, grants }, others) {
  if (visibility === "private") return "";
  const many = visibility === "team" ? others : grants?.length;
  if (many === 0) return "";
  if (visibility === "team") return many === void 0 ? "全团队" : `全团队 ${many} 个人`;
  return many === void 0 ? "同事" : ` ${many} 个人`;
}

// src/view/logic/people.ts
var NOTES_AT_END = /(?:\s*[(（\[【][^()（）\[\]【】]*[)）\]】])+\s*$/u;
var OF_A_NAME = /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
var lastIn = (text) => [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment).findLast((one) => OF_A_NAME.test(one));
var letterOf = (name) => lastIn(name.replace(NOTES_AT_END, "")) ?? lastIn(name) ?? "?";
var NAMED = 3;
var named = (names) => names.length > NAMED ? `${names.slice(0, 2).join("、")}等 ${names.length} 人` : names.join("、");
function hueOf(id) {
  let sum = 0;
  for (const char of id) sum = (sum * 31 + char.codePointAt(0)) % 360;
  return sum;
}

// src/view/logic/shared-with.ts
var passedOnWords = ({ id, ownId }) => !id && unsharedIn(ownId ?? "")?.hostId ? "这个会话没有共享，内容经过团队服务器转一下，不保存" : "";
function seenByMany({ id, ownerId, visibility, grants }, people) {
  return id ? seenBy({ visibility, grants }, people.length > 0 ? people.filter((one) => one.id !== ownerId).length : void 0) : "";
}
var twinWords = ({ id, hasTwin }) => !id && hasTwin ? "同一个会话在你的另一台电脑上共享着，这一份没有。在这一份里接着说，同事看到的就会变成这一份" : "";
function sharedWith({ visibility, role, grants }) {
  if (visibility === "private") return "只有我能看";
  const whoMay = (what) => named((grants ?? []).filter((grant) => grant.role === what).map(({ name = "一位同事" }) => name));
  if (visibility === "team") return role === "edit" ? "全团队能看、能发话" : ["全团队能看", whoMay("edit") && `${whoMay("edit")}能发话`].filter(Boolean).join("，");
  if (!grants) return "共享给了指定的同事";
  if (grants.length === 0) return "共享给的同事都离开了，现在只有我能看";
  const [writers, readers] = [whoMay("edit"), whoMay("view")];
  return [writers && `${writers}能发话`, readers && `${readers}能看`].filter(Boolean).join("，");
}

// src/view/logic/what-is-listed.ts
var readHere = ({ agents }) => agents.map((kind) => agentOf(kind).name).join("、");
function onlyRead({ orca }) {
  const only2 = "这里只有插件自己读到的会话，看不出哪些在 Orca 里开着";
  switch (orca.kind) {
    case "listed":
    case "elsewhere":
      return "";
    case "reading":
      return "Orca 还在找会话，找完会自己补到这里。";
    case "old":
      return `${only2}：你的 Orca 版本太旧，还不会把会话告诉插件。更新 Orca 以后再看。`;
    case "not_allowed":
      return `${only2}：Orca 没有允许这个插件看会话。到 Orca 左边的“插件”里批准以后再看。`;
    case "failed":
      return `${only2}：这次没能从 Orca 拿到会话（${orca.why}）。`;
  }
}
var namesOf = (others, how) => Object.entries(others).filter(([, { kind }]) => kind === how).map(([kind]) => agentOf(kind).name).join("、");
function aboutOthers({ agents, others, isOld: isOld2 = void 0 }, place2, name = "这台电脑") {
  const isHere2 = place2 === "local";
  const [notYet, off, blind] = ["old_server", "off", "no_database"].map((how) => namesOf(others, how));
  return [
    isOld2 && `${name}上的程序是旧版，只会读 ${readHere({ agents })} 的会话。到右上角的“设置和成员 → 我的电脑”里点“更新”，以后别的 AI 工具的会话也能在这里看到、共享。`,
    notYet && `团队服务器更新以后才能共享 ${notYet} 的会话${isHere2 ? "" : `，${name}上的到那时才列得出来`}。`,
    off && `团队服务器上共享 ${off} 会话这一块被管理员关掉了，现在不能共享${isHere2 ? "" : "，这里也列不出来"}。`,
    blind && `${name}上有 ${blind} 的会话，但是读不了：它们存在数据库里，要 Node 22.13 或更新的版本。${isHere2 ? "更新 Orca 以后再看。" : "那台电脑装上以后，断开再连接一次。"}`,
    ...Object.entries(others).map(([kind, how]) => how.kind === "read" && how.unreadable > 0 ? `${name === "这台电脑" ? "" : `${name}上`}还有 ${how.unreadable} 个 ${agentOf(kind).name} 会话这里读不了，不能共享，里面可能有程序自己跑的：它们是压缩起来存的，要 Node 22.15 或更新的版本才打得开。${isHere2 ? "更新 Orca 以后再看。" : "那台电脑装上以后，断开再连接一次。"}` : "")
  ].filter((words) => Boolean(words));
}
function whyNotOpened({ state, inChat, noWay }) {
  if (isOpen(state) || inChat) return null;
  if (noWay === "gone") return { words: "文件夹不在了", why: "它原来的文件夹不在了，可能删掉、改名或者挪走了。" };
  if (noWay === "whole") return { words: "文件夹太大", why: "它的文件夹是整个主文件夹或者整个盘，不会自己加到 Orca。" };
  return null;
}

// src/view/logic/offers.ts
var IN_ORCA = "在 Orca 里打开";
var OPENING = "正在打开…";
function sharing({ state, acts }, rec) {
  const uploading = rec.own && goingOn(state.jobs, "share", `${rec.own.hostId}/${rec.own.id}`);
  return { name: isShared(rec) ? "共享设置" : "共享", act: () => acts.openDialog({ kind: "share", key: rec.key }), going: uploading ? doingWords(uploading) : "" };
}
function talking({ acts }, rec) {
  if (!rec.canOpen) return null;
  return { name: IN_ORCA, hint: isWritable(rec) && !rec.mine ? `在你的 Orca 里打开，发的话在 ${rec.owner} 的电脑上做` : "在你的 Orca 里打开这个会话", act: () => acts.talkIn(rec.key), going: "" };
}
var takingOver = ({ acts }, rec) => ({ name: TAKE_OVER, hint: takeOverHint(rec), act: () => acts.openDialog({ kind: "takeOver", key: rec.key }), going: "" });
var hasWayInOrca = (rec) => isOnlyListed(rec) ? passedOnWords(rec) === "" : Boolean(rec.here);
function showing({ state, acts }, rec) {
  const { key } = rec;
  if (!hasWayInOrca(rec)) return null;
  const act = () => acts.openSession(key);
  const isGoing = state.showing.includes(key);
  return { name: IN_ORCA, hint: isOpen(rec.state) ? "它在 Orca 里开着，切到它那里" : "在 Orca 里打开这个会话，接着用", act, going: isGoing ? OPENING : "" };
}
function whereElse({ state }, { own, here }) {
  if (!own || here !== false) return "";
  const name = state.computers.value?.find(({ hostId }) => hostId === own.hostId)?.name;
  return `它在你的另一台电脑${name ? `「${name}」` : ""}上，到那边打开`;
}
function confirming(app, rec) {
  if (!rec.mine || rec.state !== "waiting") return null;
  const goTo = rec.isAt && { act: () => void app.acts.goToWaiting(rec.key), going: "" };
  const show = goTo ?? (whyNotOpened(rec) ? null : showing(app, rec));
  return show && { ...show, name: isAsking(rec.doing) ? "去回答" : isClaude(rec.agent) ? "去批准" : "去看看", hint: waitsHint(rec) };
}
var STOP_SHARING = "停止共享";
var clearing = ({ acts }) => ({ name: "清除筛选", act: () => acts.narrow({ ownerId: void 0, project: void 0, agent: void 0 }), going: "" });
function offersFor(computer, { state, acts }) {
  const { place: place2, hostId, name, online, outdated, needsFolder } = computer;
  const isReached = place2 !== "local" && !hasOwnOrca(computer);
  const connecting = goingOn(state.jobs, "connect", place2);
  const connect = () => void acts.begin({ kind: "connect", title: name, place: place2 });
  const isDisconnecting = state.settings.doing.includes(`disconnect ${place2}`);
  return {
    connect: !online && !needsFolder && (isReached || !state.status.value.connects) ? { name: "连接", act: connect, going: connecting ? doingWords(connecting) : "" } : null,
    disconnect: hostId && (isReached || hasOwnOrca(computer) && !online) ? { name: "断开", hint: "断开后，这个系统账号可以给别的同事连接", act: () => acts.openDialog({ kind: "disconnect", place: place2 }), going: isDisconnecting ? "正在断开…" : "" } : null,
    update: outdated ? { name: "更新", hint: "重新连接一次，换成新版程序；会话不受影响", act: connect, going: connecting ? "正在更新…" : "" } : null
  };
}

// src/view/logic/own-keys.ts
function movedTo(records, key) {
  const shared = sharedKeyOf(key);
  const then = records[key]?.goesOnAs;
  if (then && records[then]) return then;
  if (shared === key) {
    const rec = records[key];
    if (!rec && key.includes("/")) return Object.values(records).find((one) => sharedKeyOf(one.key) === key && unsharedIn(one.ownId ?? "")?.hostId === null || one.was?.some((before) => keyOfOwn(one.ownerId, before) === key))?.key ?? null;
    return rec?.own && rec.ownId && !rec.id ? keyOfOwn(rec.ownerId, rec.own.id, rec.own.hostId) : null;
  }
  const there = records[shared];
  return there?.id && there.own && keyOfOwn(there.ownerId, there.own.id, there.own.hostId) === key ? shared : null;
}
function pointingOn(records, rows) {
  const before = rows.flatMap(({ key, ownerId, was = [] }) => was.flatMap((name) => Object.keys(records).filter((one) => sharedKeyOf(one) === keyOfOwn(ownerId, name) && !records[one].id && records[one].goesOnAs !== key).map((one) => [one, { ...records[one], goesOnAs: key }])));
  return before.length === 0 ? records : { ...records, ...Object.fromEntries(before) };
}
var withDraft2 = (drafts, from2, to) => {
  const [before, now] = [from2.ownId ?? "", to.ownId ?? to.id ?? ""];
  return drafts[before] && now && drafts[now] === void 0 ? { ...drafts, [now]: drafts[before] } : drafts;
};
function withKey({ records, mine, own, marks, drafts, dialog, open, opened: opened4 }, from2, to) {
  const { [from2]: rec, ...others } = records;
  const { [from2]: mark2, ...otherMarks } = marks;
  const now = (keys) => [...new Set(keys.map((key) => key === from2 ? to : key))];
  return {
    records: { ...others, ...!records[to]?.id && rec && !(rec.goesOnAs && records[to]) && { [to]: { ...rec, key: to } } },
    drafts: rec?.goesOnAs && records[to] ? withDraft2(drafts, rec, records[to]) : drafts,
    mine: Object.fromEntries(Object.entries(mine).map(([place2, read]) => [place2, read.value ? { ...read, value: { ...read.value, keys: now(read.value.keys) } } : read])),
    own: { ...own, older: Object.fromEntries(Object.entries(own.older).map(([place2, older]) => [place2, { ...older, keys: now(older.keys) }])) },
    marks: { ...otherMarks, ...mark2 && { [to]: mark2 } },
    open: open === from2 ? to : open,
    opened: opened4?.key === from2 ? { ...opened4, key: to } : opened4,
    dialog: dialog && "key" in dialog && dialog.key === from2 ? { ...dialog, key: to } : dialog
  };
}

// host/message.mjs
function signatureOf(message) {
  const [, name, words] = /^【([^】]+)】([\s\S]*)$/.exec(message) ?? [];
  return name ? { name, words } : null;
}

// src/view/news.ts
var REMEMBERED = 300;
function hasNews(rec, { seen, status }) {
  if (rec.mine || isAtWork(rec) || rec.updatedAt <= (seen[rec.key] ?? Infinity)) return false;
  return rec.preview?.from !== "person" || signatureOf(rec.preview.text)?.name !== status.value?.me?.name;
}
function saw({ set }, key) {
  set(({ records: { [key]: rec }, seen: { [key]: _2, ...others } }) => rec ? { seen: Object.fromEntries([...Object.entries(others), [key, rec.updatedAt]].slice(-REMEMBERED)) } : {});
}
function watchWhatIsSeen(store, sight) {
  store.watch(() => {
    if (!sight.isInSight()) return;
    const { opened: opened4, records, seen } = store.get();
    const rec = opened4?.conversation.value && opened4.following.atNewest ? records[opened4.key] : void 0;
    if (!rec || rec.updatedAt <= (seen[rec.key] ?? -Infinity)) return;
    saw(store, rec.key);
  });
}

// src/view/lib/preact-htm.mjs
var e;
var n;
var _;
var t;
var o;
var r;
var u;
var l = {};
var i = [];
var c = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i;
function s(e2, n2) {
  for (var _2 in n2) e2[_2] = n2[_2];
  return e2;
}
function f(e2) {
  var n2 = e2.parentNode;
  n2 && n2.removeChild(e2);
}
function a(n2, _2, t2) {
  var o2, r2, u2, l2 = {};
  for (u2 in _2) "key" == u2 ? o2 = _2[u2] : "ref" == u2 ? r2 = _2[u2] : l2[u2] = _2[u2];
  if (arguments.length > 2 && (l2.children = arguments.length > 3 ? e.call(arguments, 2) : t2), "function" == typeof n2 && null != n2.defaultProps) for (u2 in n2.defaultProps) void 0 === l2[u2] && (l2[u2] = n2.defaultProps[u2]);
  return p(n2, l2, o2, r2, null);
}
function p(e2, t2, o2, r2, u2) {
  var l2 = { type: e2, props: t2, key: o2, ref: r2, __k: null, __: null, __b: 0, __e: null, __d: void 0, __c: null, __h: null, constructor: void 0, __v: null == u2 ? ++_ : u2 };
  return null != n.vnode && n.vnode(l2), l2;
}
function h(e2) {
  return e2.children;
}
function d(e2, n2) {
  this.props = e2, this.context = n2;
}
function v(e2, n2) {
  if (null == n2) return e2.__ ? v(e2.__, e2.__.__k.indexOf(e2) + 1) : null;
  for (var _2; n2 < e2.__k.length; n2++) if (null != (_2 = e2.__k[n2]) && null != _2.__e) return _2.__e;
  return "function" == typeof e2.type ? v(e2) : null;
}
function y(e2) {
  var n2, _2;
  if (null != (e2 = e2.__) && null != e2.__c) {
    for (e2.__e = e2.__c.base = null, n2 = 0; n2 < e2.__k.length; n2++) if (null != (_2 = e2.__k[n2]) && null != _2.__e) {
      e2.__e = e2.__c.base = _2.__e;
      break;
    }
    return y(e2);
  }
}
function m(e2) {
  (!e2.__d && (e2.__d = true) && t.push(e2) && !g.__r++ || r !== n.debounceRendering) && ((r = n.debounceRendering) || o)(g);
}
function g() {
  for (var e2; g.__r = t.length; ) e2 = t.sort(function(e3, n2) {
    return e3.__v.__b - n2.__v.__b;
  }), t = [], e2.some(function(e3) {
    var n2, _2, t2, o2, r2, u2;
    e3.__d && (r2 = (o2 = (n2 = e3).__v).__e, (u2 = n2.__P) && (_2 = [], (t2 = s({}, o2)).__v = o2.__v + 1, P(u2, o2, t2, n2.__n, void 0 !== u2.ownerSVGElement, null != o2.__h ? [r2] : null, _2, null == r2 ? v(o2) : r2, o2.__h), D(_2, o2), o2.__e != r2 && y(o2)));
  });
}
function k(e2, n2, _2, t2, o2, r2, u2, c2, s2, f2) {
  var a2, d2, y2, m2, g2, k2, x2, H2 = t2 && t2.__k || i, E2 = H2.length;
  for (_2.__k = [], a2 = 0; a2 < n2.length; a2++) if (null != (m2 = _2.__k[a2] = null == (m2 = n2[a2]) || "boolean" == typeof m2 ? null : "string" == typeof m2 || "number" == typeof m2 || "bigint" == typeof m2 ? p(null, m2, null, null, m2) : Array.isArray(m2) ? p(h, { children: m2 }, null, null, null) : m2.__b > 0 ? p(m2.type, m2.props, m2.key, null, m2.__v) : m2)) {
    if (m2.__ = _2, m2.__b = _2.__b + 1, null === (y2 = H2[a2]) || y2 && m2.key == y2.key && m2.type === y2.type) H2[a2] = void 0;
    else for (d2 = 0; d2 < E2; d2++) {
      if ((y2 = H2[d2]) && m2.key == y2.key && m2.type === y2.type) {
        H2[d2] = void 0;
        break;
      }
      y2 = null;
    }
    P(e2, m2, y2 = y2 || l, o2, r2, u2, c2, s2, f2), g2 = m2.__e, (d2 = m2.ref) && y2.ref != d2 && (x2 || (x2 = []), y2.ref && x2.push(y2.ref, null, m2), x2.push(d2, m2.__c || g2, m2)), null != g2 ? (null == k2 && (k2 = g2), "function" == typeof m2.type && null != m2.__k && m2.__k === y2.__k ? m2.__d = s2 = b(m2, s2, e2) : s2 = C(e2, m2, y2, H2, g2, s2), f2 || "option" !== _2.type ? "function" == typeof _2.type && (_2.__d = s2) : e2.value = "") : s2 && y2.__e == s2 && s2.parentNode != e2 && (s2 = v(y2));
  }
  for (_2.__e = k2, a2 = E2; a2--; ) null != H2[a2] && ("function" == typeof _2.type && null != H2[a2].__e && H2[a2].__e == _2.__d && (_2.__d = v(t2, a2 + 1)), U(H2[a2], H2[a2]));
  if (x2) for (a2 = 0; a2 < x2.length; a2++) T(x2[a2], x2[++a2], x2[++a2]);
}
function b(e2, n2, _2) {
  var t2, o2;
  for (t2 = 0; t2 < e2.__k.length; t2++) (o2 = e2.__k[t2]) && (o2.__ = e2, n2 = "function" == typeof o2.type ? b(o2, n2, _2) : C(_2, o2, o2, e2.__k, o2.__e, n2));
  return n2;
}
function C(e2, n2, _2, t2, o2, r2) {
  var u2, l2, i2;
  if (void 0 !== n2.__d) u2 = n2.__d, n2.__d = void 0;
  else if (null == _2 || o2 != r2 || null == o2.parentNode) e: if (null == r2 || r2.parentNode !== e2) e2.appendChild(o2), u2 = null;
  else {
    for (l2 = r2, i2 = 0; (l2 = l2.nextSibling) && i2 < t2.length; i2 += 2) if (l2 == o2) break e;
    e2.insertBefore(o2, r2), u2 = r2;
  }
  return void 0 !== u2 ? u2 : o2.nextSibling;
}
function x(e2, n2, _2) {
  "-" === n2[0] ? e2.setProperty(n2, _2) : e2[n2] = null == _2 ? "" : "number" != typeof _2 || c.test(n2) ? _2 : _2 + "px";
}
function H(e2, n2, _2, t2, o2) {
  var r2;
  e: if ("style" === n2) if ("string" == typeof _2) e2.style.cssText = _2;
  else {
    if ("string" == typeof t2 && (e2.style.cssText = t2 = ""), t2) for (n2 in t2) _2 && n2 in _2 || x(e2.style, n2, "");
    if (_2) for (n2 in _2) t2 && _2[n2] === t2[n2] || x(e2.style, n2, _2[n2]);
  }
  else if ("o" === n2[0] && "n" === n2[1]) r2 = n2 !== (n2 = n2.replace(/Capture$/, "")), n2 = n2.toLowerCase() in e2 ? n2.toLowerCase().slice(2) : n2.slice(2), e2.l || (e2.l = {}), e2.l[n2 + r2] = _2, _2 ? t2 || e2.addEventListener(n2, r2 ? S : E, r2) : e2.removeEventListener(n2, r2 ? S : E, r2);
  else if ("dangerouslySetInnerHTML" !== n2) {
    if (o2) n2 = n2.replace(/xlink[H:h]/, "h").replace(/sName$/, "s");
    else if ("href" !== n2 && "list" !== n2 && "form" !== n2 && "tabIndex" !== n2 && "download" !== n2 && n2 in e2) try {
      e2[n2] = null == _2 ? "" : _2;
      break e;
    } catch (e3) {
    }
    "function" == typeof _2 || (null != _2 && (false !== _2 || "a" === n2[0] && "r" === n2[1]) ? e2.setAttribute(n2, _2) : e2.removeAttribute(n2));
  }
}
function E(e2) {
  this.l[e2.type + false](n.event ? n.event(e2) : e2);
}
function S(e2) {
  this.l[e2.type + true](n.event ? n.event(e2) : e2);
}
function P(e2, _2, t2, o2, r2, u2, l2, i2, c2) {
  var f2, a2, p2, v2, y2, m2, g2, b2, C2, x2, H2, E2 = _2.type;
  if (void 0 !== _2.constructor) return null;
  null != t2.__h && (c2 = t2.__h, i2 = _2.__e = t2.__e, _2.__h = null, u2 = [i2]), (f2 = n.__b) && f2(_2);
  try {
    e: if ("function" == typeof E2) {
      if (b2 = _2.props, C2 = (f2 = E2.contextType) && o2[f2.__c], x2 = f2 ? C2 ? C2.props.value : f2.__ : o2, t2.__c ? g2 = (a2 = _2.__c = t2.__c).__ = a2.__E : ("prototype" in E2 && E2.prototype.render ? _2.__c = a2 = new E2(b2, x2) : (_2.__c = a2 = new d(b2, x2), a2.constructor = E2, a2.render = A), C2 && C2.sub(a2), a2.props = b2, a2.state || (a2.state = {}), a2.context = x2, a2.__n = o2, p2 = a2.__d = true, a2.__h = []), null == a2.__s && (a2.__s = a2.state), null != E2.getDerivedStateFromProps && (a2.__s == a2.state && (a2.__s = s({}, a2.__s)), s(a2.__s, E2.getDerivedStateFromProps(b2, a2.__s))), v2 = a2.props, y2 = a2.state, p2) null == E2.getDerivedStateFromProps && null != a2.componentWillMount && a2.componentWillMount(), null != a2.componentDidMount && a2.__h.push(a2.componentDidMount);
      else {
        if (null == E2.getDerivedStateFromProps && b2 !== v2 && null != a2.componentWillReceiveProps && a2.componentWillReceiveProps(b2, x2), !a2.__e && null != a2.shouldComponentUpdate && false === a2.shouldComponentUpdate(b2, a2.__s, x2) || _2.__v === t2.__v) {
          a2.props = b2, a2.state = a2.__s, _2.__v !== t2.__v && (a2.__d = false), a2.__v = _2, _2.__e = t2.__e, _2.__k = t2.__k, _2.__k.forEach(function(e3) {
            e3 && (e3.__ = _2);
          }), a2.__h.length && l2.push(a2);
          break e;
        }
        null != a2.componentWillUpdate && a2.componentWillUpdate(b2, a2.__s, x2), null != a2.componentDidUpdate && a2.__h.push(function() {
          a2.componentDidUpdate(v2, y2, m2);
        });
      }
      a2.context = x2, a2.props = b2, a2.state = a2.__s, (f2 = n.__r) && f2(_2), a2.__d = false, a2.__v = _2, a2.__P = e2, f2 = a2.render(a2.props, a2.state, a2.context), a2.state = a2.__s, null != a2.getChildContext && (o2 = s(s({}, o2), a2.getChildContext())), p2 || null == a2.getSnapshotBeforeUpdate || (m2 = a2.getSnapshotBeforeUpdate(v2, y2)), H2 = null != f2 && f2.type === h && null == f2.key ? f2.props.children : f2, k(e2, Array.isArray(H2) ? H2 : [H2], _2, t2, o2, r2, u2, l2, i2, c2), a2.base = _2.__e, _2.__h = null, a2.__h.length && l2.push(a2), g2 && (a2.__E = a2.__ = null), a2.__e = false;
    } else null == u2 && _2.__v === t2.__v ? (_2.__k = t2.__k, _2.__e = t2.__e) : _2.__e = w(t2.__e, _2, t2, o2, r2, u2, l2, c2);
    (f2 = n.diffed) && f2(_2);
  } catch (e3) {
    _2.__v = null, (c2 || null != u2) && (_2.__e = i2, _2.__h = !!c2, u2[u2.indexOf(i2)] = null), n.__e(e3, _2, t2);
  }
}
function D(e2, _2) {
  n.__c && n.__c(_2, e2), e2.some(function(_3) {
    try {
      e2 = _3.__h, _3.__h = [], e2.some(function(e3) {
        e3.call(_3);
      });
    } catch (e3) {
      n.__e(e3, _3.__v);
    }
  });
}
function w(n2, _2, t2, o2, r2, u2, i2, c2) {
  var s2, a2, p2, h2 = t2.props, d2 = _2.props, y2 = _2.type, m2 = 0;
  if ("svg" === y2 && (r2 = true), null != u2) {
    for (; m2 < u2.length; m2++) if ((s2 = u2[m2]) && (s2 === n2 || (y2 ? s2.localName == y2 : 3 == s2.nodeType))) {
      n2 = s2, u2[m2] = null;
      break;
    }
  }
  if (null == n2) {
    if (null === y2) return document.createTextNode(d2);
    n2 = r2 ? document.createElementNS("http://www.w3.org/2000/svg", y2) : document.createElement(y2, d2.is && d2), u2 = null, c2 = false;
  }
  if (null === y2) h2 === d2 || c2 && n2.data === d2 || (n2.data = d2);
  else {
    if (u2 = u2 && e.call(n2.childNodes), a2 = (h2 = t2.props || l).dangerouslySetInnerHTML, p2 = d2.dangerouslySetInnerHTML, !c2) {
      if (null != u2) for (h2 = {}, m2 = 0; m2 < n2.attributes.length; m2++) h2[n2.attributes[m2].name] = n2.attributes[m2].value;
      (p2 || a2) && (p2 && (a2 && p2.__html == a2.__html || p2.__html === n2.innerHTML) || (n2.innerHTML = p2 && p2.__html || ""));
    }
    if ((function(e2, n3, _3, t3, o3) {
      var r3;
      for (r3 in _3) "children" === r3 || "key" === r3 || r3 in n3 || H(e2, r3, null, _3[r3], t3);
      for (r3 in n3) o3 && "function" != typeof n3[r3] || "children" === r3 || "key" === r3 || "value" === r3 || "checked" === r3 || _3[r3] === n3[r3] || H(e2, r3, n3[r3], _3[r3], t3);
    })(n2, d2, h2, r2, c2), p2) _2.__k = [];
    else if (m2 = _2.props.children, k(n2, Array.isArray(m2) ? m2 : [m2], _2, t2, o2, r2 && "foreignObject" !== y2, u2, i2, u2 ? u2[0] : t2.__k && v(t2, 0), c2), null != u2) for (m2 = u2.length; m2--; ) null != u2[m2] && f(u2[m2]);
    c2 || ("value" in d2 && void 0 !== (m2 = d2.value) && (m2 !== n2.value || "progress" === y2 && !m2) && H(n2, "value", m2, h2.value, false), "checked" in d2 && void 0 !== (m2 = d2.checked) && m2 !== n2.checked && H(n2, "checked", m2, h2.checked, false));
  }
  return n2;
}
function T(e2, _2, t2) {
  try {
    "function" == typeof e2 ? e2(_2) : e2.current = _2;
  } catch (e3) {
    n.__e(e3, t2);
  }
}
function U(e2, _2, t2) {
  var o2, r2;
  if (n.unmount && n.unmount(e2), (o2 = e2.ref) && (o2.current && o2.current !== e2.__e || T(o2, null, _2)), null != (o2 = e2.__c)) {
    if (o2.componentWillUnmount) try {
      o2.componentWillUnmount();
    } catch (e3) {
      n.__e(e3, _2);
    }
    o2.base = o2.__P = null;
  }
  if (o2 = e2.__k) for (r2 = 0; r2 < o2.length; r2++) o2[r2] && U(o2[r2], _2, "function" != typeof e2.type);
  t2 || null == e2.__e || f(e2.__e), e2.__e = e2.__d = void 0;
}
function A(e2, n2, _2) {
  return this.constructor(e2, _2);
}
function M(_2, t2, o2) {
  var r2, u2, i2;
  n.__ && n.__(_2, t2), u2 = (r2 = "function" == typeof o2) ? null : o2 && o2.__k || t2.__k, i2 = [], P(t2, _2 = (!r2 && o2 || t2).__k = a(h, null, [_2]), u2 || l, l, void 0 !== t2.ownerSVGElement, !r2 && o2 ? [o2] : u2 ? null : t2.firstChild ? e.call(t2.childNodes) : null, i2, !r2 && o2 ? o2 : u2 ? u2.__e : t2.firstChild, r2), D(i2, _2);
}
e = i.slice, n = { __e: function(e2, n2) {
  for (var _2, t2, o2; n2 = n2.__; ) if ((_2 = n2.__c) && !_2.__) try {
    if ((t2 = _2.constructor) && null != t2.getDerivedStateFromError && (_2.setState(t2.getDerivedStateFromError(e2)), o2 = _2.__d), null != _2.componentDidCatch && (_2.componentDidCatch(e2), o2 = _2.__d), o2) return _2.__E = _2;
  } catch (n3) {
    e2 = n3;
  }
  throw e2;
} }, _ = 0, d.prototype.setState = function(e2, n2) {
  var _2;
  _2 = null != this.__s && this.__s !== this.state ? this.__s : this.__s = s({}, this.state), "function" == typeof e2 && (e2 = e2(s({}, _2), this.props)), e2 && s(_2, e2), null != e2 && this.__v && (n2 && this.__h.push(n2), m(this));
}, d.prototype.forceUpdate = function(e2) {
  this.__v && (this.__e = true, e2 && this.__h.push(e2), m(this));
}, d.prototype.render = h, t = [], o = "function" == typeof Promise ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, g.__r = 0, u = 0;
var L;
var N;
var W;
var R = 0;
var I = [];
var O = n.__b;
var V = n.__r;
var q = n.diffed;
var B = n.__c;
var $ = n.unmount;
function j(e2, _2) {
  n.__h && n.__h(N, e2, R || _2), R = 0;
  var t2 = N.__H || (N.__H = { __: [], __h: [] });
  return e2 >= t2.__.length && t2.__.push({}), t2.__[e2];
}
function G(e2) {
  return R = 1, z(ie, e2);
}
function z(e2, n2, _2) {
  var t2 = j(L++, 2);
  return t2.t = e2, t2.__c || (t2.__ = [_2 ? _2(n2) : ie(void 0, n2), function(e3) {
    var n3 = t2.t(t2.__[0], e3);
    t2.__[0] !== n3 && (t2.__ = [n3, t2.__[1]], t2.__c.setState({}));
  }], t2.__c = N), t2.__;
}
function J(e2, _2) {
  var t2 = j(L++, 3);
  !n.__s && le(t2.__H, _2) && (t2.__ = e2, t2.__H = _2, N.__H.__h.push(t2));
}
function K(e2, _2) {
  var t2 = j(L++, 4);
  !n.__s && le(t2.__H, _2) && (t2.__ = e2, t2.__H = _2, N.__h.push(t2));
}
function Q(e2) {
  return R = 5, Y(function() {
    return { current: e2 };
  }, []);
}
function Y(e2, n2) {
  var _2 = j(L++, 7);
  return le(_2.__H, n2) && (_2.__ = e2(), _2.__H = n2, _2.__h = e2), _2.__;
}
function _e(e2) {
  var n2 = j(L++, 10), _2 = G();
  return n2.__ = e2, N.componentDidCatch || (N.componentDidCatch = function(e3) {
    n2.__ && n2.__(e3), _2[1](e3);
  }), [_2[0], function() {
    _2[1](void 0);
  }];
}
function te() {
  I.forEach(function(e2) {
    if (e2.__P) try {
      e2.__H.__h.forEach(re), e2.__H.__h.forEach(ue), e2.__H.__h = [];
    } catch (_2) {
      e2.__H.__h = [], n.__e(_2, e2.__v);
    }
  }), I = [];
}
n.__b = function(e2) {
  N = null, O && O(e2);
}, n.__r = function(e2) {
  V && V(e2), L = 0;
  var n2 = (N = e2.__c).__H;
  n2 && (n2.__h.forEach(re), n2.__h.forEach(ue), n2.__h = []);
}, n.diffed = function(e2) {
  q && q(e2);
  var _2 = e2.__c;
  _2 && _2.__H && _2.__H.__h.length && (1 !== I.push(_2) && W === n.requestAnimationFrame || ((W = n.requestAnimationFrame) || function(e3) {
    var n2, _3 = function() {
      clearTimeout(t2), oe && cancelAnimationFrame(n2), setTimeout(e3);
    }, t2 = setTimeout(_3, 100);
    oe && (n2 = requestAnimationFrame(_3));
  })(te)), N = void 0;
}, n.__c = function(e2, _2) {
  _2.some(function(e3) {
    try {
      e3.__h.forEach(re), e3.__h = e3.__h.filter(function(e4) {
        return !e4.__ || ue(e4);
      });
    } catch (t2) {
      _2.some(function(e4) {
        e4.__h && (e4.__h = []);
      }), _2 = [], n.__e(t2, e3.__v);
    }
  }), B && B(e2, _2);
}, n.unmount = function(e2) {
  $ && $(e2);
  var _2 = e2.__c;
  if (_2 && _2.__H) try {
    _2.__H.__.forEach(re);
  } catch (e3) {
    n.__e(e3, _2.__v);
  }
};
var oe = "function" == typeof requestAnimationFrame;
function re(e2) {
  var n2 = N;
  "function" == typeof e2.__c && e2.__c(), N = n2;
}
function ue(e2) {
  var n2 = N;
  e2.__c = e2.__(), N = n2;
}
function le(e2, n2) {
  return !e2 || e2.length !== n2.length || n2.some(function(n3, _2) {
    return n3 !== e2[_2];
  });
}
function ie(e2, n2) {
  return "function" == typeof n2 ? n2(e2) : n2;
}
var ce = function(e2, n2, _2, t2) {
  var o2;
  n2[0] = 0;
  for (var r2 = 1; r2 < n2.length; r2++) {
    var u2 = n2[r2++], l2 = n2[r2] ? (n2[0] |= u2 ? 1 : 2, _2[n2[r2++]]) : n2[++r2];
    3 === u2 ? t2[0] = l2 : 4 === u2 ? t2[1] = Object.assign(t2[1] || {}, l2) : 5 === u2 ? (t2[1] = t2[1] || {})[n2[++r2]] = l2 : 6 === u2 ? t2[1][n2[++r2]] += l2 + "" : u2 ? (o2 = e2.apply(l2, ce(e2, l2, _2, ["", null])), t2.push(o2), l2[0] ? n2[0] |= 2 : (n2[r2 - 2] = 0, n2[r2] = o2)) : t2.push(l2);
  }
  return t2;
};
var se = /* @__PURE__ */ new Map();
var fe = function(e2) {
  var n2 = se.get(this);
  return n2 || (n2 = /* @__PURE__ */ new Map(), se.set(this, n2)), (n2 = ce(this, n2.get(e2) || (n2.set(e2, n2 = (function(e3) {
    for (var n3, _2, t2 = 1, o2 = "", r2 = "", u2 = [0], l2 = function(e4) {
      1 === t2 && (e4 || (o2 = o2.replace(/^\s*\n\s*|\s*\n\s*$/g, ""))) ? u2.push(0, e4, o2) : 3 === t2 && (e4 || o2) ? (u2.push(3, e4, o2), t2 = 2) : 2 === t2 && "..." === o2 && e4 ? u2.push(4, e4, 0) : 2 === t2 && o2 && !e4 ? u2.push(5, 0, true, o2) : t2 >= 5 && ((o2 || !e4 && 5 === t2) && (u2.push(t2, 0, o2, _2), t2 = 6), e4 && (u2.push(t2, e4, 0, _2), t2 = 6)), o2 = "";
    }, i2 = 0; i2 < e3.length; i2++) {
      i2 && (1 === t2 && l2(), l2(i2));
      for (var c2 = 0; c2 < e3[i2].length; c2++) n3 = e3[i2][c2], 1 === t2 ? "<" === n3 ? (l2(), u2 = [u2], t2 = 3) : o2 += n3 : 4 === t2 ? "--" === o2 && ">" === n3 ? (t2 = 1, o2 = "") : o2 = n3 + o2[0] : r2 ? n3 === r2 ? r2 = "" : o2 += n3 : '"' === n3 || "'" === n3 ? r2 = n3 : ">" === n3 ? (l2(), t2 = 1) : t2 && ("=" === n3 ? (t2 = 5, _2 = o2, o2 = "") : "/" === n3 && (t2 < 5 || ">" === e3[i2][c2 + 1]) ? (l2(), 3 === t2 && (u2 = u2[0]), t2 = u2, (u2 = u2[0]).push(2, 0, t2), t2 = 0) : " " === n3 || "	" === n3 || "\n" === n3 || "\r" === n3 ? (l2(), t2 = 2) : o2 += n3), 3 === t2 && "!--" === o2 && (t2 = 4, u2 = u2[0]);
    }
    return l2(), u2;
  })(e2)), n2), arguments, [])).length > 1 ? n2 : n2[0];
}.bind(a);

// src/view/shell/page.ts
var keyOfBeside = ({ page: page2, kind, id }) => `${page2} ${kind} ${id}`;
function needsOf(needs, name) {
  return {
    ...needs,
    get: () => needs.get()[name],
    set: (change) => needs.set((all) => ({ [name]: { ...all[name], ...typeof change === "function" ? change(all[name]) : change } }))
  };
}
function definePage(def) {
  const { id, name, block: block2, label, isAcross, halfOf, settings } = def;
  const stateIn = ({ pageStates }) => ({ ...def.initial, ...pageStates[id] });
  return {
    id,
    name,
    block: block2,
    kept: def.kept ?? [],
    initial: def.initial,
    start({ store, asker, clock, tell, tellHere, isShown, around: around2 }) {
      const isIn = () => Boolean(store.get().status.value?.me);
      const acts = def.createActs({
        get: () => stateIn(store.get()),
        set(change) {
          if (!isIn()) return;
          store.set((all) => {
            const now2 = stateIn(all);
            return { pageStates: { ...all.pageStates, [id]: { ...now2, ...typeof change === "function" ? change(now2) : change } } };
          });
        },
        ask: asker.ask,
        askWithLast: asker.askWithLast,
        openLink: asker.openLink,
        clock,
        tell,
        tellHere,
        panel: store.get,
        isShown: () => isShown(id),
        around: around2
      });
      const ownIn = (state) => ({ state: stateIn(state), acts });
      const now = () => ownIn(store.get());
      const draw = (Part2, app, half, more = {}) => Part2 ? fe`<${Part2} app=${app} own=${ownIn(app.state)} half=${half} ...${more} />` : null;
      return {
        id,
        name,
        block: block2,
        label,
        isAcross,
        halfOf,
        halves: (state) => def.halves(ownIn(state)),
        hasDot: (state) => def.hasDot?.(ownIn(state)) ?? false,
        todo: (app) => def.todo?.(ownIn(app.state), app) ?? [],
        rows: (app) => def.rows?.(ownIn(app.state), app) ?? [],
        first: (app) => def.first?.(ownIn(app.state), app) ?? null,
        read: async (half, isAsked) => def.read?.(now(), half, isAsked),
        readTodo: async () => def.readTodo?.(now()),
        settings: settings ? { name: settings.name, half: settings.half, needsLook: (state) => settings.needsLook?.(ownIn(state)) ?? false, read: async () => settings.read?.(now()), draw: (app) => draw(settings.Section, app, "") } : null,
        forget: () => store.set(({ pageStates }) => ({ pageStates: { ...pageStates, [id]: Object.fromEntries(Object.entries(pageStates[id] ?? {}).filter(([name2]) => !def.kept?.includes(name2))) } })),
        hear: (change) => def.hear?.(now(), change),
        menu: (app, what) => def.menu?.(ownIn(app.state), app, what) ?? null,
        tools: (app, half) => draw(def.Tools, app, half),
        head: (app, half) => draw(def.Head, app, half),
        body: (app, half) => draw(def.Body, app, half),
        foot: (app, half) => draw(def.Foot, app, half),
        beside: (app, half, beside2) => draw(def.Beside, app, half, { beside: beside2 }),
        dialog: (app, half, kind, about) => draw(def.Dialog, app, half, { kind, about }),
        onSession: (app, rec) => draw(def.OnSession, app, "", { rec }),
        onSharing: (app, sharing2) => draw(def.OnSharing, app, "", sharing2)
      };
    }
  };
}

// src/view/parts/avatar.ts
function Avatar({ id, name, size = 28, online, isPale = false }) {
  const note2 = online === void 0 ? "" : online ? "（在线）" : "（不在线）";
  const theirs = `hsl(${hueOf(id)} 52% 45%)`;
  return fe`
    <span class=${`ava ${isPale ? "pale" : ""}`} title=${`${name}${note2}`} style=${`width:${size}px;height:${size}px;font-size:${Math.round(size * (isPale ? 0.43 : 0.46))}px;${isPale ? "--who" : "background"}:${theirs}`}>
      ${letterOf(name)}${online !== void 0 && fe`<i class=${online ? "dot" : "dot off"}></i>`}
    </span>`;
}

// host/whom-to-trust.mjs
var WHAT_IT_READS = "它要读这台电脑上的会话，才能列给你自己看；你不点共享，同事看不到，服务器上也不存。";
function accountIn(address) {
  if (!URL.canParse(address)) return "";
  const [account, repository, ...more] = new URL(address).pathname.split("/").filter(Boolean);
  return repository && more.length === 0 && /^[\w.-]+$/.test(account) ? account : "";
}
function asksToTrust(address, marked3 = (name) => name) {
  const account = accountIn(address);
  return account ? `Orca 会问你信不信任 ${marked3(account)}：这是做这个插件的人的账号。和上面地址里的名字一样，就点“安装”。它还会写“Orca 尚未检查此仓库”，凡是贴地址装的插件都这样写。` : "Orca 问你信不信任它，确认：它会写出插件的地址，和上面的一样，就是对的。";
}
function fromColleague(address) {
  const account = accountIn(address);
  return `我们团队在用的插件，${account && `账号 ${account} 是做插件的人的，`}我也装了。`;
}

// src/view/logic/invitation.ts
var [LINK_FIELD, SERVER_FIELD, NAME_FIELD] = ["收到的那一串", "服务器地址", "你的名字"];
var CODE_FIELD = "邀请码或登录码";
var PASSED_ON = new RegExp(`${SERVER_FIELD}[：:]\\s*(\\S+?)\\s*(?:邀请码|重新登录码|登录码)[：:]\\s*(\\S+)`, "u");
var [LINK, BARE_LINK] = [/(https?:\/\/[^\s/#]+(?:\/[^\s/#]+)*?)\/join#([\w-]{6,})/iu, /(?:^|\s)([\w.-]+(?::\d+)?)\/join#([\w-]{6,})/u];
var CODE_ALONE = /^[\w-]{6,100}$/u;
var linkOf = ({ server, code }) => `${server}/join#${code}`;
function invitationIn(text) {
  const found2 = PASSED_ON.exec(text) ?? LINK.exec(text) ?? BARE_LINK.exec(text);
  return found2 && { server: found2[1], code: found2[2] };
}
var codeAlone = (text) => CODE_ALONE.test(text.trim()) ? text.trim() : null;
function missing({ server, name, code, whose: whose3 = null, isApart = true }) {
  const [hasServer, hasCode] = [server.trim() !== "", code.trim() !== ""];
  return [
    ...isApart ? [!hasServer && { key: "server", label: SERVER_FIELD }, !hasCode && { key: "code", label: CODE_FIELD }] : [!(hasServer && hasCode) && { key: "link", label: LINK_FIELD }],
    !name.trim() && !whose3 && { key: "name", label: NAME_FIELD }
  ].filter((one) => one !== false);
}

// src/view/parts/code.ts
var IS_ONESELF = "这一串等于你本人，别发给别人。";
var KEEPS_NAME = "要填名字就填你原来的，会沿用它。";
var CODES = {
  colleague: { name: "邀请码", whose: "把这段发给同事", byLink: "点开这个链接，照两步做，就加入团队会话了。打不开的话，把它整个贴进 Orca 右侧的“团队会话”：", lasts: "7 天" },
  return: { name: "邀请码", whose: "把这段发给这位同事", way: `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”，就用原来的身份回到团队。以前共享的会话已经从服务器删掉，要给同事看，自己再共享一次。${KEEPS_NAME}SSH 和 WSL 的电脑要重新连接。`, lasts: "1 小时" },
  self: { name: "登录码", whose: "在你的另一台电脑上用", way: `${IS_ONESELF}在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。${KEEPS_NAME}`, byLink: `${IS_ONESELF}在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”：`, lasts: "7 天" },
  relogin: { name: "重新登录码", whose: "把这段发给这位同事", way: `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。${KEEPS_NAME}用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。`, lasts: "1 小时" }
};
function copy(text) {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  const before = document.activeElement;
  document.body.append(field);
  field.focus();
  field.select();
  let isCopied = false;
  try {
    isCopied = document.execCommand("copy");
  } catch {
  }
  field.remove();
  before?.focus?.();
  return isCopied;
}
function wholeWords({ code, server, hasPage, installFrom, kind, id }) {
  const LAST = "最后一定要点“启用插件”";
  const installing = !installFrom ? `先装好最新的 Orca，再装“团队会话”这个插件，${LAST}。` : installFrom.isLink ? `先装好最新的 Orca，再点开这个链接，照 Orca 问的装好，${LAST}：
${installFrom.at}` : `先装好最新的 Orca。在 Orca 左边点“插件”，再点右上角“添加插件”，选“从 Git URL…”，贴上下面这个地址，点“继续”，再点“安装”：
${installFrom.at}
${asksToTrust(installFrom.at)}${LAST}。`;
  const string = hasPage ? linkOf({ code, server }) : `${SERVER_FIELD}：${server}  ${CODES[kind].name}：${code}`;
  return `${fromColleague("")}叫“团队会话”，在 Orca 里看同事和 AI 的会话，一起操作。
${WHAT_IT_READS}

两步：

1. ${installing}

2. 点 Orca 左边的“工作区”，打开任意一个，再点开右侧的“团队会话”，把下面这一串贴进第一格，填上你的名字，点“加入”：
${string}

这一串${id ? "" : "只能用一次，"}${CODES[kind].lasts}内有效。`;
}
function CodeToPass({ code, onCopied }) {
  const { name, whose: whose3, way, byLink, lasts } = CODES[code.kind];
  const goesOn2 = code.id ? `${name} ${lasts}内有效，几个人都用这一串就行；谁拿到都能进，别发到外面。不想再让人进来，在下面点“作废”。` : `${name}只能用一次，${lasts}内有效；再生成新的，不影响已经发出去的。`;
  const text = code.hasPage && byLink ? [...code.kind === "colleague" ? [fromColleague(code.installFrom?.at ?? ""), WHAT_IT_READS] : [], byLink, linkOf(code)].join("\n") : way === void 0 ? wholeWords(code) : `${way}
${SERVER_FIELD}：${code.server}
${name}：${code.code}`;
  const hasMore = code.kind === "colleague" && code.hasPage;
  return fe`
    <div class="mt8">
      <div class="small strong">${name}：${whose3}</div>
      ${code.kind === "self" && fe`<div class="small warnfg">请同事进来别用这一串，用“邀请同事”。</div>`}
      <pre class="code whole">${text}</pre>
      <div class="row gap6 mt4">
        <button class="btn sm" onClick=${() => onCopied(copy(text))}>${hasMore ? "复制这一串" : "复制"}</button>
        ${hasMore && fe`<button class="btn sm" title="装什么、从哪装、贴在哪、填什么，都写在里面" onClick=${() => onCopied(copy(wholeWords(code)))}>复制整段话</button>`}
        <span class="tiny" role="status" style=${code.copied === false ? "color:var(--p-danger)" : "color:var(--p-ok)"}>${code.copied === null ? "" : code.copied ? "已复制" : "没有复制上。选中上面这段，自己复制"}</span>
      </div>
      <div class="tiny muted mt4">${hasMore && "没装过的同事，把整段话发给他，照着做就行。"}${goesOn2}</div>
    </div>`;
}

// src/view/parts/escape.ts
var layers = [];
function useEscape(close) {
  const now = Q(close);
  now.current = close;
  K(() => {
    const layer = {};
    layers.push(layer);
    const onKey = (event) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || layers.at(-1) !== layer) return;
      if (now.current() !== false) event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      layers.splice(layers.indexOf(layer), 1);
    };
  }, []);
}

// src/view/parts/icons.ts
var Gear = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>`;
var Search = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>`;
var Cross = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>`;
var Again = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.7-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.7 6.3L3 16M3 21v-5h5" /></svg>`;
var Prompt = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17l6-6-6-6M12 19h8" /></svg>`;
var Chevron = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>`;
var Alarm = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5M12 16.5v.5M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>`;
var Bell = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4" /></svg>`;
var NewFolder = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.5v5M9.500 13h5" /></svg>`;
var Funnel = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z" /></svg>`;
var Grip = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></svg>`;
var Pen = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /></svg>`;
var Bin = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>`;
var ToTop = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14M12 20V9M7 13l5-5 5 5" /></svg>`;
var Down = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>`;
var Laptop = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="10" rx="1.5" /><path d="M3 19h18" /></svg>`;
var Machine = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="7" rx="1.5" /><rect x="4" y="13" width="16" height="7" rx="1.5" /><path d="M8 7.5h.01M8 16.5h.01" /></svg>`;
var Check = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>`;
var Back = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>`;
var Chat = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 10a2 2 0 0 1-2 2H6.8a2 2 0 0 0-1.4.6L3.2 14.8A.7.7 0 0 1 2 14.3V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /><path d="M20 9a2 2 0 0 1 2 2v10.3a.7.7 0 0 1-1.2.5l-2.2-2.2a2 2 0 0 0-1.4-.6H10a2 2 0 0 1-2-2v-1" /></svg>`;
var Calendar = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2v4M16 2v4M3 10h18" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01" /></svg>`;
var People = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 20c0-3.5 3-6 6.5-6s6.500 2.500 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 3 3.500 5.500" /><circle cx="9" cy="7.500" r="3.500" /></svg>`;
var Moon = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14A8 8 0 1 1 10 4a6.500 6.500 0 0 0 10 10z" /></svg>`;

// src/view/parts/dialog.ts
var CONTROLS = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';
function useFocusWhileOpen(first2) {
  const before = Q(null);
  K(() => {
    before.current = document.activeElement;
    first2()?.focus();
    return () => before.current?.focus?.();
  }, []);
  return before;
}
var wayOut = (goesOn2) => goesOn2 ? "关掉，后台接着做" : "取消";
var firstIn = (dialog) => dialog.querySelector("[data-first]") ?? dialog.querySelector(".db")?.querySelector(CONTROLS) ?? dialog.querySelector(".df .pri:not([disabled])");
function Dialog({ title, head, sub, onClose, filled = false, isDrawer = false, foot, children }) {
  const box = Q(null);
  const [wasAsked, setAsked] = G(false);
  const isAsking2 = filled && wasAsked;
  const [stay, before] = [Q(null), Q(null)];
  const leave = () => {
    if (!filled) return onClose();
    before.current = document.activeElement;
    setAsked(true);
  };
  useEscape(() => isAsking2 ? setAsked(false) : leave());
  K(() => {
    if (isAsking2) stay.current?.focus();
    else if (before.current && !box.current.contains(document.activeElement)) (before.current.isConnected ? before.current : box.current).focus();
  }, [isAsking2]);
  useFocusWhileOpen(() => box.current);
  const isPlaced = Q(false);
  K(() => {
    if (isPlaced.current) return;
    const isWaiting = document.activeElement === box.current;
    const first2 = isWaiting ? firstIn(box.current) : null;
    isPlaced.current = !isWaiting || first2 !== null;
    first2?.focus();
  });
  K(() => {
    const onKey = (event) => {
      const dialog = box.current;
      if (!dialog || event.key !== "Tab") return;
      if ([...document.querySelectorAll("[aria-modal=true]")].at(-1) !== dialog) return;
      const controls = [...dialog.querySelectorAll(CONTROLS)];
      const at = controls.indexOf(document.activeElement);
      const leaves = event.shiftKey ? at <= 0 : at === controls.length - 1 || !dialog.contains(document.activeElement);
      if (!leaves || controls.length === 0) return;
      event.preventDefault();
      controls.at(event.shiftKey ? -1 : 0).focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const isBeside = (event) => event.target === event.currentTarget;
  const beganBeside = Q(false);
  return fe`
    <div class=${`mask ${isDrawer ? "u-side" : ""}`} onPointerDown=${(event) => {
    beganBeside.current = isBeside(event);
  }} onClick=${(event) => beganBeside.current && isBeside(event) && leave()}>
      <div class="dlg" role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${box}>
        <div class="dh"><span class="dt">${head ?? title}${sub && fe`<span class="small muted u-under">${sub}</span>`}</span><button class="icon" title="关闭（Esc）" aria-label="关闭" onClick=${leave}><${Cross} /></button></div>
        <div class="db" onClick=${() => setAsked(false)}>${children}</div>
        ${isAsking2 ? fe`
          <div key="question" class="df wrap" role="alertdialog" aria-label="不保存就关掉？">
            <span class="small asked">不保存就关掉？选好的都会没有。</span>
            <button class="btn" ref=${stay} onClick=${() => setAsked(false)}>接着选</button>
            <button class="btn danger" onClick=${onClose}>不保存，关掉</button>
          </div>` : foot && fe`<div key="foot" class="df">${foot}</div>`}
      </div>
    </div>`;
}
var Leave = ({ isGoingOn, onClose }) => fe`<button class="btn" onClick=${onClose}>${wayOut(isGoingOn)}</button>`;
function Choice({ on, title, about, disabled = false, onPick }) {
  return fe`
    <button class=${`opt ${on ? "on" : ""}`} role="radio" aria-checked=${on} disabled=${disabled} onClick=${onPick}>
      <span class="r"></span><span class="col grow"><span>${title}</span>${about && fe`<span class="tiny muted">${about}</span>`}</span>
    </button>`;
}
function Tick({ on, title, about, disabled = false, onChange }) {
  return fe`
    <button class=${`opt ${on ? "on" : ""}`} role="checkbox" aria-checked=${on} disabled=${disabled} onClick=${() => onChange(!on)}>
      <span class="r sq"></span><span class="col grow"><span>${title}</span>${about && fe`<span class="tiny muted">${about}</span>`}</span>
    </button>`;
}

// src/view/parts/pop.ts
var LINE = { isLine: true };
var [SEARCHED_FROM, MOST_DRAWN] = [8, 40];
var [GAP, EDGE] = [6, 8];
var [MOST, LEAST] = [420, 160];
function place(box, side, isWide) {
  const { innerWidth: wide, innerHeight: high } = box.ownerDocument.defaultView;
  const { style } = box;
  const at = box.parentElement.getBoundingClientRect();
  if (isWide) style.minWidth = `${Math.min(at.width, wide - 2 * EDGE)}px`;
  style.maxHeight = `${MOST}px`;
  const [under, over] = [high - at.bottom - GAP - EDGE, at.top - GAP - EDGE];
  const isAbove = under < Math.min(box.offsetHeight, LEAST) && over > under;
  style.maxHeight = `${Math.max(0, Math.min(isAbove ? over : under, MOST))}px`;
  style.top = isAbove ? "auto" : `${at.bottom + GAP}px`;
  style.bottom = isAbove ? `${high - at.top + GAP}px` : "auto";
  const left2 = side === "right" ? at.right - box.offsetWidth : at.left;
  style.left = `${Math.max(EDGE, Math.min(left2, wide - EDGE - box.offsetWidth))}px`;
}
function Pop({ label, side = "left", role = "menu", isWide = false, onClose, children }) {
  const box = Q(null);
  useEscape(onClose);
  K(() => {
    const before = document.activeElement;
    const outside = (event) => {
      if (!box.current?.parentElement?.contains(event.target)) onClose();
    };
    const again = () => {
      if (box.current) place(box.current, side, isWide);
    };
    const follow2 = (event) => {
      if (!box.current?.contains(event.target)) again();
    };
    const window = document.defaultView;
    document.addEventListener("pointerdown", outside);
    document.addEventListener("scroll", follow2, true);
    window.addEventListener("resize", again);
    box.current?.showPopover?.();
    place(box.current, side, isWide);
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "center" });
    const first2 = box.current?.querySelector("[data-first=true]") ?? box.current?.querySelector("button:not([disabled]), input, select");
    first2?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("scroll", follow2, true);
      window.removeEventListener("resize", again);
      if (before?.isConnected) before.focus();
    };
  }, []);
  K(() => place(box.current, side, isWide));
  const onKey = (event) => {
    if (role !== "menu" || event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const all = [...box.current.querySelectorAll("button:not([disabled])")];
    const at = all.indexOf(document.activeElement);
    all.at(at < 0 && event.key === "ArrowUp" ? -1 : (at + (event.key === "ArrowDown" ? 1 : -1)) % all.length)?.focus();
    event.preventDefault();
    event.stopPropagation();
  };
  return fe`<div class="menu feishu-pop" popover="manual" role=${role} aria-label=${label} ref=${box} onKeyDown=${onKey}>${children}</div>`;
}
function Entries({ items, close }) {
  const [words, setWords] = G("");
  const many = items.filter((one) => !one.isLine && one.more !== void 0);
  const wanted = words.trim().toLowerCase().split(/\s+/);
  const found2 = many.filter((one) => !one.isLine && wanted.every((word) => `${one.label} ${one.more}`.toLowerCase().includes(word)));
  const drawn3 = new Set(found2.slice(0, MOST_DRAWN));
  const press = (one) => {
    if (one.isLine || one.why) return;
    close();
    one.act();
  };
  const onKey = (event) => {
    if (event.key === "Enter" && !event.isComposing && found2[0]) press(found2[0]);
  };
  return fe`
    ${many.length > SEARCHED_FROM && fe`<input class="input feishu-find" type="search" aria-label="在这些里搜" placeholder="搜名字、项目" value=${words} onInput=${(event) => setWords(event.target.value)} onKeyDown=${onKey} />`}
    ${items.map((one, at) => one.isLine ? fe`<div key=${at} class="line"></div>` : (one.more === void 0 || drawn3.has(one)) && fe`
      <button key=${at} class=${`entry ${one.danger ? "danger" : ""} ${one.more === void 0 ? "" : "feishu-one"}`} role="menuitem" disabled=${Boolean(one.why)} title=${one.why ?? (one.more === void 0 ? void 0 : one.label)} onClick=${() => press(one)}>
        ${one.more === void 0 ? one.label : fe`<span class="cut">${one.label}</span><span class="tiny muted">${one.mark && fe`<span class="tool">${one.mark}</span>`}<span class="cut">${one.more}</span></span>`}</button>`)}
    ${words && found2.length === 0 ? fe`<div class="pad small muted">没有找到</div>` : found2.length > MOST_DRAWN && fe`<div class="pad small muted">还有 ${found2.length - MOST_DRAWN} 个，搜名字就能找到</div>`}`;
}
function MenuButton({ label, look = "icon", side = "right", items, disabled = false, children }) {
  const [isOpen3, setOpen] = G(false);
  const close = () => setOpen(false);
  const press = (event) => {
    event.stopPropagation();
    setOpen(!isOpen3);
  };
  return fe`
    <span class="feishu-anchor" onClick=${(event) => event.stopPropagation()}>
      <button class=${look} title=${label} aria-label=${label} aria-haspopup="menu" aria-expanded=${isOpen3} disabled=${disabled} onClick=${press}>${children ?? fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>`}</button>
      ${isOpen3 && fe`<${Pop} label=${label} side=${side} onClose=${close}><${Entries} items=${items().filter((one) => one !== null && one !== false)} close=${close} /><//>`}
    </span>`;
}

// src/view/ui/states.ts
function Nothing({ icon, title, children, act }) {
  return fe`
    <div class="u-nothing">${icon && fe`<span class="u-pic" aria-hidden="true">${icon}</span>`}
      <b>${title}</b>${children && fe`<div class="small muted">${children}</div>`}${act && fe`<div class="row gap6 wrap mt4">${act}</div>`}</div>`;
}
function Waiting({ rows = 5, what = "", doing }) {
  return fe`
    <div class="u-waiting" role="status">${doing ? fe`<div class="small muted">${doing}</div>` : fe`<span class="u-heard">正在读取${what}……</span>`}
      ${Array.from({ length: rows }, (_2, nth) => fe`<div key=${nth} class="u-ghost" aria-hidden="true"><i></i><span><i></i><i></i></span></div>`)}
    </div>`;
}
function Problem({ what, why, children }) {
  return fe`
    <div class="u-problem" role="alert"><${Alarm} /><b>${what}</b>${why && fe`<div class="small">${why}</div>`}${children && fe`<div class="row gap6 wrap mt4">${children}</div>`}</div>`;
}
var Hint = ({ tone = "info", act, children }) => fe`
  <div class=${`u-hint ${tone}`}><div class="grow">${children}</div>${act}</div>`;
var Tag = ({ tone = "muted", isGoingOn = false, icon, title, children }) => fe`
  <span class=${`u-tag ${tone}`} title=${title}>${icon}${isGoingOn && fe`<span class="spin" aria-hidden="true"></span>`}${children}</span>`;
var TickBox = ({ isOn, name, why = "", onPress }) => fe`<button class=${`u-tick ${isOn ? "on" : ""}`} role="checkbox" aria-checked=${isOn} aria-label=${name} title=${why || void 0} disabled=${why !== ""} onClick=${onPress}>${isOn && fe`<${Check} />`}</button>`;
var Going = ({ children }) => fe`<div class="u-going" role="status"><span class="spin quiet" aria-hidden="true"></span><span>${children}</span></div>`;
var SAVED_FOR = 2500;
function Saved({ times }) {
  const [isShown, show] = G(false);
  const before = Q(times);
  K(() => {
    if (times === before.current) return;
    before.current = times;
    show(true);
    const timer = setTimeout(() => show(false), SAVED_FOR);
    return () => clearTimeout(timer);
  }, [times]);
  return fe`<span class="u-saved" role="status">${isShown && fe`<${Check} />已保存`}</span>`;
}

// src/view/parts/reading.ts
function NotRead({ what, failure, why = failure.text, reading = false, retry }) {
  return fe`
    <div class="u-problem" role="alert"><${Alarm} />
      <div>没读到${what}：${why}</div>
      <div class="row gap6 mt4"><button class="btn sm" disabled=${reading} onClick=${retry}>${reading ? "正在读取…" : "重试"}</button></div>
    </div>`;
}
var byItself = (read) => read.failure?.kind === "unreachable" ? { ...read, failure: { ...read.failure, text: `${read.failure.text}，网好了自动再读` } } : read;
function Reading({ read, what, rows = 3, retry, doing, children }) {
  const { value, reading, failure } = read;
  const draw = Array.isArray(children) ? children[0] : children;
  if (value === null) return failure ? fe`<${NotRead} what=${what} failure=${failure} reading=${reading} retry=${retry} />` : reading ? fe`<${Waiting} rows=${rows} doing=${doing} />` : null;
  return fe`
    ${failure && fe`<button class="link small" title=${failure.text} disabled=${reading} onClick=${retry}>${what}没更新到，${reading ? "正在读取…" : "点这里重试"}</button>`}
    ${draw(value)}`;
}
function Empty({ title, children }) {
  return fe`<div class="empty"><b>${title}</b>${children}</div>`;
}

// src/view/parts/rows.ts
var ROWS = ".item[tabindex]";
var FOLLOWING = 4;
var isAfter = (one, other) => (other.compareDocumentPosition(one) & FOLLOWING) !== 0;
var pressed = (act, onEnter = act) => ({
  role: "button",
  tabindex: 0,
  onClick(event) {
    if (!event.target.closest("button")) act();
  },
  onKeyDown(event) {
    if (event.target !== event.currentTarget || event.repeat || event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.key === "Enter") onEnter();
    else act();
  }
});
var boxOver = () => document.querySelector(".left .searchbox input");
function walkRows(event) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const rows = [...event.currentTarget.querySelectorAll(ROWS)];
  const from2 = document.activeElement.closest(ROWS) ?? document.activeElement;
  const next = event.key === "ArrowDown" ? rows.find((row) => isAfter(row, from2)) : rows.findLast((row) => isAfter(from2, row)) ?? boxOver();
  if (!next) return;
  event.preventDefault();
  next.focus();
}
function toFirstRow() {
  const first2 = document.querySelector(`.left ${ROWS}`);
  first2?.focus();
  return Boolean(first2);
}

// src/view/parts/toggle.ts
function Toggle({ on, label, isBusy = false, disabled = false, onChange }) {
  return fe`<button class=${`feishu-toggle ${on ? "on" : ""}`} role="switch" aria-checked=${on} aria-label=${label} aria-busy=${isBusy} disabled=${disabled || isBusy} onClick=${() => onChange(!on)}><i></i></button>`;
}

// src/view/ui/form.ts
function Heading({ title, why, end }) {
  const [isOpen3, setOpen] = G(false);
  return fe`
    <div class="u-heading"><h3>${title}</h3>${why && fe`<button class="icon u-ask" title="这是什么" aria-label=${`${title}：这是什么`} aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>?</button>`}<span class="grow"></span>${end}</div>
    ${isOpen3 && fe`<p class="small muted">${why}</p>`}`;
}
var Section = ({ title, about, why, end, children }) => fe`
  <section class="u-section" aria-label=${title}><div><${Heading} title=${title} why=${why} end=${end} />${about && fe`<p class="small muted">${about}</p>`}</div>${children}</section>`;
var Leads = ({ id, label, about, now, isWrong: isWrong2 = false, isOn = false, isOpen: isOpen3, onPress }) => fe`
  <div class=${`item u-row u-two u-leads ${isOn ? "cur" : ""}`} data-key=${id} aria-expanded=${isOpen3} ...${pressed(onPress)}>
    <div class="u-words"><div class="t">${label}</div>${about && fe`<div class="u-sub">${about}</div>`}</div>${now && fe`<span class=${`u-now ${isWrong2 ? "warnfg" : ""}`}>${now}</span>`}<${Chevron} /></div>`;
var Form = ({ children }) => fe`<div class="u-form">${children}</div>`;
var Field = ({ label, about, isWrong: isWrong2 = false, children }) => fe`
  <div class="u-field"><div class="u-label">${label}</div>${children}${about && fe`<div class=${`small ${isWrong2 ? "dangerfg" : "muted"}`} role=${isWrong2 ? "alert" : void 0}>${about}</div>`}</div>`;
function OnOff({ label, about, on, isBusy = false, why, onChange }) {
  return fe`
    <div class="u-onoff"><div class="grow"><div>${label}</div>${(why ?? about) && fe`<div class="small muted">${why ?? about}</div>`}</div>
      <${Toggle} on=${on} label=${label} isBusy=${isBusy} disabled=${why !== void 0} onChange=${onChange} /></div>`;
}
function Held({ label, lead, children, about, isWrong: isWrong2 = false, on = false, isBusy = false, onChange, change }) {
  return fe`
    <div class=${`u-held ${onChange && !on ? "u-off" : ""}`}>
      ${lead && fe`<span class="u-lead">${lead}</span>`}
      <div class="u-words"><div class="anywhere">${children}</div>${about && fe`<div class=${`small ${isWrong2 ? "dangerfg" : "muted"}`}>${about}</div>`}</div>
      ${(change || onChange) && fe`<div class="u-acts">${change}${onChange && fe`<${Toggle} on=${on} label=${label} isBusy=${isBusy} onChange=${onChange} />`}</div>`}
    </div>`;
}
function SaveBar({ isChanged, isSaving = false, times = 0, why, onCancel, onSave }) {
  return fe`
    <div class=${`u-save ${isChanged || isSaving ? "" : "u-still"}`}>
      <span class="grow small muted">${isChanged ? why ?? "有改动还没保存" : ""}<${Saved} times=${times} /></span>
      ${(isChanged || isSaving) && fe`<button class="btn sm ghost" disabled=${isSaving} onClick=${onCancel}>取消</button><button class="btn sm pri" disabled=${isSaving || why !== void 0} onClick=${onSave}>${isSaving ? "正在保存…" : "保存"}</button>`}
    </div>`;
}

// src/view/parts/agent-marks.ts
var DRAWN = {
  claude: () => fe`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" fill="#D97757" fill-rule="nonzero"/></svg>`,
  codex: () => fe`<svg aria-hidden="true" fill="currentColor" fill-rule="evenodd" viewBox="0 0 24 24"><path d="M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z"/></svg>`,
  droid: () => fe`<svg aria-hidden="true" viewBox="0 0 20 20"><rect width="20" height="20" rx="4" fill="#000"/><g transform="translate(0.4 0.75)"><path fill="#fff" d="M13.9062 3.20484C13.8706 3.19623 13.8373 3.18019 13.8086 3.15788C13.7799 3.13552 13.7565 3.10743 13.74 3.07546C13.7234 3.04349 13.7142 3.00841 13.7128 2.97263C13.7115 2.93682 13.7181 2.90121 13.7322 2.86815C14.2188 1.71337 14.4334 0.789376 14.087 0.402562C13.1693 -0.623688 9.48933 1.41705 8.31598 2.10822C8.28457 2.12665 8.24942 2.13825 8.21299 2.14222C8.17656 2.14618 8.13967 2.14242 8.10486 2.13122C8.07004 2.12003 8.03809 2.10163 8.01123 2.0773C7.98437 2.05297 7.96323 2.02326 7.94918 1.99024C7.45597 0.83788 6.93748 0.036362 6.41194 0.00160127C5.01894 -0.0913635 3.89616 3.88951 3.56749 5.18697C3.5587 5.22173 3.54233 5.25423 3.5195 5.2822C3.49662 5.31021 3.46781 5.33305 3.43507 5.34918C3.40233 5.3653 3.36639 5.37432 3.32971 5.37561C3.29307 5.37694 3.25656 5.37052 3.22266 5.35677C2.03854 4.88225 1.09066 4.67288 0.694439 5.01078C-0.35788 5.90567 1.73432 9.49452 2.44305 10.6388C2.462 10.6694 2.47393 10.7037 2.47804 10.7392C2.48214 10.7748 2.47833 10.8108 2.46684 10.8447C2.45536 10.8787 2.43646 10.9099 2.41147 10.9361C2.38648 10.9623 2.35598 10.9828 2.32203 10.9965C1.14081 11.4775 0.318936 11.9831 0.282878 12.4956C0.187966 13.8541 4.26959 14.9491 5.60043 15.2696C5.63599 15.2783 5.66919 15.2943 5.69783 15.3167C5.72642 15.339 5.7498 15.3671 5.76625 15.399C5.78275 15.4309 5.79199 15.4659 5.79332 15.5016C5.79469 15.5373 5.78814 15.5729 5.77409 15.6059C5.28751 16.7607 5.07282 17.6851 5.41931 18.0715C6.33693 19.0977 10.0173 17.0574 11.1907 16.3662C11.2221 16.3477 11.2573 16.3361 11.2937 16.3321C11.3302 16.3281 11.3671 16.3318 11.4019 16.343C11.4368 16.3542 11.4687 16.3727 11.4955 16.397C11.5224 16.4214 11.5435 16.4511 11.5575 16.4842C12.0507 17.6362 12.5688 18.4377 13.0947 18.4729C14.4877 18.5654 15.6105 14.5849 15.9388 13.2871C15.9476 13.2524 15.9641 13.2199 15.987 13.192C16.0099 13.164 16.0388 13.1412 16.0716 13.1251C16.1043 13.1091 16.1403 13.1001 16.177 13.0988C16.2136 13.0975 16.2502 13.1039 16.284 13.1177C17.4681 13.5922 18.4156 13.8012 18.8122 13.4637C19.8646 12.5688 17.7719 8.97953 17.0632 7.83525C17.0444 7.80462 17.0326 7.77034 17.0286 7.73485C17.0245 7.69932 17.0284 7.66335 17.0399 7.62944C17.0514 7.59549 17.0702 7.56436 17.0951 7.53817C17.12 7.51198 17.1504 7.49129 17.1842 7.47758C18.3659 6.99659 19.1877 6.4909 19.2234 5.97838C19.3187 4.61989 15.2367 3.52497 13.9062 3.20484ZM12.3081 1.90249C12.5758 2.37055 11.1961 5.48935 10.1699 7.67079C10.1527 7.70725 10.1245 7.73772 10.0891 7.75809C10.0536 7.77847 10.0126 7.78776 9.97155 7.78473C9.93052 7.7817 9.8914 7.76646 9.85952 7.74112C9.82761 7.71573 9.80444 7.68146 9.79313 7.64286C9.37866 6.22454 8.90493 4.55809 8.39805 3.14341C8.37815 3.08787 8.37915 3.02724 8.40087 2.97239C8.42258 2.9175 8.46361 2.87195 8.51658 2.84386C9.78235 2.16966 11.9483 1.27437 12.3081 1.90249ZM6.24201 2.28849C6.77045 2.43481 8.05612 5.59161 8.91198 7.84176C8.92628 7.87935 8.92839 7.9203 8.91811 7.95914C8.90779 7.99794 8.88558 8.03274 8.85441 8.0589C8.8232 8.08505 8.78457 8.10126 8.74367 8.10534C8.70276 8.10946 8.66156 8.10126 8.62559 8.08185C7.30304 7.36603 5.76082 6.51318 4.37652 5.86242C4.32231 5.83676 4.27921 5.79322 4.25483 5.73947C4.23046 5.68575 4.22644 5.62532 4.24348 5.56898C4.65089 4.22058 5.53204 2.09246 6.24201 2.28849ZM2.23251 6.74474C2.71204 6.48363 5.91044 7.82923 8.14688 8.83002C8.18431 8.84675 8.21556 8.87424 8.23645 8.90884C8.25734 8.94339 8.26687 8.98341 8.26376 9.02343C8.26061 9.06344 8.24503 9.10156 8.219 9.13268C8.19301 9.16376 8.15787 9.1864 8.11828 9.19743C6.66435 9.60162 4.95511 10.0636 3.50449 10.558C3.44763 10.5772 3.38554 10.5762 3.32938 10.555C3.27322 10.5339 3.22655 10.4939 3.19779 10.4423C2.50771 9.2079 1.58802 7.09558 2.23251 6.74474ZM2.62832 12.6606C2.77794 12.1452 6.0153 10.8914 8.32261 10.0567C8.36116 10.0428 8.40319 10.0407 8.44297 10.0508C8.4828 10.0608 8.51849 10.0825 8.5453 10.1129C8.57208 10.1433 8.58874 10.181 8.59293 10.2209C8.59711 10.2607 8.5887 10.3009 8.56881 10.336C7.83438 11.6258 6.95986 13.1298 6.29258 14.4794C6.26651 14.5325 6.22187 14.5747 6.16671 14.5986C6.11158 14.6224 6.04954 14.6263 5.99168 14.6096C4.60903 14.2147 2.42689 13.353 2.62832 12.6606ZM7.19776 16.5707C6.92961 16.1031 8.30977 12.9839 9.33597 10.8029C9.35313 10.7664 9.38136 10.7359 9.41679 10.7155C9.45227 10.6952 9.49326 10.6859 9.53429 10.6889C9.57537 10.6919 9.61445 10.7072 9.64632 10.7325C9.67824 10.7579 9.7014 10.7922 9.71272 10.8308C10.1272 12.2487 10.6009 13.9156 11.1078 15.3303C11.1276 15.3858 11.1265 15.4463 11.1047 15.5011C11.0829 15.5559 11.0418 15.6014 10.9888 15.6294C9.7235 16.3023 7.5571 17.1993 7.19901 16.5707H7.19776ZM13.2638 16.1847C12.735 16.0388 11.4493 12.8817 10.5935 10.6315C10.5791 10.5938 10.5769 10.5528 10.5872 10.5139C10.5975 10.475 10.6198 10.4401 10.6511 10.414C10.6823 10.3878 10.7211 10.3716 10.762 10.3676C10.803 10.3635 10.8443 10.3719 10.8803 10.3914C12.2024 11.1072 13.745 11.9605 15.1289 12.6113C15.1832 12.6368 15.2264 12.6803 15.2508 12.7341C15.2752 12.7878 15.2792 12.8483 15.262 12.9047C14.855 14.2551 13.9738 16.3811 13.2638 16.1847ZM17.2733 11.7285C16.7934 11.99 13.5954 10.644 11.3586 9.64322C11.3211 9.62648 11.2899 9.599 11.269 9.5644C11.2481 9.52984 11.2386 9.48983 11.2417 9.44981C11.2448 9.40979 11.2604 9.37168 11.2864 9.34056C11.3124 9.30947 11.3476 9.28688 11.3871 9.27584C12.8415 8.87165 14.5503 8.40962 16.0009 7.91529C16.0579 7.89601 16.1201 7.89706 16.1763 7.91832C16.2326 7.93958 16.2793 7.97963 16.3081 8.03133C16.9977 9.26534 17.9174 11.378 17.2733 11.7285ZM16.8775 5.81266C16.7275 6.32842 13.4905 7.58227 11.1832 8.41693C11.1446 8.43092 11.1025 8.43302 11.0627 8.42299C11.0228 8.41293 10.987 8.39122 10.9602 8.36075C10.9334 8.33027 10.9168 8.29248 10.9126 8.2525C10.9085 8.21257 10.917 8.17231 10.937 8.13719C11.6711 6.84781 12.5456 5.3434 13.2129 3.99379C13.2391 3.94088 13.2837 3.8988 13.3389 3.87504C13.394 3.85127 13.456 3.84735 13.5138 3.86404C14.8964 4.26096 17.0785 5.12028 16.8775 5.81266Z"/></g></svg>`,
  pi: () => fe`<svg aria-hidden="true" viewBox="0 0 800 800"><path fill="currentColor" fill-rule="evenodd" d="M165.29 165.29 H517.36 V400 H400 V517.36 H282.65 V634.72 H165.29 Z M282.65 282.65 V400 H400 V282.65 Z"/><path fill="currentColor" d="M517.36 400 H634.72 V634.72 H517.36 Z"/></svg>`,
  omp: () => fe`<svg aria-hidden="true" viewBox="0 0 64 64"><defs><linearGradient id="omp-mark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="oklch(0.7 0.24 340)"/><stop offset=".5" stop-color="oklch(0.62 0.21 295)"/><stop offset="1" stop-color="oklch(0.81 0.14 200)"/></linearGradient></defs><path fill="url(#omp-mark)" d="M10 14h44v9H43v33h-9V23h-9v22h-9V23H10z"/></svg>`,
  copilot: () => fe`<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor"><path d="M7.998 15.035c-4.562 0-7.873-2.914-7.998-3.749V9.338c.085-.628.677-1.686 1.588-2.065.013-.07.024-.143.036-.218.029-.183.06-.384.126-.612-.201-.508-.254-1.084-.254-1.656 0-.87.128-1.769.693-2.484.579-.733 1.494-1.124 2.724-1.261 1.206-.134 2.262.034 2.944.765.05.053.096.108.139.165.044-.057.094-.112.143-.165.682-.731 1.738-.899 2.944-.765 1.23.137 2.145.528 2.724 1.261.566.715.693 1.614.693 2.484 0 .572-.053 1.148-.254 1.656.066.228.098.429.126.612.012.076.024.148.037.218.924.385 1.522 1.471 1.591 2.095v1.872c0 .766-3.351 3.795-8.002 3.795Zm0-1.485c2.28 0 4.584-1.11 5.002-1.433V7.862l-.023-.116c-.49.21-1.075.291-1.727.291-1.146 0-2.059-.327-2.71-.991A3.222 3.222 0 0 1 8 6.303a3.24 3.24 0 0 1-.544.743c-.65.664-1.563.991-2.71.991-.652 0-1.236-.081-1.727-.291l-.023.116v4.255c.419.323 2.722 1.433 5.002 1.433ZM6.762 2.83c-.193-.206-.637-.413-1.682-.297-1.019.113-1.479.404-1.713.7-.247.312-.369.789-.369 1.554 0 .793.129 1.171.308 1.371.162.181.519.379 1.442.379.853 0 1.339-.235 1.638-.54.315-.322.527-.827.617-1.553.117-.935-.037-1.395-.241-1.614Zm4.155-.297c-1.044-.116-1.488.091-1.681.297-.204.219-.359.679-.242 1.614.091.726.303 1.231.618 1.553.299.305.784.54 1.638.54.922 0 1.28-.198 1.442-.379.179-.2.308-.578.308-1.371 0-.765-.123-1.242-.37-1.554-.233-.296-.693-.587-1.713-.7Z"/><path d="M6.25 9.037a.75.75 0 0 1 .75.75v1.501a.75.75 0 0 1-1.5 0V9.787a.75.75 0 0 1 .75-.75Zm4.25.75v1.501a.75.75 0 0 1-1.5 0V9.787a.75.75 0 0 1 1.5 0Z"/></svg>`,
  grok: () => fe`<svg aria-hidden="true" viewBox="0 0 35 33" fill="none"><path d="M13.2371 21.0407L24.3186 12.8506C24.8619 12.4491 25.6384 12.6057 25.8973 13.2294C27.2597 16.5185 26.651 20.4712 23.9403 23.1851C21.2297 25.8989 17.4581 26.4941 14.0108 25.1386L10.2449 26.8843C15.6463 30.5806 22.2053 29.6665 26.304 25.5601C29.5551 22.3051 30.562 17.8683 29.6205 13.8673L29.629 13.8758C28.2637 7.99809 29.9647 5.64871 33.449 0.844576C33.5314 0.730667 33.6139 0.616757 33.6964 0.5L29.1113 5.09055V5.07631L13.2343 21.0436" fill="currentColor"/><path d="M10.9503 23.0313C7.07343 19.3235 7.74185 13.5853 11.0498 10.2763C13.4959 7.82722 17.5036 6.82767 21.0021 8.2971L24.7595 6.55998C24.0826 6.07017 23.215 5.54334 22.2195 5.17313C17.7198 3.31926 12.3326 4.24192 8.67479 7.90126C5.15635 11.4239 4.0499 16.8403 5.94992 21.4622C7.36924 24.9165 5.04257 27.3598 2.69884 29.826C1.86829 30.7002 1.0349 31.5745 0.36364 32.5L10.9474 23.0341" fill="currentColor"/></svg>`,
  opencode: () => fe`<svg aria-hidden="true" viewBox="0 0 512 512" fill="none"><path d="M320 224V352H192V224H320Z" fill="currentColor" fill-opacity="0.28"/><path fill-rule="evenodd" clip-rule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z" fill="currentColor"/></svg>`
};
var PICTURES = /* @__PURE__ */ new Set(["antigravity", "cline", "codebuddy", "cursor", "devin", "dsh", "gemini", "hermes", "jcode", "kimi", "kiro", "muse", "openclaw", "prime-agent", "qoder", "rovo", "zcode"]);
var SAME = { opencode2: "opencode", deepseek: "dsh" };
function AgentMark({ agent: { kind, name } }) {
  const mark2 = SAME[kind] ?? kind;
  if (DRAWN[mark2]) return DRAWN[mark2]();
  if (PICTURES.has(mark2)) return fe`<img src=${`agents/${mark2}.png`} alt="" />`;
  return fe`<span class="letter" aria-hidden="true">${name.charAt(0).toUpperCase()}</span>`;
}

// src/feishu/project/rich-text.ts
var PICTURE = /!\[([^\]\n]*)\]\(([^)\s]*)\)(<!--[\s\S]*?-->)?/g;
var MENTION = /@([^\s@<]+)<!--\s*mention:[\s\S]*?-->/g;
var NOTE = /<!--[\s\S]*?-->/g;
var STYLE = /<\/?(?:span|u)(?:\s[^>]*)?>/g;
var PLACE = /\[图(\d+)(?:：[^\]\n]*)?\]/g;
var placeOf2 = (at, name) => `[图${at}${name ? `：${name}` : ""}]`;
function partsOf2(text) {
  const parts = [];
  let from2 = 0;
  const say = (words) => {
    const plain3 = words.replace(NOTE, "").replace(STYLE, "").trim();
    if (plain3) parts.push({ words: plain3 });
  };
  for (const found2 of text.matchAll(PICTURE)) {
    say(text.slice(from2, found2.index));
    parts.push({ picture: { name: found2[1], address: found2[2] } });
    from2 = found2.index + found2[0].length;
  }
  say(text.slice(from2));
  return parts;
}
var inOneLine = (text) => text.replace(PICTURE, "［图片］").replace(NOTE, "").replace(STYLE, "").replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
function editable(raw) {
  const pictures = [];
  const mentions = {};
  const text = raw.replace(PICTURE, (whole3, name) => placeOf2(pictures.push(whole3), name)).replace(MENTION, (whole3, name) => {
    mentions[name] ??= whole3;
    return `@${name}`;
  });
  return { text, pictures, mentions };
}
function written(text, { pictures, mentions }) {
  const withPictures = text.replace(PLACE, (word, at) => pictures[Number(at) - 1] ?? word);
  return Object.keys(mentions).sort((a2, b2) => b2.length - a2.length).reduce((all, name) => all.replace(new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!<!--)`, "g"), () => mentions[name]), withPictures);
}
function linesOnlyIn(text, other) {
  const others = new Set(other.split("\n").map((line) => line.trim()));
  return text.split("\n").filter((line) => line.trim() && !others.has(line.trim())).join("\n");
}
var QUOTE = "[\"'`*“”]{0,3}";
var ACCOUNT = String.raw`(?<![\w.@+/-])${QUOTE}((?=[\w.@+-]{0,64}[A-Za-z]|1\d{10}(?!\d))[\w.@+-]{2,64})${QUOTE}`;
var IN_PASSWORD = String.raw`[^\s/,;()"'\x60|\u0080-\uffff]`;
var PASSWORD = String.raw`${QUOTE}((?=(?:[!-.:-~]*\d){3})${IN_PASSWORD}{6,64})(?!${IN_PASSWORD}|/)${QUOTE}`;
var IS = String.raw`(?:是|为|[:：\s]){0,4}`;
var CALLED_ACCOUNT = `(?:[账帐]号|账户|用户名)${IS}`;
var PAIR = new RegExp(`(${CALLED_ACCOUNT})?${ACCOUNT}([ \\t]*[/／][ \\t]*)${PASSWORD}`, "g");
var CALLED_SO = new RegExp(String.raw`${CALLED_ACCOUNT}${ACCOUNT}[\s,，、;；]{0,4}(?:密码|口令)(?!${IS}${QUOTE}\[REDACTED)${IS}${QUOTE}${IN_PASSWORD}{4,64}`, "g");
var shapeOf = (word) => word.replace(/\d/g, "0");
function likeLogin(text) {
  const pairs = [...text.matchAll(PAIR)].filter(([, called2, account, slash, password]) => (called2 || slash !== "/") && shapeOf(account) !== shapeOf(password));
  return [...pairs, ...text.matchAll(CALLED_SO)].map(([whole3]) => whole3);
}

// src/view/menus/asking.ts
var abouts = /* @__PURE__ */ new WeakMap();
var asked2 = /* @__PURE__ */ new WeakMap();
var FIELDS = "input, textarea, select, [contenteditable]";
function menuOn(about, open = null) {
  const isOwn = open !== null && JSON.stringify(open.about) === JSON.stringify(about);
  return {
    onContextMenu(event) {
      if (!abouts.has(event)) abouts.set(event, about);
    },
    "data-menu": isOwn ? "open" : void 0
  };
}
function askAt(element, corner, byKey) {
  const { MouseEvent } = element.ownerDocument.defaultView;
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  const { [corner]: x2, top, bottom } = element.getBoundingClientRect();
  asked2.set(event, { place: { x: x2, top, bottom, ...corner === "right" && { isEnd: true } }, byKey });
  element.dispatchEvent(event);
}
function menuFor(event) {
  const [about, target] = [abouts.get(event) ?? { kind: "panel" }, event.target];
  if (target.closest(FIELDS)) return null;
  const { clientX: x2, clientY: y2, button, ctrlKey } = event;
  const { place: place2, byKey } = asked2.get(event) ?? { place: { x: x2, top: y2, bottom: y2 }, byKey: button !== 2 && !ctrlKey };
  const block2 = target.closest(".md .code");
  const code = block2 && { text: block2.textContent, isEnd: block2.nextElementSibling === null };
  const link = target.closest("a")?.getAttribute("href") ?? "";
  return { about: about.kind === "words" && code ? { ...about, code } : about, place: place2, byKey, selected: selectedAt(target), link };
}
function selectedAt(target) {
  const selection = document.getSelection();
  return selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(target) ? selection.toString().trim() : "";
}

// src/view/menus/more.ts
function More() {
  const press = (event) => {
    event.stopPropagation();
    askAt(event.currentTarget, "right", event.detail === 0);
  };
  return fe`
    <button class="icon more" title="更多操作" aria-label="更多操作" aria-haspopup="menu" onClick=${press}>
      <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>
    </button>`;
}

// src/view/parts/markdown.ts
function run({ text, bold, code, href, hit }, onLink) {
  const words = hit ? fe`<mark>${text}</mark>` : text;
  const styled = code ? fe`<code>${words}</code>` : bold ? fe`<b>${words}</b>` : words;
  if (!href) return styled;
  const follow2 = (event) => {
    event.preventDefault();
    onLink(href);
  };
  return fe`<a class="link" href=${href} title=${href} onClick=${follow2}>${styled}</a>`;
}
function block(one, onLink) {
  const runs2 = (all) => all.map((each) => run(each, onLink));
  if (one.kind === "heading") return fe`<div class=${`h h${one.level}`} role="heading" aria-level=${one.level}>${runs2(one.runs)}</div>`;
  if (one.kind === "code") return fe`<pre class="code"><${More} />${runs2(one.runs)}</pre>`;
  if (one.kind === "list") {
    const items = one.items.map((item) => fe`<li>${runs2(item)}</li>`);
    return one.ordered ? fe`<ol>${items}</ol>` : fe`<ul>${items}</ul>`;
  }
  if (one.kind === "table") {
    return fe`<div class="tablebox"><table>${one.rows.map((row, at) => fe`<tr>${row.map((cell) => at === 0 && one.rows.length > 1 ? fe`<th>${runs2(cell)}</th>` : fe`<td>${runs2(cell)}</td>`)}</tr>`)}</table></div>`;
  }
  return fe`<p>${runs2(one.runs)}</p>`;
}
function Markdown({ text, cut, sought, onLink }) {
  const blocks = Y(() => marked(markdown(text), sought), [text, sought]);
  return fe`<div class="md" ...${menuOn({ kind: "words", text, isCut: Boolean(cut) })}><${More} />${blocks.map((one) => block(one, onLink))}</div>`;
}
var plain2 = (text, sought, onLink) => plainRuns(text, sought).map((one) => run(one, onLink));
function Words({ text, sought, onLink }) {
  return fe`<div class="words">${plain2(text, sought, onLink)}</div>`;
}

// src/view/parts/picker.ts
var [SEARCHED_FROM2, MOST_DRAWN2] = [8, 60];
function Picker(props) {
  const { label, value, groups, hint = "选一个", now, disabled = false, quiet } = props;
  const [isOpen3, setOpen] = G(false);
  const chosen = groups.flatMap(({ options }) => options).find(({ id }) => id === value) ?? now;
  return fe`
    <span class="pick-anchor">
      <button class=${quiet ? "btn sm ghost pick-quiet" : "input wide pick"} aria-haspopup="dialog" aria-expanded=${isOpen3} aria-label=${`${label}：${chosen?.name ?? hint}`} title=${chosen?.name} disabled=${disabled} onClick=${() => setOpen(!isOpen3)}>
        ${quiet ? fe`<span class="cut">${quiet}</span>` : chosen ? fe`<${Said} one=${chosen} />` : fe`<span class="grow muted">${hint}</span>`}<${Down} /></button>
      ${isOpen3 && fe`<${Pop} label=${label} role="dialog" isWide onClose=${() => setOpen(false)}><${Inside} ...${props} close=${() => setOpen(false)} /><//>`}
    </span>`;
}
var Said = ({ one: { name, more, mark: mark2 } }) => fe`
  ${mark2 && fe`<span class="tool pick-mark">${mark2}</span>`}<span class="col grow"><span class="lines2 anywhere">${name}</span>${more && fe`<span class="tiny muted">${more}</span>`}</span>`;
function Inside({ label, value, groups, pick, find, none, last, close }) {
  const [words, setWords] = G("");
  const [isFilling, setFilling] = G(false);
  const box = Q(null);
  const all = groups.flatMap(({ options }) => options);
  const { shown: shown3, left: left2 } = narrowed(groups, words);
  const isSearched = all.length > 0 && (find !== void 0 || all.length > SEARCHED_FROM2);
  const Fill2 = last?.Fill;
  const lines = () => [...box.current.querySelectorAll(".pick-one")];
  const wasFilling = Q(false);
  K(() => {
    if (wasFilling.current !== isFilling) box.current.querySelector("input, select, button")?.focus();
    wasFilling.current = isFilling;
  }, [isFilling]);
  const take = ({ id, why }) => {
    if (why) return;
    close();
    if (id !== value) pick(id);
  };
  const onKey = (event) => {
    if (event.isComposing || isFilling) return;
    const search = box.current.querySelector("input");
    const [all2, at] = [lines(), lines().indexOf(event.target)];
    if (event.key === "Enter" && event.target === search) {
      event.preventDefault();
      return all2.find((one) => one.getAttribute("aria-disabled") !== "true" && one.getAttribute("role") === "option")?.click();
    }
    if (event.key === "ArrowUp" && at === 0 && search) {
      event.preventDefault();
      return search.focus();
    }
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, ...at >= 0 && { Home: 0, End: all2.length - 1 } }[event.key];
    if (to !== void 0) {
      event.preventDefault();
      event.stopPropagation();
      return all2[Math.max(0, Math.min(to, all2.length - 1))]?.focus();
    }
    if (at >= 0 && search && event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) search.focus();
  };
  if (isFilling && Fill2) return fe`<div key="fill" class="pick-fill" ref=${box}>${Fill2({ back: () => setFilling(false), close })}</div>`;
  return fe`
    <div key="all" ref=${box} onKeyDown=${onKey}>
      ${isSearched && fe`<input class="input pick-find" type="search" aria-label=${`${label}：搜索`} placeholder=${find ?? "搜索"} value=${words} onInput=${(event) => setWords(event.target.value)} />`}
      ${all.length === 0 ? fe`<div class="pick-none small muted" role="status">${none ?? "现在没有可以选的"}</div>` : fe`
        <div role="listbox" aria-label=${label}>${shown3.map(({ title, options }) => fe`
          <div key=${title} role="group" aria-label=${title || void 0}>
            ${title && fe`<div class="pick-title tiny muted" aria-hidden="true">${title}</div>`}
            ${options.map((one) => fe`
              <button key=${one.id} class="pick-one" role="option" aria-selected=${one.id === value} aria-disabled=${Boolean(one.why)} data-first=${one.id === value && !isSearched} title=${one.name} onClick=${() => take(one)}>
                <span class="pick-tick">${one.id === value && fe`<${Check} />`}</span><${Said} one=${one.why ? { ...one, more: one.why } : one} /></button>`)}
          </div>`)}</div>`}
      ${words && shown3.length === 0 ? fe`<div class="pick-none small muted" role="status">没有找到</div>` : left2 > 0 && fe`<div class="pick-none tiny muted">还有 ${left2} 个，搜名字就能找到</div>`}
      ${last && fe`<div class="line"></div><button class="pick-one pick-last" onClick=${() => {
    if (Fill2) return setFilling(true);
    close();
    last.act?.();
  }}>${last.name}</button>`}
    </div>`;
}
var spoken = (part) => typeof part === "string" ? part : "";
function narrowed(groups, typed) {
  const words = typed.trim().toLowerCase().split(/\s+/);
  const isFound2 = (title, { name, more, words: others = "" }) => {
    const text = `${title} ${name} ${spoken(more)} ${others}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const found2 = groups.map(({ title, options }) => ({ title, options: options.filter((one) => isFound2(title, one)) })).filter(({ options }) => options.length > 0);
  let room = MOST_DRAWN2;
  const shown3 = found2.flatMap(({ title, options }) => {
    const drawn3 = options.slice(0, room);
    room -= drawn3.length;
    return drawn3.length > 0 ? [{ title, options: drawn3 }] : [];
  });
  const count = (some) => some.reduce((sum, { options }) => sum + options.length, 0);
  return { shown: shown3, left: count(found2) - count(shown3) };
}

// src/view/feishu/project/parts.ts
var drawn = (path) => () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d=${path} /></svg>`;
var Out = drawn("M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5");
var Link = drawn("M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1");
var Chat2 = drawn("M4 5h16v11H9l-5 4z");
var Shot = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4 4 3 3-2.5 4 3.5" /></svg>`;
function toneOf(state, isDone = false) {
  if (/re-?open|重新打开|重开|退回|打回/i.test(state)) return "again";
  if (isDone || /closed|end\b|关闭|已终止|duplicated|重复/i.test(state)) return "done";
  if (/fixed|resolved|verif|review|已修复|已解决|待测|复测|评审|审核/i.test(state)) return "test";
  return /delay|reject|not present|延期|拒绝|不予|无法复现/i.test(state) ? "rest" : "todo";
}
var State = ({ name, isDone = false }) => fe`<span class=${`feishu-state cut ${toneOf(name, isDone)}`}>${name}</span>`;
var isUrgent = (name) => /p0|紧急|致命|阻塞|最高|blocker|critical/i.test(name);
var Priority = ({ name }) => fe`<span class=${`feishu-urgency ${isUrgent(name) ? "dangerfg" : ""}`}>${name}</span>`;
var isAdminIn = (app) => app.state.status.value?.me?.isAdmin === true;
var namesOf2 = (people) => people.map(({ name }) => name).join("、");
var Spin = () => fe`<span class="spin quiet" aria-hidden="true"></span>`;
var AT = { working: "正在修", waiting: "停着，等他批准", idle: "停着", closed: "停着" };
var whoIsAt = ({ who, isMine, agent, state }) => `${isMine ? "你" : who.name} 的 ${agent.name} ${isMine && state === "waiting" ? "停着，等你批准" : AT[state]}`;
var linkItems = (acts, link) => [
  { label: "在飞书里打开", act: () => acts.openLink(link) },
  LINE,
  { label: "复制链接", act: () => acts.copied(copy(link), "链接") }
];
function Choose({ label, value, options, pick, disabled = false }) {
  return fe`<${Picker} label=${label} value=${value} groups=${[{ title: "", options }]} pick=${pick} disabled=${disabled} />`;
}

// src/view/feishu/project/words.ts
var got = /* @__PURE__ */ new Map();
var MOST2 = 40;
async function fetchAll(ask, ref, address) {
  let [data, type] = ["", ""];
  for (let from2 = 0; from2 !== null; ) {
    const answer = await ask("feishu.project.piece", { ...ref, address, from: from2 });
    if (!answer.ok) return { why: answer.text };
    data += answer.value.data;
    type = answer.value.type;
    from2 = answer.value.next;
  }
  return { url: `data:${type};base64,${data}`, type };
}
function download(ask, ref, address) {
  const known = got.get(address) ?? fetchAll(ask, ref, address);
  got.delete(address);
  got.set(address, known);
  if (got.size > MOST2) got.delete(got.keys().next().value);
  void known.then((one) => {
    if ("why" in one) got.delete(address);
  });
  return known;
}
function Picture({ acts, refTo, name, address }) {
  const [shown3, setShown] = G(null);
  const [isLarge, setLarge] = G(false);
  const [tries, setTries] = G(0);
  J(() => {
    let isGone = false;
    setShown(null);
    void download(acts.ask, refTo, address).then((one) => {
      if (!isGone) setShown(one);
    });
    return () => {
      isGone = true;
    };
  }, [address, tries]);
  if (shown3 === null) return fe`<div class="feishu-picture small muted" role="status"><${Spin} /> 正在取图……</div>`;
  if ("why" in shown3) return fe`<div class="feishu-picture small muted">图没有取到：${shown3.why} <button class="link" onClick=${() => setTries(tries + 1)}>再取一次</button></div>`;
  if (!shown3.type.startsWith("image/")) return fe`<div class="feishu-picture small muted">${name || "附件"}：这里看不了，到飞书里打开</div>`;
  return fe`<button class=${`feishu-shot ${isLarge ? "large" : ""}`} title=${isLarge ? "缩小" : "放大"} aria-label=${`${name || "图片"}，${isLarge ? "缩小" : "放大"}`} onClick=${() => setLarge(!isLarge)}><img src=${shown3.url} alt=${name || "图片"} /></button>`;
}
function RichText({ acts, refTo, text }) {
  const parts = Y(() => partsOf2(text), [text]);
  return fe`<div class="feishu-text">${parts.map((part, at) => "words" in part ? fe`<${Markdown} key=${at} text=${part.words} sought=${NONE} onLink=${acts.openLink} />` : fe`<${Picture} key=${part.picture.address} acts=${acts} refTo=${refTo} name=${part.picture.name} address=${part.picture.address} />`)}</div>`;
}
var NONE = [];
function File({ acts, refTo, file, link }) {
  const [isOpen3, setOpen] = G(false);
  const isPicture = /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name);
  const size = file.bytes ? `，${file.bytes > 1048576 ? `${(file.bytes / 1048576).toFixed(1)} MB` : `${Math.ceil(file.bytes / 1024)} KB`}` : "";
  return fe`
    <div class="small"><button class="link" onClick=${() => isPicture ? setOpen(!isOpen3) : acts.openLink(link)}>${file.name}</button><span class="muted">${size}${isPicture ? "" : "，在飞书里打开"}</span></div>
    ${isOpen3 && fe`<${Picture} acts=${acts} refTo=${refTo} name=${file.name} address=${file.address} />`}`;
}
function inShort(text, most) {
  const line = inOneLine(text);
  return line.length > most ? `${line.slice(0, most)}…` : line;
}

// src/view/feishu/bot/parts.ts
var Robot = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v4M5 7h14v11H5zM9 21v-3M15 21v-3" /><circle cx="9.5" cy="12" r="1" /><circle cx="14.5" cy="12" r="1" /></svg>`;
var Plus = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>`;
var BotFace = ({ of: { id, picture }, size = 28 }) => picture ? fe`<img class="ava feishu-face" src=${picture} alt="" style=${`width:${size}px;height:${size}px`} />` : fe`<span class="ava feishu-face" style=${`width:${size}px;height:${size}px;background:hsl(${hueOf(id)} 58% 46%)`}><${Robot} /></span>`;
function PlaceFace({ place: { id, kind, name, who }, size = 28 }) {
  if (kind === "own") return fe`<${Avatar} id=${who?.id ?? id} name=${who?.name || name} size=${size} />`;
  return fe`<span class="ava feishu-face" aria-hidden="true" style=${`width:${size}px;height:${size}px;font-size:${Math.round(size * 0.46)}px;background:hsl(${hueOf(id)} 52% 45%)`}>${letterOf([...name][0] ?? "")}</span>`;
}
var isReady = ({ step }) => !["confirm", "refused", "expired", "check", "admin"].includes(step ?? "");
var isInUse = ({ step, knowsMe }) => !step || knowsMe && isReady({ step });
var whoIsAskedAbout = ({ pressed: pressed2, setup }) => pressed2 ?? setup?.pressed ?? null;
function Fold({ title, children }) {
  const [isOpen3, setOpen] = G(false);
  return fe`
    <button class="fold mt8" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}><span class="tri">${isOpen3 ? "▾" : "▸"}</span>${title}</button>
    ${isOpen3 && fe`<div class="mt4">${children}</div>`}`;
}
function JustDone({ state, acts, bot }) {
  const { justDone } = state;
  if (justDone?.bot !== bot) return null;
  return fe`
    <div class="note ok row gap6" role="status"><span class="grow">${justDone.words}</span>
      ${justDone.undo && fe`<button class="link" disabled=${state.doing.includes("undo")} onClick=${() => void acts.takeBack()}>撤销</button>`}<button class="link muted" onClick=${acts.forgetDone}>知道了</button></div>`;
}
var nameOf2 = ({ kind, name, who }) => kind === "group" ? name || "没有名字的群" : who?.isMe ? "我" : who?.name || name;
var calledIn = (place2) => place2.kind === "group" ? nameOf2(place2) : `和${nameOf2(place2)}的私聊`;
var isOutsider = ({ kind, who }) => kind === "own" && who?.id === null;
var mayWords = ({ kind, who, canAct, answerer }) => canAct || who?.isMe ? "能动手" : answerer?.onlyAnswers !== "asked" ? "只回答" : kind === "own" ? "不答他" : "只答点名的人";
var isBare = ({ answerer, isTold: isTold2, waitsForOk }) => Boolean(waitsForOk) || !answerer && !isTold2;
var brief = (title, most = 14) => inShort(title.split(/[：:]/)[0] || title, most);
var quoted = ({ kind, title }, most = 14) => kind === "new" ? "新开的会话" : `${kind === "bot" ? " Orca Bot" : ""}「${brief(title, most)}」`;
function headOf2(head, { title, project: project2, agent, kind, here }) {
  const rest = head.replaceAll("{会话名}", () => here ? "" : brief(title, 16)).replaceAll("{项目}", () => here ? "" : project2).replaceAll("{AI}", () => kind === "bot" ? "Orca Bot" : kind === "new" ? "AI" : agent.name).replace(/^[\s·]+|[\s·]+$/g, "");
  return rest;
}
var AnswererMark = ({ one }) => fe`<span class="tool">${one.kind === "session" ? fe`<${AgentMark} agent=${one.agent} />` : one.kind === "bot" ? fe`<${Robot} />` : fe`<${Plus} />`}</span>`;
function BotStateWords({ of: { state: { is, why, usedUp }, step, lacking, knowsMe } }) {
  const [words, tone] = is === "stopped" ? ["停用了", "muted"] : step === "confirm" || step === "refused" || step === "expired" ? ["还没建好", "warnfg"] : is === "refused" || is === "locked" ? ["密钥不能用了", "dangerfg"] : usedUp ? ["飞书次数用完了", "dangerfg"] : step === "admin" ? ["等管理员批准", "warnfg"] : !isInUse({ step, knowsMe }) ? ["还差几步", "warnfg"] : lacking > 0 ? ["要补一次授权", "warnfg"] : is === "online" ? ["已连接", "okfg"] : is === "away" ? ["连不上飞书", "dangerfg"] : ["正在连", "muted"];
  return fe`<span class=${`tiny noshrink feishu-is ${tone}`} title=${usedUp || why || void 0}>${words}</span>`;
}
var whomItAnswers = ({ onlyAnswers }) => onlyAnswers === "asked" ? "只答你和你点名的人" : "";
function whoIs(key, choices) {
  const orcaBot = choices?.bots?.find(({ id }) => key === `orca-bot:${id}`);
  if (orcaBot) return { who: { orcaBot }, one: { kind: "bot", title: orcaBot.name, onlyAnswers: "asked" } };
  const one = choices?.sessions.find((session) => session.key === key);
  return one ? { who: one.isLocal && one.here ? { local: one.here } : { session: one.key }, one } : null;
}
function ForTeam({ app, of }) {
  if (!of.isMine || !of.isForTeam) return null;
  return fe`<div class="small warnfg">这个会话现在全团队能看。在飞书里答，不用共享它。<button class="link inline" onClick=${() => app.acts.openDialog({ kind: "share", key: of.key })}>改回来</button></div>`;
}

// src/view/lib/uqr.mjs
var QrCodeDataType = /* @__PURE__ */ ((QrCodeDataType2) => {
  QrCodeDataType2[QrCodeDataType2["Border"] = -1] = "Border";
  QrCodeDataType2[QrCodeDataType2["Data"] = 0] = "Data";
  QrCodeDataType2[QrCodeDataType2["Function"] = 1] = "Function";
  QrCodeDataType2[QrCodeDataType2["Position"] = 2] = "Position";
  QrCodeDataType2[QrCodeDataType2["Timing"] = 3] = "Timing";
  QrCodeDataType2[QrCodeDataType2["Alignment"] = 4] = "Alignment";
  return QrCodeDataType2;
})(QrCodeDataType || {});
var LOW = [0, 1];
var MEDIUM = [1, 0];
var QUARTILE = [2, 3];
var HIGH = [3, 2];
var EccMap = {
  L: LOW,
  M: MEDIUM,
  Q: QUARTILE,
  H: HIGH
};
var NUMERIC_REGEX = /^\d*$/;
var ALPHANUMERIC_REGEX = /^[A-Z0-9 $%*+./:-]*$/;
var ALPHANUMERIC_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
var MIN_VERSION = 1;
var MAX_VERSION = 40;
var PENALTY_N1 = 3;
var PENALTY_N2 = 3;
var PENALTY_N3 = 40;
var PENALTY_N4 = 10;
var ECC_CODEWORDS_PER_BLOCK = [
  // Version: (note that index 0 is for padding, and is set to an illegal value)
  // 0,  1,  2,  3,  4,  5,  6,  7,  8,  9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40    Error correction level
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  // Low
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  // Medium
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  // Quartile
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
  // High
];
var NUM_ERROR_CORRECTION_BLOCKS = [
  // Version: (note that index 0 is for padding, and is set to an illegal value)
  // 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40    Error correction level
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  // Low
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  // Medium
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  // Quartile
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
  // High
];
var QrCode = class {
  /* -- Constructor (low level) and fields -- */
  // Creates a new QR Code with the given version number,
  // error correction level, data codeword bytes, and mask number.
  // This is a low-level API that most users should not use directly.
  // A mid-level API is the encodeSegments() function.
  constructor(version, ecc, dataCodewords, msk) {
    this.version = version;
    this.ecc = ecc;
    if (version < MIN_VERSION || version > MAX_VERSION)
      throw new RangeError("Version value out of range");
    if (msk < -1 || msk > 7)
      throw new RangeError("Mask value out of range");
    this.size = version * 4 + 17;
    const row = Array.from({ length: this.size }).fill(false);
    for (let i2 = 0; i2 < this.size; i2++) {
      this.modules.push(row.slice());
      this.types.push(row.map(() => 0));
    }
    this.drawFunctionPatterns();
    const allCodewords = this.addEccAndInterleave(dataCodewords);
    this.drawCodewords(allCodewords);
    if (msk === -1) {
      let minPenalty = 1e9;
      for (let i2 = 0; i2 < 8; i2++) {
        this.applyMask(i2);
        this.drawFormatBits(i2);
        const penalty = this.getPenaltyScore();
        if (penalty < minPenalty) {
          msk = i2;
          minPenalty = penalty;
        }
        this.applyMask(i2);
      }
    }
    this.mask = msk;
    this.applyMask(msk);
    this.drawFormatBits(msk);
  }
  /* -- Fields -- */
  // The width and height of this QR Code, measured in modules, between
  // 21 and 177 (inclusive). This is equal to version * 4 + 17.
  size;
  // The index of the mask pattern used in this QR Code, which is between 0 and 7 (inclusive).
  // Even if a QR Code is created with automatic masking requested (mask = -1),
  // the resulting object still has a mask value between 0 and 7.
  mask;
  // The modules of this QR Code (false = light, true = dark).
  // Immutable after constructor finishes. Accessed through getModule().
  modules = [];
  types = [];
  /* -- Accessor methods -- */
  // Returns the color of the module (pixel) at the given coordinates, which is false
  // for light or true for dark. The top left corner has the coordinates (x=0, y=0).
  // If the given coordinates are out of bounds, then false (light) is returned.
  getModule(x2, y2) {
    return x2 >= 0 && x2 < this.size && y2 >= 0 && y2 < this.size && this.modules[y2][x2];
  }
  /* -- Private helper methods for constructor: Drawing function modules -- */
  // Reads this object's version field, and draws and marks all function modules.
  drawFunctionPatterns() {
    for (let i2 = 0; i2 < this.size; i2++) {
      this.setFunctionModule(6, i2, i2 % 2 === 0, QrCodeDataType.Timing);
      this.setFunctionModule(i2, 6, i2 % 2 === 0, QrCodeDataType.Timing);
    }
    this.drawFinderPattern(3, 3);
    this.drawFinderPattern(this.size - 4, 3);
    this.drawFinderPattern(3, this.size - 4);
    const alignPatPos = this.getAlignmentPatternPositions();
    const numAlign = alignPatPos.length;
    for (let i2 = 0; i2 < numAlign; i2++) {
      for (let j2 = 0; j2 < numAlign; j2++) {
        if (!(i2 === 0 && j2 === 0 || i2 === 0 && j2 === numAlign - 1 || i2 === numAlign - 1 && j2 === 0))
          this.drawAlignmentPattern(alignPatPos[i2], alignPatPos[j2]);
      }
    }
    this.drawFormatBits(0);
    this.drawVersion();
  }
  // Draws two copies of the format bits (with its own error correction code)
  // based on the given mask and this object's error correction level field.
  drawFormatBits(mask) {
    const data = this.ecc[1] << 3 | mask;
    let rem = data;
    for (let i2 = 0; i2 < 10; i2++)
      rem = rem << 1 ^ (rem >>> 9) * 1335;
    const bits = (data << 10 | rem) ^ 21522;
    for (let i2 = 0; i2 <= 5; i2++)
      this.setFunctionModule(8, i2, getBit(bits, i2));
    this.setFunctionModule(8, 7, getBit(bits, 6));
    this.setFunctionModule(8, 8, getBit(bits, 7));
    this.setFunctionModule(7, 8, getBit(bits, 8));
    for (let i2 = 9; i2 < 15; i2++)
      this.setFunctionModule(14 - i2, 8, getBit(bits, i2));
    for (let i2 = 0; i2 < 8; i2++)
      this.setFunctionModule(this.size - 1 - i2, 8, getBit(bits, i2));
    for (let i2 = 8; i2 < 15; i2++)
      this.setFunctionModule(8, this.size - 15 + i2, getBit(bits, i2));
    this.setFunctionModule(8, this.size - 8, true);
  }
  // Draws two copies of the version bits (with its own error correction code),
  // based on this object's version field, iff 7 <= version <= 40.
  drawVersion() {
    if (this.version < 7)
      return;
    let rem = this.version;
    for (let i2 = 0; i2 < 12; i2++)
      rem = rem << 1 ^ (rem >>> 11) * 7973;
    const bits = this.version << 12 | rem;
    for (let i2 = 0; i2 < 18; i2++) {
      const color = getBit(bits, i2);
      const a2 = this.size - 11 + i2 % 3;
      const b2 = Math.floor(i2 / 3);
      this.setFunctionModule(a2, b2, color);
      this.setFunctionModule(b2, a2, color);
    }
  }
  // Draws a 9*9 finder pattern including the border separator,
  // with the center module at (x, y). Modules can be out of bounds.
  drawFinderPattern(x2, y2) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = x2 + dx;
        const yy = y2 + dy;
        if (xx >= 0 && xx < this.size && yy >= 0 && yy < this.size)
          this.setFunctionModule(xx, yy, dist !== 2 && dist !== 4, QrCodeDataType.Position);
      }
    }
  }
  // Draws a 5*5 alignment pattern, with the center module
  // at (x, y). All modules must be in bounds.
  drawAlignmentPattern(x2, y2) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        this.setFunctionModule(
          x2 + dx,
          y2 + dy,
          Math.max(Math.abs(dx), Math.abs(dy)) !== 1,
          QrCodeDataType.Alignment
        );
      }
    }
  }
  // Sets the color of a module and marks it as a function module.
  // Only used by the constructor. Coordinates must be in bounds.
  setFunctionModule(x2, y2, isDark, type = QrCodeDataType.Function) {
    this.modules[y2][x2] = isDark;
    this.types[y2][x2] = type;
  }
  /* -- Private helper methods for constructor: Codewords and masking -- */
  // Returns a new byte string representing the given data with the appropriate error correction
  // codewords appended to it, based on this object's version and error correction level.
  addEccAndInterleave(data) {
    const ver = this.version;
    const ecl = this.ecc;
    if (data.length !== getNumDataCodewords(ver, ecl))
      throw new RangeError("Invalid argument");
    const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ecl[0]][ver];
    const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ecl[0]][ver];
    const rawCodewords = Math.floor(getNumRawDataModules(ver) / 8);
    const numShortBlocks = numBlocks - rawCodewords % numBlocks;
    const shortBlockLen = Math.floor(rawCodewords / numBlocks);
    const blocks = [];
    const rsDiv = reedSolomonComputeDivisor(blockEccLen);
    for (let i2 = 0, k2 = 0; i2 < numBlocks; i2++) {
      const dat = data.slice(k2, k2 + shortBlockLen - blockEccLen + (i2 < numShortBlocks ? 0 : 1));
      k2 += dat.length;
      const ecc = reedSolomonComputeRemainder(dat, rsDiv);
      if (i2 < numShortBlocks)
        dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const result = [];
    for (let i2 = 0; i2 < blocks[0].length; i2++) {
      blocks.forEach((block2, j2) => {
        if (i2 !== shortBlockLen - blockEccLen || j2 >= numShortBlocks)
          result.push(block2[i2]);
      });
    }
    return result;
  }
  // Draws the given sequence of 8-bit codewords (data and error correction) onto the entire
  // data area of this QR Code. Function modules need to be marked off before this is called.
  drawCodewords(data) {
    if (data.length !== Math.floor(getNumRawDataModules(this.version) / 8))
      throw new RangeError("Invalid argument");
    let i2 = 0;
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6)
        right = 5;
      for (let vert = 0; vert < this.size; vert++) {
        for (let j2 = 0; j2 < 2; j2++) {
          const x2 = right - j2;
          const upward = (right + 1 & 2) === 0;
          const y2 = upward ? this.size - 1 - vert : vert;
          if (!this.types[y2][x2] && i2 < data.length * 8) {
            this.modules[y2][x2] = getBit(data[i2 >>> 3], 7 - (i2 & 7));
            i2++;
          }
        }
      }
    }
  }
  // XORs the codeword modules in this QR Code with the given mask pattern.
  // The function modules must be marked and the codeword bits must be drawn
  // before masking. Due to the arithmetic of XOR, calling applyMask() with
  // the same mask value a second time will undo the mask. A final well-formed
  // QR Code needs exactly one (not zero, two, etc.) mask applied.
  applyMask(mask) {
    if (mask < 0 || mask > 7)
      throw new RangeError("Mask value out of range");
    for (let y2 = 0; y2 < this.size; y2++) {
      for (let x2 = 0; x2 < this.size; x2++) {
        let invert;
        switch (mask) {
          case 0:
            invert = (x2 + y2) % 2 === 0;
            break;
          case 1:
            invert = y2 % 2 === 0;
            break;
          case 2:
            invert = x2 % 3 === 0;
            break;
          case 3:
            invert = (x2 + y2) % 3 === 0;
            break;
          case 4:
            invert = (Math.floor(x2 / 3) + Math.floor(y2 / 2)) % 2 === 0;
            break;
          case 5:
            invert = x2 * y2 % 2 + x2 * y2 % 3 === 0;
            break;
          case 6:
            invert = (x2 * y2 % 2 + x2 * y2 % 3) % 2 === 0;
            break;
          case 7:
            invert = ((x2 + y2) % 2 + x2 * y2 % 3) % 2 === 0;
            break;
          default:
            throw new Error("Unreachable");
        }
        if (!this.types[y2][x2] && invert)
          this.modules[y2][x2] = !this.modules[y2][x2];
      }
    }
  }
  // Calculates and returns the penalty score based on state of this QR Code's current modules.
  // This is used by the automatic mask choice algorithm to find the mask pattern that yields the lowest score.
  getPenaltyScore() {
    let result = 0;
    for (let y2 = 0; y2 < this.size; y2++) {
      let runColor = false;
      let runX = 0;
      const runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (let x2 = 0; x2 < this.size; x2++) {
        if (this.modules[y2][x2] === runColor) {
          runX++;
          if (runX === 5)
            result += PENALTY_N1;
          else if (runX > 5)
            result++;
        } else {
          this.finderPenaltyAddHistory(runX, runHistory);
          if (!runColor)
            result += this.finderPenaltyCountPatterns(runHistory) * PENALTY_N3;
          runColor = this.modules[y2][x2];
          runX = 1;
        }
      }
      result += this.finderPenaltyTerminateAndCount(runColor, runX, runHistory) * PENALTY_N3;
    }
    for (let x2 = 0; x2 < this.size; x2++) {
      let runColor = false;
      let runY = 0;
      const runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (let y2 = 0; y2 < this.size; y2++) {
        if (this.modules[y2][x2] === runColor) {
          runY++;
          if (runY === 5)
            result += PENALTY_N1;
          else if (runY > 5)
            result++;
        } else {
          this.finderPenaltyAddHistory(runY, runHistory);
          if (!runColor)
            result += this.finderPenaltyCountPatterns(runHistory) * PENALTY_N3;
          runColor = this.modules[y2][x2];
          runY = 1;
        }
      }
      result += this.finderPenaltyTerminateAndCount(runColor, runY, runHistory) * PENALTY_N3;
    }
    for (let y2 = 0; y2 < this.size - 1; y2++) {
      for (let x2 = 0; x2 < this.size - 1; x2++) {
        const color = this.modules[y2][x2];
        if (color === this.modules[y2][x2 + 1] && color === this.modules[y2 + 1][x2] && color === this.modules[y2 + 1][x2 + 1]) {
          result += PENALTY_N2;
        }
      }
    }
    let dark = 0;
    for (const row of this.modules)
      dark = row.reduce((sum, color) => sum + (color ? 1 : 0), dark);
    const total = this.size * this.size;
    const k2 = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    result += k2 * PENALTY_N4;
    return result;
  }
  /* -- Private helper functions -- */
  // Returns an ascending list of positions of alignment patterns for this version number.
  // Each position is in the range [0,177), and are used on both the x and y axes.
  // This could be implemented as lookup table of 40 variable-length lists of integers.
  getAlignmentPatternPositions() {
    if (this.version === 1) {
      return [];
    } else {
      const numAlign = Math.floor(this.version / 7) + 2;
      const step = this.version === 32 ? 26 : Math.ceil((this.version * 4 + 4) / (numAlign * 2 - 2)) * 2;
      const result = [6];
      for (let pos = this.size - 7; result.length < numAlign; pos -= step)
        result.splice(1, 0, pos);
      return result;
    }
  }
  // Can only be called immediately after a light run is added, and
  // returns either 0, 1, or 2. A helper function for getPenaltyScore().
  finderPenaltyCountPatterns(runHistory) {
    const n2 = runHistory[1];
    const core = n2 > 0 && runHistory[2] === n2 && runHistory[3] === n2 * 3 && runHistory[4] === n2 && runHistory[5] === n2;
    return (core && runHistory[0] >= n2 * 4 && runHistory[6] >= n2 ? 1 : 0) + (core && runHistory[6] >= n2 * 4 && runHistory[0] >= n2 ? 1 : 0);
  }
  // Must be called at the end of a line (row or column) of modules. A helper function for getPenaltyScore().
  finderPenaltyTerminateAndCount(currentRunColor, currentRunLength, runHistory) {
    if (currentRunColor) {
      this.finderPenaltyAddHistory(currentRunLength, runHistory);
      currentRunLength = 0;
    }
    currentRunLength += this.size;
    this.finderPenaltyAddHistory(currentRunLength, runHistory);
    return this.finderPenaltyCountPatterns(runHistory);
  }
  // Pushes the given value to the front and drops the last value. A helper function for getPenaltyScore().
  finderPenaltyAddHistory(currentRunLength, runHistory) {
    if (runHistory[0] === 0)
      currentRunLength += this.size;
    runHistory.pop();
    runHistory.unshift(currentRunLength);
  }
};
function appendBits(val, len, bb) {
  if (len < 0 || len > 31 || val >>> len !== 0)
    throw new RangeError("Value out of range");
  for (let i2 = len - 1; i2 >= 0; i2--)
    bb.push(val >>> i2 & 1);
}
function getBit(x2, i2) {
  return (x2 >>> i2 & 1) !== 0;
}
var QrSegment = class {
  // Creates a new QR Code segment with the given attributes and data.
  // The character count (numChars) must agree with the mode and the bit buffer length,
  // but the constraint isn't checked. The given bit buffer is cloned and stored.
  constructor(mode, numChars, bitData) {
    this.mode = mode;
    this.numChars = numChars;
    this.bitData = bitData;
    if (numChars < 0)
      throw new RangeError("Invalid argument");
    this.bitData = bitData.slice();
  }
  /* -- Methods -- */
  // Returns a new copy of the data bits of this segment.
  getData() {
    return this.bitData.slice();
  }
};
var MODE_NUMERIC = [1, 10, 12, 14];
var MODE_ALPHANUMERIC = [2, 9, 11, 13];
var MODE_BYTE = [4, 8, 16, 16];
function numCharCountBits(mode, ver) {
  return mode[Math.floor((ver + 7) / 17) + 1];
}
function makeBytes(data) {
  const bb = [];
  for (const b2 of data)
    appendBits(b2, 8, bb);
  return new QrSegment(MODE_BYTE, data.length, bb);
}
function makeNumeric(digits) {
  if (!isNumeric(digits))
    throw new RangeError("String contains non-numeric characters");
  const bb = [];
  for (let i2 = 0; i2 < digits.length; ) {
    const n2 = Math.min(digits.length - i2, 3);
    appendBits(Number.parseInt(digits.substring(i2, i2 + n2), 10), n2 * 3 + 1, bb);
    i2 += n2;
  }
  return new QrSegment(MODE_NUMERIC, digits.length, bb);
}
function makeAlphanumeric(text) {
  if (!isAlphanumeric(text))
    throw new RangeError("String contains unencodable characters in alphanumeric mode");
  const bb = [];
  let i2;
  for (i2 = 0; i2 + 2 <= text.length; i2 += 2) {
    let temp = ALPHANUMERIC_CHARSET.indexOf(text.charAt(i2)) * 45;
    temp += ALPHANUMERIC_CHARSET.indexOf(text.charAt(i2 + 1));
    appendBits(temp, 11, bb);
  }
  if (i2 < text.length)
    appendBits(ALPHANUMERIC_CHARSET.indexOf(text.charAt(i2)), 6, bb);
  return new QrSegment(MODE_ALPHANUMERIC, text.length, bb);
}
function makeSegments(text) {
  if (text === "")
    return [];
  else if (isNumeric(text))
    return [makeNumeric(text)];
  else if (isAlphanumeric(text))
    return [makeAlphanumeric(text)];
  else
    return [makeBytes(toUtf8ByteArray(text))];
}
function isNumeric(text) {
  return NUMERIC_REGEX.test(text);
}
function isAlphanumeric(text) {
  return ALPHANUMERIC_REGEX.test(text);
}
function getTotalBits(segs, version) {
  let result = 0;
  for (const seg of segs) {
    const ccbits = numCharCountBits(seg.mode, version);
    if (seg.numChars >= 1 << ccbits)
      return Number.POSITIVE_INFINITY;
    result += 4 + ccbits + seg.bitData.length;
  }
  return result;
}
function toUtf8ByteArray(str) {
  str = encodeURI(str);
  const result = [];
  for (let i2 = 0; i2 < str.length; i2++) {
    if (str.charAt(i2) !== "%") {
      result.push(str.charCodeAt(i2));
    } else {
      result.push(Number.parseInt(str.substring(i2 + 1, i2 + 3), 16));
      i2 += 2;
    }
  }
  return result;
}
function getNumRawDataModules(ver) {
  if (ver < MIN_VERSION || ver > MAX_VERSION)
    throw new RangeError("Version number out of range");
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7)
      result -= 36;
  }
  return result;
}
function getNumDataCodewords(ver, ecl) {
  return Math.floor(getNumRawDataModules(ver) / 8) - ECC_CODEWORDS_PER_BLOCK[ecl[0]][ver] * NUM_ERROR_CORRECTION_BLOCKS[ecl[0]][ver];
}
function reedSolomonComputeDivisor(degree) {
  if (degree < 1 || degree > 255)
    throw new RangeError("Degree out of range");
  const result = [];
  for (let i2 = 0; i2 < degree - 1; i2++)
    result.push(0);
  result.push(1);
  let root = 1;
  for (let i2 = 0; i2 < degree; i2++) {
    for (let j2 = 0; j2 < result.length; j2++) {
      result[j2] = reedSolomonMultiply(result[j2], root);
      if (j2 + 1 < result.length)
        result[j2] ^= result[j2 + 1];
    }
    root = reedSolomonMultiply(root, 2);
  }
  return result;
}
function reedSolomonComputeRemainder(data, divisor) {
  const result = divisor.map((_2) => 0);
  for (const b2 of data) {
    const factor = b2 ^ result.shift();
    result.push(0);
    divisor.forEach((coef, i2) => result[i2] ^= reedSolomonMultiply(coef, factor));
  }
  return result;
}
function reedSolomonMultiply(x2, y2) {
  if (x2 >>> 8 !== 0 || y2 >>> 8 !== 0)
    throw new RangeError("Byte out of range");
  let z2 = 0;
  for (let i2 = 7; i2 >= 0; i2--) {
    z2 = z2 << 1 ^ (z2 >>> 7) * 285;
    z2 ^= (y2 >>> i2 & 1) * x2;
  }
  return z2;
}
function encodeSegments(segs, ecl, minVersion = 1, maxVersion = 40, mask = -1, boostEcl = true) {
  if (!(MIN_VERSION <= minVersion && minVersion <= maxVersion && maxVersion <= MAX_VERSION) || mask < -1 || mask > 7) {
    throw new RangeError("Invalid value");
  }
  let version;
  let dataUsedBits;
  for (version = minVersion; ; version++) {
    const dataCapacityBits2 = getNumDataCodewords(version, ecl) * 8;
    const usedBits = getTotalBits(segs, version);
    if (usedBits <= dataCapacityBits2) {
      dataUsedBits = usedBits;
      break;
    }
    if (version >= maxVersion)
      throw new RangeError("Data too long");
  }
  for (const newEcl of [MEDIUM, QUARTILE, HIGH]) {
    if (boostEcl && dataUsedBits <= getNumDataCodewords(version, newEcl) * 8)
      ecl = newEcl;
  }
  const bb = [];
  for (const seg of segs) {
    appendBits(seg.mode[0], 4, bb);
    appendBits(seg.numChars, numCharCountBits(seg.mode, version), bb);
    for (const b2 of seg.getData())
      bb.push(b2);
  }
  const dataCapacityBits = getNumDataCodewords(version, ecl) * 8;
  appendBits(0, Math.min(4, dataCapacityBits - bb.length), bb);
  appendBits(0, (8 - bb.length % 8) % 8, bb);
  for (let padByte = 236; bb.length < dataCapacityBits; padByte ^= 236 ^ 17)
    appendBits(padByte, 8, bb);
  const dataCodewords = Array.from({ length: Math.ceil(bb.length / 8) }, () => 0);
  bb.forEach((b2, i2) => dataCodewords[i2 >>> 3] |= b2 << 7 - (i2 & 7));
  return new QrCode(version, ecl, dataCodewords, mask);
}
function encode(data, options) {
  const {
    ecc = "L",
    boostEcc = false,
    minVersion = 1,
    maxVersion = 40,
    maskPattern = -1,
    border = 1
  } = options || {};
  const segment = typeof data === "string" ? makeSegments(data) : Array.isArray(data) ? [makeBytes(data)] : void 0;
  if (!segment)
    throw new Error(`uqr only supports encoding string and binary data, but got: ${typeof data}`);
  const qr = encodeSegments(
    segment,
    EccMap[ecc],
    minVersion,
    maxVersion,
    maskPattern,
    boostEcc
  );
  const result = addBorder({
    version: qr.version,
    maskPattern: qr.mask,
    size: qr.size,
    data: qr.modules,
    types: qr.types
  }, border);
  if (options?.invert)
    result.data = result.data.map((row) => row.map((mod) => !mod));
  options?.onEncoded?.(result);
  return result;
}
function addBorder(input, border = 1) {
  if (!border)
    return input;
  const { size } = input;
  const newSize = size + border * 2;
  input.size = newSize;
  input.data.forEach((row) => {
    for (let i2 = 0; i2 < border; i2++) {
      row.unshift(false);
      row.push(false);
    }
  });
  for (let i2 = 0; i2 < border; i2++) {
    input.data.unshift(Array.from({ length: newSize }, (_2) => false));
    input.data.push(Array.from({ length: newSize }, (_2) => false));
  }
  const b2 = QrCodeDataType.Border;
  input.types.forEach((row) => {
    for (let i2 = 0; i2 < border; i2++) {
      row.unshift(b2);
      row.push(b2);
    }
  });
  for (let i2 = 0; i2 < border; i2++) {
    input.types.unshift(Array.from({ length: newSize }, (_2) => b2));
    input.types.push(Array.from({ length: newSize }, (_2) => b2));
  }
  return input;
}

// src/view/feishu/scan.ts
var [WIDE, SQUARE, MOST3] = [134, 3, 300];
var two = (number) => String(number).padStart(2, "0");
function drawn2(link) {
  try {
    const { size, data } = encode(link, { ecc: "L", border: 0 });
    const wide = size * Math.max(SQUARE, Math.floor(WIDE / size));
    if (wide > MOST3) return null;
    const path = data.flatMap((row, y2) => row.flatMap((isDark, x2) => isDark ? `M${x2} ${y2}h1v1h-1z` : [])).join("");
    return { size, wide, path };
  } catch {
    return null;
  }
}
function Left({ app, until }) {
  const [now, setNow] = G(app.state.now);
  K(() => app.acts.everySecond(setNow), []);
  const seconds = Math.max(0, Math.round((until - now) / 1e3));
  return fe`<span aria-hidden="true"> · ${Math.floor(seconds / 60)}:${two(seconds % 60)} 后过期</span>`;
}
function ScanToAgree({ app, link, until, state, isBusy = false, lead = "用你自己的飞书扫", openLink, copied, onAgain, onCancel }) {
  const square = Y(() => drawn2(link), [link]);
  const isOver = state !== "waits";
  return fe`
    <div class="feishu-scan mt8">
      <div class="row gap12 said wrap">
        ${square && fe`
          <div class=${`feishu-square ${isOver ? "over" : ""}`}><svg width=${square.wide} height=${square.wide} viewBox=${`0 0 ${square.size} ${square.size}`} fill="currentColor" shape-rendering="crispEdges" role="img" aria-label="用飞书扫的二维码"><path d=${square.path} /></svg></div>`}
        <div class="col gap6 feishu-ways"><b>${square ? lead : "到飞书的网页上，用你自己的账号点同意"}</b>
          ${isOver ? fe`<span class="small warnfg" role="status">${state === "refused" ? "你在飞书里点了取消" : "过期了"}</span><button class="btn sm pri" disabled=${isBusy} onClick=${onAgain}>${isBusy ? "正在拿新的…" : "换一个"}</button>` : fe`<button class="btn sm" onClick=${() => openLink(link)}>在浏览器中打开</button><button class="link small" onClick=${() => copied(copy(link), "链接")}>复制链接</button>`}
        </div>
      </div>
      <div class="row gap6 small muted mt8">${isOver ? fe`<span class="grow"></span>` : fe`<${Spin} /><span class="grow" role="status">${square ? "正在等待扫码" : "正在等你同意"}<${Left} key=${until} app=${app} until=${until} /></span>`}${onCancel && fe`<button class="link small" onClick=${onCancel}>取消</button>`}</div>
    </div>`;
}

// src/view/feishu/bot/setup.ts
var AGREED = [
  ["看别人私聊它的话", "不然不知道你在跟它说什么"],
  ["看群里 @ 它的话", "群里别的话它看不到"],
  ["以它自己的名字发消息", "答你的时候用，不会冒充你"],
  ["看被引用的那一句", "你私聊它时引用一句，它才知道是哪一句。群里引用别人的话它看不到"],
  ["贴一个“收到”", "让你知道它看到了"],
  ["看自己在哪些群里、几个人", "接上之前告诉你多少人看得到"],
  ["看群里说话的人叫什么", "告诉主人是谁在问"],
  ["被拉进群、移出群时知道", "面板上那一行才对得上"],
  ["按邮箱查一个人在不在公司里", "登录过飞书的人，它按邮箱认得出是谁。你的邮箱对不上的，建好以后问一句是不是你"],
  ["改自己发的卡片", "“流式卡片”一段一段长出来，要用它"]
];
function Step({ is, words, more, children }) {
  const mark2 = is === "done" ? fe`<span class="okfg"><${Check} /></span>` : fe`<span class=${is === "now" ? "feishu-next" : "feishu-await"}></span>`;
  return fe`<div class="feishu-step">${mark2}<div class="col grow"><span class=${is === "later" ? "muted" : ""}>${words}</span>${more && fe`<span class="small muted">${more}</span>`}</div>${children}</div>`;
}
var whyNot2 = ({ state: { is, why } }) => is === "online" ? why : is === "connecting" ? "正在连飞书……" : `现在连不上飞书${why && `：${why}`}`;
function SetUp(here) {
  const { bot } = here;
  const { setup } = bot;
  if (!setup?.step) return null;
  if (isInUse(bot)) return bot.state.is === "stopped" ? null : fe`<${InUse} ...${here} byHand=${setup.byHand} />`;
  const isChosen = !["confirm", "refused", "expired"].includes(setup.step);
  return bot.isOwnApp && isChosen ? fe`<${OwnApp} ...${here} setup=${setup} />` : fe`<${NewApp} ...${here} setup=${setup} />`;
}
function InUse({ byHand = [], ...here }) {
  const { acts, bot } = here;
  const place2 = bot.groups.find(({ answerer }) => answerer) ?? null;
  return fe`
    <div class="card mt8">
      <b>${whyNot2(bot) || "已经能用了"}</b>
      <div class="small muted">它认得你，随时可以私聊它。${place2 ? "" : "想在群里用，再做这一步："}</div>
      <${Group} ...${here} isNow place=${place2} />
      ${place2?.link && fe`<${Step} is="now" words="在群里 @ 它问一句"><button class="btn sm pri" onClick=${() => void acts.open(place2.link)}>去群里 @ 它</button><//>`}
      ${byHand.length > 0 && fe`<${Fold} title="跟它说话没有回"><${ByHand} acts=${acts} byHand=${byHand} is="later" /><//>`}
    </div>`;
}
var ByHand = ({ acts, byHand, is, more }) => byHand.map(({ what, link }) => fe`<${Step} key=${link} is=${is} words=${what} more=${more}><button class="btn sm" onClick=${() => void acts.open(link)}>去看</button><//>`);
function NewApp({ setup, ...here }) {
  const { app, state, acts, bot } = here;
  const { step, link, lacks = [] } = setup;
  const isMade = step !== "confirm" && step !== "refused" && step !== "expired";
  const isTried = step === "group" || step === "answer";
  const isAllowed = isMade && step !== "check" && step !== "admin";
  const place2 = bot.groups.find(({ answerer }) => answerer);
  const isAsking2 = state.doing.includes(`link ${bot.id}`);
  return fe`
    <div class="card mt8">
      <b>${isMade ? "还差几步" : bot.isOwnApp ? "还没选好" : "还没建好"}</b>
      ${step === "refused" && fe`<div class="note warn mt8"><b>你在飞书里点了取消。</b>再来一次会换一个新的码。</div>`}
      ${step === "expired" && fe`<div class="note warn mt8"><b>过期了，没有等到你确认。</b>再来一次会换一个新的码。</div>`}
      <${Step} is=${isMade ? "done" : "now"} words=${isMade ? `建好了，${lacks.length > 0 ? `还少 ${lacks.length} 项权限` : "授权了"}${bot.knowsMe ? "，也认出了你" : ""}` : bot.isOwnApp ? "在飞书的页面里选一个你已有的应用" : "在飞书里确认一次"} more=${!isMade && (bot.isOwnApp ? "选好点确认，就接上了" : "点一次“确认创建”，就建好、授权")}>
        ${!isMade && !(step === "confirm" && link) && fe`<button class="btn sm pri" disabled=${isAsking2} onClick=${() => void acts.askLink(bot.id)}>${isAsking2 ? "正在拿链接…" : "再来一次"}</button>`}
      <//>
      ${step === "confirm" && link && fe`<${ScanToAgree} app=${app} link=${link.link} until=${link.until} state=${link.until > app.state.now ? "waits" : "expired"} isBusy=${isAsking2}
        openLink=${(address) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.askLink(bot.id)} onCancel=${() => void acts.remove(bot)} />`}
      ${!isMade && bot.isOwnApp && fe`<div class="note warn mt8">它要是还接在别的程序上（包括 Orca），先在那边断开，不然消息会被分走。飞书会列出要给它的权限，确认前看一眼；我们不要求改它原来的设置，还缺的权限接上以后再补。</div>`}
      ${!isMade && !bot.isOwnApp && fe`<${Fold} title="它会要哪几项权限"><div class="feishu-scopes">${AGREED.map(([what, why]) => fe`<div key=${what}>${what}<div class="tiny muted">${why}</div></div>`)}</div><div class="tiny muted mt4">它不读群里别的话，不看你的日历和文档；公司的通讯录里，它只能按邮箱查一个人的编号，别的看不到。</div><//>`}
      ${step === "check" && fe`<div class="feishu-step"><${Spin} /><span class="grow muted">${whyNot2(bot) || "正在看它能不能用……"}</span></div>`}
      ${isAllowed && !bot.knowsMe && setup.pressed === null && bot.by.id === app.state.status.value?.me?.id && fe`<${KnowsMe} ...${here} words="让它认得你" />`}
      ${step === "admin" && fe`<${Step} is="now" words="等公司的飞书管理员批准，批了这里自己会变">${setup.adminLink && fe`<button class="btn sm" onClick=${() => acts.copied(copy(forAdmin(bot, setup.adminLink)), "审批链接，发给公司的飞书管理员")}>复制审批链接</button>`}<//>`}
      <${Step} is=${isTried ? "done" : step === "hello" ? "now" : "later"} words=${isTried ? "收得到，也发得出" : "在飞书里跟它说一句"} more=${step === "hello" && (whyNot2(bot) || "它马上会答。没有答的话，这里写为什么")}>
        ${step === "hello" && bot.chatLink && fe`<button class="btn sm pri" onClick=${() => void acts.open(bot.chatLink)}>打开私聊</button>`}
      <//>
      ${bot.bound !== void 0 && fe`<${Step} is=${bot.bound ? "done" : isTried ? "now" : "later"} words=${bot.bound ? `选好了，由${quoted(bot.bound, 10)}来答` : "选一个会话来答"} more=${!bot.bound && isAllowed && "在下面“由哪个会话回答”里选，群和私聊都跟着它"} />`}
      <${Group} bot=${bot} isNow=${isTried} place=${place2 ?? null} more=${isMade && !isAllowed ? "批了以后才能进群" : ""} />
      <${Step} is=${place2 && isTried ? "now" : "later"} words="群里第一次有人问，它答回去">
        ${place2?.link && isTried && fe`<button class="btn sm pri" onClick=${() => void acts.open(place2.link)}>去群里 @ 它</button>`}
      <//>
    </div>`;
}
function Group({ bot, isNow, place: place2, more }) {
  if (place2) return fe`<${Step} is="done" words=${`进了 ${nameOf2(place2)}，由${quoted(place2.answerer, 10)}来答`} />`;
  const isIn = bot.groups.length > 0;
  return fe`<${Step} is=${isNow ? "now" : "later"} words=${isIn ? "进群了，还没有会话在那里答" : "拉进一个群"} more=${isNow && !isIn ? `在飞书里打开那个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${bot.name}」加进去。加好以后，这里自己会变` : isNow ? "在“由哪个会话回答”里选一个，它就在群里答了" : more} />`;
}
function KnowsMe({ app, state, acts, bot, words, isReady: isReady2 = true }) {
  const asked3 = state.all.value?.signIn?.bot === bot.id ? state.all.value.signIn : null;
  const isBusy = state.doing.includes("sign in");
  return fe`
    <${Step} is=${isReady2 ? "now" : "later"} words=${words}>
      ${isReady2 && !asked3 && fe`<button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.signIn(bot.id)}>${isBusy ? "正在拿二维码…" : "扫码"}</button>`}
    <//>
    ${asked3 && fe`<${ScanToAgree} app=${app} link=${asked3.link} until=${asked3.until} state=${asked3.state} isBusy=${isBusy} openLink=${(address) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.signIn(bot.id)} onCancel=${() => void acts.stopSignIn(bot.id)} />`}`;
}
function WhoPressed({ state, acts, bot, isNamed = false }) {
  const pressed2 = whoIsAskedAbout(bot);
  if (!pressed2) return null;
  const isBusy = state.doing.includes(`maker ${bot.id}`);
  return fe`
    <div class="note plain mt8"><b>${isNamed && `建机器人「${bot.name}」时，`}${pressed2.name ? `在飞书里点同意的是 ${pressed2.name}，是你吗？` : "在飞书里点同意的，是你自己吗？"}</b>
      <div>${!pressed2.name && "我们不知道点的是谁。"}是你点的，点“是我”，不用再扫，以后这个人跟它说的都算你说的；没答以前不算。是别人帮你扫的，点“不是我”，这里会出一个新的码，用你自己的飞书再扫一次。</div>
      <div class="row gap6 mt4"><button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.sayWhoPressed(bot.id, true)}>是我</button><button class="btn sm" disabled=${isBusy} onClick=${() => void acts.sayWhoPressed(bot.id, false)}>不是我</button></div>
    </div>`;
}
var forAdmin = ({ name }, link) => `我建了一个飞书机器人“${name}”，要你批一下：${link} 它只看 @ 它的话，不读群里别的。`;
function AllowMore({ app, state, acts, bot }) {
  const link = bot.setup?.link;
  const isAsking2 = state.doing.includes(`link ${bot.id}`);
  if (!link?.isForMore) return fe`<button class="btn sm pri" disabled=${isAsking2} onClick=${() => void acts.askLink(bot.id)}>${isAsking2 ? "正在拿链接…" : "补一次授权"}</button>`;
  return fe`
    <${ScanToAgree} app=${app} link=${link.link} until=${link.until} state=${link.until > app.state.now ? "waits" : "expired"} isBusy=${isAsking2} lead="用你自己的飞书扫，点“确认授权”"
      openLink=${(address) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.askLink(bot.id)} />`;
}
function OwnApp({ setup: { step, lacks: said, byHand = [], scopesLink, pressed: pressed2 }, ...here }) {
  const { state, acts, bot } = here;
  const asked3 = state.all.value?.signIn?.bot === bot.id ? state.all.value.signIn : null;
  const isUsable2 = step !== "check" && step !== "admin";
  const lacks = said ?? [];
  const isUnknown = isUsable2 && pressed2 === null && state.all.value !== null;
  J(() => {
    if (isUnknown && !asked3 && !state.declined.includes(bot.id)) void acts.signIn(bot.id);
  }, [isUnknown]);
  return fe`
    <div class="card mt8">
      <b>${isUsable2 ? lacks.length > 0 ? `能用了，还少 ${lacks.length} 项权限` : said ? "能查的都齐了" : "能用了。权限齐不齐，没有查到" : step === "check" ? "正在看这个应用还缺什么" : lacks.length > 0 ? `这个应用还缺 ${lacks.length} 项权限` : "这个应用还不能用"}</b>
      ${whyNot2(bot) && fe`<div class="small warnfg mt4">${whyNot2(bot)}</div>`}
      ${lacks.length > 0 ? fe`
        <${Step} is="now" words="权限" more=${`现在${lacks.join("，")}`}>
          ${scopesLink && fe`<button class="link small" onClick=${() => void acts.open(scopesLink)}>自己去“权限管理”加</button>`}
        <//><${AllowMore} ...${here} />` : said && isUsable2 && fe`<${Step} is="done" words="权限" />`}
      <${ByHand} acts=${acts} byHand=${byHand} is=${isUsable2 ? "later" : "now"} more=${isUsable2 && "飞书查不出来。跟它说话没有回，就回来看这一样"} />
      ${!isUsable2 && fe`<div class="tiny muted mt4">改好了，这里自己会变。没变就点右上角的“刷新”。</div>`}
      <${KnowsMe} ...${here} words="认出你是主人" isReady=${isUsable2 && pressed2 === null} />
    </div>`;
}
function Missing(here) {
  const { bot } = here;
  const lacks = isReady(bot) && (isInUse(bot) || !bot.isOwnApp) ? bot.setup?.lacks ?? [] : [];
  if (lacks.length === 0) return null;
  return fe`
    <div class="note warn mt8"><b>少了 ${lacks.length} 项权限。</b>现在${lacks.join("，")}。
      <div class="mt4"><${AllowMore} ...${here} /></div>
    </div>`;
}

// src/view/feishu/project/state.ts
var SHOWN2 = 60;
var NOTHING_SAID = { isClosed: false, isOpen: false, isOver: false };
var FIRST_VIEW2 = { who: "", state: "", find: "", shown: SHOWN2 };
var initial = {
  account: unread2(),
  spaces: unread2(),
  iterations: unread2(),
  space: null,
  iteration: null,
  defects: unread2(),
  groups: {},
  work: { those: [], isCut: false },
  login: null,
  view: FIRST_VIEW2,
  open: null,
  unsent: {},
  notSaid: {},
  moving: null,
  told: null,
  sessions: unread2(),
  notRead: NOTHING_SAID,
  doing: [],
  isMaking: false
};
var NOTHING = { text: "", mentions: [], pictures: [], addition: "" };
var unsentOn = ({ unsent }, number) => unsent[number] ?? NOTHING;
var refOf = (id) => {
  const [space, number] = id.split("/");
  return { space, number };
};
var idOf = ({ space, number }) => `${space}/${number}`;
var isSignedIn = ({ account }) => account.value === null || account.value.is === "in" || account.value.is === "unreachable";
var whoIsIn = ({ account: { value, failure }, login }) => value?.is === "in" ? value.login : value?.is === "unreachable" ? login ?? "" : value === null && failure === null ? login : "";
function isAway({ account, iteration, iterations, defects, open }) {
  const onScreen = [iteration ? defects : iterations, ...open ? [open.page, open.comments] : []];
  return account.value?.is === "unreachable" || onScreen.every(({ failure }) => failure?.kind === "no_feishu");
}

// src/view/feishu/project/failing.ts
var READS2 = {
  iterations: ({ iterations }) => iterations,
  spaces: ({ spaces }) => spaces,
  defects: ({ defects }) => defects,
  page: ({ open }) => open?.page,
  comments: ({ open }) => open?.comments,
  names: ({ open }) => open?.names,
  history: ({ open }) => open?.history
};
var NAMES2 = Object.keys(READS2);
var isOfFeishu = (failure) => failure?.kind === "no_feishu" || failure?.kind === "odd_answer";
function failingIn(state) {
  const { account: { value, reading } } = state;
  const parts = NAMES2.flatMap((name) => {
    const read = READS2[name](state);
    return read?.failure && isOfFeishu(read.failure) ? [{ name, failure: read.failure, isReading: read.reading }] : [];
  });
  return value?.is === "unreachable" ? [{ name: "account", failure: value.failure, isReading: reading }, ...parts] : parts;
}
var hasAnswered = (before, now) => before.account.value?.is === "unreachable" && now.account.value?.is === "in" || NAMES2.some((name) => {
  const read = READS2[name](now);
  return Boolean(read && read.value !== null && read.failure === null && !read.reading && read.value !== READS2[name](before)?.value);
});
var hasCut = (state) => failingIn(state).some(({ failure }) => failure.kind === "no_feishu");
var OVER_FOR = 4e3;
function seeingWhenRead({ get, set, clock }, askAnew) {
  return (change) => {
    const before = get();
    set(change);
    const now = get();
    const isIn = now.account.value?.is === "in";
    const isBack = hasAnswered(before, now);
    if (isIn && !hasCut(before) && hasCut(now) || now.account.value?.is === "unreachable" && !now.account.reading && isBack) askAnew();
    if (!isBack || isAway(now)) return;
    const { isClosed } = now.notRead;
    const isOver = isAway(before) && !isClosed;
    if (!isOver && !isClosed) return;
    set({ notRead: { ...NOTHING_SAID, isOver } });
    if (isOver) clock.later(OVER_FOR, () => {
      if (get().notRead.isOver) set({ notRead: NOTHING_SAID });
    });
  };
}

// src/view/feishu/project/not-read.ts
var clockAt = (at, now) => atTime(at, now).replace(/^今天 /, "");
var OLD = 2 * 6e4;
function WhenRead({ read: { reading, failure }, at, now, isQuiet = false }) {
  if (!at) return null;
  const isOld2 = now - at > OLD && (reading || failure !== null);
  if (isQuiet && !isOld2) return null;
  return fe`<span class="tiny muted" title=${inFull(at)}>${isOld2 ? `${clockAt(at, now)} 读到的${reading ? "，正在读新的…" : ""}` : `${ago(at, now)}看过飞书`}</span>`;
}
function NotReadLine({ state, acts, now, since }) {
  const { isClosed, isOpen: isOpen3, isOver } = state.notRead;
  if (!isAway(state)) return isOver ? fe`<div class="small okfg mt8 feishu-not-read" role="status">连上飞书了，已经读到新的。</div>` : null;
  if (isClosed) return null;
  const failing = failingIn(state);
  const isReading = failing.some((one) => one.isReading);
  const isCut = failing.some(({ failure }) => failure.kind === "no_feishu");
  return fe`
    <div class="small mt8 feishu-not-read" role="alert">
      <div class="row gap6"><span class="grow">${isCut ? "连不上飞书" : "飞书现在读不出来"}${since ? `，下面是 ${clockAt(since, now)} 读到的，现在改不了` : ""}。</span>
        <${Again2} reading=${isReading} retry=${acts.tryAgain} isOpen=${isOpen3} unfold=${acts.unfoldNotRead} />
        <button class="icon" title="关闭" aria-label="关闭" onClick=${acts.closeNotRead}><${Cross} /></button></div>
      ${isOpen3 && failing.map(({ name, failure }) => fe`<${Why} key=${name} failure=${failure} />`)}
    </div>`;
}
var Again2 = ({ reading, retry, isOpen: isOpen3, unfold }) => fe`
  <button class="link noshrink" disabled=${reading} onClick=${() => void retry()}>${reading ? "正在读取…" : "重试"}</button>
  <button class="link noshrink" aria-expanded=${isOpen3} onClick=${unfold}>${isOpen3 ? "收起详情" : "详情"}</button>`;
function Why({ failure: { text, detail } }) {
  const lines = detail ? [["时间", new Date(detail.at).toLocaleString("zh-CN")], ...detail.lines] : [["哪一类", text]];
  return fe`<div class="kv mt4 feishu-why-not">${lines.flatMap(([name, value]) => [fe`<span key=${name}>${name}</span>`, fe`<span key=${`${name} is`} class="anywhere">${value}</span>`])}</div>`;
}
function Missed({ state, acts, read: { value, reading, failure }, what, retry }) {
  const [isOpen3, setOpen] = G(false);
  if (!failure || !isOfFeishu(failure)) return null;
  if (isAway(state)) {
    return value !== null ? null : fe`<div class="muted small mt8">还没有读到${what}。${state.notRead.isClosed && fe` <button class="link" disabled=${reading} onClick=${() => void acts.tryAgain()}>${reading ? "正在读取…" : "重试"}</button>`}</div>`;
  }
  return fe`
    <div class="muted small mt4 feishu-missed" role="status">
      <div class="row gap6 wrap"><span>没读到${value !== null && "新的"}${what}。</span><${Again2} reading=${reading} retry=${retry} isOpen=${isOpen3} unfold=${() => setOpen(!isOpen3)} /></div>
      ${isOpen3 && fe`<${Why} failure=${failure} />`}
    </div>`;
}
function ReadHere({ state, acts, read, what, retry, children }) {
  if (!isOfFeishu(read.failure)) return fe`<${Reading} read=${read} what=${what} retry=${retry}>${children}<//>`;
  const draw = Array.isArray(children) ? children[0] : children;
  return fe`<${Missed} state=${state} acts=${acts} read=${read} what=${what} retry=${retry} />${read.value !== null && draw(read.value)}`;
}

// src/view/feishu/account.ts
var OVER = "登录过期了，再同意一次就好。没发出去的评论还在。";
var TOO_OLD = "你装的命令行工具太旧，读不全单子，也改不动。换成新的就好。";
var oldIn = (account) => account.is === "none" ? account.old ?? "" : "";
function SignInHere({ app, project: project2 }) {
  const { value, failure, reading } = project2.state.account;
  if (value === null) return failure ? fe`<${NotRead} what="登录状态" failure=${failure} reading=${reading} retry=${() => project2.acts.readAccount(true)} />` : fe`<${Waiting} rows=${2} what="登录状态" />`;
  return fe`<${Section} title=${oldIn(value) ? "飞书项目的工具要换新" : "登录飞书"} about=${oldIn(value) ? TOO_OLD : value.is === "over" ? OVER : "登录一次，就能在这里看迭代和缺陷、改单子。"}><${ToSignIn} app=${app} account=${value} project=${project2} /><//>`;
}
function AccountPage({ app, project: project2, bots: bots2 }) {
  const { value } = project2.state.account;
  const all = bots2.state.all.value;
  const ready = all?.bots.filter(isReady) ?? [];
  const [knowing, asking, others] = [ready.filter(({ knowsMe }) => knowsMe), ready.filter((bot) => !bot.knowsMe && whoIsAskedAbout(bot)), ready.filter((bot) => !bot.knowsMe && !whoIsAskedAbout(bot))];
  if (value === null) return fe`<${SignInHere} app=${app} project=${project2} />`;
  const [isIn, isAway3] = [value.is === "in", value.is === "unreachable"];
  const next = isIn && knowing.length === 0 ? others.find(({ by }) => by.id === app.state.status.value?.me?.id) ?? others[0] : void 0;
  const isForBot = !isIn && value.is !== "asked" && Boolean(all?.signIn);
  const isKnown = knowing.length > 0;
  return fe`
    <${Section} title=${isIn || isAway3 ? "飞书账号" : oldIn(value) ? "飞书项目的工具要换新" : "登录飞书"} about=${isIn || isAway3 ? void 0 : oldIn(value) ? TOO_OLD : value.is === "over" ? OVER : isKnown ? "机器人已经认得出你。看迭代、改单子，还要登录一次。" : "用飞书扫一下二维码，或者打开登录链接，在飞书里点同意就好。"}>
      ${value.is === "in" && fe`<${Me} account=${value} acts=${project2.acts} now=${app.state.now} />`}
      ${asking.map((bot) => fe`<${WhoPressed} key=${bot.id} state=${bots2.state} acts=${bots2.acts} bot=${bot} isNamed />`)}
      ${(isIn || all?.signIn) && others.map((bot) => fe`<${NotKnown} key=${bot.id} app=${app} bots=${bots2} bot=${bot} isIn=${isIn} isOnly=${ready.length === 1} isNext=${bot === next} />`)}
      ${!isIn && !isForBot && fe`<${ToSignIn} app=${app} account=${value} project=${project2} only=${others[0]} bots=${bots2} />`}
    <//>
    ${!isIn && !isAway3 && fe`<${Section} title="登录飞书以后能做的事">
      <${Can} is=${isIn} title="看迭代和缺陷">“项目”里的迭代、缺陷和评论，都是用你的账号读的。<//>
      <${Can} is=${isIn} title="改单子">改状态、写评论，飞书里显示是你改的。<//>
      <${Can} is=${isKnown} title="机器人认得出你">你私聊它、在群里 @ 它时，它知道是你。${!isIn && isKnown && fe` <button class="link inline" onClick=${project2.acts.askToLeave}>不让它认得了</button>`}<//>
    <//>`}`;
}
var Me = ({ account: { me, since }, acts, now }) => fe`
  <div class="row gap12 feishu-me"><${Avatar} id=${me.key} name=${me.name} size=${28} />
    <div class="grow"><div class="feishu-name" title=${since === void 0 ? void 0 : `${atTime(since, now)} 登录的`}>${me.name}</div><div class="small muted">看迭代、改单子用它，机器人也靠它认出你</div></div>
    <${MenuButton} label="换账号、退出登录" items=${() => [{ label: "换一个账号", why: acts.isDoing("sign in") ? "正在登录" : void 0, act: () => void acts.signIn() }, { label: "退出登录", danger: true, act: acts.askToLeave }]} /></div>`;
var Can = ({ is, title, children }) => fe`
  <div class="row feishu-can"><span class=${is ? "okfg" : "feishu-not-yet"} role="img" aria-label=${is ? "现在就能" : "现在还不能"}><${Check} /></span><div class="grow"><div>${title}</div><div class="small muted">${children}</div></div></div>`;
function LeaveDialog({ project: project2, bots: bots2 }) {
  const isIn = project2.state.account.value?.is === "in";
  const { closeDialog, signOut } = project2.acts;
  const leave = () => {
    closeDialog();
    void (isIn ? signOut() : bots2.acts.signOut());
  };
  return fe`
    <${Dialog} title="退出飞书登录？" onClose=${closeDialog} foot=${fe`<button class="btn" data-first onClick=${closeDialog}>取消</button><button class="btn danger" onClick=${leave}>退出登录</button>`}>
      <div>${isIn && "退出后“项目”里读不到迭代和缺陷，也改不了单子。"}在飞书里问机器人，它认不出你；群里照常答别人。</div><//>`;
}
function ToSignIn({ app, account, project: { state, acts }, only: only2, bots: bots2 }) {
  const isBusy = state.doing.includes("sign in");
  if (account.is === "asked") {
    return fe`
      <${ScanToAgree} app=${app} link=${account.address} until=${account.until} state=${account.until > app.state.now ? "waits" : "expired"} isBusy=${isBusy} openLink=${acts.openLink} copied=${acts.copied} onAgain=${() => void acts.signIn()} onCancel=${() => void acts.stopSignIn()} />
      ${account.code && fe`<div class="tiny muted mt4">网页上的码应该是 <span class="mono">${account.code}</span>。</div>`}`;
  }
  if (account.is === "getting") return fe`<div class="row gap6 small muted" role="status"><${Spin} /><span class="grow">正在下载飞书项目的官方命令行工具，大约 30 MB。下完自己接着，不用等在这里</span></div>`;
  if (account.is === "unreachable") return fe`<${NotReadLine} state=${state} acts=${acts} now=${app.state.now} /><${Missed} state=${state} acts=${acts} read=${{ value: null, reading: state.account.reading, failure: account.failure }} what="登录还在不在" retry=${acts.tryAgain} />`;
  if (account.is === "in") return null;
  const old = oldIn(account);
  return fe`
    ${account.why && (account.is === "none" ? fe`<${NotFetched} acts=${acts} why=${account.why} />` : fe`<div class="note danger" role="alert">${account.why}</div>`)}
    <div class="row gap12 wrap"><button class="btn pri" disabled=${isBusy} onClick=${() => void acts.signIn()}>${isBusy ? old ? "正在换…" : "正在拿二维码…" : old ? "换成新的" : "登录飞书"}</button>
      ${only2 && bots2 && fe`<button class="link small" disabled=${bots2.state.doing.includes("sign in")} onClick=${() => void bots2.acts.signIn(only2.id)}>只用机器人，不看迭代</button>`}</div>
    ${account.is === "none" && fe`<div class="small muted">${old ? `现在的是 meegle ${old}。点了会下载一份新的，大约 30 MB，只放在插件自己的文件夹里，你装的那份不动。登录还在的，不用再登录。` : "这台电脑上还没有飞书项目的官方命令行工具，点了会先下载一份，只放在插件自己的文件夹里。"}</div>`}
    <${WhatIsKept} />`;
}
var BY_HAND = "npm install -g @lark-project/meegle@latest";
var NotFetched = ({ acts, why }) => fe`
  <div class="note danger" role="alert"><b>没有装上：</b>${why}。再点一次，或者自己装：在终端里运行下面这一句，再回到这里。
    <div class="row gap6 mt4"><code class="grow mono small anywhere">${BY_HAND}</code><button class="link noshrink" onClick=${() => acts.copied(copy(BY_HAND), "命令")}>复制</button></div></div>`;
function WhatIsKept() {
  const [isOpen3, setOpen] = G(false);
  return fe`
    <div class="small muted">登录和你看过的单子只存在这台电脑上，团队服务器拿不到；退出登录就删掉。 <button class="link" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>服务器会存什么</button></div>
    ${isOpen3 && fe`
      <div class="small muted">你在飞书里的名字和编号：用来知道哪张单轮到你，让机器人认出你。退出登录，看单子用的当场删掉；机器人那边的编号和名字还留着，只是不再连着你的账号。</div>
      <div class="small muted">你订阅了的迭代里，你看得到的单：标题、状态、轮到谁、谁什么时候改的。备注不存。</div>
      <div class="small muted">邮箱只用来对一次人，不存。</div>`}`;
}
var ONE_MORE = ["notFound", "notReached", "scope"];
var WHY = {
  notFound: () => "按邮箱没有对上你，再扫一次就好。",
  notReached: () => "它在飞书里还私聊不到你，再扫一次就好。",
  taken: ({ unknown }) => `你的飞书号已经连到 Orca 里的 ${unknown.by}。连错了的话，你自己同意一次，就换成你。`,
  refused: () => "原来连着的那个飞书号不是你的，断开了。",
  scope: () => "它不能按邮箱找人，再扫一次就好。",
  away: () => "刚才连不上飞书，没有查成。"
};
function NotKnown({ app, bots: { state, acts }, bot, isIn, isOnly, isNext }) {
  const asked3 = state.all.value?.signIn;
  const { id, name, unknown: { why } } = bot;
  const isBusy = state.doing.includes("sign in");
  const isOneMore = ONE_MORE.includes(why);
  const begins = isNext && !asked3 && isOneMore && !state.declined.includes(id);
  J(() => {
    if (begins) void acts.signIn(id);
  }, [begins]);
  const left2 = fe`<b>还差一步：让机器人${isOnly ? "" : `「${name}」`}认得出你</b>`;
  if (asked3?.bot === id) {
    return fe`${isIn && fe`<div>${left2}<div class="small muted">看迭代和跟机器人说话，是飞书里的两个应用，各要你同意一次。</div></div>`}<${ScanToAgree} app=${app} link=${asked3.link} until=${asked3.until} state=${asked3.state} isBusy=${isBusy} openLink=${(link) => void acts.open(link)} copied=${acts.copied} onAgain=${() => void acts.signIn(id)} onCancel=${() => void acts.stopSignIn(id)} />`;
  }
  if (!isIn || asked3 || why === "") return null;
  return fe`<div class=${`note ${isOneMore ? "plain" : "warn"}`}>${isOneMore ? fe`${left2}<div>${WHY[why](bot)}</div>` : fe`<b>机器人${isOnly ? "" : `「${name}」`}还认不出你。</b>${WHY[why](bot)}`}<div class="mt4"><button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.signIn(id)}>${isBusy ? "正在拿二维码…" : "再同意一次"}</button></div></div>`;
}

// src/view/feishu/bot/acts.ts
var FEISHU_PATIENCE = 1e5;
var isLocal = (who) => Boolean(who && "local" in who);
var RIGHTS = ["look", "likeThis", "tie", "untie", "bind", "unbind", "remove"];
var DRAWN2 = Promise.resolve();
var KINDS2 = { chat: "chat", bot: "bot", place: "botPlace" };
function createBotActs({ get, set, ask, askWithLast, openLink, clock, tell, tellHere, panel, isShown, around: around2 }) {
  const newest = {};
  const isOpen3 = (kind, id) => panel().beside.some((one) => one.page === "feishu" && one.kind === kind && one.id === id);
  const openBeside = (kind, id) => around2.openBeside({ page: "feishu", kind, id });
  const botOf = (place2) => get().all.value?.chats?.find(({ id }) => id === place2)?.bot;
  async function latest(what, question) {
    const nth = newest[what] = (newest[what] ?? 0) + 1;
    const answer = await question((last) => {
      if (newest[what] === nth) last();
    });
    return { answer, isNewest: newest[what] === nth };
  }
  const after = (before, answer) => answer.ok ? { value: answer.value, reading: false, failure: null } : { ...before, reading: false, failure: answer };
  async function readAll() {
    set(({ all }) => ({ all: { ...all, reading: true } }));
    const { answer, isNewest } = await latest("all", (show2) => askWithLast("feishu.bot.all", void 0, (last) => show2(() => set(({ all }) => ({ all: withLast(all, last) })))));
    if (isNewest) set(({ all, todo }) => ({ all: after(all, answer), todo: answer.ok ? { groups: answer.value.groups } : todo }));
  }
  async function readTodo() {
    const { answer, isNewest } = await latest("todo", () => ask("feishu.bot.todo"));
    if (answer.ok && isNewest) set({ todo: answer.value });
  }
  async function readOne(id, opens) {
    set(({ open: open2 }) => ({ open: open2?.id === id ? { id, bot: { ...open2.bot, reading: true } } : { id, bot: { ...unread2(), reading: true } } }));
    const { answer, isNewest } = await latest("one", (show2) => askWithLast("feishu.bot.one", { id, ...opens && { opens } }, (last) => show2(() => set(({ open: open2 }) => open2?.id === id ? { open: { id, bot: withLast(open2.bot, last) } } : {}))));
    if (isNewest) set(({ open: open2 }) => open2?.id === id ? { open: { id, bot: after(open2.bot, answer) } } : {});
    return answer.ok ? answer.value : null;
  }
  async function readChoices() {
    await DRAWN2;
    set(({ choices }) => ({ choices: { ...choices, reading: true } }));
    const { answer, isNewest } = await latest("choices", (show2) => askWithLast("feishu.bot.choices", void 0, (last) => show2(() => set(({ choices }) => ({ choices: withLast(choices, last) })))));
    if (isNewest) set(({ choices }) => ({ choices: after(choices, answer) }));
  }
  async function readReach(key, who) {
    const { answer, isNewest } = await latest("reach", () => ask("feishu.bot.reach", who));
    if (isNewest && answer.ok) set({ reach: { key, reads: answer.value.reads } });
  }
  async function readBeginIn() {
    await DRAWN2;
    set(({ beginIn }) => ({ beginIn: { ...beginIn, reading: true } }));
    const { answer, isNewest } = await latest("beginIn", (show2) => askWithLast("feishu.bot.beginIn", void 0, (last) => show2(() => set(({ beginIn }) => ({ beginIn: withLast(beginIn, last) })))));
    if (isNewest) set(({ beginIn }) => ({ beginIn: after(beginIn, answer) }));
  }
  async function readPeople(place2) {
    await DRAWN2;
    set(({ people }) => ({ people: { place: place2, read: { ...people?.place === place2 ? people.read : unread2(), reading: true } } }));
    const { answer, isNewest } = await latest("people", (show2) => askWithLast("feishu.bot.people", { place: place2 }, (last) => show2(() => set(({ people }) => people?.place === place2 ? { people: { place: place2, read: withLast(people.read, last) } } : {}))));
    if (isNewest) set(({ people }) => people?.place === place2 ? { people: { place: place2, read: after(people.read, answer) } } : {});
  }
  async function readAsked(place2) {
    await DRAWN2;
    set(({ asked: asked3 }) => ({ asked: { place: place2, read: { ...asked3?.place === place2 ? asked3.read : unread2(), reading: true } } }));
    const { answer, isNewest } = await latest("asked", (show2) => askWithLast("feishu.bot.asked", { place: place2 }, (last) => show2(() => set(({ asked: asked3 }) => asked3?.place === place2 ? { asked: { place: place2, read: withLast(asked3.read, last) } } : {}))));
    if (isNewest) set(({ asked: asked3 }) => asked3?.place === place2 ? { asked: { place: place2, read: after(asked3.read, answer) } } : {});
  }
  async function readAnew({ isAsked = false } = {}) {
    const { open: open2, asked: asked3 } = get();
    const beside2 = open2 && (isOpen3(KINDS2.bot, open2.id) ? open2.id : panel().beside.find(({ kind, id }) => kind === KINDS2.place && botOf(id) === open2.id)?.id);
    await Promise.all([isShown() ? readAll() : readTodo(), beside2 ? readOne(open2.id, isAsked ? beside2 : void 0) : null, asked3 && isOpen3(KINDS2.chat, asked3.place) ? readAsked(asked3.place) : null]);
  }
  const readList = () => Promise.all([readAnew({ isAsked: true }), get().choices.value ? readChoices() : null]);
  const notAsSeen = () => notSo(() => {
    const { all, open: open2, people } = get();
    const placeOf7 = ({ id, answerer, canAct, actAll, follows }) => [id, answerer?.key, canAct, actAll, follows];
    const { groups = [], people: alone = [], bound: bound2 } = open2?.bot.value ?? {};
    return {
      isLast: Boolean(all.isLast || open2?.bot.isLast || people?.read.isLast),
      what: [all.value?.bots.map((bot) => [bot.id, bot.bound?.key]), bound2?.key, [...groups, ...alone].map(placeOf7), people?.read.value]
    };
  }, () => {
    const { all, open: open2, people } = get();
    return Promise.all([all.isLast && readAll(), open2?.bot.isLast && readOne(open2.id), people?.read.isLast && readPeople(people.place)]);
  });
  async function press(name2, act, { otherwise, patience = FEISHU_PATIENCE } = {}) {
    if (get().doing.includes(name2)) return null;
    set(({ doing }) => ({ doing: [...doing, name2] }));
    const answer = (RIGHTS.includes(act.do) ? await notAsSeen() : null) ?? await ask("feishu.bot.act", act, { timeoutMs: patience });
    set(({ doing }) => ({ doing: doing.filter((one) => one !== name2) }));
    void readAnew();
    if (answer.ok) return answer.value;
    if (otherwise) otherwise(answer.text);
    else tell(answer.kind === "unsure" ? "warn" : "danger", answer.text);
    return null;
  }
  const said = (justDone) => set({ justDone });
  async function show(id) {
    openBeside(KINDS2.bot, id);
    set({ justDone: null });
    return readOne(id, id);
  }
  async function open(address) {
    if (!await openLink(address)) tellHere("warn", "没有打开。再按一次，或者复制链接，自己在浏览器里打开。");
  }
  async function make() {
    const made = await press("new", { do: "new" });
    if (made?.id) await show(made.id);
  }
  async function pick() {
    const picked = await press("new", { do: "new", picks: true });
    if (picked?.id) await show(picked.id);
  }
  async function sayWhoPressed(id, isMe) {
    if (await press(`maker ${id}`, { do: "maker", bot: id, isMe }) && !isMe) await signIn(id);
  }
  async function notMe(id) {
    if (await press(`not me ${id}`, { do: "notMe", bot: id })) await signIn(id);
  }
  const askLink = (id) => press(`link ${id}`, { do: "link", bot: id });
  async function keepSecret(bot, appId, secret) {
    let why = "";
    const otherwise = (text) => {
      why = text;
    };
    const done = await press("secret", bot ? { do: "secret", bot, appId, secret } : { do: "existing", appId, secret }, { otherwise });
    if (!done) return why || "正在核对，等一下";
    around2.closeDialog();
    if (bot) tell("ok", "密钥换好了。");
    else if (done.id) void show(done.id);
    return "";
  }
  async function remove({ id, name: name2 }) {
    if (!await press(`remove ${id}`, { do: "remove", bot: id })) return;
    around2.closeDialog();
    around2.closeBeside();
    tell("ok", `${name2} 删掉了。`);
  }
  async function change(id, part, words = "") {
    if (await press(`change ${id}`, { do: "change", bot: id, ...part }) && words) said({ bot: id, words });
  }
  async function tie(bot, { id, kind }, who, words) {
    const hands = kind === "group" && "session" in who && who.session === "new";
    const done = await press(`tie ${id}`, { do: "tie", place: id, who, hands });
    if (!done) return;
    if (isLocal(who)) void readChoices();
    said({ bot, words, undo: done.undo });
  }
  async function keepBeginIn(workspace) {
    if (!await press("begin in", { do: "beginIn", workspace })) return false;
    set(({ beginIn }) => beginIn.value ? { beginIn: { ...beginIn, value: { ...beginIn.value, workspaceId: workspace } } } : {});
    return true;
  }
  async function bind(bot, who, words) {
    const done = await press(`bind ${bot}`, { do: "bind", bot, who }, { patience: FEISHU_PATIENCE });
    if (done) said({ bot, words, undo: done.undo });
  }
  async function unbind(bot, words) {
    const done = await press(`bind ${bot}`, { do: "unbind", bot });
    if (done) said({ bot, words, undo: done.undo });
  }
  async function untie(bot, place2, words) {
    const done = await press(`tie ${place2.id}`, { do: "untie", place: place2.id });
    if (done) said({ bot, words, undo: done.undo });
  }
  async function likeThis(bot, place2, count) {
    const done = await press(`look ${place2.id}`, { do: "likeThis", place: place2.id });
    if (done) said({ bot, words: `这个机器人的 ${count} 个群都用这一套了，以后新拉进的也是。`, undo: done.undo });
  }
  async function takeBack() {
    const undo = get().justDone?.undo;
    if (undo && await press("undo", { do: "undo", undo })) said(null);
  }
  const look = (place2, part) => press(`look ${place2.id}`, { do: "look", place: place2.id, ...part });
  async function name(place2, { openId, name: called2 }, isNamed) {
    await look(place2, { actor: { openId, name: called2, isNamed } });
    await readPeople(place2.id);
  }
  async function again(id) {
    await press(`ask ${id}`, { do: "again", ask: id, isTied: true });
  }
  async function seen({ id, unseen }, until) {
    if (unseen === 0 || get().doing.includes(`seen ${id}`)) return;
    await press(`seen ${id}`, { do: "seen", place: id, until }, { otherwise() {
    } });
  }
  function signIn(bot) {
    set(({ declined }) => ({ declined: declined.filter((one) => one !== bot) }));
    return press("sign in", { do: "signIn", bot });
  }
  function stopSignIn(bot) {
    set(({ declined }) => ({ declined: [...declined, bot] }));
    return press("sign in", { do: "stopSignIn" });
  }
  async function signOut() {
    if (await press("sign in", { do: "signOut" })) tell("ok", "退出了飞书。");
  }
  function hear(about) {
    if (about === "bots") void readAnew();
  }
  return {
    readAll,
    readList,
    readTodo,
    readOne,
    readChoices,
    readReach,
    readBeginIn,
    keepBeginIn,
    readPeople,
    readAsked,
    hear,
    show,
    open,
    make,
    pick,
    sayWhoPressed,
    notMe,
    askLink,
    keepSecret,
    remove,
    change,
    tie,
    bind,
    unbind,
    untie,
    likeThis,
    takeBack,
    look,
    name,
    again,
    seen,
    signIn,
    stopSignIn,
    signOut,
    seek: (sought) => set({ sought }),
    showChat: (id) => openBeside(KINDS2.chat, id),
    showPlace: (id) => openBeside(KINDS2.place, id),
    forgetDone: () => said(null),
    openDialog: (kind, about) => around2.openPageDialog("feishu", kind, about),
    closeDialog: around2.closeDialog,
    openSession: around2.openSession,
    showPage: around2.showPage,
    copied: (isDone, what) => isDone ? tell("ok", `已复制${what}。`) : tellHere("warn", "没有复制上，再试一次。")
  };
}
var DIALOGS = ["botSecret", "botRemove", "botLook"];

// src/view/ui/detail.ts
function DetailHead({ title, lead, meta, tag, acts, more, back, isDeeper = false, close, children }) {
  return fe`
    <header class="u-head">
      <div class="u-title">
        <button class=${`icon ${isDeeper ? "" : "back"}`} title="返回" aria-label="返回" onClick=${back}><${Back} /></button>
        ${lead && fe`<span class="u-lead">${lead}</span>`}
        <div class="grow"><h2 class="title lines2" title=${title}>${title}</h2>${(tag || meta) && fe`<div class="u-meta">${tag}${meta}</div>`}</div>
        ${more}
        ${close && fe`<button class="icon shut" title="关闭（Esc）" aria-label="关闭" onClick=${close}><${Cross} /></button>`}
      </div>
      ${acts && fe`<div class="row gap6 wrap">${acts}</div>`}
      ${children}
    </header>`;
}

// src/view/shell/beside.ts
function BesideHead({ app: { state, acts }, title, over, sub, mark: mark2, actions, more, children }) {
  const about = [over, sub].filter(Boolean);
  return fe`
    <${DetailHead} title=${title} lead=${mark2} meta=${about.length > 0 && about.map((one, nth) => fe`<span key=${nth} class="facts">${one}</span>`)} acts=${actions} more=${more} back=${acts.closeBeside} isDeeper=${state.beside.length > 1} close=${acts.closeAllBeside}>${children}<//>`;
}

// src/view/feishu/bot/known-as.ts
function KnownAs({ app, state, acts, bot }) {
  const { id, knowsMe, nameInFeishu, setup } = bot;
  const asked3 = state.all.value?.signIn?.bot === id ? state.all.value.signIn : null;
  const isBusy = state.doing.includes("sign in");
  if (!knowsMe) {
    if (setup?.step || whoIsAskedAbout(bot)) return null;
    if (!asked3) return fe`<div class="row gap6 wrap small"><span class="muted">它还认不出你，不知道你在飞书里跟它说话。</span><button class="link" disabled=${isBusy} onClick=${() => void acts.signIn(id)}>${isBusy ? "正在拿二维码…" : "用你自己的飞书扫一次"}</button></div>`;
    return fe`<${ScanToAgree} app=${app} link=${asked3.link} until=${asked3.until} state=${asked3.state} isBusy=${isBusy} openLink=${(address) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.signIn(id)} onCancel=${() => void acts.stopSignIn(id)} />`;
  }
  if (!nameInFeishu) return null;
  const isParting = state.doing.includes(`not me ${id}`);
  return fe`
    <div class="row gap6 small muted" title="你在飞书里跟它说的，都从这个号来"><span class="cut">飞书里的 ${nameInFeishu}</span>
      <button class="link noshrink" disabled=${isParting} title="断开以后，用你自己的飞书再扫一次" onClick=${() => void acts.notMe(id)}>${isParting ? "正在断开…" : "不是我"}</button></div>`;
}

// src/view/feishu/bot/pick.ts
var FOLLOWS = "follows";
var optionOf = (one, clock, isForMe) => ({
  id: one.key,
  name: one.title,
  mark: fe`<${AgentMark} agent=${one.agent} />`,
  words: one.agent.name,
  more: [one.agent.name, !isForMe && whomItAnswers(one), one.state === "working" && "正在运行", one.at && ago(one.at, clock)].filter(Boolean).join(" · ")
});
function offeredIn({ app, state: { choices: { value } } }, isForMe = false) {
  if (!value) return [];
  const byProject = [...Map.groupBy(value.sessions.filter(({ isMine }) => isMine), ({ project: project2 }) => project2)];
  const bots2 = (value.bots ?? []).map(({ id, name }) => ({ id: `orca-bot:${id}`, name, more: `你的 Orca 开着它才答${isForMe ? "" : ` · ${whomItAnswers({ onlyAnswers: "asked" })}`}` }));
  return [
    ...byProject.map(([project2, those]) => ({ title: project2 || "没有项目的", options: those.map((one) => optionOf(one, app.state.now, isForMe)) })),
    ...value.bots === null && value.whyNoBots ? [{ title: "我的 Orca Bot", options: [{ id: "none", name: "现在选不了", why: value.whyNoBots }] }] : bots2.length > 0 ? [{ title: "我的 Orca Bot", options: bots2 }] : []
  ];
}
var noneIn = ({ choices: { reading, failure } }) => failure && !reading ? `没读到你有哪些会话：${failure.text}` : reading ? "正在看你有哪些会话……" : "你还没有会话。在 Orca 里开一个，再回来选";
function useChoices({ state, acts }) {
  J(() => {
    if (!state.choices.reading) void acts.readChoices();
  }, []);
}
var nowOf = ({ answerer }) => answerer ? { name: answerer.isHidden ? `${answerer.owner} 自己的会话` : answerer.title, more: answerer.project, mark: fe`<${AnswererMark} one=${answerer} />` } : void 0;
function PickForBot(given) {
  const { state, acts, bot } = given;
  useChoices(given);
  const pick = (id) => {
    const chosen = whoIs(id, state.choices.value);
    if (chosen) void acts.bind(bot.id, chosen.who, `以后都由${quoted(chosen.one, 12)}来答${whomItAnswers(chosen.one) ? `，${whomItAnswers(chosen.one)}` : "：它在的群、谁私聊它，都是"}。单独选了会话的地方不变。`);
  };
  return fe`<${Picker} label="由哪个会话回答" hint="选一个会话" find="搜会话的标题、项目" none=${noneIn(state)} groups=${offeredIn(given)} value=${bot.bound?.key ?? null} now=${nowOf({ answerer: bot.bound ?? null })} disabled=${state.doing.includes(`bind ${bot.id}`)} pick=${pick} />`;
}
function PickForPlace(given) {
  const { state, acts, bot, place: place2, quiet } = given;
  const { follows, answerer } = place2;
  useChoices(given);
  const isForMe = place2.kind === "own" && place2.who?.isMe === true;
  const ask = place2.kind === "group" ? `${nameOf2(place2)} 里 @ ${bot.name}` : isForMe ? "你私聊它" : `${nameOf2(place2)} 私聊它`;
  const follow2 = bot.bound === void 0 ? [] : [{ title: "", options: [{ id: FOLLOWS, name: "跟着机器人", more: bot.bound ? bot.bound.title : "机器人还没选会话" }] }];
  const pick = (id) => {
    if (id === FOLLOWS) return void acts.untie(bot.id, place2, `${calledIn(place2)}又跟着机器人了。`);
    const chosen = whoIs(id, state.choices.value);
    if (chosen) void acts.tie(bot.id, place2, chosen.who, `${ask}，现在由${quoted(chosen.one, 12)}来答${!isForMe && whomItAnswers(chosen.one) ? `，${whomItAnswers(chosen.one)}` : ""}。`);
  };
  const begin = () => void acts.tie(bot.id, place2, { session: "new" }, `${ask}，下一句会新开一个会话来答。`);
  const isFollowing = bot.bound !== void 0 && (follows || !answerer && !bot.bound);
  return fe`<${Picker} label="由哪个会话回答" hint="选一个会话" quiet=${quiet} find="搜会话的标题、项目" none=${noneIn(state)} groups=${[...follow2, ...offeredIn(given, isForMe)]} value=${isFollowing ? FOLLOWS : answerer?.key ?? null} now=${nowOf(place2)}
    disabled=${state.doing.includes(`tie ${place2.id}`)} pick=${pick} last=${isOutsider(place2) ? void 0 : { name: "新开一个会话…", Fill: ({ close }) => fe`<${Workspaces} state=${state} acts=${acts} close=${close} begin=${begin} />` }} />`;
}
var inWords = ({ project: project2, name, here, computer }) => `${project2 === name ? name : `${project2} / ${name}`}${here ? "" : `（${computer}）`}`;
function Workspaces({ state, acts, close, begin }) {
  J(() => {
    void acts.readBeginIn();
  }, []);
  const { value, reading, failure } = state.beginIn;
  if (!value) return fe`<div class="pick-none small muted" role="status">${failure && !reading ? failure.text : "正在看你的 Orca 里有哪些工作区……"}</div>`;
  if (value.workspaces.length === 0) return fe`<div class="pick-none small muted">你的 Orca 里没有能用的工作区。先在 Orca 里打开一个文件夹，再来选。</div>`;
  const isBusy = state.doing.includes("begin in");
  const take = async (id) => {
    if (!await acts.keepBeginIn(id)) return;
    close();
    begin();
  };
  return fe`
    <div class="pick-title tiny muted">开在哪个工作区</div>
    ${value.workspaces.map((one) => fe`<button key=${one.id} class="pick-one" disabled=${isBusy} data-first=${one.id === value.workspaceId} onClick=${() => void take(one.id)}><span class="pick-tick">${one.id === value.workspaceId && fe`<${Check} />`}</span><span class="grow lines2 anywhere">${inWords(one)}</span></button>`)}
    <div class="pick-none tiny muted">第一个问题就是它的第一句。以后从飞书里新开的，都开在选的这里。新开的会话能动手，所以在群里只答你和你点名的人。</div>`;
}
function AboutAnswerer({ app, state, acts, of, where }) {
  const one = of.answerer;
  const canLook = one?.kind === "session" && one.isMine && !one.isAway && one.onlyAnswers !== "asked" ? one : null;
  J(() => {
    if (canLook) void acts.readReach(canLook.key, canLook.here ? { local: canLook.here } : { session: canLook.key });
  }, [canLook?.key]);
  if (!one || one.isHidden) return null;
  return fe`
    ${one.here && fe`<div class="small muted">会话留在你电脑上，只有回答发到${where}。</div>`}
    ${one.onlyAnswers === "asked" && fe`<div class="small muted">${one.kind === "new" ? "新开的会话能动手" : one.kind === "bot" ? "Orca Bot 能动手，这里拦不住" : "这种 AI 关不掉动手的能力"}，所以只答你和你点名的人。要谁都能问，换一个 Claude 或 Codex 的会话。</div>`}
    ${one.isAway && fe`<div class="small warnfg">它在的电脑现在没连上，有人问会说没送进去。</div>`}
    ${canLook && state.reach?.key === one.key && state.reach.reads === false && fe`<div class="small muted">在这台电脑上，它只照会话里说过的来答，不去翻文件。</div>`}
    <${ForTeam} app=${app} of=${one} />`;
}

// src/view/feishu/bot/bot.ts
function BotBeside({ app, state, acts, id }) {
  K(() => {
    if (state.open?.id !== id) void acts.readOne(id, id);
  }, [id]);
  const read = state.open?.id === id ? state.open.bot : null;
  const bot = read?.value ?? null;
  return fe`
    <${BesideHead} app=${app} title=${bot?.name ?? "机器人"} mark=${fe`<${BotFace} of=${bot ?? { id }} size=${32} />`} sub=${bot && fe`<${BotStateWords} of=${bot} />`}
      more=${bot && fe`${bot.chatLink && isInUse(bot) && fe`<button class="btn sm noshrink" onClick=${() => void acts.open(bot.chatLink)}>私聊</button>`}<${MenuButton} label="更多操作" items=${() => aboutItself(state, acts, bot)} />`} />
    <div class="body">
      ${read && fe`<${Reading} read=${read} what="这个机器人" retry=${() => void acts.readOne(id)}>${(one) => fe`<${Body} key=${one.id} app=${app} state=${state} acts=${acts} bot=${one} />`}<//>`}
    </div>`;
}
function Body(given) {
  const { app, state, acts, bot } = given;
  return fe`
    <${JustDone} state=${state} acts=${acts} bot=${bot.id} />
    <${WhoPressed} state=${state} acts=${acts} bot=${bot} />
    <${SetUp} app=${app} state=${state} acts=${acts} bot=${bot} />
    <${Missing} app=${app} state=${state} acts=${acts} bot=${bot} />
    <${Trouble} acts=${acts} bot=${bot} />
    ${isReady(bot) && fe`
      ${bot.bound !== void 0 && fe`
        <${Section} title="默认由哪个会话回答">
          <${PickForBot} app=${app} state=${state} acts=${acts} bot=${bot} />
          <div class="small muted">${bot.bound && whomItAnswers(bot.bound) ? `${whomItAnswers(bot.bound)}，用你的额度。` : "能找到这个机器人的人都能问它，用你的额度。会话不会因此公开。"}${bot.bound && fe` <button class="link inline" disabled=${state.doing.includes(`bind ${bot.id}`)} onClick=${() => void acts.unbind(bot.id, "不绑了。没有单独选会话的群和私聊，现在没有人答。十分钟以后，那里问过的和答过的也会删掉；点“撤销”就都留着。")}>不绑了</button>`}</div>
          <${AboutAnswerer} app=${app} state=${state} acts=${acts} of=${{ answerer: bot.bound }} where="飞书" />
        <//>`}
      <${Places} app=${app} state=${state} acts=${acts} bot=${bot} />`}`;
}
function Trouble({ acts, bot: { id, state: { is, why, usedUp } } }) {
  if (is === "stopped") return fe`<div class="note warn mt8">停用了。群里 @ 它，它会说“现在停着”。设置都还在。<button class="link inline" onClick=${() => void acts.change(id, { isOn: true }, "又能用了。")}>重新开始</button></div>`;
  if (is === "refused" || is === "locked") return fe`<div class="note danger mt8" role="alert"><b>${why || "飞书不认它的密钥了"}。</b>现在收不到飞书里的话。<button class="link inline" onClick=${() => acts.openDialog("botSecret", { isNew: false })}>换密钥</button></div>`;
  if (is === "away") return fe`<div class="note warn mt8" role="alert"><b>团队服务器连不上飞书，正在重试。</b>${why}断开时飞书里说的话，连上以后不一定补得回来。</div>`;
  return usedUp ? fe`<div class="note danger mt8" role="alert"><b>现在发不到飞书。</b>${usedUp}</div>` : null;
}
function Places({ app, state, acts, bot }) {
  const places = [...bot.groups, ...bot.people];
  const says = (place2) => place2.waitsForOk ? "等你说能不能答" : isBare(place2) ? "还没选会话" : place2.follows ? "跟着默认" : place2.answerer ? place2.answerer.isHidden ? `${place2.answerer.owner} 自己的会话` : place2.answerer.title : "只说迭代的变化";
  return fe`
    <${Section} title="群和私聊" about=${places.length > 0 ? void 0 : "还没有。拉它进群，或者在飞书里私聊它，这里就会多一行。"}>
      ${places.length > 0 && fe`<div class="feishu-places">${places.map((place2) => fe`
        <div key=${place2.id} class="item u-row u-two" ...${pressed(() => acts.showPlace(place2.id))}>
          <div class="u-words"><div class="u-top"><span class="t cut" title=${calledIn(place2)}>${calledIn(place2)}</span>${place2.kind === "group" && place2.people > 0 && fe`<span class="small muted noshrink">${place2.people} 人</span>`}</div><div class=${`u-sub cut ${isBare(place2) ? "warnfg" : ""}`} title=${says(place2)}>${says(place2)}</div></div>
          <span class="small muted noshrink">${mayWords(place2)}</span></div>`)}</div>`}
      <${KnownAs} app=${app} state=${state} acts=${acts} bot=${bot} />
      <${AddGroup} name=${bot.name} />
    <//>`;
}
function AddGroup({ name }) {
  const [isOpen3, setOpen] = G(false);
  return fe`<div class="small muted"><button class="link" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>怎么拉进群</button>${isOpen3 && fe`<div class="mt4">在飞书里打开那个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${name}」加进去。加好以后，这里自己会多一行。</div>`}</div>`;
}
function aboutItself(state, acts, bot) {
  const isBusy = state.doing.includes(`change ${bot.id}`);
  return [
    Boolean(bot.makersLink) && { label: "去飞书后台改名字、头像", act: () => void acts.open(bot.makersLink) },
    { label: "换密钥", act: () => acts.openDialog("botSecret", { isNew: false }) },
    isInUse(bot) && bot.state.is !== "stopped" && !isBusy && { label: "停用", act: () => void acts.change(bot.id, { isOn: false }) },
    LINE,
    { label: "断开", danger: true, act: () => acts.openDialog("botRemove", {}) }
  ];
}

// src/view/feishu/bot/allowed.ts
var cannotOnlyAnswer = ({ answerer }) => answerer?.onlyAnswers === "asked";
function Allowed({ state, acts, place: place2 }) {
  const { id, kind, canAct = false, actAll = false, mayHands } = place2;
  const isBusy = !mayHands || state.doing.includes(`look ${id}`);
  const isGroup = kind === "group";
  const isBound = cannotOnlyAnswer(place2);
  const turn = (isOn) => () => {
    if (isOn !== canAct) void acts.look(place2, { canAct: isOn });
  };
  const who = isBound ? "谁能问它" : "谁能叫它动手";
  const unnamed = fe`<${Unnamed} acts=${acts} place=${place2} isBusy=${isBusy} />`;
  return fe`
    ${!isGroup && !canAct && unnamed}
    ${(!isBound || !isGroup) && fe`
      <div role="radiogroup" aria-label="权限">
        <${Choice} on=${!canAct} title=${isBound ? "不答他" : "只回答"} about=${isBound ? "他问了，它说现在只答主人允许的人" : "照会话里的内容回答，不改文件、不运行命令"} disabled=${isBusy} onPick=${turn(false)} />
        <${Choice} on=${canAct} title="能动手" about="能写代码、改代码、运行命令，用你的额度。话直接进你的会话，会话不会因此公开" disabled=${isBusy} onPick=${turn(true)} />
      </div>`}
    ${isBound && fe`<div class="small muted">这种 AI 关不掉动手的能力，所以${isGroup ? "只答你和你点名的人" : "没点名的不答"}。要谁都能问，换一个 Claude 或 Codex 的会话。</div>`}
    ${isGroup && (canAct || isBound) && fe`
      <div class="u-label">${who}</div>
      ${!actAll && unnamed}
      <div role="radiogroup" aria-label=${who}>
        <${Choice} on=${!actAll} title="我点名的人" about=${isBound ? "没点名的人问，它说现在只答主人允许的人" : "没点名的人问，照样只回答"} disabled=${isBusy} onPick=${() => actAll && void acts.look(place2, { canAct: true, actAll: false })} />
        ${!actAll && fe`<${Named} state=${state} acts=${acts} place=${place2} isBusy=${isBusy} />`}
        <${Choice} on=${actAll} title="群里所有人" about="都能叫它动手，以后进群的人也算；公司外面的人不算" disabled=${isBusy} onPick=${() => !actAll && void acts.look(place2, { canAct: true, actAll: true })} />
      </div>`}
    ${!isGroup && fe`<div class="small muted">只对他的私聊有效。他在群里能不能动手，看那个群。</div>`}`;
}
function Unnamed({ acts, place: place2, isBusy }) {
  if (!place2.unnamed) return null;
  const { removed: removed2, people } = place2.unnamed;
  const [gone, called2] = [removed2.join("、"), (name) => name || "没有名字的人"];
  const buttons = place2.kind === "own" ? fe`<button class="link" disabled=${isBusy} onClick=${() => void acts.look(place2, { canAct: true })}>重新开</button>` : people.map((one) => fe`<button key=${one.openId} class="link" disabled=${isBusy} onClick=${() => void acts.name(place2, one, true)}>重新点${people.length > 1 ? ` ${called2(one.name)}` : ""}</button>`);
  return fe`
    <${Hint} act=${fe`<span class="row gap8 wrap">${buttons}<button class="link" disabled=${isBusy} onClick=${() => void acts.look(place2, { isUnnamedRead: true })}>关掉</button></span>`}>
      ${place2.kind === "own" ? `移除 ${gone} 时，认不出他是谁，他的“能动手”也关掉了。要的话重新开。` : `移除 ${gone} 时，认不出是谁的 ${people.length} 个人的点名也去掉了：${people.map(({ name }) => called2(name)).join("、")}。要的话重新点。`}
    <//>`;
}
function Named({ state, acts, place: place2, isBusy }) {
  J(() => {
    void acts.readPeople(place2.id);
  }, [place2.id]);
  const read = state.people?.place === place2.id ? state.people.read : null;
  if (!read) return fe`<div class="small muted feishu-indent" role="status">正在看群里有谁……</div>`;
  return fe`<div class="feishu-indent"><${Reading} read=${read} what="群里有谁" retry=${() => void acts.readPeople(place2.id)}>${(all) => {
    const others = all.filter(({ openId }) => openId !== place2.mine);
    return others.length === 0 ? fe`<div class="small muted">群里只有你。</div>` : fe`
      <div class="row wrap gap12">${others.map((one) => fe`<label key=${one.openId} class="row gap4 small feishu-tick"><input type="checkbox" checked=${one.isNamed} disabled=${isBusy || one.isOutside} onChange=${() => void acts.name(place2, one, !one.isNamed)} />${one.name || "没有名字的人"}${one.isOutside && fe`<span class="tiny muted">公司外面的，不能点名</span>`}</label>`)}</div>
      ${!others.some(({ isNamed }) => isNamed) && fe`<div class="tiny muted">还没有点名：只有你能${cannotOnlyAnswer(place2) ? "问它" : "叫它动手"}。</div>`}`;
  }}<//></div>`;
}

// src/view/feishu/bot/look.ts
var STYLES = {
  plain: { name: "简洁文本", about: "答完发一条" },
  steps: { name: "带步骤", about: "答案下面有一行，写着做了几步" },
  stream: { name: "流式卡片", about: "一段一段长出来。最费飞书的调用次数，免费版别用" }
};
var REPLIES = {
  thread: { name: "在独立话题里回答", about: "回答收进原消息下面的话题，群里的主聊天不被打断。", inOwn: "回答收进原消息下面的话题，每个话题各接各的会话。" },
  quote: { name: "引用原消息回答", about: "回答直接发在群里，顶部带一小段原消息。", inOwn: "回答直接发在私聊里，引用哪一条，就对哪个会话说。" }
};
var COLORS = [{ id: "blue", name: "蓝色" }, { id: "green", name: "绿色" }, { id: "orange", name: "橙色" }, { id: "purple", name: "紫色" }];
var STEPS = ["看了 3 个文件", "改了 2 个文件", "跑了 2 次测试", "核对了三种账号"];
function BotSays({ of, style, head, color, asked: asked3, answer, isWorking = false, isStill = false }) {
  const [isOpen3, setOpen] = G(false);
  const quote = asked3 && fe`<div class="feishu-look-quote">回复 小王：${asked3}</div>`;
  const steps = isStill ? fe`<div class="feishu-look-fold">▸ 做了 9 步</div>` : fe`<button class="feishu-look-fold" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${isOpen3 ? "▾" : "▸"} 做了 9 步</button>${isOpen3 && fe`<div class="feishu-look-steps">${STEPS.map((one) => fe`<div key=${one}>${one}</div>`)}</div>`}`;
  const inCard = style === "stream" ? fe`<div>${answer}${isWorking && fe`<span class="feishu-look-caret"></span>`}</div>` : fe`${isWorking ? fe`<div class="feishu-look-dim">正在运行测试……</div>` : fe`<div>${answer}</div>`}${steps}`;
  return fe`
    <div class="feishu-look-msg"><${BotFace} of=${of} size=${26} />
      <div class="feishu-look-col"><div class="feishu-look-name">${of.name}<i>机器人</i></div>
        ${style === "plain" ? fe`<div class="feishu-look-bubble">${quote}${head && fe`<b>${head}</b>`}<div>${answer}</div></div>` : fe`${quote}<div class=${`feishu-look-card ${color}`}><div class="feishu-look-title">${head}${isWorking && style === "steps" ? " · 正在做" : ""}</div><div class="feishu-look-body">${inCard}</div></div>`}
      </div></div>`;
}
function Exchange({ of, isGroup, reply }) {
  const says = fe`<${BotSays} of=${of} style="plain" head="" color="blue" asked=${reply === "quote" ? "好了吗？" : void 0} answer="改好了。" isStill />`;
  return fe`
    <div class="feishu-look-msg"><${Avatar} id="wang" name="小王" size=${26} /><div class="feishu-look-col"><div class="feishu-look-name">小王</div><div class="feishu-look-bubble">${isGroup && fe`<span class="feishu-look-at">@${of.name}</span> `}好了吗？</div></div></div>
    ${reply === "thread" ? fe`<div class="feishu-look-thread"><div class="feishu-look-dim">1 条回复</div>${says}</div>` : says}`;
}
function Pictured({ isOn, name, about, disabled, onPick, children }) {
  return fe`
    <button class=${`opt feishu-pic ${isOn ? "on" : ""}`} role="radio" aria-checked=${isOn} disabled=${disabled} onClick=${onPick}>
      <span class="feishu-look mini">${children}</span><span class="col"><b>${name}</b><span class="tiny muted">${about}</span></span>
    </button>`;
}
var sameLook = (one, other) => one.reply === other.reply && one.style === other.style && one.head === other.head && one.color === other.color;
var TITLE = "{会话名}";
var TOKENS = [TITLE, "{项目}", "{AI}"];
var MOST_HEAD = 40;
function LookDialog({ state, acts, about }) {
  const bot = state.open?.bot.value;
  const place2 = [...bot?.groups ?? [], ...bot?.people ?? []].find(({ id }) => id === about.place);
  if (!bot || !place2) return fe`<${Dialog} title="消息头样式" isDrawer onClose=${acts.closeDialog}><div class="note plain">机器人已经不在这里了。</div><//>`;
  return fe`<${Dialog} title="消息头样式" sub=${`${bot.name}在「${calledIn(place2)}」里的回答`} isDrawer onClose=${acts.closeDialog}><${Looks} state=${state} acts=${acts} bot=${bot} place=${place2} /><//>`;
}
function Looks({ state, acts, bot, place: place2 }) {
  const [head, setHead] = G(place2.head);
  const { style, color, answerer: at } = place2;
  const isBusy = state.doing.includes(`look ${place2.id}`);
  const put = (part) => void acts.look(place2, part);
  const keep = (words) => {
    if (words.trim() !== place2.head) put({ head: words });
  };
  const add = (token) => {
    const words = `${head}${head ? " · " : ""}${token}`;
    setHead(words);
    keep(words);
  };
  const others = bot.groups.filter((one) => one.id !== place2.id && !sameLook(one, place2)).length;
  const cannotStream = bot.setup?.lacks?.some((one) => one.includes("流式"));
  return fe`
    <div class="feishu-look"><${BotSays} of=${bot} style=${style} head=${at ? headOf2(head, at) : head} color=${color} answer="改好了，测试过了。" /></div>
    <div class="lbl">样子</div>
    <div class="feishu-pics three" role="radiogroup" aria-label="样子">${Object.keys(STYLES).map((one) => fe`
      <${Pictured} key=${one} isOn=${style === one} name=${STYLES[one].name} about=${STYLES[one].about} disabled=${isBusy} onPick=${() => put({ style: one })}><${BotSays} of=${bot} style=${one} head=${at ? headOf2(head, at) : head} color=${color} answer="改好了。" isWorking=${one === "stream"} isStill /><//>`)}</div>
    ${style === "stream" && cannotStream && fe`<div class="small warnfg mt4">还少一项权限，先按“带步骤”发。补一次授权就有了。</div>`}
    <div class="lbl">消息头里写什么</div>
    <div class="feishu-headbox"><input class="input" aria-label="消息头里写什么" maxlength=${MOST_HEAD} value=${head} placeholder="不写就没有消息头" onInput=${(event) => setHead(event.target.value)} onChange=${(event) => keep(event.target.value)} /></div>
    <div class="row gap6 mt4 wrap">
      ${TOKENS.map((token) => fe`<button key=${token} class="chip" disabled=${head.includes(token) || isBusy} onClick=${() => add(token)}>+ ${token.slice(1, -1)}</button>`)}
      ${style !== "plain" && COLORS.map(({ id, name }) => fe`<button key=${id} class=${`feishu-swatch ${id} ${color === id ? "on" : ""}`} title=${name} aria-label=${`颜色：${name}`} aria-pressed=${color === id} disabled=${isBusy} onClick=${() => put({ color: id })}></button>`)}
    </div>
    ${head.includes(TITLE) && (at?.here ? fe`<div class="small muted mt4">这个会话没有共享，团队服务器不知道它叫什么，所以这里不写它。</div>` : !place2.who?.isMe && fe`<div class="small warnfg mt4">${place2.kind === "group" ? "群里每个人都看得到这个名字。" : "他看得到这个名字。"}</div>`)}
    ${place2.kind === "group" && bot.groups.length > 1 && fe`<div class="mt12"><button class="btn sm" disabled=${isBusy || others === 0} onClick=${() => void acts.likeThis(bot.id, place2, bot.groups.length)}>${others === 0 ? "所有群都是这个样子" : "所有群都用这个样子"}</button></div>`}`;
}

// src/view/feishu/bot/place.ts
function PlaceBeside({ app, state, acts, id }) {
  const chat = state.all.value?.chats?.find((one) => one.id === id);
  const botId = chat?.bot ?? state.open?.id;
  K(() => {
    if (!chat && !state.all.reading) void acts.readAll();
  }, []);
  K(() => {
    if (botId) void acts.readOne(botId, id);
  }, [botId, id]);
  const read = botId && state.open?.id === botId ? state.open.bot : null;
  const bot = read?.value ?? null;
  const place2 = [...bot?.groups ?? [], ...bot?.people ?? []].find((one) => one.id === id);
  const known = place2 ?? chat;
  return fe`
    <${BesideHead} app=${app} title=${known ? calledIn(known) : "群设置"} mark=${known && fe`<${PlaceFace} place=${known} size=${32} />`} sub=${bot && [bot.name, known?.kind === "group" && known.people > 0 && `${known.people} 人`].filter(Boolean).join(" · ")} />
    <div class="body">
      ${read && fe`<${Reading} read=${read} what="这里的设置" retry=${() => void acts.readOne(botId)}>${(one) => place2 ? fe`<${Settings} app=${app} state=${state} acts=${acts} bot=${one} place=${place2} />` : fe`<div class="note plain mt8">机器人已经不在这里了。</div>`}<//>`}
    </div>`;
}
function Settings({ app, state, acts, bot, place: place2 }) {
  const [isGroup, isMine] = [place2.kind === "group", Boolean(place2.who?.isMe)];
  const isBusy = state.doing.includes(`look ${place2.id}`);
  return fe`
    <${JustDone} state=${state} acts=${acts} bot=${bot.id} />
    <${Trouble} acts=${acts} bot=${bot} />
    <${Section} title="由哪个会话回答" about=${isGroup ? "这里改的会话和权限只对这个群有效。" : isMine ? "这里改的只对你和它的私聊有效。你说的话直接进这个会话。" : "这里改的会话和权限只对他的私聊有效。"}>
      <${PickForPlace} app=${app} state=${state} acts=${acts} bot=${bot} place=${place2} />
      <${AboutAnswerer} app=${app} state=${state} acts=${acts} of=${place2} where=${isGroup ? "群里" : "这个私聊里"} />
      ${isGroup && fe`<${Outside} state=${state} acts=${acts} place=${place2} />`}
      ${bot.bound !== void 0 && fe`<div class="small"><button class="link" onClick=${() => void acts.show(bot.id)}>去改「${bot.name}」的默认会话</button></div>`}
    <//>
    ${place2.canAct !== void 0 && !isMine && place2.answerer && fe`<${Section} title="权限"><${Allowed} state=${state} acts=${acts} place=${place2} /><//>`}
    <${Section} title="在飞书里怎么显示">
      <div class="feishu-pics two" role="radiogroup" aria-label="在飞书里怎么显示">${["thread", "quote"].map((one) => fe`
        <${Pictured} key=${one} isOn=${place2.reply === one} name=${REPLIES[one].name} about=${isGroup ? REPLIES[one].about : REPLIES[one].inOwn} disabled=${isBusy} onPick=${() => void acts.look(place2, { reply: one })}><${Exchange} of=${bot} isGroup=${isGroup} reply=${one} /><//>`)}</div>
      <div><button class="btn sm" onClick=${() => acts.openDialog("botLook", { place: place2.id })}>消息头样式</button></div>
    <//>`;
}
function Outside({ state, acts, place: place2 }) {
  const { id, isExternal, waitsForOk, answerer } = place2;
  if (isExternal === false) return null;
  if (isExternal === null) return fe`<div class="small muted">没查到这个群里有没有公司外面的人。有的话，他们也看得到回答。</div>`;
  const put = (outsideOk) => () => void acts.look(place2, { outsideOk });
  return fe`<div class="small warnfg">${waitsForOk ? "这个群里有公司外面的人，他们也看得到回答，所以还没有在这里答。" : "这个群里有公司外面的人，他们也看得到回答。"}
    ${(answerer || waitsForOk) && fe`<button class="link inline" disabled=${state.doing.includes(`look ${id}`)} onClick=${put(Boolean(waitsForOk))}>${waitsForOk ? "仍然接" : "不在这里答"}</button>`}</div>`;
}

// src/view/feishu/bot/chat.ts
var NEAR = 80;
var [MOST_SIGNS, MOST_LINES] = [160, 4];
function ChatBeside({ app, state, acts, id }) {
  const { value } = state.all;
  const chat = value?.chats?.find((one) => one.id === id);
  const bot = value?.bots.find((one) => one.id === chat?.bot);
  K(() => {
    if (!value && !state.all.reading) void acts.readAll();
    void acts.readAsked(id);
  }, [id]);
  if (!chat || !bot) return fe`<${BesideHead} app=${app} title="群" /><div class="body">${value ? fe`<div class="note plain mt8">机器人已经不在这里了。</div>` : fe`<div class="small muted mt8" role="status">正在读取……</div>`}</div>`;
  const isGroup = chat.kind === "group";
  const { answerer } = chat;
  const who = answerer ? `由${answerer.isHidden ? `${answerer.owner} 自己的会话` : `「${brief(answerer.title, 14)}」`}回答` : "还没有绑定会话";
  const facts = [isGroup ? chat.people > 0 && `${chat.people} 人` : "私聊", !chat.who?.isMe && answerer && mayWords(chat), (value?.bots.length ?? 0) > 1 && bot.name].filter(Boolean).join(" · ");
  return fe`
    <${BesideHead} app=${app} title=${nameOf2(chat)} mark=${fe`<${PlaceFace} place=${chat} size=${28} />`} over=${facts} sub=${fe`<${PickForPlace} app=${app} state=${state} acts=${acts} bot=${bot} place=${chat} quiet=${who} />`}
      more=${fe`<button class="icon" title=${isGroup ? "群设置：谁能问、能不能动手" : "私聊设置"} aria-label=${isGroup ? "群设置" : "私聊设置"} onClick=${() => acts.showPlace(id)}><${Gear} /></button>`} />
    <${Said2} key=${id} app=${app} state=${state} acts=${acts} chat=${chat} bot=${bot} />`;
}
function Said2({ app, state, acts, chat, bot }) {
  const box = Q(null);
  const isAtEnd = Q(true);
  const read = state.asked?.place === chat.id ? state.asked.read : null;
  const all = read?.value ?? null;
  const newest = all?.[0];
  K(() => {
    if (box.current && isAtEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [newest?.id, newest?.how]);
  J(() => {
    if (newest && chat.unseen > 0) void acts.seen(chat, newest.at);
  }, [newest?.id, chat.unseen]);
  const onScroll = ({ currentTarget }) => {
    const { scrollTop, scrollHeight, clientHeight } = currentTarget;
    isAtEnd.current = scrollHeight - scrollTop - clientHeight < NEAR;
  };
  return fe`
    <div class="body feishu-chat" ref=${box} onScroll=${onScroll}>
      <${JustDone} state=${state} acts=${acts} bot=${bot.id} />
      ${chat.kind === "group" && chat.waitsForOk && fe`<div class="mt8"><${Outside} state=${state} acts=${acts} place=${chat} /></div>`}
      ${read && fe`<${Reading} read=${read} what="这里的消息" rows=${4} retry=${() => void acts.readAsked(chat.id)}>${(asks) => asks.length === 0 ? fe`<div class="small muted feishu-nothing">${chat.kind === "group" ? `这个群里还没有人 @ ${bot.name}。它只看得到 @ 它的话。` : "还没有私聊消息。"}</div>` : fe`<ol aria-label=${`${nameOf2(chat)}的消息`}>${asks.toReversed().map((ask) => fe`<${Exchanged} key=${ask.id} app=${app} state=${state} acts=${acts} chat=${chat} bot=${bot} ask=${ask} />`)}</ol>`}<//>`}
    </div>`;
}
function Exchanged({ ask, ...here }) {
  const { app: { state: { now } }, acts, bot } = here;
  const { who, at, words, how, why, answer } = ask;
  const isGoingOn = ["sending", "going", "line"].includes(how);
  const says = (body) => fe`<div class="feishu-one-said"><${BotFace} of=${bot} /><div class="grow"><b class="small">${bot.name}</b>${body}</div></div>`;
  return fe`
    <li>
      <div class="feishu-one-said"><${Avatar} id=${who.id ?? who.name} name=${who.name} />
        <div class="grow"><div class="row gap8"><b class="small">${who.name}</b><time class="tiny muted">${atTime(at, now).replace("今天 ", "")}</time></div>
          <div class="feishu-words">${words}</div><${NotAnswered} ...${here} ask=${ask} /></div></div>
      ${isGoingOn ? says(fe`<${Going}>${how === "line" ? "前面还有别的在问，排着" : "正在回答…"} ${now - at > 1e4 && lasting(at, now)}<//>`) : (how === "ok" || how === "unsent") && says(fe`<${Answer} text=${answer || "答了"} onLink=${(link) => void acts.open(link)} />${how === "unsent" && fe`<div class="small warnfg">${why ? `还没发到飞书。${why}` : "还没发到飞书，连上了自己会发。"}</div>`}`)}
    </li>`;
}
function NotAnswered({ app, state, acts, chat, bot, ask }) {
  const { id, how, why, detail, answerer } = ask;
  const line = (words, act = null) => fe`<div class="feishu-not" role="status"><${Alarm} /><span class="grow anywhere">${words}${detail && fe`<span class="feishu-why">${detail}</span>`}</span>${act}</div>`;
  const again = fe`<button class="btn sm" disabled=${state.doing.includes(`ask ${id}`)} onClick=${() => void acts.again(id)}>重新发送</button>`;
  const choose = fe`<${PickForPlace} app=${app} state=${state} acts=${acts} bot=${bot} place=${chat} quiet="选一个会话" />`;
  if (how === "off") return line(`没送进去：${answerer && !ask.isMine ? `${answerer.owner} 的` : "你的"}电脑没连上`, again);
  if (how === "failed") return line(`没答成：${why || "不知道为什么"}`, chat.answerer ? again : choose);
  if (how === "unsure") return line("不确定送进去没有。再发一次的话，要是上一句其实进去了，AI 会听到两遍", fe`<button class="btn sm" disabled=${state.doing.includes(`ask ${id}`)} onClick=${() => void acts.again(id)}>再发一次</button>${answerer?.isSession && fe`<button class="btn sm" onClick=${() => acts.openSession(answerer.here ? keyOfOwn(app.state.status.value.me.id, answerer.here) : answerer.key)}>打开会话</button>`}`);
  if (how === "left" && !answerer) return chat.answerer ? line("那时候还没有绑定会话，没有人答", again) : line(chat.kind === "group" ? "这个群还没有绑定会话" : "机器人还没有绑定会话", choose);
  if (how === "left") return fe`<div class="small muted">没有答：${why || "没理"}</div>`;
  return how === "held" && fe`<div class="small muted">等他在飞书里选一个会话</div>`;
}
var wordsOf4 = (runs2) => runs2.map(({ text }) => text).join("");
var plainOf = (one) => one.kind === "list" ? one.items.map(wordsOf4).join("；") : one.kind === "table" ? one.rows.map((row) => row.map(wordsOf4).join(" ")).join("；") : wordsOf4(one.runs);
function Answer({ text, onLink }) {
  const [isOpen3, setOpen] = G(false);
  const isLong2 = text.length > MOST_SIGNS || text.trim().split("\n").length > MOST_LINES;
  return fe`
    <div class="feishu-answer">
      ${isLong2 && !isOpen3 ? fe`<div class="lines2">${markdown(text).map(plainOf).join(" ")}</div>` : fe`<${Markdown} text=${text} sought=${[]} onLink=${onLink} />`}
      ${isLong2 && fe`<button class="link small" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${isOpen3 ? "收起" : "展开全文"}</button>`}
    </div>`;
}

// src/view/parts/sides.ts
var areListsHidden = () => document.querySelector(".left")?.getClientRects().length === 0;
function focusOpened() {
  if (!areListsHidden() || document.querySelector(".right")?.contains(document.activeElement)) return;
  const conversation = document.querySelector(".right .body");
  if (!conversation) return;
  conversation.tabIndex = -1;
  conversation.focus({ preventScroll: true });
}
function standing(key) {
  const box = document.querySelector(".left .body");
  if (!box || areListsHidden()) return null;
  const { top, bottom } = box.getBoundingClientRect();
  const isInSight = (row2) => {
    const at = row2.getBoundingClientRect();
    return at.bottom > top && at.top < bottom;
  };
  const seen = [...box.querySelectorAll("[data-key]")].filter(isInSight);
  const row = seen.find((one) => one.dataset.key === key) ?? seen[0];
  return row ? { row, top: row.getBoundingClientRect().top } : null;
}
function putBack({ row, top }) {
  const box = row.isConnected && !areListsHidden() ? row.closest(".body") : null;
  if (!box) return;
  const now = row.getBoundingClientRect();
  const by = Math.max(now.top - top, now.bottom - box.getBoundingClientRect().bottom);
  if (by !== 0) box.scrollTop += by;
}
function Sides({ isAlone, open, width, children }) {
  const before = Q({ isAlone, open });
  const kept3 = before.current.isAlone === isAlone ? null : standing(open ?? before.current.open);
  K(() => {
    before.current = { isAlone, open };
    if (kept3) putBack(kept3);
  });
  return fe`<div class=${`panes ${isAlone ? "alone" : ""}`} style=${width === null ? "" : `--p-lists:${width}px`}>${children}</div>`;
}

// src/view/parts/search-box.ts
function useFindKey(box) {
  K(() => {
    const onKey = (event) => {
      if (event.key.toLowerCase() !== "f" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.defaultPrevented) return;
      if (areListsHidden() || document.querySelector("[aria-modal=true], [role=menu]") || document.querySelector(".right")?.contains(document.activeElement)) return;
      event.preventDefault();
      box.current?.focus();
      box.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
function SearchBox({ name, hint, words, isSearching: isSearching2, onType, onEnter }) {
  const box = Q(null);
  useFindKey(box);
  const empty = () => {
    onType("");
    box.current?.focus();
  };
  const onKey = (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") onEnter();
    else if (event.key === "Escape" && words) empty();
    else if (event.key !== "ArrowDown" || !toFirstRow()) return;
    event.preventDefault();
  };
  return fe`
    <div class="searchbox grow">
      <span class="muted"><${Search} /></span>
      <input type="search" ref=${box} aria-label=${name} placeholder=${hint} value=${words}
        onInput=${(event) => onType(event.target.value, event.isComposing)}
        onCompositionEnd=${(event) => onType(event.target.value)} onKeyDown=${onKey} />
      ${isSearching2 && fe`<span class="spin quiet" role="img" aria-label="正在搜索"></span>`}
      ${words && fe`<button class="icon" title="清空搜索" aria-label="清空搜索" onClick=${empty}><${Cross} /></button>`}
    </div>`;
}

// src/view/parts/tools.ts
function SearchTool({ name, hint, words, onType }) {
  const [isOpen3, setOpen] = G(false);
  const box = Q(null);
  const isShown = isOpen3 || words !== "";
  K(() => {
    if (isOpen3) box.current?.querySelector("input")?.focus();
  }, [isOpen3]);
  K(() => {
    if (isShown) return;
    const onKey2 = (event) => {
      if (event.key.toLowerCase() !== "f" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.defaultPrevented) return;
      if (areListsHidden() || document.querySelector("[aria-modal=true], [role=menu]") || document.querySelector(".right")?.contains(document.activeElement)) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey2);
    return () => document.removeEventListener("keydown", onKey2);
  }, [isShown]);
  if (!isShown) return fe`<button class="icon" title=${hint} aria-label=${name} onClick=${() => setOpen(true)}><${Search} /></button>`;
  const leave = ({ relatedTarget }) => {
    if (words === "" && !box.current?.contains(relatedTarget)) setOpen(false);
  };
  const onKey = (event) => {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    setOpen(false);
  };
  return fe`<div class="search-tool" ref=${box} onFocusOut=${leave} onKeyDown=${onKey}><${SearchBox} name=${name} hint=${hint} words=${words} isSearching=${false} onType=${onType} onEnter=${() => {
  }} /></div>`;
}
function FilterTool({ hint, choices, clear }) {
  const [isOpen3, setOpen] = G(false);
  const count = choices.filter(({ value }) => value !== void 0).length;
  return fe`
    <span class="pick-anchor filter-tool">
      <button class=${`icon ${count > 0 ? "on" : ""}`} title=${hint} aria-label=${count > 0 ? `筛选，选了 ${count} 样` : "筛选"} aria-haspopup="dialog" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}><${Funnel} />${count > 0 && fe`<i class="unseen in-icon"></i>`}</button>
      ${isOpen3 && fe`
        <${Pop} label="筛选" side="right" role="dialog" onClose=${() => setOpen(false)}>
          ${choices.filter(({ all }) => all.length > 0).map(({ title, value, all, pick }) => fe`
            <div key=${title} role="group" aria-label=${title}><div class="pick-title tiny muted">${title}</div>
              ${all.map(({ id, name }) => fe`
                <button key=${id} class="pick-one" aria-pressed=${value === id} title=${name} onClick=${() => pick(value === id ? void 0 : id)}>
                  <span class="pick-tick">${value === id && fe`<${Check} />`}</span><span class="cut grow">${name}</span></button>`)}
            </div>`)}
          ${count > 0 && fe`<div class="pad">${clear}</div>`}
        <//>`}
    </span>`;
}

// src/view/ui/list.ts
function Row({ id, open, isOn = false, looks: more, lead, title, field, marks, at, sub, isLine = false, is, quick, below, isStacked = false, whole: whole3, isNew = false, isFaint = false, acts, menu, items }) {
  const looks = ["item u-row", isOn && "cur", isLine && "u-line", isStacked && "u-stack", is !== void 0 && "u-two", isFaint && "u-faint", more].filter(Boolean).join(" ");
  const when = at && fe`<span class="u-at">${at}</span>`;
  const dot = isNew && fe`<i class="unseen" role="img" aria-label="有新的" title="有新的"></i>`;
  const dots = menu ? fe`<${More} />` : items && fe`<${MenuButton} label="更多操作" look="icon more" items=${items} />`;
  const top = (end) => fe`<div class="u-top">${field || fe`${dot}<span class=${`t grow ${isLine ? "cut" : "lines2"}`} title=${title}>${title}</span>${marks}`}${end}</div>`;
  return fe`
    <div class=${looks} data-key=${id} aria-current=${isOn ? "true" : void 0} ...${pressed(open)} ...${menu ?? {}}>
      ${lead && fe`<span class="u-lead">${lead}</span>`}
      ${isStacked ? fe`
        <div class="u-words">${top(null)}<div class="u-top"><div class="u-sub cut">${sub}</div>${when}</div>${whole3 && fe`<div class="u-whole small words">${whole3}</div>`}
          <div class="u-end"><div class="u-tags">${below}</div><div class="u-acts">${acts}${dots}</div></div></div>` : fe`
        <div class="u-words">${top(is === void 0 ? when : null)}${sub && fe`<div class="u-sub lines2">${sub}</div>`}${below && fe`<div class="u-below">${below}</div>`}</div>
        ${(is || is !== void 0 && at) && fe`<div class="u-far">${when}<span class="u-is">${is}</span></div>`}${quick && fe`<div class="u-quick">${quick}</div>`}${acts && fe`<div class="u-acts">${acts}</div>`}${dots}`}
    </div>`;
}
function Group2({ title, whole: whole3 = title, note: note2, count, isFolded: isFolded2, onToggle, menu, looks = "", more = {}, children }) {
  const words = fe`<span class="cut" title=${whole3}>${title}</span>${note2 && fe`<span class="u-note cut">${note2}</span>`}<span class="grow"></span>${count !== void 0 && fe`<span class="u-count">${count}</span>`}`;
  return onToggle ? fe`<div class=${`u-group ${looks}`.trim()} ...${more} ...${menu ?? {}}><button class="u-fold" aria-expanded=${!isFolded2} onClick=${onToggle}><${Chevron} />${words}</button>${children}${menu && fe`<${More} />`}</div>` : fe`<div class="u-group"><h3 class="u-fold">${words}</h3>${children}</div>`;
}
var Further = ({ count, onPress }) => fe`<button class="u-further" onClick=${onPress}>再看 ${count} 个</button>`;

// src/view/feishu/bot/chats.ts
var isWrong = (chat) => chat.kind === "group" && isBare(chat) || ["off", "failed", "unsure"].includes(chat.last?.how ?? "");
function ChatTools({ state, acts }) {
  return state.all.value?.chats?.length ? fe`<${SearchTool} name="搜群和人" hint="搜群和人" words=${state.sought} onType=${(words) => acts.seek(words)} />` : null;
}
function ChatList({ app, state, acts }) {
  return fe`<${Reading} read=${state.all} what="群和私聊" rows=${5} retry=${() => void acts.readAll()}>${({ bots: bots2, chats = [] }) => {
    const ready = bots2.filter(isReady);
    const all = chats.filter(({ bot }) => ready.some(({ id }) => id === bot)).toSorted((one, other) => (other.last?.at ?? 0) - (one.last?.at ?? 0));
    if (all.length === 0) {
      return ready.length === 0 ? fe`<${Nothing} title="还没有消息" act=${fe`<button class="btn sm pri" onClick=${() => acts.showPage("feishu", "bots")}>去接一个机器人</button>`}>接一个飞书机器人，选一个会话，再把它拉进群。群里的人 @ 它问的，和它的回答，都在这里。<//>` : fe`<${Nothing} title="还没有群和私聊">在飞书里打开一个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${ready[0].name}」加进去。加好以后，这里自己会多一行。<//>`;
    }
    const words = state.sought.trim().toLowerCase();
    const found2 = all.filter((chat) => `${nameOf2(chat)} ${chat.last?.name ?? ""}`.toLowerCase().includes(words));
    if (found2.length === 0) return fe`<div class="small muted mt8">没有找到，换个词试试。</div>`;
    return found2.map((chat) => fe`<${ChatRow} key=${chat.id} app=${app} acts=${acts} chat=${chat} bot=${ready.length > 1 ? ready.find(({ id }) => id === chat.bot) : void 0} />`);
  }}<//>`;
}
function ChatRow({ app, acts, chat, bot }) {
  const { id, kind, last, unseen } = chat;
  const top = app.state.beside.at(-1);
  const said = !last ? "还没有消息" : kind === "group" ? `${last.name}：${last.words}` : last.words;
  return fe`
    <${Row} id=${keyOfBeside({ page: "feishu", kind: KINDS2.chat, id })} isOn=${top?.kind === KINDS2.chat && top.id === id} open=${() => acts.showChat(id)} title=${nameOf2(chat)} at=${last ? atTime(last.at, app.state.now).replace("今天 ", "") : ""}
      lead=${fe`<${PlaceFace} place=${chat} size=${28} />`} sub=${[bot?.name, said].filter(Boolean).join(" · ")}
      is=${unseen > 0 ? fe`<span class="feishu-count" aria-label=${`${unseen} 条没看过`}>${unseen > 99 ? "99+" : unseen}</span>` : isWrong(chat) ? fe`<span class="dangerfg">${isBare(chat) ? "没选会话" : "没答成"}</span>` : ""} />`;
}

// src/view/feishu/bot/dialogs.ts
var CONSOLE = "https://open.feishu.cn/app";
var APP_ID = /^cli_[0-9a-zA-Z]{8,40}$/;
function SecretDialog({ state, acts, isNew }) {
  const [appId, setAppId] = G("");
  const [secret, setSecret] = G("");
  const [why, setWhy] = G("");
  const isBusy = state.doing.includes("secret");
  const bot = isNew ? null : state.open?.bot.value ?? null;
  const isFull = appId.trim() !== "" && secret.trim() !== "";
  const go = async () => {
    if (!isFull || isBusy) return;
    setWhy("");
    setWhy(await acts.keepSecret(bot?.id ?? null, appId.trim(), secret.trim()));
  };
  const field = (event) => event.target.value;
  const onKey = (event) => {
    if (event.key === "Enter" && !event.isComposing) void go();
  };
  return fe`
    <${Dialog} title=${isNew ? "接一个已有的飞书应用" : `换密钥：${bot?.name ?? ""}`} onClose=${acts.closeDialog} filled=${secret !== ""}
      foot=${fe`<${Leave} isGoingOn=${isBusy} onClose=${acts.closeDialog} /><button class="btn pri" disabled=${!isFull || isBusy} onClick=${() => void go()}>${isBusy ? "正在核对…" : "核对"}</button>`}>
      <div class="small">${isNew ? fe`打开飞书开放平台的“开发者后台”，那里列着你建过的应用。点进要接的那一个，左边“凭证与基础信息”里有下面这两样，抄过来。` : "飞书开放平台里打开这个应用，左边“凭证与基础信息”里有这两样。"}
        <button class="link inline" onClick=${() => void acts.open(APP_ID.test(appId.trim()) ? `${CONSOLE}/${appId.trim()}/baseinfo` : CONSOLE)}>${APP_ID.test(appId.trim()) ? "打开这个应用的那一页" : "打开开发者后台"}</button></div>
      <div class="note plain mt8">一个应用只能连一处。已经接在 Orca 或者别的程序上的，先在那边断开，不然话会一半到那边、一半到这边。</div>
      <label class="lbl" for="feishu-app-id">App ID</label>
      <input id="feishu-app-id" class="input" value=${appId} placeholder="cli_ 开头" autocomplete="off" spellcheck="false" disabled=${isBusy} onInput=${(event) => setAppId(field(event))} onKeyDown=${onKey} />
      <label class="lbl" for="feishu-app-secret">App Secret</label>
      <input id="feishu-app-secret" class="input" type="password" value=${secret} autocomplete="off" disabled=${isBusy} onInput=${(event) => {
    setSecret(field(event));
    setWhy("");
  }} onKeyDown=${onKey} />
      ${why && fe`<div class="note danger mt8" role="alert">${why}</div>`}
      <div class="tiny muted mt8">直接交给团队服务器加密存着。${isNew && "核对完，会告诉你这个应用还缺什么。"}</div>
    <//>`;
}
function RemoveDialog({ state, acts }) {
  const bot = state.open?.bot.value;
  if (!bot) return fe`<${Dialog} title="断开机器人" onClose=${acts.closeDialog}><div class="note plain">这个机器人已经断开了。</div><//>`;
  const [answers, says] = [bot.groups.filter(({ answerer }) => answerer).length, bot.groups.filter(({ isTold: isTold2 }) => isTold2).length];
  const isBusy = state.doing.includes(`remove ${bot.id}`);
  return fe`
    <${Dialog} title=${`断开 ${bot.name}？`} onClose=${acts.closeDialog}
      foot=${fe`<button class="btn" data-first onClick=${acts.closeDialog}>取消</button><button class="btn pri danger" disabled=${isBusy} onClick=${() => void acts.remove(bot)}>${isBusy ? "正在断开…" : "断开"}</button>`}>
      <div class="small">${answers > 0 && `${answers} 个群会没人答，`}${says > 0 && `${says} 个群里不再说迭代的变化，`}它的密钥，和飞书里问过、答过的话，从团队服务器上删掉。飞书里的应用还在，以后可以再接上${bot.makersLink && fe`；不要了的话，<button class="link inline" onClick=${() => void acts.open(bot.makersLink)}>去飞书后台停用</button>`}。</div>
    <//>`;
}

// src/view/feishu/bot/list.ts
var Key = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3" /></svg>`;
var Square = () => fe`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" /></svg>`;
var waysTo = (acts) => [
  { name: "建一个机器人", about: "用飞书扫一次码，一分钟就好", Mark: Plus, act: () => void acts.make() },
  { name: "接一个已有的机器人", about: "你建过的应用都列在飞书那一页里，选一个就接上", Mark: Square, act: () => void acts.pick() },
  { name: "自己填 App ID 和 App Secret", about: "扫不了码，或者那一页里没有它", Mark: Key, act: () => acts.openDialog("botSecret", { isNew: true }) }
];
function BotTools({ state, acts }) {
  if (!state.all.value?.bots.length) return null;
  const isBusy = state.doing.includes("new");
  return fe`<${MenuButton} label="接一个机器人" look="btn" disabled=${isBusy} items=${() => waysTo(acts).map(({ name, act }) => ({ label: name, act }))}>${isBusy ? "正在拿链接…" : "添加"}<//>`;
}
function BotList({ app, state, acts }) {
  const isBusy = state.doing.includes("new");
  return fe`
    <${Reading} read=${state.all} what="机器人" retry=${() => void acts.readAll()}>${({ bots: bots2, chats = [] }) => bots2.length === 0 ? fe`
      <${Nothing} title="还没有机器人">接好以后拉进群，群里的人 @ 它，就由你选的会话回答。<//>
      ${waysTo(acts).map(({ name, about, Mark: Mark2, act }) => fe`
        <div key=${name} class="item u-row" aria-disabled=${isBusy} ...${pressed(() => {
    if (!isBusy) act();
  })}><span class="u-lead"><span class="feishu-more"><${Mark2} /></span></span>
          <div class="u-words"><div class="t">${name}</div><div class="u-sub">${about}</div></div></div>`)}` : fe`
      <${WhoKnowsNot} acts=${acts} bots=${bots2.filter((bot) => isReady(bot) && !bot.knowsMe && !whoIsAskedAbout(bot))} />
      ${bots2.map((bot) => fe`<${BotRow} key=${bot.id} app=${app} acts=${acts} bot=${bot} count=${chats.filter((chat) => chat.bot === bot.id).length} />`)}`}<//>`;
}
function WhoKnowsNot({ acts, bots: bots2 }) {
  if (bots2.length === 0) return null;
  const one = bots2.find(({ unknown: { why } }) => why !== "");
  const scan = ({ id }) => {
    void acts.show(id);
    void acts.signIn(id);
  };
  return fe`<div class="note plain mt8 feishu-under">有机器人还认不出你，私聊它、在群里 @ 它时，它不知道是谁在问。${one ? fe`<button class="link inline" onClick=${() => scan(one)}>用你自己的飞书扫一次「${one.name}」的码</button>` : fe`<button class="link inline" onClick=${() => acts.showPage("feishu", "account")}>去设置里登录飞书</button>`}</div>`;
}
function BotRow({ app, acts, bot, count }) {
  const { id, name, says } = bot;
  const top = app.state.beside.at(-1);
  const does = [count > 0 && `在 ${count} 个群和私聊里`, says > 0 && `说 ${says} 个迭代的变化`].filter(Boolean).join("，") || "还没有群和私聊";
  return fe`<${Row} id=${keyOfBeside({ page: "feishu", kind: KINDS2.bot, id })} isOn=${top?.kind === KINDS2.bot && top.id === id} lead=${fe`<${BotFace} of=${bot} />`} title=${name} sub=${does} is=${fe`<${BotStateWords} of=${bot} />`} open=${() => void acts.show(id)} />`;
}

// src/view/feishu/bot/rows.ts
var OF_A_BOT = ["bot.ready", "bot.parted"];
var botRows = (acts, app) => app.state.circle.inbox.filter(({ block: block2, isNews, kind }) => block2 === "feishu" && isNews && kind.startsWith("bot.")).map((item) => ({
  id: `feishu bot news ${item.id}`,
  urgency: "result",
  isNews: true,
  at: item.at,
  text: item.text,
  acts: [],
  open: () => acts.showPage("feishu", OF_A_BOT.includes(item.kind) ? "bots" : "account"),
  known: () => app.acts.putAway([item])
}));

// src/view/feishu/bot/state.ts
var initial2 = { all: unread2(), todo: { groups: [] }, sought: "", open: null, choices: unread2(), reach: null, beginIn: unread2(), asked: null, people: null, justDone: null, declined: [], doing: [] };

// src/view/feishu/bots.ts
var bots = {
  initial: initial2,
  createActs: createBotActs,
  read: ({ acts }, where) => where === "list" ? acts.readList() : acts.readAll(),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, { about }) => acts.hear(about),
  needsLogin: ({ state }) => state.all.value?.bots.some((bot) => isReady(bot) && !bot.knowsMe) ?? false,
  rows: ({ acts }, app) => botRows(acts, app),
  Tools: ({ own: { state, acts } }) => fe`<${BotTools} state=${state} acts=${acts} />`,
  List: ({ app, own: { state, acts } }) => fe`<${BotList} app=${app} state=${state} acts=${acts} />`,
  kinds: [KINDS2.bot, KINDS2.place, ...DIALOGS],
  Beside({ app, own: { state, acts }, beside: { kind, id } }) {
    const Open3 = kind === KINDS2.place ? PlaceBeside : BotBeside;
    return fe`<${Open3} key=${id} app=${app} state=${state} acts=${acts} id=${id} />`;
  },
  Dialog({ own: { state, acts }, kind, about }) {
    const dialog = { kind, about };
    if (dialog.kind === "botLook") return fe`<${LookDialog} state=${state} acts=${acts} about=${dialog.about} />`;
    if (dialog.kind === "botSecret") return fe`<${SecretDialog} state=${state} acts=${acts} isNew=${dialog.about.isNew} />`;
    return fe`<${RemoveDialog} state=${state} acts=${acts} />`;
  }
};
var messages = {
  initial: initial2,
  createActs: createBotActs,
  read: ({ acts }) => acts.readList(),
  Tools: ({ own: { state, acts } }) => fe`<${ChatTools} state=${state} acts=${acts} />`,
  List: ({ app, own: { state, acts } }) => fe`<${ChatList} app=${app} state=${state} acts=${acts} />`,
  kinds: [KINDS2.chat],
  Beside: ({ app, own: { state, acts }, beside: { id } }) => fe`<${ChatBeside} key=${id} app=${app} state=${state} acts=${acts} id=${id} />`
};

// src/view/feishu/project/account-acts.ts
function createAccountActs({ get, set, ask, tell }, { read, doing, takeLogin }, readAnew) {
  function noteWho(account) {
    if (account.is !== "in" && account.is !== "out" && account.is !== "none") return;
    const login = account.is === "in" ? account.login : null;
    if (!takeLogin(login)) return set({ login });
    const { account: _2, ...rest } = initial;
    set({ ...rest, login });
    if (account.is === "in") readAnew();
  }
  const readAccount = (anew = false) => read("account", async () => {
    const answer = await ask("feishu.project.account", { anew });
    if (answer.ok) noteWho(answer.value);
    return answer;
  });
  const takeAccount = (value) => set({ account: { value, reading: false, failure: null } });
  async function signIn() {
    const isWithout = get().account.value?.is === "none";
    const account = await doing("sign in", () => isWithout ? ask("feishu.project.getTool") : ask("feishu.project.signIn"));
    if (!account) return;
    takeAccount(account);
  }
  async function stopSignIn() {
    const account = await doing("sign in", () => ask("feishu.project.stopSignIn"));
    if (account) takeAccount(account);
  }
  async function signOut() {
    const account = await doing("sign out", () => ask("feishu.project.signOut"));
    if (!account) return;
    noteWho(account);
    takeAccount(account);
    tell("ok", "退出了飞书。");
  }
  return { readAccount, signIn, stopSignIn, signOut };
}

// src/view/feishu/project/around-acts.ts
function createAroundActs({ set, ask }, { sameLogin }) {
  async function readGroup({ space, iteration }) {
    const isSame2 = sameLogin();
    const answer = await ask("feishu.project.group", { space, iteration });
    if (isSame2()) set(({ groups }) => ({ groups: { ...groups, [iteration]: answer.ok ? { chat: answer.value, failure: null } : { chat: groups[iteration]?.chat ?? null, failure: answer } } }));
  }
  async function readWork(numbers) {
    if (numbers.length === 0) return;
    const isSame2 = sameLogin();
    const answer = await ask("feishu.project.work", { numbers });
    if (!isSame2()) return;
    const { work, isCut } = answer.ok ? answer.value : { work: [], isCut: true };
    set((now) => ({ work: { isCut, those: [...now.work.those.filter(({ number, isMine }) => !numbers.includes(number) || isCut && !isMine), ...work] } }));
  }
  return { readGroup, readWork };
}

// src/view/feishu/project/asking.ts
function createAsking({ get, set, tell }, whenSignedOut) {
  const newest = {};
  const asking = (what) => {
    const mine = newest[what] = (newest[what] ?? 0) + 1;
    return () => newest[what] === mine;
  };
  let login;
  const loginNow = () => login ?? null;
  const sameLogin = () => {
    const mine = login;
    return () => login === mine;
  };
  function takeLogin(now) {
    const isOther = login !== void 0 && login !== now;
    login = now;
    if (isOther) {
      for (const what of Object.keys(newest)) if (what !== "account") newest[what]++;
    }
    return isOther;
  }
  function isTheirs2(owner) {
    if (login === void 0) login = owner;
    return login === owner;
  }
  async function read(name, question) {
    const isNewest = asking(name);
    const patch = (change) => set((now) => ({ [name]: { ...now[name], ...change } }));
    patch({ reading: true });
    const answer = await question((last) => {
      if (isNewest()) set((now) => ({ [name]: withLast(now[name], last) }));
    });
    if (!isNewest()) return;
    patch(answer.ok ? { value: answer.value, reading: false, failure: null, isLast: void 0 } : { reading: false, failure: answer });
    if (!answer.ok && (answer.kind === "tool_signed_out" || answer.kind === "no_tool") && name !== "account") whenSignedOut();
  }
  async function doing(what, question, otherwise) {
    if (get().doing.includes(what)) return null;
    const isSame2 = sameLogin();
    set(({ doing: now }) => ({ doing: [...now, what] }));
    const answer = await question();
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }));
    if (!isSame2()) return null;
    if (answer.ok) return answer.value;
    if (otherwise) otherwise(answer.text);
    else tell(answer.kind === "unsure" ? "warn" : "danger", answer.text);
    return null;
  }
  return { asking, read, doing, loginNow, sameLogin, takeLogin, isTheirs: isTheirs2 };
}

// src/new-id.ts
var newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// src/feishu/project/less.ts
var lessText = (now, sent) => now.trim() === sent.trim() ? "" : sent.trim() ? now.replace(sent.trim(), () => "") : now;
function lessComment(now, sent) {
  const text = lessText(now.text, sent.text);
  return { ...now, text, mentions: now.mentions.filter(({ name }) => text.includes(`@${name}`)), pictures: now.pictures.filter(({ id }) => !sent.pictures.some((one) => one.id === id)) };
}

// src/feishu/project/protocol.ts
var LARGEST_PICTURE = 10 * 1024 * 1024;

// src/view/feishu/project/own-pictures.ts
var shown = /* @__PURE__ */ new Map();
async function fetchOwn({ ask, loginNow }, picture) {
  const login = loginNow();
  if (!login) return "";
  let data = "";
  for (let from2 = 0; from2 !== null; ) {
    const answer = await ask("feishu.project.ownPicture", { login, picture, from: from2 });
    if (!answer.ok) return "";
    data += answer.value.data;
    from2 = answer.value.next;
  }
  const url = `data:${picture.type};base64,${data}`;
  shown.set(picture.id, url);
  return url;
}
function OwnPicture({ acts, defect, picture, isSending }) {
  const [url, setUrl] = G(shown.get(picture.id) ?? null);
  J(() => {
    let isGone = false;
    if (url === null) void fetchOwn(acts, picture).then((one) => {
      if (!isGone) setUrl(one);
    });
    return () => {
      isGone = true;
    };
  }, [picture.id]);
  return fe`
    <span class="feishu-own" title=${picture.name}>
      ${url ? fe`<img src=${url} alt=${picture.name} />` : fe`<span class="tiny muted">${url === null ? fe`<${Spin} />` : `${picture.name} 不在了，去掉重放`}</span>`}
      <button aria-label=${`不放 ${picture.name}`} title="不放这张" disabled=${isSending} onClick=${() => acts.removePicture(defect, picture.id)}>×</button>
    </span>`;
}
var OwnPictures = ({ acts, defect, pictures, isSending }) => fe`
  <div class="row gap6 wrap">${pictures.map((picture) => fe`<${OwnPicture} key=${picture.id} acts=${acts} defect=${defect} picture=${picture} isSending=${isSending} />`)}</div>`;

// src/view/feishu/project/comment-acts.ts
var KEPT_AFTER = 600;
var PIECE = 6e4;
var [AT_ONCE, PAUSE] = [40, 120];
function createCommentActs({ get, set, ask, clock, tell }, { loginNow, sameLogin }, { isOpen: isOpen3, readComments }) {
  const [read, waiting] = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
  const without2 = (all, name) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== name));
  function keepNow() {
    const login = loginNow();
    for (const [number, { ref, isSame: isSame2 }] of waiting) if (login && isSame2()) void ask("feishu.project.keepUnsent", { ...ref, login, unsent: unsentOn(get(), number) });
    waiting.clear();
  }
  const quiet = onceQuiet(clock, KEPT_AFTER, keepNow);
  function change(ref, to) {
    const { number } = ref;
    set((state) => ({ unsent: { ...state.unsent, [number]: { ...unsentOn(state, number), ...to(unsentOn(state, number)) } }, notSaid: without2(state.notSaid, number) }));
    waiting.set(number, { ref, isSame: sameLogin() });
    quiet.ask();
  }
  async function readUnsent(ref) {
    const { number } = ref;
    const login = loginNow();
    if (!login || read.get(number)?.()) return;
    const isSame2 = sameLogin();
    read.set(number, isSame2);
    const answer = await ask("feishu.project.unsent", { ...ref, login });
    if (!isSame2()) return;
    if (!answer.ok) return void read.delete(number);
    const before = answer.value;
    if (!before) return;
    set((state) => {
      const now = unsentOn(state, number);
      const mentions = [...before.mentions, ...now.mentions.filter(({ key }) => !before.mentions.some((one) => one.key === key))];
      return { unsent: { ...state.unsent, [number]: { text: [before.text, now.text].filter(Boolean).join("\n"), mentions, pictures: [...before.pictures, ...now.pictures], addition: now.addition || before.addition } } };
    });
  }
  const type = (ref, text) => change(ref, () => ({ text }));
  const typeAddition = (ref, addition) => change(ref, () => ({ addition }));
  const withPerson = (mentions, person) => [...mentions.filter(({ key }) => key !== person.key), person];
  const speakTo = (ref, person, isReply = false) => change(ref, ({ text, mentions }) => ({
    text: isReply ? `回复 @${person.name}：${text}` : `${text}${text && !/\s$/.test(text) ? " " : ""}@${person.name} `,
    mentions: withPerson(mentions, person)
  }));
  const draft = (ref, person, words) => change(ref, ({ text, mentions }) => ({
    text: [text.trimEnd(), `@${person.name} ${words}`].filter(Boolean).join("\n"),
    mentions: withPerson(mentions, person)
  }));
  const isBringing = (number) => get().doing.includes(`picture ${number}`);
  async function addPictures(ref, files) {
    const { number } = ref;
    const login = loginNow();
    if (!login || isBringing(number)) return;
    const isSame2 = sameLogin();
    set(({ doing: now }) => ({ doing: [...now, `picture ${number}`] }));
    for (const file of files) {
      const why = !file.type.startsWith("image/") ? "不是图片，评论里只能放图" : file.size > LARGEST_PICTURE ? "超过 10 MB，放不了" : "";
      const picture = { id: newId(), name: file.name || "图.png", type: file.type, bytes: file.size };
      const failure = why ? { text: `${picture.name} ${why}` } : await bring(login, picture, file);
      if (!isSame2()) return;
      if (failure) tell("warn", failure.text);
      else change(ref, ({ pictures }) => ({ pictures: [...pictures, picture] }));
    }
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== `picture ${number}`) }));
  }
  async function bring(login, { id, type: type2, bytes }, file) {
    const url = await asAddress(file).catch(() => "");
    const data = url.slice(url.indexOf(",") + 1);
    if (!data) return { text: `${file.name} 读不出来，换一张` };
    for (let at = 0; at < data.length; at += PIECE) {
      const answer = await ask("feishu.project.putPicture", { login, id, type: type2, bytes, from: at / 4 * 3, data: data.slice(at, at + PIECE) });
      if (!answer.ok) return answer;
      if (at / PIECE > AT_ONCE) await clock.wait(PAUSE);
    }
    shown.set(id, url);
    return null;
  }
  const removePicture = (ref, id) => change(ref, ({ pictures }) => ({ pictures: pictures.filter((one) => one.id !== id) }));
  async function say(ref, asIs = false) {
    const { number } = ref;
    const { mentions, pictures, ...words } = unsentOn(get(), number);
    const text = words.text.trim();
    const login = loginNow();
    if (!login || !text && pictures.length === 0 || get().doing.includes(`say ${number}`) || isBringing(number)) return;
    const isSame2 = sameLogin();
    set(({ doing: now, notSaid }) => ({ doing: [...now, `say ${number}`], notSaid: without2(notSaid, number) }));
    const answer = await ask("feishu.project.say", { ...ref, login, text, mentions, pictures, asIs });
    if (!isSame2()) return;
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== `say ${number}`) }));
    if (!answer.ok) return set(({ notSaid }) => ({ notSaid: { ...notSaid, [number]: { failure: answer } } }));
    if (answer.value.outcome === "cleaned") {
      const { text: clean, removed: removed2 } = answer.value;
      return set(({ notSaid }) => ({ notSaid: { ...notSaid, [number]: { removed: removed2, clean } } }));
    }
    const { told } = answer.value;
    change(ref, (now) => lessComment(now, { text, pictures }));
    tell("ok", told.length > 0 ? `评论发表了，飞书会通知 ${told.join("、")}。` : "评论发表了。");
    if (isOpen3(ref)) await readComments(ref);
  }
  function takeOut(ref) {
    const problem = get().notSaid[ref.number];
    if (problem && "clean" in problem) type(ref, problem.clean);
  }
  return { keepNow, readUnsent, type, typeAddition, speakTo, draft, addPictures, removePicture, say, takeOut };
}
var asAddress = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

// src/view/feishu/project/defect-acts.ts
var LOOK_AGAIN = 3e4;
function createDefectActs({ get, set, ask, askWithLast, clock, tell, isShown, around: around2 }, { asking, doing, loginNow }, { readGroup, readWork }) {
  const show = (ref, deeper = false) => around2.openBeside({ page: "feishu", kind: "defect", id: idOf(ref) }, deeper);
  const isOpen3 = (ref) => get().open?.ref.number === ref.number;
  function opened4(ref) {
    if (!isOpen3(ref)) {
      set({ open: { ref, page: unread2(), comments: unread2(), names: unread2(), history: null }, moving: null });
      void showSeen(ref);
    }
    let isGone = false;
    let callOff = () => {
    };
    const again = () => {
      if (isGone) return;
      if (isShown()) {
        void readDefect(ref);
        void readComments(ref);
      }
      callOff = clock.later(LOOK_AGAIN, again);
    };
    void readDefect(ref);
    void readComments(ref);
    callOff = clock.later(LOOK_AGAIN, again);
    return () => {
      isGone = true;
      callOff();
    };
  }
  async function showSeen(ref) {
    const isNewest = asking("seen defect");
    const answer = await ask("feishu.project.seenDefect", ref);
    if (!isNewest() || !answer.ok) return;
    const before = (read, value) => read.value || read.failure?.kind === "no_defect" ? read : { ...read, value };
    set(({ open }) => open && isOpen3(ref) ? { open: { ...open, page: before(open.page, answer.value.page), comments: before(open.comments, answer.value.comments) } } : {});
  }
  async function readPart(ref, part, question) {
    const isNewest = asking(`${part} ${ref.number}`);
    const patch = (change) => set(({ open }) => open?.ref.number === ref.number ? { open: { ...open, [part]: { ...open[part] ?? unread2(), ...change } } } : {});
    patch({ reading: true });
    const show2 = (last) => {
      if (isNewest()) set(({ open }) => open?.ref.number === ref.number ? { open: { ...open, [part]: withLast(open[part] ?? { ...unread2(), reading: true }, last) } } : {});
    };
    const answer = await question(show2);
    if (!isNewest()) return;
    patch(answer.ok ? { value: answer.value, reading: false, failure: null, isLast: void 0 } : { reading: false, failure: answer, ...answer.kind === "no_defect" && { value: null } });
  }
  function readOf2(ref, part) {
    const { open } = get();
    return open && isOpen3(ref) && !open[part].failure ? open[part].value : null;
  }
  async function readDefect(ref) {
    await readPart(ref, "page", () => ask("feishu.project.defect", { ...ref, isAlone: true }));
    const page2 = readOf2(ref, "page");
    if (page2) await Promise.all([readWork([ref.number]), page2.iteration && readGroup({ space: ref.space, iteration: page2.iteration.id })]);
  }
  async function readComments(ref) {
    await readPart(ref, "comments", () => ask("feishu.project.comments", ref));
    await readNames(ref);
  }
  async function readNames(ref) {
    const keys = [...new Set((readOf2(ref, "comments")?.comments ?? []).filter(({ by }) => !by.name).map(({ by }) => by.key))];
    if (keys.length > 0) await readPart(ref, "names", () => ask("feishu.project.names", { keys }));
  }
  const readHistory = (ref) => readPart(ref, "history", (show2) => askWithLast("feishu.project.history", ref, show2));
  const hideHistory = () => set(({ open }) => open ? { open: { ...open, history: null } } : {});
  function changed(ref) {
    if (isOpen3(ref) && get().open?.history) void readHistory(ref);
  }
  async function saveNote(ref, what) {
    const login = loginNow();
    if (!login) return null;
    let isHeld = false;
    const saved = await doing("note", async () => {
      const answer = await ask("feishu.project.saveNote", { ...ref, login, ...what });
      isHeld = !answer.ok && answer.kind === "password";
      return isHeld ? { ok: true, value: null } : answer;
    });
    if (isHeld) return "password";
    if (saved) set(({ open }) => open?.ref.number === ref.number && open.page.value ? { open: { ...open, page: { ...open.page, value: { ...open.page.value, note: saved.note, noteMark: saved.mark } } } } : {});
    if (saved?.outcome === "saved") tell("ok", what.way === "add" ? "补在备注的最后了。" : "备注存好了。");
    return saved;
  }
  return { show, opened: opened4, readDefect, readComments, readNames, readHistory, hideHistory, isOpen: isOpen3, changed, saveNote };
}

// src/view/feishu/project/list-acts.ts
function createListActs({ get, set, ask, around: around2, panel }, { asking, read, doing, isTheirs: isTheirs2 }, { readGroup, readWork }) {
  async function readIterations(anew = false) {
    await read("iterations", () => ask("feishu.project.iterations", { anew }));
    openFirst();
  }
  const readSpaces = () => read("spaces", () => ask("feishu.project.spaces"));
  async function readDefects(anew = false) {
    const { iteration } = get();
    if (!iteration) return;
    await read("defects", () => ask("feishu.project.defects", { space: iteration.space, iteration: iteration.iteration, anew }));
    const { value, failure } = get().defects;
    if (failure || value?.iteration !== iteration.iteration) return;
    await Promise.all([readGroup(iteration), readWork(value.defects.filter(({ isDone }) => !isDone).map(({ number }) => number))]);
  }
  async function showSeen() {
    if (get().iterations.value) return;
    const isNewest = asking("seen");
    const answer = await ask("feishu.project.seenLists");
    if (!isNewest() || !answer.ok || !answer.value) return;
    const { login, iterations, spaces, defects } = answer.value;
    if (!isTheirs2(login)) return;
    set((now) => ({
      login,
      ...iterations && !now.iterations.value && { iterations: { ...now.iterations, value: iterations } },
      ...spaces && !now.spaces.value && { spaces: { ...now.spaces, value: spaces } }
    }));
    const last = defects && get().iterations.value?.iterations.find(({ id, isDone }) => id === defects.iteration && !isDone);
    if (last && !get().iteration) openIteration(last, defects);
    openFirst();
  }
  async function showSeenDefects({ space, id }) {
    const isNewest = asking("seen defects");
    const answer = await ask("feishu.project.seenDefects", { space, iteration: id });
    if (!isNewest() || !answer.ok || !answer.value) return;
    const { value } = answer;
    set((now) => now.iteration?.iteration === id && !now.defects.value ? { defects: { ...now.defects, value } } : {});
  }
  async function chooseSpaces(spaces) {
    const chosen = await doing("spaces", () => ask("feishu.project.chooseSpaces", { spaces }));
    if (!chosen) return;
    const isGone = !chosen.chosen.some(({ key }) => key === get().space);
    set({ spaces: { value: chosen, reading: false, failure: null }, ...isGone && { space: null, iteration: null } });
    await readIterations(true);
  }
  async function addSpace(typed) {
    let why = "";
    const space = await doing("add space", () => ask("feishu.project.findSpace", { typed }), (text) => {
      why = text;
    });
    if (space) {
      await chooseSpaces([...(get().spaces.value?.chosen ?? []).filter(({ key }) => key !== space.key), space]);
      pickSpace(space.key);
    }
    return why;
  }
  function openFirst() {
    const { iterations: { value }, iteration, space } = get();
    if (iteration || !value) return;
    const here = value.iterations.filter((one) => space === null || one.space === space);
    const first2 = here.find(({ isDone, mine }) => !isDone && mine > 0) ?? here.find(({ isDone }) => !isDone) ?? here[0];
    if (first2) openIteration(first2);
  }
  function openIteration({ space, id, name }, before = null) {
    const isSame2 = get().iteration?.iteration === id;
    asking("defects");
    set((now) => ({ space, iteration: { space, iteration: id, name }, isMaking: false, view: isSame2 ? now.view : FIRST_VIEW2, ...!isSame2 && { defects: { ...unread2(), value: before } } }));
    if (!isSame2 && !before) void showSeenDefects({ space, id, name });
    void readDefects();
  }
  function closeOpen() {
    for (let left2 = panel().beside.length; left2 > 0; left2--) around2.closeBeside();
  }
  function pickIteration(one) {
    closeOpen();
    openIteration(one);
  }
  function pickSpace(space) {
    closeOpen();
    set({ space, iteration: null, isMaking: false });
    openFirst();
  }
  const setView = (view) => set((now) => ({ view: { ...now.view, shown: SHOWN2, ...view } }));
  const showMore = () => set(({ view }) => ({ view: { ...view, shown: view.shown + SHOWN2 } }));
  return { showSeen, readIterations, readSpaces, readDefects, chooseSpaces, addSpace, pickIteration, pickSpace, setView, showMore };
}

// src/feishu/project/links.ts
var SITE = "https://project.feishu.cn";
var linkToSpace = (simple) => `${SITE}/${simple}`;
var linkToChat = (chat) => `https://applink.feishu.cn/client/chat/open?openChatId=${encodeURIComponent(chat)}`;
var shortNumber = (number) => number.length > 6 ? `…${number.slice(-4)}` : `#${number}`;

// src/view/feishu/project/move-acts.ts
var whyNot3 = (how) => how.outcome === "raced" ? `${how.by?.name ?? "有人"} 刚刚已经改成了 ${how.to}` : `${how.outcome === "half" ? "填的写进去了，" : ""}飞书没让你改，它说：${how.why}`;
function createMoveActs({ get, set, ask, askWithLast, tell }, { asking, sameLogin }, { changed }) {
  async function askMoves(ref) {
    const isNewest = asking("moving");
    set({ moving: { ref, isAll: false, step: "reading" } });
    const answer = await askWithLast("feishu.project.moves", ref, (moves2) => {
      const { moving: moving2, open } = get();
      const now = open?.ref.number === ref.number ? open.page.value?.state.name : void 0;
      if (isNewest() && moving2 && (now === void 0 || now === moves2.from.name)) set({ moving: { ref, isAll: false, step: "choose", moves: moves2 } });
    });
    const { moving } = get();
    if (!isNewest() || !moving) return;
    set({ moving: answer.ok ? { ref, isAll: moving.isAll, step: "choose", moves: answer.value } : { ref, isAll: false, step: "failed", failure: answer } });
  }
  function closeMoving() {
    asking("moving");
    set({ moving: null });
  }
  const showAllMoves = () => set(({ moving }) => moving ? { moving: { ...moving, isAll: true } } : {});
  const chooseAnother = () => set(({ moving }) => moving && "moves" in moving ? { moving: { ref: moving.ref, isAll: moving.isAll, step: "choose", moves: moving.moves } } : {});
  const fill = (key, value) => set(({ moving }) => moving?.step === "fill" ? { moving: { ...moving, isHeld: false, filled: { ...moving.filled, [key]: value } } } : {});
  async function chooseMove(move) {
    const { moving } = get();
    if (moving?.step !== "choose") return;
    const { ref, isAll, moves: moves2 } = moving;
    const isNewest = asking("moving");
    set({ moving: { ref, isAll, step: "doing", moves: moves2, move } });
    const asks = await ask("feishu.project.asks", { ...ref, to: move.to.key, moveId: move.id });
    if (!isNewest()) return;
    if (!asks.ok) return set({ moving: { ref, isAll, step: "failed", failure: asks } });
    if (asks.value.some(({ isNeeded }) => isNeeded)) return set({ moving: { ref, isAll, step: "fill", moves: moves2, move, asks: asks.value, filled: {} } });
    await go(move);
  }
  async function confirmMove(asIs = false) {
    const { moving } = get();
    if (moving?.step === "fill") await go(moving.move, asIs);
  }
  async function go(move, asIs = false) {
    const { moving } = get();
    if (!moving || !("moves" in moving)) return;
    const { ref, isAll, moves: moves2 } = moving;
    const filled = moving.step === "fill" ? moving.asks.map(({ key, isRole, kind }) => ({ key, isRole, kind, value: moving.filled[key] ?? "" })) : [];
    const isSame2 = sameLogin();
    set({ moving: { ref, isAll, step: "doing", moves: moves2, move } });
    const answer = await ask("feishu.project.move", { ...ref, from: moves2.from.key, move, filled, asIs });
    if (!isSame2()) return;
    const isStillThere2 = get().moving?.ref.number === ref.number;
    const said = (why) => `${shortNumber(ref.number)} 的状态没有改成 ${move.to.name}：${why}`;
    if (!answer.ok) {
      if (isStillThere2 && answer.kind === "password") set({ moving: { ...moving, isHeld: true } });
      else if (isStillThere2) set({ moving: { ref, isAll, step: "failed", failure: answer } });
      else if (answer.kind === "unsure") tell("warn", `不知道 ${shortNumber(ref.number)} 的状态改成 ${move.to.name} 没有：${answer.text}`);
      else tell("danger", said(answer.text));
    } else if (answer.value.outcome === "moved") {
      const { to, waits } = answer.value;
      if (isStillThere2) set({ moving: null });
      tell("ok", `改成了 ${to}${waits.length > 0 ? `，现在等 ${waits.map(({ name }) => name).join("、")}` : ""}。`);
    } else if (isStillThere2) set({ moving: { ref, isAll, step: "ended", moves: moves2, move, how: answer.value } });
    else tell(answer.value.outcome === "half" ? "warn" : "danger", said(whyNot3(answer.value)));
    changed(ref);
  }
  return { askMoves, closeMoving, showAllMoves, chooseAnother, chooseMove, confirmMove, fill };
}

// src/view/feishu/project/told-acts.ts
var JUST_NOW = 3e4;
function createToldActs({ get, set, ask, askWithLast, tell, around: around2, clock }, { asking, read, doing, sameLogin }) {
  async function readTold({ space, iteration }) {
    const isNewest = asking("told");
    const isSame2 = get().told?.iteration === iteration;
    set(({ told }) => ({ told: { space, iteration, told: { ...isSame2 && told ? told.told : unread2(), reading: true } } }));
    const answer = await askWithLast("feishu.project.told", { space, iteration }, (last) => {
      if (isNewest()) set(({ told }) => told ? { told: { ...told, told: withLast(told.told, last) } } : {});
    });
    if (isNewest()) set(({ told }) => told ? { told: { ...told, told: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...told.told, reading: false, failure: answer } } } : {});
  }
  const takeTold = (iteration, value) => set(({ told }) => told?.iteration === iteration && told ? { told: { ...told, told: { value, reading: false, failure: null } } } : {});
  let sessionsAt = 0;
  async function readSessions(isAnew = false) {
    if (!isAnew && get().sessions.value && clock.now() - sessionsAt < JUST_NOW) return;
    sessionsAt = clock.now();
    await read("sessions", (show) => askWithLast("feishu.project.sessions", void 0, show));
  }
  const notAsSeen = () => notSo(() => ({ isLast: get().told?.told.isLast, what: get().told?.told.value?.subs }), async () => {
    const { told } = get();
    if (told) await readTold(told);
  });
  async function setSub({ space, iteration }, name, id, kind, edit) {
    if (!get().told?.told.isLast) asking("told");
    const told = await doing(`sub ${id ?? kind}`, async () => await notAsSeen() ?? ask("feishu.project.setSub", { space, iteration, name, id, kind, edit }));
    if (told) takeTold(iteration, told);
  }
  async function removeSub(id) {
    const on = get().told?.iteration;
    if (!get().told?.told.isLast) asking("told");
    const told = await doing(`sub ${id}`, async () => await notAsSeen() ?? ask("feishu.project.removeSub", { id }));
    if (told) takeTold(on, told);
  }
  async function pressing(what, question, said) {
    if (get().doing.includes(what)) return;
    const isSame2 = sameLogin();
    set(({ doing: now }) => ({ doing: [...now, what] }));
    const answer = await question();
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }));
    if (!isSame2()) return;
    tell(answer.ok ? "ok" : "danger", answer.ok ? said : answer.text);
    const { told } = get();
    if (told) await readTold(told);
  }
  return {
    readTold,
    setSub,
    removeSub,
    readSessions,
    showIteration: ({ space, iteration }) => around2.openBeside({ page: "feishu", kind: "iteration", id: `${space}/${iteration}` }),
    /** What may be in the session, or did not get in: it goes there now, or is let go. */
    async settle(subId, number, again) {
      await doing(`settle ${number}`, () => ask("feishu.project.settle", { subId, number, again }));
      const { told } = get();
      if (told) await readTold(told);
    },
    trySub: (id, said) => pressing(`try ${id}`, () => ask("feishu.project.trySub", { id }), said),
    sendAgain: (id) => pressing(`again ${id}`, () => ask("feishu.project.sendAgain", { id }), "发过去了，漏掉的也补发了。")
  };
}

// src/view/feishu/project/acts.ts
function createProjectActs(given) {
  const needs = { ...given, set: seeingWhenRead(given, () => void askAnew()) };
  const { get, set, ask, askWithLast, openLink, tell, tellHere, isShown, around: around2, panel } = needs;
  const asking = createAsking(needs, () => void account.readAccount(true));
  const account = createAccountActs(needs, asking, () => {
    if (isShown()) void readIterations();
  });
  const nearby = createAroundActs(needs, asking);
  const lists = createListActs(needs, asking, nearby);
  const defect = createDefectActs(needs, asking, nearby);
  const comments = createCommentActs(needs, asking, defect);
  const told = createToldActs(needs, asking);
  const { readAccount } = account;
  const { readIterations, readSpaces, readDefects } = lists;
  const { readDefect, readComments, readNames, readHistory } = defect;
  const { readTold } = told;
  async function readMissed() {
    const { open, iteration } = get();
    const again = {
      account: () => readAccount(true),
      iterations: () => readIterations(true),
      spaces: readSpaces,
      defects: () => readDefects(true),
      page: () => open && readDefect(open.ref),
      comments: () => open && readComments(open.ref),
      names: () => open && readNames(open.ref),
      history: () => open && readHistory(open.ref)
    };
    const names = new Set(failingIn(get()).map(({ name }) => name));
    if (names.has("account")) names.add(iteration ? "defects" : "iterations");
    await Promise.all([...names].map((name) => again[name]()));
  }
  async function tryAgain() {
    set(({ notRead: notRead2 }) => ({ notRead: { ...notRead2, isClosed: false } }));
    await readMissed();
  }
  async function askAnew() {
    const isBack = get().account.value?.is === "unreachable";
    await readAccount(true);
    if (isBack && get().account.value?.is === "in") await readMissed();
  }
  const isDoing2 = (what) => get().doing.includes(what);
  function showIn(iteration) {
    lists.pickIteration(iteration);
    around2.showPage("feishu", "iterations");
  }
  const isBeside = (kind) => panel().beside.at(-1)?.kind === kind;
  async function readOpen() {
    const { open } = get();
    if (open && isBeside("defect")) await Promise.all([readDefect(open.ref), readComments(open.ref), open.history && readHistory(open.ref)]);
  }
  function hear(about) {
    if (about === "account") {
      void readAccount();
      if (isShown()) void (get().iteration ? readDefects() : readIterations());
    }
    if (about === "defects" && isShown()) {
      const { iteration, open } = get();
      void (iteration ? readDefects() : readIterations());
      if (open && isBeside("defect")) void readDefect(open.ref);
    }
    if (about === "news") {
      const { told: told2, iteration } = get();
      if (told2 && told2.iteration === iteration?.iteration && isShown()) void readTold(told2);
    }
  }
  function opened4(ref) {
    void comments.readUnsent(ref);
    const close = defect.opened(ref);
    return () => {
      close();
      comments.keepNow();
    };
  }
  return {
    ...account,
    ...nearby,
    ...lists,
    ...defect,
    ...comments,
    ...createMoveActs(needs, asking, defect),
    ...told,
    opened: opened4,
    readOpen,
    showIn,
    tryAgain,
    hear,
    openLink,
    tell,
    ask,
    askWithLast,
    loginNow: asking.loginNow,
    showPage: around2.showPage,
    openSession: around2.openSession,
    closeNotRead: () => set({ notRead: { ...NOTHING_SAID, isClosed: true } }),
    unfoldNotRead: () => set(({ notRead: notRead2 }) => ({ notRead: { ...notRead2, isOpen: !notRead2.isOpen } })),
    isDoing: isDoing2,
    askToLeave: () => around2.openPageDialog("feishu", "leave"),
    closeDialog: around2.closeDialog,
    setMaking: (isMaking) => set({ isMaking }),
    copied: (isDone, what) => isDone ? tell("ok", `已复制${what}。`) : tellHere("warn", "没有复制上，再试一次。")
  };
}

// src/view/feishu/project/moves.ts
var FIRST = 3;
function StateButton({ state, acts, page: page2 }) {
  const moving = state.moving?.ref.number === page2.number ? state.moving : null;
  return fe`
    <span class="feishu-anchor">
      <button class="btn feishu-statebtn" aria-haspopup="dialog" aria-expanded=${moving !== null} title="改状态" disabled=${isAway(state)} onClick=${() => moving ? acts.closeMoving() : acts.askMoves({ space: page2.space, number: page2.number })}><${State} name=${page2.state.name} isDone=${page2.isDone} /><${Down} /></button>
      ${moving && fe`<${Pop} label="改状态" role="dialog" onClose=${acts.closeMoving}><${Steps} state=${state} acts=${acts} page=${page2} moving=${moving} /><//>`}
    </span>`;
}
function Steps({ state, acts, page: page2, moving }) {
  if (moving.step === "reading") return fe`<div class="row gap6 small muted pad" role="status"><${Spin} />正在问飞书现在能改成哪几个……</div>`;
  if (moving.step === "doing") return fe`<div class="row gap6 small muted pad" role="status"><${Spin} />正在改成 ${moving.move.to.name}……</div>`;
  if (moving.step === "failed") return fe`<div class="pad" role="alert"><b>${moving.failure.kind === "unsure" ? "不知道改了没有。" : "没有改。"}</b><div class="small mt4">${moving.failure.text}</div><div class="row gap6 mt8"><button class="btn sm" onClick=${() => {
    acts.changed(moving.ref);
    void acts.askMoves(moving.ref);
  }}>${moving.failure.kind === "unsure" ? "看现在是什么" : "再试一次"}</button><button class="btn sm ghost" onClick=${acts.closeMoving}>知道了</button></div></div>`;
  if (moving.step === "ended") return fe`<${NotMoved} acts=${acts} moving=${moving} />`;
  if (moving.step === "fill") return fe`<${Fill} state=${state} acts=${acts} page=${page2} moving=${moving} />`;
  const { moves: { moves: moves2 }, isAll } = moving;
  if (moves2.length === 0) return fe`<div class="small muted pad">这个状态已经到头，飞书不让再改。</div>`;
  const shown3 = isAll ? moves2 : moves2.slice(0, FIRST);
  return fe`
    <div class="tiny muted pad">现在能改成</div>
    ${shown3.map((move) => fe`<button key=${move.id} class="entry" onClick=${() => acts.chooseMove(move)}><${State} name=${move.to.name} /></button>`)}
    ${moves2.length > shown3.length && fe`<div class="line"></div><button class="entry muted" onClick=${acts.showAllMoves}>更多 ${moves2.length - shown3.length} 个</button>`}`;
}
function Fill({ state, acts, page: page2, moving }) {
  const { asks, filled, move, isHeld } = moving;
  const onlyThere = asks.filter(({ kind, isNeeded }) => kind === "other" && isNeeded);
  const isMissing = asks.some(({ key, isNeeded }) => isNeeded && !filled[key]?.trim());
  const iterations = (state.iterations.value?.iterations ?? []).filter(({ space, isDone }) => space === page2.space && !isDone);
  const people = [...new Map([page2.me, ...page2.waits, ...page2.roles.flatMap((role) => role.people)].map((one) => [one.key, one])).values()];
  return fe`
    <div class="pad">
      <div class="row gap6"><${State} name=${page2.state.name} /><span class="muted">→</span><${State} name=${move.to.name} /></div>
      ${asks.filter(({ kind }) => kind !== "other").map((ask) => fe`<${OneAsk} key=${ask.key} ask=${ask} value=${filled[ask.key] ?? ""} people=${people} iterations=${iterations} put=${(value) => acts.fill(ask.key, value)} acts=${acts} space=${page2.space} />`)}
      ${onlyThere.length > 0 && fe`<div class="note warn mt8">${onlyThere.map(({ name }) => name).join("、")} 只能在飞书里填。<button class="link" onClick=${() => acts.openLink(page2.link)}>到飞书里改</button></div>`}
      ${isHeld && fe`<div class="note danger mt8" role="alert"><b>没有改。</b>填的里面像是有密码，单子上谁都看得到。去掉再改，或者 <button class="link" onClick=${() => acts.confirmMove(true)}>不是密码，照原样改</button></div>`}
      <div class="row gap6 mt8"><button class="btn sm ghost" onClick=${acts.chooseAnother}>← 换一个</button><span class="grow"></span><button class="btn sm pri" disabled=${isMissing} onClick=${() => acts.confirmMove()}>改成 ${move.to.name}</button></div>
    </div>`;
}
function OneAsk({ ask, value, people, iterations, put, acts, space }) {
  const { name, kind, isNeeded, choices = [] } = ask;
  const none = { id: "", name: isNeeded ? "选一个" : "不填" };
  return fe`
    <div class="lbl">${name}${!isNeeded && fe`<span class="muted feishu-plain">（可以不填）</span>`}</div>
    ${kind === "text" ? fe`<input class="input" aria-label=${name} value=${value} onInput=${(event) => put(event.target.value)} />` : kind === "person" ? fe`<${Person} label=${name} value=${value} people=${people} none=${none} put=${put} acts=${acts} space=${space} />` : fe`<${Choose} label=${name} value=${value} options=${[none, ...kind === "iteration" ? iterations : choices]} pick=${put} />`}`;
}
function Person({ label, value, people, none, put, acts, space }) {
  const [found2, setFound] = G([]);
  const [alike, setAlike] = G([]);
  const [typed, setTyped] = G(null);
  const [said, setSaid] = G("");
  const all = [...people, ...found2.filter(({ key }) => !people.some((one) => one.key === key))];
  const labelOf = ({ key, name, about }) => all.some((one) => one.name === name && one.key !== key) ? `${name}（${about ?? key.slice(-6)}）` : name;
  const choose = ({ key, name }) => {
    put(key, name);
    setAlike([]);
    setTyped(null);
  };
  const look = async () => {
    setAlike([]);
    setSaid("正在找……");
    const answer = await acts.ask("feishu.project.people", { space, name: typed.trim() });
    if (!answer.ok || answer.value.length === 0) return setSaid(answer.ok ? "没有找到。要写全名或者邮箱" : answer.text);
    setFound([...found2, ...answer.value.filter(({ key }) => !found2.some((one) => one.key === key))]);
    setSaid("");
    if (answer.value.length > 1) setAlike(answer.value);
    else choose(answer.value[0]);
  };
  const pick = (key) => key === "?" ? setTyped("") : put(key, all.find((one) => one.key === key)?.name);
  if (typed === null) return fe`<${Choose} label=${label} value=${value} options=${[none, ...all.map((one) => ({ id: one.key, name: labelOf(one) })), { id: "?", name: "找别人……" }]} pick=${pick} />`;
  return fe`
    <div class="row gap6"><input class="input" aria-label=${`${label}：姓名或邮箱`} placeholder="姓名或邮箱" value=${typed} onInput=${(event) => {
    setAlike([]);
    setTyped(event.target.value);
  }} onKeyDown=${(event) => {
    if (event.key === "Enter" && typed.trim()) void look();
  }} />
      <button class="btn sm" disabled=${!typed.trim()} onClick=${look}>找</button></div>
    ${said && fe`<div class="tiny muted mt4" role="status">${said}</div>`}
    ${alike.length > 0 && fe`<div class="tiny muted mt4" role="status">有 ${alike.length} 个人叫这个名字，是哪一个？</div>${alike.map((one) => fe`<button key=${one.key} class="entry" onClick=${() => choose(one)}>${labelOf(one)}</button>`)}`}`;
}
function NotMoved({ acts, moving: { ref, move, how } }) {
  const known = fe`<button class="btn sm ghost" onClick=${acts.closeMoving}>知道了</button>`;
  if (how.outcome === "raced") {
    return fe`
      <div class="pad" role="alert"><b>没有改：${how.by?.name ?? "有人"} 刚刚已经改成了 ${how.to}。</b><div class="small mt4">单子已经不在你打开时的状态，飞书没收你的这一次。</div>
        <div class="row gap6 mt8"><button class="btn sm" onClick=${() => acts.askMoves(ref)}>看现在能改成哪几个</button>${known}</div></div>`;
  }
  const { waits, why } = how;
  const askThem = () => {
    acts.closeMoving();
    acts.draft(ref, waits[0], `麻烦改成 ${move.to.name}`);
  };
  return fe`
    <div class="pad" role="alert"><b>${how.outcome === "half" ? "填的写进去了，状态没有改。" : "没有改：飞书没让你改。"}</b>
      <div class="small mt4">${waits.length > 0 ? `这张单现在该 ${namesOf2(waits)} 动手。请他改，或者找空间管理员。` : "请空间管理员看一下这个状态谁能改。"}</div><div class="tiny muted mt4">飞书说：${why}</div>
      <div class="row gap6 mt8 wrap">${waits.length > 0 && fe`<button class="btn sm" onClick=${askThem}>在评论里请他改</button>`}${known}</div></div>`;
}

// src/view/feishu/project/change.ts
var CALLED = { severity: "严重程度", priority: "优先级", fixer: "处理人" };
var isSame = (one, other) => one.length === other.length && one.every(({ id }) => other.some((two2) => two2.id === id));
var wordsOf5 = (those) => those.map(({ name }) => name).join("、");
function Change({ acts, page: page2, what, close }) {
  const ref = { space: page2.space, number: page2.number };
  const [step, setStep] = G({ is: "reading" });
  const read = async () => {
    setStep({ is: "reading" });
    const answer = await acts.askWithLast("feishu.project.choices", { ...ref, what }, (last) => setStep((step2) => step2.is === "reading" ? { is: "choose", choices: last, to: last.now } : step2));
    setStep((step2) => {
      if (step2.is !== "reading" && step2.is !== "choose") return step2;
      if (!answer.ok) return { is: "failed", failure: answer };
      const { now, options, isPerson } = answer.value;
      const isKept = step2.is === "choose" && !isSame(step2.to, step2.choices.now) && (isPerson || step2.to.every(({ id }) => options.some((one) => one.id === id)));
      return { is: "choose", choices: answer.value, to: isKept ? step2.to : now };
    });
  };
  J(() => {
    void read();
  }, [what]);
  if (step.is === "reading") return fe`<div class="row gap6 small muted" role="status"><${Spin} />正在问飞书现在是什么、能改成什么……</div>`;
  if (step.is === "failed") {
    return fe`<div class="note danger" role="alert"><b>${step.failure.kind === "unsure" ? "不知道改了没有。" : "没有改。"}</b>${step.failure.text} <button class="link" onClick=${read}>${step.failure.kind === "unsure" ? "看现在是什么" : "再试一次"}</button> <button class="link" onClick=${close}>不改了</button></div>`;
  }
  if (step.is === "ended") return fe`<${NotChanged} acts=${acts} defect=${ref} step=${step} again=${read} close=${close} />`;
  const { choices, to } = step;
  const isDoing2 = step.is === "doing";
  const pick = (those) => setStep({ is: "choose", choices, to: those });
  const go = async () => {
    setStep({ is: "doing", choices, to });
    const answer = await acts.ask("feishu.project.change", { ...ref, what, from: choices.now.map(({ id }) => id), to: to.map(({ id }) => id) });
    acts.changed(ref);
    if (!answer.ok) return setStep({ is: "failed", failure: answer });
    if (answer.value.outcome !== "changed") return setStep({ is: "ended", choices, wanted: wordsOf5(to), how: answer.value });
    const { now, waits } = answer.value;
    acts.tell("ok", `${CALLED[what]}改成了 ${now}${waits.length > 0 ? `，现在等 ${namesOf2(waits)}` : ""}。`);
    close();
  };
  return fe`
    <div class="card">
      <div class="lbl">${CALLED[what]}</div>
      ${choices.isPerson ? fe`<${People2} acts=${acts} page=${page2} choices=${choices} to=${to} pick=${pick} isDoing=${isDoing2} />` : fe`<${Choose} label=${CALLED[what]} value=${to[0]?.id ?? ""} disabled=${isDoing2} options=${[...to.length === 0 ? [{ id: "", name: "选一个" }] : [], ...choices.options]} pick=${(id) => pick(choices.options.filter((one) => one.id === id))} />`}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${isDoing2 || to.length === 0 || isSame(to, choices.now)} onClick=${go}>${isDoing2 ? "正在改…" : to.length > 0 && !isSame(to, choices.now) ? `改成 ${wordsOf5(to)}` : "改"}</button>
        <button class="btn sm ghost" disabled=${isDoing2} onClick=${close}>取消</button>
      </div>
      ${choices.isPerson && fe`<div class="tiny muted mt4">飞书会通知新的${CALLED[what]}。</div>`}
    </div>`;
}
function People2({ acts, page: page2, choices, to, pick, isDoing: isDoing2 }) {
  const known = [...new Map([page2.me, ...page2.waits, ...page2.roles.flatMap((role) => role.people)].map((one) => [one.key, one])).values()];
  const isMany = choices.now.length > 1;
  const add = (key, name) => {
    if (!key || to.some(({ id }) => id === key)) return;
    const one = { id: key, name: name ?? key };
    pick(isMany ? [...to, one] : [one]);
  };
  return fe`
    ${isMany && fe`<div class="row gap6 wrap">${to.map((one) => fe`<button key=${one.id} class="chip on" title="去掉" disabled=${isDoing2} onClick=${() => pick(to.filter(({ id }) => id !== one.id))}>${one.name} ×</button>`)}</div>`}
    <div class=${isMany ? "mt4" : ""}><${Person} label=${CALLED.fixer} value=${isMany ? "" : to[0]?.id ?? ""} people=${[...known, ...to.filter(({ id }) => !known.some(({ key }) => key === id)).map(({ id, name }) => ({ key: id, name }))]} none=${{ id: "", name: isMany ? "加一个人" : "选一个" }} put=${add} acts=${acts} space=${page2.space} /></div>`;
}
function NotChanged({ acts, defect, step: { choices, wanted, how }, again, close }) {
  if (how.outcome === "raced") {
    return fe`<div class="note warn" role="alert"><b>没有改：${how.by?.name ?? "有人"} 刚刚改成了 ${how.now}。</b><div class="row gap6 mt4"><button class="btn sm" onClick=${again}>再改</button><button class="btn sm ghost" onClick=${close}>就这样</button></div></div>`;
  }
  const [{ waits, why }, called2] = [how, CALLED[choices.what]];
  const askThem = () => {
    close();
    acts.draft(defect, waits[0], `麻烦把${choices.name}改成 ${wanted}`);
  };
  return fe`
    <div class="note danger" role="alert"><b>没有改：飞书没让你改。</b>${waits.length > 0 ? `这张单现在该 ${namesOf2(waits)} 动手。请他改，或者找空间管理员。` : `请空间管理员看一下谁能改${called2}${choices.name === called2 ? "" : `（飞书里叫“${choices.name}”）`}。`}
      <div class="tiny mt4">飞书说：${why}</div>
      <div class="row gap6 mt4 wrap">${waits.length > 0 && fe`<button class="btn sm" onClick=${askThem}>在评论里请他改</button>`}<button class="btn sm ghost" onClick=${close}>知道了</button></div></div>`;
}

// src/view/feishu/project/listing.ts
var OPEN2 = " open";
var handlersOf = ({ isDone, waits, fixers }) => isDone ? fixers : waits;
function isFound(one, people, words) {
  const text = [one.title, one.number, ...[...one.waits, ...one.fixers, one.reporter].map((key) => people[key] ?? "")].join("\n").toLowerCase();
  return words.every((word) => text.includes(word));
}
function defectsIn({ defects, people }, { who, state, find }) {
  const words = find.toLowerCase().replace(/^#|^…/, "").split(/\s+/).filter(Boolean);
  const isOfState = (one) => state === "" || (state === OPEN2 ? !one.isDone : one.state === state);
  return defects.filter((one) => isOfState(one) && (who === "" || handlersOf(one).includes(who)) && isFound(one, people, words)).toSorted((one, other) => Number(one.isDone) - Number(other.isDone) || other.updatedAt - one.updatedAt);
}
var atWorkOn = (work, number) => {
  const here = work.filter((one) => one.number === number);
  return here.find(({ isMine }) => isMine) ?? here.find(({ state }) => state === "working") ?? here[0];
};

// src/feishu/project/merge.ts
function merge(before, own, theirs) {
  const [old, mine, other] = [before, own, theirs].map((text) => text.split("\n"));
  const [inMine, inOther] = [same(old, mine), same(old, other)];
  const pieces = [];
  let [at, atMine, atOther] = [0, 0, 0];
  while (at < old.length || atMine < mine.length || atOther < other.length) {
    const from2 = at;
    while (at < old.length && inMine.get(at) === atMine && inOther.get(at) === atOther) [at, atMine, atOther] = [at + 1, atMine + 1, atOther + 1];
    if (at > from2) {
      pieces.push({ text: old.slice(from2, at).join("\n") });
      continue;
    }
    let next = at;
    while (next < old.length && !(inMine.has(next) && inOther.has(next))) next++;
    const [toMine, toOther] = next < old.length ? [inMine.get(next), inOther.get(next)] : [mine.length, other.length];
    pieces.push(...settled(old.slice(at, next), mine.slice(atMine, toMine), other.slice(atOther, toOther)));
    [at, atMine, atOther] = [next, toMine, toOther];
  }
  return pieces;
}
function settled(old, mine, other) {
  const [before, own, theirs] = [old, mine, other].map((lines) => lines.join("\n"));
  const isSame2 = (one, another) => one.length === another.length && one.every((line, at) => line.trimEnd() === another[at].trimEnd());
  const taken = isSame2(mine, old) || isSame2(mine, other) ? other : isSame2(other, old) ? mine : null;
  return taken === null ? [{ before, own, theirs }] : taken.length > 0 ? [{ text: taken.join("\n") }] : [];
}
function together(pieces, picks) {
  let open = 0;
  const texts = pieces.flatMap((piece) => {
    if ("text" in piece) return [piece.text];
    const pick = picks[open++];
    return [...pick === "theirs" ? [] : [piece.own], ...pick === "own" ? [] : [piece.theirs]].filter((text) => text !== "");
  });
  return texts.join("\n");
}
function same(one, other) {
  const isSame2 = (at, atOther) => one[at].trimEnd() === other[atOther].trimEnd();
  const found2 = /* @__PURE__ */ new Map();
  let [from2, end, endOther] = [0, one.length, other.length];
  while (from2 < end && from2 < endOther && isSame2(from2, from2)) found2.set(from2, from2++);
  while (end > from2 && endOther > from2 && isSame2(end - 1, endOther - 1)) found2.set(--end, --endOther);
  const width = endOther - from2 + 1;
  const most = new Uint32Array((end - from2 + 1) * width);
  const put = (at, atOther) => (at - from2) * width + atOther - from2;
  for (let at = end - 1; at >= from2; at--) {
    for (let atOther = endOther - 1; atOther >= from2; atOther--) {
      most[put(at, atOther)] = isSame2(at, atOther) ? most[put(at + 1, atOther + 1)] + 1 : Math.max(most[put(at + 1, atOther)], most[put(at, atOther + 1)]);
    }
  }
  for (let [at, atOther] = [from2, from2]; at < end && atOther < endOther; ) {
    if (isSame2(at, atOther)) found2.set(at++, atOther++);
    else if (most[put(at + 1, atOther)] >= most[put(at, atOther + 1)]) at++;
    else atOther++;
  }
  return found2;
}

// src/view/feishu/project/note.ts
var LONG = 420;
var left = /* @__PURE__ */ new Map();
function Note({ state, acts, page: page2, defect, now }) {
  const [isWhole2, setWhole] = G(false);
  const name = `${acts.loginNow() ?? ""} ${page2.number}`;
  const [editing, setEditing] = G(left.get(name)?.editing ?? null);
  const [settling, setSettling] = G(left.get(name)?.settling ?? null);
  J(() => {
    if (acts.loginNow() && (editing || settling)) left.set(name, { editing, settling });
    else left.delete(name);
  }, [name, editing, settling]);
  const [isAdding, setAdding] = G(false);
  const isSaving = state.doing.includes("note");
  const edit = (before, mark2, raw, raced) => {
    const from2 = editable(raw);
    setSettling(null);
    setEditing({ before, mark: mark2, from: from2, text: from2.text, raced });
  };
  const save = async (asIs = false) => {
    if (!editing) return;
    const own = written(editing.text, editing.from);
    const saved = await acts.saveNote(defect, { way: "edit", text: own, mark: editing.mark, asIs });
    if (!saved) return;
    if (saved === "password") return setEditing({ ...editing, isHeld: true });
    if (saved.outcome !== "raced") return setEditing(null);
    const pieces = merge(editing.before, own, saved.note);
    const open = pieces.filter((piece) => "own" in piece).length;
    if (open === 0) return edit(saved.note, saved.mark, together(pieces, []), saved);
    setSettling({ pieces, picks: Array(open).fill(null), raced: saved });
  };
  if (settling) {
    return fe`<${Settle} settling=${settling} now=${now} set=${(picks) => setSettling({ ...settling, picks })} cancel=${() => {
      setSettling(null);
      setEditing(null);
    }}
      done=${() => edit(settling.raced.note, settling.raced.mark, together(settling.pieces, settling.picks), settling.raced)} />`;
  }
  if (editing) return fe`<${Editor} editing=${editing} isSaving=${isSaving} now=${now} type=${(text) => setEditing({ ...editing, text, isHeld: false })} save=${save} cancel=${() => setEditing(null)} />`;
  const isLong2 = page2.note.length > LONG;
  const { addition } = unsentOn(state, page2.number);
  return fe`
    <div class="sec">备注<span class="grow"></span><button class="btn sm ghost" aria-expanded=${isAdding || addition !== ""} disabled=${isAway(state)} onClick=${() => setAdding(true)}>补一段</button><button class="btn sm ghost" aria-label="改备注" disabled=${isAway(state)} onClick=${() => edit(page2.note, page2.noteMark, page2.note, null)}>改</button></div>
    <div class=${`inset ${isLong2 && !isWhole2 ? "feishu-clip" : ""}`}>${page2.note.trim() ? fe`<${RichText} acts=${acts} refTo=${defect} text=${page2.note} />` : fe`<span class="small muted">没有写。</span>`}</div>
    ${isLong2 && fe`<button class="fold" aria-expanded=${isWhole2} onClick=${() => setWhole(!isWhole2)}>${isWhole2 ? "收起" : "看全部"}</button>`}
    ${(isAdding || addition !== "") && fe`<${Adder} acts=${acts} page=${page2} defect=${defect} text=${addition} isSaving=${isSaving} close=${() => setAdding(false)} />`}`;
}
function Adder({ acts, page: page2, defect, text, isSaving, close }) {
  const [isHeld, setHeld] = G(false);
  const [lost, setLost] = G(null);
  const logins = likeLogin(text);
  const type = (words) => {
    setHeld(false);
    setLost(null);
    acts.typeAddition(defect, words);
  };
  const add = async (asIs = false) => {
    const saved = await acts.saveNote(defect, { way: "add", text, mark: page2.noteMark, asIs });
    if (saved === "password") return setHeld(true);
    if (saved?.outcome === "lost") return setLost(saved);
    if (saved?.outcome !== "saved") return;
    acts.typeAddition(defect, "");
    close();
  };
  return fe`
    <div class="card mt8">
      <textarea class="input" rows="3" aria-label="补一段备注" placeholder="补一段，会带上你的名字和时间" value=${text} disabled=${isSaving} onInput=${(event) => type(event.target.value)}></textarea>
      ${lost && fe`<div class="note warn mt8" role="alert"><b>没有留住：${lost.by?.name ?? "有人"} 在同一刻也存了备注，把你这一段盖掉了。</b>字还在上面，再点一次“补在最后”。</div>`}
      ${isHeld && fe`<div class="note warn mt8" role="alert"><b>没有补上：里面像是有密码。</b>单子上谁都看得到，去掉再补。 <button class="link" disabled=${isSaving} onClick=${() => add(true)}>不是密码，照原样补</button></div>`}
      ${logins.length > 0 && fe`<div class="note warn mt8">这里像是账号和密码：${logins.join("、")}。单子上谁都看得到，不该写的先去掉。</div>`}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${!text.trim() || isSaving} onClick=${() => add()}>${isSaving ? "正在补…" : "补在最后"}</button>
        <button class="btn sm ghost" disabled=${isSaving} onClick=${() => {
    type("");
    close();
  }}>不补了</button>
      </div>
    </div>`;
}
var whoRaced = ({ by, at }, now) => `${by?.name ?? "有人"}${at ? ` ${ago(at, now)}` : ""}刚改过`;
function Editor({ editing, isSaving, now, type, save, cancel }) {
  const { before, from: from2, text, raced, isHeld } = editing;
  const logins = likeLogin(linesOnlyIn(text, editable(before).text));
  return fe`
    <div class="sec">备注</div>
    <div class="card">
      ${raced && fe`
        <div class="note warn" role="alert"><b>没有存：${whoRaced(raced, now)}。</b>你们两个改的合在一起了，下面就是要存的全文，看一眼再存。
          ${raced.added && fe`<div class="mt4">他加了：</div><div class="feishu-added mt4 words">${editable(raced.added).text}</div>`}
          ${raced.gone && fe`<div class="mt4">他去掉了：<span class="words">${editable(raced.gone).text}</span></div>`}</div>`}
      <textarea class=${`input ${raced ? "mt8" : ""}`} rows="10" aria-label="备注" value=${text} disabled=${isSaving} onInput=${(event) => type(event.target.value)}></textarea>
      ${from2.pictures.length > 0 && fe`<div class="tiny muted mt4">[图1] 这样的字是图片，留着就行。</div>`}
      ${isHeld && fe`<div class="note warn mt8" role="alert"><b>没有存：新写的里面像是有密码。</b>单子上谁都看得到，去掉再存。 <button class="link" disabled=${isSaving} onClick=${() => save(true)}>不是密码，照原样存</button></div>`}
      ${logins.length > 0 && fe`<div class="note warn mt8">这里像是账号和密码：${logins.join("、")}。单子上谁都看得到，不该写的先去掉。</div>`}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${!text.trim() || isSaving || !raced && text === from2.text} onClick=${() => save()}>${isSaving ? "正在核对…" : "存到飞书"}</button>
        <button class="btn sm ghost" disabled=${isSaving} onClick=${cancel}>取消</button>
      </div>
    </div>`;
}
var PICKS = [["own", "用我的"], ["theirs", "用他的"], ["both", "都留"]];
function Settle({ settling: { pieces, picks, raced }, now, set, done, cancel }) {
  const open = pieces.flatMap((piece) => "own" in piece ? [piece] : []);
  const words = (text) => text.trim() ? fe`<div class="words">${editable(text).text}</div>` : fe`<div class="muted">（去掉了）</div>`;
  return fe`
    <div class="sec">备注</div>
    <div class="card">
      <div class="note warn" role="alert"><b>没有存：${whoRaced(raced, now)}，有 ${open.length} 处你们都改了。</b>每处挑一个，别的已经合在一起了。</div>
      ${open.map(({ own, theirs }, at) => fe`
        <div class="mt8" key=${at} role="group" aria-label=${`第 ${at + 1} 处`}>
          <div class="lbl">你写的</div>${words(own)}
          <div class="lbl">${raced.by?.name ?? "他"}写的</div>${words(theirs)}
          <div class="row gap6 mt4">${PICKS.map(([pick, name]) => fe`<button key=${pick} class=${`chip ${picks[at] === pick ? "on" : ""}`} aria-pressed=${picks[at] === pick} onClick=${() => set(picks.map((one, index) => index === at ? pick : one))}>${name}</button>`)}</div>
        </div>`)}
      <div class="row gap6 mt12"><button class="btn sm pri" disabled=${picks.includes(null)} onClick=${done}>看合好的全文</button><button class="btn sm ghost" onClick=${cancel}>不改了</button></div>
    </div>`;
}

// src/view/feishu/project/defect.ts
function DefectBeside({ app, state, acts, id }) {
  const ref = refOf(id);
  const who = whoIsIn(state);
  K(() => who === null ? void 0 : acts.opened(ref), [id, who]);
  const open = state.open && idOf(state.open.ref) === id ? state.open : null;
  const page2 = open?.page.value ?? null;
  if (page2 && open) return fe`<${Page} key=${id} app=${app} state=${state} acts=${acts} page=${page2} defect=${ref} />`;
  const listed = state.defects.value?.defects.find(({ number }) => number === ref.number);
  const failure = open?.page.failure;
  return fe`
    <${BesideHead} app=${app} title=${`缺陷 ${ref.number}`} />
    <div class="body">
      <${NotReadLine} state=${state} acts=${acts} now=${app.state.now} />
      ${listed && fe`<h3 class="feishu-title">${listed.title}</h3>`}
      ${!isSignedIn(state) ? fe`<${SignInHere} app=${app} project=${{ state, acts }} />` : failure ? failure.kind === "no_defect" ? fe`<${Empty} title="没读到这张单">可能删掉了，也可能你在飞书里没有权限看它：请管这个空间的人加上你，再打开这张单。<//>` : isOfFeishu(failure) ? fe`<${Missed} state=${state} acts=${acts} read=${open.page} what="这张单" retry=${() => acts.readDefect(ref)} />` : fe`<${NotRead} what="这张单" failure=${failure} reading=${open.page.reading} retry=${() => acts.readDefect(ref)} />` : fe`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`;
}
function Page({ app, state, acts, page: page2, defect }) {
  const { number, title, link, iteration } = page2;
  const { chat: group3, failure: noGroup } = (iteration && state.groups[iteration.id]) ?? {};
  const read = state.open.page;
  const { now } = app.state;
  const space = state.iterations.value?.spaces.find(({ key }) => key === defect.space)?.name;
  const history = state.open?.history ?? null;
  const items = () => [
    group3 ? { label: "进群 · 这个迭代的飞书群", act: () => acts.openLink(linkToChat(group3)) } : noGroup ? { label: "没读到这个迭代的飞书群，再读一次", act: () => void acts.readGroup({ space: defect.space, iteration: iteration.id }) } : null,
    history ? { label: "收起改动记录", act: acts.hideHistory } : { label: "看改动记录", act: () => void acts.readHistory(defect) },
    LINE,
    { label: "在飞书里打开", act: () => acts.openLink(link) },
    { label: "复制链接", act: () => acts.copied(copy(link), "链接") },
    { label: "复制单号", act: () => acts.copied(copy(number), `单号 ${number}`) }
  ];
  const where = fe`${space}${space && iteration && " · "}${iteration && fe`<button class="link inline" onClick=${() => acts.showIn({ space: defect.space, ...iteration })}>${iteration.name}</button>`}`;
  return fe`
    <${BesideHead} app=${app} title=${`缺陷 ${number}`} sub=${where} more=${fe`<${MenuButton} label="更多操作" items=${items} />`} />
    <div class="body">
      <${NotReadLine} state=${state} acts=${acts} now=${now} since=${page2.at} />
      <h3 class="feishu-title">${title}</h3>
      <${WhenRead} read=${read} at=${page2.at} now=${now} isQuiet />
      <${Missed} state=${state} acts=${acts} read=${read} what="这张单" retry=${() => acts.readDefect(defect)} />
      <${Facts} state=${state} acts=${acts} page=${page2} now=${now} />
      ${page2.canEdit && fe`<${Note} state=${state} acts=${acts} page=${page2} defect=${defect} now=${now} />`}
      ${page2.files.length > 0 && fe`<div class="sec">附件<span class="n">${page2.files.length}</span></div><div class="inset">${page2.files.map((file) => fe`<${File} key=${file.address} acts=${acts} refTo=${defect} file=${file} link=${link} />`)}</div>`}
      <${Talk} state=${state} acts=${acts} defect=${defect} link=${link} now=${now} />
      ${history && fe`<${HistoryOf} state=${state} read=${history} acts=${acts} defect=${defect} now=${now} />`}
    </div>
    <${CommentBox} state=${state} acts=${acts} page=${page2} defect=${defect} />`;
}
var Someone = ({ people }) => people.length > 0 && fe`<span class="row gap6"><${Avatar} id=${people[0].key} name=${people[0].name} size=${18} />${namesOf2(people)}</span>`;
function Facts({ state, acts, page: page2, now }) {
  const [what, setWhat] = G(null);
  const [isAll, setAll] = G(false);
  const { roles, waits, me, isDone } = page2;
  const at = atWorkOn(state.work.those, page2.number);
  const can = (one) => page2.can.includes(one) ? one : void 0;
  const fixer = roles.find(({ isFixer }) => isFixer);
  const finder2 = roles.find(({ name }) => /报告人|提出人|创建者/.test(name));
  const isOther = !isDone && waits.length > 0 && waits.map(({ key }) => key).join() !== fixer?.people.map(({ key }) => key).join();
  const first2 = [
    { name: "处理人", value: fixer && Someone(fixer), what: can("fixer") },
    { name: "优先级", value: fe`<${Priority} name=${page2.priority} />`, what: can("priority") },
    { name: "严重程度", value: fe`<${Priority} name=${page2.severity} />`, what: can("severity") },
    { name: "提出人", value: finder2 && Someone(finder2) }
  ];
  const isFilled2 = { 优先级: page2.priority !== "", 严重程度: page2.severity !== "", 处理人: Boolean(fixer?.people.length), 提出人: Boolean(finder2?.people.length) };
  const rest = [
    ...roles.filter((role) => role !== fixer && role !== finder2 && role.people.length > 0).map(({ name, people }) => ({ name, value: namesOf2(people) })),
    ...page2.facts.filter(({ value }) => value),
    ...page2.sentBack > 0 ? [{ name: "退回", value: `${page2.sentBack} 次` }] : [],
    { name: "更新", value: ago(page2.updatedAt, now) }
  ];
  return fe`
    <div class="feishu-facts-box"><dl class="feishu-facts">
      <div><dt>状态</dt><dd><${StateButton} state=${state} acts=${acts} page=${page2} />${isOther && fe`<span class="small muted">等 ${waits.map(({ key, name }) => key === me.key ? "你" : name).join("、")}</span>`}</dd></div>
      ${first2.filter(({ name, what: what2 }) => isFilled2[name] || what2).map((one) => {
    const value = isFilled2[one.name] ? one.value : fe`<span class="muted">没有填</span>`;
    return fe`<div key=${one.name}><dt>${one.name}</dt><dd>${one.what ? fe`<button class="feishu-value" title=${`改${one.name}`} aria-label=${`改${one.name}`} aria-expanded=${what === one.what} disabled=${isAway(state)} onClick=${() => setWhat(what === one.what ? null : one.what)}>${value}<${Down} /></button>` : fe`<span class="feishu-value">${value}</span>`}</dd></div>`;
  })}
    </dl></div>
    ${what && fe`<${Change} key=${what} acts=${acts} page=${page2} what=${what} close=${() => setWhat(null)} />`}
    ${at && fe`<div class="small muted mt8">${whoIsAt(at)}${at.sharedId && !at.isMine && fe` · <button class="link inline" onClick=${() => acts.openSession(at.sharedId)}>去看</button>`}</div>`}
    <button class="feishu-value small muted" title=${rest.map(({ name }) => name).join("、")} aria-expanded=${isAll} onClick=${() => setAll(!isAll)}>${isAll ? "收起" : `另外 ${rest.length} 项`}<${Down} /></button>
    ${isAll && fe`<div class="kv">${rest.flatMap(({ name, value }) => [fe`<span key=${name}>${name}</span>`, fe`<span key=${`${name} is`} class="anywhere">${value}</span>`])}</div><div class="tiny muted mt4">别的在飞书里改，打开的办法在右上角 ⋯ 里。</div>`}`;
}
var calledIn2 = ({ open }, { key, name }) => name || (open?.names.value?.[key] ?? "");
function Talk({ state, acts, defect, link, now }) {
  const { comments: read, names } = state.open;
  const count = read.value?.comments.length ?? 0;
  return fe`
    <div class="sec">评论${count > 0 && fe`<span class="n">${count}</span>`}<${WhenRead} read=${read} at=${read.value?.at} now=${now} isQuiet /></div>
    ${read.value?.comments.some(({ by }) => !calledIn2(state, by)) && fe`<${Missed} state=${state} acts=${acts} read=${{ ...names, value: null }} what="写评论的人叫什么" retry=${() => acts.readNames(defect)} />`}
    <${ReadHere} state=${state} acts=${acts} read=${read} what="评论" retry=${() => acts.readComments(defect)}>${({ comments, more }) => fe`
      ${more && fe`<div class="tiny muted inset">更早的评论在飞书里。<button class="link inline" onClick=${() => acts.openLink(link)}>去看</button></div>`}
      ${comments.length === 0 && fe`<div class="small muted inset">还没有评论，在下面写第一条。</div>`}
      ${comments.map((one) => fe`<${OneSaid} key=${one.id} acts=${acts} defect=${defect} link=${link} now=${now} said=${one} by=${{ ...one.by, name: calledIn2(state, one.by) }} />`)}`}<//>`;
}
function OneSaid({ acts, defect, link, now, said: { at, text, file }, by }) {
  return fe`
    <div class="feishu-comment">
      <${Avatar} id=${by.key} name=${by.name || "？"} size=${24} />
      <div class="col grow">
        <div class="row gap6">${by.name ? fe`<b>${by.name}</b>` : fe`<span class="muted">名字还没读到</span>`}<span class="tiny muted noshrink" title=${inFull(at)}>${atTime(at, now)}</span><span class="grow"></span>${by.name && fe`<button class="link small noshrink feishu-reply" onClick=${() => {
    acts.speakTo(defect, by, true);
    focusBox();
  }}>回复</button>`}</div>
        <${RichText} acts=${acts} refTo=${defect} text=${text} />
        ${file && fe`<${File} acts=${acts} refTo=${defect} file=${file} link=${link} />`}
      </div>
    </div>`;
}
var focusBox = () => setTimeout(() => {
  const box = document.querySelector(".right .feishu-say textarea");
  box?.focus();
  box?.setSelectionRange(box.value.length, box.value.length);
}, 0);
function HistoryOf({ state, read, acts, defect, now }) {
  const place2 = Q(null);
  K(() => place2.current?.scrollIntoView({ block: "start" }), [read.value === null]);
  return fe`
    <div class="sec" ref=${place2}>改动记录<span class="grow"></span><button class="btn sm ghost" onClick=${acts.hideHistory}>收起</button></div>
    <${ReadHere} state=${state} acts=${acts} read=${read} what="改动记录" retry=${() => acts.readHistory(defect)}>${({ lines, more }) => fe`
      ${lines.map(({ at, by, text }, index) => fe`<div class="row gap6 small logline" key=${`${at} ${index}`}><span class="grow anywhere">${by?.name ?? "自动规则"} ${text}</span><span class="tiny muted noshrink" title=${inFull(at)}>${atTime(at, now)}</span></div>`)}
      <div class="tiny muted mt4 inset">程序自动填的不列。${more && "改动太多，最近的没有列全，到飞书里看。"}</div>`}<//>`;
}
function CommentBox({ state, acts, page: page2, defect }) {
  const { number } = defect;
  const [isNaming, setNaming] = G(false);
  const { text, pictures } = unsentOn(state, number);
  const isSending = state.doing.includes(`say ${number}`);
  const isBringing = state.doing.includes(`picture ${number}`);
  const canSend2 = (text.trim() !== "" || pictures.length > 0) && !isSending && !isBringing;
  const chooser = Q(null);
  const problem = state.notSaid[number];
  const spoken2 = (state.open?.comments.value?.comments ?? []).map(({ by }) => ({ ...by, name: calledIn2(state, by) })).filter(({ name }) => name);
  const people = [...new Map([...page2.waits, ...page2.roles.flatMap((role) => role.people), ...spoken2].map((one) => [one.key, one])).values()].filter(({ key }) => key !== page2.me.key);
  const send = () => {
    if (canSend2) void acts.say(defect);
  };
  const put = (files) => {
    const those = [...files ?? []];
    if (those.length > 0) void acts.addPictures(defect, those);
  };
  const onPaste = (event) => {
    const images = [...event.clipboardData?.files ?? []].filter(({ type }) => type.startsWith("image/"));
    if (images.length === 0 || event.clipboardData?.getData("text/plain").trim()) return;
    event.preventDefault();
    put(images);
  };
  const onKey = (event) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.isComposing) return;
    event.preventDefault();
    send();
  };
  return fe`
    <div class="feishu-say feishu-dock">
      ${problem && ("clean" in problem ? fe`<div class="note warn" role="alert"><b>还没有发表：里面像是有 ${problem.removed} 处密码。</b>单子上谁都看得到。
          <div class="row gap6 mt4 wrap"><button class="btn sm" onClick=${() => acts.takeOut(defect)}>去掉它们，我再看一眼</button><button class="btn sm ghost" disabled=${isSending} onClick=${() => acts.say(defect, true)}>不是密码，照原样发表</button></div></div>` : fe`<div class=${`note ${problem.failure.kind === "unsure" ? "warn" : "danger"}`} role="alert"><b>${problem.failure.kind === "unsure" ? "不知道发表了没有。" : "没有发表。"}</b>${problem.failure.text}。${problem.failure.kind === "unsure" ? "先看一眼上面的评论，没有再写一次。" : "写的还在下面，可以再点一次。"}${pictures.length > 0 && fe` <button class="link" onClick=${() => acts.openLink(page2.link)}>在飞书里打开这张单，到那里放图</button>`}</div>`)}
      ${isNaming && fe`<div class="row gap6 wrap">${people.map((one) => fe`<button key=${one.key} class="chip big" onClick=${() => {
    acts.speakTo(defect, one);
    setNaming(false);
    focusBox();
  }}>${one.name}</button>`)}${people.length === 0 && fe`<span class="tiny muted">单子上没有别人</span>`}</div>`}
      <textarea class="input" rows="2" aria-label="写评论" placeholder="写评论，能贴图…" value=${text} disabled=${isSending} onInput=${(event) => acts.type(defect, event.target.value)} onKeyDown=${onKey} onPaste=${onPaste}></textarea>
      ${pictures.length > 0 && fe`<${OwnPictures} acts=${acts} defect=${defect} pictures=${pictures} isSending=${isSending} />`}
      ${isBringing && fe`<div class="row gap6 tiny muted" role="status"><${Spin} />正在放图……</div>`}
      <input type="file" accept="image/*" multiple hidden ref=${chooser} onChange=${(event) => {
    const field = event.target;
    put(field.files);
    field.value = "";
  }} />
      <div class="row gap6">
        <button class="btn pri sm" disabled=${!canSend2} onClick=${send}>${isSending ? "正在发表…" : "发表"}</button>
        <button class="icon" title="@ 人，飞书会通知他" aria-label="@ 人" aria-expanded=${isNaming} onClick=${() => setNaming(!isNaming)}>@</button>
        <button class="icon" title="放图，也能直接粘贴" aria-label="放图" disabled=${isSending || isBringing} onClick=${() => chooser.current?.click()}><${Shot} /></button>
        <span class="tiny muted grow">以 ${page2.me.name} 的名义发到飞书</span>
      </div>
    </div>`;
}

// src/view/feishu/project/new-defect.ts
var formOf = ({ title, note: note2, iteration, severity, fixer, asks }) => ({ title, note: note2, iteration, severity, fixer, filled: Object.fromEntries(asks.map(({ key, value = "" }) => [key, value])) });
function kept(now, before, fresh, { iterations, severities }) {
  const isThere3 = (those, id) => those.some((one) => one.id === id);
  return {
    title: now.title || fresh.title,
    note: now.note || fresh.note,
    fixer: now.fixer === before.fixer ? fresh.fixer : now.fixer,
    iteration: now.iteration !== before.iteration && isThere3(iterations, now.iteration) ? now.iteration : fresh.iteration,
    severity: now.severity !== before.severity && isThere3(severities, now.severity) ? now.severity : fresh.severity,
    filled: Object.fromEntries(Object.entries(fresh.filled).map(([key, value]) => [key, now.filled[key] !== void 0 && now.filled[key] !== before.filled[key] ? now.filled[key] : value]))
  };
}
function NewDefect({ needs, what, onClose, onMade, onType }) {
  const [draft, setDraft] = G(null);
  const [failure, setFailure] = G(null);
  const [form, setForm] = G(null);
  const [isGoing, setGoing] = G(false);
  const [first2, isLast, reads] = [Q(null), Q(false), Q(Promise.resolve())];
  const now = Q({ asks: [], form: null });
  const fill = (form2) => {
    now.current.form = form2;
    setForm(form2);
  };
  const put = (change) => {
    if (now.current.form) fill({ ...now.current.form, ...change });
  };
  const take = (value, isOfLastTime) => {
    const [before, fresh, typed2] = [first2.current, formOf(value), now.current.form];
    first2.current = fresh;
    isLast.current = isOfLastTime;
    now.current.asks = value.asks.map(({ key }) => key);
    setDraft(value);
    fill(typed2 && before ? kept(typed2, before, fresh, value) : fresh);
  };
  const read = async () => {
    setFailure(null);
    const answer = await needs.askWithLast("feishu.project.draft", what, (last) => take({ ...last, title: what.title ?? "", note: what.note ?? "" }, true));
    if (!answer.ok) return isLast.current ? void 0 : setFailure(answer);
    take(answer.value, false);
  };
  J(() => {
    reads.current = read();
  }, []);
  const head = fe`<div class="row gap6"><b class="grow">开一张缺陷单</b><button class="icon" title=${onType ? "收起，写的留着" : "不开了"} aria-label=${onType ? "收起" : "不开了"} disabled=${isGoing} onClick=${onClose}><${Cross} /></button></div>`;
  if (!draft || !form) {
    return fe`<div class="card feishu-new">${head}${failure ? fe`<div class="note danger mt8" role="alert">${failure.text} <button class="link" onClick=${read}>再试一次</button></div>` : fe`<div class="row gap6 small muted mt8" role="status"><${Spin} />正在看这个空间要填什么……</div>`}</div>`;
  }
  const onlyThere = draft.asks.filter(({ kind }) => kind === "other");
  const missing2 = !form.title.trim() ? "标题" : !form.iteration ? "迭代" : !form.fixer ? "谁来修" : draft.asks.find(({ key, kind }) => kind !== "other" && !form.filled[key]?.trim())?.name ?? "";
  const logins = likeLogin(`${form.title}
${form.note}`);
  const go = async (asIs = false) => {
    setGoing(true);
    setFailure(null);
    const isOther = await notSo(() => ({ isLast: isLast.current, what: now.current }), () => reads.current.then(() => isLast.current ? read() : void 0));
    if (isOther) {
      setGoing(false);
      return setFailure(isOther);
    }
    const answer = await needs.ask("feishu.project.create", {
      space: draft.space,
      title: form.title,
      note: form.note,
      iteration: form.iteration,
      severity: form.severity,
      fixer: form.fixer,
      asIs,
      filled: draft.asks.map(({ key, isRole, kind }) => ({ key, isRole, kind, value: form.filled[key] ?? "" }))
    });
    setGoing(false);
    if (!answer.ok) return setFailure(answer);
    const isOwn = form.fixer?.key === draft.me.key;
    needs.tell("ok", `开了 ${shortNumber(answer.value.number)}${isOwn ? "，指给你自己" : `，飞书会通知 ${form.fixer?.name}`}。`);
    onMade(answer.value);
  };
  const typed = (key) => (event) => {
    const { value } = event.target;
    put({ [key]: value });
    onType?.(key, value);
  };
  return fe`
    <div class="card feishu-new">
      ${head}
      <div class="lbl">标题</div><input class="input" aria-label="标题" placeholder="在哪里，出了什么" value=${form.title} disabled=${isGoing} onInput=${typed("title")} />
      <div class="lbl">备注</div><textarea class="input" rows="6" aria-label="备注" value=${form.note} disabled=${isGoing} onInput=${typed("note")}></textarea>
      <div class="feishu-pairs">
        <div><div class="lbl">迭代</div><${Choose} label="迭代" value=${form.iteration} options=${draft.iterations} pick=${(iteration) => put({ iteration })} disabled=${isGoing} /></div>
        <div><div class="lbl">谁来修</div><${Person} label="谁来修" value=${form.fixer?.key ?? ""} people=${withFirst(draft, form.fixer)} none=${{ id: "", name: "选一个" }} acts=${needs} space=${draft.space}
          put=${(key, name) => put({ fixer: key ? { key, name: name?.replace("（我）", "") ?? key } : null })} /></div>
        ${draft.severities.length > 0 && fe`<div><div class="lbl">严重程度</div><${Choose} label="严重程度" value=${form.severity} options=${draft.severities} pick=${(severity) => put({ severity })} disabled=${isGoing} /></div>`}
        ${draft.asks.filter(({ kind }) => kind !== "other").map((ask) => fe`<div key=${ask.key}><${OneAsk} ask=${ask} value=${form.filled[ask.key] ?? ""} people=${draft.people} iterations=${draft.iterations} acts=${needs} space=${draft.space} put=${(value) => put({ filled: { ...form.filled, [ask.key]: value } })} /></div>`)}
      </div>
      ${onlyThere.length > 0 && fe`<div class="note warn mt8">这个空间还要填 ${onlyThere.map(({ name }) => name).join("、")}，只能在飞书里填。没填飞书可能不收。</div>`}
      ${logins.length > 0 && fe`<div class="note warn mt8">这里像是账号和密码：${logins.join("、")}。单子上谁都看得到，不该写的先去掉。</div>`}
      ${failure && fe`<div class=${`note ${failure.kind === "unsure" ? "warn" : "danger"} mt8`} role="alert"><b>${failure.kind === "unsure" ? "不知道开了没有。" : "没有开成。"}</b>${failure.text}${failure.kind === "password" && fe` <button class="link" disabled=${isGoing} onClick=${() => go(true)}>不是密码，照原样开</button>`}</div>`}
      <div class="row gap6 mt12"><button class="btn sm pri" disabled=${Boolean(missing2) || isGoing} onClick=${() => go()}>${isGoing ? "正在开…" : "开单"}</button>
        <span class="tiny muted">${missing2 ? `还差：${missing2}` : `以你的名义开到飞书${form.fixer && form.fixer.key !== draft.me.key ? `，会通知 ${form.fixer.name}` : ""}`}</span></div>
    </div>`;
}
function withFirst({ people, me }, fixer) {
  const first2 = [{ key: me.key, name: `${me.name}（我）` }, ...fixer && fixer.key !== me.key ? [fixer] : []];
  return [...first2, ...people.filter(({ key }) => !first2.some((one) => one.key === key))];
}

// src/view/feishu/project/spaces.ts
function ChooseSpaces({ state, acts, close }) {
  const [typed, setTyped] = G("");
  const [why, setWhy] = G("");
  J(() => {
    void acts.readSpaces();
  }, []);
  const isBusy = state.doing.includes("add space") || state.doing.includes("spaces");
  const add = async () => {
    setWhy("");
    const failed = await acts.addSpace(typed);
    if (failed) return setWhy(failed);
    setTyped("");
    close?.();
  };
  return fe`
    <${ReadHere} state=${state} acts=${acts} read=${state.spaces} what="你去过的空间" retry=${acts.readSpaces}>${({ chosen, others }) => {
    const flip = (space, isOn) => acts.chooseSpaces(isOn ? chosen.filter(({ key }) => key !== space.key) : [...chosen, space]);
    return [...chosen, ...others].map((space) => {
      const isOn = chosen.includes(space);
      return fe`<label key=${space.key} class="row gap6 feishu-tick"><input type="checkbox" checked=${isOn} disabled=${isBusy || isOn && chosen.length === 1} onChange=${() => flip(space, isOn)} /><span class="cut" title=${space.name}>${space.name}</span></label>`;
    });
  }}<//>
    <div class="lbl">没列出来的</div>
    <div class="row gap6"><input class="input" aria-label="空间的名字或链接" placeholder="贴空间的链接，或者写名字" value=${typed} onInput=${(event) => setTyped(event.target.value)} onKeyDown=${(event) => {
    if (event.key === "Enter" && typed.trim()) void add();
  }} />
      <button class="btn sm" disabled=${!typed.trim() || isBusy} onClick=${add}>加上</button></div>
    ${why && fe`<div class="small dangerfg mt4" role="alert">${why}</div>`}
    ${close && fe`<div class="row mt8"><span class="grow"></span><button class="btn sm" onClick=${close}>好了</button></div>`}`;
}

// src/view/feishu/project/new-hook.ts
var IN_GROUP = "群里的人都会看到单号、标题和谁在处理，不管他们在飞书项目里有没有权限。";
var FEISHU = /^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/.+/;
function NewHook({ app, acts, where }) {
  const [address, setAddress] = G("");
  const [key, setKey] = G("");
  const [tried, setTried] = G(null);
  const isTrying = tried === "trying";
  const isAddress = /^https?:\/\/[^\s/]+\.[^\s]+/.test(address);
  const isFeishu = FEISHU.test(address);
  const attempt = async (more = {}) => {
    if (!isAddress || isTrying) return;
    setTried("trying");
    const answer = await acts.ask("feishu.project.addHook", { ...where, address, ...key && { key }, ...more });
    if (!answer.ok) return setTried({ taken: false, why: "other", text: answer.text, host: "" });
    if (!answer.value.taken) return setTried(answer.value);
    acts.tell("ok", isFeishu ? "收到了：群里多了一条。以后有变化就发到那里。" : "收到了。以后有变化就发到那里。");
    await acts.readTold(where);
  };
  return fe`
    <div class="row gap6"><input class="input" aria-label="网址" placeholder="https://" value=${address} disabled=${isTrying} onInput=${(event) => {
    setAddress(event.target.value.trim());
    setTried(null);
  }} />
      <button class="btn" disabled=${!isAddress || isTrying} onClick=${() => attempt()}>试发一条并打开</button></div>
    ${address && fe`<div class="small muted">${!isAddress ? "这还不像一个网址" : isFeishu ? `认出来了：飞书群的自定义机器人，按飞书的格式发。它的关键词要填“缺陷”。${IN_GROUP}` : "一般的地址，发 JSON。收到的人都会看到单号、标题和谁在处理。"}</div>`}
    ${isTrying && fe`<div class="row gap6 small muted" role="status"><${Spin} />正在发一条试的……</div>`}
    ${tried && !isTrying && tried.why === "sign" && fe`
      <div class="small warnfg" role="alert">没收到：这个机器人开了签名。把它的密钥贴进来，再试一次：</div>
      <div class="row gap6"><input class="input" type="password" autocomplete="off" aria-label="签名密钥" value=${key} onInput=${(event) => setKey(event.target.value.trim())} /><button class="btn" disabled=${!key} onClick=${() => attempt()}>再试</button></div>`}
    ${tried && !isTrying && tried.why !== "sign" && fe`
      <div class="small dangerfg" role="alert">没收到：${tried.text}${tried.why === "inner" && isAdminIn(app) && fe`<div class="mt4"><button class="btn sm" onClick=${() => attempt({ allow: true })}>把 ${tried.host} 加进名单，再试</button></div>`}</div>`}`;
}

// src/view/feishu/project/subscribe.ts
function Telling({ app, state, acts }) {
  const { iteration: at } = state;
  const who = whoIsIn(state);
  K(() => {
    if (at && who !== null) void acts.readTold(at);
  }, [at?.iteration, who]);
  if (!at) return null;
  const told = state.told?.iteration === at.iteration ? state.told.told.value : null;
  const mine = told?.subs.filter(({ on }) => on) ?? [];
  const said = mine.map((sub) => sub.kind === "session" ? sub.session ? `会话「${sub.session.title}」` : "另一台电脑上的会话" : sub.kind === "group" ? `机器人${told.bots?.find(({ id }) => id === sub.bot)?.name ?? ""}` : "网址").join("，");
  const isStuck = mine.some(({ failed, notIn }) => failed !== null || (notIn ?? []).length > 0);
  const words = isStuck ? "变化通知：有没送到的" : said ? `变化通知：${said}` : "变化通知：还没有开";
  const isOpen3 = app.state.beside.at(-1)?.kind === "iteration";
  return fe`<button class=${`icon ${isOpen3 ? "on" : ""}`} title=${words} aria-label=${words} aria-pressed=${isOpen3} onClick=${() => isOpen3 ? app.acts.closeRight() : acts.showIteration(at)}><${Bell} />${mine.length > 0 && fe`<i class=${`unseen in-icon ${isStuck ? "bad-dot" : ""}`}></i>`}</button>`;
}
function IterationBeside({ app, state, acts, id }) {
  const [space, iteration] = id.split("/");
  const who = whoIsIn(state);
  const isRead = state.told?.iteration === iteration;
  K(() => {
    if (!isRead && who !== null) void acts.readTold({ space, iteration });
  }, [id, who]);
  const name = state.iteration?.iteration === iteration ? state.iteration.name : state.iterations.value?.iterations.find((one) => one.id === iteration)?.name ?? "迭代";
  return fe`<${IterationPane} app=${app} state=${state} acts=${acts} where=${{ space, iteration, name }} />`;
}
function IterationPane({ app, state, acts, where }) {
  const { spaces = [], iterations = [] } = state.iterations.value ?? {};
  const [space, one] = [spaces.find(({ key }) => key === where.space), iterations.find(({ id }) => id === where.iteration)];
  const open = state.told?.iteration === where.iteration ? state.told : null;
  const { chat: group3 = null, failure } = state.groups[where.iteration] ?? {};
  const items = () => [
    ...one ? linkItems(acts, one.link) : [],
    group3 ? { label: "进群 · 这个迭代的飞书群", act: () => acts.openLink(linkToChat(group3)) } : failure && { label: "没读到这个迭代的飞书群，再读一次", act: () => void acts.readGroup(where) },
    space && { label: "在飞书里打开这个空间", act: () => acts.openLink(linkToSpace(space.simple)) }
  ].filter(Boolean);
  return fe`
    <${DetailHead} title="变化通知" meta=${[space?.name, where.name].filter(Boolean).join(" · ")} back=${app.acts.closeBeside} close=${app.acts.closeRight} more=${(one || space) && fe`<${MenuButton} label="更多操作" items=${items} />`} />
    <div class="body feishu-subscribed">
      ${open ? fe`<${Reading} read=${open.told} what="订阅" retry=${() => acts.readTold(where)}>${(told) => fe`<${Subscribed} app=${app} state=${state} acts=${acts} where=${where} told=${told} group=${group3} isDone=${Boolean(one?.isDone)} />`}<//>` : fe`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`;
}
function Subscribed({ isDone, ...given }) {
  const { app: { state: { now } }, acts, where, told } = given;
  const { subs, changes, readAt, isAwake } = told;
  const isOver = told.isOver || isDone;
  const own = (kind) => subs.find((sub) => sub.kind === kind) ?? null;
  const hooks = subs.filter(({ kind }) => kind === "webhook");
  const isOn = subs.some(({ on }) => on);
  const nothing = readAt !== null ? "今天还没有变化。" : isOver ? "" : isOn ? "正在看今天有哪些变化，要一会儿。" : "开了上面的一个，这里才列出今天的变化。";
  return fe`
    <div>
      <${MySession} ...${given} sub=${own("session")} />
      <${MyBot} ...${given} sub=${own("group")} />
      ${(hooks.length > 0 ? hooks : [null]).map((sub) => fe`<${Hook} key=${sub?.id ?? "hook"} ...${given} sub=${sub} />`)}
    </div>
    <div class="feishu-today"><${Heading} title="今天的变化" why="你的 Orca 开着时才去看。关着时发生的，再打开时补上，最多补三天。" end=${fe`<span class="tiny muted">${isOver ? "迭代结束了，不再看" : readAt === null ? "" : !isOn ? `没有开了，停在 ${atTime(readAt, now)}` : isAwake ? `上次看是 ${atTime(readAt, now)}` : `你的 Orca 没开着时不看，停在 ${atTime(readAt, now)}`}</span>`} /></div>
    ${changes.length === 0 ? fe`<div class="small muted mt4">${nothing}</div>` : changes.map((change) => fe`<${ChangeRow} key=${change.id} acts=${acts} change=${change} space=${where.space} now=${now} />`)}`;
}
var SAID = {
  reopen: () => "退回来了",
  new: ({ waits }) => waits.length > 0 ? `指给了 ${namesOf2(waits)}` : "指派了",
  state: ({ to }) => `状态改成“${to}”`,
  comment: () => "有一条新评论",
  note: () => "备注改了",
  made: () => "新建"
};
function ChangeRow({ acts, change, space, now }) {
  const { number, title, at, by, what } = change;
  return fe`
    <div class="item feishu-change" ...${pressed(() => acts.show({ space, number }, true))}>
      <span class="tiny muted feishu-when">${atTime(at, now).split(" ").at(-1)}</span>
      <div class="col grow"><div class="lines2">${shortNumber(number)} ${SAID[what](change)}（${by?.name ?? "自动规则"}）</div><div class="small muted cut" title=${title}>${title}</div></div>
    </div>`;
}
function Line({ title, label = title, about, on, isBusy, turn, whenOff, children }) {
  const [isChoosing, setChoosing] = G(false);
  const isOpen3 = on || turn === null && isChoosing;
  return fe`
    <div class="feishu-line">
      <div class="row feishu-named"><div class="grow"><div class="feishu-name">${title}</div><div class="small muted anywhere">${about}</div></div><${Toggle} on=${isOpen3} label=${label} isBusy=${isBusy} onChange=${turn ?? setChoosing} /></div>
      ${isOpen3 ? children : whenOff}
    </div>`;
}
var Field2 = ({ name, children }) => fe`<div class="feishu-field"><span class="small muted">${name}</span><div>${children}</div></div>`;
var placeId = ({ agent, sessionId }) => `${agent} ${sessionId}`;
var THEN = { tell: "只告诉我，先不动手", fix: "直接开始修，修完停下等我看" };
function MySession({ app, state, acts, where, sub }) {
  J(() => {
    void acts.readSessions();
  }, []);
  const { value: places, failure } = state.sessions;
  const { now } = app.state;
  const at = sub?.session ?? null;
  const isOn = Boolean(sub?.on);
  const isBusy = state.doing.includes(`sub ${sub?.id ?? "session"}`);
  const readers = places?.find((one) => at && placeId(one) === placeId(at))?.readers;
  const set = (edit) => acts.setSub(where, where.name, sub?.id ?? null, "session", edit);
  const optionOf2 = (place2) => ({
    id: placeId(place2),
    name: place2.title,
    mark: fe`<${AgentMark} agent=${{ kind: place2.agent, name: place2.agentName }} />`,
    more: [place2.agentName, place2.project, place2.computer, place2.usedAt !== void 0 && ago(place2.usedAt, now), place2.readers && `共享给了 ${place2.readers} 人`, place2.follows && place2.follows !== where.name && `也在听「${place2.follows}」`].filter(Boolean).join(" · ")
  });
  const pick = (id) => {
    const { follows: _2, ...session } = places.find((one) => placeId(one) === id);
    void set({ on: true, session });
  };
  return fe`
    <${Line} title="告诉我的一个会话" on=${isOn} isBusy=${isBusy} turn=${sub && ((on) => void set({ on }))}
      about=${isOn && !at ? "是在你的另一台电脑上选的，由那边的 Orca 送进去。" : "和我有关的单子有变化时，发进这个会话"}>
      <${Field2} name="会话"><${Picker} label="发进哪个会话" hint=${places || failure ? "选一个会话" : "正在看你有哪些会话……"} find="搜会话的标题、项目" none=${failure ? `没读到你的会话：${failure.text}` : "你还没有会话。在 Orca 里开一个，再回来选"} value=${at && placeId(at)} now=${at ? optionOf2(at) : void 0} disabled=${isBusy || !(places || failure)}
        groups=${[{ title: "", options: (places ?? []).map(optionOf2) }]} pick=${pick} /><//>
      ${isOn && fe`
        <${Field2} name="收到以后"><${Picker} label="收到以后做什么" value=${sub.mode} disabled=${isBusy} groups=${[{ title: "", options: Object.keys(THEN).map((id) => ({ id, name: THEN[id] })) }]} pick=${(mode) => void set({ mode })} /><//>
        ${sub.mode === "fix" && fe`<div class="small muted">指给我的、退回给我的才修，用你的额度。别的变化只告诉你。</div>`}
        ${readers !== 0 && places && at && fe`<div class="small warnfg">${readers ? `这个会话共享给了 ${readers} 个人` : "没查到这个会话共享给了谁"}。单子发进去，能看它的人也看得到单子的内容。</div>`}
        ${(sub.notIn ?? []).map((one) => fe`<${NotThere} key=${one.number} one=${one} isBusy=${state.doing.includes(`settle ${one.number}`)} settle=${(again) => acts.settle(sub.id, one.number, again)} />`)}`}
    <//>`;
}
var short = (title) => title.length > 14 ? `${title.slice(0, 14)}…` : title;
var NotThere = ({ one: { number, title, isUnsure: isUnsure2, why }, isBusy, settle }) => fe`
  <div class="note warn" role="status">${shortNumber(number)} ${short(title)}：${isUnsure2 ? "送到一半断了，不确定在不在会话里，去看一眼。" : `没送进去，过一会儿自己再试。${why}`}
    <div class="row gap12 mt4"><button class="link" disabled=${isBusy} onClick=${() => settle(true)}>${isUnsure2 ? "没有收到，再送一次" : "现在再送"}</button><button class="link" disabled=${isBusy} onClick=${() => settle(false)}>${isUnsure2 ? "收到了" : "不送了"}</button></div></div>`;
var groupOf = ({ chat, bot }, { groups }) => groups?.find((one) => one.chat === chat && (!bot || one.bot?.id === bot)) ?? groups?.find((one) => one.chat === chat);
var [ALONE, NOT_KNOWN] = ["alone", "它还认不出你。去“机器人”里点开它，用你自己的飞书扫一次"];
function MyBot({ app, state, acts, where, told, group: group3, sub }) {
  const [picked, setPicked] = G(null);
  const bots2 = told.bots ?? [];
  const at = sub?.chat ? groupOf(sub, told) : void 0;
  const botId = picked ?? sub?.bot ?? at?.bot?.id ?? null;
  const bot = bots2.find(({ id }) => id === botId);
  const isBusy = state.doing.includes(`sub ${sub?.id ?? "group"}`);
  const set = (edit) => acts.setSub(where, where.name, sub?.id ?? null, "group", edit);
  const pickBot = (id) => {
    setPicked(id);
    if (bots2.find((one) => one.id === id)?.isKnown) void set({ on: true, bot: id, chat: null }).then(() => setPicked(null));
  };
  const line = { title: "让机器人发到飞书", on: Boolean(sub?.on), isBusy, turn: sub && ((on) => void set({ on })) };
  if (bots2.length === 0 && !sub) return fe`<${Line} ...${line} about="私聊只发和我有关的，群里大家都看得到"><div class="small muted">你还没有机器人。<button class="link inline" onClick=${() => acts.showPage("feishu", "bots")}>去建一个</button>，在飞书里点一次确认就行。</div><//>`;
  const places = [
    { id: ALONE, name: "我的私聊", more: "只发关于我的", ...!bot?.isKnown && { why: NOT_KNOWN } },
    ...(told.groups ?? []).filter((one) => (one.bot?.id ?? botId) === botId).map((one) => ({ id: one.chat, name: `群「${one.name}」`, more: [one.chat === group3 && "这个迭代在飞书里绑的群", `${one.people ? `${one.people} 人` : "群里的人"}都看得到单号、标题和谁在处理，没有飞书项目权限的也看得到`].filter(Boolean).join(" · ") }))
  ];
  const to = sub && !picked ? sub.chat ?? ALONE : null;
  return fe`
    <${Line} ...${line} about=${sub?.chat ? sub.everyones ? "发到群里，这个迭代的变化都发。" : "发到群里，只发指给我的。" : "私聊只发和我有关的，群里大家都看得到"}>
      <${Field2} name="机器人"><${Picker} label="哪个机器人" hint="选一个机器人" value=${botId} disabled=${isBusy} pick=${pickBot} groups=${[{ title: "", options: bots2.map((one) => ({ id: one.id, name: one.name, ...!one.isKnown && { more: "认不出你，只能发到群里" } })) }]} /><//>
      <${Field2} name="发到"><${Picker} label="发到哪" hint=${bot ? "选一个地方" : "我的私聊"} value=${to} now=${to !== null && to !== ALONE ? { name: `群「${at?.name ?? "机器人不在的群"}」` } : void 0} disabled=${isBusy || !bot} groups=${[{ title: "", options: places }]}
          pick=${(id) => {
    setPicked(null);
    void set({ on: true, bot: bot.id, chat: id === ALONE ? null : id });
  }} /><//>
      ${sub && fe`<${HowItGoes} app=${app} state=${state} acts=${acts} sub=${sub} set=${set} look=${sub.chat ? () => acts.openLink(linkToChat(sub.chat)) : void 0} />`}
    <//>`;
}
function Hook({ app, state, acts, where, sub }) {
  const [sent, setSent] = G(null);
  if (!sub) return fe`<${Line} title="发到一个网址" about="webhook，飞书群的自定义机器人地址也行" on=${false} isBusy=${false} turn=${null}><${NewHook} app=${app} acts=${acts} where=${where} /><//>`;
  const set = (edit) => acts.setSub(where, where.name, sub.id, "webhook", edit);
  const look = async () => {
    if (sent) return setSent(null);
    const answer = await acts.ask("feishu.project.lastSent", { id: sub.id });
    setSent(answer.ok ? answer.value : { at: app.state.now, text: answer.text });
  };
  const copyKey = async () => {
    const answer = await acts.ask("feishu.project.signKey", { id: sub.id });
    if (answer.ok) acts.copied(copy(answer.value ?? ""), "密钥");
    else acts.tell("danger", answer.text);
  };
  const address = sub.isFeishu ? `飞书群的自定义机器人 ${sub.address?.split("/").at(-1) ?? ""}` : sub.address ?? "";
  return fe`
    <${Line} title="发到一个网址" label=${`一个网址：${address}`} about=${address} on=${sub.on} isBusy=${state.doing.includes(`sub ${sub.id}`)} turn=${(on) => void set({ on })}
      whenOff=${fe`<div class="small muted"><button class="link" disabled=${state.doing.includes(`sub ${sub.id}`)} onClick=${() => acts.removeSub(sub.id)}>删掉这个网址</button></div>`}>
      <${HowItGoes} app=${app} state=${state} acts=${acts} sub=${sub} set=${set} look=${look} />
      ${sent && fe`<div><pre class="code">${sent.text}</pre><div class="small muted mt4">不带备注和评论原话。${!sub.isFeishu && fe`每条带签名，对方用密钥能核对是我们发的。<button class="link" onClick=${copyKey}>复制密钥</button>`}</div></div>`}
    <//>`;
}
function HowItGoes({ app, state: { doing }, acts, sub, set, look }) {
  const [isOpen3, setOpen] = G(false);
  const { now } = app.state;
  const { id, failed, last } = sub;
  const isBusy = doing.includes(`sub ${id}`);
  const remove = fe`<button class="link" disabled=${isBusy} onClick=${() => acts.removeSub(id)}>删掉</button>`;
  const isAgain = doing.includes(`again ${id}`);
  return fe`
    ${failed && fe`<div class="note danger" role="alert">发不过去，从 ${atTime(failed.since, now)} 起：${failed.why}${failed.missed > 0 ? `。漏了 ${failed.missed} 件` : ""} <button class="link" disabled=${isAgain} onClick=${() => acts.sendAgain(id)}>${isAgain ? "正在发…" : "现在再发"}</button></div>`}
    <div class="row gap12 wrap small muted">
      ${!failed && (last ? fe`<span class="anywhere">${atTime(last.at, now)} ${last.count > 0 ? `说了 ${last.count} 件事` : "试过一条"}${last.isUnsure ? "，飞书没有回话，不知道到了没有，去群里看一眼" : ""}</span>${look && fe`<button class="link" onClick=${look}>看一眼</button>`}` : fe`<span>从现在起。</span><button class="link" disabled=${doing.includes(`try ${id}`)} onClick=${() => acts.trySub(id, "发过去了，去看一眼。")}>先发一条试试</button>`)}
      <span class="grow"></span>
      <button class="link" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${isOpen3 ? "收起" : "发哪些变化"}</button>${sub.kind === "webhook" && remove}
    </div>
    ${isOpen3 && fe`<${Which} sub=${sub} set=${set} isBusy=${isBusy} />`}`;
}
var WHAT = { new: "新指给谁", reopen: "重新打开", state: "状态变了", comment: "新评论", note: "备注改了", made: "新建的缺陷" };
function Which({ sub, set, isBusy }) {
  const flip = (what) => set({ what: sub.what.includes(what) ? sub.what.filter((one2) => one2 !== what) : [...sub.what, what] });
  const one = (name, key) => fe`<div class="row gap6"><span class="small grow">${name}</span><${Toggle} on=${sub[key]} label=${name} isBusy=${isBusy} onChange=${(on) => set({ [key]: on })} /></div>`;
  return fe`
    <div class="row gap6 wrap">${Object.keys(WHAT).map((what) => fe`<button key=${what} class=${`chip big ${sub.what.includes(what) ? "on" : ""}`} aria-pressed=${sub.what.includes(what)} disabled=${isBusy} onClick=${() => flip(what)}>${WHAT[what]}</button>`)}</div>
    ${(sub.kind === "webhook" || sub.chat) && one("所有人的单（关掉就只说指给我的）", "everyones")}
    ${(sub.kind === "group" || sub.isFeishu) && one("5 分钟里的合成一条", "merged")}`;
}

// src/view/feishu/project/defects.ts
var AGAIN = 2e4;
var readOf = ({ iteration, defects }) => defects.value?.iteration === iteration?.iteration ? defects.value : null;
function DefectsTools({ app, state, acts }) {
  const { iteration, iterations, view, isMaking } = state;
  if (!isSignedIn(state) || !iterations.value || !iteration) return null;
  const read = readOf(state);
  const clear = fe`<button class="btn sm ghost" onClick=${() => acts.setView({ who: "", state: "" })}>清除筛选</button>`;
  return fe`
    <${SearchTool} name="搜缺陷" hint="搜单号、标题或人" words=${view.find} onType=${(find) => acts.setView({ find })} />
    <${FilterTool} hint="筛选：处理人、状态" clear=${clear} choices=${[
    { title: "处理人", value: view.who || void 0, all: peopleIn(read), pick: (who = "") => acts.setView({ who }) },
    { title: "状态", value: view.state || void 0, all: [{ id: OPEN2, name: "没关的" }, ...statesIn(read)], pick: (state2 = "") => acts.setView({ state: state2 }) }
  ]} />
    <${Telling} app=${app} state=${state} acts=${acts} />
    <button class="btn pri" aria-expanded=${isMaking} onClick=${() => acts.setMaking(!isMaking)}>新建</button>`;
}
function DefectsHead({ app, state, acts }) {
  const { space, iteration, iterations, defects, work } = state;
  const all = iterations.value;
  if (!isSignedIn(state) || !all) return null;
  const read = readOf(state);
  const now = app.state.now;
  const at = iteration ? read?.at : all.at;
  return fe`
    <div class="row gap8 feishu-where">
      <${Picker} label="迭代" quiet=${iteration?.name ?? "选一个迭代"} find="搜迭代" none="这个空间里还没有迭代" value=${iteration?.iteration ?? null} groups=${iterationsIn(all, space)}
        pick=${(id) => acts.pickIteration(all.iterations.find((one) => one.id === id))}
        last=${{ name: `换一个空间…${spaceIn(all, space)}`, Fill: ({ back, close }) => fe`<${OtherSpace} state=${state} acts=${acts} all=${all} back=${back} close=${close} />` }} />
      <span class="small muted cut" title=${at ? `${ago(at, now)}看过飞书` : void 0}>${read && `${read.defects.filter(({ isDone }) => !isDone).length} 张没关`}${read && work.isCut && " · 没读到同事谁在修"}</span>
      <${WhenRead} read=${iteration ? defects : iterations} at=${at} now=${now} isQuiet />
    </div>`;
}
var spaceIn = ({ spaces }, space) => {
  const name = spaces.find(({ key }) => key === space)?.name;
  return name ? `（现在是 ${name}）` : "";
};
function OtherSpace({ state, acts, all, back, close }) {
  const [isMore, setMore] = G(false);
  if (isMore) return fe`<${ChooseSpaces} state=${state} acts=${acts} close=${close} />`;
  const take = (key) => {
    if (key !== state.space) acts.pickSpace(key);
    back();
  };
  return fe`
    ${all.spaces.map(({ key, name }) => fe`<button key=${key} class="pick-one" aria-pressed=${key === state.space} onClick=${() => take(key)}><span class="pick-tick">${key === state.space && fe`<${Check} />`}</span><span class="grow anywhere">${name}</span></button>`)}
    <div class="line"></div><button class="pick-one pick-last" onClick=${() => setMore(true)}>看别的空间…</button>`;
}
function iterationsIn({ iterations }, space) {
  const here = iterations.filter((one) => one.space === space);
  const without2 = (total) => total === null ? "没有没关的" : total === 0 ? "还没有缺陷" : "都关了";
  const optionOf2 = ({ id, name, open, mine, total, isDone }) => ({ id, name, more: open > 0 ? `${open} 张没关${mine > 0 ? ` · ${mine} 张等你` : ""}` : isDone ? void 0 : without2(total) });
  const [running, over] = [here.filter(({ isDone }) => !isDone), here.filter(({ isDone }) => isDone)];
  return [{ title: "进行中", options: running.map(optionOf2) }, { title: "已结束", options: over.map(optionOf2) }].filter(({ options }) => options.length > 0);
}
function peopleIn(all) {
  if (!all) return [];
  const keys = [...new Set(all.defects.flatMap(handlersOf))];
  return [{ id: all.me.key, name: `${all.me.name}（我）` }, ...keys.filter((key) => key !== all.me.key).map((key) => ({ id: key, name: all.people[key] ?? key })).toSorted((one, other) => one.name.localeCompare(other.name, "zh"))];
}
var statesIn = (all) => all ? all.states.filter((state) => all.defects.some((one) => one.state === state)).map((state) => ({ id: state, name: state })) : [];
function DefectList({ app, state, acts, needs }) {
  const { iteration, iterations, defects, isMaking } = state;
  K(() => {
    if (!iteration) return;
    let isAsking2 = false;
    const again = setInterval(() => {
      if (isAsking2 || document.visibilityState !== "visible" || document.documentElement.clientWidth === 0) return;
      isAsking2 = true;
      void Promise.all([acts.readDefects(true), acts.readOpen()]).finally(() => {
        isAsking2 = false;
      });
    }, AGAIN);
    return () => clearInterval(again);
  }, [iteration?.iteration]);
  if (!iteration) return fe`<${ReadHere} state=${state} acts=${acts} read=${iterations} what="迭代" retry=${() => acts.readIterations(true)}>${(all) => fe`<${NoIteration} state=${state} acts=${acts} all=${all} />`}<//>`;
  const read = defects.value && defects.value.iteration !== iteration.iteration ? { ...defects, value: null } : defects;
  return fe`
    <${NotAllSpaces} all=${iterations.value} />
    ${isMaking && fe`<${Making} key=${iteration.iteration} state=${state} acts=${acts} needs=${needs} where=${iteration} />`}
    <${ReadHere} state=${state} acts=${acts} read=${read} what="缺陷" retry=${() => acts.readDefects(true)}>${(all) => fe`<${Shown} app=${app} state=${state} acts=${acts} all=${all} />`}<//>`;
}
function Making({ state, acts, needs, where: { space, iteration } }) {
  const ref = { space, number: `new ${iteration}` };
  const [isRead, setRead] = G(false);
  K(() => {
    void acts.readUnsent(ref).then(() => setRead(true));
    return acts.keepNow;
  }, []);
  if (!isRead) return null;
  const { text: title, addition: note2 } = unsentOn(state, ref.number);
  const onType = (key, words) => (key === "title" ? acts.type : acts.typeAddition)(ref, words);
  const onMade = (made) => {
    onType("title", "");
    onType("note", "");
    acts.setMaking(false);
    acts.show(made);
    void acts.readDefects(true);
  };
  return fe`<${NewDefect} needs=${needs} what=${{ space, iteration, ...title && { title }, ...note2 && { note: note2 } }} onClose=${() => acts.setMaking(false)} onMade=${onMade} onType=${onType} />`;
}
var NotAllSpaces = ({ all }) => (all?.failed ?? []).map(({ space, why }) => fe`<${Hint} key=${space.key} tone="warn">没读到「${space.name}」：${why}。<//>`);
function NoIteration({ state, acts, all }) {
  if (all.spaces.length === 0) return fe`<${Nothing} title="先选一个空间">飞书项目里你去过的空间，没有找到带迭代和缺陷的。<div class="card mt12"><${ChooseSpaces} state=${state} acts=${acts} /></div><//>`;
  return fe`<${NotAllSpaces} all=${all} /><${Nothing} title="还没有迭代">在飞书项目里建一个，过一分钟回到这里就有了。<//>`;
}
var CLOSED = "已关闭";
function byTurn({ me }, those) {
  const turnOf = (one) => {
    const handlers = handlersOf(one);
    return one.isDone ? CLOSED : handlers.includes(me.key) ? "等你处理" : handlers.length > 0 ? "别人在处理" : "还没指给谁";
  };
  const turns = Map.groupBy(those, turnOf);
  return ["等你处理", "别人在处理", "还没指给谁", CLOSED].flatMap((name) => turns.has(name) ? [{ name, those: turns.get(name) }] : []);
}
function Shown({ app, state, acts, all }) {
  const { view } = state;
  const [folded, setFolded] = G({});
  const those = defectsIn(all, view);
  if (those.length === 0) return fe`<${None} state=${state} acts=${acts} all=${all} />`;
  const isFolded2 = (name) => folded[name] ?? (name === CLOSED && view.find === "" && view.state === "" && those.some(({ isDone }) => !isDone));
  let room = view.shown;
  let left2 = 0;
  const drawn3 = byTurn(all, those).flatMap(({ name, those: here }) => {
    const shown3 = isFolded2(name) ? [] : here.slice(0, room);
    room -= shown3.length;
    if (!isFolded2(name)) left2 += here.length - shown3.length;
    return [
      fe`<${Group2} key=${name} title=${name} count=${here.length} isFolded=${isFolded2(name)} onToggle=${() => setFolded({ ...folded, [name]: !isFolded2(name) })} />`,
      ...shown3.map((one) => fe`<${DefectRow} key=${one.number} app=${app} acts=${acts} all=${all} one=${one} at=${atWorkOn(state.work.those, one.number)} />`)
    ];
  });
  return fe`
    <div>${drawn3}</div>
    ${left2 > 0 && fe`<button class="u-further" onClick=${acts.showMore}>再看 ${Math.min(left2, 60)} 张</button>`}
    ${all.more && fe`<div class="tiny muted mt12 inset">这个迭代的单子太多，只列了最近改动的 ${all.defects.length} 张，其余的到飞书里看。</div>`}`;
}
function None({ state: { view }, acts, all: { defects, more, space } }) {
  if (defects.length === 0) return fe`<${Nothing} title="这个迭代还没有缺陷" act=${fe`<button class="btn sm" onClick=${() => acts.setMaking(true)}>新建缺陷</button>`}>测出问题，就在这里提一张，写进飞书。<//>`;
  const clear = fe`<button class="btn sm" onClick=${() => acts.setView({ find: "", who: "", state: "" })}>清除筛选</button>`;
  const number = /^#?\s*(\d{7,20})$/.exec(view.find.trim())?.[1];
  return fe`
    <${Nothing} title=${view.find ? `没有找到“${view.find}”` : "没有符合条件的缺陷"} act=${fe`${number && fe`<button class="btn sm" onClick=${() => acts.show({ space, number })}>打开 ${number}</button>`}${clear}`}>
      ${view.find && more && `单子太多，只在最近改动的 ${defects.length} 张里找过。更早的到飞书里找${number ? "，或者按单号打开" : "，或者写完整的单号"}。`}<//>`;
}
function DefectRow({ app, acts, all, one, at }) {
  const { number, title, state, isDone, priority, severity, updatedAt, link } = one;
  const ref = { space: all.space, number };
  const handlers = handlersOf(one);
  const [first2, ...others] = handlers;
  const nameOf6 = (key) => key === all.me.key ? "我" : all.people[key] ?? key;
  const top = app.state.beside.at(-1);
  const items = () => [...linkItems(acts, link), { label: "复制单号", act: () => acts.copied(copy(number), `单号 ${number}`) }];
  return fe`
    <${Row} id=${`feishu defect ${idOf(ref)}`} title=${title} isFaint=${isDone} isOn=${top?.kind === "defect" && top.id === idOf(ref)} open=${() => acts.show(ref)} items=${items}
      sub=${fe`<span class="feishu-cells"><${State} name=${state} isDone=${isDone} /><${Priority} name=${priority || severity} />
        <span class="feishu-who">${first2 && fe`<${Avatar} id=${first2} name=${all.people[first2] ?? first2} size=${16} /><span class="cut">${nameOf6(first2)}${others.length > 0 && ` 等 ${handlers.length} 人`}</span>`}</span>
        <span class="feishu-no" title=${`${number} · ${inFull(updatedAt)}`}>${shortNumber(number)}</span></span>`}
      below=${at?.state === "working" && fe`<${Working} at=${at} />`} />`;
}
var Working = ({ at }) => fe`<span class="row gap4 muted"><${Spin} /><span class="cut">${whoIsAt(at)}</span></span>`;

// src/view/feishu/project.ts
var project = {
  initial,
  createActs: createProjectActs,
  read({ state, acts }, where, isAsked) {
    if (where === "account") return acts.readAccount(true);
    return Promise.all([acts.showSeen(), acts.readAccount(), acts.readIterations(isAsked), acts.readDefects(isAsked), isAsked && acts.readOpen(), state.told && acts.readTold(state.told), state.sessions.value && acts.readSessions(true)]);
  },
  readTodo: ({ acts }) => acts.readAccount(),
  hear: ({ acts }, change) => acts.hear(change.about),
  needsLogin: ({ state }) => ["none", "out", "over"].includes(state.account.value?.is ?? ""),
  Tools: ({ app, own: { state, acts } }) => fe`<${DefectsTools} app=${app} state=${state} acts=${acts} />`,
  Head: ({ app, own: { state, acts } }) => fe`<${DefectsHead} app=${app} state=${state} acts=${acts} />`,
  List({ app, own: { state, acts } }) {
    if (!isSignedIn(state)) return fe`<${SignInHere} app=${app} project=${{ state, acts }} />`;
    const { iteration, defects, iterations } = state;
    return fe`
      <${NotReadLine} state=${state} acts=${acts} now=${app.state.now} since=${(iteration ? defects : iterations).value?.at} />
      <${DefectList} app=${app} state=${state} acts=${acts} needs=${acts} />`;
  },
  kinds: ["defect", "iteration"],
  Beside: ({ app, own: { state, acts }, beside: beside2 }) => fe`<${beside2.kind === "iteration" ? IterationBeside : DefectBeside} key=${beside2.id} app=${app} state=${state} acts=${acts} id=${beside2.id} />`
};

// src/view/feishu/index.ts
var initial3 = { project: project.initial, bots: bots.initial };
var bound = (part, own) => ({
  needsLogin: () => part.needsLogin?.(own) ?? false,
  read: (where, isAsked) => part.read?.(own, where, isAsked),
  readTodo: () => part.readTodo?.(own),
  hear: (change) => part.hear?.(own, change),
  rows: (app) => part.rows?.(own, app) ?? [],
  opens: (kind) => part.kinds?.includes(kind) ?? false,
  draw(what, app, more = {}) {
    const Part2 = part[what];
    return Part2 ? fe`<${Part2} app=${app} own=${own} ...${more} />` : null;
  }
});
var ownOf2 = ({ state, acts }) => ({ project: { state: state.project, acts: acts.project }, bots: { state: state.bots, acts: acts.bots } });
var partsOf3 = (own) => [
  ...own.state.bots.all.value && !own.state.bots.all.value.chats ? [] : [{ half: "messages", name: "消息", ...bound(messages, ownOf2(own).bots) }],
  { half: "iterations", name: "项目", ...bound(project, ownOf2(own).project) },
  { half: "bots", name: "机器人", ...bound(bots, ownOf2(own).bots) }
];
var partOn = (own, half) => partsOf3(own).find((part) => part.half === half);
var feishu = definePage({
  id: "feishu",
  name: "飞书",
  block: "feishu",
  label: "飞书的哪一块",
  isAcross: true,
  halfOf: (kind) => messages.kinds.includes(kind) ? "messages" : bots.kinds.includes(kind) ? "bots" : "iterations",
  halves: (own) => partsOf3(own).map(({ half, name }) => ({ id: half, name })),
  initial: initial3,
  createActs: (needs) => ({ project: project.createActs(needsOf(needs, "project")), bots: bots.createActs(needsOf(needs, "bots")) }),
  read: (own, half, isAsked) => partOn(own, half)?.read("list", isAsked),
  settings: {
    name: "飞书账号",
    half: "account",
    needsLook: (own) => partsOf3(own).some((part) => part.needsLogin()),
    read: (own) => Promise.all(partsOf3(own).filter((one) => one.half !== "messages").map((one) => one.read("account", false))),
    Section: ({ app, own }) => fe`<${AccountPage} app=${app} ...${ownOf2(own)} />`
  },
  readTodo: (own) => Promise.all(partsOf3(own).map((part) => part.readTodo())),
  hear: (own, change) => partsOf3(own).forEach((part) => part.hear(change)),
  rows: (own, app) => partsOf3(own).flatMap((part) => part.rows(app)),
  first({ state: { project: { account } } }, app) {
    const { is } = account.value ?? {};
    if (!is || is === "unreachable") return null;
    return { id: "feishu", title: "连上飞书", about: "看分给你的缺陷，改状态、写评论，不用切到浏览器。", name: "去登录", act: () => app.acts.showPage("feishu", "account"), isDone: is === "in" };
  },
  Tools: ({ app, own, half }) => partOn(own, half)?.draw("Tools", app),
  Head: ({ app, own, half }) => partOn(own, half)?.draw("Head", app),
  Body: ({ app, own, half }) => partOn(own, half)?.draw("List", app),
  Beside: ({ app, own, beside: beside2 }) => partsOf3(own).find((part) => part.opens(beside2.kind))?.draw("Beside", app, { beside: beside2 }),
  Dialog: ({ app, own, kind, about }) => kind === "leave" ? fe`<${LeaveDialog} app=${app} ...${ownOf2(own)} />` : partsOf3(own).find((part) => part.opens(kind))?.draw("Dialog", app, { kind, about })
});

// src/view/knowledge/both-changed.ts
var textsIn = ({ when, do: act, good }) => ({ when, do: act, good });
function typedSince({ fields }, saved, now) {
  const names = Object.keys(fields);
  if (names.every((name) => fields[name] === saved[name])) return null;
  const as = (name) => (now[name] === saved[name].trim() ? now : saved)[name];
  return withTheirs({ fields, was: { when: as("when"), do: as("do"), good: as("good") } }, now);
}
function withTheirs({ fields, was }, now) {
  const [joined2, theirs] = [{ ...fields }, {}];
  for (const name of Object.keys(fields)) {
    if (now[name] === fields[name] || was && now[name] === was[name]) continue;
    if (was && fields[name].trim() === was[name]) joined2[name] = now[name];
    else theirs[name] = now[name];
  }
  return { fields: joined2, was: textsIn(now), theirs };
}

// src/view/knowledge/words.ts
var shorten = (text, most) => text.length > most ? `${text.slice(0, most).replace(/[\ud800-\udbff]$/, "")}…` : text;
var nameOfRepository = (repository) => repository === "" ? "所有仓库" : repository.split("/").at(-1);
var madeBy2 = ({ kind, name }) => ({ claude: "Anthropic", codex: "OpenAI" })[kind] ?? name;
var TEXTS = { when: "什么时候", do: "照这个做", good: "怎样算成了" };
var NAMES3 = Object.keys(TEXTS);
var DEEDS = {
  new: { name: "要新加的", short: "新加", does: "新增", unit: "条" },
  change: { name: "要改几个字", short: "改字", does: "改", unit: "条" },
  merge: { name: "几条并成一条", short: "合并", does: "合并", unit: "处" },
  out: { name: "建议撤下", short: "撤下", does: "撤下", unit: "条" }
};
var countWords = (all) => Object.keys(DEEDS).flatMap((what) => {
  const count = all.filter((one) => one.what === what).length;
  return count > 0 ? [`${DEEDS[what].does} ${count} ${DEEDS[what].unit}`] : [];
}).join("，");
var isWhole = (texts) => NAMES3.every((name) => texts[name].trim() !== "");
function changeWords(now, before) {
  if (now.state === "no") return "撤下";
  if (!before) return "第一版";
  if (before.state === "no") return "又放上了";
  const changed = NAMES3.filter((name) => now[name] !== before[name]).map((name) => `“${TEXTS[name]}”`);
  return changed.length > 0 ? `改了${changed.join("、")}` : "字没有改";
}
var groupOf2 = ({ groups }, id) => groups.find(({ ids }) => ids.includes(id))?.name ?? "";
var FIRST_TIME = "每个人第一次要自己在“技能”里点一下“安装”，以后自动换新版。";
function doneWords(deed, { count = 0, version = 0 }, wasOut = false) {
  switch (deed.do) {
    case "edit":
      return "改好了，装了“团队知识”的 AI 下次就用新的";
    case "withdraw":
      return "撤下了，查不到它了";
    case "back":
      return "退回去了，装了“团队知识”的 AI 下次就用这一版";
    case "publish": {
      const published = count > 0 ? `已发布 ${count} 处` : "已发布";
      if (version === 1) return `${published}，技能“团队知识”有了第 1 版。${FIRST_TIME}`;
      return `${published}${version > 0 ? `，技能“团队知识”换成第 ${version} 版` : ""}。装了“团队知识”的 AI 下次就用新的`;
    }
    case "putRight":
      return "改好了，发布的时候一起";
    case "leave":
      return wasOut ? "留着，照旧用" : "不要了";
    case "leaveAll":
      return "都不要了，还用现在这一版";
    case "goBack":
      return deed.version === 0 ? "回到还没有知识的时候了" : `回到第 ${deed.version} 版了，从现在起查到的是它`;
    case "undo":
      return "撤销了";
    case "saveStandard":
      return "保存了，下一次整理就照它";
    case "standardBack":
      return "退回去了，下一次整理就照它";
    case "start":
      return "开始了，整理好会在“要看的”里";
    case "halt":
      return "停下了。已经写好的在“要看的”里";
    case "read":
    case "night":
      return "";
  }
}
var inThousands = (tokens) => tokens >= 1e4 ? `${Math.round(tokens / 1e4)} 万` : `${Math.max(1, Math.round(tokens / 1e3))} 千`;
function spentWords(spent, isPlan = false) {
  if (!spent || spent.input + spent.output + spent.dollars === 0) return "";
  if (spent.yuan) return spent.yuan < 0.01 ? "不到 ¥0.01" : `¥${spent.yuan.toFixed(2)}`;
  return spent.dollars > 0 && !isPlan ? `$${spent.dollars.toFixed(2)}` : `${inThousands(spent.input + spent.output)} token`;
}
var amountWords = (amount, unit) => unit === "tokens" ? `${Math.round(amount * 10) / 10} 百万 token` : `${unit === "dollars" ? "$" : "¥"}${Number(amount.toFixed(2))}`;
var UNITS = { dollars: { name: "美元", gone: "花了" }, yuan: { name: "元", gone: "花了" }, tokens: { name: "百万 token", gone: "用了" } };
var nightOf = (at, now) => dayOf(at, now) === "今天" && new Date(at).getHours() < 9 ? "昨晚" : `${atTime(at, now)} `;
function goingWords({ state, step, progress }) {
  if (state === "waiting") return "排着，马上开始";
  const read = progress && progress.read + progress.unread < progress.all ? `一共 ${progress.all} 个会话，读完 ${progress.read} 个${progress.unread > 0 ? `，没读成 ${progress.unread} 个` : ""}。` : "";
  return `正在整理：${read}${step || "准备材料"}`;
}
function whyNoNight({ isOn, agent, month, monthly }) {
  if (!agent || agent.state === "untried") return "还没有给团队服务器接上整理用的 AI，晚上不会整理。";
  if (agent.state === "failed") return `接在团队服务器上的 ${agent.name} 用不了了，晚上不会整理。`;
  if (!isOn) return "每晚整理停着。";
  return month.isOver ? `这个月${UNITS[agent.unit].gone} ${amountWords(month.spent, agent.unit)}，上限是 ${amountWords(monthly[agent.unit], agent.unit)}，剩下的不够再整理一次。下个月 1 日接着来。` : "";
}

// src/view/knowledge/doing.ts
var [LAST_FOR, UNDO_FOR] = [12e3, 10 * 6e4];
function createDoing({ get, set, ask, clock }, { readPage, readBeside }) {
  const without2 = (failed, name) => Object.fromEntries(Object.entries(failed).filter(([one]) => one !== name));
  async function act(name, asked3) {
    if (get().doing.includes(name)) return null;
    set(({ doing, failed }) => ({ doing: [...doing, name], failed: without2(failed, name) }));
    const answer = await asked3();
    set(({ doing, failed }) => ({ doing: doing.filter((one) => one !== name), failed: answer.ok ? failed : { ...failed, [name]: answer } }));
    return answer.ok ? { value: answer.value } : null;
  }
  function say(half, text, undo) {
    if (!text) return;
    const [lasts, last] = [undo ? UNDO_FOR : LAST_FOR, { half, text, undo, until: clock.now() + (undo ? UNDO_FOR : LAST_FOR) }];
    set({ last });
    clock.later(lasts, () => set(({ last: now }) => now === last ? { last: null } : {}));
  }
  const notAsSeen = (deed) => notSo(() => {
    const { value, isLast } = get().page;
    const id = "id" in deed ? deed.id : null;
    return { isLast, what: [value?.entries.find((one) => one.id === id), value?.proposals.find((one) => one.id === id)] };
  }, readPage);
  async function carryOut(half, name, deed, wasOut = false) {
    const done = await act(name, async () => await notAsSeen(deed) ?? ask("knowledge.do", deed));
    if (!done) return null;
    say(half, doneWords(deed, done.value, wasOut), done.value.undo ?? null);
    await readPage();
    readBeside();
    return done.value;
  }
  return { act, carryOut, without: without2 };
}

// src/view/knowledge/handings.ts
var toUse = ({ id, when, do: act, repository }) => ({
  about: `entry ${id}`,
  title: shorten(when, 40),
  words: `${when}。照团队的做法来。`,
  along: [{ kind: "knowledge", id: String(id), name: `知识：${shorten(when, 14)}`, about: `${when} → ${act}` }],
  into: "last",
  ...repository && { project: repository }
});

// src/view/knowledge/publishing.ts
var isTicked = ({ ticked }, { id, isOutdated, lacks, seal }) => lacks.length === 0 && (ticked[id]?.seal === seal ? ticked[id].isOn : !isOutdated);
var tickedIn = (state, { proposals }) => proposals.filter((one) => isTicked(state, one));
var sealsOf = (all) => Object.fromEntries(all.map(({ id, seal }) => [id, seal]));
function outcomeOf(state, page2) {
  const ticked = tickedIn(state, page2);
  const { value } = state.coming;
  const isOfThese = value !== null && value.ids.length === ticked.length && ticked.every(({ id }) => value.ids.includes(id));
  return { ticked, coming: isOfThese ? value : null };
}
function createPublishing({ get, set }, { readPage, readComing, readVersions }, { carryOut }) {
  async function decide(deed) {
    await (await carryOut("todo", "all", deed) ? readVersions() : readPage());
  }
  return {
    tick({ id, seal }, isOn) {
      set(({ ticked }) => ({ ticked: { ...ticked, [id]: { isOn, seal } } }));
      void readComing();
    },
    async publishFound() {
      const { value } = get().page;
      const coming = value && outcomeOf(get(), value).coming;
      if (coming) await decide({ do: "publish", seen: sealsOf(tickedIn(get(), value)), skill: coming.seal });
    },
    async leaveAll() {
      const { value } = get().page;
      if (value) await decide({ do: "leaveAll", seen: sealsOf(value.proposals), draft: value.skill?.draft ?? "" });
    }
  };
}

// src/view/knowledge/reading.ts
function createReading(needs) {
  const { get, set, ask, askWithLast, clock } = needs;
  const isInSight = () => needs.isShown();
  const newest = /* @__PURE__ */ new Map();
  async function read(name, asked3, join = (value) => value) {
    const mine = (newest.get(name) ?? 0) + 1;
    newest.set(name, mine);
    set((now) => ({ [name]: { ...now[name], reading: true } }));
    const show = (last) => {
      if (mine === newest.get(name)) set((now) => ({ [name]: { ...now[name], ...withLast(now[name], last) } }));
    };
    const answer = await asked3(show);
    if (mine !== newest.get(name)) return;
    set((now) => ({ [name]: { ...now[name], reading: false, ...answer.ok ? { value: join(answer.value), failure: null, isLast: void 0 } : { failure: answer } } }));
  }
  async function readPage() {
    await read("page", (show) => askWithLast("knowledge.page", void 0, show));
    await readComing();
  }
  async function readComing() {
    const { value } = get().page;
    if (!value || !isAdmin2() || !isInSight() || !value.skill?.draft && value.proposals.length === 0) return;
    await read("coming", () => ask("knowledge.coming", { ids: tickedIn(get(), value).map(({ id }) => id) }));
  }
  const readStandard = () => read("standard", (show) => askWithLast("knowledge.standard", void 0, show));
  const readReading = () => read("reading", (show) => askWithLast("knowledge.reading", void 0, show));
  const readAgent = async () => {
    if (isAdmin2()) await read("agent", (show) => askWithLast("knowledge.agent", void 0, show), (now) => withPrograms(now, get().agent.value));
  };
  const withPrograms = (now, before) => ({
    ...now,
    kinds: now.kinds.map((one) => {
      const program = one.isLooking && !one.program ? before?.kinds.find(({ kind }) => kind === one.kind)?.program : null;
      return program ? { ...one, isLooking: false, program } : one;
    })
  });
  const isAdmin2 = () => Boolean(needs.panel().status.value?.me?.isAdmin);
  const readVersions = () => read("versions", (show) => askWithLast("knowledge.versions", { before: 0 }, show));
  async function readOlderVersions() {
    const { value } = get().versions;
    if (value?.hasMore) await read("versions", () => ask("knowledge.versions", { before: value.versions.at(-1).id }), ({ versions, hasMore }) => ({ versions: [...value.versions, ...versions], hasMore }));
  }
  async function readHistory(repository) {
    if (get().history.repository !== repository) set({ history: { ...unread2(), repository } });
    await read("history", (show) => askWithLast("knowledge.standardHistory", { repository, before: 0 }, show));
  }
  async function readOlderHistory() {
    const { value, repository } = get().history;
    if (value?.hasMore) await read("history", () => ask("knowledge.standardHistory", { repository, before: value.changes.at(-1).id }), ({ changes, hasMore }) => ({ changes: [...value.changes, ...changes], hasMore }));
  }
  async function readEntry(id) {
    set(({ entry }) => ({ entry: { ...entry.id === id ? entry : unread2(), id, reading: true } }));
    const answer = await askWithLast("knowledge.entry", { id }, (last) => set(({ entry }) => entry.id === id ? { entry: { ...withLast(entry, last), id } } : {}));
    if (get().entry.id !== id) return;
    set(({ entry }) => ({ entry: { id, ...answer.ok ? { value: answer.value, reading: false, failure: null } : { value: entry.value, reading: false, failure: answer } } }));
  }
  function readBeside() {
    const open = needs.panel().beside.filter(({ page: page2 }) => page2 === "knowledge");
    const [entry, standard] = ["entry", "standard"].map((kind) => open.findLast((one) => one.kind === kind));
    if (entry) void readEntry(Number(entry.id));
    if (standard) void readHistory(standard.id);
  }
  const readShown = (half) => {
    readBeside();
    return Promise.all([readPage(), ...half === "todo" ? [readVersions()] : half === "night" ? [readReading(), readAgent(), readStandard()] : []]);
  };
  const again = paced(clock, LIST_EVERY, () => {
    void readPage();
    if (!isInSight()) return;
    readBeside();
    if (get().versions.value) void readVersions();
  });
  function hear({ about }) {
    if (about === "reading") return void readReading();
    if (about === "ai") void readAgent();
    if (about === "step" && !isInSight()) return;
    if (about === "standard" && get().standard.value) void readStandard();
    again();
  }
  return { readPage, readComing, readShown, readBeside, readStandard, readVersions, readOlderVersions, readHistory, readOlderHistory, readReading, readAgent, readEntry, hear, isAdmin: isAdmin2 };
}

// src/view/knowledge/standard-acts.ts
var sectionKey = ({ repository, section }) => `standard ${section ?? ""} ${repository}`;
var textIn = ({ standard, additions }, { repository, section }) => section ? standard[section] : additions.find((one) => one.repository === repository)?.text ?? "";
var isTheirs = ({ was, ours }, now) => now !== was && now !== ours;
function createStandardActs({ get, set }, { readStandard, readHistory }, { carryOut, without: without2 }) {
  const nowIn = (one) => {
    const { value } = get().standard;
    return value ? textIn(value, one) : "";
  };
  const dropWriting = (one) => set(({ writing, failed }) => ({ writing: Object.fromEntries(Object.entries(writing).filter(([key]) => key !== sectionKey(one))), failed: without2(failed, sectionKey(one)) }));
  const change = (one, what) => set(({ writing }) => {
    const open = writing[sectionKey(one)];
    return open ? { writing: { ...writing, [sectionKey(one)]: { ...open, ...what } } } : {};
  });
  const readAgain = ({ repository }) => Promise.all([readStandard(), readHistory(repository)]);
  return {
    beginWriting: (one) => set(({ writing }) => ({ writing: { ...writing, [sectionKey(one)]: { text: nowIn(one), was: nowIn(one) } } })),
    typeWriting: (one, text) => change(one, { text }),
    dropWriting,
    async saveWriting(one) {
      const written2 = get().writing[sectionKey(one)];
      if (!written2) return;
      const [text, was] = [written2.text.trim(), written2.was];
      change(one, { ours: text });
      const isSaved = await carryOut("standard", sectionKey(one), { do: "saveStandard", ...one, text, was }) !== null;
      if (isSaved && get().writing[sectionKey(one)]?.text === written2.text) dropWriting(one);
      else if (isSaved) change(one, { was: text, ours: was });
      await readAgain(one);
      change(one, { ours: void 0 });
    },
    /** What somebody else has written there meanwhile was seen; what is written here takes its place. */
    overTheirs(one) {
      change(one, { was: nowIn(one) });
      set(({ failed }) => ({ failed: without2(failed, sectionKey(one)) }));
    },
    standardBack: (repository, id) => carryOut("standard", `standard back ${id}`, { do: "standardBack", repository, id }).then(() => readAgain({ repository }))
  };
}

// src/view/knowledge/acts.ts
var NOTHING_YET = { when: "", do: "", good: "" };
var beside = (kind, id) => ({ page: "knowledge", kind, id });
var besideEntry = (id) => beside("entry", String(id));
var besideStandard = (repository) => beside("standard", repository);
var besideProposal = (id) => beside("proposal", String(id));
var [besidePast, besideMine] = [beside("past", ""), beside("mine", "")];
function createKnowledgeActs(needs) {
  const { get, set, ask, around: around2 } = needs;
  const reading = createReading(needs);
  const { readPage, readReading, readAgent, readEntry, readHistory, readStandard } = reading;
  const doing = createDoing(needs, reading);
  const { act, carryOut, without: without2 } = doing;
  function nowOf2(key) {
    const [what, id] = [key.split(" ")[0], Number(key.split(" ")[1])];
    const { entries = [], proposals = [] } = get().page.value ?? {};
    const [entry, found2] = what === "entry" ? [entries.find((one) => one.id === id), void 0] : [void 0, proposals.find((one) => one.id === id)];
    return entry ? { texts: textsIn(entry), rev: entry.rev, seal: "" } : found2 ? { texts: textsIn({ ...NOTHING_YET, ...found2 }), rev: 0, seal: found2.seal } : null;
  }
  async function saveEdit() {
    const { editing } = get();
    if (!editing || !isWhole(editing.fields)) return;
    const { key, fields, rev, seal } = editing;
    const id = Number(key.split(" ")[1]);
    if (await carryOut(seal ? "todo" : "all", key, seal ? { do: "putRight", id, fields, seal } : { do: "edit", id, fields, rev })) return settle(key, fields);
    if (get().failed[key]?.kind !== "refused") return;
    await readPage();
    const now = nowOf2(key);
    if (now) set(({ editing: open }) => ({ editing: open?.key === key ? { ...open, ...withTheirs(open, now.texts), rev: now.rev, seal: now.seal } : open }));
  }
  function settle(key, saved) {
    const now = nowOf2(key);
    set(({ editing: open }) => {
      const typed = open?.key === key && now ? typedSince(open, saved, now.texts) : null;
      return open?.key !== key ? {} : { editing: typed && now ? { ...open, ...typed, rev: now.rev, seal: now.seal } : null };
    });
  }
  async function undo() {
    const { last } = get();
    if (!last?.undo) return;
    set({ last: null });
    await carryOut(last.half, "undo", { do: "undo", undo: last.undo });
  }
  async function connect(deed) {
    const done = await act("agent", () => ask("knowledge.connect", deed));
    await Promise.all([readAgent(), readPage()]);
    return done !== null;
  }
  async function keepMost() {
    const { most, page: page2 } = get();
    if (most === null) return;
    const change = { [{ dollars: "monthlyDollars", yuan: "monthlyYuan", tokens: "monthlyTokens" }[page2.value?.night.agent?.unit ?? "dollars"]]: Number(most) };
    if (await carryOut("night", "most", { do: "night", change })) set(({ timesKept }) => ({ most: null, timesKept: timesKept + 1 }));
  }
  return {
    ...reading,
    connect,
    /** For 待办: a little that stands for all of it. */
    readTodo: () => readPage(),
    openProposal: (id) => around2.openBeside(besideProposal(id)),
    openPast() {
      around2.openBeside(besidePast);
      void reading.readVersions();
    },
    openMine() {
      around2.openBeside(besideMine);
      void readReading();
    },
    openEntry(id, deeper = false) {
      around2.openBeside(besideEntry(id), deeper);
      void readEntry(id);
    },
    openStandard(repository) {
      around2.openBeside(besideStandard(repository));
      void Promise.all([readStandard(), readHistory(repository)]);
    },
    openSession: (sessionId) => around2.openSession(sessionId),
    showPage: (half) => around2.showPage("knowledge", half),
    find: (find) => set({ find }),
    beginEdit(key) {
      const now = nowOf2(key);
      if (now) set(({ failed }) => ({ editing: { key, fields: now.texts, was: now.texts, rev: now.rev, seal: now.seal }, failed: without2(failed, key) }));
    },
    /** Whatever is typed or taken for a field, this person has seen by then what somebody else has written there. */
    typeEdit: (change) => set(({ editing }) => {
      if (!editing) return {};
      const theirs = Object.fromEntries(Object.entries(editing.theirs ?? {}).filter(([name]) => !(name in change)));
      return { editing: { ...editing, fields: { ...editing.fields, ...change }, theirs } };
    }),
    dropEdit: () => set({ editing: null }),
    saveEdit,
    ...createPublishing(needs, reading, doing),
    ...createStandardActs(needs, reading, doing),
    /** It is gone from the list with that, and nothing is left to be read beside it. */
    async leave({ id, what }) {
      if (await carryOut("todo", `proposal ${id}`, { do: "leave", id }, what === "out")) around2.closeBeside();
    },
    withdraw: ({ id }) => carryOut("all", `entry ${id}`, { do: "withdraw", id }),
    /** This one alone; `to` is the `id` of one of its changes. */
    entryBack: ({ id, rev }, to) => carryOut("all", `entry ${id}`, { do: "back", id, to, rev }),
    undo,
    forgetLast: () => set({ last: null }),
    goBack: (version) => carryOut("todo", `version ${version}`, { do: "goBack", version }),
    /** Into the box for a session, where this person sees it before it is sent. */
    use: (entry) => void around2.handToSession(toUse(entry)),
    turnNight: (isOn) => carryOut("night", "night", { do: "night", change: { isOn } }),
    typeMost: (most) => set({ most }),
    dropMost: () => set(({ failed }) => ({ most: null, failed: without2(failed, "most") })),
    keepMost,
    start: () => carryOut("night", "run", { do: "start" }),
    halt: () => carryOut("night", "run", { do: "halt" }),
    /** 用哪个 AI 账号, in a drawer. */
    chooseAgent: () => around2.openPageDialog("knowledge", "agent"),
    async setReading(sessionId, isRead) {
      if (await carryOut("night", `read ${sessionId}`, { do: "read", sessionId, isRead })) await readReading();
    },
    /** One that is not known to be kept from it, is read. */
    async askIsRead(sessionId) {
      const answer = await ask("knowledge.isRead", { sessionId });
      return answer.ok ? answer.value : true;
    }
  };
}
var isDoing = ({ doing }, name) => doing.includes(name);

// src/view/parts/not-done.ts
function NotDone({ what, failure }) {
  return failure ? fe`<div class="note danger mt8" role="alert">${what}：${failure.text}</div>` : null;
}

// src/view/knowledge/parts.ts
var isAdmin = ({ state }) => Boolean(state.status.value?.me?.isAdmin);
var Was = ({ text }) => fe`<del class="knowledge-was"><span class="knowledge-said">原来：</span>${text}</del>`;
var Now = ({ text }) => fe`<ins class="knowledge-now"><span class="knowledge-said">改成：</span>${text}</ins>`;
function Lines({ texts, was, isOut = false, isTitled = false }) {
  return fe`
    <dl class="knowledge-lines">${NAMES3.filter((name) => was ? was[name] !== texts[name] : name !== "when" || !isTitled).map((name) => fe`
      <div key=${name} class=${name === "do" ? "main" : ""}><dt>${TEXTS[name]}</dt><dd>${isOut ? fe`<${Was} text=${texts[name]} />` : was ? fe`<${Was} text=${was[name]} /><${Now} text=${texts[name]} />` : texts[name]}</dd></div>`)}</dl>`;
}
var Sessions = ({ sessions, note: note2 = "", onOpen }) => fe`
  <div>${sessions.map(({ sessionId, title, agent, quote }, nth) => fe`
    <button key=${`${sessionId} ${nth}`} class="knowledge-session" title=${quote || title} onClick=${() => onOpen(sessionId)}>${agent && fe`<span class="tool"><${AgentMark} agent=${agent} /></span>`}<span class="cut grow">${title}</span>${note2 && fe`<span class="small muted noshrink">${note2}</span>`}</button>`)}</div>`;
var HINTS = { when: "例如：看到这个报错时", do: "一条命令、几步、改哪个文件", good: "例如：同一条命令不再报错" };
function TextsForm({ texts, theirs = {}, isBusy, failure, onType, onSave, onCancel }) {
  const clashes = NAMES3.filter((name) => theirs[name] !== void 0);
  return fe`
    <div class="u-form">
      ${NAMES3.map((name) => fe`
        <div key=${name} class="u-field"><div class="u-label">${TEXTS[name]}</div>
          <textarea class="input knowledge-field" rows="1" aria-label=${TEXTS[name]} placeholder=${HINTS[name]} value=${texts[name]} onInput=${(event) => onType({ [name]: event.target.value })}></textarea>
          ${theirs[name] !== void 0 && fe`
            <${Hint} tone="warn" act=${fe`<button class="btn sm" onClick=${() => onType({ [name]: theirs[name] })}>用他的</button><button class="btn sm" onClick=${() => onType({ [name]: texts[name] })}>用我的</button>`}>你写的这会儿，别人改成了：<b>${theirs[name]}</b><//>`}
        </div>`)}
      ${clashes.length === 0 && fe`<${NotDone} what="没有改成" failure=${failure} />`}
      <div class="row gap6">
        <span class="grow small muted">${!isWhole(texts) ? "三格都要写" : clashes.length > 0 ? "先挑好上面的" : ""}</span>
        <button class="btn sm ghost" disabled=${isBusy} onClick=${onCancel}>取消</button>
        <button class="btn sm pri" disabled=${isBusy || !isWhole(texts) || clashes.length > 0} onClick=${onSave}>${isBusy ? "正在保存…" : "保存"}</button>
      </div>
    </div>`;
}
function Editing({ own: { state, acts }, name }) {
  const { editing } = state;
  if (editing?.key !== name) return null;
  return fe`<${TextsForm} texts=${editing.fields} theirs=${editing.theirs} isBusy=${state.doing.includes(name)} failure=${state.failed[name]} onType=${acts.typeEdit} onSave=${acts.saveEdit} onCancel=${acts.dropEdit} />`;
}
function LastDone({ app, own: { state: { last, doing, failed }, acts }, half, inList = false }) {
  if (inList && app.state.beside.length > 0) return null;
  const isShown = last !== null && last.half === half && last.until > app.state.now;
  return fe`
    ${isShown && fe`<${Hint} act=${last.undo && fe`<span class="row gap6"><button class="btn sm" onClick=${acts.undo}>撤销</button><button class="btn sm ghost" onClick=${acts.forgetLast}>关闭</button></span>`}><span role="status">${last.text}</span><//>`}
    ${doing.includes("undo") && fe`<div class="small muted mt4" role="status">正在撤销…</div>`}
    <${NotDone} what="没有撤销" failure=${failed.undo} />`;
}
var VersionLine = ({ nth, words, about, end, children }) => fe`
  <li class="knowledge-version"><span class="knowledge-nth">${nth}</span><div class="grow"><div class="anywhere">${words}</div><div class="tiny muted">${about}</div></div><span class="noshrink">${end}</span>${children && fe`<div class="knowledge-then">${children}</div>`}</li>`;

// src/view/knowledge/all.ts
var matches = ({ id, when, do: act, good }, group3, words) => words.split(/\s+/).every((word) => `#${id} ${group3} ${when} ${act} ${good}`.toLowerCase().includes(word));
function AllEntries({ app, own }) {
  const { state, acts } = own;
  return fe`<${LastDone} app=${app} own=${own} half="all" inList /><${Reading} read=${state.page} what="团队知识" retry=${acts.readPage}>${(page2) => fe`<${Groups} app=${app} own=${own} page=${page2} />`}<//>`;
}
function Groups({ app, own: { state, acts }, page: page2 }) {
  const words = state.find.trim().toLowerCase();
  const known = new Map(page2.entries.map((entry) => [entry.id, entry]));
  const groups = page2.groups.map(({ ids, ...group3 }) => ({ ...group3, entries: ids.flatMap((id) => known.get(id) ?? []).filter((entry) => !words || matches(entry, group3.name, words)) })).filter(({ entries }) => entries.length > 0);
  const open = app.state.beside.at(-1);
  if (page2.entries.length === 0) return fe`<${NoneYet} app=${app} acts=${acts} page=${page2} />`;
  if (groups.length === 0) return fe`<${Nothing} title=${`没有找到“${state.find.trim()}”`} act=${fe`<button class="btn sm" onClick=${() => acts.find("")}>清掉搜索</button>`}>换个说法试试。<//>`;
  return groups.map(({ name, repository, entries }) => fe`
    <${Group2} key=${`${repository} ${name}`} title=${name} note=${repository && nameOfRepository(repository)} whole=${repository ? `${name} · ${repository}` : name} count=${entries.length} />
    ${entries.map(({ id, when, do: act }) => {
    const key = keyOfBeside(besideEntry(id));
    return fe`<${Row} key=${id} id=${key} isOn=${open !== void 0 && keyOfBeside(open) === key} title=${when} sub=${act} open=${() => acts.openEntry(id)} />`;
  })}`);
}
function NoneYet({ app, acts, page: page2 }) {
  const why = whyNoNight(page2.night);
  const waits = page2.proposals.length;
  const act = !isAdmin(app) ? null : waits > 0 ? fe`<button class="btn sm pri" onClick=${() => acts.showPage("todo")}>看差别</button>` : why && fe`<button class="btn sm pri" onClick=${() => acts.showPage("night")}>${page2.night.agent ? "去看看" : "去接上 AI"}</button>`;
  return fe`<${Nothing} title="还没有团队知识" act=${act}>${waits > 0 ? `整理出 ${waits} 处，管理员发布以后就在这里。` : why || "团队服务器每晚整理一次，管理员发布以后会出现在这里。"}<//>`;
}

// src/view/knowledge/connect.ts
var BUSY = { installing: "服务器正在下载和安装，要几分钟。这一页可以关，它自己接着装。", signing: "等你在浏览器里点同意。", trying: "服务器正在试：叫它回答，再看它出不出得了给它的文件夹。要一两分钟。" };
function ChooseAgent({ app, own }) {
  const { state, acts } = own;
  const agent = state.page.value?.night.agent ?? null;
  return fe`
    <${Dialog} title="用哪个 AI 账号" sub="接一次，全团队用。用团队的，不要用谁自己的账号" isDrawer onClose=${app.acts.closeDialog}>
      <${Reading} read=${state.agent} what="服务器上的 AI" retry=${acts.readAgent}>${(setup) => fe`<${Inside2} app=${app} own=${own} setup=${setup} agent=${agent} />`}<//>
    <//>`;
}
function Inside2({ app, own, setup, agent }) {
  const { hasRoom, busy, failed } = setup;
  if (!hasRoom) return fe`<${Problem} what="这台团队服务器接不了 AI" why="它没有存东西的文件夹。">${null}<//>`;
  return fe`
    <${Form}>
      ${agent && fe`<${Connected} app=${app} own=${own} setup=${setup} agent=${agent} />`}
      ${busy ? fe`<${Busy} own=${own} busy=${busy} />` : fe`
        ${failed && fe`<${Problem} what="没接上" why=${failed}>${null}<//>`}
        <${NotDone} what="没有做成" failure=${own.state.failed.agent} />
        <${Another} key=${agent?.kind ?? ""} own=${own} setup=${setup} isChange=${agent !== null} />`}
    <//>`;
}
function Connected({ app, own: { state, acts }, setup: { now, kinds, busy }, agent }) {
  const [isAsking2, ask] = G(false);
  const isBusy = busy !== null || isDoing(state, "agent");
  const way = kinds.find(({ kind }) => kind === agent.kind)?.ways.find(({ id }) => id === now?.way)?.name ?? "";
  const isOk = agent.state === "ok";
  const about = isOk ? `${way} · ${agent.by.name} 接的${now?.triedAt ? ` · ${atTime(now.triedAt, app.state.now)} 试过` : ""}` : now?.why || "还没有试过";
  return fe`
    <${Field} label="现在用的">
      <${Held} label="整理用的 AI" lead=${fe`<span class="tool big"><${AgentMark} agent=${agent} /></span>`} about=${about} isWrong=${!isOk}
        change=${fe`${!isOk && fe`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.connect({ do: "try" })}>再试</button>`}<button class="btn sm ghost" disabled=${isBusy} onClick=${() => ask(true)}>断开</button>`}>${agent.name}<//>
      ${isAsking2 && fe`<${Hint} tone="warn" act=${fe`<button class="btn sm" onClick=${() => ask(false)}>不断开</button><button class="btn sm danger" onClick=${() => {
    ask(false);
    void acts.connect({ do: "disconnect" });
  }}>断开</button>`}>断开以后晚上不再整理，已经有的知识不动。<//>`}
    <//>`;
}
function Busy({ own: { state, acts }, busy: { what, link, code, megabytes, minutes } }) {
  const [isCopied, setCopied] = G(false);
  const soFar = [megabytes ? `已经下载 ${megabytes} MB` : "", minutes ? `过了 ${minutes} 分钟` : ""].filter(Boolean).join("，");
  return fe`
    <div>
      <${Going}>${BUSY[what]}${soFar && `${soFar}。`}<//>
      ${what === "signing" && fe`
        ${link && fe`<div class="small mt8">用浏览器打开这个链接，登录团队账号，核对上面的码是不是 <b class="mono">${code}</b>，是就点同意。点完这里自己会变。</div><pre class="code whole">${link}</pre>`}
        <div class="row gap6">${link && fe`<button class="btn sm" onClick=${() => setCopied(copy(link))}>${isCopied ? "已复制" : "复制链接"}</button>`}
          <button class="btn sm ghost" disabled=${isDoing(state, "agent")} onClick=${() => acts.connect({ do: "cancel" })}>取消登录</button></div>`}
    </div>`;
}
function Another({ own: { state, acts }, setup, isChange }) {
  const [kind, setKind] = G(setup.kinds[0].kind);
  const [wayId, setWay] = G("");
  const [secret, setSecret] = G("");
  const def = setup.kinds.find((one) => one.kind === kind);
  const way = def.ways.find(({ id }) => id === wayId) ?? def.ways[0];
  const { program } = def;
  const isBusy = isDoing(state, "agent");
  const go = async () => {
    await acts.connect({ do: "connect", kind, way: way.id, ...way.isLink ? {} : { secret } });
    setSecret("");
  };
  return fe`
    <${Field} label=${isChange ? "换成" : "用哪个"} about=${isChange && "接好之前，照旧用现在这个。"}><div role="radiogroup" aria-label="用哪个">${setup.kinds.map((one) => fe`
      <${Choice} key=${one.kind} on=${one.kind === kind} title=${`${one.name}${one.isAdvised ? "（推荐）" : ""}`} about=${one.about} onPick=${() => {
    setKind(one.kind);
    setWay("");
    setSecret("");
  }} />`)}</div><//>
    ${def.whyNot ? fe`<${Hint}>${def.whyNot}。<//>` : def.isLooking ? fe`<${Going}>正在看服务器上有没有它的程序…<//>` : !program?.isEnough ? fe`
      <${Hint} act=${fe`<button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.connect({ do: "install", kind })}>装上</button>`}>${program ? `服务器上的 ${def.name} 是 ${program.version}，${def.isExact ? "没有试过管不管得住" : "太旧了，管不住它"}。` : `服务器上还没有 ${def.name} 的程序。`}装一份 ${def.installs}，只放在团队服务器自己的文件夹里${def.size ? `，${def.size}，要几分钟。中途断了，再点一次“装上”就接着装` : ""}。<//>` : fe`
      <${Field} label="怎么接"><div role="radiogroup" aria-label="怎么接">${def.ways.map(({ id, name, about }) => fe`<${Choice} key=${id} on=${id === way.id} title=${name} about=${about} onPick=${() => {
    setWay(id);
    setSecret("");
  }} />`)}</div><//>
      ${way.isLink ? fe`<div><button class="btn sm pri" disabled=${isBusy} onClick=${go}>拿一个登录链接</button></div>` : fe`
        <${Field} label=${way.name} about="加密存在团队服务器上，存好以后面板里谁也看不到。能登录服务器那台机器的人拿得到。">
          <div class="row gap6"><input class="input grow" type="password" autocomplete="off" aria-label=${`${def.name} 的${way.name}`} placeholder=${way.hint} value=${secret} onInput=${(event) => setSecret(event.target.value)} />
            <button class="btn sm pri" disabled=${isBusy || !secret.trim()} onClick=${go}>接上，试一下</button></div><//>`}`}`;
}

// src/view/knowledge/entry.ts
function EntryBeside({ app, own, id }) {
  const { state, acts } = own;
  const page2 = state.page.value;
  const read = state.entry.id === id ? state.entry : unread2();
  const entry = read.value ?? page2?.entries.find((one) => one.id === id);
  if (!entry) return fe`<${BesideHead} app=${app} title="知识" /><div class="body"><${Reading} read=${read} what="这一条" retry=${() => acts.readEntry(id)}>${() => null}<//></div>`;
  const isOn = entry.state === "on";
  const items = () => [{ label: "改字", act: () => acts.beginEdit(`entry ${id}`) }, { label: "撤下", danger: true, act: () => void acts.withdraw(entry) }];
  const about = [page2 && groupOf2(page2, id), read.value && `第 ${read.value.history.length} 版`].filter(Boolean).join(" · ");
  return fe`
    <${BesideHead} app=${app} title=${about || "知识"} sub=${!isOn && fe`<${Tag}>已撤下<//>`}
      more=${fe`<button class="btn sm pri noshrink" disabled=${!isOn} onClick=${() => acts.use(entry)}>用到会话里</button>${isOn && isAdmin(app) && fe`<${MenuButton} label="更多" items=${items} />`}`} />
    <div class="body"><div class="knowledge-page">
      <h3 class="knowledge-title">${entry.when}</h3>
      <${LastDone} app=${app} own=${own} half="all" />
      ${page2 && fe`<${Waits} app=${app} own=${own} page=${page2} id=${id} />`}
      ${state.editing?.key === `entry ${id}` ? fe`<${Editing} own=${own} name=${`entry ${id}`} />` : fe`<${Lines} texts=${entry} isTitled /><${NotDone} what="没有做成" failure=${state.failed[`entry ${id}`]} />`}
      <${Reading} read=${read} what="它的来历" retry=${() => acts.readEntry(id)}>${(detail) => fe`<${More2} app=${app} own=${own} entry=${detail} />`}<//>
    </div></div>`;
}
function Waits({ app, own: { acts }, page: page2, id }) {
  if (!isAdmin(app) || !page2.proposals.some(({ entries }) => entries.includes(id))) return null;
  return fe`<${Hint} act=${fe`<button class="btn sm" onClick=${() => acts.showPage("todo")}>看差别</button>`}>整理的时候想改它，等你发布。<//>`;
}
function More2({ app, own, entry }) {
  const { acts } = own;
  const { places, usedBy, history } = entry;
  const from2 = [...new Map(places.filter(({ sessionId }) => sessionId !== null).map((place2) => [place2.sessionId, place2])).values()];
  return fe`
    <section><h3>从哪来</h3>${from2.length > 0 ? fe`<${Sessions} sessions=${from2} note="整理自它" onOpen=${acts.openSession} />` : fe`<div class="small muted">整理出它的那个会话已经不在了，或者不再共享。</div>`}
      ${usedBy.length > 0 && fe`<${Sessions} sessions=${usedBy} note="用过它" onOpen=${acts.openSession} />`}</section>
    ${isAdmin(app) && fe`<section><h3>改过几次</h3><ol class="knowledge-versions">${history.map((one, nth) => fe`<${Written} key=${one.id} app=${app} own=${own} entry=${entry} one=${one} before=${history[nth + 1]} nth=${history.length - nth} isNow=${nth === 0} />`)}</ol></section>`}`;
}
function Written({ app, own: { state, acts }, entry, one, before, nth, isNow }) {
  const [isOpen3, setOpen] = G(false);
  const isOn = one.state === "on";
  const end = isNow ? fe`<span class="tiny muted">${isOn ? "现在用的" : "现在这样"}</span>` : isOn && fe`<button class="btn sm" disabled=${isDoing(state, `entry ${entry.id}`)} onClick=${() => acts.entryBack(entry, one.id)}>退回这一版</button>`;
  const words = isOn && !isNow ? fe`<button class="link" aria-expanded=${isOpen3} title="看那时写的" onClick=${() => setOpen(!isOpen3)}>${changeWords(one, before)}</button>` : changeWords(one, before);
  return fe`<${VersionLine} nth=${`第 ${nth} 版`} words=${words} about=${`${atTime(one.at, app.state.now)} · ${one.name}`} end=${end}>${isOpen3 && fe`<${Lines} texts=${one} />`}<//>`;
}

// host/no-answer.mjs
var KINDS3 = [
  ["signed_out", /(?:not|n['’]t) (?:logged|signed) in|please run \/login|failed to authenticate|authentication|invalid api key|fix external api key|oauth token|codex login|\b401\b/i],
  ["limit", /(?:usage|session|weekly|hour|rate|opus|fable|sonnet)[ _-]?limit|limit reached|(?:hit|reached) your|credit balance|quota|\b429\b/i],
  ["no_model", /issue with the selected model|model_not_found|model.{0,80}(?:not (?:exist|supported|found|available)|no access)/i],
  ["too_long", /prompt is too long|context (?:window|length)|too many tokens/i],
  ["not_found", /no conversation found|thread not loaded|no rollout found|session not found/i],
  ["too_old", /unknown (?:option|argument)|unexpected argument|unrecognized (?:option|argument|subcommand)/i],
  ["busy", /overloaded|\b(?:500|502|503|529)\b|internal server error|connection error|stream (?:error|disconnected)|network|timed? ?out/i]
];
var troubleIn = (said) => KINDS3.find(([, fits]) => fits.test(said))?.[0];
var ON_THE_WAY = [
  ["refused", /ECONNREFUSED|connection refused/i],
  ["blocked", /cloudflare|attention required|unsupported_country|territory not supported|not (?:available|supported) in your (?:country|region)/i],
  ["unreachable", /ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|unable to connect|connection (?:error|closed|reset)|socket hang up|fetch failed|error sending request|stream (?:error|disconnected)|request timed out|network error|certificate/i]
];
var SLOWED = /not your usage limit|too many requests|rejected \(429\)|exceed your (?:account|organization)\S{0,2} rate limit|rate limit reached for/i;
var NOT_THEIR_LIMIT = /temporar|request rejected/i;
var TOLD = {
  signed_out: { is: "没有登录，或者登录过期了", next: "在 Orca 里打开这个会话，重新登录，再发一次" },
  limit: { is: "额度用完了", next: "等恢复了再发一次；着急的话，在 Orca 里给它换一个账号或者模型" },
  refused: { is: "连不上它的服务器，连接被拒绝", mostly: "多半是代理软件没开，或者代理的端口变了", next: "开好以后再发一次" },
  blocked: { is: "它的服务器不让现在这个网络用", mostly: "多半是代理的出口不对", next: "换一个出口再发一次" },
  unreachable: { is: "连不上它的服务器", next: "检查一下网络和代理，好了以后再发一次" },
  slowed: { is: "它的服务器暂时限流了", next: "过几分钟再发一次", passes: true },
  no_model: { is: "这个会话用的模型现在用不了", next: "在 Orca 里打开这个会话，换一个模型，再发一次" }
};
function noAnswerIn(said, at, { resetsAt } = {}) {
  const why = ON_THE_WAY.find(([, fits]) => fits.test(said))?.[0] ?? (SLOWED.test(said) ? "slowed" : NOT_THEIR_LIMIT.test(said) ? void 0 : troubleIn(said));
  return { why: why && why in TOLD ? why : null, resetsAt: why === "limit" ? resetsAt ?? resetIn(said, at) : null };
}
function wordsFor({ why, resetsAt }, { now, clock, owner = "", isTrying = false }) {
  const told = why ? TOLD[why] : void 0;
  if (!told) return null;
  if (told.passes) return { is: told.is, next: isTrying ? "它自己接着答，不用再发" : told.next };
  const [mostly, then] = [told.mostly && !owner ? `${told.mostly}。` : "", isTrying ? "它自己接着答，不用再发" : "再发一次"];
  if (resetsAt !== null && resetsAt <= now) return { is: `${told.is}，${clock(resetsAt, now)} 已经恢复`, next: "现在再发一次就行" };
  if (resetsAt !== null) return { is: `${told.is}，${clock(resetsAt, now)} 恢复`, next: owner ? "等恢复了再发一次" : told.next };
  if (owner) return { is: told.is, next: `要等 ${owner} 在自己的电脑上弄好，${then}` };
  return { is: told.is, next: `${mostly}${isTrying ? `弄好以后${then}` : told.next}` };
}
var MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
var RESETS = /(?:resets|try again at)\s+(?:at\s+)?(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(\d{4}),?\s+)?(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?:\s*\(([\w/+-]+)\))?/i;
var RESETS_AT = /limit reached\|(\d{10})\b/i;
var DAY3 = 864e5;
function resetIn(said, at, { isHere: isHere2 = false } = {}) {
  const seconds = RESETS_AT.exec(said)?.[1];
  if (seconds) return Number(seconds) * 1e3;
  const [, month, day, itsYear, hour, minute = "0", half, zone] = RESETS.exec(said) ?? [];
  if (!hour || !zone && !isHere2 || !Number.isFinite(at)) return null;
  try {
    const there = new Date(at + aheadIn(zone, at));
    const time = (Number(hour) % 12 + (half.toLowerCase() === "pm" ? 12 : 0)) * 36e5 + Number(minute) * 6e4;
    if (!month) {
      const today = startOf(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate()) + time;
      return [today, today + DAY3].map((one) => momentIn(zone, one)).find((one) => one > at) ?? null;
    }
    const nth = MONTHS.indexOf(month.toLowerCase());
    if (nth === -1) return null;
    const year = Number(itsYear ?? there.getUTCFullYear());
    return [year, year + 1].map((one) => momentIn(zone, startOf(one, nth, Number(day)) + time)).find((one) => one > at - DAY3) ?? null;
  } catch {
    return null;
  }
}
var startOf = (year, month, day) => Date.UTC(year, month, day);
function aheadIn(zone, at) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(at);
  const of = (type) => Number(parts.find((part) => part.type === type).value);
  return Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"), of("second")) - Math.floor(at / 1e3) * 1e3;
}
var momentIn = (zone, shown3) => shown3 - aheadIn(zone, shown3 - aheadIn(zone, shown3));

// src/protocol.ts
var DRAFT = "draft ";
var PICTURE2 = "［图片］";
var NO_OUTPUT = "（没有输出）";

// src/view/logic/conversation.ts
var opened3 = (newest) => ({ pages: [newest] });
var olderFrom = ({ pages }) => pages.at(-1).before;
function withNewest({ pages: [was, ...older] }, newest) {
  return { pages: newest.before === was.before ? [newest, ...older] : [newest] };
}
function withOlder(now, askedWith, page2) {
  if (askedWith !== olderFrom(now)) return now;
  if (page2.turns.length === 0 && page2.before === null) return "replaced";
  return { pages: [...now.pages, page2] };
}
var REPLACED = "这个会话的内容刚重新传了一遍，现在看到的是最新的一页。要看更早的，往上翻。";
function turnsOf({ pages }) {
  return pages.reduce((newer, page2) => joined(page2.turns.toReversed(), newer), []);
}
function joined(older, newer) {
  const [last, [first2, ...rest]] = [older.at(-1), newer];
  if (!last || first2?.from !== "earlier") return [...older, ...newer];
  return [...older.slice(0, -1), { ...last, steps: stepsJoined(last.steps, first2.steps) }, ...rest];
}
function stepsJoined(older, newer) {
  const [last, first2] = [older.at(-1), newer[0]];
  if (last?.kind !== "calls" || first2?.kind !== "calls") return [...older, ...newer];
  return [...older.slice(0, -1), { kind: "calls", calls: [...last.calls, ...first2.calls] }, ...newer.slice(1)];
}
var nameOf3 = ({ seq, item, block: block2 }) => `${seq} ${item} ${block2 ?? ""}`;
function whole2(text, wholes) {
  const all = text.cut && wholes[nameOf3(text.cut.of)]?.value;
  return all ? { ...text, text: all.text, cut: all.cut } : text;
}
var withWholes = (turns, wholes) => turns.map((turn) => ({
  ...whole2(turn, wholes),
  steps: turn.steps.map((step) => step.kind === "text" ? whole2(step, wholes) : { kind: "calls", calls: step.calls.map((call) => callWhole(call, wholes)) })
}));
function callWhole(call, wholes) {
  const [input, output] = [whole2({ text: call.input, cut: call.inputCut }, wholes), whole2({ text: call.output, cut: call.outputCut }, wholes)];
  return { ...call, input: input.text, inputCut: input.cut, output: output.text, outputCut: output.cut };
}
var [MOST_LETTERS, MOST_LINES2] = [600, 8];
var isLong = (text) => text.length > MOST_LETTERS || text.split("\n", MOST_LINES2 + 1).length > MOST_LINES2;
function shown2(conversation, session, me, wholes = {}, ended = null) {
  const turns = withWholes(turnsOf(conversation), wholes);
  const hasOlder = olderFrom(conversation) !== null;
  const goesOn2 = (at) => !["closed", "unknown"].includes(session.state) && at === turns.length - 1;
  return {
    hasOlder,
    exchanges: turns.map((turn, at) => exchangeOf(at === turns.length - 1 && ended ? withEnd(turn, ended) : turn, session, me, goesOn2(at))),
    nothing: turns.length === 0 && !hasOlder ? "这个会话还没有对话内容。" : ""
  };
}
function withEnd(turn, { text, at, resetsAt }) {
  const last = turn.steps.at(-1);
  return last?.kind === "text" && last.failed ? turn : { ...turn, steps: [...turn.steps, { kind: "text", at, text, failed: noAnswerIn(text, at, { resetsAt }) }] };
}
function exchangeOf(turn, session, me, goesOn2) {
  const { id, at, steps } = turn;
  const who = session.mine ? "你" : session.owner;
  const answerAt = steps.findLastIndex((step) => step.kind === "text" && !step.failed);
  const [before, answer, after] = [steps.slice(0, Math.max(answerAt, 0)), steps[answerAt], steps.slice(answerAt + 1)];
  return {
    id,
    at,
    said: saidIn(turn, session, me),
    process: before.length > 0 ? processOf(before, who) : null,
    answer: answer?.kind === "text" ? answer : null,
    after: after.flatMap((step, index) => piecesOf(step, goesOn2 && index === after.length - 1, who))
  };
}
var isSaidBy = ({ from: from2, by }, me, isOwner) => from2 === "person" && (by ? by.id === me : isOwner);
function saidIn(turn, { ownerId, owner, mine }, me) {
  const { from: from2, text, cut, by } = turn;
  if (from2 === "program") return { kind: "program", title: "自动消息", text, ...cut && { cut } };
  if (from2 === "summary") return { kind: "summary", title: "之前的对话太长，已压缩成摘要", text, ...cut && { cut } };
  if (from2 === "earlier") return { kind: "earlier", title: "接着更早的内容", text: "" };
  if (from2 === "anew") return { kind: "anew", title: `${mine ? "你" : owner}回到了开头，还没有接着说`, text: "" };
  if (from2 === "moved") return { kind: "moved", title: text, text: "" };
  const who = by ?? { id: ownerId, name: owner };
  return { kind: "person", id: who.id, name: who.name, isMe: isSaidBy(turn, me, mine), parts: partsOf4(text), isLong: isLong(text), ...cut && { cut } };
}
function wordsWithoutAnswer(last) {
  if (last?.after.at(-1)?.kind !== "failed" || last.said.kind !== "person" || !last.said.isMe || last.said.cut) return null;
  const words = last.said.parts.map((part) => part.kind === "words" ? part.text : null);
  return words.includes(null) ? null : words.join("\n");
}
function partsOf4(text) {
  const parts = [];
  for (const line of text.split("\n")) {
    const last = parts.at(-1);
    if (line === PICTURE2) parts.push({ kind: "picture" });
    else if (last?.kind === "words") last.text += `
${line}`;
    else parts.push({ kind: "words", text: line });
  }
  return parts;
}
var callsIn = (steps) => steps.flatMap((step) => step.kind === "calls" ? step.calls : []);
var ownersDoing = (call) => !call.refusal ? null : isAsking(call) ? "没有回答" : call.refusal.words ? "没有同意" : "叫停了";
function failedIn(calls, who) {
  const doings = calls.flatMap((call) => ownersDoing(call) ?? []);
  const errors = calls.filter(({ failed, refusal }) => failed && !refusal).length;
  return [...[...new Set(doings)].map((one) => `${who}${one} ${doings.filter((other) => other === one).length} 步`), ...errors > 0 ? [`${errors} 步出错`] : []].join("，");
}
function shownCall(call, who) {
  const doing = ownersDoing(call);
  if (!doing) return { ...call, title: call.failed ? `${call.name}（出错）` : call.name };
  const { words } = call.refusal;
  const rest = isAsking(call) ? "" : words ? "，这一步没有做" : "，可能没有做，也可能做了一部分";
  return { ...call, title: `${call.name}（${who}${doing}）`, outputCut: void 0, output: `${who}${doing}${rest}。${words && `${who}说：${words}`}` };
}
var doneIn = (calls) => workIn(calls.filter(({ refusal }) => !refusal));
function processOf(steps, who) {
  const calls = callsIn(steps);
  return { title: calls.length > 0 ? doneIn(calls) : `${steps.length} 段说明`, failed: failedIn(calls, who), pieces: steps.flatMap((step) => piecesOf(step, false, who)) };
}
function piecesOf(step, goesOn2, who) {
  if (step.kind === "text") return [step.failed ? { ...step, kind: "failed", id: `${step.at}`, why: step.failed, owner: who === "你" ? "" : who } : step];
  const done = step.calls.filter(({ output }) => output !== "");
  const open = step.calls.filter(({ output }) => output === "");
  const unfinished = open.length > 0 && !goesOn2 ? `${workIn(open)}，没有结果` : "";
  if (done.length === 0 && !unfinished) return [];
  return [{ kind: "calls", title: doneIn(done), failed: failedIn(done, who), calls: done.map((call) => shownCall(call, who)), unfinished }];
}

// src/view/knowledge/in-session.ts
var SAID2 = /用了团队知识\s*#(\d+)/g;
var saidIn2 = (conversation) => turnsOf(conversation).flatMap(({ steps }) => steps.flatMap((step) => step.kind === "text" ? [...step.text.matchAll(SAID2)].map(([, id]) => Number(id)) : []));
function UsedHere({ app, own, rec }) {
  const { state, acts } = own;
  const read = app.state.opened?.conversation.value ?? null;
  const said = Y(() => read ? saidIn2(read) : [], [read]);
  const [isOpen3, setOpen] = G(false);
  J(() => {
    if (said.length > 0 && !state.page.value) void acts.readPage();
  }, [said.length > 0]);
  const lines = [...new Set(said)].flatMap((one) => state.page.value?.entries.find((known) => known.id === one) ?? []);
  if (lines.length === 0) return null;
  return fe`
    <div class="knowledge-used">
      <button class="fold" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}><span class="tri" aria-hidden="true">${isOpen3 ? "▾" : "▸"}</span>用了 ${lines.length} 条团队知识</button>
      ${isOpen3 && lines.map((one) => fe`<div key=${one.id} class="inset mt4"><button class="link cut" title=${`${one.when} → ${one.do}`} onClick=${() => acts.openEntry(one.id, true)}>${one.when} → ${shorten(one.do, 24)}</button></div>`)}
    </div>`;
}

// src/view/knowledge/in-sharing.ts
function ReadAtNight({ own: { state, acts }, rec: { id }, isRead, isLocked, setRead }) {
  const [known, setKnown] = G(id ? null : true);
  const isUnread = state.page.value === null;
  J(() => {
    if (isUnread) void acts.readPage();
  }, []);
  J(() => {
    if (!id) return void 0;
    let isLate = false;
    void acts.askIsRead(id).then((said) => {
      if (!isLate) setKnown(said);
    });
    return () => {
      isLate = true;
    };
  }, [id]);
  const agent = state.page.value?.night.agent;
  if (!agent) return null;
  return fe`
    <${Section} title="每晚整理" about=${`每晚整理时，内容（去掉认得出的密码以后）会发给 ${madeBy2(agent)} 的 AI。`}>
      <${OnOff} label="读这个会话" about="不想给它读就关掉，以后在“知识 → 每晚整理”里也能改。" on=${isRead ?? known ?? true} isBusy=${isRead === void 0 && known === null} why=${isLocked ? "正在保存，好了再改。" : void 0} onChange=${setRead} />
    <//>`;
}

// host/knowledge/standard.mjs
function differenceOf(before, after) {
  const [old, now] = [before, after].map((text) => text.split("\n"));
  const common = Array.from({ length: old.length + 1 }, () => new Array(now.length + 1).fill(0));
  for (let i3 = old.length - 1; i3 >= 0; i3--) for (let j3 = now.length - 1; j3 >= 0; j3--) common[i3][j3] = old[i3] === now[j3] ? common[i3 + 1][j3 + 1] + 1 : Math.max(common[i3 + 1][j3], common[i3][j3 + 1]);
  const lines = [];
  let [i2, j2] = [0, 0];
  while (i2 < old.length || j2 < now.length) {
    if (i2 < old.length && j2 < now.length && old[i2] === now[j2]) {
      lines.push({ line: old[i2], how: "same" });
      i2++;
      j2++;
    } else if (j2 >= now.length || i2 < old.length && common[i2 + 1][j2] >= common[i2][j2 + 1]) lines.push({ line: old[i2++], how: "out" });
    else lines.push({ line: now[j2++], how: "in" });
  }
  return lines;
}
var FIRST_STANDARD = {
  keep: [
    "- 怎么做到：好几步才做成、下次还会做的事。登录、发布、造数据。",
    "- 坑和解法：碰到什么报错或者怪现象，照什么做就好了，而且看到真的好了。",
    "- 东西在哪：找了很久才找到的地方。哪张表、哪个文件、哪个后台页面、哪篇文档。",
    "- 决定和理由：定了怎么做、为什么、哪天定的、替换了以前的哪一条。",
    "- 查错的教训：原来以为是什么、实际是什么、下次先看哪里。"
  ].join("\n"),
  leave: [
    "- 只是某个人的习惯：换一个同事、换一台电脑来做这件事，不用照着做的，就不留。",
    "- 过几天就没用的：今天的进度、谁在等谁、额度、正在用的版本号。",
    "- 代码、README、AGENTS.md 里写着的，或者一条命令就做成、又没有坑的。",
    "- 没有证实的原因：没看到复现，也没看到改了以后真的好了。",
    "- “要仔细”“注意质量”这类说了等于没说的话。",
    "- 对某个人的评价，谁做错了。",
    "- 客户的名字、内部的地址。要用到的，写去哪里查。"
  ].join("\n"),
  shape: [
    "- 三样都要有：什么时候 → 照这个做 → 怎样算成了。少一样就不留。",
    "- 什么时候：写 AI 眼前会看到的东西：哪条命令、哪个文件、报错里的哪几个字、要做的哪件事。不要写成一个话题。",
    "- 照这个做：能照着做。命令写完整，文件写路径，几步就写几步。",
    "- 怎样算成了：看得见的结果，换一天、换个数量也对，例如“列表里看得到这次造的单”；是数出来的，写清数的是什么。“问题解决了”不算。",
    "- 一条只说一件事。话要短，不用行话。"
  ].join("\n"),
  focus: [
    "- 同一个麻烦在几个会话里都碰到，最后怎么好的。",
    "- 人纠正了 AI 的地方。换个同事也该这么做的，才留。",
    "- 测试环境、发布、造数据的步骤。",
    "- 现在已有的条目，照着做了没有，有没有用。"
  ].join("\n"),
  good: [
    "什么时候：看到 port 5433 already in use",
    "照这个做：make db-stop，再跑一遍",
    "怎样算成了：同一条命令不再报这个错",
    "（报错原样写着，一条命令，马上看得出成没成）",
    "",
    "什么时候：要改优惠券的过期时间",
    "照这个做：按北京时间 0 点算，用 src/lib/time.ts 里的 toBeijing；改完跑 make test-coupon",
    "怎样算成了：test-coupon 全过",
    "（写明了用哪个函数、跑哪条测试）"
  ].join("\n"),
  bad: [
    "什么时候：写代码的时候 → 照这个做：注意时区问题 → 怎样算成了：没有时区问题",
    "（不知道是哪里的代码，也不知道具体做什么）",
    "",
    "什么时候：登录失败 → 照这个做：重启一下服务",
    "（没看到为什么失败，也没写怎样算成了）",
    "",
    "什么时候：回复他的时候 → 照这个做：先说结论",
    "（一个人的习惯，别人用不上）"
  ].join("\n")
};

// src/view/knowledge/standard.ts
function StandardLines({ app, own: { state, acts }, page: page2 }) {
  const open = app.state.beside.at(-1);
  const line = (repository, title, about) => {
    const key = keyOfBeside(besideStandard(repository));
    return fe`<${Leads} key=${key} id=${key} isOn=${open !== void 0 && keyOfBeside(open) === key} label=${title} about=${fe`<span class="lines2">${about}</span>`} onPress=${() => acts.openStandard(repository)} />`;
  };
  const added = new Map(page2.additions.map(({ repository, text }) => [repository, text]));
  const repositories = [.../* @__PURE__ */ new Set([...added.keys(), ...state.page.value?.repositories ?? []])].sort();
  return fe`
    <div class="u-lines">${line("", "所有仓库", page2.headings.map(({ name }) => name).join(" · "))}
      ${repositories.map((repository) => line(repository, nameOfRepository(repository), added.get(repository) ?? "没有另加的话"))}</div>`;
}
function StandardBeside({ app, own, repository }) {
  const { state, acts } = own;
  const history = state.history.repository === repository ? state.history : { ...unread2(), repository };
  const newest = history.value?.changes[0];
  const about = newest ? `第 ${newest.nth} 版 · ${newest.name} ${atTime(newest.at, app.state.now)} 改的` : history.value ? repository === "" ? "第 1 版 · 装好时就有的" : "还没有另加的话" : "";
  return fe`
    <${BesideHead} app=${app} title=${repository === "" ? "所有仓库的标准" : `${nameOfRepository(repository)} 另加的`} sub=${about} />
    <div class="body"><div class="knowledge-page">
      <${LastDone} app=${app} own=${own} half="standard" />
      <${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page2) => repository === "" ? page2.headings.map(({ id, name, about: hint }) => fe`<${OneSection} key=${id} own=${own} page=${page2} one=${{ repository, section: id }} name=${name} hint=${hint} />`) : fe`<${OneSection} own=${own} page=${page2} one=${{ repository, section: null }} name="另加的话" hint=${`在“所有仓库”的上面，整理 ${nameOfRepository(repository)} 的会话时再看这几句。`} />`}<//>
      <div class="small muted">不管怎么改，密码和个人信息都不会记。</div>
      <section><h3>历史</h3><${Reading} read=${history} what="历史" retry=${() => acts.readHistory(repository)}>${(value) => fe`<${Before} app=${app} own=${own} repository=${repository} history=${value} />`}<//></section>
    </div></div>`;
}
function OneSection({ own, page: page2, one, name, hint }) {
  const { state, acts } = own;
  const text = textIn(page2, one);
  const isWriting = state.writing[sectionKey(one)] !== void 0;
  return fe`
    <section class="knowledge-section">
      <div class="row gap6"><h3 class="grow">${name}</h3>${!isWriting && fe`<button class="icon" title="改这一节" aria-label=${`改“${name}”`} onClick=${() => acts.beginWriting(one)}><${Pen} /></button>`}</div>
      ${(isWriting || !text.trim()) && fe`<div class="small muted">${hint}</div>`}
      ${isWriting ? fe`<${Writing} own=${own} one=${one} name=${name} now=${text} />` : fe`<div class=${text.trim() ? "knowledge-text" : "small muted"}>${text.trim() || "没有写。"}</div>`}
    </section>`;
}
function Writing({ own: { state, acts }, one, name, now }) {
  const key = sectionKey(one);
  const { text, was } = state.writing[key];
  const [isBusy, isTheirs2] = [isDoing(state, key), isTheirs(state.writing[key], now)];
  return fe`
    <textarea class="input" rows="4" aria-label=${name} value=${text} onInput=${(event) => acts.typeWriting(one, event.target.value)}></textarea>
    ${isTheirs2 && fe`
      <${Hint} tone="warn" act=${fe`<button class="btn sm" onClick=${() => acts.dropWriting(one)}>用他的</button><button class="btn sm" onClick=${() => acts.overTheirs(one)}>用我写的</button>`}>你写的时候，别人也改了这一段，现在是：<div class="knowledge-text">${now || "（空的）"}</div><//>`}
    <${NotDone} what="没有保存" failure=${isTheirs2 ? void 0 : state.failed[key]} />
    <div class="row gap6"><span class="grow"></span>
      <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.dropWriting(one)}>取消</button>
      <button class="btn sm pri" disabled=${isBusy || isTheirs2 || text.trim() === was} onClick=${() => acts.saveWriting(one)}>${isBusy ? "正在保存…" : "保存"}</button>
    </div>`;
}
function Before({ app, own, repository, history: { changes, hasMore } }) {
  const { state, acts } = own;
  const back = (id) => fe`<button class="btn sm" disabled=${isDoing(state, `standard back ${id}`)} onClick=${() => acts.standardBack(repository, id)}>退回这一版</button>`;
  const now = fe`<span class="tiny muted">现在的</span>`;
  return fe`
    <ol class="knowledge-versions">
      ${changes.map((one, nth) => fe`<${Change2} key=${one.id} own=${own} one=${one} now=${app.state.now} end=${nth === 0 ? now : back(one.id)} />`)}
      ${!hasMore && (repository === "" ? fe`<${VersionLine} nth="第 1 版" words="装好时就有的" about="" end=${changes.length === 0 ? now : back(0)} />` : changes.length === 0 && fe`<li class="small muted">还没有人写过。</li>`)}
    </ol>
    ${hasMore && fe`<button class="link small" onClick=${acts.readOlderHistory}>更早的</button>`}`;
}
function Change2({ own: { state }, one: { id, nth, name, at, words, before, after }, now, end }) {
  const [isOpen3, setOpen] = G(false);
  const lines = isOpen3 ? differenceOf(before, after).filter(({ how, line }) => how !== "same" && line.trim()) : [];
  return fe`
    <${VersionLine} nth=${`第 ${nth} 版`} words=${fe`<button class="link" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${words}</button>`} about=${`${atTime(at, now)} · ${name}`} end=${end}>
      ${lines.map(({ line, how }, one) => fe`<div key=${one} class="small mt4">${how === "in" ? fe`<${Now} text=${line} />` : fe`<del class="knowledge-was">${line}</del>`}</div>`)}
      <${NotDone} what="没有退回去" failure=${state.failed[`standard back ${id}`]} />
    <//>`;
}

// src/view/knowledge/night.ts
function NightPage({ app, own }) {
  const { state, acts } = own;
  return fe`
    <div class="knowledge-page">
      <${LastDone} app=${app} own=${own} half="night" />
      <${LastDone} app=${app} own=${own} half="standard" inList />
      <${Reading} read=${state.page} what="每晚整理" retry=${acts.readPage}>${(page2) => fe`
        <${LastTime} app=${app} own=${own} page=${page2} />
        <${Section} title="怎么整理" why="团队知识只从这里来：团队服务器每晚读共享给全团队的会话里新说的话，整理出要加、要改、要撤下的地方，管理员看过再发布。45 天没动过的、正在聊的不读。">
          ${isAdmin(app) ? fe`<${Settings2} own=${own} night=${page2.night} />` : fe`<${ByWhom} night=${page2.night} />`}
          <${MineLine} app=${app} own=${own} />
        <//>`}<//>
      <${Section} title="照什么标准" why="整理的 AI 照着它做：留什么、不留什么、写成什么样。团队的人都能改，每次改都留历史，能退回。">
        <${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page2) => fe`<${StandardLines} app=${app} own=${own} page=${page2} />`}<//>
      <//>
    </div>`;
}
function LastTime({ app, own: { state, acts }, page: { night, proposals } }) {
  const { now, last } = night;
  const mayStart = isAdmin(app) && !now && night.agent?.state === "ok" && !night.month.isOver;
  return fe`
    <section>
      <div class="knowledge-last">
        <div class="grow">${last ? fe`<${Figures} run=${last} night=${night} now=${app.state.now} />` : !now && fe`<${Nothing} title="还没整理过">${whyNoNight(night) || `今晚 ${night.at} 第一次整理。`}<//>`}</div>
        ${isAdmin(app) && (night.agent || proposals.length > 0) && fe`
          <div class="row gap6">
            ${now ? fe`<button class="btn sm" disabled=${isDoing(state, "run")} onClick=${acts.halt}>停下</button>` : fe`<button class="btn sm" disabled=${!mayStart || isDoing(state, "run")} onClick=${acts.start}>现在整理一次</button>`}
            ${proposals.length > 0 && fe`<button class="btn sm pri" onClick=${() => acts.showPage("todo")}>去看</button>`}
          </div>`}
      </div>
      ${now && fe`<${Going}>${goingWords(now)}<//>`}
      ${last && !now && fe`<${Trouble2} night=${night} run=${last} />`}
      <${NotDone} what=${now ? "没有停下" : "没有开始"} failure=${state.failed.run} />
    </section>`;
}
function Figures({ run: { endedAt, askedAt, read, count, spent }, night, now }) {
  const cost = spentWords(spent, night.agent?.isPlan);
  return fe`<div class="feishu-name">${nightOf(endedAt ?? askedAt, now)}整理出 ${count} 处</div><div class="small muted">读了 ${read} 个会话${cost && `，花了 ${cost}`}</div>`;
}
function Trouble2({ night, run: { state, why, notOpen, unread: unread3 } }) {
  const no = whyNoNight(night);
  return fe`
    ${state === "failed" && fe`<${Problem} what="上次没有整理成" why=${why || "不知道为什么"}>${null}<//>`}
    ${notOpen && fe`<div class="small muted">${notOpen}</div>`}
    ${unread3.map(({ title, why: reason }, nth) => fe`<div key=${nth} class="small muted">${title ? `「${title}」` : "一个会话"}没有读成：${reason}</div>`)}
    ${no && night.isOn && fe`<${Problem} what=${no}>${null}<//>`}`;
}
var ByWhom = ({ night: { isOn, at, agent, admins } }) => fe`
  <div class="small muted">${agent ? `${isOn ? `每晚 ${at} 整理` : "每晚整理停着"}，用 ${agent.name}，${agent.by.name} 接的。` : `要管理员来接${admins.length > 0 ? `：${admins.join("、")}` : ""}。`}</div>`;
function Settings2({ own, night }) {
  const { state, acts } = own;
  const { isOn, at, agent } = night;
  const isWrong2 = agent !== null && agent.state !== "ok";
  return fe`
    <div class="u-lines">
      ${agent && fe`<${OnOff} label="每晚整理" about=${isOn ? at : "停着。已经有的知识照样在用"} on=${isOn} isBusy=${isDoing(state, "night")} onChange=${acts.turnNight} />`}
      <${NotDone} what="没有改成" failure=${state.failed.night} />
      <${Leads} label="用哪个 AI" about=${agent ? void 0 : "接一次，全团队用"} isWrong=${isWrong2 || !agent} onPress=${acts.chooseAgent}
        now=${agent ? fe`<span class="tool"><${AgentMark} agent=${agent} /></span> ${agent.name}，${isWrong2 ? agent.state === "failed" ? "用不了了" : "还没试过" : `${agent.by.name} 接的`}` : "还没有接"} />
      ${agent && !agent.isPlan && fe`<${Most} own=${own} night=${night} />`}
      ${agent?.isPlan && fe`<div class="small muted">用的是团队账号的套餐，不另外花钱，每一次整理有上限。</div>`}
    </div>`;
}
function Most({ own: { state, acts }, night: { agent, month, monthly } }) {
  const [isAsked, setAsked] = G(false);
  const isOpen3 = isAsked || state.most !== null;
  const unit = agent.unit;
  const { name, gone } = UNITS[unit];
  const typed = state.most ?? String(monthly[unit]);
  const flip = () => {
    if (isOpen3) acts.dropMost();
    setAsked(!isOpen3);
  };
  return fe`
    <${Leads} label="每月最多花" about="到了就停，下个月 1 号恢复" isOpen=${isOpen3} onPress=${flip} now=${`${amountWords(monthly[unit], unit)}，已经${gone} ${amountWords(month.spent, unit)}`} />
    ${isOpen3 && fe`
      <${Field} label=${`每月上限（${name}）`} isWrong=${!isAmount(typed)} about=${isAmount(typed) ? `${unit === "yuan" ? `已经花的照 ${agent.name} 的官方价估。` : ""}${unit === "tokens" ? "用了多少要等它做完一段才知道，可能多花一点。" : ""}` : "请填一个整数，比如 30。"}>
        <input class="input knowledge-most" inputmode="numeric" aria-label="每月上限" aria-invalid=${!isAmount(typed)} value=${typed} onInput=${(event) => acts.typeMost(event.target.value)} /><//>`}
    <${NotDone} what="没有保存" failure=${state.failed.most} />`;
}
var isAmount = (typed) => /^[1-9]\d*$/.test(typed.trim());
function NightFoot({ app, own: { state, acts } }) {
  const night = state.page.value?.night;
  if (!night || !isAdmin(app)) return null;
  const now = String(night.monthly[night.agent?.unit ?? "dollars"]);
  const isChanged = state.most !== null && state.most.trim() !== now;
  return fe`<${SaveBar} isChanged=${isChanged} isSaving=${isDoing(state, "most")} times=${state.timesKept} why=${isChanged && !isAmount(state.most) ? "每月上限要是一个整数" : void 0} onCancel=${acts.dropMost} onSave=${acts.keepMost} />`;
}
function MineLine({ app, own: { state, acts } }) {
  const all = state.reading.value;
  const kept3 = all?.filter(({ isRead }) => !isRead).length ?? 0;
  const open = app.state.beside.at(-1);
  return fe`<${Leads} id=${keyOfBeside(besideMine)} isOn=${open !== void 0 && keyOfBeside(open) === keyOfBeside(besideMine)} label="我的会话给不给读" onPress=${acts.openMine}
    now=${!all ? "" : all.length === 0 ? "没有共享给全团队的" : kept3 === 0 ? `${all.length} 个都给` : `${all.length - kept3} 个给，${kept3} 个不给`} />`;
}
var AT_ONCE2 = 40;
var MineBeside = ({ app, own }) => fe`
  <${BesideHead} app=${app} title="我的会话给不给读" sub="只读共享给全团队的。关掉的，每晚整理时不读" />
  <div class="body"><${Reading} read=${own.state.reading} what="你的会话" retry=${own.acts.readReading}>${(sessions) => fe`<${Switches} own=${own} sessions=${sessions} />`}<//></div>`;
function Switches({ own: { state, acts }, sessions }) {
  const [[words, most], look] = G(["", AT_ONCE2]);
  if (sessions.length === 0) return fe`<div class="small muted">你还没有共享给全团队的会话。</div>`;
  const found2 = sessions.filter(({ title }) => title.toLowerCase().includes(words.trim().toLowerCase()));
  return fe`
    ${sessions.length > AT_ONCE2 && fe`<${SearchBox} name="搜我的会话" hint="搜我的会话" words=${words} isSearching=${false} onType=${(typed) => look([typed, AT_ONCE2])} onEnter=${() => {
  }} />`}
    <div>
      ${found2.length === 0 && fe`<div class="small muted">没有找到。</div>`}
      ${found2.slice(0, most).map(({ id, title, agent, isRead }) => fe`
        <div key=${id} class="knowledge-mine"><span class="tool"><${AgentMark} agent=${agent} /></span><span class="cut grow" title=${title}>${title}</span><${NotDone} what="没有改成" failure=${state.failed[`read ${id}`]} />
          <${Toggle} on=${isRead} label=${`每晚整理时读「${title}」`} isBusy=${isDoing(state, `read ${id}`)} onChange=${(on) => acts.setReading(id, on)} /></div>`)}
      ${found2.length > most && fe`<${Further} count=${found2.length - most} onPress=${() => look([words, found2.length])} />`}
    </div>`;
}

// src/view/knowledge/proposal.ts
var NONE2 = { when: "", do: "", good: "" };
function textsOf({ entries }, one) {
  const [first2, ...others] = one.entries.flatMap((about) => entries.find(({ id }) => id === about) ?? []);
  return { texts: one.what === "out" && first2 ? textsIn(first2) : textsIn({ ...NONE2, ...one }), was: first2 && textsIn(first2), others: others.map(textsIn) };
}
function gistOf(one, { texts, was }) {
  if (one.lacks.length > 0) return { text: `还差“${one.lacks.join("”“")}”`, isWarning: true };
  if (one.isOutdated) return { text: "整理以后有人又改过，看清楚再勾", isWarning: true };
  if (one.what === "out") return { text: one.why, isWarning: false };
  const changed = one.what === "change" && was ? ["do", "good", "when"].find((name) => texts[name] !== was[name]) ?? "do" : "do";
  return { text: texts[changed], isWarning: false };
}
function ProposalBeside({ app, own, id }) {
  const { state, acts } = own;
  return fe`
    <${Reading} read=${state.page} what="整理出来的" retry=${acts.readPage}>${(page2) => {
    const one = page2.proposals.find((each) => each.id === id);
    return one ? fe`<${One} app=${app} own=${own} page=${page2} one=${one} />` : fe`<${BesideHead} app=${app} title="整理出来的" /><div class="body"><${Nothing} title="这一处已经定了">发布了，或者不要了。<//></div>`;
  }}<//>`;
}
function One({ app, own, page: page2, one }) {
  const { state, acts } = own;
  const { id, what, why, places, lacks, isOutdated, until, editedBy } = one;
  const name = `proposal ${id}`;
  const { texts, was, others } = textsOf(page2, one);
  const [isBusy, isChanging] = [isDoing(state, name), state.editing?.key === name];
  const from2 = [...new Map(places.filter(({ sessionId }) => sessionId !== null).map((place2) => [place2.sessionId, place2])).values()];
  const ways = !isChanging && fe`
    ${what !== "out" && fe`<button class="btn sm noshrink" disabled=${isBusy} onClick=${() => acts.beginEdit(name)}>${lacks.length > 0 ? "补上" : "改字"}</button>`}
    <button class="btn sm noshrink" disabled=${isBusy} onClick=${() => acts.leave(one)}>${what === "out" ? "留着" : "不要"}</button>`;
  return fe`
    <${BesideHead} app=${app} title=${DEEDS[what].name} more=${ways} />
    <div class="body"><div class="knowledge-page">
      <h3 class="knowledge-title">${texts.when}</h3>
      ${isOutdated && fe`<${Hint} tone="warn">整理以后，有人又改过这一条。划掉的是现在用的，看清楚再勾。<//>`}
      ${lacks.length > 0 && !isChanging && fe`<${Hint} tone="warn">还差“${lacks.join("”“")}”，会话里没有说，补上才能发布。<//>`}
      ${isChanging ? fe`<${Editing} own=${own} name=${name} />` : fe`<${Difference} what=${what} texts=${texts} was=${was} />`}
      ${others.length > 0 && fe`<section><h3>并进来的</h3>${others.map((each, nth) => fe`<${Lines} key=${nth} texts=${each} isOut />`)}</section>`}
      <${NotDone} what="没有做成" failure=${isChanging ? void 0 : state.failed[name]} />
      <section><h3>为什么</h3><div class="anywhere">${why}</div>${from2.length > 0 && fe`<${Sessions} sessions=${from2} onOpen=${acts.openSession} />`}</section>
      <div class="tiny muted">${editedBy && `${editedBy} 改过字。`}没发的留到 ${dateOf(until, app.state.now)}</div>
    </div></div>`;
}
function Difference({ what, texts, was }) {
  if (what === "out") return fe`<${Lines} texts=${texts} isOut isTitled />`;
  const isSame2 = what === "change" && was !== void 0 && NAMES3.every((name) => texts[name] === was[name]);
  return fe`<${Lines} texts=${texts} was=${what === "new" || isSame2 ? void 0 : was} isTitled />`;
}

// src/view/knowledge/review.ts
function ToReview({ app, own }) {
  const { state, acts } = own;
  return fe`<${Reading} read=${state.page} what="整理出来的" retry=${acts.readPage}>${(page2) => fe`<${Found} app=${app} own=${own} page=${page2} />`}<//>`;
}
function Found({ app, own, page: page2 }) {
  const { proposals, skill, night, version } = page2;
  const open = app.state.beside.at(-1);
  return fe`
    ${proposals.length === 0 && !skill?.draft ? fe`<${Nothing} title="没有要看的">${whyNoNight(night) || "每晚整理出来的会出现在这里。"}<//>` : fe`
      <${CutShort} night=${night} count=${proposals.filter(({ runId }) => runId === night.last?.id).length} />
      ${proposals.map((one) => fe`<${ProposalRow} key=${one.id} own=${own} page=${page2} one=${one} isOn=${open !== void 0 && keyOfBeside(open) === keyOfBeside(besideProposal(one.id))} />`)}
      <${OfSkill} own=${own} page=${page2} />
      <${NotDone} what="没有做成" failure=${own.state.failed.all} />`}
    ${version && fe`<button class="u-further knowledge-past" onClick=${own.acts.openPast}>以前发布的 ${version.id} 版</button>`}`;
}
function ProposalRow({ own: { state, acts }, page: page2, one, isOn }) {
  const found2 = textsOf(page2, one);
  const { text, isWarning } = gistOf(one, found2);
  const isIn = isTicked(state, one);
  const failure = state.failed[`proposal ${one.id}`];
  return fe`
    <${Row} id=${keyOfBeside(besideProposal(one.id))} isOn=${isOn} is="" title=${found2.texts.when} open=${() => acts.openProposal(one.id)}
      lead=${fe`<${TickBox} isOn=${isIn} name=${`发布：${found2.texts.when}`} why=${one.lacks.length > 0 ? "还差内容，补上才能发布" : ""} onPress=${() => acts.tick(one, !isIn)} />`}
      sub=${fe`${DEEDS[one.what].short} · <span class=${isWarning ? "warnfg" : ""}>${text}</span>`} below=${failure && fe`<${NotDone} what="没有做成" failure=${failure} />`} />`;
}
var CutShort = ({ night: { last }, count }) => last && last.state !== "done" && count > 0 ? fe`<${Hint}>上次没整理完，已经写好 ${count} 处。<//>` : null;
function OfSkill({ own: { state, acts }, page: page2 }) {
  const [isOpen3, setOpen] = G(false);
  const { coming } = outcomeOf(state, page2);
  const { failure, reading } = state.coming;
  if (!coming) return failure ? fe`<${NotRead} what="发布以后技能会换什么" failure=${failure} reading=${reading} retry=${acts.readComing} />` : null;
  const { version, lines, hasWords, why, ids } = coming;
  if (version === null || ids.length === 0 && !hasWords) return null;
  return fe`
    <div class="small muted knowledge-of-skill">
      技能“团队知识”会${version === 1 ? `有第 1 版。${FIRST_TIME}` : `换成第 ${version} 版，装了它的电脑上自己换。`}<button class="link small" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${isOpen3 ? "收起" : version === 1 ? "看里面写什么" : "看换了什么"}</button>
      ${isOpen3 && fe`
        ${why && fe`<div class="anywhere mt4">为什么：${why}</div>`}
        ${lines.length === 0 ? fe`<div class="mt4">字没有变，只是换了次序和分组。</div>` : lines.map(({ how, line }, nth) => fe`<div key=${nth} class="mt4 anywhere">${how === "in" ? fe`<${Now} text=${line} />` : fe`<del class="knowledge-was">${line}</del>`}</div>`)}`}
    </div>`;
}
function ReviewFoot({ app, own }) {
  const { last, doing, failed, page: { value: page2 } } = own.state;
  const hasAny = page2 !== null && (page2.proposals.length > 0 || Boolean(page2.skill?.draft));
  if (!isAdmin(app) || !(hasAny || last?.half === "todo" || doing.includes("undo") || failed.undo)) return null;
  return fe`<div class="foot"><${LastDone} app=${app} own=${own} half="todo" />${hasAny && fe`<${Publish} own=${own} page=${page2} />`}</div>`;
}
function Publish({ own: { state, acts }, page: page2 }) {
  const { ticked, coming } = outcomeOf(state, page2);
  const isBusy = isDoing(state, "all");
  const mayGo = coming !== null && (ticked.length > 0 || coming.hasWords && coming.version !== null);
  const goes = countWords(ticked) || (page2.proposals.length > 0 ? "一处也没勾" : "技能“团队知识”的新说法");
  return fe`
    <div class="row gap6 wrap">
      <span class="grow small muted" title=${goes}>${ticked.length > 0 ? "发布前看一眼：有没有人名、客户、地址" : goes}</span>
      <button class="btn sm" disabled=${isBusy} onClick=${acts.leaveAll}>${page2.proposals.length > 1 ? "都不要" : "不要"}</button>
      <button class="btn sm pri" title=${goes} disabled=${isBusy || !mayGo} onClick=${acts.publishFound}>${isBusy ? "稍等…" : ticked.length > 0 ? `发布 ${ticked.length} 处` : "发布"}</button>
    </div>`;
}
var [AT_FIRST, MORE] = [10, 20];
function PastBeside({ app, own }) {
  const { state, acts } = own;
  const [most, setMost] = G(AT_FIRST);
  const further = (all) => {
    if (all.versions.length < most + MORE) void acts.readOlderVersions();
    setMost(most + MORE);
  };
  return fe`
    <${BesideHead} app=${app} title="以前发布的" sub="回到哪一版，全部知识和技能“团队知识”就都是那时候的样子" key=${besidePast.id} />
    <div class="body">
      <${Reading} read=${state.versions} what="以前发布的" retry=${acts.readVersions}>${(all) => fe`
        <ol class="knowledge-versions">
          ${all.versions.slice(0, most).map((one, nth) => fe`<${Earlier} key=${one.id} app=${app} own=${own} one=${one} isNow=${nth === 0} />`)}
          ${!all.hasMore && all.versions.length <= most && fe`<${VersionLine} nth="最早" words="还没有知识的时候" about="" end=${fe`<${GoBack} own=${own} version=${0} />`} />`}
        </ol>
        ${(all.hasMore || all.versions.length > most) && fe`<button class="link small" onClick=${() => further(all)}>更早的</button>`}`}<//>
    </div>`;
}
var Earlier = ({ app, own, one: { id, at, name, words }, isNow }) => fe`
  <${VersionLine} nth=${`第 ${id} 版`} words=${words} about=${`${atTime(at, app.state.now)} · ${name}`} end=${isNow ? fe`<span class="tiny muted">现在用的</span>` : fe`<${GoBack} own=${own} version=${id} />`}><${NotDone} what="没有回去" failure=${own.state.failed[`version ${id}`]} /><//>`;
var GoBack = ({ own: { state, acts }, version }) => fe`<button class="btn sm" disabled=${isDoing(state, `version ${version}`)} onClick=${() => acts.goBack(version)}>回到这一版</button>`;

// src/view/knowledge/rows.ts
function knowledgeRows({ state: { page: { value } }, acts }, app) {
  const title = value && isAdmin(app) && foundIn2(value, app.state.now);
  if (!title) return [];
  const { last } = value.night;
  const look = () => acts.showPage("todo");
  return [{
    id: "knowledge found",
    title,
    sub: [last && last.read > 0 && `读了 ${last.read} 个会话`, "看过再发布"].filter(Boolean).join(" · "),
    at: last?.endedAt ?? void 0,
    act: { name: "去看", act: look },
    open: look
  }];
}
function foundIn2({ proposals, skill, night: { last } }, now) {
  if (proposals.length === 0) return skill?.draft ? "整理的 AI 改了技能“团队知识”的说法" : "";
  return `${last?.endedAt ? nightOf(last.endedAt, now) : ""}整理出 ${proposals.length} 处新知识`;
}

// src/view/knowledge/state.ts
var initialKnowledge = {
  page: unread2(),
  coming: unread2(),
  entry: { ...unread2(), id: 0 },
  versions: unread2(),
  standard: unread2(),
  history: { ...unread2(), repository: "" },
  reading: unread2(),
  agent: unread2(),
  find: "",
  editing: null,
  ticked: {},
  writing: {},
  most: null,
  timesKept: 0,
  doing: [],
  failed: {},
  last: null
};
var KEPT = ["editing", "ticked", "writing", "last"];

// src/view/knowledge/index.ts
var BODIES = { all: AllEntries, todo: ToReview, night: NightPage };
var FEET = { todo: ReviewFoot, night: NightFoot };
var knowledge = definePage({
  id: "knowledge",
  name: "知识",
  block: "knowledge",
  label: "知识的哪一块",
  isAcross: true,
  halves: ({ state: { page: { value } }, acts }) => [
    { id: "all", name: "知识" },
    ...acts.isAdmin() ? [{ id: "todo", name: "要看的", count: value?.proposals.length ?? 0, hasDot: Boolean(value && value.proposals.length === 0 && value.skill?.draft) }] : [],
    { id: "night", name: "每晚整理" }
  ],
  initial: initialKnowledge,
  kept: KEPT,
  createActs: createKnowledgeActs,
  read: ({ acts }, half) => acts.readShown(half),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, change) => acts.hear(change),
  todo: knowledgeRows,
  halfOf: (kind) => kind === "entry" ? "all" : ["proposal", "past"].includes(kind) ? "todo" : "night",
  Tools: ({ own: { state, acts }, half }) => half === "all" && Boolean(state.page.value?.entries.length) && fe`<${SearchTool} name="搜知识" hint="搜知识：问题、做法" words=${state.find} onType=${acts.find} />`,
  Body: ({ app, own, half }) => fe`<${BODIES[half] ?? AllEntries} app=${app} own=${own} />`,
  Foot: ({ app, own, half }) => half in FEET ? fe`<${FEET[half]} app=${app} own=${own} />` : null,
  Beside({ app, own, beside: { kind, id } }) {
    if (kind === "past") return fe`<${PastBeside} app=${app} own=${own} />`;
    if (kind === "mine") return fe`<${MineBeside} app=${app} own=${own} />`;
    if (kind === "proposal") return fe`<${ProposalBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`;
    return kind === "standard" ? fe`<${StandardBeside} key=${`standard ${id}`} app=${app} own=${own} repository=${id} />` : fe`<${EntryBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`;
  },
  Dialog: ({ app, own }) => fe`<${ChooseAgent} app=${app} own=${own} />`,
  OnSession: ({ app, own, rec }) => fe`<${UsedHere} key=${rec.key} app=${app} own=${own} rec=${rec} />`,
  OnSharing: ReadAtNight
});

// src/view/skills/state.ts
var KINDS4 = ["skill", "mcp"];
var initial4 = {
  skills: unread2(),
  servers: unread2(),
  filter: "all",
  find: "",
  isPicking: false,
  picked: [],
  files: {},
  suggestions: {},
  versions: {},
  doing: {},
  choices: unread2(),
  how: null,
  said: null
};
var viewOf = ({ skills: skills2, servers }, kind) => kind === "mcp" ? servers.value : skills2.value;
var localOf = (state, kind) => viewOf(state, kind)?.local ?? [];
var teamOf = (state, kind) => viewOf(state, kind)?.team ?? [];
var sharedIn = (state, id) => KINDS4.flatMap((kind) => teamOf(state, kind)).find((one) => one.id === id);
var waitingOf = (state, kind) => {
  const view = viewOf(state, kind);
  return view ? view.isAdmin ? view.waiting : view.own.filter((one) => one.state === "open") : [];
};
var isAdminIn2 = ({ skills: skills2, servers }) => Boolean((skills2.value ?? servers.value)?.isAdmin);
var adminsIn = ({ skills: skills2, servers }) => (skills2.value ?? servers.value)?.admins ?? [];
var isServer = (one) => "line" in one;
var kindOf2 = (one) => isServer(one) ? "mcp" : "skill";

// host/mcp/tried-words.mjs
function triedWords(tried) {
  switch (tried.kind) {
    case "works":
      return { text: `能做 ${tried.tools.length} 件事`, isGood: true };
    case "checked":
      return { text: "能用", isGood: true };
    case "login":
      return { text: "需要登录", isGood: true };
    case "missing":
      return { text: `你的电脑上没有 ${tried.program}。${howToGet(tried.program)}`, isGood: false };
    case "key":
      return { text: "密钥不对，对方说没有权限", isGood: false };
    case "unreachable":
      return { text: `连不上${tried.said ? `（${tried.said}）` : ""}，可能要连 VPN`, isGood: false };
    case "ended":
      return { text: `启动以后马上退出了${tried.said ? `。它最后说：${tried.said}` : ""}`, isGood: false };
    case "unfit":
      return { text: "这条命令里有 Windows 会当成别的意思的符号，在这台电脑上用不了", isGood: false };
    case "silent":
      return { text: "等了一分半钟，它没有回答", isGood: false };
    default:
      return { text: `没有走通${tried.said ? `：${tried.said}` : ""}`, isGood: false };
  }
}
var mayBePut = (tried, anyway) => tried === null || ["works", "login", "checked"].includes(tried.kind) || anyway && !["key", "unfit"].includes(tried.kind);
function howToGet(program) {
  if (["npx", "npm", "node"].includes(program)) return "先装 Node.js（nodejs.org），再试一次";
  if (["uvx", "uv"].includes(program)) return "先装 uv（docs.astral.sh/uv），再试一次";
  if (["docker", "podman"].includes(program)) return "先装 Docker，打开它，再试一次";
  return "先装好它，再试一次";
}

// src/view/skills/words.ts
var wordFor = (kind) => kind === "mcp" ? "MCP" : "技能";
var wordIn = (kind, after = "") => kind === "mcp" ? ` MCP${after && " "}${after}` : `技能${after}`;
var deciders = (admins) => admins.length === 0 ? "管理员" : admins.length < 3 ? admins.map(({ name }) => name).join("、") : `${admins[0].name} 等 ${admins.length} 位管理员`;
var giveWord = (isAdmin2, isUpdate) => !isAdmin2 ? "提给管理员" : isUpdate ? "发布新版" : "发布给团队";
var standingOf = (one, shared) => ({
  shared: { text: "团队在用", tone: "muted" },
  changed: { text: "改过，还没发布", tone: "warn" },
  suggested: { text: "等管理员看", tone: "muted" },
  returned: { text: "退回了", tone: "warn" },
  update: { text: `有新版，第 ${shared?.version ?? ""} 版`, tone: "warn" },
  edited: { text: "你改过", tone: "muted" },
  stopped: { text: "已下架", tone: "muted" },
  lacks: { text: "只在你电脑上能用", tone: "muted" }
})[one.state];
var marksOf = (one, shared) => [shared?.isTeams && ofTeam, standingOf(one, shared), !shared?.isTeams && runs(isServer(one) ? one.type === "command" : one.scripts.length > 0)].filter((mark2) => Boolean(mark2));
var marksOfShared = (one) => [
  one.isTeams && ofTeam,
  one.here === "update" && { text: `有新版，第 ${one.version} 版`, tone: "warn" },
  !one.isTeams && runs(isServer(one) ? one.card.type === "command" : one.scripts.length > 0)
].filter((mark2) => Boolean(mark2));
var ofTeam = { text: "团队自带", tone: "info" };
var runs = (does) => does && { text: "会运行程序", tone: "muted" };
function whose(one) {
  const source = isServer(one) ? "" : one.source;
  return one.isTeams ? ofTeam.text : `分享者：${one.owner}${source ? `（从 ${source} 转来）` : ""}`;
}
var sizeWords = (bytes) => bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
var suggestedWhat = ({ kind, against, by }) => by ? `提了${against > 0 ? wordIn(kind, "的新版") : `一个${wordIn(kind)}`}` : `整理的 AI 写的${against > 0 ? "新的一版" : ""}`;
var returnedWords = ({ why }) => why || "管理员退回了，没有写原因";
var canRemove = (one) => ["installed", "update", "edited", "stopped"].includes(one.state) && one.group === "team";
var isUsable = (done) => done.every(({ put, tried, note: note2 }) => put && put.way !== "paste" && !(put.way === "files" && put.skipped.length > 0) && !note2 && (tried === null || tried.kind !== "login" && triedWords(tried).isGood));
function addedWords(done) {
  const has2 = (what) => done.some(what);
  if (!has2(({ put }) => put !== null)) return "没有加上";
  if (has2(({ put }) => put === null)) return "有的电脑没加上";
  if (has2(({ put }) => put?.way === "paste")) return "还差一步：自己粘贴";
  if (has2(({ tried }) => tried?.kind === "login")) return "加上了，还要登录";
  if (has2(({ tried }) => tried !== null && !triedWords(tried).isGood)) return "加上了，现在还用不了";
  return has2(({ tried }) => tried === null) ? "加上了，还没有试过" : "能用了";
}
var goesFurther = ({ where, computers }, choices) => where === "once" ? false : where === "everywhere" ? computers.some((place2) => place2 !== "local") : choices?.workspaces.find(({ id }) => id === where.workspaceId)?.place !== "local";
function whatFollows(how, choices, kind) {
  const { agents, where } = how;
  if (where === "once") return kind === "mcp" ? "不添加，只在新开的这一个 Claude 终端里有。别的 AI 和 Orca 的聊天没有这种开法。" : "不装，只带进一个会话里用这一次。";
  const has2 = (agent) => agents === "all" || agents.includes(agent);
  const here = choices.computers.find(({ place: place2 }) => place2 === (typeof where === "object" ? choices.workspaces.find(({ id }) => id === where.workspaceId)?.place : how.computers[0]));
  const project2 = typeof where === "object" ? choices.workspaces.find(({ id }) => id === where.workspaceId)?.project ?? "项目" : "";
  const words = [];
  if (kind === "mcp") {
    words.push(agents === "all" && where === "everywhere" && choices.hasOrcaList && how.computers.includes("local") ? "加进 Orca 自己的列表，Orca 里的 AI 都能用。" : "写进每种 AI 自己的配置文件。");
    words.push("新的对话马上有，开着的要重开才有。");
    if (typeof where === "object") words.push(where.git === "code" ? `会出现在 ${project2} 的 Git 改动里。密钥不写进去，写的是环境变量的名字，每个人在自己电脑上设。` : `只有你有，不进 Git。`);
    return words.join("");
  }
  words.push(has2("claude") || has2("codex") ? `开着的 ${["claude", "codex"].filter(has2).map((agent) => agentOf(agent).name).join("、")} 会话马上就有${agents === "all" || agents.some((agent) => agent !== "claude" && agent !== "codex") ? "，别的要重开" : ""}。` : "重开会话后一定有。");
  const onlyShared = agents === "all" ? [] : (here?.agents ?? []).filter(({ kind: agent, reads }) => reads === "shared" && agents.includes(agent));
  if (onlyShared.length > 0) {
    const others = (here?.agents ?? []).filter(({ kind: agent }) => agent !== "claude" && !has2(agent)).map(({ name }) => name);
    if (others.length > 0) words.push(`${others.join("、")} 也读得到：它们读同一个文件夹。`);
  }
  if (typeof where === "object") words.push(where.git === "code" ? `会出现在 ${project2} 的 Git 改动里，你提交以后大家都有。` : `放在 ${project2} 里，只有你有，不进 Git。`);
  return words.join("");
}
var notOn = (done) => done.filter(({ text }) => text !== null).map(({ name, text }) => done.length === 1 ? text : `${name}：${text}`).join("；");

// src/view/skills/acts-base.ts
var SAID_FOR = 9e3;
var TO_START = { timeoutMs: 18e4 };
var FIRST_HOW = { agents: "all", where: "everywhere", computers: ["local"] };
function createBase(needs) {
  const { get, set, ask, askWithLast, tell, clock, around: around2 } = needs;
  let [asked3, lastSaid] = [0, 0];
  let unsay = () => {
  };
  const isFrom = /* @__PURE__ */ new Map();
  let nth = 0;
  async function reads(place2, change, work) {
    const mine = ++nth;
    change((read2) => ({ ...read2, reading: true }));
    const answer = await work((last) => change((read2) => withLast(read2, last)));
    if (mine < (isFrom.get(place2) ?? 0)) return;
    if (answer.ok) isFrom.set(place2, mine);
    change((read2) => answer.ok ? { value: answer.value, reading: false, failure: null } : { ...read2, reading: false, failure: answer });
  }
  const reading = (name, work) => reads(name, (how) => set((now) => ({ [name]: how(now[name]) })), work);
  const readingOne = (name, id, work) => reads(`${name} ${id}`, (how) => set((now) => ({ [name]: { ...now[name], [id]: how(now[name][id] ?? unread2()) } })), work);
  const readSkills = () => reading("skills", (show2) => askWithLast("skills.list", void 0, show2));
  const readServers = () => reading("servers", (show2) => askWithLast("skills.servers", void 0, show2));
  const read = () => Promise.all([readSkills(), readServers()]);
  const readFiles = (name) => readingOne("files", name, (show2) => askWithLast("skills.files", name.startsWith("team ") ? { id: name.slice("team ".length) } : { key: name }, show2));
  const moreOf = (of) => (path, from2) => ask("skills.more", { ...of, path, from: from2 });
  const readSuggestion = (id) => readingOne("suggestions", id, (show2) => askWithLast("skills.suggestion", { id }, show2));
  const readVersions = (id) => readingOne("versions", id, (show2) => askWithLast("skills.versions", { id }, show2));
  const notAsSeen = (kind, names) => notSo(() => ({
    isLast: get()[kind === "mcp" ? "servers" : "skills"].isLast,
    what: [...localOf(get(), kind).filter(({ key }) => names.includes(key)), ...teamOf(get(), kind).filter(({ id }) => names.includes(id))]
  }), kind === "mcp" ? readServers : readSkills);
  async function readChoices() {
    await reading("choices", (show2) => askWithLast("skills.choices", void 0, show2));
    set(({ choices, how }) => ({ how: how ?? choices.value?.last ?? null }));
  }
  function heard() {
    const mine = ++asked3;
    clock.later(300, () => {
      if (mine !== asked3) return;
      void read();
      if (!needs.isShown()) return;
      for (const name of Object.keys(get().files)) void readFiles(name);
      for (const id of Object.keys(get().versions)) void readVersions(id);
    });
  }
  function say(text, way) {
    const id = ++lastSaid;
    unsay();
    set({ said: { id, text, ...way && { way } } });
    unsay = clock.later(SAID_FOR, () => set(({ said }) => ({ said: said?.id === id ? null : said })));
  }
  async function during(id, words, work, what) {
    if (get().doing[id]) return null;
    set(({ doing }) => ({ doing: { ...doing, [id]: words } }));
    const answer = await work();
    set(({ doing }) => ({ doing: Object.fromEntries(Object.entries(doing).filter(([one]) => one !== id)) }));
    if (answer.ok) return answer.value;
    tell(answer.kind === "unsure" ? "warn" : "danger", `${what}：${answer.text}`);
    return null;
  }
  function told(done, what) {
    if (!done) return false;
    for (const { note: note2 } of done) if (note2) tell("warn", `${note2}。`);
    const words = notOn(done);
    if (words) tell("danger", `${what}：${words}`);
    return done.some(({ text }) => text === null);
  }
  const show = (side) => {
    set({ isPicking: false, picked: [], find: "" });
    around2.showPage("skills", side);
  };
  const open = (what, id) => around2.openBeside({ page: "skills", kind: what, id });
  return {
    get,
    set,
    ask,
    tell,
    around: around2,
    openLink: needs.openLink,
    read,
    readSkills,
    readServers,
    readFiles,
    moreOf,
    readSuggestion,
    readVersions,
    readChoices,
    notAsSeen,
    heard,
    say,
    unsay: () => set({ said: null }),
    during,
    told,
    show,
    open,
    howNow: () => get().how ?? get().choices.value?.last ?? FIRST_HOW,
    find: (find) => set({ find }),
    narrow: (filter) => set({ filter }),
    pick: (id) => set(({ picked }) => ({ picked: picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id] })),
    startPicking: () => set({ isPicking: true, picked: [] }),
    stopPicking: () => set({ isPicking: false, picked: [] })
  };
}

// host/mcp/gone-words.mjs
var nameOf4 = (file) => file.split(/[\\/]/).at(-1) ?? file;
var isClaudes = (file) => /^\.claude\.json\.backup/.test(nameOf4(file));
var copiesLeft = (copies) => `插件的这份备份没改成，里面可能还有密钥，请自己删掉它：${copies.join("、")}`;
var CHANGE_IT = "要紧的密钥请换一个";
function othersKeep(done) {
  const files = done.flatMap(({ keys }) => keys?.elsewhere ?? []);
  const others = [...new Set(files.filter((file) => !isClaudes(file)).map(nameOf4))];
  return files.length === 0 ? "" : others.length === 0 ? "Claude 自己也会留备份，我们删不了" : `${others.join("、")} 不是我们留的，里面还有`;
}
var othersKeepIt = (done) => othersKeep(done) ? `${othersKeep(done)}，${CHANGE_IT}。` : "";
function inAccounts(done) {
  const having = done.filter(({ accounts = [] }) => accounts.length > 0);
  if (having.length === 0) return null;
  const names = having.flatMap(({ accounts }) => accounts);
  const command = [...new Set(names)].map((name) => `claude mcp remove --scope user ${name}`);
  const where = done.length > 1 ? `${having.map(({ name }) => name).join("、")} 的 Orca` : "Orca";
  return { words: `${where} 里另外 ${names.length} 个 Claude 账号也有一份，我们不动 Orca 的文件。不想留的话，在 Orca 里换到那个账号，开一个新终端，运行 ${command.join("、")}${names.length > 1 ? "，每个账号各做一次" : ""}`, command: command.join("\n") };
}
function goneWords(name, hasKeys, done) {
  const all = hasKeys ? done.flatMap(({ name: computer, keys }) => keys ? [{ ...keys, computer }] : []) : [];
  const left2 = all.flatMap(({ left: copies, computer }) => (copies ?? []).map((file) => done.length > 1 ? `${computer} 的 ${file}` : file));
  const silent = all.filter(({ left: copies }) => copies === null).map(({ computer }) => computer);
  const accounts = inAccounts(done);
  const said = [`${name} 移除了`];
  let isToChange = false;
  const add = (words, isKeyThere = true) => {
    said.push(words);
    isToChange ||= isKeyThere;
  };
  if (left2.length > 0) add(copiesLeft(left2));
  else if (silent.length > 0) add(`${silent.join("、")} 上的小程序还是旧的，插件在那里留的备份里可能还有密钥`);
  else if (all.length > 0) {
    add(all.every(({ from: from2 }) => from2 === "orca") ? "密钥已经从 Orca 的列表里删掉" : "密钥已经从配置和插件的备份里删掉", false);
    if (othersKeep(done)) add(othersKeep(done));
  }
  if (accounts) add(accounts.words, hasKeys);
  if (isToChange) said.push(left2.length > 0 && !accounts ? CHANGE_IT : `${said.pop()}，${CHANGE_IT}`);
  return { text: said.length > 1 ? `${said.join("。")}。` : said[0], isAllGone: left2.length === 0 && silent.length === 0 && !accounts, ...accounts && { command: accounts.command } };
}

// src/view/skills/acts-install.ts
function createInstallActs({ get, set, ask, tell, around: around2, say, during, notAsSeen, told, howNow }) {
  const openInstall = (one, more = {}) => around2.openPageDialog("skills", kindOf2(one) === "mcp" ? "addServer" : "install", { id: one.id, how: howNow(), ...more });
  async function freeName(id, name, how) {
    for (let nth = 2; nth < 10; nth++) {
      const look = await ask("skills.look", { id, how, as: `${name}-${nth}` });
      if (!look.ok) return "";
      if (look.value.clashes.every(({ clash }) => clash.state === "free" || clash.state === "same")) return `${name}-${nth}`;
    }
    return "";
  }
  async function install(one, { how, as, replaces, seen }) {
    const what = { id: one.id, fingerprint: one.fingerprint, how, ...as && { as }, ...replaces && { replaces }, ...seen && { seen } };
    const isThere3 = told(await during(one.id, "正在安装…", () => ask("skills.install", what), `没有装上 ${one.name}`), `${one.name} 没有装上`);
    if (isThere3) say(`装好了 ${as ?? one.title}`);
    return isThere3;
  }
  async function updateNow(id) {
    const one = sharedIn(get(), id);
    if (!one) return tell("warn", "它已经不在团队里了，没有新版");
    if (isServer(one)) return around2.openPageDialog("skills", "updateServer", { id });
    const look = await during(id, "正在更新…", () => ask("skills.look", { id, how: howNow() }), `没有更新 ${one.title}`);
    if (!look) return;
    if (look.toSee) return around2.openPageDialog("skills", "update", { id });
    await update(one);
  }
  async function update(one, replaces = false) {
    const done = await during(one.id, "正在更新…", () => ask("skills.update", { id: one.id, fingerprint: one.fingerprint, replaces }), `没有更新 ${one.title}`);
    const isThere3 = told(done, `${one.title} 没有更新`);
    if (isThere3) say(`${one.title} 换成新版了${one.note ? `：${one.note}` : ""}`, { name: "换回旧的", act: () => void putBack2(one.name, done) });
    return isThere3;
  }
  function lookAtNext([next, ...rest]) {
    if (next) around2.openPageDialog("skills", next.kind === "mcp" ? "updateServer" : "update", { id: next.id, rest });
    else around2.closeDialog();
  }
  async function updateMany(ids) {
    set({ isPicking: false, picked: [] });
    const [done, left2] = [[], []];
    for (const id of ids) {
      const one = sharedIn(get(), id);
      if (!one) continue;
      const look = isServer(one) ? null : await ask("skills.look", { id, how: howNow() });
      if (!look?.ok || look.value.toSee) left2.push({ kind: one.kind, id });
      else if (await update(one)) done.push(one.title);
    }
    if (done.length > 0) say(`更新了 ${done.length} 个${left2.length > 0 ? `，还有 ${left2.length} 个要你看一眼` : ""}`);
    if (left2.length > 0) lookAtNext(left2);
  }
  async function putBack2(name, done) {
    const computers = done.filter(({ text }) => text === null).map(({ place: place2 }) => place2);
    const answer = await ask("skills.putBack", { name, computers });
    if (!answer.ok) tell("danger", `没有换回来：${answer.text}`);
    else if (told(answer.value, `${name} 没有换回来`)) say(`${name} 换回原来那一份了`);
  }
  async function rearrange(one, how) {
    const isThere3 = told(await during(one.id, "正在改…", () => ask("skills.rearrange", { id: one.id, how }), `没有改 ${one.title} 装在哪`), `${one.title} 没有改好`);
    if (isThere3) say(`${one.title} 改好了`);
    return isThere3;
  }
  async function putBackOwn(one) {
    if (isServer(one)) return putBackServer(one);
    const name = one.title ?? one.name;
    const isThere3 = told(await during(one.key, "正在换回…", () => ask("skills.putBackOwn", { id: one.id }), `没有换回来 ${name}`), `${name} 没有换回来`);
    if (!isThere3) return;
    around2.closeBeside();
    say(`${name} 换回你原来的了`);
  }
  async function putBackServer(one) {
    const done = await during(one.key, "正在换回…", () => ask("skills.putBackServer", { id: one.id }), `没有换回来 ${one.name}`);
    if (!done) return;
    around2.closeBeside();
    if (done.left.length > 0) tell("warn", `${done.left.join("、")} 的配置里没能放回你原来的 ${one.name}。它还存在这台电脑的 ~/.orca-team-sessions/replaced/mcp 里`);
    if (done.lost) around2.openPageDialog("skills", "lostKeys", { name: one.name, ...done.lost });
    else say(`${one.name} 换回你原来的了，新的会话里生效`);
  }
  async function installMany(ids) {
    set({ isPicking: false, picked: [] });
    const [done, left2] = [[], []];
    for (const id of ids) {
      const one = sharedIn(get(), id);
      if (!one || one.here !== "no") continue;
      const how = howNow();
      const look = isServer(one) || !one.isWords ? null : await ask("skills.look", { id, how });
      if (look?.ok && !look.value.toSee && await install(one, { how })) done.push(one.title);
      else left2.push(id);
    }
    if (left2.length > 0) around2.openPageDialog("skills", "many", { ids: left2, done });
    else if (done.length > 1) say(`装好了 ${done.length} 个`);
  }
  async function remove(one) {
    const [isMcp, name] = [isServer(one), one.title ?? one.name];
    const done = await during(one.key, "正在卸载…", async () => await notAsSeen(kindOf2(one), [one.key]) ?? (isMcp ? ask("skills.removeServer", { id: one.id }) : ask("skills.remove", { id: one.id })), `没有卸载 ${name}`);
    if (!told(done, `${name} 没有卸载`)) return null;
    around2.closeBeside();
    if (isServer(one)) {
      const { text, isAllGone, command } = goneWords(name, one.keys.length > 0, done);
      if (isAllGone) say(text);
      else tell("warn", text, void 0, command);
    } else say(`${name} 卸载了`, { name: "撤销", act: () => void putBack2(one.name, done) });
    return done;
  }
  async function removeMany(keys) {
    set({ picked: [] });
    const gone = [];
    for (const one of KINDS4.flatMap((kind) => localOf(get(), kind)).filter(({ key }) => keys.includes(key))) {
      const done = await remove(one);
      if (done) gone.push(done);
    }
    if (gone.length > 1) say([`卸载了 ${gone.length} 个`, othersKeepIt(gone.flat())].filter(Boolean).join("。"));
  }
  return { openInstall, install, freeName, installMany, updateNow, update, updateMany, lookAtNext, putBackOwn, rearrange, remove, removeMany };
}

// src/view/skills/acts-team.ts
function createTeamActs({ get, set, ask, tell, around: around2, say, during, notAsSeen, readSuggestion, readVersions }) {
  const localBy = (key) => KINDS4.flatMap((kind) => localOf(get(), kind)).find((one) => one.key === key);
  const undone = async (work, all) => {
    const answer = await work;
    if (!answer.ok) return tell("danger", `没有撤销：${answer.text}`);
    for (const { id, text } of answer.value.failed) tell("danger", `${all.find((one) => one.id === id)?.title ?? ""} 没有撤销：${text}`);
  };
  async function shareNow(keys) {
    set({ picked: [] });
    const servers = keys.filter((key) => {
      const one = localBy(key);
      return one && isServer(one);
    });
    const skills2 = keys.filter((key) => !servers.includes(key));
    if (skills2.length === 0) return around2.openPageDialog("skills", "cards", { keys: servers });
    const checked = await during(skills2[0], "正在查有没有密码…", () => ask("skills.check", { keys: skills2 }), "没有查成");
    if (checked) around2.openPageDialog("skills", "share", { doubts: checked, servers });
  }
  function saidOf(sent, isUpdate) {
    if (sent.length === 0) return;
    const count = sent.length > 1 ? `${sent.length} 个` : "";
    if (sent.some(({ isPublished }) => !isPublished)) say(`${count}提给 ${deciders(adminsIn(get()))} 了`);
    else say(isUpdate ? "发布新版了" : `发布了${count && ` ${count}`}，全团队都能装`);
  }
  async function stop(all, why) {
    const ids = all.map(({ id }) => id);
    const isOther = (await Promise.all(KINDS4.map((kind) => notAsSeen(kind, all.filter((one) => kindOf2(one) === kind).map(({ id }) => id))))).find((why2) => why2 !== null);
    const answer = isOther ?? await ask("skills.stop", { ids, why });
    if (!answer.ok) return answer.text;
    const { failed: [bad] } = answer.value;
    if (bad) return `${all.find(({ id }) => id === bad.id)?.title ?? ""}：${bad.text}`;
    set({ isPicking: false, picked: [] });
    say(`下架了 ${all.length > 1 ? `${all.length} 个` : all[0].title}`, { name: "撤销", act: () => void undone(ask("skills.again", { ids }), all) });
    return "";
  }
  const takeOff = (ids) => around2.openPageDialog("skills", "takeOff", { ids });
  async function again(id, title) {
    const done = await during(id, "正在放回…", () => ask("skills.again", { ids: [id] }), `${title} 没有放回团队`);
    const [bad] = done?.failed ?? [];
    if (bad) tell("danger", `${title} 没有放回团队：${bad.text}`);
    else if (done) say(`${title} 又在团队里了`);
  }
  async function publish(one) {
    const { id, title, fingerprint, against } = one;
    const done = await during(id, "正在发布…", () => ask("skills.decide", { id, publish: true, fingerprint, against }), `没有发布 ${title}`);
    if (!done) return void readSuggestion(id);
    around2.closeBeside();
    say(`发布了 ${title}，${against > 0 ? "装着的人看得到有新版" : "全团队都能装"}`);
  }
  async function giveBack({ id, title, by }, why) {
    const answer = await ask("skills.decide", { id, publish: false, why });
    if (!answer.ok) tell("danger", `没有退回 ${title}：${answer.text}`);
    else {
      around2.closeBeside();
      say(by ? `退回了，${by.name} 看得到${why && "原因"}` : "退回了，同样的不会再提");
    }
    return answer.ok;
  }
  async function takeBackSuggestion(id) {
    const answer = await ask("skills.takeBackSuggestion", { id });
    if (!answer.ok) tell("danger", answer.text);
    else say("不提了");
  }
  async function goBack({ id, title }, version) {
    const done = await during(`${id} ${version}`, "正在退回…", () => ask("skills.goBack", { id, version }), `没有退回 ${title}`);
    if (!done) return;
    say(`${title} 退回到第 ${version} 版的内容了，装着的人看得到有新版`);
    void readVersions(id);
  }
  return { shareNow, saidOf, stop, takeOff, again, publish, giveBack, takeBackSuggestion, goBack };
}

// src/view/skills/acts-use.ts
function createUseActs({ ask, tell, around: around2 }) {
  async function useOnce({ id, fingerprint, title }) {
    const answer = await ask("skills.once", { id, fingerprint });
    if (!answer.ok) return tell("danger", `没有备好 ${title}：${answer.text}`);
    await around2.handToSession(answer.value);
  }
  async function makePackage({ name, line }) {
    const handing = {
      about: `mcp package ${name}`,
      title: `让大家都能用 ${name}`,
      into: "new",
      words: `我电脑上的 MCP 服务器${name} 只有我能用，现在是这样启动的：
${line}

把它做成同事也能装的包（npm 或 PyPI，看它是用什么写的），写死的路径改成参数，密钥从环境变量读。做好以后告诉我怎么发布、发布以后用哪条命令启动。发布之前先问我。`
    };
    await around2.handToSession(handing);
  }
  async function showFolder(key, file) {
    const answer = await ask("skills.showFolder", { key, ...file && { file } });
    if (!answer.ok) tell("warn", answer.text);
  }
  return { useOnce, makePackage, showFolder };
}

// src/view/skills/acts.ts
function createActs(needs) {
  const base = createBase(needs);
  return { ...base, ...createUseActs(base), ...createInstallActs(base), ...createTeamActs(base) };
}

// src/view/skills/files.ts
var FIRST2 = 10;
function Words2({ file: { path, text, isCut, size }, more }) {
  const [isWhole2, setWhole] = G(false);
  const [rest, setRest] = G({ text: "", isEnd: !isCut, isReading: false, trouble: "" });
  if (text === null) return fe`<div class="skills-words">${`不是文字，${sizeWords(size)}，这里看不了`}</div>`;
  const all = text + rest.text;
  const lines = all.split("\n");
  const isLong2 = lines.length > FIRST2;
  const go = async () => {
    setRest({ ...rest, isReading: true, trouble: "" });
    const answer = await more(path, all.length);
    setRest(answer.ok ? { text: rest.text + answer.value.text, isEnd: answer.value.isEnd, isReading: false, trouble: "" } : { ...rest, isReading: false, trouble: answer.text });
  };
  return fe`
    <pre class="skills-words">${isWhole2 || !isLong2 ? all : lines.slice(0, FIRST2).join("\n")}</pre>
    ${isLong2 && fe`<button class="skills-end" onClick=${() => setWhole(!isWhole2)}>${isWhole2 ? "收起" : rest.isEnd ? `展开到底（还有 ${lines.length - FIRST2} 行）` : "展开"}</button>`}
    ${(isWhole2 || !isLong2) && !rest.isEnd && fe`<button class="skills-end" disabled=${rest.isReading} onClick=${() => void go()}>${rest.isReading ? "正在读…" : "后面还有，接着看"}</button>`}
    ${rest.trouble && fe`<div class="small dangerfg inset" role="alert">${rest.trouble}</div>`}`;
}
function FileList({ files, more, opens = (nth) => nth === 0 }) {
  return fe`<div class="skills-files">${files.map((file, nth) => fe`<${OneFile} key=${file.path} file=${file} more=${more} isFirstOpen=${opens(nth, file)} />`)}</div>`;
}
function OneFile({ file, more, isFirstOpen }) {
  const { path, runs: runs2, size, text, isCut } = file;
  const [isOpen3, setOpen] = G(isFirstOpen);
  return fe`
    <div class="skills-file">
      <button class="skills-name" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>
        <span class="mono cut grow" title=${path}>${path}</span>${runs2 && fe`<${Tag} tone="warn">会运行<//>`}<span class="tiny muted">${text === null || isCut ? sizeWords(size) : `${text.split("\n").length} 行`}</span><${Down} /></button>
      ${isOpen3 && fe`<${Words2} file=${file} more=${more} />`}
    </div>`;
}
function Changes({ changes }) {
  return fe`<div class="skills-files">${changes.map(({ path, how, runs: runs2, lines, isCut }) => fe`
    <div key=${path} class="skills-file">
      <div class="skills-name"><span class="mono cut grow" title=${path}>${path}</span>${runs2 && fe`<${Tag} tone="warn">会运行<//>`}<span class="tiny muted">${how}</span></div>
      ${lines.length > 0 && fe`<div class="skills-words skills-diff">${lines.map((line, nth) => fe`<div key=${nth} class=${line[0] === "+" ? "plus" : line[0] === "-" ? "minus" : ""}>${line}</div>`)}${isCut && fe`<div class="muted">…（还有更多，全文在下面）</div>`}</div>`}
    </div>`)}</div>`;
}

// src/view/skills/how.ts
var isComplete = ({ agents }) => agents === "all" || agents.length > 0;
function HowFields(given) {
  const { state: { choices }, acts } = given.own;
  J(() => {
    if (!choices.reading) void acts.readChoices();
  }, []);
  if (choices.value) return fe`<${Fields} ...${given} all=${choices.value} />`;
  return choices.failure ? fe`<${Problem} what="不知道能装到哪里" why=${choices.failure.text}><button class="btn sm" disabled=${choices.reading} onClick=${() => void acts.readChoices()}>重新读取</button><//>` : fe`<${Waiting} rows=${3} what="能装到哪里" />`;
}
function Fields({ own: { acts }, all, kind, how, onPick, from: from2, isMoving = false }) {
  const { agents, where, computers } = how;
  const project2 = typeof where === "object" ? where : null;
  const [isInGit, setInGit] = G(false);
  J(() => {
    setInGit(false);
    if (project2) void acts.ask("skills.isInGit", { workspaceId: project2.workspaceId }).then((answer) => setInGit(answer.ok && answer.value));
  }, [project2?.workspaceId]);
  const put = (change) => onPick({ ...how, ...change });
  const place2 = project2 ? all.workspaces.find(({ id }) => id === project2.workspaceId)?.place : computers[0];
  const computer = all.computers.find((one) => one.place === place2) ?? all.computers[0];
  const isFirst = (one, other) => Number(other) - Number(one);
  const can = computer.agents.filter((one) => kind === "skill" || computer.withServers.includes(one.kind)).toSorted((one, other) => isFirst(one.kind === from2?.agent, other.kind === from2?.agent));
  const workspaces = all.workspaces.filter(({ place: at }) => kind === "skill" || all.computers.some((one) => one.place === at && one.withServers.length > 0)).toSorted((one, other) => isFirst(one.id === from2?.workspaceId, other.id === from2?.workspaceId));
  const flip = (agent) => {
    const now = agents === "all" ? can.map((one) => one.kind) : agents;
    const next = now.includes(agent) ? now.filter((one) => one !== agent) : [...now, agent];
    put({ agents: can.every((one) => next.includes(one.kind)) ? "all" : next });
  };
  const toggle = (at) => {
    const next = computers.includes(at) ? computers.filter((one) => one !== at) : [...computers, at];
    if (next.length > 0) put({ computers: next });
  };
  const nameOf6 = (at) => all.computers.find((one) => one.place === at)?.name ?? at;
  return fe`
    ${where !== "once" && fe`
      <${Field} label="给哪些 AI" isWrong=${!isComplete(how)} about=${isComplete(how) ? null : "至少选一种"}>
        <div class="skills-ticks" role="group" aria-label="给哪些 AI">${can.map(({ kind: one, name }) => fe`<${Tick} key=${one} on=${agents === "all" || agents.includes(one)} title=${name} onChange=${() => flip(one)} />`)}</div>
      <//>`}
    <${Field} label="装在哪">
      <div role="radiogroup" aria-label="装在哪">
        <${Choice} on=${where === "everywhere"} title="所有项目" about="以后每个会话都能用" onPick=${() => put({ where: "everywhere" })} />
        ${workspaces.length > 0 && fe`<${Choice} on=${project2 !== null} title="只这个项目" about="只在选的项目里能用" onPick=${() => put({ where: project2 ?? { workspaceId: workspaces[0].id, git: "mine" } })} />`}
        ${!isMoving && fe`<${Choice} on=${where === "once"} title="只这一次" about=${kind === "mcp" ? "只给新开的一个 Claude 终端" : "不装，只带进一个会话"} onPick=${() => put({ where: "once" })} />`}
      </div>
      ${project2 && fe`
        <${Picker} label="哪个项目" value=${project2.workspaceId} pick=${(workspaceId) => put({ where: { ...project2, workspaceId } })} find="搜项目"
          groups=${[{ title: "", options: workspaces.map(({ id, name, project: of, place: at }) => ({ id, name: of, more: [name !== of && name, at !== "local" && nameOf6(at)].filter(Boolean).join(" · ") || void 0 })) }]} />
        ${isInGit && fe`<${Tick} on=${project2.git === "code"} title="跟着代码一起给大家" about="会出现在 Git 的改动里；不勾就只有你有" onChange=${(isOn) => put({ where: { ...project2, git: isOn ? "code" : "mine" } })} />`}`}
    <//>
    ${where === "everywhere" && all.computers.length > 1 && fe`
      <${Field} label="哪台电脑">
        <div class="skills-ticks" role="group" aria-label="哪台电脑">${all.computers.map(({ place: at, name, isReady: isReady2, why }) => fe`<${Tick} key=${at} on=${computers.includes(at)} title=${name} about=${isReady2 ? void 0 : why} disabled=${!isReady2 && !computers.includes(at)} onChange=${() => toggle(at)} />`)}</div>
      <//>`}
    <div class="small muted">${isComplete(how) && whatFollows(how, all, kind)}</div>`;
}

// src/view/skills/server-dialogs.ts
var valueOf = (event) => event.target.value;
var isInCode = (how) => typeof how.where === "object" && how.where.git === "code";
var openWords = (card) => Object.entries(card.given).map(([name, value]) => `${name}=${value}`).join("，");
function WhatItDoes({ one: { card, line } }) {
  return fe`
    <div class="skills-words">${line}</div>
    ${openWords(card) && fe`<div class="small muted anywhere">带着 ${openWords(card)}</div>`}
    ${card.inside && fe`<div class="small muted">在公司网络里，或者连着 VPN 才通。</div>`}`;
}
function Keys({ keys, owner, values, onChange, about }) {
  return fe`
    ${keys.map(({ name, how }) => fe`
      <${Field} key=${name} label=${name} about=${`${owner}：${how}`}>
        <input class="input" type="password" autocomplete="off" placeholder="粘贴你自己的" aria-label=${name} value=${values[name] ?? ""} onInput=${(event) => onChange({ ...values, [name]: valueOf(event) })} />
      <//>`)}
    ${keys.length > 0 && about && fe`<div class="small muted">${about}</div>`}`;
}
function HowItWent({ own: { acts }, one, done }) {
  const [isCopied, setCopied] = G(false);
  const signIn = async (name) => {
    const key = (await acts.ask("skills.servers").then((answer2) => answer2.ok ? answer2.value.local : [])).find((each) => each.name === name && each.inOrca)?.key;
    const answer = key ? await acts.ask("skills.signIn", { key }) : null;
    if (answer?.ok) acts.openLink(answer.value.address);
    else acts.tell("warn", answer?.text ?? "到 Orca 的“设置 → MCP 服务器”里点它的“登录”");
  };
  const line = (isGood, words) => fe`<div class="skills-line"><span class=${isGood ? "okfg" : "dangerfg"}>${isGood ? "✓" : "✗"}</span><span class="grow anywhere">${words}</span></div>`;
  return fe`
    ${done.map(({ place: place2, computer, put, tried, name, text, note: note2 }) => fe`
      <div key=${place2}>
        ${done.length > 1 && fe`<div class="small muted">${computer}</div>`}
        ${text && line(false, text)}
        ${note2 && line(false, note2)}
        ${tried && line(triedWords(tried).isGood, tried.kind === "works" ? `${one.card.type === "command" ? "启动了" : "连上了"}，${triedWords(tried).text}` : triedWords(tried).text)}
        ${put?.way === "orca" && line(true, `加进了 Orca 的 MCP 列表${name === one.name ? "" : `，叫 ${name}`}，Orca 里的 AI 都能用`)}
        ${put?.way === "files" && line(true, `写进了 ${put.agents.join("、")} 自己的配置${name === one.name ? "" : `，叫 ${name}`}`)}
        ${put?.way === "files" && put.skipped.map(({ agent, why }) => line(false, `${agent}：${why}`))}
        ${put?.way === "once" && line(true, "在新开的终端里，这一个 Claude 有它")}
        ${put?.way === "paste" && fe`<${Hint} tone="warn" act=${fe`<button class="btn sm" onClick=${() => setCopied(copy(put.text))}>${isCopied ? "已复制" : "复制"}</button>`}>这台电脑上的 Orca 还没有这样的列表。把这一段粘贴到 Orca 的“设置 → MCP 服务器 → 自定义服务器”，把尖括号里的换成你的密钥：<pre class="skills-words">${put.text}</pre><//>`}
        ${put && tried?.kind === "login" && fe`<${Hint} tone="warn" act=${fe`<button class="btn sm" onClick=${() => void signIn(name)}>登录</button>`}>还要登录一次，用你自己的账号。<//>`}
      </div>`)}`;
}
function LostKeys({ app, about }) {
  const { name, line, keys } = about;
  const [isCopied, setCopied] = G(false);
  return fe`
    <${Dialog} title=${`${name}：还差一步`} onClose=${app.acts.closeDialog} foot=${fe`<button class="btn" onClick=${() => setCopied(copy(line))}>${isCopied ? "已复制" : "复制"}</button><button class="btn pri" onClick=${app.acts.closeDialog}>知道了</button>`}>
      <div>团队的已经拿掉了。你原来那个在 Orca 的列表里，填过的 ${keys.join("、")} 只有 Orca 知道，现在没有了。到 Orca 的“设置 → MCP 服务器 → 自定义服务器”照这样加上，再填一次：</div>
      <div class="skills-words mt8">${line}</div>
    <//>`;
}
function AddServer({ app, own, about }) {
  const { id, how: first2, from: from2, isMoving = false } = about;
  const { state, acts } = own;
  const { shown: shown3, changed, look } = useShown(sharedIn(state, id));
  const [how, setHow] = G(first2);
  const [values, setValues] = G({});
  const [isGoing, setGoing] = G(false);
  const [text, setText] = G("");
  const [clash, setClash] = G(null);
  const [keeps, setKeeps] = G("both");
  const [isFinal, setFinal] = G(false);
  const [done, setDone] = G(null);
  J(() => {
    let isStill = true;
    if (!isMoving && isComplete(how)) void acts.ask("skills.serverName", { id, how }).then((answer) => {
      if (isStill) setClash(answer.ok ? answer.value : null);
    });
    return () => {
      isStill = false;
    };
  }, [id, JSON.stringify(how)]);
  if (!shown3) return fe`<${NotThere2} app=${app} />`;
  const { card, owner } = shown3;
  const isOnlyNames = isInCode(how);
  const isLacking = !isOnlyNames && card.keys.some(({ name }) => !values[name]?.trim());
  const isSkipped = clash !== null && keeps === "skip";
  const go = async (anyway = false) => {
    if (isSkipped) return app.acts.closeDialog();
    setGoing(true);
    setText("");
    const answer = await acts.ask("skills.installServer", { id, fingerprint: shown3.fingerprint, values, how, ...clash && (keeps === "replace" ? { replaces: true } : { as: clash.free }), ...anyway && { anyway }, ...isMoving && { moves: true } }, TO_START);
    setGoing(false);
    if (!answer.ok) return setText(answer.text);
    const [only2] = answer.value;
    if (answer.value.length === 1 && !only2.put && only2.tried) {
      setFinal(!mayBePut(only2.tried, true));
      return setText(triedWords(only2.tried).text);
    }
    setValues({});
    setDone(answer.value);
  };
  if (done) {
    const isThere3 = done.some(({ put }) => put);
    return fe`
      <${Dialog} isDrawer title=${`${shown3.title} ${addedWords(done)}`} onClose=${app.acts.closeDialog}
        foot=${isThere3 ? fe`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>` : fe`<${Cancel} app=${app} name="算了" /><button class="btn pri" onClick=${() => setDone(null)}>再试一次</button>`}>
        <${Form}><div><${HowItWent} own=${own} one=${shown3} done=${done} /></div>${isThere3 && fe`<div class="small muted">新的对话马上有。开着的终端要重启，Cursor 要关掉重开。</div>`}<//>
      <//>`;
  }
  const word = isSkipped ? "不装了" : isGoing ? "正在试…" : text ? "再试一下" : how.where === "once" ? "用这一次" : isMoving ? "就这样，并试一下" : "添加并试一下";
  return fe`
    <${Dialog} isDrawer title=${`${isMoving ? "改装法：" : "添加 "}${shown3.title}`} sub=${shown3.about || `${whose(shown3)}，第 ${shown3.version} 版`} filled=${Object.values(values).some(Boolean)} onClose=${app.acts.closeDialog}
      foot=${fe`<${Cancel} app=${app} name=${isMoving ? "取消" : "先不加"} /><button class="btn pri" disabled=${!isSkipped && (isLacking || isGoing || changed !== "" || !isComplete(how))} onClick=${() => void go()}>${word}</button>`}>
      <${Form}>
        <${Changed} changed=${changed} look=${() => {
    setText("");
    look();
  }} />
        <${Field} label=${card.type === "command" ? "会启动这个程序" : "会连到这个地址"}><${WhatItDoes} one=${shown3} /><//>
        ${card.tools !== null && fe`<div class="small muted">它能做 ${card.tools} 件事：${card.toolNames.slice(0, 12).join("、")}${card.toolNames.length > 12 ? " …" : ""}</div>`}
        <${HowFields} own=${own} kind="mcp" how=${how} onPick=${setHow} from=${from2} isMoving=${isMoving} />
        ${clash && fe`<${SameName} name=${clash.taken} free=${clash.free} why=${clash.why} lost=${clash.lost} keeps=${keeps} onPick=${setKeeps} />`}
        ${!isSkipped && fe`<${Keys} keys=${card.keys} owner=${owner} values=${values} onChange=${(next) => {
    setValues(next);
    setText("");
  }}
          about=${isOnlyNames ? "写进项目的只有名字，这里可以不填，只用来试一下。你自己电脑上要设好同名的环境变量，它才用得了。" : goesFurther(how, state.choices.value) ? "存在你选的那台电脑上。送过去之前先加密，团队服务器读不出来。" : "只存在这台电脑上，不会发到团队服务器，别人也看不到。"} />`}
        ${isGoing && fe`<${Going}>正在试：${card.type === "command" ? "启动它，问它能做什么" : "连上去，问它能做什么"}<//>`}
        ${text && fe`<${Problem} what="没通" why=${`${text}。${isFinal && card.keys.length > 0 ? "重新填一个再试。" : ""}`}>${!isFinal && fe`<button class="btn sm" onClick=${() => void go(true)}>先加上，以后再试</button>`}<//>`}
      <//>
    <//>`;
}
function UpdateServer({ app, own: { state, acts }, about }) {
  const { id, rest = [] } = about;
  const one = Q(sharedIn(state, id)).current;
  const [changes, setChanges] = G(null);
  const [isFinal, setFinal] = G(false);
  const [values, setValues] = G({});
  const [text, setText] = G("");
  const [isGoing, setGoing] = G(false);
  J(() => {
    void acts.ask("skills.serverChanges", { id }).then((answer) => answer.ok ? setChanges(answer.value) : setText(answer.text));
  }, [id]);
  if (!one) return fe`<${NotThere2} app=${app} />`;
  const go = async (anyway = false) => {
    setGoing(true);
    setText("");
    const answer = await acts.ask("skills.updateServer", { id, fingerprint: one.fingerprint, values, ...anyway && { anyway } }, TO_START);
    setGoing(false);
    if (!answer.ok) return setText(answer.text);
    const bad = answer.value.find(({ put }) => !put);
    if (bad) {
      setFinal(Boolean(bad.tried && !mayBePut(bad.tried, true)));
      return setText(bad.text ?? (bad.tried ? triedWords(bad.tried).text : "没有换上"));
    }
    acts.lookAtNext(rest);
    for (const { note: note2 } of answer.value) if (note2) acts.tell("warn", `${note2}。`);
    const tried = answer.value[0]?.tried;
    acts.say(`${one.title} 换成新版了${tried ? `，试过，${triedWords(tried).text}` : ""}`);
  };
  const before = [...Map.groupBy(changes?.on ?? [], ({ before: line }) => line)].filter(([line]) => line !== one.line);
  const isOther = before.length > 0;
  return fe`
    <${Dialog} isDrawer title=${`${one.title} 有新版${rest.length > 0 ? `，后面还有 ${rest.length} 个` : ""}`} sub=${`${whose(one)} · ${changes ? `第 ${changes.from} 版 → ` : ""}第 ${one.version} 版`} onClose=${app.acts.closeDialog}
      foot=${fe`<button class="btn" onClick=${() => acts.lookAtNext(rest)}>先不换</button><button class="btn pri" disabled=${!changes || isGoing || changes.newKeys.some(({ name }) => !values[name]?.trim())} onClick=${() => void go()}>${isGoing ? "正在试…" : "更新并试一下"}</button>`}>
      <${Form}>
        ${(changes?.notes ?? []).filter(({ note: note2 }) => note2).map(({ version, note: note2 }) => fe`<div key=${version} class="skills-quote">“${note2}”</div>`)}
        <${Field} label=${`${one.card.type === "command" ? "会启动的命令" : "会连到的地址"}${isOther ? "变了" : ""}`}>
          <div class="skills-words skills-diff">${before.map(([line, on]) => fe`<div key=${line} class="minus">- ${line || "（现在没有，或者被改过了）"}${changes.on.length > 1 ? `　${on.map(({ computer }) => computer).join("、")}` : ""}</div>`)}<div class=${isOther ? "plus" : ""}>${isOther ? "+ " : ""}${one.line}</div></div>
          ${openWords(one.card) && fe`<div class="small muted anywhere">带着 ${openWords(one.card)}</div>`}
        <//>
        ${changes?.isElsewhere && changes.newKeys.length > 0 && fe`<${Hint} tone="warn">${one.card.type === "address" ? "地址变了" : "变的不只是版本：从哪里下载、带的参数或者设置和原来不一样"}，原来填的密钥不会带过去，要再填一次。<//>`}
        ${changes && (changes.newKeys.length > 0 ? fe`<${Keys} keys=${changes.newKeys} owner=${one.owner} values=${values} onChange=${setValues} />` : one.card.keys.length > 0 && fe`<div class="small muted">密钥不用重填。</div>`)}
        ${text && fe`<${Problem} what="没通" why=${`${text}。`}>${changes && !isFinal && fe`<button class="btn sm" onClick=${() => void go(true)}>先换上，以后再试</button>`}<//>`}
      <//>
    <//>`;
}
function ManyServer({ own: { acts }, one, how, onReady }) {
  const [values, setValues] = G({});
  const [isSeen2, setSeen] = useSeen(one.fingerprint);
  const [text, setText] = G("");
  const [clash, setClash] = G(null);
  const [keeps, setKeeps] = G("both");
  const isLacking = !isInCode(how) && one.card.keys.some(({ name }) => !values[name]?.trim());
  J(() => {
    let isStill = true;
    if (isComplete(how)) void acts.ask("skills.serverName", { id: one.id, how }).then((answer) => {
      if (isStill) setClash(answer.ok ? answer.value : null);
    });
    return () => {
      isStill = false;
    };
  }, [one.id, JSON.stringify(how)]);
  const isReady2 = isSeen2 && !isLacking && !(clash && keeps === "skip");
  const install = async () => {
    const answer = await acts.ask("skills.installServer", { id: one.id, fingerprint: one.fingerprint, values, how, ...clash && (keeps === "replace" ? { replaces: true } : { as: clash.free }) }, TO_START);
    if (answer.ok && answer.value.some(({ put }) => put)) return { isThere: true, done: answer.value };
    const bad = answer.ok ? answer.value[0] : null;
    setSeen(false);
    setText(answer.ok ? bad?.text ?? (bad?.tried ? triedWords(bad.tried).text : "没有加上") : answer.text);
    return { isThere: false };
  };
  J(() => {
    onReady(isReady2 ? install : null);
  }, [isReady2, keeps, clash?.free, one.fingerprint, JSON.stringify(values), JSON.stringify(how)]);
  return fe`
    <${Field} label=${one.title}>
      <${WhatItDoes} one=${one} />
      <${Keys} keys=${one.card.keys} owner=${one.owner} values=${values} onChange=${(next) => {
    setValues(next);
    setText("");
  }} />
      ${clash && fe`<${SameName} name=${clash.taken} free=${clash.free} why=${clash.why} lost=${clash.lost} keeps=${keeps} onPick=${setKeeps} />`}
      ${text && fe`<${Problem} what="没通" why=${text} />`}
      <${Tick} on=${isSeen2} title=${one.card.type === "command" ? "看过了，可以启动它" : "看过了，可以连到这个地址"} onChange=${setSeen} />
    <//>`;
}

// src/view/skills/dialogs.ts
var Cancel = ({ app, name = "取消" }) => fe`<button class="btn" onClick=${app.acts.closeDialog}>${name}</button>`;
var NotThere2 = ({ app }) => fe`<${Dialog} title="已经不在了" onClose=${app.acts.closeDialog} foot=${fe`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>`}>它下架了。<//>`;
function useShown(one) {
  const [shown3, setShown] = G(one);
  const changed = one && shown3 && one.fingerprint !== shown3.fingerprint ? "它刚有了新的一版" : "";
  return { shown: shown3, changed, look: () => setShown(one) };
}
var Changed = ({ changed, look }) => changed && fe`<${Hint} tone="warn" act=${fe`<button class="btn sm" onClick=${look}>看现在的</button>`}><b>${changed}。</b>和你看着的不一样了。<//>`;
function useSeen(fingerprint = "") {
  const [seen, setSeen] = G(null);
  return [seen === fingerprint, (isSeen2) => setSeen(isSeen2 ? fingerprint : null)];
}
function useLook(acts, id, how, fingerprint = "") {
  const of = JSON.stringify([id, fingerprint, how]);
  const [state, setState] = G({ of: "", look: null, trouble: "" });
  J(() => {
    let isStill = true;
    if (!isComplete(how)) return;
    const asked3 = how.where === "once" ? { ...how, where: "everywhere" } : how;
    void acts.ask("skills.look", { id, how: asked3 }).then((answer) => {
      if (isStill) setState(answer.ok ? { of, look: answer.value, trouble: "" } : { of, look: null, trouble: answer.text });
    });
    return () => {
      isStill = false;
    };
  }, [of]);
  return state.of === of ? state : { look: null, trouble: "" };
}
var seenOf = ({ clashes }) => Object.fromEntries(clashes.map(({ place: place2, clash }) => [place2, clash.mark]));
var inTheWay = (look) => look?.clashes.filter(({ clash }) => clash.state === "other" || clash.state === "changed") ?? [];
function SameName({ name, folders, free, why = "", lost = [], keeps, onPick }) {
  return fe`
    <${Field} label=${`你已经有一个叫 ${name} 的`}>
      ${folders && fe`<div class="tiny muted mono anywhere">${folders}</div>`}
      <div role="radiogroup" aria-label=${`已经有一个叫 ${name} 的`}>
        <${Choice} on=${keeps === "skip"} title="不装" about="留着你原来那份" onPick=${() => onPick("skip")} />
        <${Choice} on=${keeps === "both"} title="两个都留" about=${free ? `团队的这份叫 ${free}` : "正在找一个空着的名字…"} onPick=${() => onPick("both")} />
        <${Choice} on=${keeps === "replace"} title="换掉" about=${why ? `不能换掉：${why}` : `你那份存着，在它的 ⋯ 里能换回来${lost.length > 0 ? `。只是 ${lost.join("、")} 要重新填` : ""}`} disabled=${why !== ""} onPick=${() => onPick("replace")} />
      </div>
    <//>`;
}
function whatRuns(one, look) {
  const files = look?.files.filter((file) => file.runs || one.runsAtOnce && file.path === "SKILL.md") ?? [];
  return look && !look.runs && files.length === 0 && !one.asksNothingFor ? null : { files: files.length > 0 ? files : look?.files ?? [] };
}
function Install({ app, own, about }) {
  const { id, how: first2, from: from2, isMoving = false } = about;
  const { state, acts } = own;
  const { shown: one, changed, look: lookAgain } = useShown(sharedIn(state, id));
  const [how, setHow] = G(first2);
  const [keeps, setKeeps] = G("both");
  const [isSeen2, setSeen] = useSeen(one?.fingerprint);
  const [free, setFree] = G("");
  const { look, trouble } = useLook(acts, id, how, one?.fingerprint);
  const isOnce = how.where === "once";
  const clashes = isOnce || isMoving ? [] : inTheWay(look);
  const isClash = clashes.length > 0;
  J(() => {
    let isStill = true;
    setFree("");
    if (isClash && one) void acts.freeName(id, one.name, how).then((name) => {
      if (isStill) setFree(name);
    });
    return () => {
      isStill = false;
    };
  }, [id, isClash, JSON.stringify(how)]);
  if (!one) return fe`<${NotThere2} app=${app} />`;
  const blocked = isOnce || isMoving ? [] : look?.clashes.filter(({ clash }) => clash.state === "blocked") ?? [];
  const runs2 = isMoving ? null : whatRuns(one, look);
  const isSkipped = isClash && keeps === "skip";
  const doing = state.doing[id];
  const cannot = !isComplete(how) || Boolean(doing) || !isMoving && (!look || blocked.length > 0 || changed !== "" || runs2 !== null && !isSeen2 || isClash && keeps === "both" && !free);
  const go = async () => {
    if (isSkipped) return app.acts.closeDialog();
    if (isMoving) return void (await acts.rearrange(one, how) && app.acts.closeDialog());
    if (isOnce) {
      app.acts.closeDialog();
      return acts.useOnce(one);
    }
    if (await acts.install(one, { how, ...isClash && keeps === "both" ? { as: free } : { ...isClash && { replaces: true }, seen: look ? seenOf(look) : void 0 } })) app.acts.closeDialog();
  };
  const word = isSkipped ? "不装了" : isMoving ? "就这样" : isOnce ? "用这一次" : isClash && keeps === "replace" ? "换掉并安装" : "安装";
  return fe`
    <${Dialog} isDrawer title=${`${isMoving ? "改装法：" : "安装 "}${one.title}`} sub=${one.about || `${whose(one)}，第 ${one.version} 版`} onClose=${app.acts.closeDialog}
      foot=${fe`<${Cancel} app=${app} name=${isMoving ? "取消" : "先不装"} /><button class="btn pri" disabled=${!isSkipped && cannot} onClick=${() => void go()}>${doing ?? word}</button>`}>
      <${Form}>
        ${!isMoving && fe`<${Changed} changed=${changed} look=${lookAgain} />`}
        <${HowFields} own=${own} kind="skill" how=${how} onPick=${setHow} from=${from2} isMoving=${isMoving} />
        ${!isMoving && trouble && fe`<${Problem} what="现在装不了" why=${trouble} />`}
        ${blocked.map(({ place: place2, name, clash }) => fe`<${Problem} key=${place2} what=${place2 === "local" && blocked.length === 1 ? "这里装不了" : `${name} 上装不了`} why=${clash.why} />`)}
        ${isClash && fe`<${SameName} name=${one.name} folders=${clashes.map(({ clash }) => clash.folders.join("、")).join("；")} free=${free} keeps=${keeps} onPick=${setKeeps} />`}
        ${!isOnce && !isMoving && look?.others.map(({ text }, nth) => fe`<div key=${nth} class="small muted">${text}</div>`)}
        ${!isMoving && isComplete(how) && !look && !trouble && fe`<${Going}>正在读里面的文件<//>`}
        ${look && runs2 && !isSkipped && fe`
          <${Field} label="它会在你电脑上运行东西，先看一眼" about=${one.asksNothingFor && `用这些工具时不会问你：${one.asksNothingFor}`}>
            <${FileList} files=${runs2.files} more=${acts.moreOf({ id })} />
            <${Tick} on=${isSeen2} title="我看过了，知道它会运行这些" onChange=${setSeen} />
          <//>`}
      <//>
    <//>`;
}
function Update({ app, own, about }) {
  const { id, rest = [] } = about;
  const { state, acts } = own;
  const { shown: one, changed, look: lookAgain } = useShown(sharedIn(state, id));
  const isEdited = state.skills.value?.local.some((each) => each.id === id && (each.isEdited || each.state === "edited")) ?? false;
  const [isSeen2, setSeen] = useSeen(one?.fingerprint);
  const { look, trouble } = useLook(acts, id, acts.howNow(), one?.fingerprint);
  if (!one) return fe`<${NotThere2} app=${app} />`;
  const inFull2 = look?.files.filter(({ path }) => look.changes === null || look.changes.some((each) => each.path === path && each.isCut)) ?? [];
  const isToBeSeen = Boolean(look?.runs);
  const doing = state.doing[id];
  const go = async () => {
    if (await acts.update(one, isEdited)) acts.lookAtNext(rest);
  };
  return fe`
    <${Dialog} isDrawer title=${`${one.title} 有新版${rest.length > 0 ? `，后面还有 ${rest.length} 个` : ""}`} sub=${`${whose(one)} · ${look?.from ? `第 ${look.from} 版 → ` : ""}第 ${one.version} 版`} onClose=${app.acts.closeDialog}
      foot=${fe`<button class="btn" onClick=${() => acts.lookAtNext(rest)}>先不换</button><button class="btn pri" disabled=${!look || Boolean(doing) || changed !== "" || isToBeSeen && !isSeen2} onClick=${() => void go()}>${doing ?? "更新"}</button>`}>
      <${Form}>
        <${Changed} changed=${changed} look=${lookAgain} />
        ${trouble && fe`<${Problem} what="现在更新不了" why=${trouble} />`}
        ${!look && !trouble && fe`<${Going}>正在比和你这份差在哪<//>`}
        ${(look?.notes ?? []).filter(({ note: note2 }) => note2).map(({ version, note: note2 }) => fe`<div key=${version} class="skills-quote">“${note2}”</div>`)}
        ${look?.changes && look.changes.length > 0 && fe`<${Field} label="改了什么"><${Changes} changes=${look.changes} /><//>`}
        ${look?.changes?.length === 0 && fe`<div class="small muted">和你这份一样。</div>`}
        ${look?.changes === null && fe`<${Hint} tone="warn">读不到旧的那份，没法比出改了什么。新版里的文件都在下面。<//>`}
        ${look && inFull2.length > 0 && fe`<${Field} label=${look.changes ? "改得多的，看全文" : "里面的文件"}><${FileList} files=${inFull2} more=${acts.moreOf({ id })} /><//>`}
        ${isEdited && fe`<${Hint}>你改过这一份。更新以后它存着，在 ⋯ 里点“换回我原来的”就回来；不想换，点“先不换”。<//>`}
        ${isToBeSeen && fe`<${Field} label=${look.runs}><${Tick} on=${isSeen2} title="改过的地方我看过了" onChange=${setSeen} /><//>`}
      <//>
    <//>`;
}
function Many({ app, own, about }) {
  const { ids, done } = about;
  const { state, acts } = own;
  const [how, setHow] = G(acts.howNow());
  const [ready, setReady] = G({});
  const [isGoing, setGoing] = G(false);
  const [open, setOpen] = G([]);
  const [isIn, setIn] = G([]);
  const all = ids.map((id) => sharedIn(state, id)).filter((one) => one !== void 0 && one.here === "no" && !isIn.includes(one.id));
  const isReady2 = Object.keys(ready).filter((id) => all.some((one) => one.id === id));
  const hasServers = all.some(isServer);
  const go = async () => {
    setGoing(true);
    const [still, went] = [[...open], []];
    for (const id of isReady2) {
      const one = all.find((each) => each.id === id);
      const { isThere: isThere3, done: put } = await ready[id]();
      if (!isThere3) continue;
      went.push(id);
      if (put && !isUsable(put)) still.push({ one, done: put });
    }
    setGoing(false);
    setIn((before) => [...before, ...went]);
    setOpen(still);
    if (still.length === 0 && went.length === all.length) app.acts.closeDialog();
  };
  const settle = (id) => (install) => setReady((now) => {
    const { [id]: _2, ...others } = now;
    return install ? { ...others, [id]: install } : others;
  });
  return fe`
    <${Dialog} isDrawer title=${all.length === 0 && open.length > 0 ? `加上了，${open.length} 个还差一步` : done.length + open.length > 0 ? `还有 ${all.length} 个要你看一下` : `${all.length} 个要你看一下`} sub=${done.length > 0 && `已经装好了：${done.join("、")}`} filled=${isReady2.length > 0} onClose=${app.acts.closeDialog}
      foot=${fe`<${Cancel} app=${app} name=${all.length === 0 ? "好了" : `跳过这 ${all.length - isReady2.length} 个`} />${all.length > 0 && fe`<button class="btn pri" disabled=${isReady2.length === 0 || isGoing || !isComplete(how)} onClick=${() => void go()}>${isGoing ? "正在安装…" : `安装${isReady2.length > 0 ? `这 ${isReady2.length} 个` : ""}`}</button>`}`}>
      <${Form}>
        ${open.map(({ one, done: went }) => fe`<${Field} key=${one.id} label=${one.title}><${HowItWent} own=${own} one=${one} done=${went} /><//>`)}
        ${all.length > 0 && fe`<${HowFields} own=${own} kind=${hasServers ? "mcp" : "skill"} how=${how} onPick=${setHow} isMoving />`}
        ${all.map((one) => isServer(one) ? fe`<${ManyServer} key=${one.id} own=${own} one=${one} how=${how} onReady=${settle(one.id)} />` : fe`<${ManySkill} key=${one.id} own=${own} one=${one} how=${how} onReady=${settle(one.id)} />`)}
      <//>
    <//>`;
}
function ManySkill({ own: { acts }, one, how, onReady }) {
  const [isSeen2, setSeen] = useSeen(one.fingerprint);
  const { look, trouble } = useLook(acts, one.id, how, one.fingerprint);
  const clashes = inTheWay(look);
  const why = trouble || look?.clashes.find(({ clash }) => clash.state === "blocked")?.clash.why || "";
  J(() => {
    onReady(isSeen2 && look && !why ? async () => ({ isThere: await acts.install(one, { how, ...clashes.length > 0 && { replaces: true }, seen: seenOf(look) }) }) : null);
  }, [isSeen2, look, why, one.fingerprint, JSON.stringify(how)]);
  return fe`
    <${Field} label=${one.title} about=${why || (look ? `${look.toSee || "看一眼里面的文件"}${clashes.length > 0 ? "，会换掉，你那份存到旁边" : ""}` : "正在读里面的文件…")} isWrong=${why !== ""}>
      ${look && fe`<${FileList} files=${look.files.filter(({ runs: runs2, path }) => runs2 || path === "SKILL.md")} more=${acts.moreOf({ id: one.id })} opens=${() => false} />`}
      ${!why && fe`<${Tick} on=${isSeen2} title="看过了，装上它" onChange=${setSeen} />`}
    <//>`;
}

// src/view/skills/menus.ts
var group = (...entries) => entries.filter((entry) => Boolean(entry));
function menuOf(own, app, what) {
  const [kind, side, id] = [...what.split(" ").slice(0, 2), what.split(" ").slice(2).join(" ")];
  const local = localOf(own.state, kind).find((one2) => side === "local" ? one2.key === id : one2.id === id);
  const shared = teamOf(own.state, kind).find((one2) => one2.id === (side === "local" ? local?.id : id));
  const one = side === "local" ? local : shared;
  if (!one) return null;
  const groups = side === "local" ? ofLocal(own, local, shared) : ofShared(own, shared, local);
  return { label: one.title ?? one.name, groups: groups.filter((entries) => entries.length > 0) };
}
function ofLocal({ state, acts }, one, shared) {
  const isAway3 = one.key.startsWith("away ");
  const isAdmin2 = isAdminIn2(state);
  return [
    group(shared && moves(acts, one, shared), one.hasOwn && putsBack(acts, one)),
    group(
      ["none", "returned", "changed"].includes(one.state) && { label: giveWord(isAdmin2, one.state === "changed"), act: () => void acts.shareNow([one.key]) },
      // Somebody who has made it better, or goes on with what is no longer in the team.
      !isServer(one) && !isAway3 && (one.state === "edited" || one.state === "stopped" || one.isEdited) && { label: isAdmin2 ? "发布我改的这份" : "把我改的提给管理员", act: () => void acts.shareNow([one.key]) },
      (one.state === "suggested" || one.state === "returned") && { label: "不提了", act: () => void acts.takeBackSuggestion(one.suggestion) },
      !isAway3 && { label: isServer(one) ? "打开配置文件" : "打开文件夹", act: () => void acts.showFolder(one.key), ...isServer(one) && one.inOrca && one.agents.length === 0 && { why: "它在 Orca 自己的列表里：Orca 的“设置 → MCP 服务器”" } },
      { label: "复制名字", copies: one.name }
    ),
    group(shared && isAdmin2 && takenOff(acts, shared)),
    group(canRemove(one) && removed(acts, one))
  ];
}
function ofShared({ state, acts }, one, local) {
  return [
    group(local && moves(acts, local, one), local?.hasOwn && putsBack(acts, local)),
    group({ label: "复制名字", copies: one.name }),
    group(isAdminIn2(state) && takenOff(acts, one)),
    group(local && canRemove(local) && removed(acts, local))
  ];
}
function withInstalled({ state, acts }, one) {
  const local = localOf(state, kindOf2(one)).find(({ id }) => id === one.id);
  return local && canRemove(local) ? group(removed(acts, local), moves(acts, local, one)) : [];
}
var moves = (acts, one, shared) => canRemove(one) && one.state !== "stopped" && { label: "改装法…", act: () => acts.openInstall(shared, { how: one.how ?? acts.howNow(), isMoving: true }) };
var putsBack = (acts, one) => ({ label: "换回我原来的", act: () => void acts.putBackOwn(one) });
function removed(acts, one) {
  const computers = [...new Set(one.lines.map(({ computer }) => computer))];
  return { label: computers.length > 1 ? `从 ${computers.length} 台电脑卸载` : `从${computers[0] ?? "这台电脑"}卸载`, danger: true, act: () => void acts.remove(one) };
}
var takenOff = (acts, one) => !one.isTeams && { label: "下架…", danger: true, act: () => acts.takeOff([one.id]) };

// src/view/skills/lists.ts
var ASK_EVERY = 6e4;
var GROUPS = [{ ids: ["own", "can", "shared"], name: "你自己的" }, { ids: ["team"], name: "团队的" }, { ids: ["source"], name: "从别处装来的" }];
var KindSign = ({ kind }) => kind === "mcp" ? fe`<span class="skills-sign"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" /></svg></span>` : fe`<span class="skills-sign"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16v4M17 18h4" /></svg></span>`;
var from = (one) => one.isTeams ? ofTeam.text : one.owner;
var matches2 = (find, one) => {
  const words = find.trim().toLowerCase();
  return words === "" || [one.name, one.title ?? "", one.about, one.owner ?? "", typeof one.by === "object" ? one.by?.name ?? "" : ""].some((text) => text.toLowerCase().includes(words));
};
var ofFilter = ({ filter }) => KINDS4.filter((kind) => filter === "all" || filter === kind);
var localsIn = (state) => ofFilter(state).flatMap((kind) => localOf(state, kind)).filter((one) => matches2(state.find, one));
var teamIn = (state) => ofFilter(state).flatMap((kind) => teamOf(state, kind)).filter((one) => matches2(state.find, one)).toSorted((one, other) => Number(other.isTeams) - Number(one.isTeams));
var canPick = (one, isAdmin2) => !one.isTeams && (isAdmin2 || one.here === "no");
function Tools({ own: { state, acts }, half }) {
  const side = half;
  if (side === "admin") return null;
  const { find, filter, isPicking } = state;
  const word = side === "team" ? "搜团队的：名字、做什么、分享者" : "搜这台电脑上的";
  const kinds = [{ id: "skill", name: "只看技能" }, { id: "mcp", name: "只看 MCP" }];
  return fe`
    <${SearchTool} name=${word} hint=${word} words=${find} onType=${(words) => acts.find(words)} />
    <${FilterTool} hint="只看技能，或者只看 MCP" clear=${fe`<button class="btn sm ghost" onClick=${() => acts.narrow("all")}>都看</button>`}
      choices=${[{ title: "哪一类", value: filter === "all" ? void 0 : filter, all: kinds, pick: (id) => acts.narrow(id ?? "all") }]} />
    <${MenuButton} label="更多操作" items=${() => [isPicking ? { label: "不选了", act: acts.stopPicking } : { label: side === "team" ? "选几个一起装…" : "选几个一起弄…", act: acts.startPicking }]} />`;
}
function Head({ own, half }) {
  const { state, acts } = own;
  const { said, isPicking } = state;
  return fe`
    ${isPicking && half === "local" && fe`<${LocalBar} own=${own} />`}
    ${isPicking && half === "team" && fe`<${TeamBar} own=${own} />`}
    ${said && fe`<div role="status"><${Hint} act=${said.way && fe`<button class="btn sm" onClick=${() => {
    acts.unsay();
    said.way.act();
  }}>${said.way.name}</button>`}>${said.text}<//></div>`}`;
}
function Bar({ count, onClose, children }) {
  return fe`<div class="skills-bar" role="region" aria-label="选了的"><span class="small muted">选了 ${count} 个</span><div class="skills-acts">${children}<button class="btn sm ghost" onClick=${onClose}>不选了</button></div></div>`;
}
var Several = ({ name, of, act, isMain = false }) => of.length > 0 && fe`<button class=${`btn sm ${isMain ? "pri" : ""}`} onClick=${act}>${name} ${of.length} 个</button>`;
function LocalBar({ own: { state, acts } }) {
  const all = KINDS4.flatMap((kind) => localOf(state, kind)).filter(({ key }) => state.picked.includes(key));
  const isAdmin2 = isAdminIn2(state);
  const [update, share, remove] = [all.filter((one) => one.state === "update"), all.filter((one) => ["none", "changed", "returned"].includes(one.state)), all.filter(canRemove)];
  const stop = isAdmin2 ? all.filter((one) => ["shared", "changed"].includes(one.state)) : [];
  return fe`
    <${Bar} count=${all.length} onClose=${acts.stopPicking}>
      <${Several} name="更新" of=${update} act=${() => void acts.updateMany(update.flatMap(({ id }) => id ?? []))} />
      <${Several} name=${giveWord(isAdmin2, share.length > 0 && share.every((one) => one.state === "changed"))} of=${share} act=${() => void acts.shareNow(share.map(({ key }) => key))} isMain />
      <${Several} name="下架" of=${stop} act=${() => acts.takeOff(stop.flatMap(({ id }) => id ?? []))} />
      <${Several} name="卸载" of=${remove} act=${() => void acts.removeMany(remove.map(({ key }) => key))} />
    <//>`;
}
function TeamBar({ own: { state, acts } }) {
  const chosen = teamIn(state).filter(({ id }) => state.picked.includes(id));
  const missing2 = chosen.filter(({ here }) => here === "no");
  return fe`
    <${Bar} count=${chosen.length} onClose=${acts.stopPicking}>
      ${isAdminIn2(state) && fe`<${Several} name="下架" of=${chosen} act=${() => acts.takeOff(chosen.map(({ id }) => id))} />`}
      <${Several} name="安装" of=${missing2} act=${() => void acts.installMany(missing2.map(({ id }) => id))} isMain />
    <//>`;
}
var UpdateAll = ({ acts, ids }) => ids.length > 1 && fe`<button class="link small" onClick=${() => void acts.updateMany(ids)}>全部更新</button>`;
function Body2({ app, own, half }) {
  const { state, acts } = own;
  J(() => {
    const asking = setInterval(() => acts.heard(), ASK_EVERY);
    return () => clearInterval(asking);
  }, []);
  const reads = [state.skills, state.servers];
  const bad = reads.find(({ failure }) => failure);
  const isNothingRead = reads.every(({ value }) => value === null);
  const problem = bad && fe`
    <${Problem} what=${isNothingRead ? "技能列表没读出来" : "没有读全，下面可能是旧的"} why=${bad.failure.text}><button class="btn sm" disabled=${reads.some(({ reading }) => reading)} onClick=${() => void acts.read()}>重新读取</button><//>`;
  if (isNothingRead) return problem || fe`<${Waiting} rows=${6} what="技能" />`;
  const List2 = half === "admin" && isAdminIn2(state) ? AdminList : half === "team" ? TeamList : LocalList;
  return fe`${problem}<${List2} app=${app} own=${own} />`;
}
function NotFound({ own: { state: { find }, acts } }) {
  return fe`<${Nothing} title=${find ? `没有找到“${find}”` : "这一类还没有"} act=${fe`<button class="btn sm" onClick=${() => {
    acts.find("");
    acts.narrow("all");
  }}>看全部</button>`} />`;
}
function besideOf(app, what, id) {
  const key = keyOfBeside({ page: "skills", kind: what, id });
  return { key, isOn: app.state.beside.some((one) => keyOfBeside(one) === key) };
}
function LocalList({ app, own }) {
  const { state, acts } = own;
  if (KINDS4.every((kind) => localOf(state, kind).length === 0)) {
    return fe`<${Nothing} icon=${fe`<${KindSign} kind="skill" />`} title="这台电脑上还没有技能" act=${fe`<button class="btn sm pri" onClick=${() => acts.show("team")}>去团队里找</button>`}>去“团队”里装一个，或者在 Orca 里让 AI 帮你写一个。<//>`;
  }
  const all = localsIn(state);
  if (all.length === 0) return fe`<${NotFound} own=${own} />`;
  return GROUPS.map(({ ids, name }) => {
    const rows = all.filter(({ group: group3 }) => ids.includes(group3)).toSorted((one, other) => Number(other.state === "update") - Number(one.state === "update") || ids.indexOf(one.group) - ids.indexOf(other.group) || one.name.localeCompare(other.name));
    return rows.length > 0 && fe`<${Group2} key=${name} title=${name} count=${rows.length}><${UpdateAll} acts=${acts} ids=${rows.filter(({ state: is }) => is === "update").flatMap(({ id }) => id ?? [])} /><//>${rows.map((one) => fe`<${LocalRow} key=${one.key} app=${app} own=${own} one=${one} />`)}`;
  });
}
function LocalRow({ app, own, one }) {
  const { state, acts } = own;
  const what = `${kindOf2(one)} local`;
  const { key, isOn } = besideOf(app, what, one.key);
  const shared = one.id ? teamOf(state, kindOf2(one)).find(({ id }) => id === one.id) : void 0;
  const [title, doing] = [one.title ?? one.name, state.doing[one.key] ?? (one.id && state.doing[one.id])];
  const standing2 = standingOf(one, shared);
  const isNew = one.state === "update" && shared !== void 0;
  const mayGive = ["none", "changed", "returned"].includes(one.state) && one.group !== "team";
  const is = isNew || state.isPicking ? "" : doing ? fe`<${Tag} isGoingOn>${doing}<//>` : standing2 ? fe`<span class=${standing2.tone === "warn" ? "warnfg" : ""}>${standing2.text}</span>` : one.group === "team" && shared ? from(shared) : "";
  return fe`
    <${Row} id=${key} isOn=${isOn} open=${() => acts.open(what, one.key)} lead=${fe`<${KindSign} kind=${kindOf2(one)} />`} title=${title} is=${is}
      sub=${one.about || (isServer(one) ? one.line : "") || void 0} below=${one.state === "returned" && fe`<span class="warnfg anywhere">${returnedWords(one)}</span>`}
      quick=${mayGive && !doing && !state.isPicking && fe`<button class="btn sm" onClick=${() => void acts.shareNow([one.key])}>${giveWord(isAdminIn2(state), one.state === "changed")}</button>`}
      acts=${state.isPicking ? fe`<${TickBox} isOn=${state.picked.includes(one.key)} name=${`选中 ${title}`} onPress=${() => acts.pick(one.key)} />` : isNew && fe`<${HereButton} own=${own} one=${shared} />`} />`;
}
var HERE2 = [{ is: ["update"], name: "有新版" }, { is: ["no"], name: "还没装" }];
function TeamList({ app, own }) {
  const { state, acts } = own;
  if (KINDS4.every((kind) => teamOf(state, kind).length === 0)) {
    return fe`<${Nothing} icon=${fe`<${KindSign} kind="skill" />`} title="团队里还没有技能" act=${fe`<button class="btn sm pri" onClick=${() => acts.show("local")}>去本机看看</button>`}>${isAdminIn2(state) ? "在“本机”里把自己写的发布给团队，大家就能装。" : "在“本机”里把自己写的提给管理员，发布以后大家就能装。"}<//>`;
  }
  const all = teamIn(state);
  if (all.length === 0) return fe`<${NotFound} own=${own} />`;
  const known = HERE2.flatMap(({ is }) => is);
  const groups = [...HERE2.map(({ is, name }) => ({ name, those: all.filter(({ here }) => is.includes(here)) })), { name: "装好了", those: all.filter(({ here }) => !known.includes(here)) }];
  return groups.map(({ name, those }) => those.length > 0 && fe`
    <${Group2} key=${name} title=${name} count=${those.length}>${name === "有新版" && fe`<${UpdateAll} acts=${acts} ids=${those.map(({ id }) => id)} />`}<//>
    ${those.map((one) => fe`<${TeamRow} key=${one.id} app=${app} own=${own} one=${one} />`)}`);
}
function HereButton({ own: { state, acts }, one, look = "btn sm" }) {
  const doing = state.doing[one.id];
  if (one.here === "no") return fe`<button class=${look} disabled=${Boolean(doing)} onClick=${() => acts.openInstall(one)}>${doing ?? (isServer(one) ? "添加" : "安装")}</button>`;
  if (one.here === "update") return fe`<button class=${look} disabled=${Boolean(doing)} onClick=${() => void acts.updateNow(one.id)}>${doing ?? "更新"}</button>`;
  return null;
}
function TeamRow({ app, own, one }) {
  const { state, acts } = own;
  const what = `${kindOf2(one)} team`;
  const { key, isOn } = besideOf(app, what, one.id);
  const choice = canPick(one, isAdminIn2(state)) && fe`<${TickBox} isOn=${state.picked.includes(one.id)} name=${`选中 ${one.title}`} onPress=${() => acts.pick(one.id)} />`;
  const isDone = !["no", "update"].includes(one.here);
  return fe`
    <${Row} id=${key} isOn=${isOn} open=${() => acts.open(what, one.id)} lead=${fe`<${KindSign} kind=${kindOf2(one)} />`} title=${one.title} sub=${one.about || (isServer(one) ? one.line : "") || void 0}
      is=${isDone && !state.isPicking ? from(one) : ""} acts=${state.isPicking ? choice : !isDone && fe`<${HereButton} own=${own} one=${one} />`} items=${isDone && !state.isPicking && withInstalled(own, one).length > 0 ? () => withInstalled(own, one) : void 0} />`;
}
function AdminList({ app, own }) {
  const { state, acts } = own;
  const [areEndedShown, showEnded] = G(false);
  const waiting = KINDS4.flatMap((kind) => waitingOf(state, kind));
  const team = KINDS4.flatMap((kind) => teamOf(state, kind));
  const ended = [...(state.skills.value?.ended ?? []).map((one) => ({ ...one, kind: "skill" })), ...(state.servers.value?.ended ?? []).map((one) => ({ ...one, kind: "mcp" }))];
  return fe`
    <${Group2} title="等你看的提议" count=${waiting.length} />
    ${waiting.length === 0 ? fe`<${Nothing} title="没有等你看的提议">成员在“本机”里把自己的提给你时，会出现在这里。<//>` : waiting.map((one) => fe`<${WaitingRow} key=${one.id} app=${app} acts=${acts} one=${one} />`)}
    <${Group2} title="团队里的" count=${team.length} />
    ${team.map((one) => {
    const what = `${kindOf2(one)} team`;
    const { key, isOn } = besideOf(app, what, one.id);
    return fe`<${Row} key=${one.id} id=${key} isOn=${isOn} open=${() => acts.open(what, one.id)} lead=${fe`<${KindSign} kind=${kindOf2(one)} />`} title=${one.title} sub=${one.about || (isServer(one) ? one.line : "") || void 0} is=${from(one)} menu=${menuOn({ kind: "page", page: "skills", what: `${what} ${one.id}` }, app.state.menu)} />`;
  })}
    ${ended.length > 0 && fe`
      <${Group2} title="下架了的" count=${ended.length} isFolded=${!areEndedShown} onToggle=${() => showEnded(!areEndedShown)} />
      ${areEndedShown && ended.map(({ id, title, by, why, at, kind }) => fe`
        <div key=${id} class="item plain u-row u-two"><span class="u-lead"><${KindSign} kind=${kind} /></span><div class="u-words"><div class="t">${title}</div><div class="u-sub">${[by, ago(at, app.state.now), why].filter(Boolean).join(" · ")}</div></div>
          <div class="u-acts"><button class="btn sm" disabled=${Boolean(state.doing[id])} onClick=${() => void acts.again(id, title)}>${state.doing[id] ?? "重新放回团队"}</button></div></div>`)}`}`;
}
function WaitingRow({ app, acts, one }) {
  const what = "suggestion admin";
  const { key, isOn } = besideOf(app, what, one.id);
  return fe`
    <${Row} id=${key} isOn=${isOn} open=${() => acts.open(what, one.id)} lead=${one.by ? fe`<${Avatar} id=${one.by.id} name=${one.by.name} />` : fe`<${KindSign} kind=${one.kind} />`} title=${one.title} is="" at=${ago(one.at, app.state.now)}
      sub=${`${one.by ? `${one.by.name} ` : ""}${suggestedWhat(one)}${one.why && `：${one.why}`}`} />`;
}

// src/view/skills/history.ts
var FIRST3 = 5;
function EachVersion({ app, own, shared }) {
  const { state, acts } = own;
  const { id, version } = shared;
  const [isAll, setAll] = G(false);
  J(() => {
    void acts.readVersions(id);
  }, [id, version]);
  return fe`
    <${Part} title="版本历史">
      ${shared.whyNotBack && isAdminIn2(state) && fe`<div class="small muted">${shared.whyNotBack}。</div>`}
      <${Read1} read=${state.versions[id]} what="每一版" retry=${() => acts.readVersions(id)}>${(all) => fe`
        ${(isAll ? all : all.slice(0, FIRST3)).map((one, nth) => fe`<${OneVersion} key=${one.version} app=${app} own=${own} shared=${shared} one=${one} before=${all[nth + 1]} />`)}
        ${!isAll && all.length > FIRST3 && fe`<${Further} count=${all.length - FIRST3} onPress=${() => setAll(true)} />`}`}<//>
    <//>`;
}
function OneVersion({ app, own: { state, acts }, shared, one, before }) {
  const [changes, setChanges] = G(null);
  const isNow = one.version === shared.version;
  const doing = state.doing[`${shared.id} ${one.version}`];
  const look = async () => {
    if (changes !== null) return setChanges(null);
    const answer = await acts.ask("skills.versionChanges", { id: shared.id, version: one.version });
    setChanges(answer.ok ? answer.value : answer.text);
  };
  const who = [one.by && one.by !== one.publisher && `${one.by} 提的`, one.publisher ? `${one.publisher} 发布` : "随团队服务器来的"].filter(Boolean).join("，");
  return fe`
    <div class="skills-version">
      <span class="skills-nth">第 ${one.version} 版</span>
      <div class="grow">
        <div class="anywhere">${one.note || (one.version === 1 ? "第一次发布" : "没有写改了什么")}</div>
        <div class="tiny muted">${ago(one.at, app.state.now)} · ${who}${one.says && ` · ${one.says}`}${!isServer(shared) && before && fe` · <button class="link inline" aria-expanded=${changes !== null} onClick=${() => void look()}>${changes === null ? "差在哪" : "收起"}</button>`}</div>
        ${one.line && fe`<div class="skills-words">${one.line}</div>`}
        ${typeof changes === "string" ? fe`<${Problem} what="没读到差在哪" why=${changes} />` : changes && fe`<${Changes} changes=${changes} />`}
      </div>
      ${isNow ? fe`<span class="tiny muted">团队现在的</span>` : isAdminIn2(state) && !shared.whyNotBack && fe`<button class="btn sm ghost" disabled=${Boolean(doing)} onClick=${() => void acts.goBack(shared, one.version)}>${doing ?? "退回这一版"}</button>`}
    </div>`;
}

// src/view/skills/suggested.ts
function SuggestionPage({ app, own, id }) {
  const { state, acts } = own;
  const listed = KINDS4.flatMap((kind) => waitingOf(state, kind)).find((one) => one.id === id);
  J(() => {
    if (listed) void acts.readSuggestion(id);
  }, [id, listed?.against, listed !== void 0]);
  if (!listed) return fe`<${DetailHead} title="提议" ...${waysOut(app)} /><div class="body"><${Nothing} title="已经处理过了">它发布了、退回了，或者提的人不提了。<//></div>`;
  const read = state.suggestions[id] ?? unread2();
  if (read.value) return fe`<${InFull} key=${`${id} ${read.value.against}`} app=${app} own=${own} one=${read.value} />`;
  return fe`<${DetailHead} title=${listed.title} ...${waysOut(app)} /><div class="body"><${Read1} read=${read} what="它" retry=${() => acts.readSuggestion(id)}>${() => null}<//></div>`;
}
function InFull({ app, own, one }) {
  const { id, kind, title, by, at, why, note: note2, about, before, changes, files, from: from2, others } = one;
  const open = (sessionId) => app.acts.openSession(Object.values(app.state.records).find((rec) => rec.id === sessionId)?.key ?? sessionId);
  return fe`
    <${DetailHead} title=${title} ...${waysOut(app)} lead=${by && fe`<${Avatar} id=${by.id} name=${by.name} size=${32} />`} meta=${`${by ? `${by.name} ` : ""}${suggestedWhat(one)} · ${ago(at, app.state.now)}`} />
    <div class="body skills-one">
      <${Hint} tone="warn">发布以前，看一眼有没有人名、客户、地址：程序认不出这些。${one.examples ? `另外有 ${one.examples} 处像密码，${by?.name ?? "他"} 说是例子。` : ""}<//>
      ${why && fe`<${Part} title="为什么要放进团队"><div class="anywhere">${why}</div><//>`}
      ${note2 && note2 !== why && fe`<${Part} title="这一版改了什么"><div class="anywhere">${note2}</div><//>`}
      ${about && fe`<${Part} title="做什么"><div class="anywhere">${about}</div><//>`}
      ${(from2.length > 0 || others > 0) && fe`
        <${Part} title="从哪几个会话里来的">
          ${from2.map((session) => fe`<button key=${session.id} class="link" onClick=${() => open(session.id)}>${session.title}（${session.owner}）</button>`)}
          ${others > from2.length && fe`<div class="small muted">另外 ${others - from2.length} 个会话没有共享给你。</div>`}
        <//>`}
      ${kind === "mcp" ? fe`<${Server} one=${one} />` : fe`
        ${one.asksNothingFor && fe`<${Hint} tone="warn">用这些工具时不会再问人：${one.asksNothingFor}<//>`}
        ${one.runsAtOnce && fe`<${Hint} tone="warn">SKILL.md 里有一打开就执行的命令。<//>`}
        ${before && fe`<${Part} title=${`和现在的第 ${before.version} 版差在哪`}>${changes.length > 0 ? fe`<${Changes} changes=${changes} />` : fe`<div class="small muted">一样。</div>`}<//>`}
        <${Part} title="写了什么"><${FileList} files=${files} more=${own.acts.moreOf({ suggestion: id })} opens=${(nth, file) => file.runs || nth === 0 && !before} /><//>
        ${one.source && fe`<div class="small muted">来源：${one.source}</div>`}`}
    </div>
    <${Decide} own=${own} one=${one} />`;
}
function Decide({ own: { state, acts }, one }) {
  const { id, kind, against, by, name } = one;
  const there = teamOf(state, kind).find((each) => against > 0 && each.name === name);
  const [why, setWhy] = G(null);
  const [isGoing, setGoing] = G(false);
  const doing = state.doing[id];
  if (!isAdminIn2(state)) return null;
  if (why !== null) {
    const go = async () => {
      setGoing(true);
      if (!await acts.giveBack(one, why.trim())) setGoing(false);
    };
    return fe`
      <div class="foot">
        <textarea class="input" rows="2" aria-label="为什么退回" placeholder=${by ? "为什么退回，可以不写。写了他知道怎么改" : "为什么不要它，可以不写"} value=${why} onInput=${(event) => setWhy(event.target.value)}></textarea>
        <div class="row gap6 mt8"><span class="grow"></span><button class="btn sm ghost" onClick=${() => setWhy(null)}>不退回了</button><button class="btn sm pri" disabled=${isGoing} onClick=${() => void go()}>${isGoing ? "正在退回…" : "退回"}</button></div>
      </div>`;
  }
  return fe`
    <div class="foot">
      <div class="row gap6 wrap"><span class="grow small muted">${there ? "发布以后，装着的人看得到有新版，自己点了才换。" : "发布以后，全团队都能装。"}</span>
        <button class="btn sm" disabled=${Boolean(doing)} onClick=${() => setWhy("")}>退回…</button>
        <button class="btn sm pri" disabled=${Boolean(doing)} onClick=${() => void acts.publish(one)}>${doing ?? "发布给团队"}</button></div>
    </div>`;
}
function Server({ one: { card, line, before } }) {
  const isOther = before !== null && before.line !== line;
  const isNewKey = (name) => before !== null && !before.keys?.includes(name);
  return fe`
    <${Part} title=${card.type === "command" ? "会在每个人的电脑上启动这个程序" : "会连到这个地址"}>
      <div class="skills-words skills-diff">${isOther && fe`<div class="minus">- ${before.line}</div>`}<div class=${isOther ? "plus" : ""}>${isOther ? "+ " : ""}${line}</div></div>
      ${Object.keys(card.given).length > 0 && fe`<div class="small muted anywhere">带着 ${Object.entries(card.given).map(([name, value]) => `${name}=${value}`).join("，")}</div>`}
      ${card.inside && fe`<div class="small muted">是内网地址，在公司网络里或者连着 VPN 才通。</div>`}
      ${card.login && fe`<div class="small muted">要登录，各人用各人的账号。</div>`}
      ${card.toolNames.length > 0 && fe`<div class="small muted anywhere">它能做 ${card.tools} 件事：${card.toolNames.join("、")}</div>`}
    <//>
    ${card.keys.length > 0 && fe`<${Part} title="每个人自己填的"><div class="skills-pairs">${card.keys.map(({ name, how }) => fe`<span class="mono">${name}${isNewKey(name) ? "（新加的）" : ""}</span><span class="anywhere">${how}</span>`)}</div><//>`}`;
}

// src/view/skills/one.ts
var Part = ({ title, children }) => fe`<section class="skills-part" aria-label=${title}><h3>${title}</h3>${children}</section>`;
var Pairs = ({ all }) => fe`<div class="skills-pairs">${all.map(([name, words]) => fe`<span>${name}</span><span class="anywhere">${words}</span>`)}</div>`;
function Read1({ read, what, retry, children }) {
  const { value, reading, failure } = read ?? unread2();
  const draw = Array.isArray(children) ? children[0] : children;
  const problem = failure && fe`<${Problem} what=${`没读到${what}`} why=${failure.text}><button class="btn sm" disabled=${reading} onClick=${retry}>重新读取</button><//>`;
  return value === null ? problem || fe`<${Waiting} rows=${2} what=${what} />` : fe`${problem}${draw(value)}`;
}
var waysOut = ({ state, acts }) => ({ back: acts.closeBeside, isDeeper: state.beside.length > 1, close: acts.closeAllBeside });
function BesideThis({ app, own, beside: { kind: said, id } }) {
  const [kind, side] = said.split(" ");
  if (kind === "suggestion") return fe`<${SuggestionPage} app=${app} own=${own} id=${id} />`;
  const local = localOf(own.state, kind).find((one2) => side === "local" ? one2.key === id : one2.id === id);
  const shared = teamOf(own.state, kind).find((one2) => one2.id === (side === "local" ? local?.id : id));
  const one = side === "local" ? local : shared;
  if (one) return fe`<${One2} key=${`${said} ${id}`} app=${app} own=${own} side=${side} one=${one} local=${local} shared=${shared} />`;
  const isRead = (kind === "mcp" ? own.state.servers : own.state.skills).value !== null;
  return fe`
    <${DetailHead} title=${wordFor(kind)} ...${waysOut(app)} />
    <div class="body">${isRead ? fe`<${Nothing} title="已经不在了">它被移除，或者下架了。<//>` : fe`<${Waiting} what="它" />`}</div>`;
}
function One2(given) {
  const { app, own, side, one, local, shared } = given;
  const { state, acts } = own;
  const kind = kindOf2(one);
  const id = side === "local" ? local.key : shared.id;
  const files = side === "team" ? `team ${id}` : id;
  J(() => {
    if (kind === "skill") void acts.readFiles(files);
  }, [files, side === "team" ? shared.version : local.changedAt]);
  const from2 = shared && !shared.isTeams ? [whose(shared), `第 ${shared.version} 版`] : shared ? [`第 ${shared.version} 版`] : [];
  const marks = side === "local" ? marksOf(local, shared) : marksOfShared(shared);
  const doing = state.doing[local?.key ?? ""] ?? state.doing[shared?.id ?? ""];
  const main = side === "local" && ["none", "returned", "changed"].includes(local.state) ? fe`<button class="btn sm pri" disabled=${Boolean(doing)} onClick=${() => void acts.shareNow([local.key])}>${doing ?? giveWord(isAdminIn2(state), local.state === "changed")}</button>` : shared && ["no", "update"].includes(shared.here) && fe`<${HereButton} own=${own} one=${shared} look="btn sm pri" />`;
  return fe`
    <div class="skills-head" ...${menuOn({ kind: "page", page: "skills", what: `${kind} ${side} ${id}` }, app.state.menu)}>
      <${DetailHead} title=${one.title ?? one.name} ...${waysOut(app)} tag=${marks.map(({ text, tone }) => fe`<${Tag} key=${text} tone=${tone}>${text}<//>`)}
        meta=${[wordFor(kind), ...from2].join(" · ")} more=${fe`${main}<${More} />`} />
    </div>
    <div class="body skills-one">
      <${Notes} ...${given} />
      ${one.about && fe`<div class="anywhere skills-about">${one.about}</div>`}
      ${kind === "mcp" ? fe`<${ServerParts} ...${given} />` : fe`
        <${Part} title="写了什么"><${Read1} read=${state.files[files]} what="里面的文件" retry=${() => acts.readFiles(files)}>${(all) => fe`<${FileList} key=${files} files=${all} more=${acts.moreOf(side === "team" ? { id } : { key: id })} />`}<//><//>`}
      <${Where1} ...${given} />
      ${shared && fe`<${EachVersion} app=${app} own=${own} shared=${shared} />`}
    </div>`;
}
function Where1({ side, local }) {
  if (!local) return fe`<${Part} title="装在哪"><div class="small muted">你还没装。</div><//>`;
  const folders = isServer(local) ? [] : local.folders;
  const lines = local.lines.length > 0 ? local.lines.map(({ computer, words }) => [computer, words]) : [["给谁用", local.where]];
  return fe`
    <${Part} title="装在哪">
      <${Pairs} all=${[...lines, ...side === "local" ? folders.slice(0, 3).map((folder, nth) => [nth === 0 ? "文件夹" : "", fe`<span class="mono">${folder}</span>`]) : [], ...!isServer(local) && local.source ? [["来源", local.source]] : []]} />
    <//>`;
}
function Notes({ app, own: { acts }, side, local, shared }) {
  if (side !== "local" || !local) return null;
  if (local.state === "suggested") return fe`<${Hint} act=${fe`<button class="btn sm" onClick=${() => void acts.takeBackSuggestion(local.suggestion)}>不提了</button>`}>管理员看过以后会发布或者退回。<//>`;
  if (local.state === "returned") return fe`<${Hint} tone="warn">${local.why && fe`<b>退回了：</b>`}${returnedWords(local)}。改好再提一次。<//>`;
  if (local.state === "stopped") return fe`<${Hint} tone="warn">${local.endedBy || "管理员"} 下架了它${local.why ? `：${local.why}` : ""}。你这份照样能用，不会再换新版。<//>`;
  if (local.isEdited || local.state === "edited") return fe`<${Hint} act=${shared && fe`<button class="btn sm" onClick=${() => app.acts.openPageDialog("skills", "update", { id: shared.id })}>看差别</button>`}>你改过自己这份，和团队的不一样了。新版不会自己换掉它。<//>`;
  if (local.state !== "lacks") return null;
  return fe`
    <${Hint} act=${local.fix === "address" ? fe`<button class="btn sm" onClick=${() => app.acts.openPageDialog("skills", "address", { key: local.key, name: local.name })}>写别人也连得上的地址</button>` : fe`<button class="btn sm" onClick=${() => void acts.makePackage(local)}>交给会话去改</button>`}><b>现在只有你能用：${local.why}。</b>${local.advice}，就能给大家用了。<//>`;
}
function ServerParts({ app, own: { acts }, side, local: anyLocal, shared: anyShared }) {
  const [local, shared] = [anyLocal, anyShared];
  const isTeams = side === "team";
  const type = isTeams ? shared.card.type : local.type;
  const keys = isTeams ? shared.card.keys.map(({ name, how }) => [name, how || "各人填各人的"]) : local.keys.map((name) => [name, "填好了，只在这台电脑上"]);
  const { tools, login } = isTeams ? shared.card : local;
  const signIn = async () => {
    const answer = await acts.ask("skills.signIn", { key: local.key });
    if (answer.ok) acts.openLink(answer.value.address);
    else acts.tell("danger", answer.text);
  };
  return fe`
    <${Part} title=${type === "command" ? "会启动这个程序" : "会连到这个地址"}>
      ${isTeams ? fe`<${WhatItDoes} one=${shared} />` : fe`<div class="skills-words">${local.line}</div>`}
      ${isTeams && tools !== null && fe`<div class="small muted anywhere">它能做 ${tools} 件事：${shared.card.toolNames.join("、")}</div>`}
      ${login && fe`<div class="small">要登录，各人用各人的账号。${local?.inOrca && fe` <button class="link inline" onClick=${() => void signIn()}>登录</button>`}</div>`}
      ${!isTeams && !local.key.startsWith("away ") && fe`<${Checker} acts=${acts} one=${local} now=${app.state.now} />`}
    <//>
    ${keys.length > 0 && fe`<${Part} title="要填的密钥"><${Pairs} all=${keys} /><//>`}`;
}
function Checker({ acts, one: { key, type, last }, now }) {
  const [state, setState] = G({ isTrying: false, tried: null, text: "" });
  const go = async () => {
    setState({ isTrying: true, tried: null, text: "" });
    const answer = await acts.ask("skills.tryOwn", { key }, TO_START);
    setState({ isTrying: false, tried: answer.ok ? answer.value : null, text: answer.ok ? "" : answer.text });
  };
  const words = state.tried ? triedWords(state.tried) : null;
  const said = words?.text ?? state.text;
  return fe`
    <div class="row gap6 wrap">
      <button class="btn sm" disabled=${state.isTrying} onClick=${() => void go()}>${state.isTrying ? "正在试…" : type === "command" ? "启动它试一下" : "连一下试试"}</button>
      ${said ? fe`<span class=${`small anywhere ${words?.isGood ? "okfg" : "dangerfg"}`} role="status">${words?.isGood ? `能用，${said}` : said}</span>` : last && fe`<span class="small muted anywhere">${ago(last.at, now)}试过：${last.text}</span>`}
    </div>`;
}

// src/view/skills/share.ts
var valueOf2 = (event) => event.target.value;
var titleOf2 = (state, names, isUpdate) => {
  const what = names.length === 1 ? ` ${names[0]} ` : `这 ${names.length} 个`;
  return isAdminIn2(state) ? `发布${what}${isUpdate ? "的新版" : "给团队"}` : `把${what}提给 ${deciders(adminsIn(state))}`;
};
function Why2({ isUpdate, why, onChange }) {
  return fe`
    <${Field} label=${isUpdate ? "改了什么" : "为什么要放进团队"}>
      <textarea id="skills-why" class="input" rows="3" aria-label=${isUpdate ? "改了什么" : "为什么要放进团队"} value=${why} placeholder=${isUpdate ? "可以不写。例如：少写了一步，补上" : "可以不写。例如：谁会用到、省了什么事"} onInput=${(event) => onChange(valueOf2(event))}></textarea>
    <//>`;
}
var whatComes = (state) => fe`<div class="small muted">${isAdminIn2(state) ? "发布以后，团队里每个人都能在“团队”里装它。" : "管理员看过以后会发布或者退回。"}</div>`;
var kindIs = (kind) => (one) => one.kind === kind;
function Share({ app, own: { state, acts }, about }) {
  const { doubts, servers } = about;
  const [why, setWhy] = G("");
  const [settled2, setSettled] = G({});
  const [isGoing, setGoing] = G(false);
  const [wrong, setWrong] = G({});
  const [left2, setLeft] = G(doubts);
  const isAdmin2 = isAdminIn2(state);
  const isUpdate = left2.every(({ key }) => localOf(state, "skill").find((one) => one.key === key)?.state === "changed");
  const isReady2 = ({ key, findings }) => !findings.some(kindIs("stop")) && (!findings.some(kindIs("ask")) || settled2[key] === "fine");
  const ready = left2.filter(isReady2);
  const go = async () => {
    setGoing(true);
    const said = why.trim();
    const [shared, failed, sent] = [[], {}, []];
    for (const one of ready) {
      const answer = await acts.ask("skills.share", { key: one.key, why: said, note: isAdmin2 ? said : "", settled: one.findings.flatMap(({ kind, mark: mark2 }) => kind === "ask" && mark2 ? [mark2] : []) });
      if (!answer.ok) {
        failed[one.key] = answer.text;
        continue;
      }
      shared.push(one.key);
      sent.push(answer.value);
      if (settled2[`with ${one.key}`] !== "with") continue;
      for (const { other } of one.findings.filter(kindIs("with"))) {
        const key = localOf(state, "skill").find(({ name }) => name === other)?.key;
        const also = key ? await acts.ask("skills.share", { key, why: said, note: isAdmin2 ? said : "" }) : null;
        if (also && !also.ok) acts.tell("warn", `${other} 没有一起${isAdmin2 ? "发布" : "提"}：${also.text}`);
      }
    }
    setGoing(false);
    setWrong(failed);
    acts.saidOf(sent, isUpdate);
    const still = left2.filter(({ key }) => !shared.includes(key));
    setLeft(still);
    if (still.length > 0) return;
    if (servers.length > 0) app.acts.openPageDialog("skills", "cards", { keys: servers });
    else app.acts.closeDialog();
  };
  return fe`
    <${Dialog} isDrawer title=${titleOf2(state, left2.map(({ name }) => name), isUpdate)} filled=${why.trim() !== ""} onClose=${app.acts.closeDialog}
      foot=${fe`<${Cancel} app=${app} name=${isAdmin2 ? "先不发" : "先不提"} /><button class="btn pri" disabled=${ready.length === 0 || isGoing} onClick=${() => void go()}>${isGoing ? "正在送…" : `${giveWord(isAdmin2, isUpdate)}${left2.length > 1 && ready.length > 0 ? `，${ready.length} 个` : ""}`}</button>`}>
      <${Form}>
        ${left2.map((one) => fe`<${Found2} key=${one.key} acts=${acts} one=${one} isMany=${left2.length > 1} isFine=${settled2[one.key] === "fine"} isWith=${settled2[`with ${one.key}`] === "with"} isAdmin=${isAdmin2} wrong=${wrong[one.key]}
          onFine=${(isFine) => setSettled({ ...settled2, [one.key]: isFine ? "fine" : void 0 })} onWith=${(isWith) => setSettled({ ...settled2, [`with ${one.key}`]: isWith ? "with" : void 0 })} />`)}
        <${Why2} isUpdate=${isUpdate} why=${why} onChange=${setWhy} />
        ${whatComes(state)}
      <//>
    <//>`;
}
function Found2({ acts, one: { key, name, findings }, isMany, isFine, isWith, isAdmin: isAdmin2, wrong, onFine, onWith }) {
  const [stops, asks, others, notes] = ["stop", "ask", "with", "note"].map((kind) => findings.filter(kindIs(kind)));
  const line = (finding, nth) => fe`
    <div key=${nth} class="skills-found">
      <div class="small">${finding.file ? `${finding.file}${finding.line ? ` 第 ${finding.line} 行` : ""}：` : ""}${finding.text}</div>
      ${finding.shown && fe`<div class="skills-words">${finding.shown}</div>`}
      ${finding.file && fe`<button class="btn sm" onClick=${() => void acts.showFolder(key, finding.file)}>打开文件夹</button>`}
    </div>`;
  return fe`
    <${Field} label=${isMany ? name : "先查有没有密码"}>
      ${stops.length + asks.length === 0 && fe`<div class="skills-fine"><${Check} />没查到密码</div>`}
      ${stops.length > 0 && fe`<${Problem} what="这样放不进团队，改掉再来">${stops.map(line)}<//>`}
      ${asks.length > 0 && fe`<${Hint} tone="warn">像是密码。放进团队，大家都能看到：${asks.map(line)}<//><${Tick} on=${isFine} title="是例子，照样送" about=${isAdmin2 ? "" : "管理员会看到这一句"} onChange=${onFine} />`}
      ${others.length > 0 && fe`<${Tick} on=${isWith} title=${`把 ${others.map(({ other }) => other).join("、")} 也一起送`} about=${others.map(({ text }) => text).join("，")} onChange=${onWith} />`}
      ${notes.map(({ text }, nth) => fe`<div key=${nth} class="small muted anywhere">${text}</div>`)}
      ${wrong && fe`<${Problem} what="没有送出去" why=${wrong} />`}
    <//>`;
}
function Cards({ app, own, about }) {
  return fe`<${CardsToShare} app=${app} own=${own} keys=${about.keys} />`;
}
function CardsToShare({ app, own: { state, acts }, keys, address }) {
  const [left2, setLeft] = G(keys);
  const [drafts, setDrafts] = G({});
  const [why, setWhy] = G("");
  const isAdmin2 = isAdminIn2(state);
  const [isGoing, setGoing] = G(false);
  const [wrong, setWrong] = G({});
  const change = (key, more2) => setDrafts((all) => ({ ...all, [key]: { ...all[key] ?? { card: null, trouble: "", version: "", hows: {}, open: [], words: "", tried: null, isTrying: false }, ...more2 } }));
  const more = (version) => ({ ...version && { version }, ...address && { address } });
  const read = async (key, version = "") => {
    const answer = await acts.ask("skills.card", { key, ...more(version) });
    if (!answer.ok) return change(key, { trouble: answer.text });
    const { card, about } = answer.value;
    change(key, { card: answer.value, trouble: "", words: about, hows: Object.fromEntries(card.keys.map(({ name, how }) => [name, how])) });
  };
  const attempt = async (key) => {
    change(key, { isTrying: true, tried: null });
    const { version = "", card } = drafts[key];
    const tried = await acts.ask("skills.tryOwn", { key, version: version || card.version?.version }, TO_START);
    change(key, { isTrying: false, tried: tried.ok ? tried.value : { kind: "odd", said: tried.text } });
  };
  const newest = async (key) => {
    const answer = await acts.ask("skills.newest", { key });
    if (!answer.ok || !answer.value) return change(key, { trouble: answer.ok ? "没有问到现在最新的是哪一版，自己写上一个" : answer.text });
    change(key, { version: answer.value.version });
    void read(key, answer.value.version);
  };
  J(() => {
    for (const key of keys) void read(key);
  }, []);
  const lacks = ({ card, hows, open, trouble }) => !card || trouble !== "" || card.needsVersion || card.card.keys.some(({ name }) => !open.includes(name) && !hows[name]?.trim());
  const ready = left2.filter((key) => drafts[key] && !lacks(drafts[key]));
  const localBy = (key) => localOf(state, "mcp").find((one) => one.key === key);
  const nameOf6 = (key) => localBy(key)?.name ?? "";
  const isUpdate = left2.every((key) => localBy(key)?.state === "changed");
  const go = async () => {
    setGoing(true);
    const [shared, failed, sent] = [[], {}, []];
    for (const key of ready) {
      const { card, version, hows, open, words, tried } = drafts[key];
      const works = tried?.kind === "works" ? { tools: tried.tools.length, tokens: tried.tokens, toolNames: tried.tools.map(({ name }) => name) } : null;
      const answer = await acts.ask("skills.shareServer", { key, ...more(version || card.version?.version || ""), hows, open, about: words.trim(), tried: works, login: tried?.kind === "login", note: isAdmin2 ? why.trim() : "", why: why.trim() });
      if (answer.ok) {
        shared.push(key);
        sent.push(answer.value);
      } else failed[key] = answer.text;
    }
    setGoing(false);
    setWrong(failed);
    acts.saidOf(sent, isUpdate);
    const still = left2.filter((key) => !shared.includes(key));
    setLeft(still);
    if (still.length === 0) app.acts.closeDialog();
  };
  const isMany = keys.length > 1;
  return fe`
    <${Dialog} isDrawer title=${titleOf2(state, left2.map(nameOf6), isUpdate)} filled=${why.trim() !== "" || Object.values(drafts).some(({ hows }) => Object.values(hows).some(Boolean))} onClose=${app.acts.closeDialog}
      foot=${fe`<${Cancel} app=${app} name=${isAdmin2 ? "先不发" : "先不提"} /><button class="btn pri" disabled=${ready.length === 0 || isGoing} onClick=${() => void go()}>${isGoing ? "正在送…" : `${giveWord(isAdmin2, isUpdate)}${left2.length > 1 && ready.length > 0 ? `，${ready.length} 个` : ""}`}</button>`}>
      <${Form}>
        ${left2.map((key) => fe`<${OneCard} key=${key} name=${nameOf6(key)} isMany=${isMany} draft=${drafts[key]} wrong=${wrong[key]} onChange=${(more2) => change(key, more2)} canTry=${!address} onVersion=${(version) => {
    change(key, { version });
    void read(key, version);
  }} onNewest=${() => newest(key)} onTry=${() => attempt(key)} />`)}
        <${Why2} isUpdate=${isUpdate} why=${why} onChange=${setWhy} />
        <div class="small muted">密钥只有名字，值不离开你的电脑。</div>
        ${whatComes(state)}
      <//>
    <//>`;
}
function OneCard({ name, isMany, draft, wrong, canTry, onChange, onVersion, onNewest, onTry }) {
  const [typed, setTyped] = G("");
  const [isAsking2, setAsking] = G(false);
  if (!draft?.card) return fe`<${Field} label=${isMany ? name : "同事那边会怎样"}>${draft?.trouble ? fe`<${Problem} what="没读到它" why=${draft.trouble} />` : fe`<${Going}>正在看它启动的是哪一版<//>`}<//>`;
  const { card: { card, line, open: mayBeOpen, version, needsVersion }, hows, open, words, tried, isTrying } = draft;
  const works = tried && triedWords(tried);
  return fe`
    <${Field} label=${`${isMany ? `${name}：` : ""}${card.type === "command" ? "同事那边会启动" : "同事会连到"}`} about=${version && version.from !== "fixed" && `你这里没写死版本，大家用的固定在你现在用的 ${version.version}。`}>
      <div class="skills-words">${line}</div>
      ${card.inside && fe`<div class="small muted">是内网地址，同事要在公司网络里或者连着 VPN。</div>`}
      ${needsVersion && fe`
        <${Hint} tone="warn">没写死版本，也看不出你用的是哪一版。写上一个，大家装的才是同一个。
          <div class="row gap6 mt4"><input class="input" aria-label="版本" placeholder="例如 1.4.2" value=${typed} onInput=${(event) => setTyped(valueOf2(event).trim())} /><button class="btn sm" disabled=${!typed} onClick=${() => onVersion(typed)}>固定</button><button class="btn sm" disabled=${isAsking2} onClick=${() => {
    setAsking(true);
    void onNewest().then(() => setAsking(false));
  }}>${isAsking2 ? "正在查…" : "用现在最新的"}</button></div><//>`}
      ${!needsVersion && canTry && !works && fe`<div><button class="btn sm" disabled=${isTrying} onClick=${() => void onTry()}>${isTrying ? "正在试…" : card.type === "command" ? "在这台电脑上启动它，试一下" : "用你的密钥连一下，试试"}</button></div>`}
      ${!canTry && fe`<div class="small muted">换了地址的，这里不试：你填过的密钥是给原来那个地址的。</div>`}
      ${works && fe`<div class=${`small ${works.isGood ? "muted" : "warnfg"}`}>${tried.kind === "login" ? "试过了：要登录，同事用他自己的账号" : works.isGood ? `试过了：能${card.type === "command" ? "启动" : "连上"}，${works.text}` : `在你这里没试成：${works.text}。也能送，但同事多半也用不了`}</div>`}
    <//>
    <${Field} label="一句话，它能做什么"><input class="input" aria-label="它能做什么" value=${words} placeholder="例如：查线上日志" onInput=${(event) => onChange({ words: valueOf2(event) })} /><//>
    ${card.keys.map(({ name: key }) => fe`
      <${Field} key=${key} label=${`${key}${open.includes(key) ? "：值给大家看" : "：同事自己填，去哪里拿？"}`}>
        ${!open.includes(key) && fe`<input class="input" aria-label=${`${key} 去哪里拿`} value=${hows[key] ?? ""} placeholder="例如：日志系统的“个人设置”里生成，只读就够" onInput=${(event) => onChange({ hows: { ...hows, [key]: valueOf2(event) } })} />`}
        ${mayBeOpen[key] !== void 0 && fe`<${Tick} on=${open.includes(key)} title=${`这个值给大家看：${mayBeOpen[key]}`} onChange=${(isOn) => onChange({ open: isOn ? [...open, key] : open.filter((one) => one !== key) })} />`}
      <//>`)}
    ${wrong && fe`<${Problem} what="没有送出去" why=${wrong} />`}`;
}
function OtherAddress({ app, own, about }) {
  const { key, name } = about;
  const [address, setAddress] = G("");
  const [isThere3, setThere] = G(false);
  if (isThere3) return fe`<${CardsToShare} app=${app} own=${own} keys=${[key]} address=${address} />`;
  const isAddress = /^https?:\/\/[^\s/]+/i.test(address) && !/^https?:\/\/(?:localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(address);
  return fe`
    <${Dialog} isDrawer title=${`让大家都能用 ${name}`} onClose=${app.acts.closeDialog} foot=${fe`<${Cancel} app=${app} /><button class="btn pri" disabled=${!isAddress} onClick=${() => setThere(true)}>接着看卡片</button>`}>
      <${Form}>
        <div>它现在的地址只在你的电脑上有。先把它放到大家连得到的机器上，再写那边的地址。</div>
        <${Field} label="别人也连得上的地址" about="你自己那份不变。"><input class="input mono" aria-label="别人也连得上的地址" value=${address} placeholder="https://…" onInput=${(event) => setAddress(valueOf2(event).trim())} /><//>
      <//>
    <//>`;
}

// src/view/skills/team-dialogs.ts
function TakeOff({ app, own: { state, acts }, about }) {
  const { ids } = about;
  const all = Q([...teamOf(state, "skill"), ...teamOf(state, "mcp")].filter(({ id }) => ids.includes(id))).current;
  const [why, setWhy] = G("");
  const [isGoing, setGoing] = G(false);
  const [text, setText] = G("");
  if (all.length === 0) return fe`<${NotThere2} app=${app} />`;
  const title = all.length > 1 ? `${all.length} 个` : all[0].title;
  const go = async () => {
    setGoing(true);
    const trouble = await acts.stop(all, why.trim());
    setGoing(false);
    if (trouble) return setText(trouble);
    app.acts.closeDialog();
  };
  return fe`
    <${Dialog} title=${`下架 ${title}？`} filled=${why.trim() !== ""} onClose=${app.acts.closeDialog} foot=${fe`<${Cancel} app=${app} /><button class="btn pri danger" disabled=${isGoing} onClick=${() => void go()}>${isGoing ? "正在下架…" : "下架"}</button>`}>
      ${all.length > 1 && fe`<div class="mono small anywhere">${all.map((one) => one.title).join("、")}</div>`}
      <div class="small muted">装着的人照样能用，不再更新。</div>
      <label class="lbl" for="skills-why">为什么下架</label>
      <input id="skills-why" class="input" value=${why} onInput=${(event) => setWhy(event.target.value)} placeholder="可以不写。例如：第 2 版会清错库" />
      ${text && fe`<div class="note danger mt8" role="alert">没有下架：${text}</div>`}
    <//>`;
}

// src/view/skills/index.ts
var DIALOGS2 = { share: Share, cards: Cards, address: OtherAddress, install: Install, many: Many, update: Update, takeOff: TakeOff, addServer: AddServer, updateServer: UpdateServer, lostKeys: LostKeys };
function first({ state, acts }) {
  const all = state.skills.value?.team.filter(({ isTeams }) => isTeams) ?? [];
  if (all.length === 0) return null;
  const missing2 = all.filter(({ here }) => here === "no");
  return { id: "skills", title: "让你的 AI 会办团队的事", about: `装上${missing2.map(({ title }) => `“${title}”`).join("、")}，以后直接跟 AI 说话就行。`, name: "装上", act: () => void acts.installMany(missing2.map(({ id }) => id)), isDone: missing2.length === 0 };
}
var isWaitedFor = (state) => isAdminIn2(state) && KINDS4.some((kind) => waitingOf(state, kind).length > 0);
var skills = definePage({
  id: "skills",
  name: "技能",
  block: "skills",
  label: "本机、团队还是管理",
  isAcross: true,
  halves: ({ state }) => [{ id: "local", name: "本机" }, { id: "team", name: "团队" }, ...isAdminIn2(state) ? [{ id: "admin", name: "管理", count: KINDS4.reduce((sum, kind) => sum + waitingOf(state, kind).length, 0) }] : []],
  initial: initial4,
  kept: ["filter"],
  createActs,
  read: ({ acts }) => acts.read(),
  readTodo: ({ acts }) => acts.read(),
  hear: ({ acts }) => acts.heard(),
  hasDot: ({ state }) => isWaitedFor(state) || KINDS4.some((kind) => localOf(state, kind).some((one) => one.state === "update")),
  first,
  menu: menuOf,
  Tools,
  Head,
  Body: Body2,
  Beside: BesideThis,
  Dialog: ({ app, own, kind, about }) => {
    const Shown2 = DIALOGS2[kind];
    return Shown2 ? fe`<${Shown2} key=${`${kind} ${about?.id ?? ""}`} app=${app} own=${own} about=${about} />` : null;
  }
});

// src/view/shell/pages.ts
var PAGES = [feishu, knowledge, skills];
var pagesIn = (pages, { status }) => pages.filter(({ block: block2 }) => status.value?.blocks?.includes(block2));
var pageIn = (state) => state.page === "todo" || pagesIn(PAGES, state).some(({ id }) => id === state.page) ? state.page : "sessions";
function halfIn(page2, state) {
  const [halves, chosen = ""] = [page2.halves(state), state.halves[page2.id]];
  return halves.length === 0 ? chosen : (halves.find(({ id }) => id === chosen) ?? halves[0]).id;
}
var keptOf = (pageStates) => Object.fromEntries(PAGES.flatMap(({ id, kept: kept3 }) => {
  const state = pageStates[id];
  return state && kept3.length > 0 ? [[id, Object.fromEntries(kept3.filter((name) => state[name] !== void 0).map((name) => [name, state[name]]))]] : [];
}));
var keptForNow = (pageStates) => Object.fromEntries(Object.entries(pageStates).map(([id, state]) => {
  const begins = { ...PAGES.find((page2) => page2.id === id)?.initial };
  return [id, Object.fromEntries(Object.entries(state).filter(([name, value]) => value !== null || (begins[name] ?? null) === null))];
}));

// src/view/in-orca.ts
function createInOrcaActs({ store, asker, clock, tell, openHere, closeHere }) {
  const { get, set } = store;
  let newest = 0;
  function recOf(asked3) {
    const { records } = get();
    return records[movedTo(records, asked3) ?? asked3] ?? Object.values(records).find(({ id }) => id === asked3);
  }
  async function readRec(asked3) {
    if (asked3.includes("/")) return void 0;
    const answer = await asker.ask("session.get", { id: asked3 });
    if (!answer.ok || !answer.value) return void 0;
    const read = fromServer(answer.value);
    set(({ records }) => ({ records: withRecords(records, [read]) }));
    return recOf(read.key);
  }
  async function bringing({ key }, ask, isAskedOnceMore) {
    set(({ showing: showing2, notShown: { [key]: _2, ...notShown } }) => ({ showing: [...showing2, key], notShown }));
    const asked3 = ask();
    if (isAskedOnceMore) void handOver(clock, asked3.then(({ ok }) => ok), ask);
    const answer = await asked3;
    set(({ showing: showing2, notShown }) => ({ showing: showing2.filter((one) => one !== key), ...!answer.ok && { notShown: { ...notShown, [key]: answer } } }));
    return answer;
  }
  async function showInOrca(key) {
    const { records, showing: showing2, computers } = get();
    const rec = records[key];
    if (!rec?.mine || showing2.includes(key)) return false;
    if (showing2.some((one) => !records[one]?.mine)) void asker.ask("orca-side.stay");
    set(({ inChats: { [key]: _2, ...inChats } }) => ({ inChats }));
    const { own, workspaceId = null, agent, title } = rec;
    const isHere2 = !own || unsharedIn(rec.ownId ?? "")?.hostId === null || own.hostId === computers.value?.find(({ place: place2 }) => place2 === "local")?.hostId;
    const answer = await bringing(rec, () => own ? asker.ask("session.show", { hostId: own.hostId, sessionId: own.id }) : asker.ask("session.openInOrca", { workspaceId, agent: agent.kind, sessionId: sessionIdOf(rec) }), isHere2);
    if (!answer.ok) return false;
    const found2 = answer.value;
    if (!found2) return true;
    set(({ inChats }) => ({ inChats: { ...inChats, [key]: found2 } }));
    const { tab, inSettings, open } = get();
    const isInSight = open === key || pageIn(get()) === "sessions" && tab === "mine" && !inSettings;
    if (!isInSight && found2.said) tell("ok", `「${title}」：${found2.said}。`);
    return true;
  }
  async function showOnLeft(rec) {
    const answer = await bringing(rec, () => asker.ask("orca-side.open", { id: rec.id }), false);
    if (answer.ok && answer.value) saw(store, rec.key);
    return answer.ok;
  }
  const sayNotOpened = (key, why) => set(({ notShown }) => ({ notShown: { ...notShown, [key]: { ok: false, kind: "failed", text: why } } }));
  async function go(asked3, isToWrite) {
    if (get().showing.includes(recOf(asked3)?.key ?? "")) return;
    const mine = ++newest;
    const rec = recOf(asked3) ?? await readRec(asked3);
    if (mine !== newest) return;
    if (!rec) return openHere(asked3, isToWrite);
    const { key, canOpen } = rec;
    const wasOpen = get().open;
    const not = rec.mine ? whyNotOpened(rec) : null;
    const isThere3 = !rec.mine ? await showOnLeft(rec) : hasWayInOrca(rec) && !not && await showInOrca(key);
    if (mine !== newest) return;
    if (isThere3) return wasOpen !== null && get().open === wasOpen ? closeHere() : void 0;
    if (canOpen) openHere(key, isToWrite);
    else if (!get().notShown[key]) sayNotOpened(key, not?.why ?? "Orca 没有说它在哪里");
  }
  return {
    openSession: (key) => void go(key, false),
    /** The same, and where it opens in the panel, the cursor is in its box. */
    talkIn: (key) => void go(key, true)
  };
}

// src/view/logic/address.ts
var UNENCRYPTED = /^http:\/\/(?!localhost\b|127\.|\[::1\])/i;
var isUnencrypted = (address) => UNENCRYPTED.test(address.trim());

// src/view/joining/acts.ts
function createJoiningActs({ get, set }, asker) {
  let newest = 0;
  const change = (part) => set(({ join }) => ({ join: { ...join, ...part } }));
  async function tryServer(server, isStill) {
    change({ reach: "asking" });
    const answer = await asker.ask("team.reaches", { server });
    if (isStill()) change({ reach: answer.ok ? "ok" : { text: answer.text } });
  }
  async function takeLink(pasted) {
    const mine = ++newest;
    const found2 = invitationIn(pasted);
    const [before, code] = [get().status.value?.before?.server, codeAlone(pasted)];
    change({ pasted, whose: null, failure: null, reach: null, code: "", ...found2 ?? (before && code && { server: before, code }) });
    if (!found2) return;
    void tryServer(found2.server, () => mine === newest);
    if (isUnencrypted(found2.server)) return;
    const answer = await asker.ask("team.checkCode", found2);
    if (mine === newest && answer.ok) change({ whose: answer.value });
  }
  return {
    takeLink: (pasted) => void takeLink(pasted),
    /** The address and the code each by itself, or both in one again. */
    fillApart(isApart) {
      newest++;
      change({ isApart, whose: null, failure: null, pasted: "", code: "" });
    }
  };
}
function asBefore(join, before) {
  return before ? { ...join, server: join.server || before.server, name: join.name || before.name } : join;
}

// src/view/logic/outgoing.ts
var isSaying = (job) => job.work.kind === "say";
var messageOf = ({ messageId, id, title, text, now, thread }) => ({ messageId, id, title, text, ...now && { now }, ...thread && { thread } });
var toSay = (message) => ({ kind: "say", ...messageOf(message) });
var isUndelivered = (job) => isSaying(job) && job.state === "failed";
var unsureIn = ({ jobs, begun }, ids) => [
  ...jobs.filter(isSaying).filter((job) => isUndelivered(job) && isUnsure(job)).map(({ work }) => work),
  ...begun.filter(isUnsure)
].filter(({ id }) => ids.includes(id)).map(({ messageId }) => messageId);
var undelivered = ({ jobs, begun }) => [
  ...jobs.filter(isSaying).filter(isUndelivered).map(({ work }) => work),
  ...begun.filter(({ failure }) => failure)
].map(messageOf);
var HEARD_TWICE = "再发一次的话，要是上一句其实进去了，AI 会听到两遍";
var isUnsure = ({ failure, result }) => failure?.kind === "unsure" || result?.outcome === "unsure";
var againWords = ({ tone }) => tone === "unsure" ? "再发一次" : "重试";
var whileAway = ({ mine, owner, lastState }) => {
  const computer = mine ? "那台电脑" : `${owner} 的电脑`;
  return lastState ? `没送到：${computer}没连上。不会自己补送，等它连上了再点“重试”。` : `没送到：刚才${mine ? "" : " "}${computer}没连上。现在连上了，点“重试”就送进去。`;
};
function whatBecameOf({ failure, result }, canWrite, session) {
  if (result?.isAway && canWrite) return { tone: "failed", note: whileAway(session) };
  const why = failure?.text ?? result?.why ?? "";
  if (!isUnsure({ failure, result })) return { tone: "failed", note: `${canWrite ? result?.isLost ? "没送进去" : "没送到" : "你这句话没有送进去，以后也不会自己补送"}：${why}` };
  if (why.includes("“编辑”")) return { tone: "unsure", note: `${why}。` };
  const said = why.includes("不确定") ? why : `不确定${canWrite ? "" : "你这句话"}送到没有：${why}`;
  return { tone: "unsure", note: `${said}。${canWrite ? `${HEARD_TWICE}。` : "先看一眼上面的对话里有没有它"}` };
}
function waitingNote({ agent, owner, mine }) {
  const whose3 = mine ? "你" : ` ${owner} `;
  return `还没送出去。等${whose3}的 ${agent.name} 停下来，会自动送进去：它正在干活，随时可能要${mine ? "你" : "主人"}确认，现在送会被当成点了“同意”。这段时间 Orca 要开着；那台电脑断开的话，就不送了。`;
}
var AWAY = { tone: "going", note: "连不上服务器，网好了自动送。这段时间 Orca 要开着。" };
var notBackYet = ({ owner, mine }) => ({ tone: "going", note: `服务器刚重新开，${mine ? "那台电脑" : `${owner} 的电脑`}还没连上，连上了自动送。这段时间 Orca 要开着。` });
var LOOKING = { tone: "going", note: "正在看刚才那句送到没有…" };
var goingIn = ({ jobs, begun }, id) => [
  ...jobs.filter(isSaying).filter(({ state }) => state === "running").map(({ work, startedAt }) => ({ ...work, at: startedAt })),
  ...begun.filter(({ failure }) => !failure)
].filter((one) => one.id === id);
var isAwayFrom = (jobs, id) => jobs.some((job) => Boolean(job.away || job.asks) && isSaying(job) && job.work.id === id);
function outgoingIn(all, { id, state, agent, owner, mine, lastState }, canWrite) {
  const ARRIVED = { tone: "arrived", note: isRunning(state) ? `已送进会话。${agent.name} 忙完手上这一步才会看到，正在做的不会停。` : `已送进会话，等 ${agent.name} 回答。` };
  const IN_QUEUE = { tone: "going", note: "排在它的聊天里，轮到它就送进去。没有送成的话，会连同原因回到这里。" };
  const first2 = goingIn(all, id)[0]?.messageId;
  const shown3 = (message, at, how) => message.id === id ? [{ messageId: message.messageId, text: message.text, at, ...how }] : [];
  const going = ({ messageId }) => ({ tone: "going", note: messageId === first2 ? `${DOING.say}…` : "排队中，等上一条送到" });
  const WAITS2 = { tone: "going", note: waitingNote({ agent, owner, mine }), waits: true };
  const isLong2 = isAwayFrom(all.jobs, id);
  const onTheWay = ({ work, waits, away, asks, behind }) => away ? { ...away === "server" ? AWAY : notBackYet({ owner, mine }), ...waits && { waits: true } } : asks ? LOOKING : waits ? WAITS2 : { ...going(work), ...behind && isLong2 && { waits: true } };
  return [
    ...all.sent.flatMap((one) => shown3(one, one.at, one.waits ? IN_QUEUE : ARRIVED)),
    ...all.jobs.filter(isSaying).flatMap((job) => job.state === "done" ? [] : shown3(job.work, job.startedAt, job.state === "running" ? onTheWay(job) : whatBecameOf(job, canWrite, { mine, owner, lastState }))),
    ...all.begun.flatMap((one) => shown3(one, one.at, one.failure ? whatBecameOf(one, canWrite, { mine, owner, lastState }) : going(one)))
  ];
}
function allOutgoingIn(all, rec) {
  const id = readAs(rec);
  if (!id) return [];
  return [...rec.ownId && rec.ownId !== id ? outgoingIn(all, { ...rec, id: rec.ownId }, isWritable(rec)) : [], ...outgoingIn(all, { ...rec, id }, isWritable(rec))];
}
var isLeftHere = (all, rec) => allOutgoingIn(all, rec).some(({ tone, waits }) => tone === "failed" || tone === "unsure" || waits === true);
var WAIT_FOR_SENT = 10 * 6e4;
function stillSent(sent, id, turns, me, now) {
  let used = -1;
  return sent.filter((one) => {
    if (one.id !== id) return true;
    const first2 = Math.max(used, turns.findIndex((turn) => turn.id === one.after)) + 1;
    const arrived = turns.findIndex((turn, index) => index >= first2 && turn.from === "person" && (turn.by ? turn.by.id === me : isUnshared(id)));
    if (arrived !== -1) used = arrived;
    return arrived === -1 && (one.waits === true || now - one.at < WAIT_FOR_SENT);
  });
}

// src/view/off-server.ts
var MOST4 = 50;
function createOffServer({ store: { get, set }, moveDraft }) {
  const isStoppedHere = (id) => get().stoppedHere.includes(id);
  return {
    isStoppedHere,
    /** `is`: false where that did not work out. */
    stopsHere(id, is) {
      set(({ stoppedHere }) => ({ stoppedHere: [...stoppedHere.filter((one) => one !== id), ...is ? [id] : []].slice(-MOST4) }));
    },
    /** @returns whether it goes on so: not one that is on none of their computers, as far as is known */
    goesOn(key) {
      const { records: { [key]: rec }, drafts } = get();
      if (!rec?.id || !rec.own || !rec.ownId) return false;
      const { id, ownId, title, thread } = rec;
      if (drafts[id]) moveDraft(id, { id: ownId, title, canEdit: true, ...thread && { thread } });
      set(({ records, dialog }) => {
        const isOver = dialog && "key" in dialog && dialog.key === key && (dialog.kind === "takeOver" || isStoppedHere(id));
        return { records: withoutServer(records, key), dialog: isOver ? null : dialog };
      });
      return true;
    }
  };
}

// src/view/opening.ts
var SLOW = 1e4;
function createOpening({ store: { get, set }, asker, clock, isStopped, takeStatus, takeJobs }) {
  function askForTeam(filter, isWanted) {
    return new Promise((resolve) => {
      let callOff = () => {
      };
      const ask = () => {
        void asker.ask("panel.open", { filter }).then((answer) => {
          callOff();
          resolve(answer);
        });
        callOff = clock.later(SLOW, () => {
          if (isStopped() || !isWanted()) return;
          set({ isServerSlow: true });
          ask();
        });
      };
      ask();
    });
  }
  async function readWho() {
    const [who, jobs] = await Promise.all([asker.ask("team.status"), asker.ask("jobs.list")]);
    if (isStopped() || get().status.value !== null) return;
    if (who.ok) takeStatus(who.value);
    if (jobs.ok) takeJobs(jobs.value);
  }
  return { askForTeam, readWho };
}

// src/view/own-acts.ts
var OLDER_EVERY = 170;
var PATIENCE = 3e3;
var AT_ONCE3 = 300;
var OTHERS_EVERY = 25e3;
var LACKING_TRIES = 5;
var isListedAlone = (rec) => rec !== void 0 && !rec.id && !rec.own && !rec.ownId;
var countFound = (state) => foundOwn(state, knownForGood(state)).length;
var askedAgain = ({ own: { older } }) => Object.fromEntries(Object.entries(older).map(([place2, one]) => [place2, { ...one, failure: null }]));
function createOwnActs({ store: { get, set }, asker, clock, isStopped, showsMine }) {
  let newest = 0;
  const newestOf3 = /* @__PURE__ */ new Map();
  let reader = 0;
  const slow = /* @__PURE__ */ new Set();
  const lacking = /* @__PURE__ */ new Map();
  let wanted = BATCH;
  const olderDueIn = pacer(clock, OLDER_EVERY);
  const change = (part) => set(({ own }) => ({ own: { ...own, ...part } }));
  const changeOlder = (place2, part) => change({ older: { ...get().own.older, [place2]: { ...olderOn(get(), place2), ...part } } });
  const changeMine = (place2, part) => set(({ mine }) => ({ mine: { ...mine, [place2]: { ...mine[place2] ?? unread2(), ...part } } }));
  function adding(add) {
    set((now) => {
      const more = add(now);
      const then = { ...now, ...more };
      return { ...more, ownView: withTopOpen(now.ownView, placesOf(foundOwn(then), then)) };
    });
  }
  async function readMine(which = "all", within2 = AT_ONCE3) {
    const mine = ++newest;
    if (which === "all") void readFollowing();
    set(({ computers }) => ({ computers: { ...computers, reading: true } }));
    const asked3 = asker.ask("computers.list");
    const { value, isLast } = get().computers;
    if (value !== null && !isLast || await isInTime(clock, asked3, within2)) return takeListed(await asked3, mine, which);
    if (isStopped() || mine !== newest) return;
    void asked3.then((listed) => takeListed(listed, mine, which, true));
    await readHere2();
  }
  async function takeListed(listed, mine, which, isHereRead = false) {
    if (isStopped() || mine !== newest) return;
    if (!listed.ok) {
      set(({ computers }) => ({ computers: { ...computers, reading: false, failure: listed } }));
      return isHereRead ? void 0 : readHere2();
    }
    takeComputers(listed.value);
    const asked3 = (get().computers.value ?? []).filter((one) => isHere(one) ? !isHereRead : which === "all" || !get().mine[one.place] || get().mine[one.place].isLast);
    if (which !== "all") readOthersSoon();
    const [here, others] = [asked3.filter(isHere), asked3.filter((one) => !isHere(one))];
    const isRead = Promise.all(here.map((one) => readFrom(one)));
    for (const one of others) void readFrom(one);
    await isRead;
  }
  async function readHere2() {
    const answer = await asker.ask("computers.here");
    if (isStopped() || !answer.ok || !get().status.value?.me) return;
    const here = answer.value;
    set(({ computers }) => ({ computers: { ...computers, value: [here, ...(computers.value ?? []).filter((one) => !isHere(one))] } }));
    const { value, isLast } = get().mine[here.place] ?? unread2();
    await readFrom(here, value === null || isLast);
  }
  function takeComputers(all) {
    const there = new Set(all.filter(isThere).map(({ place: place2 }) => place2));
    const only2 = (by) => Object.fromEntries(Object.entries(by).filter(([place2]) => there.has(place2)));
    set(({ mine, own }) => ({ computers: { value: all, reading: false, failure: null }, mine: only2(mine), own: { ...own, older: only2(own.older) } }));
  }
  async function readFrom(computer, soon) {
    const { place: place2, hostId } = computer;
    if (!isThere(computer) || !hostId) return;
    const mine = (newestOf3.get(place2) ?? 0) + 1;
    newestOf3.set(place2, mine);
    changeMine(place2, { reading: true });
    const answer = await asker.ask("computers.allSessions", { hostId, ...soon && { soon } });
    const me = get().status.value?.me;
    if (isStopped() || newestOf3.get(place2) !== mine || !get().mine[place2] || !me) return;
    if (!answer.ok) return changeMine(place2, { reading: false, failure: answer });
    takeSessions(place2, answer.value, me);
    if (soon && (answer.value.isAlone || answer.value.isPart)) return void readFrom(computer);
    void readOlder();
  }
  function takeSessions(place2, { sessions, ...about }, me, isLast = false) {
    const rows = sessions.map((session) => fromOwn(session, me));
    adding((now) => {
      const newer = isLast ? rows.flatMap(({ key }) => now.records[key] ?? []) : [];
      return {
        records: withRecords(pointingOn(withRecords(now.records, counting(now, place2, rows)), rows), newer),
        own: { ...now.own, older: { ...now.own.older, [place2]: olderBeside(now, place2, rows, about.allSince) } },
        mine: { ...now.mine, [place2]: { value: { ...about, keys: keysOf(rows) }, reading: isLast && (now.mine[place2]?.reading ?? false), failure: null, ...isLast && { isLast } } }
      };
    });
  }
  async function showLast() {
    const computers = get().computers.value ?? await asker.last("computers.list");
    if (isStopped() || !computers || !get().status.value?.me) return;
    if (get().computers.value === null) set((now) => ({ computers: { ...now.computers, value: computers, isLast: true } }));
    await Promise.all(computers.filter(isThere).map(async ({ place: place2, hostId }) => {
      const list = await asker.last("computers.allSessions", { hostId });
      const { status, computers: now, mine } = get();
      if (!isStopped() && list && status.value?.me && !mine[place2]?.value && now.value?.some((one) => one.place === place2 && isThere(one))) takeSessions(place2, list, status.value.me, true);
    }));
  }
  const readOthersSoon = paced(clock, OTHERS_EVERY, () => {
    if (!showsMine()) return;
    for (const one of get().computers.value ?? []) if (!isHere(one) && !get().mine[one.place]?.reading) void readFrom(one);
  });
  const lacksSome = (state) => showsMine() && nextOlder(state) !== null && listedOf(state).every(({ place: place2 }) => state.mine[place2].value.orca.kind !== "reading") && !state.own.isStopped && (isBehind(state) || countFound(state) < wanted);
  function keepEnd() {
    const state = get();
    const isPassing = listedOf(state).some((one) => isPassedOver(state, one));
    if (isPassing || state.own.end !== void 0) change({ end: isPassing || isBehind(state) ? knownSince(state) : void 0 });
  }
  async function readOlder() {
    if (get().own.reading) return;
    const mine = reader;
    while (lacksSome(get())) {
      const { place: place2, before } = nextOlder(get());
      if (!get().own.reading) change({ reading: true });
      const wait = olderDueIn();
      if (wait > 0) await clock.wait(wait);
      if (isStopped() || mine !== reader) return;
      changeOlder(place2, { asked: "now" });
      const answered = askOlder(place2, before);
      const isInTime2 = await Promise.race([answered.then(() => true), clock.wait(slow.has(place2) ? 0 : PATIENCE).then(() => false)]);
      if (isStopped() || mine !== reader) return;
      if (isInTime2 || olderOn(get(), place2).asked !== "now") continue;
      slow.add(place2);
      changeOlder(place2, { asked: "late" });
      keepEnd();
      void answered.then(() => mine === reader ? readOlder() : void 0);
    }
    if (get().own.reading) change({ reading: false });
  }
  async function askOlder(place2, before) {
    const [mine, since] = [reader, clock.now()];
    const answer = await asker.ask("computers.olderSessions", { place: place2, before, limit: BATCH });
    if (clock.now() - since < PATIENCE) slow.delete(place2);
    const state = get();
    if (isStopped() || mine !== reader || !state.own.older[place2]?.asked) return;
    if (!state.mine[place2]?.value || sinceOn(state, place2) !== before) changeOlder(place2, { asked: void 0 });
    else if (!answer.ok) changeOlder(place2, { failure: answer, asked: void 0 });
    else {
      const { sessions, more, isPart } = answer.value;
      takeOlder(place2, sessions.map((session) => fromOwn(session, state.status.value.me)), { since: more ? sessions.at(-1)?.updatedAt ?? before - 1 : null, asked: void 0 });
      if (isPart) lack(place2, before);
    }
    keepEnd();
  }
  function lack(place2, before) {
    const isAsked = lacking.has(place2);
    lacking.set(place2, Math.max(before, lacking.get(place2) ?? before));
    if (!isAsked) void readLacking(place2);
  }
  async function readLacking(place2) {
    for (let tries = 0; tries < LACKING_TRIES; tries++) {
      const before = lacking.get(place2);
      const answer = await asker.ask("computers.olderInOrca", { place: place2, before });
      const { status, mine, own } = get();
      if (isStopped() || !status.value?.me || !mine[place2]?.value || !own.older[place2]) break;
      if (!answer.ok) continue;
      const since = sinceOn(get(), place2);
      takeOlder(place2, answer.value.filter(({ updatedAt }) => since === null || updatedAt >= since).map((session) => fromOwn(session, status.value.me)));
      if (lacking.get(place2) === before) break;
    }
    lacking.delete(place2);
  }
  function takeOlder(place2, sessions, so = {}) {
    for (const { key } of sessions) if (key !== sharedKeyOf(key) && isListedAlone(get().records[sharedKeyOf(key)])) set((now) => withKey(now, sharedKeyOf(key), key));
    const state = get();
    const isKnown = new Set(keysOf(knownOwn(state)));
    const isListed = new Set(keysOn(state, place2));
    const read = sessions.map((rec) => isKnown.has(rec.key) || isListed.has(rec.key) ? { ...rec, updatedAt: state.records[rec.key].updatedAt } : rec);
    const older = { ...olderOn(state, place2), keys: [...olderOn(state, place2).keys, ...keysOf(read).filter((key) => !isListed.has(key))], ...so };
    adding((now) => ({ records: withRecords(now.records, counting(state, place2, read)), own: { ...now.own, older: { ...now.own.older, [place2]: older } } }));
  }
  function shared({ work, result }) {
    if (work.kind !== "share") return;
    const { hostId, sessionId, access: { visibility, role, grants } } = work;
    const { id } = result;
    const named2 = Object.values(get().records).filter(({ own }) => own?.hostId === hostId && own.id === sessionId);
    const rec = named2.find(({ key: key2 }) => key2 !== sharedKeyOf(key2)) ?? named2[0];
    if (!rec || !id) return;
    const nameOf6 = (userId) => get().people.find((one) => one.id === userId)?.name;
    set(({ records }) => ({ records: { ...records, [rec.key]: { ...rec, id, stored: void 0, visibility, role, grants: grants.map((one) => ({ ...one, name: one.name ?? nameOf6(one.userId) })), canOpen: true, canEdit: true } } }));
    const key = sharedKeyOf(rec.key);
    if (key !== rec.key) set((state) => withKey(state, rec.key, key));
  }
  async function showOn(place2) {
    set({ page: "sessions", tab: "mine", inSettings: false });
    await readMine();
    const state = get();
    const there = placesOf(foundOwn(state), state).find(({ on }) => on === place2);
    if (there && !state.ownView.open.includes(there.id)) toggleOwnPlace(there.id);
  }
  const refresh = paced(clock, LIST_EVERY, () => {
    const here = get().computers.value?.find(isHere);
    if (!showsMine() || !here) return;
    if (get().computers.reading || get().mine.local?.reading) return refresh();
    void readFrom(here);
  });
  function readOn() {
    wanted = countFound(get()) + BATCH / 2;
    change({ isStopped: false, older: askedAgain(get()) });
    void readOlder();
  }
  const narrowNow = () => {
    typing.callOff();
    const words = (get().own.typed ?? get().ownView.words).trim();
    if (words === get().ownView.words) return;
    set(({ ownView }) => ({ ownView: { ...ownView, words } }));
    wanted = BATCH;
    change({ isStopped: false, rows: {}, older: askedAgain(get()) });
    void readOlder();
  };
  const typing = onceQuiet(clock, SEARCH_AFTER, narrowNow);
  function typeOwn(typed, isComposing = false) {
    change({ typed });
    typing.callOff();
    if (!typed) narrowNow();
    else if (!isComposing) typing.ask();
  }
  function toggleOwnPlace(id) {
    set(({ ownView }) => ({ ownView: toggled(ownView, id) }));
  }
  async function readFollowing() {
    if (!get().status.value?.blocks?.includes("feishu")) {
      if (get().following.length > 0) set({ following: [] });
      return;
    }
    const answer = await asker.ask("feishu.project.following");
    if (!isStopped() && answer.ok) set({ following: answer.value });
  }
  return {
    refresh,
    shared,
    readFollowing,
    showLast,
    /** Without waiting for the server, which is known to be slow. */
    readMineAtOnce: () => readMine("all", 0),
    /** Something changed with a session of theirs that is on the server. */
    readChanged: () => void readMine("here first"),
    /** Orca tells of what an agent is at, but not that it has ended: as long as a row says that its session is open there, it is looked at again now and then. So are the other computers. */
    lookAgain() {
      if (knownOwn(get()).some((rec) => isToldByOrca(rec) && isOpen(rec.state))) refresh();
      readOthersSoon();
    },
    /** Nobody is in the team any more: what was asked for them is not taken. */
    forget() {
      newest++;
      reader++;
    },
    acts: {
      readMine: () => readMine(),
      showOn: (place2) => void showOn(place2),
      typeOwn,
      narrowNow,
      toggleOwnPlace,
      showMoreOf: (id) => change({ rows: withMore(get().own.rows, id) }),
      /** Looks further back than before. */
      readOlderOwn: readOn,
      stopLooking: () => change({ isStopped: true })
    }
  };
}

// src/view/places.ts
var screenIn = (state, half) => {
  const page2 = pageIn(state);
  return page2 === "sessions" ? state.tab : page2 === "todo" ? page2 : `${page2} ${half}`;
};
var WRITTEN_AFTER = 200;
function createPlaces({ get, set }, clock) {
  const now = {};
  const written2 = onceQuiet(clock, WRITTEN_AFTER, () => set(({ scrolled }) => ({ scrolled: { ...scrolled, ...now } })));
  return {
    scrolledTo(screen, top) {
      now[screen] = top;
      written2.ask();
    },
    placeOf: (screen) => now[screen] ?? get().scrolled[screen] ?? 0
  };
}
function contentsOf(state, screen) {
  const { team, ownView } = state;
  if (screen === "team") return team.value && JSON.stringify([team.value.searched, team.value.narrowed]);
  if (screen === "mine") return listedOf(state).length > 0 ? ownView.words : null;
  return screen;
}

// src/view/queue-acts.ts
var STILL_LOOKING = 3e4;
var STILL_EDITING = 45e3;
function createQueueActs({ store, asker, clock, tell, tellHere, isInSight, giveBack }) {
  const { get, set } = store;
  let looking = null;
  let holding = () => {
  };
  let newest = 0;
  let lastEdit = 0;
  const change = (now) => set(({ queue }) => ({ queue: { ...queue, ...now } }));
  const sessionId = () => {
    const { opened: opened4, records } = get();
    return opened4 ? records[opened4.key]?.id ?? null : null;
  };
  function follow2() {
    const id = sessionId();
    if (id === (looking?.id ?? null)) return;
    looking?.again();
    if (get().queue.editing && !get().queue.editing.saving && looking) void stopEditing();
    looking = id ? { id, again: () => {
    } } : null;
    set({ queue: NO_QUEUE });
    if (id) void read();
  }
  async function read() {
    const now = looking;
    if (!now) return;
    now.again();
    if (!isInSight()) return;
    now.again = clock.later(STILL_LOOKING, () => void read());
    const mine = ++newest;
    const answer = await asker.ask("session.queue", { id: now.id });
    if (mine !== newest || looking !== now) return;
    if (!answer.ok) return answer.kind === "old_server" ? change({ value: null }) : void 0;
    change({ value: answer.value });
    const { editing } = get().queue;
    if (editing && !editing.saving && !isStillThere(answer.value, editing)) loseEdit(editing, "gone");
  }
  function sightChanged() {
    if (looking) void read();
  }
  function hear(heard) {
    if (heard.what === "queue" && heard.sessionId === looking?.id) void read();
    if (heard.what === "status" && looking) void read();
  }
  async function ask(what, doing, key) {
    if (get().queue.doing[key]) return null;
    change({ doing: { ...get().queue.doing, [key]: doing } });
    const answer = await asker.ask("session.queueAct", what);
    const { [key]: _2, ...others } = get().queue.doing;
    change({ doing: others });
    await read();
    return answer;
  }
  const refused = ({ text }) => tellHere("warn", text);
  async function simply(what, doing, key) {
    const answer = await ask(what, doing, key);
    if (!answer) return;
    if (!answer.ok) refused(answer);
    else if ("lost" in answer.value) tellHere("warn", `${answer.value.text}。`);
    else if (answer.value.done === "waits") tellHere("warn", "智能体这会儿收不了插进来的话，队伍又刚变过，没能排到最前。这条还在排着，可以再点一次。");
    else if (answer.value.done === "next") tellHere("ok", "智能体这会儿收不了插进来的话。这条排到了最前，它一能收就送。");
  }
  function sendNow(entry) {
    const version = entriesOf(get().queue.value).find(({ id }) => id === entry)?.version;
    if (looking) void simply({ id: looking.id, act: "now", entry, ...version && { version } }, "now", entry);
  }
  function sendFirstNow() {
    const first2 = firstToGo(get().queue.value);
    if (first2) sendNow(first2);
  }
  function remove(entry) {
    if (looking) void simply({ id: looking.id, act: "delete", entry }, "delete", entry);
  }
  function move(entry, where) {
    const beside2 = where ? besides(entriesOf(get().queue.value), entry, where) : {};
    if (looking && beside2) void simply({ id: looking.id, act: "move", entry, ...beside2 }, "move", entry);
  }
  function resume() {
    if (looking) void simply({ id: looking.id, act: "resume" }, "resume", "resume");
  }
  async function edit(entry) {
    if (!looking || get().queue.editing) return;
    const { id } = looking;
    const editId = `edit-${clock.now().toString(36)}-${++lastEdit}-${Math.random().toString(36).slice(2)}`;
    const answer = await ask({ id, act: "hold", entry, editId }, "edit", entry);
    if (!answer) return;
    if (!answer.ok) return refused(answer);
    if ("lost" in answer.value) return tellHere("warn", `${answer.value.text}。`);
    if (looking?.id !== id) return void asker.ask("session.queueAct", { id, act: "release", entry, editId });
    const { seen = "", text = "" } = answer.value;
    change({ editing: { sessionId: id, id: entry, editId, seen, text, saving: false } });
    holdOn(text);
  }
  function holdOn(before) {
    holding = clock.later(STILL_EDITING, () => {
      const [now, { editing }] = [looking, get().queue];
      if (!now || !editing) return;
      holdOn(editing.text);
      if (editing.text === before) return;
      void asker.ask("session.queueAct", { id: now.id, act: "renew", entry: editing.id, editId: editing.editId }).then((answer) => {
        const still = get().queue.editing;
        if (!answer.ok || still?.editId !== editing.editId || still.saving) return;
        if ("lost" in answer.value) loseEdit(still, answer.value.lost);
        else if (answer.value.seen && answer.value.seen !== still.seen) loseEdit(still, "changed");
      });
    });
  }
  function typeEdit(text) {
    const { editing } = get().queue;
    if (editing) change({ editing: { ...editing, text } });
  }
  async function saveEdit() {
    const [now, { editing }] = [looking, get().queue];
    if (!now || !editing || editing.saving || !editing.text.trim()) return;
    change({ editing: { ...editing, saving: true } });
    const { id: entry, editId, seen, text } = editing;
    const answer = await ask({ id: now.id, act: "edit", entry, editId, seen, text }, "edit", entry);
    const isShown = get().queue.editing?.editId === editId;
    if (answer?.ok && !("lost" in answer.value)) return isShown ? endEdit() : void 0;
    if (answer?.ok) return loseEdit(editing, answer.value.lost);
    if (isShown) change({ editing: { ...editing, saving: false } });
    else giveBack(editing.sessionId, text);
    if (answer) refused(answer);
  }
  async function stopEditing() {
    const [now, { editing }] = [looking, get().queue];
    endEdit();
    if (now && editing) await asker.ask("session.queueAct", { id: now.id, act: "release", entry: editing.id, editId: editing.editId });
  }
  function endEdit() {
    holding();
    change({ editing: null });
  }
  function loseEdit({ sessionId: sessionId2, editId, text }, why) {
    if (get().queue.editing?.editId === editId) endEdit();
    giveBack(sessionId2, text);
    tell("warn", LOST_EDIT[why]);
  }
  store.watch(follow2);
  return {
    hear,
    sightChanged,
    acts: { sendNow, sendFirstNow, remove, move, resume, edit, typeEdit, saveEdit, stopEditing, fold: (folded) => change({ folded }) }
  };
}

// src/view/logic/following.ts
var START = { atNewest: true, news: false };
var NEAR2 = 8;
function follow(now, moved) {
  if (moved.kind === "more") return { next: { ...now, atNewest: false }, read: false };
  if (moved.kind === "changed") return now.atNewest ? { next: now, read: true } : { next: { ...now, news: true }, read: false };
  const atNewest = moved.kind !== "scrolled" || moved.fromEnd < NEAR2;
  return atNewest ? { next: START, read: now.news } : { next: { ...now, atNewest }, read: false };
}
var wayToNewest = ({ atNewest, news }) => atNewest ? "" : news ? "有新内容，回到最新" : "回到最新";

// src/view/logic/no-answer.ts
function whyNot4({ why, owner }, now, { isTrying = false } = {}) {
  return wordsFor(why, { now, owner, isTrying, clock: atTime }) ?? { is: "", next: "" };
}

// src/view/logic/what-is-new.ts
var timesOf = (step) => step.kind === "text" ? [step.at] : step.calls.map(({ at }) => at);
function newestIn(turns) {
  let newest = null;
  for (const turn of turns) for (const at of [turn.at, ...turn.steps.flatMap(timesOf)]) if (newest === null || at > newest) newest = at;
  return newest;
}
function newFrom(turns, seen, isMine, hasOlder) {
  for (const [nth, turn] of turns.entries()) {
    if (turn.at > seen && nth === 0 && hasOlder) return null;
    if (turn.at > seen && !isMine(turn)) return { turn: turn.id, over: "turn" };
    if (turn.steps.some((step) => step.kind === "text" && step.at > seen)) return { turn: turn.id, over: "answer" };
  }
  return null;
}

// src/view/logic/now-line.ts
var QUIET = 3e4;
var LATE = 15e3;
var newestOf = ({ updatedAt }, turns) => Math.max(updatedAt, newestIn(turns) ?? 0);
var JUST_BEFORE = 1e4;
var quietSince = (newest, { wentOn, newestThen }) => newest > newestThen || wentOn - newest < JUST_BEFORE ? newest : wentOn;
function begunAt(turns, doing) {
  const last = turns.at(-1)?.steps.at(-1);
  return last?.kind === "calls" && last.calls.findLast(({ name, output }) => name === doing?.name && output === "")?.at || null;
}
function stepAtEnd(turns) {
  if (!turns) return void 0;
  const last = turns.at(-1)?.steps.at(-1);
  const call = last?.kind === "calls" ? last.calls.findLast(({ output }) => output === "") : void 0;
  return call ? { name: call.name, about: call.about } : null;
}
function nowLine(session, now) {
  const { agent, state, lastState, doing, mine, owner, preview, updatedAt } = session;
  if (state === "waiting") return { kind: "waiting", ...waitingLine({ agent, doing, mine, owner }, now) };
  if (lastState) return { kind: "away", text: `没连上，${lastSeen(lastState)}`, note: `${mine ? "会话所在的" : `${owner} 的`}电脑关机、睡眠或者断网时会这样，连上后自动更新。` };
  if (!isAtWork(session)) return null;
  const mayWait = isClaude(agent) ? "" : `也可能停在等${mine ? "你" : ` ${owner} `}批准，这里看不出来。`;
  if (doing) return { kind: "running", text: activity(doing, false), note: mayWait };
  const trying = preview?.retry && tryingLine(session, preview.text, preview.retry, now);
  if (trying && now < trying.until) return trying.line;
  if (doing === void 0 || now - updatedAt < QUIET) return { kind: "running", text: `${agent.name} 正在想`, note: mayWait };
  const look = mine ? "点“在 Orca 里打开”看一眼。" : `到 ${owner} 的电脑上看一眼。`;
  return { kind: "running", lasts: `已经 ${lasting(updatedAt, now)}`, text: "没有动静", note: `${trying?.is ? `刚才${trying.is}。` : ""}可能连不上模型，也可能在想。${mayWait}${look}` };
}
function tryingLine({ agent, mine, owner }, said, { nth, most, until }, now) {
  const { is, next } = whyNot4({ why: noAnswerIn(said, now), owner: mine ? "" : owner }, now, { isTrying: true });
  const tries = `正在自己重试，第 ${nth} 次${most > 0 ? `，最多 ${most} 次` : ""}。`;
  return { is, until: until + LATE, line: { kind: "running", text: `${agent.name} ${is || "还没得到回答"}`, note: `${tries}${is ? `${next}。` : `它说：${said}`}` } };
}

// src/view/left.ts
var [MOST_LEFT, MOST_MARKS] = [16, 60];
var [SEEN_WITHIN, PLACE_WITHIN] = [1e4, 1e3];
var newestOf2 = (value) => newestIn(turnsOf(value)) ?? 0;
function createLeft({ get, set }, clock) {
  const left2 = /* @__PURE__ */ new Map();
  let at = null;
  let isAway3 = false;
  const readUpTo = ({ following, line }, value) => line !== null && (isAway3 || !following.atNewest) ? line : newestOf2(value);
  const placeIn2 = ({ following }) => following.atNewest ? null : at;
  function note2() {
    const { opened: opened4, marks } = get();
    if (!opened4?.conversation.value) return;
    const { [opened4.key]: before, ...others } = marks;
    const mark2 = { seen: readUpTo(opened4, opened4.conversation.value), place: placeIn2(opened4) };
    if (JSON.stringify(mark2) === JSON.stringify(before)) return;
    set({ marks: Object.fromEntries([...Object.entries(others), [opened4.key, mark2]].slice(-MOST_MARKS)) });
  }
  const noteWithin = atLatest(clock, note2);
  const noteSoon = () => noteWithin(get().opened?.following.atNewest ? SEEN_WITHIN : PLACE_WITHIN);
  const lineOver = (value, line) => isAway3 || line !== null && newestOf2(value) > line ? line : null;
  return {
    newestOf: newestOf2,
    lineOver,
    noteSoon,
    /** The session as it was left; undefined for one that was not open here, or long ago. */
    of: (key) => left2.get(key),
    /** The session that is open, if there is one, is about to be left. */
    leave() {
      note2();
      isAway3 = false;
      const { opened: opened4, records } = get();
      if (!opened4?.conversation.value) return;
      const wholes = Object.fromEntries(Object.entries(opened4.wholes).filter(([, { value }]) => value));
      left2.delete(opened4.key);
      left2.set(opened4.key, { ...opened4, wholes, find: { ...opened4.find, isOpen: false }, place: placeIn2(opened4), asOf: records[opened4.key]?.updatedAt ?? 0 });
      if (left2.size > MOST_LEFT) left2.delete(left2.keys().next().value);
    },
    /** One that is not shared any more is not shown any more either, and whoever left the team keeps nothing of it. */
    drop: (key) => void left2.delete(key),
    dropAll: () => left2.clear(),
    /** The reader of the open session is here now. */
    readAt(place2) {
      at = place2;
      noteSoon();
    },
    /** The panel is put away, or in sight again: what is read meanwhile, nobody has seen. */
    lookedAway(isGone) {
      const { opened: opened4 } = get();
      const value = opened4?.conversation.value;
      if (!opened4 || !value || isGone === isAway3) return;
      const upTo = readUpTo(opened4, value);
      isAway3 = isGone;
      set({ opened: { ...opened4, line: isGone ? upTo : lineOver(value, opened4.line) } });
    }
  };
}

// src/view/opened.ts
var justOpened = (key, sought, hasDraft) => ({
  key,
  readAs: null,
  conversation: { value: null, reading: true, failure: null },
  following: START,
  place: null,
  line: null,
  older: { reading: false, failure: null },
  replaced: false,
  sought,
  folds: {},
  wholes: {},
  find: { isOpen: false, words: "" },
  fromBefore: hasDraft,
  wantsFiles: false,
  toBox: 0,
  knowsWhoSees: false,
  runs: null,
  wentOn: 0,
  newestThen: 0,
  lookedFor: []
});

// src/view/way-back.ts
var MOST_BACK = 3;
function createWayBack({ opened: now, change, visit, readOlder }) {
  const goTo = (place2) => change({ place: place2, following: { ...now().following, atNewest: false } });
  async function goBack(place2) {
    const during = visit();
    for (let pages = 0; during === visit(); pages++) {
      const opened4 = now();
      const read = opened4?.conversation.value;
      if (!read || !opened4.following.atNewest) return;
      if (turnsOf(read).some((turn) => turn.at <= place2.at)) return goTo(place2);
      if (pages === MOST_BACK || olderFrom(read) === null || opened4.older.failure) return;
      await readOlder();
    }
  }
  return { goTo, goBack };
}

// src/view/reader.ts
var READ_EVERY = 1e3;
var HERE_AGAIN = 5e3;
function createReader({ store, asker, clock, tell, tellHere, tellGone, goesOn: goesOn2 }) {
  const { get, set } = store;
  let visit = 0;
  let newest = 0;
  let openOnceMore = null;
  let maySee = Promise.resolve(true);
  const left2 = createLeft(store, clock);
  let olderPage = Promise.resolve();
  const recOf = () => {
    const { opened: opened4, records } = get();
    return opened4 ? records[opened4.key] : void 0;
  };
  const nameToRead = () => {
    const rec = recOf();
    return rec ? readAs(rec) : null;
  };
  const change = (now) => set(({ opened: opened4 }) => opened4 ? { opened: { ...opened4, ...now } } : {});
  const me = () => get().status.value?.me?.id ?? "";
  const { goTo, goBack } = createWayBack({ opened: () => get().opened, change, visit: () => visit, readOlder: () => readOlder() });
  store.watch(() => {
    const [{ opened: opened4, records }, name] = [get(), nameToRead()];
    const key = opened4 && movedTo(records, opened4.key);
    if (key) return set((state) => withKey(state, opened4.key, key));
    if (!opened4 || !name || opened4.readAs === name) return;
    if (opened4.readAs === null) {
      const { value, reading, failure } = opened4.conversation;
      if (value !== null || reading || failure) return;
      change({ conversation: { value, reading: true, failure } });
      return void (openOnceMore ?? readNewest)();
    }
    change({ readAs: name });
    left2.leave();
    left2.drop(opened4.key);
    const place2 = get().marks[opened4.key]?.place;
    change({ conversation: { value: null, reading: true, failure: null }, older: { reading: false, failure: null }, wholes: {}, following: START, replaced: false });
    void readNewest().then(() => place2 && nameToRead() === name ? goBack(place2) : void 0);
  });
  store.watch(() => {
    const [{ opened: opened4 }, rec] = [get(), recOf()];
    if (!opened4 || !rec || opened4.runs === isRunning(rec.state)) return;
    const runs2 = isRunning(rec.state);
    change({ runs: runs2, ...runs2 && opened4.runs !== null && { wentOn: clock.now(), newestThen: newestOf(rec, opened4.conversation.value ? turnsOf(opened4.conversation.value) : []) } });
  });
  function soughtFor(key) {
    const { tab, inSettings, team } = get();
    const found2 = pageIn(get()) === "sessions" && tab === "team" && !inSettings && team.value?.searched && team.value.listed.includes(key);
    return found2 ? wordsIn(team.value.searched) : [];
  }
  function openSession(asked3) {
    const { opened: now, records, drafts, marks } = get();
    const key = movedTo(records, asked3) ?? asked3;
    if (now?.key === key && (now.conversation.value || now.conversation.reading)) {
      const again = soughtFor(key);
      return again.length > 0 ? change({ sought: again }) : void 0;
    }
    left2.leave();
    const during = ++visit;
    const id = records[key]?.id ?? (key.includes("/") ? null : key);
    const draft = records[key] ? draftIn(drafts, records[key]) : drafts[id ?? ""];
    const [before, mark2] = [left2.of(key), marks[key]];
    const anew = justOpened(key, soughtFor(key), Boolean(draft));
    const { sought, fromBefore, older } = anew;
    const asLeft = before && { ...before, sought, fromBefore, older, conversation: { ...before.conversation, reading: !before.place, failure: null } };
    const isTheirs2 = records[key] ? !records[key].mine : !key.includes("/");
    const waits = isTheirs2 && asLeft ? { ...anew, conversation: { ...anew.conversation, reading: true } } : null;
    set({ open: key, opened: { ...waits ?? asLeft ?? anew, line: mark2?.seen ?? null } });
    let isShown = waits === null;
    openOnceMore = read;
    void read();
    async function read() {
      const record = id ? readRecord(id) : void 0;
      maySee = isTheirs2 ? Promise.resolve(record).then((failure) => !failure) : Promise.resolve(true);
      if (!isShown || !records[key]?.id) {
        if (!isShown) change({ conversation: { value: null, reading: true, failure: null } });
        const failure = await record;
        if (during !== visit) return;
        if (!isShown && failure) return change({ conversation: { value: null, reading: false, failure } });
        if (!isShown) change({ ...asLeft, line: mark2?.seen ?? null });
        isShown = true;
      }
      if (before?.place) {
        openOnceMore = null;
        if (!recOf()?.id) lookAgain.ask();
        await record;
        return tellWhatChanged(before.asOf);
      }
      await readNewest();
      if (!before && mark2?.place && during === visit) await goBack(mark2.place);
    }
  }
  const isUnread = ({ conversation: { value, failure } }) => value === null && failure !== null;
  function readAgain() {
    const { opened: opened4 } = get();
    return opened4 && isUnread(opened4) && openOnceMore ? openOnceMore() : readNewest();
  }
  function closeSession() {
    left2.leave();
    visit++;
    openOnceMore = null;
    set({ open: null, opened: null });
  }
  function tellWhatChanged(asOf) {
    if (get().opened && recOf()?.updatedAt !== asOf) changed();
  }
  function changed() {
    const { opened: opened4 } = get();
    if (!opened4) return;
    const { next, read } = follow(opened4.following, { kind: "changed" });
    change({ following: next });
    if (read) void readAgain();
  }
  async function cameBack() {
    const { opened: opened4 } = get();
    if (!opened4) return;
    if (isUnread(opened4)) return readAgain();
    const [during, asOf] = [visit, recOf()?.updatedAt ?? 0];
    if (opened4.older.failure || opened4.older.waits) change({ older: { reading: false, failure: null } });
    const end = opened4.following.atNewest ? readNewest() : void 0;
    if (!end && opened4.conversation.failure) change({ conversation: { ...opened4.conversation, failure: null } });
    await Promise.all([end, readRecord()]);
    if (during === visit && !get().opened?.following.atNewest) tellWhatChanged(asOf);
  }
  async function readNewest() {
    const [id, now] = [nameToRead(), get().opened];
    if (!now) return;
    if (!id) return change({ conversation: { ...now.conversation, reading: false } });
    const [mine, lookedFor] = [++newest, unsure()];
    change({ readAs: id, conversation: { ...now.conversation, reading: true } });
    const isWanted = () => mine === newest && get().opened !== null && nameToRead() === id;
    const show = async (page2) => {
      if (await maySee && isWanted()) set(({ opened: opened5 }) => opened5 ? { opened: { ...opened5, conversation: opened5.conversation.value ? opened5.conversation : withLast(opened5.conversation, opened3(page2)) } } : {});
    };
    const answer = await (now.conversation.value ? asker.ask("session.page", { id }) : asker.askWithLast("session.page", { id }, (page2) => void show(page2)));
    const { opened: opened4 } = get();
    if (!isWanted() || !opened4) return;
    if (!recOf()?.id) lookAgain.ask();
    if (!answer.ok) return change({ conversation: { ...opened4.conversation, reading: false, failure: answer }, ...answer.kind !== "unreachable" && { lookedFor } });
    openOnceMore = null;
    const value = opened4.conversation.value ? withNewest(opened4.conversation.value, answer.value) : opened3(answer.value);
    change({ conversation: { value, reading: false, failure: null }, line: left2.lineOver(value, opened4.line), lookedFor });
    set(({ sent }) => ({ sent: stillSent(sent, id, turnsOf(value), me(), clock.now()) }));
    left2.noteSoon();
    lookFor();
  }
  const unsure = () => unsureIn(get(), [recOf()?.id, recOf()?.ownId]);
  function lookFor() {
    const { opened: opened4 } = get();
    if (!opened4?.conversation.value || opened4.conversation.reading || !opened4.following.atNewest) return;
    if (unsure().some((id) => !opened4.lookedFor.includes(id))) void readNewest();
  }
  async function readRecord(id = recOf()?.id) {
    const [key, during] = [get().opened?.key, visit];
    if (!id || !key) return null;
    const answer = await asker.ask("session.get", { id });
    if (!answer.ok) return answer;
    if (during !== visit) return null;
    const rec = recOf();
    if (rec && rec.id !== id) return null;
    const { value } = answer;
    if (value) {
      set(({ records }) => ({ records: withRecords(records, [{ ...fromServer(value), ...value.mine && { grants: value.grants, decision: value.decision } }]) }));
      return null;
    }
    void tellGone(id);
    if (goesOn2(key)) return null;
    closeSession();
    left2.drop(key);
    set(({ records, dialog }) => ({ records: withoutServer(records, key), dialog: dialog?.kind === "takeOver" && dialog.key === key ? null : dialog }));
    return null;
  }
  async function showOlder() {
    const { opened: opened4 } = get();
    if (opened4) change({ following: follow(opened4.following, { kind: "more" }).next });
    await readOlder();
  }
  function readOlder() {
    if (!get().opened?.older.reading) olderPage = readPageBefore();
    return olderPage;
  }
  async function readPageBefore() {
    const [id, opened4, during] = [nameToRead(), get().opened, visit];
    const read = opened4?.conversation.value;
    const before = read ? olderFrom(read) : null;
    if (!id || !read || before === null) return;
    change({ older: { reading: true, failure: null }, replaced: false });
    const answer = await asker.ask("session.page", { id, before });
    const now = get().opened;
    if (during !== visit || now?.readAs !== id || !now.conversation.value) return;
    if (!answer.ok) return change({ older: { reading: false, failure: answer } });
    if (answer.value.isComing) return change({ older: { reading: false, failure: null, waits: true } });
    const value = withOlder(now.conversation.value, before, answer.value);
    if (value !== "replaced") return change({ older: { reading: false, failure: null }, conversation: { ...now.conversation, value } });
    change({ older: { reading: false, failure: null }, conversation: { value: null, reading: true, failure: null }, following: START, replaced: true });
    await readNewest();
  }
  async function readWhole(of) {
    const { opened: opened4 } = get();
    if (!opened4 || opened4.wholes[nameOf3(of)]?.reading) return;
    change({ following: follow(opened4.following, { kind: "more" }).next });
    await askWhole(of);
  }
  async function wholeOf2(of) {
    const [name, during] = [nameOf3(of), visit];
    if (!get().opened?.wholes[name]?.value) await askWhole(of);
    const all = during === visit ? get().opened?.wholes[name] : void 0;
    if (!all || all.reading) return null;
    if (all.value && !all.value.cut) return all.value.text;
    tellHere("warn", all.failure ? `这条很长，没读到全文：${all.failure.text}。再按一次试试。` : "这条太长，拿不到全文，没有放进输入框。");
    return null;
  }
  async function askWhole(of) {
    const [id, opened4, during, name] = [nameToRead(), get().opened, visit, nameOf3(of)];
    if (!id || !opened4 || opened4.wholes[name]?.reading) return;
    const take = (now) => change({ wholes: { ...get().opened.wholes, [name]: now } });
    take({ value: null, reading: true, failure: null });
    const answer = await asker.ask("session.whole", { id, of });
    if (during === visit && get().opened?.readAs === id) take(answer.ok ? { value: answer.value, reading: false, failure: null } : { value: null, reading: false, failure: answer });
  }
  const lookAgain = onceQuiet(clock, HERE_AGAIN, () => {
    const [rec, opened4] = [recOf(), get().opened];
    if (!rec || rec.id || !opened4) return;
    if (rec.state !== "closed" && opened4.following.atNewest) void readNewest();
    else lookAgain.ask();
  });
  const readPageSoon = paced(clock, READ_EVERY, changed);
  const readRecordSoon = paced(clock, READ_EVERY, () => void readRecord());
  function hear(heard) {
    const id = recOf()?.id;
    if (!id) return;
    if (heard.what === "sessions") readRecordSoon();
    if (heard.what !== "items" || heard.sessionId !== id) return;
    if (heard.isEarlier) {
      if (get().opened?.older.waits) change({ older: { reading: false, failure: null } });
      return;
    }
    readPageSoon();
    readRecordSoon();
  }
  function moved(how) {
    const opened4 = get().opened;
    if (!opened4) return;
    const { next, read } = follow(opened4.following, how);
    if (next.atNewest !== opened4.following.atNewest || next.news !== opened4.following.news) change({ following: next });
    const isUnheard2 = !recOf()?.id && next.atNewest && !opened4.following.atNewest;
    if (!read && !isUnheard2) return lookFor();
    if (opened4.conversation.value) change({ line: left2.newestOf(opened4.conversation.value) });
    void readNewest();
  }
  return {
    hear,
    cameBack,
    lookFor,
    forget: left2.dropAll,
    /** The record of the open session, and a change to what is known of it besides. */
    recOf,
    change,
    acts: {
      openSession,
      closeSession,
      readConversation: readAgain,
      showOlderPage: showOlder,
      readOlderPage: readOlder,
      readWhole,
      wholeOf: wholeOf2,
      moved,
      readAt: left2.readAt,
      lookedAway: left2.lookedAway,
      goTo,
      folded: (name, isOpen3) => change({ folds: { ...get().opened?.folds, [name]: isOpen3 } }),
      find: (words = get().opened?.find.words ?? "") => change({ find: { isOpen: true, words } }),
      /** `open`: what stays open of all that was unfolded because something in it was looked for. */
      endFinding: (open) => set(({ opened: opened4 }) => opened4 ? { opened: { ...opened4, find: { ...opened4.find, isOpen: false }, folds: { ...opened4.folds, ...Object.fromEntries(open.map((name) => [name, true])) } } } : {}),
      stopFinding: () => change({ sought: [] }),
      everySecond: (work) => everySecond(clock, work),
      wantFiles: () => change({ wantsFiles: true }),
      async openLink(address) {
        if (!await asker.openLink(address)) tellHere("warn", "链接没有打开，过几秒再点一次。");
      }
    }
  };
}

// host/quotable.mjs
var FOR_TERMINALS = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
var calm = (text) => String(text ?? "").replace(/\r\n?/g, "\n").replace(FOR_TERMINALS, "");
var FLAGS = ["gbeng", "gbsct", "gbwls"].map((name) => `🏴${[...name].map((letter) => String.fromCodePoint(917504 + letter.charCodeAt(0))).join("")}󠁿`);
var SIGN = new RegExp(`${FLAGS.join("|")}|[\\s\\S]`, "gu");
var IS_UNSEEN = /^[\p{Cf}\p{Default_Ignorable_Code_Point}]$/u;
var IS_SEEN = /^[\u0600-\u0605\u06dd\u070f\u0890\u0891\u08e2\u{110bd}\u{110cd}]$/u;
var PICTURE3 = new RegExp("^\\p{Extended_Pictographic}$", "u");
var OF_PICTURE = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f]$/u;
var JOINED = /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])[\p{L}\p{M}]$/u;
var VARIANT = /^[\ufe00-\ufe0f\u180b-\u180d\u180f\u{e0100}-\u{e01ef}]$/u;
var [JOINER, NO_JOINER] = ["‍", "‌"];
function belongs(sign, before, after) {
  if (IS_SEEN.test(sign)) return true;
  if (sign === JOINER && OF_PICTURE.test(before) && PICTURE3.test(after)) return true;
  if (sign === JOINER || sign === NO_JOINER) return JOINED.test(before) && !IS_UNSEEN.test(after);
  return VARIANT.test(sign) && before !== "" && /\S/u.test(before) && !IS_UNSEEN.test(before);
}
function sendable(text) {
  const signs = calm(text).match(SIGN) ?? [];
  const kept3 = [];
  signs.forEach((sign, at) => {
    if (!IS_UNSEEN.test(sign) || belongs(sign, kept3.at(-1) ?? "", signs[at + 1] ?? "")) kept3.push(sign);
  });
  return kept3.join("");
}

// src/view/agent-drafts/acts.ts
var DRAFT_PAGE = "agent-draft";
var [SAVED_EVERY, TRIES] = [600, 5];
var LOOKED_AT_EVERY = 1e4;
function createAgentDraftActs({ store, asker, clock, tell, openBeside, closeBeside }) {
  const get = () => store.get().agentDrafts;
  const set = (change) => store.set(({ agentDrafts }) => ({ agentDrafts: { ...agentDrafts, ...typeof change === "function" ? change(agentDrafts) : change } }));
  const unsaved = /* @__PURE__ */ new Map();
  const saveSoon = paced(clock, SAVED_EVERY, () => void save());
  function withoutTyped(...ids) {
    for (const id of ids) unsaved.delete(id);
    set(({ typed, notKept }) => ({ typed: Object.fromEntries(Object.entries(typed).filter(([id]) => !ids.includes(Number(id)))), notKept: notKept.filter((id) => !ids.includes(id)) }));
  }
  async function doing(what, ask) {
    if (get().doing.includes(what)) return void 0;
    set(({ doing: now }) => ({ doing: [...now, what] }));
    const answer = await ask();
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }));
    if (answer.ok) return answer.value;
    tell(answer.kind === "unsure" ? "warn" : "danger", answer.text);
    return void 0;
  }
  async function save() {
    await Promise.all([...unsaved].map(async ([id, tries]) => {
      const typed = get().typed[id];
      unsaved.delete(id);
      if (!typed) return;
      const { ok: isKept } = await asker.ask("cli.drafts.type", { id, ...typed });
      if (get().typed[id] !== typed) return;
      if (!isKept && tries > 1) return void unsaved.set(id, tries - 1);
      set(({ notKept }) => ({ notKept: [...notKept.filter((one) => one !== id), ...isKept ? [] : [id]] }));
    }));
    if (unsaved.size > 0) saveSoon();
  }
  async function read() {
    const answer = await asker.ask("cli.drafts.list");
    if (!answer.ok) return set({ unread: answer });
    const drafts = answer.value;
    set({ drafts, unread: null });
    for (const [key, { seal, text }] of Object.entries(get().typed)) {
      const id = Number(key);
      const now = drafts.find((one) => one.id === id);
      if (!now || !isOpen2(now) || now.typedBefore === text) withoutTyped(id);
      else if (now.seal !== seal) unsaved.set(id, TRIES);
    }
    if (unsaved.size > 0) saveSoon();
  }
  const lookAgain = paced(clock, LOOKED_AT_EVERY, () => {
    if (get().drafts.some(({ unread: unread3 }) => unread3 !== void 0)) void read();
  });
  function closeIfShown(id) {
    const shown3 = store.get().beside.at(-1);
    if (shown3?.kind === DRAFT_PAGE && shown3.id === String(id)) closeBeside();
  }
  async function send(draft, less = false) {
    const { id, seal } = draft;
    const sent = await doing(`draft ${id}`, () => asker.ask("cli.drafts.send", { id, seal, text: wordsIn2(get(), draft), less, effects: draft.effects }));
    if (!sent) return void read();
    withoutTyped(id);
    set(({ drafts }) => ({ drafts: drafts.map((one) => one.id === id ? sent : one) }));
    if (sent.state !== "sent") return;
    tell("ok", `${sent.said ?? "发出去了"}。`);
    closeIfShown(id);
  }
  return {
    hear(change) {
      if (change.what === "page" && change.page === "cli") void read();
      else if (change.what === "page" || change.what === "status") lookAgain();
    },
    read,
    lookAgain,
    /** The panel goes, or is put away: what was typed last is not waited with. */
    keepNow: () => void save(),
    acts: {
      /** For what rests for a moment: see `parts/settled.ts`. */
      later: (ms, work) => clock.later(ms, work),
      /** What is in a file that would go along. */
      async readDraftFile({ id, seal }, nth) {
        let [data, type] = ["", ""];
        for (let from2 = 0; from2 !== null; ) {
          const answer = await asker.ask("cli.drafts.file", { id, seal, nth, from: from2 });
          if (!answer.ok) return { why: answer.text };
          data += answer.value.data;
          type = answer.value.type;
          from2 = answer.value.next;
        }
        return { type, data };
      },
      openAgentDraft: (id) => openBeside({ page: "todo", kind: DRAFT_PAGE, id: String(id) }, store.get().beside.length > 0),
      /** What nobody can see goes while they write, so that what stands there is all that is sent. */
      typeInAgentDraft({ id, seal }, text) {
        set(({ typed }) => ({ typed: { ...typed, [id]: { seal, text: sendable(text) } } }));
        unsaved.set(id, TRIES);
        saveSoon();
      },
      /** Which words it is to be: this person's own from before, or those that the agent has written since. */
      async chooseWords({ id, seal }, text) {
        if (await doing(`draft ${id}`, () => asker.ask("cli.drafts.type", { id, seal, text, isChosen: true })) !== void 0) withoutTyped(id);
        await read();
      },
      sendAgentDraft: (draft, less) => void send(draft, less),
      async dropAgentDraft({ id, seal }, why) {
        const isGone = await doing(`draft ${id}`, () => asker.ask("cli.drafts.drop", { id, seal, ...why.trim() && { why } })) !== void 0;
        if (isGone) closeIfShown(id);
        await read();
      },
      /** They have looked whether it went out. */
      async settleAgentDraft({ id, seal, asks }, isSent, more = {}) {
        const isSettled = await doing(`draft ${id}`, () => asker.ask("cli.drafts.settle", { id, seal, isSent, ...more })) !== void 0;
        if (isSettled && isSent && !(asks && more.where)) closeIfShown(id);
        await read();
      },
      /** Where it could not be read what one would send: by itself that is tried whenever something is different. */
      checkAgentDrafts: () => void read(),
      async showAgentOf({ session }) {
        const answer = session && await asker.ask("session.openInOrca", session);
        if (answer && !answer.ok) tell("warn", answer.text);
      },
      knowAgentDrafts: (ids) => void asker.ask("cli.drafts.known", { ids })
    }
  };
}

// src/view/session-circle/base.ts
var BOX = "box";
function createBase2({ store, tell }) {
  const get = () => store.get().circle;
  const set = (change) => store.set(({ circle }) => ({ circle: { ...circle, ...typeof change === "function" ? change(circle) : change } }));
  const recOf = (sessionId) => Object.values(store.get().records).find(({ id }) => id === sessionId);
  async function doing(what, ask, then) {
    if (get().doing.includes(what)) return false;
    set(({ doing: now }) => ({ doing: [...now, what] }));
    const answer = await ask();
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }));
    if (!answer.ok) return tell(answer.kind === "unsure" ? "warn" : "danger", answer.text), false;
    then?.(answer.value);
    return true;
  }
  return { get, set, recOf, doing };
}

// src/hand-to-session.ts
var SAID3 = "said";
var seenOf2 = ({ state, goes, along }) => ({ state, goes, along: along.map(({ version = "" }) => version) });

// src/view/session-circle/box-acts.ts
var KEPT_AFTER2 = 600;
function createBoxActs({ store, asker, clock, tell, tellHere, openBeside, closeBeside }, { get, set, doing }) {
  const boxShown = () => {
    const { open, beside: beside2 } = store.get();
    const last = beside2.at(-1);
    return open === null && last?.page === "sessions" && last.kind === BOX ? last.id : null;
  };
  async function readBox() {
    const answer = await asker.ask("hands.list");
    if (!answer.ok) return;
    const { ready, places } = answer.value;
    const before = get().ready;
    set({ ready: ready.map((one) => typing.isWaiting && one.id === boxShown() ? { ...one, words: before.find(({ id }) => id === one.id)?.words ?? one.words } : one), places });
    for (const one of ready) ended(one, before.find(({ id }) => id === one.id));
  }
  function ended(now, before) {
    const isShown = boxShown() === now.id;
    if (now.state === "sent") {
      tell("ok", `「${now.title}」送进去了。`);
      dropBox(now.id);
    } else if (before?.state === "sending" && now.state !== "sending" && !isShown) tell("warn", `「${now.title}」没有送进去：${now.why ?? ""}`);
  }
  async function handToSession(handing) {
    return doing(`hand ${handing.about}`, () => asker.ask("hands.hand", handing), (ready) => {
      set(({ ready: all }) => ({ ready: [ready, ...all.filter(({ id }) => id !== ready.id)] }));
      if (!handing.send) openBox(ready.id);
    });
  }
  const openBox = (id) => {
    if (boxShown() !== id) openBeside({ page: "sessions", kind: BOX, id }, store.get().beside.length > 0);
  };
  const patch = (id, change) => set(({ ready }) => ({ ready: ready.map((one) => one.id === id ? { ...one, ...change } : one) }));
  const typing = Object.assign(onceQuiet(clock, KEPT_AFTER2, () => {
    typing.isWaiting = false;
    const one = get().ready.find(({ id }) => id === typing.id);
    if (one) void asker.ask("hands.change", { id: one.id, words: one.words }).then((answer) => !answer.ok && tell("danger", answer.text));
  }), { isWaiting: false, id: "" });
  function typeInBox(id, words) {
    patch(id, { words });
    Object.assign(typing, { isWaiting: true, id });
    typing.ask();
  }
  const wordsIn4 = (id) => get().ready.find((one) => one.id === id)?.words;
  function changeBox(id, changed) {
    typing.callOff();
    typing.isWaiting = false;
    const { along } = changed;
    if (along) {
      patch(id, { along: get().ready.find((one) => one.id === id)?.along.filter((one) => one.stays || along.includes(`${one.kind} ${one.id}`)) });
      return void asker.ask("hands.change", { id, words: wordsIn4(id), along }).then((answer) => !answer.ok && tell("danger", answer.text));
    }
    void doing(`box ${id}`, () => asker.ask("hands.change", { id, words: wordsIn4(id), ...changed }), (ready) => patch(id, { ...ready, words: wordsIn4(id) ?? ready.words }));
  }
  function sendBox(id) {
    typing.callOff();
    typing.isWaiting = false;
    const shown3 = get().ready.find((one) => one.id === id);
    if (!shown3) return;
    void doing(`send ${id}`, () => asker.ask("hands.send", { id, words: shown3.words, seen: seenOf2(shown3) }), (ready) => {
      const isOther = ready.state === shown3.state && JSON.stringify(seenOf2(ready)) !== JSON.stringify(seenOf2(shown3));
      patch(id, isOther ? { ...ready, words: shown3.words } : ready);
      if (isOther) tellHere("warn", "要发的东西刚才变了，还没有发。看一眼现在的，再点一次。");
    });
  }
  function dropBox(id) {
    if (boxShown() === id) closeBeside();
    set(({ ready }) => ({ ready: ready.filter((one) => one.id !== id) }));
    void asker.ask("hands.drop", { id });
  }
  return { readBox, handToSession, openBox, typeInBox, changeBox, sendBox, dropBox };
}

// src/view/session-circle/acts.ts
function createCircleActs(needs) {
  const { store, asker, openSession } = needs;
  const base = createBase2(needs);
  const { get, set, recOf } = base;
  const { readBox, ...box } = createBoxActs(needs, base);
  async function readInbox() {
    if (!hasCircle(store.get())) return set({ inbox: [], isInboxKnown: true, unread: null });
    const answer = await (get().isInboxKnown ? asker.ask("session-circle.inbox") : asker.askWithLast("session-circle.inbox", void 0, (inbox) => set((now) => now.isInboxKnown ? {} : { inbox, isInboxKnown: true })));
    set(answer.ok ? { inbox: answer.value, isInboxKnown: true, unread: null } : { unread: answer });
  }
  function away(items) {
    if (items.length === 0) return;
    const ids = items.map(({ id }) => id);
    set(({ inbox }) => ({ inbox: inbox.filter(({ id }) => !ids.includes(id)) }));
    void asker.ask("session-circle.away", { ids });
  }
  return {
    acts: {
      ...box,
      /** The one thing about this that is in the box; a part that has a row of its own for it says so there. */
      readyFor: (about) => get().ready.find((one) => one.about === about),
      /** What waits for this person of one block of the server, for the page that puts it in there. */
      inboxOf: (block2) => get().inbox.filter((item) => item.block === block2),
      putAway: away,
      /** To the session that it tells of. */
      goToItem({ sessionId }) {
        if (sessionId) openSession(recOf(sessionId)?.key ?? sessionId);
      }
    },
    /** When the panel opens or is seen again. */
    read: () => Promise.all([readInbox(), readBox()]),
    hear(change) {
      if (change.what !== "page" || change.page !== BLOCK2) return;
      void (change.about === "hands" ? readBox() : readInbox());
    }
  };
}

// src/view/shelves/acts.ts
function createShelfActs({ store: { get, set }, asker, tell, refresh }) {
  const sameOne = () => {
    const me = () => get().status.value?.me?.id;
    const before = me();
    return () => me() === before;
  };
  const shelves = () => get().team.value?.shelves ?? [];
  const changeList = (change) => set(({ team }) => team.value ? { team: { ...team, value: { ...team.value, ...change(team.value) } } } : {});
  const changeSession = (key, change) => set(({ records }) => records[key] ? { records: { ...records, [key]: { ...records[key], ...change } } } : {});
  const setFolded = (id, isFolded2) => set(({ foldedShelves }) => ({ foldedShelves: [...foldedShelves.filter((one) => one !== id), ...isFolded2 ? [id] : []] }));
  function isIn(key, shelf) {
    changeSession(key, { shelf });
    changeList(({ shelved }) => ({ shelved: [...shelved.filter((one) => one !== key), ...shelf ? [key] : []] }));
    if (shelf) setFolded(shelf, false);
    refresh();
  }
  async function putInShelf(key, shelf) {
    const session = get().records[key]?.id;
    if (!session) return;
    const isStill = sameOne();
    const answer = await asker.ask("shelves.put", { session, shelf });
    if (!isStill()) return;
    if (!answer.ok) return tell("danger", `没有移动：${answer.text}`);
    isIn(key, shelf);
  }
  async function save(field, words) {
    const isStill = sameOne();
    if (field.kind === "note") {
      const answer2 = await asker.ask("shelves.note", { session: get().records[field.key].id, note: words });
      if (!isStill()) return null;
      if (!answer2.ok) return `备注没有改成：${answer2.text}`;
      changeSession(field.key, { note: words || null });
      return null;
    }
    const { id, key } = field;
    if (id !== null) {
      const answer2 = await asker.ask("shelves.name", { id, name: words });
      if (!isStill()) return null;
      if (!answer2.ok) return `分组没有改名：${answer2.text}`;
      changeList(() => ({ shelves: shelves().map((one) => one.id === id ? { ...one, name: words } : one) }));
      return null;
    }
    const session = key && get().records[key]?.id;
    const answer = await asker.ask("shelves.make", { name: words, ...session && { session } });
    if (!isStill()) return null;
    if (!answer.ok) return `分组没有建成：${answer.text}`;
    changeList(() => ({ shelves: [answer.value, ...shelves().filter((one) => one.id !== answer.value.id)] }));
    if (key && session) isIn(key, answer.value.id);
    return null;
  }
  const isAsItWas = (field, words) => words === field.was || (field.kind === "note" ? !get().records[field.key]?.id : words === "");
  async function saveShelfField(isLeft = false) {
    const field = get().shelfField;
    if (!field || field.isSaving) return;
    const words = field.words.trim();
    if (isAsItWas(field, words) || isLeft && field.failed === words) return set({ shelfField: null });
    const saving = { ...field, isSaving: true };
    set({ shelfField: saving });
    const why = await save(field, words);
    if (get().shelfField === saving) set({ shelfField: why === null ? null : { ...field, failed: words } });
    if (why !== null) return tell("danger", why);
    refresh();
  }
  async function order(next) {
    const isStill = sameOne();
    const answer = await asker.ask("shelves.order", { ids: next.map((one) => one.id) });
    if (!isStill()) return;
    if (!answer.ok) return tell("danger", `分组没有移动：${answer.text}`);
    changeList(() => ({ shelves: next }));
    refresh();
  }
  return {
    putInShelf: (key, shelf) => void putInShelf(key, shelf),
    /** `words`: what stands in it to begin with. null closes it. */
    openShelfField: (field) => set({ shelfField: field && { ...field, was: field.words } }),
    typeShelfField: (words) => set(({ shelfField }) => ({ shelfField: shelfField && { ...shelfField, words } })),
    saveShelfField: (isLeft) => void saveShelfField(isLeft),
    foldShelf: (id) => setFolded(id, !get().foldedShelves.includes(id)),
    /** Over the one before it, or under the one after it. */
    async moveShelf(id, by) {
      const all = shelves();
      const at = all.findIndex((one) => one.id === id);
      if (at < 0 || !all[at + by]) return;
      await order(all.with(at, all[at + by]).with(at + by, all[at]));
    },
    /** Dragged onto another group, it takes that one's place: under it when it came from above, over it when from below. */
    async placeShelf(id, onto) {
      const all = shelves();
      const [moved, at] = [all.find((one) => one.id === id), all.findIndex((one) => one.id === onto)];
      if (!moved || at < 0 || id === onto) return;
      await order(all.filter((one) => one !== moved).toSpliced(at, 0, moved));
    },
    async removeShelf(id) {
      const name = shelves().find((one) => one.id === id)?.name;
      const count = Object.values(get().records).filter(({ shelf }) => shelf === id).length;
      const isStill = sameOne();
      const answer = await asker.ask("shelves.remove", { id });
      if (!isStill()) return;
      if (!answer.ok) return tell("danger", `分组没有删掉：${answer.text}`);
      set(({ records, foldedShelves }) => ({
        records: Object.fromEntries(Object.entries(records).map(([key, rec]) => [key, rec.shelf === id ? { ...rec, shelf: null } : rec])),
        foldedShelves: foldedShelves.filter((one) => one !== id)
      }));
      changeList(({ shelved }) => ({ shelves: shelves().filter((one) => one.id !== id), shelved: shelved.filter((key) => get().records[key]?.shelf) }));
      tell("ok", count > 0 ? `分组“${name}”删掉了，里面的 ${count} 个会话都还在，回到下面了。` : `分组“${name}”删掉了。`);
      refresh();
    }
  };
}

// src/view/said-here.ts
var whereIn = (state, half) => {
  const beside2 = state.beside.at(-1);
  return JSON.stringify([screenIn(state, half), state.open ?? (beside2 && keyOfBeside(beside2)) ?? null]);
};
function createSaidHere({ get, set, watch }, where, tell) {
  watch(() => {
    if (!get().notices.some(({ about }) => about !== void 0)) return;
    const now = where();
    const isOver = ({ about }) => about !== void 0 && about !== now;
    if (get().notices.some(isOver)) set(({ notices }) => ({ notices: notices.filter((one) => !isOver(one)) }));
  });
  return (tone, text) => {
    const [id, about] = [tell(tone, text), where()];
    set(({ notices }) => ({ notices: notices.map((one) => one.id === id ? { ...one, about } : one) }));
  };
}

// src/view/once-more.ts
var onceMore = ({ get, recOf, begins, save, handOver: handOver2 }) => async (text) => {
  const [rec, { opened: opened4 }] = [recOf(), get()];
  const id = rec && readAs(rec);
  if (!id || !opened4 || !canSend(text)) return;
  const message = { messageId: newId(), id, title: rec.title, text, ...rec.thread && { thread: rec.thread } };
  begins(message, opened4);
  await save(id);
  await handOver2(message);
};

// src/view/ask.ts
var PATIENCE2 = 7e4;
var TRIES2 = 3;
async function patiently(wait, ask) {
  for (let tries = 1; ; tries++) {
    try {
      return await ask();
    } catch (error) {
      const { code, retryAfterMs = 1e3 } = error;
      if (code !== "rate_limited" || tries === TRIES2) throw error;
      await wait(Math.min(retryAfterMs, 1e4));
    }
  }
}
function failureOf({ code, message }) {
  if (code === "timeout") return { ok: false, kind: "unsure", text: "插件的后台程序没有及时回答，不知道这件事做了没有。看一眼结果，再决定要不要重做" };
  if (code === "rate_limited") return { ok: false, kind: "failed", text: "操作得太快了，Orca 让等一下。过几秒再试" };
  if (code === "unavailable") return { ok: false, kind: "unsure", text: "插件的后台程序没有在运行。重新打开 Orca 再试" };
  return { ok: false, kind: "failed", text: message || "插件的后台程序没有回答" };
}
function createAsker(orca, clock, asked3) {
  const request = orca.plugin.request;
  let those = [];
  async function askForLast() {
    const now = those;
    those = [];
    const answer = await request("last.read", { those: now.map(({ name, input }) => ({ name, ...input !== void 0 && { input } })) }, { timeoutMs: PATIENCE2 }).catch(() => null);
    now.forEach(({ take }, nth) => take(answer?.ok ? answer.value[nth]?.value ?? null : null));
  }
  function last(name, input, _options) {
    return new Promise((resolve) => {
      if (those.push({ name, input, take: resolve }) === 1) queueMicrotask(() => void askForLast());
    });
  }
  async function ask(name, input, options) {
    const began = clock.now();
    const answer = await patiently(clock.wait, () => request(name, input, { timeoutMs: PATIENCE2, ...options })).catch(failureOf);
    asked3(name, clock.now() - began, answer?.ok !== false);
    return answer;
  }
  return {
    ask,
    last,
    async askWithLast(name, input, show) {
      let isThere3 = false;
      void last(name, input).then((value) => {
        if (value !== null && !isThere3) show(value);
      });
      const answer = await ask(name, input);
      isThere3 = true;
      return answer;
    },
    hear(listener) {
      const listening = orca.plugin.on("changed", listener);
      return () => listening.dispose();
    },
    async openLink(address) {
      const answer = await orca.shell?.openExternal(address).catch(() => void 0);
      return answer !== void 0 && (answer.opened || answer.reason === "cancelled");
    }
  };
}

// src/view/unsent.ts
function unsentIn({ drafts, named: named2, takenBack, begun: all }, id) {
  const [text, was, begun] = [drafts[id] ?? "", takenBack[id], all.filter((one) => one.id === id)];
  return text === "" && begun.length === 0 ? null : { text, ...text !== "" && named2[id], ...was && { was }, ...begun.length > 0 && { begun } };
}
var BEFORE2 = "panel";
var NOTHING2 = "null";
function createUnsentKeeper({ storage }, wait) {
  const [stored, wanted] = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
  const writing = /* @__PURE__ */ new Map();
  async function write(id) {
    const [key, text] = [`${DRAFT}${id}`, wanted.get(id) ?? NOTHING2];
    if (text === (stored.get(id) ?? NOTHING2)) return true;
    return patiently(wait, () => text === NOTHING2 ? storage.delete(key) : storage.set(key, JSON.parse(text))).then(() => {
      stored.set(id, text);
      return true;
    }, () => false);
  }
  function save(id, unsent) {
    wanted.set(id, JSON.stringify(unsent));
    const written2 = (writing.get(id) ?? Promise.resolve()).then(() => write(id));
    writing.set(id, written2);
    return written2;
  }
  async function takeOver(found2) {
    const { drafts, ...rest } = await patiently(wait, () => storage.get(BEFORE2)) ?? {};
    if (!drafts) return;
    for (const [id, text] of Object.entries(drafts)) {
      if (found2[id]) continue;
      found2[id] = { text };
      await save(id, found2[id]);
    }
    await patiently(wait, () => storage.set(BEFORE2, rest));
  }
  return {
    save,
    async read() {
      const found2 = {};
      const keys = (await patiently(wait, () => storage.keys())).filter((key) => key.startsWith(DRAFT));
      await Promise.all(keys.map(async (key) => {
        const [id, unsent] = [key.slice(DRAFT.length), await patiently(wait, () => storage.get(key))];
        found2[id] = unsent;
        stored.set(id, JSON.stringify(unsent));
      }));
      await takeOver(found2);
      return found2;
    },
    forget() {
      stored.clear();
      wanted.clear();
    }
  };
}

// src/view/sending.ts
var SAVE_AFTER = 500;
var CUT_OFF = { ok: false, kind: "unsure", text: "送的时候面板关掉了" };
var NO_ANSWER = { ok: false, kind: "unsure", text: "插件的后台程序没有回答" };
function createSending({ store: { get, set }, asker, keeper, clock, reader: { recOf, change, acts }, tell, tellHere, begin, takeJob, readJobs, dismissJob, left: left2 }) {
  const after = /* @__PURE__ */ new Map();
  const untouched = /* @__PURE__ */ new Set();
  const typedIn = /* @__PURE__ */ new Set();
  const calledOff = /* @__PURE__ */ new Set();
  const saveTyped = () => [...typedIn].forEach(save);
  const saveSoon = onceQuiet(clock, SAVE_AFTER, saveTyped);
  async function save(id) {
    typedIn.delete(id);
    const isKept = await keeper.save(id, unsentIn(get(), id));
    if (isKept === get().notKept.includes(id)) set(({ notKept }) => ({ notKept: isKept ? notKept.filter((one) => one !== id) : [...notKept, id] }));
    return isKept;
  }
  async function readUnsent() {
    const found2 = await keeper.read().catch(() => ({}));
    for (const [id, { text, title, thread, was, begun = [] }] of Object.entries(found2)) {
      put(id, text, was, title === void 0 ? void 0 : { title, thread });
      untouched.add(id);
      set(({ begun: others }) => ({ begun: [...others, ...begun.map((one) => ({ ...one, failure: CUT_OFF }))] }));
    }
  }
  function forget() {
    saveSoon.callOff();
    for (const all of [after, untouched, typedIn, calledOff]) all.clear();
    keeper.forget();
  }
  const jobOf = (messageId) => get().jobs.filter(isSaying).find(({ work }) => work.messageId === messageId);
  const begunOf = (messageId) => get().begun.find((one) => one.messageId === messageId);
  const letGo = (messageId) => set(({ begun }) => ({ begun: begun.filter((one) => one.messageId !== messageId) }));
  function put(id, text, was, known = Object.values(get().records).find((one) => one.id === id) ?? was) {
    untouched.delete(id);
    const { [id]: _2, ...others } = get().takenBack;
    set(({ drafts, named: named2 }) => ({
      drafts: withDraft(drafts, id, text),
      takenBack: was && text !== "" ? { ...others, [id]: was } : others,
      named: known ? { ...named2, [id]: { title: known.title, ...known.thread && { thread: known.thread } } } : named2
    }));
  }
  const putBack2 = (message) => put(message.id, withWordsBack(get().drafts[message.id] ?? "", message.text), messageOf(message));
  function writeDraft(id, text) {
    put(id, text, get().takenBack[id]);
    return save(id);
  }
  function giveBack(id, words) {
    return writeDraft(id, withWordsBack(get().drafts[id] ?? "", words));
  }
  function moveDraft(from2, to) {
    const { drafts, takenBack } = get();
    put(to.id, withWordsBack(drafts[to.id] ?? "", drafts[from2] ?? ""), takenBack[from2], to);
    put(from2, "");
    void save(to.id).then((isKept) => isKept && save(from2));
  }
  function typeDraft(text) {
    const rec = recOf();
    const id = rec && draftUnder(get().drafts, rec);
    if (!id) return;
    put(id, text, get().takenBack[id]);
    typedIn.add(id);
    saveSoon.ask();
    change({ fromBefore: false, wantsFiles: false, line: null });
  }
  async function send(now = false) {
    const [rec, opened4] = [recOf(), get().opened];
    const id = rec && readAs(rec);
    if (!id || !opened4) return;
    const { title, thread } = rec;
    const [text, under] = [draftIn(get().drafts, rec), draftUnder(get().drafts, rec) ?? id];
    if (!canSend(text)) return;
    if (wasPrivate(get().drafts, rec) && !opened4.knowsWhoSees && isSeen2(rec)) return change({ knowsWhoSees: true });
    const was = get().takenBack[under];
    const message = { messageId: was?.text === text ? was.messageId : newId(), id, title, text, ...now && { now }, ...thread && { thread } };
    typeDraft("");
    begins(message, opened4);
    change({ knowsWhoSees: false });
    await save(id);
    if (under !== id) await save(under);
    await handOver2(message);
  }
  function begins(message, { conversation: { value: read } }) {
    after.set(message.messageId, read ? turnsOf(read).at(-1)?.id ?? null : null);
    set(({ begun }) => ({ begun: [...begun, { ...message, at: clock.now() }] }));
    acts.moved({ kind: "toNewest" });
  }
  async function handOver2(message) {
    const answer = await asker.ask("jobs.start", toSay(message));
    if (answer.ok) return takeJob(answer.value);
    if (answer.kind === "unsure") {
      failed(message.messageId, NO_ANSWER);
      return readJobs();
    }
    letGo(message.messageId);
    putBack2(message);
    void save(message.id);
    tell("danger", `「${message.title}」：${answer.text}`);
  }
  const failed = (messageId, failure) => set(({ begun }) => ({ begun: begun.map((one) => one.messageId === messageId ? { ...one, failure } : one) }));
  const isSeen2 = (rec) => seenByMany(rec, get().people) !== "";
  function sendAgain(messageId) {
    const [job, waiting, rec] = [jobOf(messageId), begunOf(messageId), recOf()];
    if (rec?.id && isUnshared((job?.work ?? waiting)?.id ?? "") && isSeen2(rec)) {
      void takeBack(messageId, "to change it");
      return change({ knowsWhoSees: wasPrivate(get().drafts, rec) });
    }
    if (job) return void begin(isUnsure(job) || job.result?.isLost ? { ...job.work, ago: Math.max(0, clock.now() - job.startedAt) } : job.work);
    if (!waiting) return;
    failed(messageId);
    void handOver2(waiting);
  }
  async function takeBack(messageId, how) {
    const job = jobOf(messageId);
    const message = job?.work ?? begunOf(messageId);
    if (!message) return;
    letGo(messageId);
    set(({ jobs }) => ({ jobs: jobs.filter((one) => one !== job) }));
    if (how === "to change it") putBack2(message);
    const isKept = await save(message.id);
    if (!job) return;
    if (isKept || how === "for good") void asker.ask("jobs.dismiss", { id: job.id, takenBack: true });
    else void readJobs();
  }
  function callOff(messageId) {
    const job = jobOf(messageId);
    if (!job?.waits && !job?.behind) return;
    calledOff.add(messageId);
    void asker.ask("jobs.stop", { id: job.id });
  }
  function heard(jobs) {
    const { begun, drafts, takenBack } = get();
    for (const { state, work: { messageId, id, text } } of jobs.filter(isSaying)) {
      const isWaiting = begun.some((one) => one.messageId === messageId);
      const isDraft = state !== "failed" && drafts[id] === text && (takenBack[id]?.messageId === messageId || untouched.has(id));
      if (isWaiting) letGo(messageId);
      if (isDraft) put(id, "");
      if (state === "failed" && get().sent.some((one) => one.waits && one.id === id && one.text === text)) set(({ sent }) => ({ sent: sent.filter((one) => !(one.waits && one.id === id && one.text === text)) }));
      if (isWaiting || isDraft) void save(id);
    }
  }
  function saidEnded(job) {
    if (!isSaying(job)) return;
    const { messageId, id } = job.work;
    const { open, opened: opened4, records } = get();
    const isOpen3 = open !== null && (open === id || records[open] !== void 0 && readAs(records[open]) === id);
    const isInSight = isOpen3 && (opened4?.following.atNewest ?? true);
    const words = wordsOf3(job);
    const isCalledOff = calledOff.delete(messageId);
    if (job.state === "failed") {
      if (left2.isToldGone(id)) return void left2.tellGone(id);
      if (isCalledOff && !isUnsure(job)) return void takeBack(messageId, "to change it");
      if (!isInSight && words) {
        tell(words.tone, words.text, job.id);
        return void left2.tellIfGone(id);
      }
      return dismissJob(job.id);
    }
    const newestThen = after.get(messageId);
    after.delete(messageId);
    set(({ notices }) => ({ notices: notices.filter((notice) => notice.job !== job.id) }));
    if (left2.isToldGone(id)) void left2.tellGone(id);
    const { outcome, why, told } = job.result;
    if (told) tell("ok", `${told}，「${job.work.title}」在那里接着聊。`);
    if (why && outcome !== "queued") tell("warn", `「${job.work.title}」：${why}。`);
    else if (outcome === "repeated" && (isOpen3 || !words)) tellHere("ok", "这条之前已经送到了，没有再送一遍。");
    else if (outcome === "repeated") tell("ok", words.text);
    else if (outcome === "queued" && why) tell("warn", `${why}。`);
    const waits = outcome === "queued" && isUnshared(id);
    if ((outcome === "sent" || outcome === "repeated" || waits) && newestThen !== void 0) {
      const one = { ...messageOf(job.work), at: clock.now(), after: newestThen, ...waits && { waits } };
      const read = isOpen3 ? opened4?.conversation.value : null;
      set(({ sent, status }) => ({ sent: read ? stillSent([...sent, one], id, turnsOf(read), status.value?.me?.id ?? "", clock.now()) : [...sent, one] }));
    }
    if (isCalledOff && outcome === "sent") tell("warn", "晚了一步：点“不送了”的时候，这句话已经在送了，现在送进去了。");
    dismissJob(job.id);
  }
  async function sendBack(words, { id, title }) {
    for (const { messageId } of words) {
      const [job, waiting] = [jobOf(messageId), begunOf(messageId)];
      const message = job?.work ?? waiting;
      if (!message) continue;
      const isMaybeThere = isUnsure(job ?? waiting);
      const isBegun = await begin({ ...messageOf(message), kind: "say", id, title, ...isMaybeThere && { ago: Math.max(0, clock.now() - (job?.startedAt ?? waiting.at)) } });
      if (!isBegun || message.id === id) continue;
      letGo(messageId);
      set(({ jobs }) => ({ jobs: jobs.filter((one) => one !== job) }));
      void save(message.id);
      if (job) void asker.ask("jobs.dismiss", { id: job.id, takenBack: true });
    }
  }
  function giveUp({ id, words, half }) {
    if (half !== void 0 && get().drafts[id] === half) {
      put(id, "");
      void save(id);
    }
    const still = undelivered(get()).map(({ messageId }) => messageId);
    for (const { messageId } of words) if (still.includes(messageId)) void takeBack(messageId, "for good");
  }
  return {
    /** The panel goes, or is put away: what was typed last is not waited with. */
    keepNow: saveTyped,
    read: readUnsent,
    forget,
    heard,
    saidEnded,
    giveUp,
    giveBack,
    sendBack,
    moveDraft,
    writeDraft,
    acts: { typeDraft, send: () => void send(), sendNow: () => void send(true), sayOnceMore: onceMore({ recOf, get, begins, save, handOver: handOver2 }), sendAgain, takeBack, callOff }
  };
}

// src/view/shell/right-sides.ts
function keepRightSides({ store: { get, set, watch }, pages, closeSession, openSession }) {
  const kept3 = /* @__PURE__ */ new Map();
  const firsts2 = /* @__PURE__ */ new Map();
  let before = null;
  function sideOf(state) {
    const shown3 = pageIn(state);
    const page2 = pages.find(({ id }) => id === shown3);
    if (!page2) return shown3;
    const [first2] = page2.halves(state);
    if (first2) firsts2.set(shown3, first2.id);
    return `${shown3} ${halfIn(page2, state) || firsts2.get(shown3) || ""}`;
  }
  watch(() => {
    const state = get();
    if (!state.status.value?.me) {
      before = null;
      return kept3.clear();
    }
    const [last, now] = [before, { side: sideOf(state), open: state.open, beside: state.beside }];
    before = now;
    if (!last || last.side === now.side) return;
    kept3.set(last.side, { open: last.open, beside: last.beside });
    if (now.open !== last.open || now.beside !== last.beside) return;
    const { open, beside: beside2 } = kept3.get(now.side) ?? { open: null, beside: [] };
    kept3.delete(now.side);
    before = { side: now.side, open, beside: beside2 };
    if (state.open !== null) closeSession();
    set({ beside: beside2 });
    if (open !== null) openSession(open);
  });
}

// src/view/shell/todo-acts.ts
var MANY2 = 1e3;
function createTodoActs({ get, set }, asker, clock) {
  let [waited, isSaid2] = [[], false];
  async function readWaiting() {
    const me = get().status.value?.me;
    if (!me) return;
    const answer = await asker.ask("sessions.list", { ownerId: me.id, running: true, limit: MANY2 });
    if (!answer.ok || get().status.value?.me?.id !== me.id) return;
    const [open, isAll] = [new Set(answer.value.map(keyOf)), answer.value.length < MANY2];
    set(({ records }) => {
      const gone = Object.values(records).filter(({ key, id, mine, state }) => isAll && mine && id !== null && state === "waiting" && !open.has(key));
      return { records: withRecords({ ...records, ...Object.fromEntries(gone.map((rec) => [rec.key, { ...rec, state: "closed" }])) }, [...answer.value.map(fromServer), ...waited.filter(({ ownerId }) => isSaid2 && ownerId === me.id)]) };
    });
  }
  async function readWaitingHere() {
    const me = get().status.value?.me;
    if (!me) return;
    const answer = await asker.ask("sessions.waiting");
    if (get().status.value?.me?.id !== me.id) return;
    isSaid2 = answer.ok;
    if (!answer.ok) return;
    const { sessions, unsaid } = answer.value;
    const now = sessions.map((session) => fromOwn(session, me));
    const [isNow, waitedBefore] = [new Set(keysOf(now)), new Set(keysOf(waited))];
    const isUnsaid = ({ workspaceId }) => unsaid === null || Boolean(workspaceId) && unsaid.includes(workspaceId);
    const over = Object.values(get().records).filter((rec) => !isUnsaid(rec)).filter(({ key, id, ownId, mine, state }) => mine && state === "waiting" && !isNow.has(key) && (waitedBefore.has(key) || id === null && unsharedIn(ownId ?? "")?.hostId === null));
    waited = [...now, ...waited.filter((rec) => !isNow.has(rec.key) && isUnsaid(rec))];
    set(({ records }) => ({
      records: withRecords({ ...records, ...Object.fromEntries(over.map((rec) => [rec.key, { ...rec, state: isClaude(rec.agent) ? "idle" : "unknown", doing: null, isAt: null, waitsFrom: null }])) }, now)
    }));
    if (over.some(({ id }) => id !== null)) readWaitingSoon();
  }
  const readWaitingSoon = paced(clock, LIST_EVERY, () => void readWaiting());
  return {
    readWaiting: () => Promise.all([readWaiting(), readWaitingHere()]),
    /** An agent in Orca is at something else than before. */
    readWaitingHereSoon: paced(clock, LIST_EVERY, () => void readWaitingHere()),
    readWaitingSoon
  };
}

// src/view/logic/not-there.ts
function nothingFound(searched, { project: project2, agent }, person) {
  const narrowed2 = "没有符合筛选的会话";
  const isOnlyPerson = !project2 && !agent;
  if (searched) return { title: `没有找到“${searched}”`, text: "在共享出来的、你看得到的会话里搜过了，你自己共享出去的也在。没有共享给你的搜不到，命令输出里的字也搜不到；特别长的话和命令，只搜得到开头。换个词试试，文件名和命令也能搜。" };
  if (!person) return { title: narrowed2, text: "找的是共享出来的、你看得到的会话，你自己共享出去的也在。没有共享给你的，这里不会说有没有。" };
  if (person.isMe) return { title: isOnlyPerson ? "你还没有共享会话" : narrowed2, text: "没有共享的在“我的”里。" };
  return { title: isOnlyPerson ? `${person.name} 没有会话共享给你` : narrowed2, text: `${isOnlyPerson ? "" : `找的是 ${person.name} 共享给你的。`}他有没有没共享的，这里不会说。想看他在做的，请他共享给你。` };
}
var stoppedWords = ({ title }) => `「${title}」已停止共享。`;
function goneWords2(rec, ownerLeft = false) {
  if (!rec) return "这个会话已经看不到了：可能不再共享给你，也可能从服务器删掉了。";
  if (ownerLeft) return `${rec.owner} 已不在团队，这个会话已经删掉。`;
  if (rec.mine) return `「${rec.title}」已经不在服务器上了：可能停止共享了，也可能被删掉了。你电脑上的会话不受影响。`;
  if (!rec.owner) return `「${rec.title}」已经看不到了：可能停止共享了，也可能从服务器删掉了。`;
  return `「${rec.title}」已经看不到了：${rec.owner} 可能不再共享给你，也可能从服务器删掉了。`;
}

// src/view/words-left.ts
function createWordsLeft({ store: { get, set }, asker, tell, moveDraft, keepNow, isStoppedHere }) {
  const noticeOf = (id) => get().notices.find(({ gone }) => gone?.id === id);
  const isToldGone = (id) => noticeOf(id) !== void 0 && !noticeOf(id).gone.back;
  const toldBack = /* @__PURE__ */ new Set();
  const [asked3, taken] = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()];
  const isBackAsAnother = (id) => {
    const back = noticeOf(id)?.gone?.back;
    return back !== void 0 && back.id !== id;
  };
  const metNobody = () => get().jobs.filter(isSaying).filter((job) => isUndelivered(job) && job.result?.isAway && !toldBack.has(job.work.messageId));
  const namesOf4 = (words) => words.map(({ messageId }) => messageId).join();
  const wordsFor2 = (id) => undelivered(get()).filter((one) => one.id === id);
  const halfFor = (id) => get().drafts[id]?.trim() ? get().drafts[id] : void 0;
  const recWith = (id) => Object.values(get().records).find((one) => one.id === id);
  const isOpen3 = (id) => {
    const { open, records } = get();
    return open !== null && (open === id || records[open]?.id === id);
  };
  async function hasLeft({ mine, ownerId }) {
    if (mine) return false;
    const people = await asker.ask("team.people");
    return people.ok && !people.value.some((one) => one.id === ownerId);
  }
  async function tellGone(id, rec = recWith(id), isLate = () => isBackAsAnother(id)) {
    const isOwnerGone = rec !== void 0 && await hasLeft(rec);
    if (isLate()) return;
    const [there, words, half, isStopped] = [noticeOf(id), wordsFor2(id), halfFor(id), isStoppedHere(id)];
    if (isStopped && words.length === 0 && half === void 0) return drop(id);
    const called2 = rec ?? words[0] ?? get().named[id];
    const known = isStopped && called2 ? stoppedWords(called2) : rec && goneWords2(rec, isOwnerGone);
    const before = there?.gone?.back ? void 0 : there;
    if (before && namesOf4(before.gone.words) === namesOf4(words) && before.gone.half === half && (!known || known === before.text)) return;
    const thread = rec?.thread ?? there?.gone?.thread;
    put(known ?? before?.text ?? goneWords2(words[0] ?? get().named[id]), { id, words, ...half !== void 0 && { half }, ...thread && { thread }, ...isStopped && { isStopped: true } });
  }
  const drop = (id) => set(({ notices }) => ({ notices: notices.filter(({ gone }) => gone?.id !== id) }));
  function put(text, gone) {
    keepNow();
    const ofIt = get().jobs.filter(isSaying).filter(({ work }) => work.id === gone.id).map((job) => job.id);
    drop(gone.id);
    set(({ notices }) => ({ notices: notices.filter(({ job }) => !(job && ofIt.includes(job))) }));
    tell("warn", text, void 0, void 0, void 0, gone);
  }
  function tellBack(id, { id: now, title, canEdit, thread }) {
    const [before, words, half] = [noticeOf(id), wordsFor2(id), halfFor(id)];
    if (now === id && !before) return;
    const goesIn = half !== void 0 && (now !== id || before?.gone?.half !== void 0);
    if (goesIn && canEdit && now !== id) moveDraft(id, { id: now, title, canEdit, thread });
    const isInBox = canEdit && (goesIn || Boolean(before?.gone?.back?.isInBox));
    const stays = canEdit ? void 0 : half;
    if (words.length === 0 && stays === void 0 && (!isInBox || isOpen3(now))) return drop(id);
    const isMaybeThere = canEdit && unsureIn(get(), [id]).length > 0;
    const text = `「${title}」现在又看得到了${canEdit ? "。" : "，不过只能看，话送不进去。"}${isInBox ? "你写了一半的话在它的框里。" : ""}${isMaybeThere ? "有的不确定送到没有：再发一次的时候会先在里面找，已经有的不会再送。" : ""}`;
    if (before?.gone?.back?.id === now && before.text === text && namesOf4(before.gone.words) === namesOf4(words) && before.gone.half === stays) return;
    put(text, { id, words, ...stays !== void 0 && { half: stays }, ...thread && { thread }, back: { id: now, title, canEdit, isInBox } });
  }
  function tellIfBack(id, { mine, owner, title, lastState, disconnected }) {
    const back = metNobody().filter(({ work }) => work.id === id);
    if (back.length === 0 || lastState || disconnected) return;
    for (const { work } of back) toldBack.add(work.messageId);
    if (isOpen3(id)) return;
    set(({ notices }) => ({ notices: notices.filter(({ job }) => !back.some((one) => one.id === job)) }));
    tell("warn", `${mine ? "那台电脑" : `${owner} 的电脑`}连上了，你发到「${title}」的${back.length > 1 ? ` ${back.length} 句话` : "那句话"}还没送进去。`, back.at(-1).id);
    set(({ notices }) => ({ notices: notices.map((one) => one.job === back.at(-1).id ? { ...one, isBack: true } : one) }));
  }
  async function tellIfGone(id) {
    if (isUnshared(id)) return;
    const thread = noticeOf(id)?.gone?.thread ?? wordsFor2(id).find((one) => one.thread)?.thread ?? get().named[id]?.thread;
    const nth = (asked3.get(id) ?? 0) + 1;
    asked3.set(id, nth);
    const isLate = () => (taken.get(id) ?? 0) > nth;
    const answer = await asker.ask("session.get", { id, ...thread && { thread } });
    if (!answer.ok || isLate()) return;
    taken.set(id, nth);
    if (answer.value) return answer.value.id !== id || noticeOf(id) ? tellBack(id, answer.value) : tellIfBack(id, answer.value);
    if (wordsFor2(id).length > 0 || halfFor(id) !== void 0) await tellGone(id, void 0, isLate);
    else if (noticeOf(id)?.gone?.back) drop(id);
  }
  return {
    isToldGone,
    tellGone,
    tellIfGone,
    /** The same where it is on screen already that the session is gone: only of what did not arrive in it, which has no other place then. */
    tellOfWords: (id) => void (wordsFor2(id).length > 0 && tellGone(id)),
    /** Looks after all words that did not arrive or were not sent: those of a session that is there stand in it. */
    look: () => (/* @__PURE__ */ new Set([...undelivered(get()).map(({ id }) => id), ...Object.keys(get().drafts).filter(halfFor)])).forEach((id) => void tellIfGone(id)),
    /** Something is another with the sessions: one that was gone may be there again, or the computer of one. */
    lookForBack: () => (/* @__PURE__ */ new Set([...get().notices.flatMap(({ gone }) => gone?.id ?? []), ...metNobody().map(({ work }) => work.id)])).forEach((id) => void tellIfGone(id)),
    /** The team's list was read anew. One that stood there, with half a sentence in its box, and does not now, may be gone: nothing else would say so while it is not open. */
    lookForUnlisted: (before, now) => before.filter((key) => !now.includes(key)).forEach((key) => {
      const id = get().records[key]?.id;
      if (id && halfFor(id) !== void 0) void tellIfGone(id);
    })
  };
}

// src/view/acts.ts
var NOTICE_FOR = 8e3;
var AT_ONCE4 = 250;
var MINUTE2 = 6e4;
var COPIED = { all: "已复制", part: "只复制了显示出来的部分，后面没显示的没有复制", none: "没有复制上，再试一次" };
function createActs2(store, asker, keeper, unsent, clock, sight) {
  const { get, set } = store;
  const newest = { team: 0 };
  const told = /* @__PURE__ */ new Set();
  let lastNotice = 0;
  const statesDueIn = pacer(clock, LIST_EVERY);
  let awaited = null;
  const isReadingTeam = () => awaited === newest.team;
  let stopped2 = false;
  const moveDraft = (from2, to) => sending.moveDraft(from2, to);
  const offServer2 = createOffServer({ store, moveDraft });
  const wordsLeft = createWordsLeft({ store, asker, tell, moveDraft, keepNow: () => sending.keepNow(), isStoppedHere: offServer2.isStoppedHere });
  function tellGone(id) {
    sending.keepNow();
    void wordsLeft.tellGone(id);
  }
  const reader = createReader({ store, asker, clock, tell, tellHere: (...said) => tellHere(...said), tellGone, goesOn: offServer2.goesOn });
  const sending = createSending({ store, asker, keeper: unsent, clock, reader, tell, tellHere: (...said) => tellHere(...said), begin, takeJob, readJobs, dismissJob, left: wordsLeft });
  const queue = createQueueActs({ store, asker, clock, tell, tellHere: (...said) => tellHere(...said), isInSight: sight.isInSight, giveBack: sending.giveBack });
  const isIn = () => Boolean(get().status.value?.me);
  const shows = (page2) => isIn() && pageIn(get()) === page2 && !get().inSettings;
  const showsTeam = () => shows("sessions") && get().tab === "team";
  const showsMine = () => shows("sessions") && get().tab === "mine";
  const settings = createSettingsActs(store, asker, tell, takeStatus);
  const lookForBack = paced(clock, LIST_EVERY, wordsLeft.lookForBack);
  const refreshSettings = paced(clock, LIST_EVERY, () => {
    if (get().inSettings) void settings.readAll();
  });
  const own = createOwnActs({ store, asker, clock, isStopped: () => stopped2, showsMine: () => sight.isInSight() && showsMine() });
  const { readMine } = own.acts;
  const computers = createComputerActs({ store, asker, clock, isWanted: () => isIn() && sight.isInSight(), tell, invite: () => settings.invite("self"), readComputers: settings.readComputers });
  const todo = createTodoActs(store, asker, clock);
  const firsts2 = createFirstActs(store, asker);
  const copies = createCopyActs(store, asker);
  const opening2 = createOpening({ store, asker, clock, isStopped: () => stopped2, takeStatus, takeJobs });
  const around2 = {
    showPage,
    openBeside,
    closeBeside,
    openSession,
    handToSession: (handing) => circle.acts.handToSession(handing),
    openPageDialog: (page2, name, about) => set({ dialog: { kind: "page", page: page2, name, about } }),
    closeDialog: () => set({ dialog: null })
  };
  const pages = PAGES.map((page2) => page2.start({ store, asker, clock, tell, tellHere: (...said) => tellHere(...said), around: around2, isShown: (id) => shows(id) && sight.isInSight() }));
  const pagesNow = () => pagesIn(pages, get());
  function tell(tone, text, job, prompt, way, gone) {
    const id = ++lastNotice;
    const isSame2 = (one) => !job && !prompt && !gone && !one.job && !one.prompt && !one.gone && one.tone === tone && one.text === text;
    set(({ notices }) => ({ notices: [...notices.filter((one) => !isSame2(one)), { id, tone, text, job, prompt, way, gone }] }));
    if (tone === "ok") standing2.begin(id);
    return id;
  }
  const halfNow = () => {
    const page2 = pagesNow().find(({ id }) => id === pageIn(get()));
    return page2 ? halfIn(page2, get()) : "";
  };
  const tellHere = createSaidHere(store, () => whereIn(get(), halfNow()), tell);
  const takeAway = (id) => set(({ notices }) => ({ notices: notices.filter((notice) => notice.id !== id) }));
  function forget(id) {
    const gone = get().notices.find((notice) => notice.id === id);
    takeAway(id);
    if (gone?.job) dismissJob(gone.job);
    if (gone?.gone) sending.giveUp(gone.gone);
  }
  async function sendBack(id, words) {
    const gone = get().notices.find((notice) => notice.id === id)?.gone;
    if (!gone?.back) return;
    takeAway(id);
    openHere(gone.back.id);
    await sending.sendBack(words, gone.back);
    await wordsLeft.tellIfGone(gone.id);
  }
  const standing2 = createCountdown(clock, NOTICE_FOR, forget);
  let isPointedAt = false;
  const holdNotices = () => standing2.hold(isPointedAt || !sight.isInSight());
  function copied(isDone, isPart = false) {
    const words = Object.values(COPIED);
    set(({ notices }) => ({ notices: notices.filter(({ text }) => !words.includes(text)) }));
    if (isDone && !isPart) tell("ok", COPIED.all);
    else tell("warn", isDone ? COPIED.part : COPIED.none);
  }
  function takeStatus(status) {
    const before = get().status.value;
    set({ status: { value: status, reading: false, failure: null } });
    if (!status.me) {
      if (before?.me) {
        newest.team++;
        own.forget();
        reader.forget();
        sending.forget();
        set(({ join: join2, copies: there, now }) => ({ ...initialState(now), status: { value: status, reading: false, failure: null }, join: join2, copies: there }));
      }
      return set(({ join: join2 }) => ({ join: asBefore(join2, status.before) }));
    }
    if (status.online && before?.me && !before.online) cameBack();
    if (before && String(status.blocks) !== String(before.blocks)) void readPages();
  }
  function cameBack() {
    const { team, older, mine, computers: computers2 } = get();
    const wasAway = (failure) => failure?.kind === "unreachable";
    void reader.cameBack();
    wordsLeft.look();
    if (wasAway(older.failure)) set({ older: { reading: false, failure: null } });
    if (wasAway(team.failure) && showsTeam()) void readTeam();
    const isAlone = Object.values(mine).some(({ value }) => value?.isAlone);
    if ((isAlone || [computers2, ...Object.values(mine)].some(({ failure }) => wasAway(failure))) && showsMine()) void readMine();
    void readPages();
  }
  async function readStatus() {
    const answer = await asker.ask("team.status");
    if (stopped2) return;
    if (!answer.ok) return set(({ status }) => ({ status: { ...status, reading: false, failure: answer } }));
    const wasIn = isIn();
    takeStatus(answer.value);
    if (answer.value.me && !wasIn) await readShown();
    if (answer.value.me && get().inSettings) void settings.readAll();
  }
  async function join() {
    const { server, name, whose: whose3, code, connect } = get().join;
    if (missing(get().join).length === 0) await enter(() => asker.ask("team.join", { server, name: whose3?.name ?? name, code, ...whose3 && { as: whose3.id }, connect }));
  }
  const settleLogin = (isMine) => enter(() => asker.ask("team.settle", { isMine }));
  async function enter(ask) {
    if (get().join.busy) return;
    set(({ join: join2 }) => ({ join: { ...join2, busy: true, failure: null } }));
    const answer = await ask();
    if (stopped2) return;
    set(({ join: join2 }) => ({ join: { ...join2, busy: false, failure: answer.ok ? null : answer, ...answer.ok && { code: "", pasted: "", whose: null } } }));
    if (!answer.ok) return;
    takeStatus(answer.value);
    if (!answer.value.me) return;
    set({ page: "sessions", tab: firstTab(answer.value), inSettings: false, open: null, opened: null });
    tellHere("ok", answer.value.connects ? "这是你自己的会话。同事共享的，和你共享出去的，在“团队”里。" : "可以先看同事共享的。以后要共享自己的会话、或者接管同事的会话，再到“我的”里连接这台电脑。");
    await Promise.all([readTeam(), showsMine() && readMine()]);
    void firsts2.readFirsts();
  }
  const firstTab = ({ connects }) => connects ? "mine" : "team";
  async function readTeam(more) {
    const mine = awaited = ++newest.team;
    const asked3 = teamNow();
    set(({ team: team2, status }) => ({ team: { ...team2, reading: true }, status: { ...status, reading: status.value === null } }));
    const answer = await opening2.askForTeam(filterOf(asked3), () => mine === newest.team);
    if (stopped2 || mine !== newest.team) return;
    awaited = null;
    set({ isServerSlow: false });
    const failed = (failure) => more ? set(({ team: team2 }) => ({ limit: more.before, older: { reading: false, failure }, team: { ...team2, reading: false } })) : set(({ team: team2, older }) => ({ team: { ...team2, reading: false, failure }, older: { ...older, reading: false } }));
    if (!answer.ok) {
      set(({ status }) => ({ status: { ...status, reading: false, failure: status.value ? null : answer } }));
      return failed(answer);
    }
    takeStatus(answer.value.status);
    takeJobs(answer.value.jobs);
    const { team } = answer.value;
    if (!team) return set({ team: unread2() });
    if (!team.ok) return failed(team);
    const { value: before, isLast } = get().team;
    const { recs, list } = listIn(team.value, asked3);
    set(({ records }) => ({ records: withRecords(records, recs), people: team.value.people, projects: team.value.projects, older: { reading: false, failure: null }, team: { value: list, reading: false, failure: null } }));
    if (before && !isLast) wordsLeft.lookForUnlisted([...before.listed, ...before.active, ...before.shelved], recs.map(({ key }) => key));
  }
  const teamNow = () => {
    const { narrowing, search, limit } = get();
    return { narrowing, search, limit };
  };
  const filterOf = ({ narrowing, search, limit }) => ({ ...narrowing, ...search && { search }, limit });
  function listIn(team, { narrowing, search, limit }) {
    const [sessions, active, shelved] = [team.sessions, team.active, team.shelved ?? []].map((all) => all.filter(({ agent }) => !narrowing.agent || agent.kind === narrowing.agent));
    const excerpts = Object.fromEntries(sessions.flatMap((session) => session.excerpt ? [[keyOf(session), session.excerpt]] : []));
    return {
      recs: [...sessions, ...active, ...shelved].map(fromServer),
      list: { listed: sessions.map(keyOf), active: active.map(keyOf), isCut: team.sessions.length >= limit, searched: search, narrowed: narrowing, excerpts, shelves: team.shelves ?? null, shelved: shelved.map(keyOf) }
    };
  }
  async function showLast() {
    const asked3 = teamNow();
    const [first2, computers2] = await Promise.all([asker.last("panel.open", { filter: filterOf(asked3) }), asker.last("computers.list")]);
    if (stopped2 || !first2 && !computers2) return;
    if (get().status.value === null) await opening2.readWho();
    if (stopped2 || !isIn()) return;
    const team = first2?.team;
    if (team?.ok && get().team.value === null && get().narrowing === asked3.narrowing && get().search === asked3.search) {
      const { recs, list } = listIn(team.value, asked3);
      set((now) => ({
        records: withRecords(withRecords(now.records, recs), Object.values(now.records)),
        people: now.people.length > 0 ? now.people : team.value.people,
        projects: now.projects.length > 0 ? now.projects : team.value.projects,
        team: { ...now.team, value: list, isLast: true }
      }));
    }
    await own.showLast();
    openAgain();
  }
  function openAgain() {
    const { open, opened: opened4 } = get();
    if (open && !opened4 && isIn()) reader.acts.openSession(open);
  }
  const refreshTeam = atLatest(clock, () => {
    if (!showsTeam()) return;
    if (isReadingTeam()) return refreshTeam(300);
    void readTeam();
  });
  function show(change) {
    set({ ...change, limit: PAGE, older: { reading: false, failure: null } });
    void readTeam();
  }
  const searchSoon = onceQuiet(clock, SEARCH_AFTER, () => {
    if (get().typed.trim() !== get().search) searchNow();
  });
  function type(typed, isComposing = false) {
    set({ typed });
    searchSoon.callOff();
    if (!typed && get().search) show({ search: "" });
    else if (!isComposing) searchSoon.ask();
  }
  const searchNow = () => show({ search: get().typed.trim() });
  const clearAll = () => show({ typed: "", search: "", narrowing: {} });
  function narrow(change) {
    const narrowing = Object.fromEntries(Object.entries({ ...get().narrowing, ...change }).filter(([, value]) => value));
    show({ narrowing });
  }
  function showOlder() {
    const { limit, older } = get();
    if (older.reading) return;
    set({ limit: limit + PAGE, older: { reading: true, failure: null } });
    void readTeam({ before: limit });
  }
  function takeJobs(jobs) {
    sending.heard(jobs);
    set({ jobs });
    for (const job of jobs) {
      const end = [job.id, job.state, job.work.kind === "say" && job.result?.outcome].join(" ");
      if (job.state === "running" || job.read || told.has(end)) continue;
      told.add(end);
      ended(job);
    }
    reader.lookFor();
  }
  function ended(job) {
    if (job.work.kind === "say") {
      if (job.state === "failed" && isUnshared(job.work.id)) void readMine();
      return sending.saidEnded(job);
    }
    if (job.work.kind === "connect" && showsMine()) void readMine();
    if (job.work.kind === "connect" && get().inSettings) void settings.readComputers();
    if (job.state === "done") own.shared(job);
    if ((job.work.kind === "share" || job.work.kind === "takeOver") && job.state === "done") void readShown();
    if (saidInDialog(get(), job)) return;
    if (endsDialog(get(), job)) set({ dialog: null });
    const words = wordsOf3(job, get().workspaces.value ?? []);
    if (isSaidInPlace(job) || !words) return job.state === "done" ? dismissJob(job.id) : void 0;
    tell(words.tone, words.text, job.id, words.prompt);
  }
  const isSaidInPlace = (job) => job.state === "failed" && job.work.kind === "connect" && (get().inSettings || showsMine() && Boolean(get().computers.value?.some(({ place: place2 }) => place2 === job.about)));
  async function readJobs() {
    const answer = await asker.ask("jobs.list");
    if (!stopped2 && answer.ok) takeJobs(answer.value);
  }
  async function begin(work) {
    const answer = await asker.ask("jobs.start", work);
    if (stopped2) return false;
    if (!answer.ok) {
      tell("danger", work.title ? `「${work.title}」：${answer.text}` : answer.text);
      return false;
    }
    takeJob(answer.value);
    return true;
  }
  function takeJob(job) {
    takeJobs([...get().jobs.filter(({ id, about, work: { kind } }) => id !== job.id && !(kind === job.work.kind && about === job.about)), job]);
  }
  function dismissJob(id) {
    set(({ jobs }) => ({ jobs: jobs.flatMap((job) => job.id !== id ? [job] : isUndelivered(job) ? [{ ...job, read: true }] : []) }));
    void asker.ask("jobs.dismiss", { id });
  }
  const shownPage = () => pagesNow().find(({ id }) => shows(id));
  const readPage = (isAsked = false) => {
    const page2 = shownPage();
    return page2 ? page2.read(halfIn(page2, get()), isAsked) : Promise.resolve();
  };
  const readShown = (isAsked = false) => showsMine() ? readMine() : showsTeam() ? readTeam() : shows("todo") ? readTodo() : readPage(isAsked);
  const readTodo = () => Promise.all([todo.readWaiting(), circle.read(), agentDrafts.read(), ...pagesNow().map((page2) => page2.readTodo())]);
  const readPages = () => Promise.all([readTodo(), readPage()]);
  async function refresh() {
    if (get().refreshing) return;
    set({ refreshing: true, notShown: {}, inChats: {} });
    agentDrafts.lookAgain();
    await (get().inSettings ? Promise.all([settings.readAll(), readSettingsOfPages()]) : readShown(true));
    set({ refreshing: false });
  }
  async function reopen(isAll = false) {
    const page2 = isAll ? void 0 : shownPage();
    page2?.forget();
    if (get().open !== null) reader.acts.closeSession();
    set(({ halves, page: shown3 }) => ({
      beside: [],
      cameFrom: null,
      menu: null,
      scrolled: {},
      ...isAll && { page: "sessions", halves: {}, dialog: null, inSettings: false, listWidth: null },
      ...page2 && { halves: { ...halves, [page2.id]: void 0 } },
      ...(isAll || shown3 === "sessions") && { typed: "", search: "", narrowing: {}, limit: PAGE, allRunning: false, shelfField: null, ownView: FIRST_VIEW }
    }));
    await readShown(true);
  }
  function showTab(tab) {
    if (tab === get().tab && shows("sessions")) return void refresh();
    set({ page: "sessions", tab, inSettings: false, cameFrom: null, notShown: {}, inChats: {} });
    void readShown();
  }
  function showPage(page2, half) {
    if (page2 === "sessions") return showTab(half === void 0 ? get().tab : half);
    const one = pages.find(({ id }) => id === page2);
    if (one?.settings && one.settings.half === half) return openSettings(one.id);
    if (shows(page2) && (half === void 0 || !one || half === halfIn(one, get()))) return void refresh();
    set((now) => ({ page: page2, inSettings: false, cameFrom: null, ...half !== void 0 && { halves: { ...now.halves, [page2]: half } } }));
    void readShown();
  }
  function openBeside(beside2, deeper = false) {
    const isDeeper = deeper && get().beside.length > 0;
    const page2 = isDeeper ? void 0 : pages.find(({ id }) => id === beside2.page);
    const half = page2?.halfOf?.(beside2.kind);
    const [isFromTodo, isThere3] = [shows("todo"), isDeeper || shows(beside2.page) && (half === void 0 || half === halfIn(page2, get()))];
    const cameFrom = isFromTodo ? "todo" : isThere3 ? get().cameFrom : null;
    set(({ halves }) => ({ cameFrom: null, inSettings: false, ...!isDeeper && { page: beside2.page }, ...half !== void 0 && { halves: { ...halves, [beside2.page]: half } } }));
    if (get().open !== null) reader.acts.closeSession();
    set((now) => ({ beside: isDeeper ? [...now.beside, beside2] : [beside2], cameFrom }));
    if (!isThere3) void readShown();
  }
  function openSession(key) {
    inOrca.openSession(key);
  }
  function openHere(key, isToWrite = false) {
    reader.acts.openSession(key);
    if (isToWrite) reader.change({ toBox: (get().opened?.toBox ?? 0) + 1 });
  }
  keepRightSides({ store, pages, closeSession: () => reader.acts.closeSession(), openSession: (key) => reader.acts.openSession(key) });
  store.watch(() => {
    const { cameFrom, open, beside: beside2 } = get();
    if (cameFrom && open === null && beside2.length === 0) set({ page: cameFrom, cameFrom: null });
  });
  function closeBeside() {
    set(({ beside: beside2 }) => ({ beside: beside2.slice(0, -1) }));
  }
  function hear(change) {
    if (stopped2 || !sight.isInSight()) return;
    if (change.what === "status") void readStatus();
    if (!isIn()) return;
    if (change.what === "jobs") void readJobs();
    if (change.what === "page") pagesNow().find(({ id }) => id === change.page)?.hear(change);
    if (change.what === "page" && change.about === "following" && showsMine()) void own.readFollowing();
    circle.hear(change);
    agentDrafts.hear(change);
    left2.hear(change);
    reader.hear(change);
    queue.hear(change);
    dialogs.followSharing(change);
    if (change.what === "sessions") {
      lookForBack();
      if (showsTeam()) refreshTeam(statesDueIn());
      else if (showsMine() && change.mine) own.readChanged();
      if (change.mine && !showsMine()) todo.readWaitingSoon();
    }
    if (change.what === "items" && showsTeam()) refreshTeam(LIST_EVERY);
    if (change.what === "computers" && showsMine()) void readMine();
    if (change.what === "agents") {
      own.refresh();
      todo.readWaitingHereSoon();
    }
    if (change.what === "computers" || change.what === "sessions") refreshSettings();
  }
  function closeSettings() {
    set({ inSettings: false });
    void readShown();
  }
  function openSettings(wanted) {
    settings.opened(wanted);
    set({ inSettings: true });
    void readSettingsOfPages();
  }
  const readSettingsOfPages = () => Promise.all(pagesNow().map((page2) => page2.settings?.read()));
  async function readAll() {
    await readRest(await readFirst());
  }
  async function readFirst() {
    const isThere3 = await isInTime(clock, readTeam(), AT_ONCE4);
    if (!isThere3 && get().status.value === null) await opening2.readWho();
    return isThere3;
  }
  async function readRest(isThere3) {
    if (showsMine()) await (isThere3 ? readMine() : own.readMineAtOnce());
    if (isIn()) {
      void readPages();
      wordsLeft.look();
    }
    copies.readCopies();
    void firsts2.readFirsts();
    if (get().inSettings && isIn()) await Promise.all([settings.readAll(), readSettingsOfPages()]);
  }
  function keepNow() {
    sending.keepNow();
    agentDrafts.keepNow();
  }
  function sightChanged() {
    holdNotices();
    queue.sightChanged();
    if (!sight.isInSight()) {
      keepNow();
      return reader.acts.lookedAway(true);
    }
    set({ now: clock.now() });
    void readAll();
    void reader.cameBack().then(() => reader.acts.lookedAway(!sight.isInSight()));
    dialogs.refreshSharing();
  }
  async function start2() {
    await sending.read();
    const kept3 = await keeper.read();
    if (stopped2) return;
    const { words, open, folded } = { ...FIRST_VIEW, ...kept3.ownView };
    set({ ...kept3, ownView: { words, open: open ?? [], folded }, search: (kept3.typed ?? "").trim() });
    watchWhatIsSeen(store, sight);
    holdNotices();
    store.watch(() => {
      if (get().status.value?.me) keeper.save(get());
    });
    const tick = () => {
      set({ now: clock.now() });
      own.lookAgain();
      clock.later(MINUTE2 / 2, tick);
    };
    clock.later(MINUTE2 / 2, tick);
    void showLast();
    const isThere3 = await readFirst();
    const status = get().status.value;
    if (kept3.tab === void 0 && status?.me) set({ tab: firstTab(status) });
    await readRest(isThere3);
    openAgain();
  }
  const dialogs = createDialogActs({ store, asker, clock, tell, begin, offServer: offServer2, tellOfWords: wordsLeft.tellOfWords, readShown: async () => {
    await readShown();
  } });
  const agentDrafts = createAgentDraftActs({ store, asker, clock, tell, openBeside, closeBeside });
  const circle = createCircleActs({ store, asker, clock, tell, tellHere, openBeside, closeBeside, openSession });
  const left2 = createLeftActs({ store, asker });
  const shelves = createShelfActs({ store, asker, tell, refresh: () => refreshTeam(0) });
  const inOrca = createInOrcaActs({ store, asker, clock, tell, openHere, closeHere: () => reader.acts.closeSession() });
  const { openSession: _2, ...reading } = reader.acts;
  const acts = asOne({
    // Once stopped, the answers still on their way are dropped here; what was to be done later, the panel's clock calls off.
    start: start2,
    hear,
    sightChanged,
    keepNow,
    stop: () => {
      stopped2 = true;
    },
    setJoin: (change) => set(({ join: join2 }) => ({ join: { ...join2, ...change } })),
    join,
    settleLogin,
    showTab,
    refresh,
    reopen,
    openSettings: () => openSettings(),
    closeSettings,
    /** The gear opens the settings, and closes them again. */
    toggleSettings: () => get().inSettings ? closeSettings() : openSettings(),
    /** To where a computer is connected. */
    showComputers: () => openSettings("computers"),
    /** For someone whose team has nobody else yet: straight to a code to pass on. */
    inviteColleague() {
      openSettings("members");
      void settings.invite("colleague");
    },
    settings,
    queue: queue.acts,
    pages,
    pagesNow,
    showPage,
    openHere,
    openBeside,
    closeBeside,
    closeAllBeside: () => set({ beside: [] }),
    /** All that is open on the right: where the panel is narrow, the lists are there again. */
    closeRight() {
      if (get().open !== null) reader.acts.closeSession();
      set({ beside: [] });
    },
    /** Of the page that is on screen, by its switch. */
    showHalf: (page2, half) => showPage(page2, half),
    openPageDialog: around2.openPageDialog,
    openDialog: (dialog) => set({ dialog }),
    closeDialog: around2.closeDialog,
    openMenu: (menu) => set({ menu }),
    closeMenu: () => set({ menu: null }),
    copied,
    type,
    searchNow,
    clearAll,
    narrow,
    showOlder,
    readTeam: () => readTeam(),
    setListWidth: (listWidth) => set({ listWidth }),
    toggleAllRunning: () => set(({ allRunning }) => ({ allRunning: !allRunning })),
    begin,
    dismissJob,
    forget,
    takeAway,
    sendBack,
    /** `isOver`: whether the pointer is over them. */
    pointAtNotices(isOver) {
      isPointedAt = isOver;
      holdNotices();
    }
  }, reading, sending.acts, own.acts, createPlaces(store, clock), dialogs, inOrca, circle.acts, agentDrafts.acts, left2.acts, shelves, computers, firsts2, copies, createJoiningActs(store, asker));
  return acts;
}
function asOne(...parts) {
  const names = parts.flatMap((part) => Object.keys(part));
  const twice = names.filter((name, at) => names.indexOf(name) !== at);
  if (twice.length > 0) throw new Error(`Two parts of what the panel does have the same name: ${twice.join(", ")}`);
  return Object.assign({}, ...parts);
}

// src/view/kept.ts
var KEY = "panel";
var SAVE_AFTER2 = 500;
var NAMES4 = ["page", "tab", "halves", "beside", "cameFrom", "pageStates", "inSettings", "open", "typed", "narrowing", "limit", "allRunning", "foldedShelves", "ownView", "listWidth", "scrolled", "seen", "marks", "lastCopy", "firsts", "stoppedHere"];
var only = (from2, names) => Object.fromEntries(names.flatMap((name) => from2[name] === void 0 ? [] : [[name, from2[name]]]));
var NARROWED_BY = ["ownerId", "project", "agent"];
var kept2 = (from2) => ({ ...only(from2, NAMES4), ...from2.narrowing && { narrowing: only(from2.narrowing, NARROWED_BY) } });
var toStore = ({ open: openHere, ...rest }) => ({ ...rest, openHere });
var fromStored = ({ openHere: open, ...rest }) => kept2({ ...rest, open, ...rest.pageStates && { pageStates: keptForNow(rest.pageStates) } });
function createKeeper(orca, clock) {
  let waiting = null;
  let [stored, wanted] = ["", ""];
  return {
    async read() {
      const was = await orca.storage.get(KEY).catch(() => null);
      stored = wanted = JSON.stringify(was);
      return was && typeof was === "object" && !Array.isArray(was) ? fromStored(was) : {};
    },
    save(now) {
      const saved = toStore(kept2({ ...now, pageStates: keptOf(now.pageStates) }));
      const text = JSON.stringify(saved);
      if (text === wanted && (waiting || text === stored)) return;
      wanted = text;
      waiting?.();
      waiting = clock.later(SAVE_AFTER2, () => {
        waiting = null;
        if (text === stored) return;
        void orca.storage.set(KEY, JSON.parse(text)).then(() => {
          stored = text;
        }, () => {
        });
      });
    }
  };
}

// src/view/parts/drawn.ts
function drawnLater(draw) {
  let [isAsked, isOver] = [false, false];
  return {
    ask() {
      if (isAsked) return;
      isAsked = true;
      queueMicrotask(() => {
        isAsked = false;
        if (!isOver) draw();
      });
    },
    stop() {
      isOver = true;
    }
  };
}
var onceDrawn = (then) => queueMicrotask(then);

// host/reports/steps.mjs
var MOST_STEPS = 50;
var QUICK = 1e3;
var OF_ONE_KIND = 4;
var Steps2 = class {
  #now;
  /** @type {Step[]} */
  #steps = [];
  /** @param {() => number} [now] */
  constructor(now = Date.now) {
    this.#now = now;
  }
  /**
   * What is asked for every few seconds would soon be all there is: of a quick request that went well, only the last one stays.
   * @param {string} what @param {number} [ms] @param {boolean} [ok]
   */
  add(what, ms, ok) {
    if (ok && ms !== void 0 && ms < QUICK) this.#steps = this.#steps.filter((one) => one.what !== what || !one.ok || (one.ms ?? QUICK) >= QUICK);
    const failed = ok === false ? this.#steps.filter((one) => one.what === what && one.ok === false) : [];
    if (failed.length >= OF_ONE_KIND) this.#steps.splice(this.#steps.indexOf(failed[1]), 1);
    this.#steps.push({ at: this.#now(), what, ...ms !== void 0 && { ms: Math.round(ms) }, ...ok !== void 0 && { ok } });
    if (this.#steps.length > MOST_STEPS) this.#steps.shift();
  }
  /** @returns {Step[]} */
  list() {
    return [...this.#steps];
  }
};

// src/view/reports.ts
var SLOW2 = 3e3;
var DRAWN_WITHIN = 2e3;
var ONCE_IN = 1e4;
var [AGAIN2, MOST_KEPT] = [3e4, 30];
var [MOST_TEXT, MOST_STACK] = [4e3, 12e3];
var MEANS_NOTHING = /^ResizeObserver loop/;
function saidBy(error) {
  if (error === null || error === void 0) return "";
  const { name, message } = error;
  return typeof message === "string" ? `${name}: ${message}` : String(error);
}
function createReports(orca, clock) {
  const steps = new Steps2(clock.now);
  const lately = /* @__PURE__ */ new Map();
  let kept3 = [];
  let isGoing = false;
  const send = async () => {
    if (isGoing) return;
    isGoing = true;
    try {
      for (let next = kept3[0]; next; next = kept3[0]) {
        await orca.plugin.request("reports.note", next);
        kept3 = kept3.filter((one) => one !== next);
      }
    } catch (error) {
      if (error.code === "unknown_method") kept3 = [];
      else clock.later(AGAIN2, () => void send());
    } finally {
      isGoing = false;
    }
  };
  const keep = (noted) => {
    kept3 = [...kept3, noted].slice(-MOST_KEPT);
    void send();
  };
  const note2 = (code, error, { level = "error", text = "", ms } = {}) => {
    try {
      const said = [text, saidBy(error)].filter(Boolean).join("：").slice(0, MOST_TEXT);
      const key = `${code} ${said}`;
      const before = lately.get(key);
      if (before) return void before.more++;
      const stack = error?.stack;
      const noted = { code, level, text: said, at: clock.now(), ...typeof stack === "string" && { stack: stack.slice(0, MOST_STACK) }, ...ms !== void 0 && { ms: Math.round(ms) } };
      const once = { more: 0 };
      lately.set(key, once);
      clock.later(ONCE_IN, () => {
        lately.delete(key);
        if (once.more > 0) keep({ ...noted, at: clock.now(), times: once.more });
      });
      keep(level === "error" ? { ...noted, trail: steps.list() } : noted);
    } catch {
    }
  };
  return {
    note: note2,
    step: (what, ms, ok) => steps.add(what, ms, ok),
    asked(name, ms, ok) {
      steps.add(`panel.ask ${name}`, ms, ok);
      if (ms > SLOW2) note2("panel.slow", null, { level: "warn", text: `${name} ${ok ? "答得慢" : "等了很久，没有成"}`, ms });
    },
    listen(window) {
      const failed = (event) => {
        const { error, message = "", filename = "", lineno = 0, colno = 0 } = event;
        if (MEANS_NOTHING.test(message)) return;
        note2("panel.uncaught", error ?? Object.assign(new Error(message), { stack: `Error
    at ${filename}:${lineno}:${colno}` }));
      };
      const refused = (event) => note2("panel.uncaught", event.reason, { text: "没有人接的 Promise" });
      window.addEventListener("error", failed);
      window.addEventListener("unhandledrejection", refused);
      return () => {
        window.removeEventListener("error", failed);
        window.removeEventListener("unhandledrejection", refused);
      };
    }
  };
}
var placesIn = ({ page: page2, halves, tab, inSettings, open, beside: beside2, dialog }) => ({
  "panel.page": [page2, page2 === "sessions" ? tab : page2 === "todo" ? "" : halves[page2]].filter(Boolean).join(" "),
  "panel.settings": inSettings ? "open" : "closed",
  "panel.session": open ? "open" : "closed",
  "panel.beside": beside2.at(-1)?.kind ?? "closed",
  "panel.dialog": dialog?.kind ?? "closed"
});
function followPlaces(store, reports) {
  let before = placesIn(store.get());
  reports.step(`panel.page ${before["panel.page"]}`);
  return store.watch(() => {
    const now = placesIn(store.get());
    for (const [name, value] of Object.entries(now)) if (value !== before[name]) reports.step(`${name} ${value}`);
    before = now;
  });
}

// src/view/dialogs/disconnect.ts
function DisconnectDialog({ app: { state, acts }, place: place2 }) {
  const computer = state.computers.value?.find((one) => one.place === place2);
  const hostId = computer?.hostId ?? null;
  const [shared, setShared] = G(unread2());
  const [tries, setTries] = G(0);
  K(() => {
    if (!hostId) return void 0;
    let isLate = false;
    setShared({ value: null, reading: true, failure: null });
    void acts.settings.countShared(hostId).then((answer) => {
      if (!isLate) setShared({ value: answer.ok ? answer.value : null, reading: false, failure: answer.ok ? null : answer });
    });
    return () => {
      isLate = true;
    };
  }, [hostId, tries]);
  if (!computer || !hostId) return fe`<${Dialog} title="断开" onClose=${acts.closeDialog}><div class="note plain">这台电脑已经断开了。</div><//>`;
  const disconnect = () => {
    acts.closeDialog();
    void acts.settings.disconnect(computer);
  };
  return fe`
    <${Dialog} title=${`断开：${computer.name}`} onClose=${acts.closeDialog}
      foot=${fe`
        <button class="btn" onClick=${acts.closeDialog}>取消</button>
        <button class="btn pri danger" disabled=${shared.reading} onClick=${disconnect}>断开</button>`}>
      <${Reading} read=${shared} what="那里共享了几个会话" retry=${() => setTries(tries + 1)}>${(count) => fe`<div>${stopsThere(count)}</div>`}<//>
      <div class="small muted mt8">断开以后，“我的”里看不到那里的会话，它的系统账号可以给别的同事连接。${hasOwnOrca(computer) ? "那台电脑上的 Orca 再打开时，会自己连回来。" : "还要用的话，再点“连接”。"}</div>
    <//>`;
}

// src/view/logic/before-sharing.ts
var IN_ORCA2 = "以后打开的，在 Orca 的“设置 → 智能体”里看“权限”：“完全访问”（旧一点的 Orca 叫“Yolo”）从不先问你，Orca 默认是这样；“替我批准”和“各智能体自己的设置”多半也不问";
function toldBefore(agent, { access, colleagues, stillWrite = [] }, asking) {
  const isTeam = access.visibility === "team";
  const writers = isTeam ? access.role === "edit" ? "谁" : named(stillWrite.map(({ name }) => name)) : access.visibility === "people" ? named(colleagues.filter(({ role }) => role === "edit").map(({ name }) => name)) : "";
  return {
    seen: isTeam ? "大家看到的是原样的整段对话，里面出现过的密码也看得到。以后说的、以后加入团队的人也一样。" : "他们看到的是原样的整段对话，里面出现过的密码也看得到。以后说的也一样。",
    acts: writers && `${writers}说一句，你的 ${agent.name} 就在你的电脑上动手，用你的额度；${asking === void 0 ? "正在看它会不会先问你……" : asksWords(asking, "你")}`,
    more: writers ? [
      ...isModeKnown(asking) ? [`问不问你，看的是最近一次有人在这个会话里说话时的设置。要换，${asking?.inChat ? "在它的聊天里，到输入框那里选权限" : "在它的终端里按 Shift+Tab"}；换了以后，要等下一句话这里才看得出来。`] : [],
      `${IN_ORCA2}。要它先问你，选“请求批准”，再重新打开这个会话。`
    ] : []
  };
}

// src/view/logic/code-words.ts
function notPushedWords({ changed, unpushed, pushed }) {
  if (pushed !== "before" && pushed !== "never") return "";
  const lacking = [changed ? `${changed} 个文件没提交` : "", unpushed ? `${unpushed} 个提交没推送` : ""].filter(Boolean);
  return lacking.length > 0 ? `你电脑上有 ${lacking.join("、")}，接管的人拿不到。要他接着改代码，先推上去。` : "";
}

// src/view/shell/switch.ts
var WAITS = "有等你的";
function Switch({ label, halves, value, pick, small = false, disabled = false }) {
  return fe`
    <div class=${`seg ${small ? "sm" : ""}`} role="radiogroup" aria-label=${label}>
      ${halves.map(({ id, name, hasDot, count = 0 }) => fe`
        <button key=${id} role="radio" aria-checked=${value === id} class=${value === id ? "on" : ""} disabled=${disabled} onClick=${() => pick(id)}>${name}${count > 0 && fe`<span class="n" aria-label=${`，${count} 个等你`}>${count}</span>`}${hasDot && fe`<i class="unseen in" role="img" aria-label=${WAITS} title=${WAITS}></i>`}</button>`)}
    </div>`;
}

// src/view/dialogs/share.ts
function ShareDialog({ app, rec, isStopping = false }) {
  const { acts } = app;
  const session = rec?.own ? rec : null;
  const [key, id] = [session?.key ?? null, session?.id ?? null];
  const [read, setRead] = G(unread2());
  const [tries, setTries] = G(0);
  K(() => {
    if (!key || !id) return void 0;
    let isLate = false;
    setRead({ value: null, reading: true, failure: null });
    void acts.readAccess(key).then((failure) => {
      if (!isLate) setRead({ value: failure ? null : id, reading: false, failure });
    });
    return () => {
      isLate = true;
    };
  }, [key, id, tries]);
  if (!session) return fe`<${Dialog} title="共享" onClose=${acts.closeDialog}><div class="note plain">这个会话现在不在这台电脑的列表里。回到“我的”再点一次。</div><//>`;
  const target = targetOf(session);
  const isKnown = target.access.visibility !== "people" || session.grants !== void 0;
  if (id && read.value !== id && !isKnown) {
    return fe`
      <${Dialog} isDrawer title=${formShown(opened(target), target, [], "", void 0).title} sub=${rec.title} onClose=${acts.closeDialog}>
        ${read.failure ? fe`<${NotRead} what="共享设置" failure=${read.failure} retry=${() => setTries(tries + 1)} />` : fe`<div class="muted small" role="status">正在读取……</div>`}
      <//>`;
  }
  return fe`<${Form2} key=${`${session.key} ${id}`} app=${app} rec=${session} isStopping=${isStopping} />`;
}
function Form2({ app, rec, isStopping }) {
  const { state, acts } = app;
  const target = targetOf(rec);
  const roles = rolesFor(rec.agent);
  const roleNames = Object.entries(roles);
  const [form, setForm] = G(() => {
    const first2 = opened(target, sharingOf(state.jobs, target));
    return isStopping ? askedToStop(first2) : first2;
  });
  const [busy, setBusy] = G("");
  const [trouble, setTrouble] = G(null);
  const [changedElsewhere, setChangedElsewhere] = G([]);
  const [asking, setAsking] = G(void 0);
  const [notPushed, setNotPushed] = G("");
  const isOpen3 = Q(true);
  K(() => {
    void acts.readAsking(rec.own).then((said) => isOpen3.current && setAsking(said));
    if (target.access.visibility === "private") void acts.readCode(rec.own).then((said) => isOpen3.current && setNotPushed(said ? notPushedWords(said) : ""));
    return () => {
      isOpen3.current = false;
    };
  }, []);
  const shown3 = formShown(form, target, state.people, state.status.value?.me?.id ?? "", sharingOf(state.jobs, target), busy === "saving");
  const stopping = stoppingShown(form, target);
  const isLocked = busy !== "" || shown3.uploading !== "";
  const before = Q(form.edits);
  const isFilled2 = form.edits !== before.current && !isLocked;
  const { visibility, role, isRead } = shown3.access;
  const chosen = visibility === "people" ? shown3.colleagues.filter((one) => one.role) : [];
  const told = toldBefore(rec.agent, shown3, asking);
  const change = (edits) => {
    setForm(edited(form, edits));
    setChangedElsewhere([]);
    setTrouble(null);
  };
  const save = async () => {
    setBusy("saving");
    setTrouble(null);
    const sent = await acts.share(rec.key, form);
    if (!isOpen3.current) return;
    setBusy("");
    if (sent && "failure" in sent) return setTrouble({ what: "保存", failure: sent.failure });
    if (sent) setForm((now) => ({ ...now, seen: sent.form.seen }));
    setChangedElsewhere(sent?.changedElsewhere ?? []);
  };
  const stop = async () => {
    setBusy("stopping");
    setTrouble(null);
    const failure = await acts.stopSharing(rec.key);
    if (!isOpen3.current) return;
    setBusy("");
    if (!failure) return;
    setTrouble({ what: stopping?.name ?? STOP_SHARING, failure });
    if (stopping?.name === FORGET) setForm(keptShared);
  };
  const troubleNote = trouble && fe`
    <div class="note danger mt12" role="alert">${trouble.failure.kind === "unsure" ? `不确定${trouble.what}了没有` : `没有${trouble.what}`}：${trouble.failure.text}</div>`;
  if (stopping) {
    return fe`
      <${Dialog} key="stopping" title=${stopping.name} sub=${rec.title} onClose=${acts.closeDialog} filled=${isFilled2}
        foot=${fe`
          <button class="btn" data-first disabled=${busy !== ""} onClick=${() => setForm(keptShared(form))}>返回</button>
          <button class="btn pri danger" disabled=${isLocked} onClick=${stop}>${busy !== "stopping" ? stopping.name : stopping.name === FORGET ? "正在删…" : "正在停止…"}</button>`}>
        <div>${stopping.text}</div>
        <div class="note plain mt8">${stopping.stays}</div>
        ${shown3.uploading && fe`<div class="small muted mt8" role="status">${shown3.uploading}</div>`}
        ${troubleNote}
      <//>`;
  }
  return fe`
    <${Dialog} key="sharing" isDrawer title=${shown3.title} sub=${rec.title} onClose=${acts.closeDialog} filled=${isFilled2}
      foot=${fe`
        <span class="first grow small muted">${shown3.why}</span>
        <${Leave} isGoingOn=${isLocked} onClose=${acts.closeDialog} />
        <button class="btn pri" disabled=${shown3.button.disabled} title=${shown3.why} onClick=${save}>${shown3.button.text}</button>`}>
      ${shown3.uploading && fe`<div class="mt8"><${Going}>${shown3.uploading}<//></div>`}
      <${Section} title="给谁看" about=${told.seen}>
        <div role="radiogroup" aria-label="给谁看">
          <${Choice} on=${visibility === "team"} title="全团队" about="在“会话 → 团队”里看得到，也搜得到" disabled=${isLocked} onPick=${() => change({ visibility: "team" })} />
          <${Choice} on=${visibility === "people"} title="只给这几个人" about=${shown3.colleagues.length === 0 ? "团队里还没有别的同事" : void 0} disabled=${isLocked || shown3.colleagues.length === 0} onPick=${() => change({ visibility: "people" })} />
        </div>
        ${visibility === "people" && fe`
          <div class="share-people" role="group" aria-label="哪几个人">
            ${shown3.colleagues.map(({ id, name, role: role2 }) => fe`
              <button key=${id} class=${`share-one ${role2 ? "on" : ""}`} role="checkbox" aria-checked=${role2 !== null} disabled=${isLocked} onClick=${() => change({ grants: { [id]: role2 ? null : "view" } })}>
                <span class="r sq"></span><${Avatar} id=${id} name=${name} size=${20} /><span class="cut" title=${name}>${name}</span></button>`)}
          </div>`}
      <//>
      ${(visibility === "team" || chosen.length > 0) && fe`
        <${Section} title="他们能做什么">
          ${visibility === "team" ? fe`<div role="radiogroup" aria-label="他们能做什么">${roleNames.map(([value, { label, about }]) => fe`<${Choice} key=${value} on=${role === value} title=${label} about=${about} disabled=${isLocked} onPick=${() => change({ role: value })} />`)}</div>` : fe`
              ${chosen.map(({ id, name, role: role2 }) => fe`
                <div key=${id} class="row gap6"><${Avatar} id=${id} name=${name} size=${20} /><span class="grow cut" title=${name}>${name}</span>
                  <${Switch} small label=${`${name} 能做什么`} halves=${roleNames.map(([value, { short: short2 }]) => ({ id: value, name: short2 }))} value=${role2} disabled=${isLocked} pick=${(value) => change({ grants: { [id]: value } })} /></div>`)}
              ${roleNames.map(([value, { label, about }]) => fe`<div key=${value} class="small muted">${label}：${about}</div>`)}`}
          ${shown3.stillWrite.map(({ id, name }) => fe`
            <div key=${id} class="row gap6"><${Avatar} id=${id} name=${name} size=${20} /><span class="grow small" title=${name}>${name} 单独准过，还能往里发话</span>
              <button class="btn sm" disabled=${isLocked} aria-label=${`不让 ${name} 再往里发话`} onClick=${() => change({ grants: { [id]: "view" } })}>收回</button></div>`)}
          ${told.acts && fe`<${Hint} tone="warn">${told.acts}<${More3} lines=${told.more} /><//>`}
        <//>`}
      ${notPushed && fe`<${Section} title="代码不会一起过去" about=${notPushed} />`}
      ${visibility === "team" && acts.pagesNow().map((page2) => page2.onSharing(app, { rec, isRead, isLocked, setRead: (isRead2) => change({ isRead: isRead2 }) }))}
      ${shown3.canStop && fe`<${Section} title=${STOP_SHARING} about="同事马上就看不到了；已经接管走的，收不回来。"><div><button class="btn sm danger" disabled=${isLocked} onClick=${() => setForm(askedToStop(form))}>${STOP_SHARING}</button></div><//>`}
      ${shown3.canForget && fe`<${Section} title=${FORGET} about="服务器上存着一份，内容只有你能看。"><div><button class="btn sm danger" disabled=${isLocked} onClick=${() => setForm(askedToStop(form))}>${FORGET}</button></div><//>`}
      ${changedElsewhere.length > 0 && fe`
        <div class="note warn mt8" role="alert">
          ${changedElsewhere.map((line) => fe`<div key=${line}>${line}</div>`)}
          <div class="mt4">看过了就再点一次“${shown3.button.text}”，按你这里选的来。</div>
        </div>`}
      ${shown3.problem && fe`<div class="note danger mt8" role="alert">${shown3.problem}</div>`}
      ${troubleNote}
    <//>`;
}
function More3({ lines }) {
  const [isOpen3, setOpen] = G(false);
  return fe`
    <button class="fold" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${isOpen3 ? "▾" : "▸"} 再说细一点</button>
    ${isOpen3 && lines.map((line) => fe`<div key=${line} class="mt4">${line}</div>`)}`;
}

// src/view/parts/agent-picker.ts
function AgentPicker(props) {
  const { label, chosen, setup, fixed } = props;
  const [isOpen3, setOpen] = G(false);
  const line = Q(null);
  const words = fixed ? [] : setupWords(setup);
  const close = () => {
    setOpen(false);
    line.current?.focus();
  };
  return fe`
    <div class="lbl">${label}</div>
    <button class="input wide picks" ref=${line} aria-haspopup="dialog" aria-expanded=${isOpen3} aria-label=${`${label}：${[chosen.name, ...words].join("，")}`} title=${[chosen.name, ...words].join(" · ")} onClick=${() => isOpen3 ? close() : setOpen(true)}>
      <span class="am"><${AgentMark} agent=${chosen} /></span>
      <span class="grow cut">${chosen.name}${words.map((one) => fe`<span class="muted"> · ${one}</span>`)}</span>
      <span class="muted" aria-hidden="true">${isOpen3 ? "▴" : "▾"}</span>
    </button>
    ${isOpen3 && fe`<${Choices} ...${props} close=${close} />`}`;
}
function Choices({ agents, chosen, setup, setupOf, modelsOf, read, pick, fixed, close }) {
  const [shown3, show] = G(chosen.kind);
  const [query, setQuery] = G("");
  const box = Q(null);
  K(() => {
    box.current?.querySelector("input")?.focus();
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  K(() => {
    if (!fixed) void Promise.resolve().then(() => read(shown3));
  }, [shown3, fixed]);
  K(() => {
    if (query && !fixed) void Promise.resolve().then(() => agents.forEach(({ kind }) => read(kind)));
  }, [Boolean(query), fixed]);
  const knownOf = (agent) => fixed ? [] : modelsOf(agent)?.value ?? null;
  const matches3 = query.trim() ? found(query, agents, knownOf) : null;
  const now = shown3 === chosen.kind ? setup : setupOf(shown3);
  const model = knownOf(shown3)?.find(({ id }) => id === now.model?.id);
  const take = (agent, one, isLast) => {
    const kept3 = setupOf(agent);
    pick(agent, one ? { model: { id: one.id, name: one.name }, ...kept3.effort && one.efforts?.some(({ id }) => id === kept3.effort.id) && { effort: kept3.effort } } : {});
    show(agent);
    setQuery("");
    if (isLast) close();
  };
  const onKey = (event) => {
    const target = event.target;
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      return close();
    }
    const optionsOf = (list2) => [...list2.querySelectorAll("[role=option]")];
    const lists = [...box.current.querySelectorAll("[role=listbox]")].filter((list2) => optionsOf(list2).length > 0);
    const enter = (list2) => (list2 && (optionsOf(list2).find((one) => one.getAttribute("aria-selected") === "true") ?? optionsOf(list2)[0]))?.focus();
    const list = target.closest("[role=listbox]");
    const goTo = (to) => {
      event.preventDefault();
      to();
    };
    if (!list) {
      if (event.key === "ArrowDown") goTo(() => enter(lists.find((one) => one.classList.contains("models")) ?? lists[0]));
      if (event.key === "Enter" && matches3?.[0]) goTo(() => take(matches3[0].agent.kind, matches3[0].model, true));
      return;
    }
    const [options, at] = [optionsOf(list), optionsOf(list).indexOf(target)];
    if (event.key === "ArrowUp" && at === 0) return goTo(() => box.current.querySelector("input").focus());
    const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[event.key];
    if (step !== void 0) return goTo(() => options[Math.min(step, options.length - 1)]?.focus());
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") goTo(() => enter(lists[lists.indexOf(list) + (event.key === "ArrowRight" ? 1 : -1)]));
  };
  return fe`
    <div class="picker" role="dialog" aria-label="选 AI 工具和模型" ref=${box} onKeyDown=${onKey}>
      <input class="input wide" type="search" aria-label="搜索所有智能体和模型" placeholder="搜索所有智能体和模型…" value=${query} onInput=${(event) => setQuery(event.target.value)} />
      ${matches3 ? fe`
        <div class="models" role="listbox" aria-label="找到的">
          ${matches3.map(({ agent, model: one }, nth) => fe`
            <${Option} key=${`${agent.kind} ${one?.id ?? ""}`} on=${agent.kind === chosen.kind && one?.id === setup.model?.id} isFirst=${nth === 0} onPick=${() => take(agent.kind, one, true)}>
              <span class="am"><${AgentMark} agent=${agent} /></span><span class="grow cut">${agent.name}${one && fe`<span class="muted"> · ${one.name}</span>`}</span>
            <//>`)}
          ${matches3.length === 0 && fe`<div class="tiny muted" role="status">没有叫这个名字的智能体或模型</div>`}
        </div>` : fe`
        <div class="cols">
          ${agents.length > 1 && fe`<div class="rail" role="listbox" aria-label="AI 工具">
            ${agents.map((agent) => fe`
              <button key=${agent.kind} class=${`mark ${agent.kind === shown3 ? "on" : ""}`} role="option" aria-selected=${agent.kind === shown3} aria-label=${`${agent.name}${agent.isOwn ? "（原来用的）" : ""}`} title=${`${agent.name}${agent.isOwn ? "（原来用的）" : ""}`} tabindex=${agent.kind === shown3 ? 0 : -1}
                onClick=${() => {
    show(agent.kind);
    pick(agent.kind, setupOf(agent.kind));
  }}><span class="am"><${AgentMark} agent=${agent} /></span></button>`)}
          </div>`}
          <${Models} name=${agents.find(({ kind }) => kind === shown3)?.name ?? ""} now=${now} list=${fixed ? void 0 : modelsOf(shown3)} fixed=${fixed} read=${() => read(shown3)}
            take=${(one) => take(shown3, one, !one || one.efforts.length === 0)} />
          ${model && model.efforts.length > 0 && fe`
            <div class="levels" role="listbox" aria-label="推理强度">
              <div class="tiny muted" aria-hidden="true">推理强度</div>
              ${[null, ...model.efforts].map((level) => fe`
                <${Option} key=${level?.id ?? ""} on=${(level?.id ?? null) === (now.effort?.id ?? null)} onPick=${() => {
    pick(shown3, { model: { id: model.id, name: model.name }, ...level && { effort: level } });
    close();
  }}>${level?.name ?? BY_ITSELF}<//>`)}
            </div>`}
        </div>`}
    </div>`;
}
function Models({ name, now, list, fixed, read, take }) {
  const models = list?.value ?? [];
  const own = models.find(({ isDefault }) => isDefault);
  const before = !list?.value && !fixed ? now.model : void 0;
  return fe`
    <div class="models" role="listbox" aria-label=${`${name} 的模型`}>
      <div class="tiny muted" aria-hidden="true">${name}</div>
      <${Option} on=${!now.model || Boolean(fixed)} isFirst onPick=${() => take(null)}>${BY_ITSELF}${own && fe`<span class="muted"> · 现在是 ${own.name}</span>`}<//>
      ${before && fe`<${Option} on onPick=${() => {
  }}>${before.name}<//>`}
      ${models.map((one) => fe`<${Option} key=${one.id} on=${one.id === now.model?.id} title=${one.id} onPick=${() => take(one)}>${one.name}<//>`)}
      ${fixed ? fe`<div class="tiny muted">${fixed}</div>` : list?.failure ? fe`<div class="tiny muted" role="status">没问到有哪些模型：${list.failure.text}。<button class="link" onClick=${read}>再问一次</button></div>` : !list?.value ? fe`<div class="tiny muted" role="status">正在问有哪些模型……</div>` : models.length === 0 && fe`<div class="tiny muted">只能用它默认的模型</div>`}
    </div>`;
}
function Option({ on, isFirst = false, title, onPick, children }) {
  return fe`<button class=${`one ${on ? "on" : ""}`} role="option" aria-selected=${on} tabindex=${on || isFirst ? 0 : -1} title=${title} onClick=${onPick}><span class="grow cut row gap6">${children}</span>${on && fe`<span aria-hidden="true">✓</span>`}</button>`;
}

// src/view/parts/copy-prompt.ts
function CopyPrompt({ prompt, look = "", name = "复制提示" }) {
  const [isCopied, setCopied] = G(null);
  return fe`
    <button class=${look} onClick=${() => setCopied(copy(prompt))}>${name}</button>
    ${isCopied !== null && fe` <span class="tiny" role="status">${isCopied ? "已复制" : "没有复制上。选中下面这段，自己复制"}</span>`}
    ${isCopied === false && fe`<pre class="code whole" style="color:var(--p-fg)">${prompt}</pre>`}`;
}

// src/view/parts/further.ts
function Further2({ words = "", startsOpen = false, children }) {
  const [isOpen3, setOpen] = G(startsOpen);
  return fe`
    <button class="fold mt8" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}><span class="tri" aria-hidden="true">${isOpen3 ? "▾" : "▸"}</span><span>更多${words && !isOpen3 && `：${words}`}</span></button>
    ${isOpen3 && children}`;
}

// src/view/parts/linked.ts
var COMPUTERS = "设置和成员 → 我的电脑";
function Linked({ app: { acts }, text }) {
  const go = () => {
    if (areListsHidden()) acts.closeSession();
    acts.closeDialog();
    acts.showComputers();
  };
  const way = fe`<button class="link inline" onClick=${go}>${SETTINGS} → 我的电脑</button>`;
  return text.split(COMPUTERS).flatMap((words, nth) => nth === 0 ? [words] : [way, words]);
}

// src/view/dialogs/take-over.ts
function TakeOverDialog({ app, rec }) {
  const id = rec && readAs(rec);
  if (!id) {
    return fe`<${Dialog} title=${TAKE_OVER} onClose=${app.acts.closeDialog}><div class="note plain">这个会话现在不在服务器上，可能已经停止共享。回到列表再看一眼。</div><//>`;
  }
  return fe`<${Form3} key=${rec.key} app=${app} session=${{ ...rec, id }} />`;
}
function Form3({ app, session }) {
  const { state, acts } = app;
  const [first2] = G(opened2);
  const [form, setForm] = G(first2);
  const isConnected = Boolean(state.status.value?.connects);
  const connecting = goingOn(state.jobs, "connect", "local");
  const job = takingOverOf(state.jobs, session);
  const { value: choices, failure } = state.workspaces;
  const place2 = workspaceIn(form, session, { choices: choices ?? [], job });
  const placeId2 = place2?.ready ? place2.id : null;
  const agents = state.agents.workspaceId === placeId2 ? state.agents : null;
  const modelsOf = (agent) => placeId2 ? state.models[`${agent} ${placeId2}`] : void 0;
  const known = { choices: choices ?? [], agents: agents?.value ?? null, agentsFailure: agents?.failure?.text, connected: isConnected, job, last: state.lastCopy, modelsOf: (agent) => modelsOf(agent)?.value ?? null, leftBehind: state.leftBehind[session.id] };
  const shown3 = takeOverShown(form, session, known);
  const recheck = () => void acts.readWorkspaces(session.project);
  const change = (what) => setForm({ ...form, ...what });
  const isFirst = Q(true);
  K(() => {
    const anew = isFirst.current;
    isFirst.current = false;
    void Promise.resolve().then(() => acts.readWorkspaces(session.project, anew));
  }, [isConnected, Boolean(connecting)]);
  K(() => {
    void Promise.resolve().then(() => acts.readLeftBehind(session.id));
  }, []);
  K(() => {
    if (placeId2) void Promise.resolve().then(() => acts.readAgents(placeId2));
  }, [placeId2]);
  const thisComputer = state.computers.value?.find(({ place: place3 }) => place3 === "local")?.name ?? "这台电脑";
  const go = shown3.connect ? fe`<button class="btn pri" disabled=${Boolean(connecting)} onClick=${() => acts.begin({ kind: "connect", title: thisComputer, place: "local" })}>${connecting ? doingWords(connecting) : "连接这台电脑"}</button>` : fe`<button class="btn pri" title=${shown3.button.text} disabled=${shown3.button.disabled || !choices} onClick=${() => {
    const work = toTakeOver(form, session, known);
    if (!work) return;
    acts.keepLastCopy(lastCopyOf(form, session, known));
    void acts.begin(work);
  }}>${shown3.button.text}</button>`;
  return fe`
    <${Dialog} title=${shown3.title} onClose=${acts.closeDialog} filled=${form !== first2 && isFilled(form) && job?.state !== "running"}
      foot=${fe`${shown3.way && fe`<${InWhat} way=${shown3.way} pick=${(way) => change({ way })} />`}<${Leave} isGoingOn=${job?.state === "running"} onClose=${acts.closeDialog} />${go}`}>
      <div class="small muted">${shown3.about}</div>
      ${!choices ? failure ? fe`<${NotRead} what="能用的工作区" failure=${failure} reading=${state.workspaces.reading} retry=${recheck} />` : fe`<div class="muted small mt8" role="status">正在读取……</div>` : fe`<${Where} app=${app} shown=${shown3} isReading=${state.workspaces.reading} isGuessed=${form.workspaceId === first2.workspaceId && job?.state !== "failed"} notUpToDate=${failure?.text} recheck=${recheck} pick=${(workspaceId) => change({ workspaceId })} />`}
      ${shown3.agents && fe`<${WithWhom} agents=${shown3.agents} recheck=${() => placeId2 && acts.readAgents(placeId2)} isAsking=${Boolean(agents?.reading)}
        setupOf=${(agent) => setupIn(form, agent, known)} modelsOf=${modelsOf} read=${(agent) => placeId2 && acts.readModels(placeId2, agent)}
        pick=${(agent) => change({ agent })} setUp=${(agent, setup) => change({ agent, setups: { ...form.setups, [agent]: setup } })} />`}
      ${shown3.way?.note && fe`<div class="tiny muted mt4">${shown3.way.note}</div>`}
      ${shown3.brings && fe`<div class="small muted mt8">${shown3.brings}</div>`}
      ${shown3.lacks && fe`<div class="small mt4">${shown3.lacks}</div>`}
      ${shown3.problem && fe`<div class="note danger mt8" role="alert"><div><${Linked} app=${app} text=${shown3.problem} /></div>${shown3.prompt && fe`<div class="mt4"><${CopyPrompt} prompt=${shown3.prompt} look="btn sm" /></div>`}</div>`}
    <//>`;
}
function Where({ app, shown: shown3, isReading, isGuessed, notUpToDate, recheck, pick }) {
  const [isChoosing, setChoosing] = G(false);
  if (shown3.connect) return fe`<div class="note plain mt12">${shown3.connect}</div>`;
  if (shown3.nothing) return fe`<div class="note warn mt12"><div><${Linked} app=${app} text=${shown3.nothing} /></div><div class="mt4"><${Again3} isAsking=${isReading} onPress=${recheck} /></div></div>`;
  const { options, chosen } = shown3.places;
  const guess = isGuessed && !isChoosing && options.length > 1 ? options.find(({ id }) => id === chosen) : void 0;
  return fe`
    ${guess ? fe`<div class="lbl">放到</div><div class="card small row gap6"><span class="grow anywhere">${guess.label}</span><button class="link" onClick=${() => setChoosing(true)}>换一个</button></div>` : fe`<${OneOf} label="放到哪个工作区" options=${options} chosen=${chosen} placeholder=${shown3.placeholder} pick=${pick} />`}
    ${notUpToDate && fe`<div class="tiny muted mt4" role="status">没读到现在有哪些工作区：${notUpToDate}</div>`}
    ${shown3.advice && fe`<div class="small muted mt8">${shown3.advice}</div>`}
    ${shown3.recheck && fe`<div class="small mt4"><${Again3} isAsking=${isReading} onPress=${recheck} /></div>`}
    ${shown3.notes.map((note2) => fe`<div key=${note2} class="note warn mt8">${note2}</div>`)}`;
}
function WithWhom({ agents: { options, chosen, setup, fixed, isReading, note: note2 }, isAsking: isAsking2, recheck, setupOf, modelsOf, read, pick, setUp }) {
  return fe`
    ${chosen ? fe`
      <${OneOf} label="用哪个 AI 工具" options=${options.map(({ kind, name, isOwn }) => ({ id: kind, label: `${name}${isOwn ? "（原来用的）" : ""}` }))} chosen=${chosen.kind} pick=${pick} />
      <${Further2} words=${fixed ? "" : setupWords(setup).join(" · ")}>
        <${AgentPicker} key=${chosen.kind} label="模型" agents=${options.filter(({ kind }) => kind === chosen.kind)} chosen=${chosen} setup=${setup} fixed=${fixed} setupOf=${setupOf} modelsOf=${modelsOf} read=${read} pick=${setUp} />
      <//>` : fe`<div class="lbl">用哪个 AI 工具</div>`}
    ${isReading && fe`<div class="muted small" role="status">正在看那台电脑上装了哪些……</div>`}
    ${note2 && fe`<div class="note warn mt4"><div>${note2}</div><div class="mt4"><${Again3} isAsking=${isAsking2} onPress=${recheck} /></div></div>`}`;
}
var WAYS = [{ way: "chat", name: "聊天" }, { way: "terminal", name: "终端" }];
function InWhat({ way: { chosen, chat }, pick }) {
  const [isOpen3, setOpen] = G(false);
  const said = `开在${WAYS.find(({ way }) => way === chosen).name}里`;
  if (!chat) return fe`<span class="first tiny muted mid">${said}</span>`;
  if (!isOpen3) return fe`<button class="first link small mid" title="打开方式：点一下能改" onClick=${() => setOpen(true)}>${said} ▾</button>`;
  return fe`
    <div class="first row gap6" role="radiogroup" aria-label="打开方式">
      ${WAYS.map(({ way, name }) => fe`<button key=${way} class=${`chip ${way === chosen ? "on" : ""}`} role="radio" aria-checked=${way === chosen} onClick=${() => {
    pick(way);
    setOpen(false);
  }}>${name}</button>`)}
    </div>`;
}
function OneOf({ label, options, chosen, placeholder, pick }) {
  const usable = options.filter(({ disabled }) => !disabled);
  const only2 = usable.length === 1 && usable[0].id === chosen ? usable[0] : null;
  return fe`
    <div class="lbl">${label}</div>
    ${only2 ? fe`<div class="card small" style="overflow-wrap:anywhere">${only2.label}</div>` : fe`
      <select class="input wide" aria-label=${label} title=${options.find(({ id }) => id === chosen)?.label} value=${chosen ?? ""} onChange=${(event) => pick(event.target.value)}>
        ${!chosen && fe`<option value="" disabled>${placeholder}</option>`}
        ${options.map(({ id, label: words, disabled }) => fe`<option key=${id} value=${id} disabled=${disabled}>${words}</option>`)}
      </select>`}`;
}
var Again3 = ({ isAsking: isAsking2, onPress }) => fe`<button class="link" disabled=${isAsking2} onClick=${onPress}>${isAsking2 ? "正在读取……" : "重新检查"}</button>`;

// src/view/shell/missing-pages.ts
function missingIn(pages, { status }) {
  const { blocks, off = [] } = status.value ?? {};
  const missing2 = blocks ? pages.filter(({ block: block2 }) => !blocks.includes(block2)) : [];
  return { old: missing2.filter(({ block: block2 }) => !off.includes(block2)), off: missing2.filter(({ block: block2 }) => off.includes(block2)) };
}
var namesOf3 = (pages) => pages.map(({ name }) => name).join("、");
var isOld = (old) => `团队服务器是旧版，${namesOf3(old)}要等它更新才有。`;
var UPDATE = `cd orca-team-sessions && git pull
docker build -t team-sessions .
docker stop team-sessions && docker rm team-sessions`;
var turnOn = (off) => off.map(({ block: block2 }) => `docker exec team-sessions node server/switch.mjs on ${block2}`).join("\n");
function MissingPages({ app }) {
  const { state, acts } = app;
  const { old, off } = missingIn(acts.pages, state);
  const isAdmin2 = Boolean(state.status.value?.me?.isAdmin);
  return fe`
    ${old.length > 0 && fe`
      <div class="note plain mt8" role="note"><b>${isOld(old)}</b>${isAdmin2 ? fe`<${OnServer} name="怎么更新" words=${UPDATE} app=${app}>先备份一份服务器的数据。然后在服务器上，到放着 orca-team-sessions 的那个文件夹里运行这几条，最后再运行一次原来那条 docker run。数据在 team-sessions 这个卷里，不会丢。不用 Docker 的，拿到新代码以后重新启动它就行。服务器更新完，当天让大家把插件也更新到最新。<//>` : "请管理员更新。"}</div>`}
    ${off.length > 0 && !(isAdmin2 && canChange(state)) && fe`
      <div class="note plain mt8" role="note"><b>管理员关掉了${namesOf3(off)}。</b>${isAdmin2 && fe`<${OnServer} name="怎么打开" words=${turnOn(off)} app=${app}>在服务器上运行，马上就有，以前的都还在。<//>`}</div>`}`;
}
function OnServer({ app: { acts }, name, words, children }) {
  const [isOpen3, setOpen] = G(false);
  return fe`
    <button class="link" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}>${name}</button>
    ${isOpen3 && fe`
      <div class="mt4">${children}</div>
      <pre class="code whole mt4">${words}</pre>
      <div class="mt4"><button class="btn sm" onClick=${() => acts.copied(copy(words))}>复制命令</button></div>`}`;
}
function StillMissing({ app: { state, acts } }) {
  const { old } = missingIn(acts.pages, state);
  if (old.length === 0) return null;
  return fe`<div class="small muted mt8">${isOld(old)}${state.status.value?.me?.isAdmin ? fe`<button class="link" onClick=${acts.openSettings}>怎么更新</button>` : "请管理员更新。"}</div>`;
}

// src/view/first-steps/steps.ts
var MOST5 = 3;
var [HELPER, INSTALLING] = ["team-helper", "skills"];
var understands = (state) => state.pageStates.skills?.skills?.value?.team.some(({ name, here }) => name === HELPER && here !== "no") ?? false;
function firsts(app) {
  const { state, acts } = app;
  const status = state.status.value;
  const records = Object.values(state.records);
  const others = state.people.filter(({ id }) => id !== status.me.id);
  const newest = records.filter(({ mine, canOpen }) => !mine && canOpen).toSorted((one, other) => other.updatedAt - one.updatedAt)[0];
  const isHelped = understands(state);
  const isPast = status.connects && state.firsts !== "connecting";
  return [
    // That the helper is installed is no end: what can be said to it from now on comes in the place of that.
    ...acts.pagesNow().flatMap((page2) => page2.first(app) ?? []).filter(({ id }) => !(isHelped && id === INSTALLING)),
    ...isHelped ? [{
      id: "say",
      title: "你可以这样说：“今天有什么要我做的”",
      about: "点一下，替你跟 AI 说。以后在任何一个聊天里直接说也行。",
      name: "说",
      act: () => {
        void acts.handToSession({ about: "first today", title: "今天要做的", words: "今天有什么要我做的？", into: "new" }).then((isHanded) => {
          if (isHanded) acts.endFirsts();
        });
      },
      isDone: false
    }] : [],
    ...others.length === 0 && status.me.isAdmin ? [{ id: "invite", title: "请一位同事进来", about: "给你一个链接，发给他就行。", name: "邀请", act: acts.inviteColleague, isDone: false }] : [],
    ...newest ? [{
      id: "look",
      title: "看看同事在做什么",
      about: `${newest.owner} 共享的「${newest.title}」，点开就能跟着看。`,
      name: "去看",
      act: () => acts.openSession(newest.key),
      isDone: records.some(({ key, mine }) => !mine && state.seen[key] !== void 0)
    }] : [],
    isPast ? { id: "share", title: "把一个会话共享给同事", about: "在“我的”里点它的 ⋯，再点“共享”，选给谁看。", name: "去选一个", act: () => acts.showTab("mine"), isDone: records.some((rec) => rec.mine && isShared(rec)) } : {
      id: "connect",
      title: "连接这台电脑",
      about: "连上以后，才能共享自己的会话，或者把同事的接过来做。",
      name: "去连接",
      isDone: status.connects && !status.problem,
      act: () => {
        acts.firstConnects();
        acts.showComputers();
      }
    }
  ];
}
function firstSteps(app) {
  const all = firsts(app);
  return all.some(({ isDone }) => isDone) ? null : all.slice(0, MOST5);
}

// src/view/first-steps/card.ts
function FirstSteps({ app }) {
  const { state, acts } = app;
  const steps = state.firsts === "open" || state.firsts === "connecting" ? firstSteps(app) : [];
  const isDone = steps === null;
  K(() => {
    if (isDone) acts.endFirsts();
  }, [isDone]);
  if (!steps || steps.length === 0) return null;
  const [{ title, about, name, act }, ...rest] = steps;
  return fe`
    <section class="card mt8 firsts" aria-label="先做一件">
      <div class="row gap6"><span class="grow small muted">先做一件${rest.length > 0 && ` · 还有 ${rest.length} 件`}</span><button class="icon" title="不用了" aria-label="不用了" onClick=${acts.endFirsts}><${Cross} /></button></div>
      <div class="row gap6 wrap firsts-now"><div class="grow"><div class="strong">${title}</div><div class="small muted">${about}</div></div><button class="btn sm pri" onClick=${act}>${name}</button></div>
      ${rest.length > 0 && fe`<div class="firsts-rest">${rest.map((one) => fe`<button key=${one.id} class="link small" title=${one.about} onClick=${one.act}>${one.title}</button>`)}</div>`}
      <${StillMissing} app=${app} />
    </section>`;
}

// src/view/computers/name.ts
var canBeNamed = ({ state }, { hostId }) => hostId !== null && (state.status.value?.blocks?.includes(NAMES_BLOCK) ?? false);
var givenName = ({ name, ownName }) => ownName ? name.replace(/（这台）$/, "") : "";
var startNaming = ({ acts }, computer) => acts.nameComputer({ hostId: computer.hostId, name: givenName(computer) });
function ComputerName({ app, computer }) {
  const { state: { computersMore: { naming } }, acts } = app;
  const field = Q(null);
  const isNaming = naming !== null && naming.hostId === computer.hostId;
  K(() => {
    if (isNaming) field.current?.focus();
  }, [isNaming]);
  if (!isNaming) return fe`<span class="grow anywhere" title=${computer.ownName ? `它自己的名字：${computer.ownName}` : void 0}>${computer.name}</span>`;
  const onKey = (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") acts.saveName();
    if (event.key !== "Escape") return;
    event.stopPropagation();
    acts.nameComputer(null);
  };
  return fe`
    <span class="row gap6 grow">
      <input class="input grow" ref=${field} maxlength="40" aria-label="给这台电脑起个名字" placeholder=${`${computer.ownName ?? computer.name.replace(/（这台）$/, "")}，空着就用它`} value=${naming.name} onKeyDown=${onKey}
        onInput=${(event) => acts.nameComputer({ hostId: naming.hostId, name: event.target.value })} />
      <button class="btn sm pri" disabled=${naming.isSaving} onClick=${acts.saveName}>${naming.isSaving ? "正在保存…" : "保存"}</button>
      <button class="btn sm ghost" onClick=${() => acts.nameComputer(null)}>取消</button>
    </span>`;
}

// src/view/shelves/menus.ts
function onShelves({ state, acts }, { key, id, note: note2, shelf }) {
  const shelves = state.team.value?.shelves;
  if (!shelves || !id) return [];
  const own = shelves.find((one) => one.id === shelf);
  return [
    [{ label: "修改备注", act: () => acts.openShelfField({ kind: "note", key, words: note2 ?? "" }) }],
    [
      ...shelves.filter((one) => one !== own).map((one) => ({ label: `移至“${one.name}”`, act: () => acts.putInShelf(key, one.id) })),
      { label: "新建分组…", act: () => acts.openShelfField({ kind: "shelf", id: null, key, words: "" }) },
      ...own ? [{ label: `移出“${own.name}”`, act: () => acts.putInShelf(key, null) }] : []
    ]
  ];
}
function ofShelf({ state, acts }, id) {
  const shelves = state.team.value?.shelves ?? [];
  const at = shelves.findIndex((one) => one.id === id);
  if (at < 0) return null;
  const { name, by, canChange: canChange2 = true } = shelves[at];
  const unlessOthers = canChange2 ? {} : { why: `这个分组是 ${by} 建的，只有 ${by} 和管理员能改名、删除` };
  return {
    label: name,
    groups: [
      [
        { label: "重命名分组", act: () => acts.openShelfField({ kind: "shelf", id, words: name }), ...unlessOthers },
        ...at > 0 ? [{ label: "上移", act: () => void acts.moveShelf(id, -1) }] : [],
        ...at < shelves.length - 1 ? [{ label: "下移", act: () => void acts.moveShelf(id, 1) }] : []
      ],
      [{ label: "删除分组…", act: () => acts.openDialog({ kind: "removeShelf", id }), danger: true, ...unlessOthers }]
    ]
  };
}

// src/view/menus/entries.ts
function menuOf2(app, { about, selected, link }) {
  const shown3 = shownFor(app, about, selected !== "");
  if (!shown3) return null;
  const groups = [ofLink(app, link), selected ? ofSelected(app, about, selected) : [], ...shown3.groups].filter((one) => one.length > 0);
  return groups.length > 0 ? { ...shown3, groups } : null;
}
function shownFor(app, about, hasSelected) {
  if (about.kind === "session") return ofSession(app, about);
  if (about.kind === "member") return ofMember(app, about.id);
  if (about.kind === "computer") return ofComputer(app, about.place);
  if (about.kind === "shelf") return ofShelf(app, about.id);
  if (about.kind === "list") return ofList(app);
  if (about.kind === "page") return app.acts.pagesNow().find(({ id }) => id === about.page)?.menu(app, about.what) ?? null;
  if (about.kind === "panel") return { label: "团队会话", groups: [] };
  if (app.state.open === null) return null;
  return about.kind === "step" ? ofStep(about) : ofWords(app, about, hasSelected);
}
var group2 = (...entries) => entries.filter((entry) => Boolean(entry));
var offered2 = ({ name, act, going }, leadsOn = false) => ({ label: leadsOn ? `${name}…` : name, act, ...going && { why: going } });
function isThere2(state, key, where) {
  if (where === "page") return state.open === key;
  if (where === "mine") return listedOf(state).some(({ place: place2 }) => keysOn(state, place2).includes(key));
  const { value } = state.team;
  return [...value?.listed ?? [], ...value?.active ?? [], ...value?.shelved ?? []].includes(key);
}
function ofSession(app, { key, where }) {
  const { state } = app;
  const rec = state.records[key];
  if (!rec || !isThere2(state, key, where)) return null;
  const { id, own, mine, canOpen } = rec;
  const isOwn = mine && own !== null;
  const [words, copy2] = [mine ? null : talking(app, rec), offered2(takingOver(app, rec), true)];
  const show = showing(app, rec);
  const notOpened = show && whyNotOpened(rec);
  const shares = isOwn && sharing(app, rec);
  return {
    label: titleOf(rec),
    groups: [
      group2(
        show && { ...offered2(show), ...notOpened && { why: notOpened.why, saysWhy: true } },
        !show && whereElse(app, rec) !== "" && { label: "在 Orca 里打开", act: () => {
        }, why: whereElse(app, rec), saysWhy: true },
        words && offered2(words),
        canOpen ? copy2 : isOwn && !id && { ...copy2, why: "它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上接管，或者先共享" },
        shares && offered2(shares, true),
        shares && isShared(rec) && !shares.going && { label: `${STOP_SHARING}…`, act: () => app.acts.openDialog({ kind: "share", key, isStopping: true }), danger: true }
      ),
      ...where === "team" ? onShelves(app, rec) : [],
      // By the one that the server has for it a colleague finds it as well, and their agents; one that is not there has only what its agent calls it.
      group2((canOpen || !id) && { label: "复制对话 ID", copies: id ?? sessionIdOf(rec) })
    ]
  };
}
function ofMember(app, id) {
  const { state, acts } = app;
  const me = state.status.value?.me;
  const member = state.settings.members.value?.find((one) => one.id === id);
  if (!member) return null;
  const manage = (deed) => () => {
    acts.settings.manage(id, deed);
  };
  const isMe = member.id === me?.id;
  const deeds = me?.isAdmin ? deedsFor(member, { isMe, canDemote: canChange(state) }) : [];
  const entries = (isDanger) => deeds.filter(({ deed }) => deed === "remove" === isDanger).map(({ deed, title }) => ({ label: isAskedFirst(deed) ? `${title}…` : title, act: manage(deed), ...isDanger && { danger: true } }));
  return { label: member.name, groups: [entries(false), entries(true)] };
}
function ofComputer(app, place2) {
  const computer = app.state.computers.value?.find((one) => one.place === place2);
  if (!computer) return null;
  const { connect, disconnect, update } = offersFor(computer, app);
  return {
    label: computer.name,
    groups: [
      group2(connect && offered2(connect), update && offered2(update)),
      group2(canBeNamed(app, computer) && app.state.inSettings && { label: "改名", act: () => startNaming(app, computer) }, { label: "复制电脑名", copies: computer.name }),
      group2(disconnect && { ...offered2(disconnect, true), danger: true })
    ]
  };
}
function ofList(app) {
  const { tab, narrowing } = app.state;
  if (pageIn(app.state) !== "sessions") return { label: "列表", groups: [group2({ label: "刷新", act: () => void app.acts.refresh() })] };
  const isNarrowed = tab === "team" && Object.keys(narrowing).length > 0;
  return { label: "列表", groups: [group2({ label: "刷新", act: () => void app.acts.refresh() }, isNarrowed && offered2(clearing(app)))] };
}
var ofLink = ({ acts }, link) => link ? [{ label: "打开链接", act: () => void acts.openLink(link) }, { label: "复制链接", copies: link }] : [];
function ofWords(app, { text, isCut = false, code }, hasSelected) {
  const words = text === "" ? [] : group2({ label: "复制这段话", copies: text, isPart: isCut }, !hasSelected && quoting(app, text));
  return { label: "这段话", groups: [group2(code && { label: "复制代码", copies: code.text, isPart: isCut && code.isEnd }), words] };
}
function ofStep({ command, output, isCut = false }) {
  const run2 = command !== void 0 && { label: "复制命令", copies: command ?? "", ...command === null && { why: "这条命令太长，这里只有它的开头" } };
  return { label: "这一步", groups: [group2(run2, output !== NO_OUTPUT && { label: "复制输出", copies: output, isPart: isCut })] };
}
function ofSelected(app, { kind }, selected) {
  const copy2 = { label: "复制选中的文字", copies: selected };
  if (kind === "list" || kind === "panel") return [copy2];
  return group2(copy2, quoting(app, selected));
}
function quoting({ state, acts }, text) {
  const rec = state.open === null ? void 0 : state.records[state.open];
  if (!rec || !readAs(rec) || !rec.composer || rec.composer.kind === "none") return false;
  const draft = withQuote(draftIn(state.drafts, rec), text);
  return { label: "引用到输入框", act: () => acts.typeDraft(draft), goesTo: "box", ...draft.length > MAX_LENGTH && { why: "太长了，输入框放不下。选中要引用的几句，再点右键" } };
}
function withQuote(draft, text) {
  const quote = text.trim().split("\n").map((line) => `> ${line}`).join("\n");
  return `${draft.trim() ? `${draft.trimEnd()}

` : ""}${quote}

`;
}

// src/view/menus/place.ts
var EDGE2 = 8;
function inside(wanted, size, all) {
  const last = all - size - EDGE2;
  return wanted.find((one) => one >= EDGE2 && one <= last) ?? Math.max(EDGE2, Math.min(wanted[0], last));
}
function placeIn({ x: x2, top, bottom, isEnd }, menu, room) {
  const [after, before] = [x2, x2 - menu.width];
  return {
    left: inside(isEnd ? [before] : [after, before], menu.width, room.width),
    top: inside([bottom, top - menu.height], menu.height, room.height)
  };
}

// src/view/menus/menu.ts
var LETTERS = {
  打: "d",
  断: "d",
  共: "g",
  更: "g",
  复: "f",
  只: "z",
  在: "z",
  转: "z",
  看: "k",
  停: "t",
  引: "y",
  移: "y",
  连: "l",
  刷: "s",
  设: "s",
  清: "q",
  重: "c",
  让: "r",
  用: "y",
  取: "q",
  收: "s",
  改: "g",
  不: "b",
  知: "z",
  把: "b",
  每: "m",
  从: "c",
  交: "j",
  接: "j",
  提: "t",
  发: "f",
  换: "h",
  告: "g",
  定: "d",
  下: "x",
  修: "x",
  新: "x",
  上: "s",
  删: "s"
};
var MOVES = {
  ArrowDown: (at) => at + 1,
  ArrowUp: (at, count) => (at < 0 ? count : at) - 1,
  Home: () => 0,
  End: (_2, count) => count - 1
};
function Menus({ app }) {
  const now = Q(app);
  now.current = app;
  K(() => {
    const onAsked = (event) => {
      const { state, acts: acts2 } = now.current;
      const menu2 = menuFor(event);
      if (!menu2 || !menuOf2(now.current, menu2)) return;
      event.preventDefault();
      if (state.menu) acts2.closeMenu();
      else acts2.openMenu(menu2);
    };
    const onKey = (event) => {
      const target = event.target;
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10") || target.closest(FIELDS)) return;
      event.preventDefault();
      askAt(target, "left", true);
    };
    document.addEventListener("contextmenu", onAsked);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("contextmenu", onAsked);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const { state: { menu }, acts } = app;
  const shown3 = menu && menuOf2(app, menu);
  const isGone = menu !== null && shown3 === null;
  K(() => {
    if (isGone) void Promise.resolve().then(acts.closeMenu);
  }, [isGone]);
  if (!menu || !shown3) return null;
  const choose = (entry) => {
    acts.closeMenu();
    if ("copies" in entry) return acts.copied(copy(entry.copies), entry.isPart);
    entry.act();
    if (entry.goesTo === "list" && areListsHidden()) acts.closeSession();
    if (entry.goesTo !== "box") return;
    onceDrawn(() => {
      const box = document.querySelector(".foot > .msg");
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    });
  };
  return fe`<${Menu} shown=${shown3} place=${menu.place} byKey=${menu.byKey} onClose=${acts.closeMenu} onChoose=${choose} />`;
}
function Menu({ shown: shown3, place: place2, byKey, onClose, onChoose }) {
  const box = Q(null);
  const usable = () => [...box.current.querySelectorAll("[role=menuitem]:not([disabled])")];
  const before = useFocusWhileOpen(() => byKey ? usable()[0] : box.current);
  useEscape(onClose);
  K(() => {
    const menu = box.current;
    const room = menu.closest(".app").getBoundingClientRect();
    const at = { ...place2, x: place2.x - room.left, top: place2.top - room.top, bottom: place2.bottom - room.top };
    const { left: left2, top } = placeIn(at, { width: menu.offsetWidth, height: menu.offsetHeight }, room);
    menu.style.left = `${left2}px`;
    menu.style.top = `${top}px`;
    if (!menu.contains(document.activeElement)) menu.focus();
  });
  K(() => {
    const isOutside = (event) => !box.current?.contains(event.target);
    const onPress = (event) => {
      const opener = before.current?.matches(".more") ? before.current : null;
      if (isOutside(event) && !opener?.contains(event.target)) onClose();
    };
    const onWheel = (event) => {
      if (isOutside(event)) onClose();
    };
    const view = document.defaultView;
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("wheel", onWheel, { capture: true, passive: true });
    view.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("wheel", onWheel, true);
      view.removeEventListener("blur", onClose);
    };
  }, []);
  const keep = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onKey = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      keep(event);
      return onClose();
    }
    const all = usable();
    const at = all.indexOf(document.activeElement);
    const letter = event.key.toLowerCase();
    const after = [...all.slice(at + 1), ...all.slice(0, at + 1)];
    const next = MOVES[event.key] ? all[MOVES[event.key](at, all.length)] : after.find((one) => LETTERS[one.textContent[0]] === letter);
    next?.focus();
    if (!next && !MOVES[event.key] && event.key !== "Tab") return;
    keep(event);
  };
  const point = (event) => {
    const entry = event.currentTarget;
    if (entry !== document.activeElement) entry.focus({ preventScroll: true });
  };
  const line = (entry) => fe`
    <button key=${entry.label} class=${`entry ${entry.danger ? "danger" : ""}`} role="menuitem" disabled=${Boolean(entry.why)} title=${entry.why} aria-label=${entry.why && `${entry.label}，${entry.why}`}
      onPointerMove=${point} onPointerLeave=${() => box.current?.focus({ preventScroll: true })} onClick=${() => onChoose(entry)}>${entry.label}${entry.saysWhy && fe`<div class="entry-why">${entry.why}</div>`}</button>`;
  return fe`
    <div class="menu" role="menu" aria-label=${shown3.label} tabindex="-1" ref=${box} onKeyDown=${onKey} onContextMenu=${keep}>
      ${shown3.groups.map((group3, nth) => [nth > 0 && fe`<div class="line" role="separator"></div>`, group3.map(line)])}
    </div>`;
}

// src/view/parts/divider.ts
var [LEAST_LISTS, LEAST_SESSION] = [240, 320];
var [STEP, BIG_STEP] = [0.02, 0.1];
var within = (wanted, all) => Math.round(Math.max(LEAST_LISTS, Math.min(wanted, all - LEAST_SESSION)));
var widthOf = (element) => element.getBoundingClientRect().width;
function Divider({ onWidth }) {
  const end = Q(null);
  K(() => () => end.current?.(), []);
  const onDown = (event) => {
    if (event.button !== 0 || end.current) return;
    event.preventDefault();
    const line = event.currentTarget;
    const both2 = line.parentElement;
    const [from2, before] = [event.clientX, widthOf(line.previousElementSibling)];
    let width = null;
    line.setPointerCapture?.(event.pointerId);
    line.classList.add("dragged");
    const onMove = (moved) => {
      if (moved.pointerId !== event.pointerId) return;
      if (moved.buttons === 0) return end.current?.();
      width = within(before + moved.clientX - from2, widthOf(both2));
      both2.style.setProperty("--p-lists", `${width}px`);
    };
    const onEnd = () => end.current?.();
    const heard = [[document, "pointerup"], [document, "pointercancel"], [line, "lostpointercapture"], [document.defaultView, "blur"]];
    document.addEventListener("pointermove", onMove);
    for (const [target, what] of heard) target.addEventListener(what, onEnd);
    end.current = () => {
      end.current = null;
      document.removeEventListener("pointermove", onMove);
      for (const [target, what] of heard) target.removeEventListener(what, onEnd);
      line.classList.remove("dragged");
      if (width !== null) onWidth(width);
    };
  };
  const onKey = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const line = event.currentTarget;
    const all = widthOf(line.parentElement);
    const step = all * (event.shiftKey ? BIG_STEP : STEP);
    onWidth(within(widthOf(line.previousElementSibling) + (event.key === "ArrowLeft" ? -step : step), all));
  };
  return fe`
    <div class="divider" role="separator" aria-orientation="vertical" aria-label="调整列表的宽度" title="拖动调整宽度，双击还原" tabindex="0"
      onPointerDown=${onDown} onKeyDown=${onKey} onDblClick=${() => onWidth(null)}></div>`;
}

// src/view/parts/two-lines.ts
function useTwoLines(shown3) {
  const words = Q(null);
  const [isWhole2, setWhole] = G(false);
  const [isCut, setCut] = G(false);
  K(() => {
    if (isWhole2) return;
    const element = words.current;
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    const watcher = new element.ownerDocument.defaultView.ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [isWhole2, shown3]);
  return { words, isWhole: isWhole2, isCut, toggle: () => setWhole(!isWhole2) };
}

// src/view/parts/notices.ts
function Bars({ status }) {
  if (!status.me) return null;
  return fe`
    <div class="bars">
      ${!status.online && fe`<div class="bar" role="status"><b>连不上团队服务器，正在重试。</b>看到的可能不是最新的。</div>`}
      ${status.problem && fe`<div class="bar" role="status"><b>这台电脑上的会话没有连上团队服务器。</b>${status.problem}</div>`}
    </div>`;
}
function Notices({ app }) {
  const { state, acts } = app;
  const line = (notice) => {
    const lead = leadOf(app, notice);
    return fe`
      <div key=${notice.id} class=${`toast ${notice.tone === "ok" ? "" : notice.tone}`} role=${notice.tone === "ok" ? "status" : "alert"}>
        <span class="grow">${state.dialog ? notice.text : fe`<${Linked} app=${app} text=${notice.text} />`}${notice.prompt && fe` <${CopyPrompt} prompt=${notice.prompt} name=${notice.job ? "复制提示" : "复制命令"} />`}${notice.gone && wordsIn3(state, notice.gone).map(([name, words, tone]) => fe`<${WordsLeft} key=${name} acts=${acts} name=${name} texts=${words.map(({ text }) => text)} again=${notice.gone.back?.canEdit && (() => void acts.sendBack(notice.id, words))} againWords=${againWords({ tone })} />`)}${notice.gone?.half !== void 0 && fe`<${WordsLeft} acts=${acts} name="你写了一半的话" texts=${[notice.gone.half]} />`}</span>
        ${lead && fe`<button class="lead" disabled=${state.dialog !== null} onClick=${lead.act}>${lead.name}</button>`}
        <button title="知道了" aria-label="知道了" onClick=${() => acts.forget(notice.id)}><${Cross} /></button>
      </div>`;
  };
  return fe`
    <div class="toasts">${state.notices.filter(({ tone, isBack }) => tone !== "ok" && (!isBack || pageIn(state) === "sessions" && state.tab === "team")).map(line)}</div>
    <div class="passing" onPointerEnter=${() => acts.pointAtNotices(true)} onPointerLeave=${() => acts.pointAtNotices(false)}>${state.notices.filter(({ tone }) => tone === "ok").map(line)}</div>`;
}
function wordsIn3(state, { id, words, isStopped }) {
  const unsure = unsureIn(state, [id]);
  const [not, maybe] = [false, true].map((is) => words.filter(({ messageId }) => unsure.includes(messageId) === is));
  const all = [[isStopped ? "下面这几句还没送到" : "你没送到的话", not, "failed"], [isStopped ? "下面这几句不确定送到没有" : "不确定送到没有的话", maybe, "unsure"]];
  return all.filter(([, some]) => some.length > 0);
}
function WordsLeft({ acts, name, texts, again, againWords: named2 = "重试" }) {
  const shown3 = texts.map((text) => `“${text}”`).join("\n");
  const { words, isWhole: isWhole2, isCut, toggle } = useTwoLines(shown3);
  return fe`
    ${name}：<span class=${`lost ${isWhole2 ? "" : "lines2"}`} ref=${words}>${shown3}</span>
    <span class="row gap12">${isCut && fe`<button class="lead" aria-expanded=${isWhole2} onClick=${toggle}>${isWhole2 ? "收起" : "展开"}</button>`}${again && fe`<button class="lead" onClick=${again}>${named2}</button>`}<button class="lead" onClick=${() => acts.copied(copy(texts.join("\n\n")))}>复制</button></span>`;
}
function leadOf({ state, acts }, { id, job: jobId, way, gone }) {
  const leave = (act) => () => {
    acts.forget(id);
    act();
  };
  if (way) return { name: way.name, act: leave(way.act) };
  if (gone?.back) {
    const [{ words, half }, { id: now }] = [gone, gone.back];
    if (state.open === now) return null;
    return { name: "打开看看", act: words.length > 0 || half !== void 0 ? () => acts.openHere(now) : leave(() => acts.openSession(now)) };
  }
  const job = state.jobs.find((one) => one.id === jobId);
  if (!job) return null;
  const { work } = job;
  const toSession = (key2) => state.open === key2 ? null : { name: "去看看", act: leave(() => acts.openSession(key2)) };
  const toDialog = (kind, key2) => state.records[key2] ? {
    name: "再试一次",
    act() {
      acts.takeAway(id);
      acts.openDialog({ kind, key: key2 });
    }
  } : null;
  if (work.kind === "connect") {
    if (job.state === "failed") return { name: "再试一次", act: leave(() => void acts.begin(work)) };
    return pageIn(state) === "sessions" && state.tab === "mine" && !state.inSettings ? null : { name: "去看看", act: leave(() => acts.showOn(work.place)) };
  }
  if (work.kind === "share") {
    const key2 = Object.values(state.records).find(({ own }) => own?.hostId === work.hostId && own.id === work.sessionId)?.key ?? keyOfOwn(state.status.value.me.id, work.sessionId);
    return job.state === "done" && job.result.id !== null ? toSession(key2) : toDialog("share", key2);
  }
  const key = Object.values(state.records).find((rec) => isCalled(rec, work.id))?.key ?? work.id;
  if (work.kind === "say") return state.open === key ? null : { name: "去看看", act: leave(() => acts.openHere(key)) };
  return job.state === "failed" ? toDialog("takeOver", key) : null;
}

// src/view/parts/safe.ts
var note = (app, error, part) => app.note?.("panel.draw", error, { text: part });
function Safe({ app, part, of = "", look = "safe", again, around: around2 = (said) => said, children }) {
  const failedAt = Q(null);
  const [error, forget] = _e((thrown) => {
    failedAt.current = of;
    note(app, thrown, part);
  });
  const isFailed = error !== void 0 && failedAt.current === of;
  const retry = async () => {
    const read = again?.();
    forget();
    await read;
    forget();
  };
  return fe`<div key=${isFailed ? "failed" : "drawn"} class=${look}>${isFailed ? around2(fe`<${NotDrawn} part=${part} error=${error} retry=${retry} />`) : children}</div>`;
}
var NotDrawn = ({ part, error, retry }) => fe`
  <${Problem} what=${`${part}没画出来`} why=${`插件自己出了错（${error?.name ?? "不知道是哪一种"}），不是你点错了。`}><button class="btn sm" onClick=${retry}>重新打开</button><//>`;
function saidOr(app, part, say, otherwise) {
  try {
    return say();
  } catch (error) {
    note(app, error, part);
    return otherwise;
  }
}

// src/view/parts/scrolled.ts
function Scrolled({ app: { state, acts }, screen, children, ...rest }) {
  const box = Q(null);
  const before = Q(null);
  const contents = contentsOf(state, screen);
  K(() => {
    if (contents === null) return;
    const isFirst = before.current === null;
    before.current = contents;
    box.current.scrollTop = isFirst ? acts.placeOf(screen) : 0;
  }, [contents]);
  const onScroll = (event) => acts.scrolledTo(screen, event.currentTarget.scrollTop);
  return fe`<div class="body" ref=${box} ...${rest} onKeyDown=${walkRows} onScroll=${onScroll}>${children}</div>`;
}

// src/view/parts/engaged.ts
function useEngaged(list) {
  const [isEngaged, setEngaged] = G(false);
  const now = Q({ isOver: false, isPressed: false });
  K(() => {
    const isIn = ({ target }) => Boolean(list.current?.contains(target));
    const tell = (change) => {
      Object.assign(now.current, change);
      setEngaged(now.current.isOver || now.current.isPressed);
    };
    const onOver = (event) => tell({ isOver: isIn(event) });
    const onOut = (event) => event.relatedTarget === null && tell({ isOver: false });
    const onDown = (event) => tell({ isPressed: isIn(event) });
    const onUp = () => tell({ isPressed: false });
    const heard = { pointerover: onOver, pointerout: onOut, pointerdown: onDown, pointerup: onUp, pointercancel: onUp };
    for (const [what, listener] of Object.entries(heard)) document.addEventListener(what, listener, true);
    return () => {
      for (const [what, listener] of Object.entries(heard)) document.removeEventListener(what, listener, true);
    };
  }, []);
  return isEngaged;
}

// src/view/parts/held-groups.ts
function useHeldGroups(next, contents, runs2, own = []) {
  const box = Q(null);
  const isEngaged = useEngaged(box);
  const shown3 = Q({ of: null, groups: [], own: [] });
  const before = shown3.current;
  const heldAlone = (one) => heldGroups(before.own.filter(({ name }) => name === one.name), [one], isEngaged, runs2)[0] ?? { ...one, keys: [] };
  shown3.current = before.of === contents ? { of: contents, groups: heldGroups(before.groups, next, isEngaged, runs2), own: own.map(heldAlone) } : { of: contents, groups: next, own };
  return { box, groups: shown3.current.groups, own: shown3.current.own };
}

// src/own-computers/protocol.ts
var STEPS2 = ["opening", "loading", "joining"];

// src/view/computers/connecting.ts
var WORDS = { opening: "在那台电脑上开一个终端", loading: "下载小程序，启动它", joining: "让它连上团队服务器" };
var connectingOf = (jobs, place2) => jobs.findLast((job) => job.work.kind === "connect" && job.about === place2 && job.state !== "done");
function Steps3({ job }) {
  const isAsking2 = job.step === "asking";
  const at = STEPS2.indexOf(isAsking2 ? "loading" : job.step ?? "opening");
  return fe`
    <div class="small mt4" role="status">
      ${STEPS2.map((step, nth) => fe`<div key=${step} class=${`row gap6 ${nth > at ? "muted" : ""}`}><span style="flex:none;width:14px;text-align:center">${nth < at ? "✓" : nth === at ? fe`<span class="spin"></span>` : "·"}</span><span>${WORDS[step]}</span></div>`)}
      ${isAsking2 && fe`<div class="note warn mt4">等你确认：服务器上的程序比你的插件新。最好先更新插件（在 Orca 左边的“插件”里），再点一次“连接”。管理员说过就用这一份的，在刚切过去的那个终端里输入 y，按回车。</div>`}
    </div>`;
}
function LookThere({ app: { state, acts }, computer }) {
  const { place: place2, hostId } = computer;
  const count = state.computersMore.counts[place2];
  K(() => {
    void acts.countSessions(computer);
  }, [place2, hostId]);
  return fe`<button class="btn sm" onClick=${() => {
    acts.showOn(place2);
    acts.closeAdding();
  }}>${count ? `看这台的 ${count} 个会话` : "看这台的会话"}</button>`;
}
var folderWords = (name) => `先在 Orca 里打开它上面的一个文件夹：左边栏点“添加项目”，主机选「${name}」，挑一个文件夹。打开以后，这里会自己变成“连接”。`;

// src/view/screens/mine-computers.ts
var called = (computer) => isHere(computer) ? "这台电脑" : `「${computer.name}」`;
function Connecting({ app: { state, acts }, computer }) {
  const job = connectingOf(state.jobs, computer.place);
  if (!job) return null;
  return job.state === "failed" ? fe`<${NotConnected} job=${job} onRead=${() => acts.dismissJob(job.id)} />` : !isHere(computer) && fe`<${Steps3} job=${job} />`;
}
function NotConnected({ job, onRead }) {
  return fe`
    <div class="note danger mt12" role="alert" style="text-align:left">
      <div>没有连上：${job.failure?.text}</div>
      <button class="link mt4" onClick=${onRead}>知道了</button>
    </div>`;
}
function Unconnected({ app, computer }) {
  const { state, acts } = app;
  const { place: place2, name } = computer;
  const status = state.status.value;
  if (!status.connects) {
    const going = goingOn(state.jobs, "connect", place2);
    const connect = fe`<button class="btn pri sm" disabled=${Boolean(going)} onClick=${() => acts.begin({ kind: "connect", title: name, place: place2 })}>${going ? doingWords(going) : "连接这台电脑"}</button>`;
    return fe`<${Nothing} icon=${fe`<${Chat} />`} title="这台电脑还没连接" act=${connect}>连接以后，才看得到你自己的会话，才能共享它们，或者接管同事的会话。<//><${Connecting} app=${app} computer=${computer} />`;
  }
  const toOthers = fe`<button class="btn sm" onClick=${() => acts.showTab("team")}>看团队的会话</button>`;
  return status.problem ? fe`<${Nothing} icon=${fe`<${Chat} />`} title="看不到这台电脑上的会话" act=${toOthers}>原因在上面，弄好以后重新打开 Orca。团队里其他人的会话照常能看。<//>` : fe`<${Nothing} icon=${fe`<${Chat} />`} title="这台电脑正在连接团队服务器" act=${toOthers}>连上以后，这里会列出你的会话。过了一分钟还没有，就重新打开 Orca。<//>`;
}
function NotThere3({ app, computer }) {
  const { state, acts } = app;
  const { place: place2, hostId } = computer;
  const line = (words, more = null) => fe`<div class="tiny muted" role="status" style="padding:0 4px 4px">${words}${more}</div>`;
  if (!isThere(computer)) {
    const { connect } = offersFor(computer, app);
    return fe`
      ${line(whyNot5(app, computer), connect && !computer.usedBy && fe` · <button class="link" disabled=${connect.going !== ""} onClick=${connect.act}>${connect.going || (hostId ? "重新连接" : "连接")}</button>`)}
      <${Connecting} app=${app} computer=${computer} />`;
  }
  const { value, reading, failure } = byItself(state.mine[place2] ?? { value: null, reading: true, failure: null });
  const retry = fe` · <button class="link" disabled=${reading} onClick=${acts.readMine}>${reading ? "正在读取…" : "重试"}</button>`;
  if (failure) return line(value ? `${called(computer)}上的会话没更新到：${failure.text}` : `没读到${called(computer)}上的会话：${failure.text}`, retry);
  return value ? null : line(fe`<span class="spin quiet"></span> 正在读${called(computer)}上的会话…`);
}
function whyNot5({ state }, computer) {
  const [name, status] = [called(computer), state.status.value];
  if (computer.usedBy) return `${name}看不到：${takenBy(computer.usedBy)}。`;
  if (isHere(computer)) return !status.connects ? "这台电脑还没连接，它上面的看不到" : status.problem ? "这台电脑上的看不到，原因在上面" : "这台电脑正在连接团队服务器，连上以后会列出来";
  if (hasOwnOrca(computer)) return `${name}关着，或者那里的 Orca 没开，那里的看不到`;
  return `${name}${computer.hostId ? "没连上" : "还没连接"}，那里的看不到${computer.needsFolder ? `。${folderWords(computer.name)}` : ""}`;
}

// src/view/parts/draft-mark.ts
function DraftMark({ app: { state, acts }, rec }) {
  const isLeft = isLeftHere(state, rec);
  return (isLeft || draftIn(state.drafts, rec).trim() !== "") && fe`<button class=${`u-draft ${isLeft ? "lost" : ""}`} onClick=${() => acts.openHere(rec.key)}>${isLeft ? "没送到" : "草稿"}</button>`;
}

// src/view/parts/in-chat.ts
function InChatNote({ app, rec }) {
  const found2 = app.state.inChats[rec.key];
  return found2?.said ? fe`
    <div class="note plain mt8" role="status">${found2.said}</div>` : null;
}

// src/view/parts/offer-button.ts
var OfferButton = ({ offer: { name, act, going, hint }, look = "" }) => fe`<button class=${`btn sm ${look}`} title=${hint} disabled=${going !== ""} onClick=${act}>${going || name}</button>`;

// src/view/ui/mark.ts
function Mark({ name, targets, children }) {
  if (targets.length === 0) return null;
  const label = `${name}：${targets.map((one) => one.label).join("、")}`;
  if (targets.length > 1) return fe`<${MenuButton} label=${label} look="u-mark" side="left" items=${() => targets}>${children}<//>`;
  return fe`<button class="u-mark" title=${label} aria-label=${label} onClick=${targets[0].act}>${children}</button>`;
}

// src/view/parts/session-marks.ts
function SessionMarks({ app: { state, acts }, rec: { own } }) {
  if (!own) return null;
  const iterations = state.following.filter(({ sourceId, hostId }) => sourceId === own.id && hostId === own.hostId);
  return fe`<${Mark} name="订着迭代" targets=${iterations.map(({ space, iteration, name }) => ({ label: name, act: () => acts.openBeside({ page: "feishu", kind: "iteration", id: `${space}/${iteration}` }) }))}><${Calendar} /><//>`;
}

// src/view/parts/state-tag.ts
var whose2 = ({ mine, owner }) => mine ? "会话所在的" : `${owner} 的`;
function StateTag({ rec }) {
  if (rec.lastState) return fe`<${Tag} title=${awayWords(rec)}>离线<//>`;
  if (rec.state === "waiting") return fe`<${Tag} tone="warn" title=${waitsHint(rec)}>${waitsWords(rec)}<//>`;
  return isAtWork(rec) ? fe`<${Tag} tone="info" isGoingOn>忙碌<//>` : null;
}
var awayWords = (rec) => `${whose2(rec)}电脑关机、睡眠或者断网了，连上以后会自己更新。`;
var isAway2 = (rec) => Boolean(rec.lastState) || Boolean(rec.disconnected);
function HowItIs({ rec }) {
  if (rec.lastState) return fe`<span title=${awayWords(rec)}>离线</span>`;
  if (rec.disconnected) return fe`<span title=${`${whose2(rec)}电脑断开了，要重新连接才会更新。`}>离线</span>`;
  if (rec.state === "waiting") return fe`<span class="u-busy" title=${waitsHint(rec)}>忙碌</span>`;
  return isAtWork(rec) ? fe`<span class="u-busy">忙碌</span>` : "在线";
}

// src/view/parts/terminal-mark.ts
var TerminalMark = ({ rec }) => rec.inTerminal && fe`<span class="u-shared" role="img" aria-label="开在命令行里" title="开在命令行里"><${Prompt} /></span>`;

// src/view/ui/agent-lead.ts
function AgentLead({ agent, isRunning: isRunning2 = false }) {
  const words = isRunning2 ? `${agent.name}，正在运行` : agent.name;
  return fe`<span class=${`tool u-agent ${isRunning2 ? "u-runs" : ""}`} role="img" aria-label=${words} title=${words}><${AgentMark} agent=${agent} /></span>`;
}

// src/view/screens/own-row.ts
function OwnRow({ app, rec }) {
  const { state, acts } = app;
  const { key } = rec;
  const isOpen3 = state.open === key;
  const failure = isOpen3 ? void 0 : state.notShown[key];
  const said = state.inChats[key]?.said;
  const is = rec.state === "waiting" ? fe`<${StateTag} rec=${rec} />` : isShared(rec) && (rec.earlier === "coming" ? fe`<${Tag} title=${`${sharedWith(rec)}。更早的还在传，不用等`}>还在传<//>` : fe`<span class="u-shared" role="img" aria-label="已共享" title=${sharedWith(rec)}><${People} /></span>`);
  const marks = fe`<${SessionMarks} app=${app} rec=${rec} /><${DraftMark} app=${app} rec=${rec} /><${TerminalMark} rec=${rec} />${is}`;
  return fe`
    <${Row} id=${key} isLine isOn=${isOpen3} title=${rec.isBranch ? `分支 · ${rec.title}` : rec.title} marks=${marks} at=${showing(app, rec)?.going || ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)}
      lead=${fe`<${AgentLead} agent=${rec.agent} isRunning=${isAtWork(rec)} />`} menu=${menuOn({ kind: "session", key, where: "mine" }, state.menu)}
      quick=${rec.own && fe`<${OfferButton} offer=${sharing(app, rec)} />`}
      below=${(failure || said) && fe`<${InChatNote} app=${app} rec=${rec} /><${NotDone} what="没有打开" failure=${failure} />`} />`;
}

// src/view/screens/mine.ts
function MineHead({ app: { state, acts } }) {
  const { own: { typed, reading, isStopped }, ownView: { words } } = state;
  if (listedOf(state).length === 0 || knownOwn(state).length === 0 && knownSince(state) === null) return null;
  return fe`<${SearchBox} name="找我的会话" hint="搜标题、工作空间、项目、分支" words=${typed ?? words} isSearching=${words !== "" && reading && !isStopped} onType=${acts.typeOwn} onEnter=${acts.narrowNow} />`;
}
function Mine({ app }) {
  const { state, acts } = app;
  const { value: all, failure, reading } = byItself(state.computers);
  if (!all) return failure ? fe`<${Problem} what="没读到你的电脑" why=${failure.text}><button class="btn sm" disabled=${reading} onClick=${acts.readMine}>重新读取</button><//>` : fe`<${Waiting} what="你的会话" />`;
  const here = all.find(isHere);
  const listed = listedOf(state);
  const others = all.filter((one) => !listed.includes(one) || state.mine[one.place]?.failure);
  if (listed.length > 0) return fe`<${Places2} app=${app} on=${listed} /><${Missing2} app=${app} computers=${others} />`;
  if (here && !isThere(here)) return fe`<${Unconnected} app=${app} computer=${here} /><${Missing2} app=${app} computers=${others.filter((one) => one !== here)} />`;
  if (all.some((one) => isThere(one) && !state.mine[one.place]?.failure)) return fe`<${Waiting} what="你的会话" />`;
  return fe`<${Missing2} app=${app} computers=${all} />`;
}
var Missing2 = ({ app, computers }) => computers.map((one) => fe`<${NotThere3} key=${one.place} app=${app} computer=${one} />`);
function Places2({ app, on }) {
  const { state, acts } = app;
  const places = placesOf(foundOwn(state), state);
  const runs2 = (key) => Boolean(state.records[key]) && isRunning(state.records[key].state);
  const { box, groups } = useHeldGroups(places.map(({ id, keys }) => ({ name: id, keys })), contentsOf(state, "mine"), runs2);
  const known = new Map(places.map((one) => [one.id, one]));
  if (places.length === 0 && !state.own.reading && knownSince(state) === null) {
    const { words } = state.ownView;
    return fe`
      ${words ? fe`<${Nothing} icon=${fe`<${Funnel} />`} title=${`没有找到“${words}”`} act=${fe`<button class="btn sm" onClick=${() => acts.typeOwn("")}>清空搜索</button>`}>找的是标题、工作空间、项目、分支和哪种 AI，不找对话里说了什么。<//>` : fe`<${Nothing} icon=${fe`<${Chat} />`} title="这里还没有你的会话">在 Orca 里开一个 AI 会话，它就会按工作空间出现在这里。<//>`}
      <${Lacking} app=${app} on=${on} />`;
  }
  return fe`
    <div ref=${box}>${groups.filter(({ name }) => known.has(name)).flatMap(({ name: id, keys }) => {
    const { name, whole: whole3, note: note2 } = known.get(id);
    const { isFolded: isFolded2, keys: shown3, left: left2 } = rowsOf({ id, keys }, state);
    return [
      fe`<${Group2} key=${id} title=${name} whole=${whole3} note=${note2} count=${keys.length} isFolded=${isFolded2} onToggle=${() => acts.toggleOwnPlace(id)} />`,
      ...shown3.map((key) => fe`<${OwnRow} key=${key} app=${app} rec=${state.records[key]} />`),
      left2 > 0 && fe`<${Further} key=${`more ${id}`} count=${left2} onPress=${() => acts.showMoreOf(id)} />`
    ];
  })}</div>
    <${End} app=${app} on=${on} />
    <${Lacking} app=${app} on=${on} />`;
}
function End({ app, on }) {
  const { state, acts } = app;
  const { own: { reading, isStopped }, ownView: { words }, now } = state;
  const since = knownSince(state);
  const upTo = since === null ? "" : `${words ? "找到" : "列到"} ${dateOf(since, now)}`;
  const late = on.filter(({ place: place2 }) => olderOn(state, place2).asked === "late");
  if (reading || late.length > 0 && late.length === on.length) {
    return fe`
      <div class="row gap6 mt8 pad"><${Going}>${words ? "正在找更早的会话" : "正在读取更早的会话"}${upTo && `，已经${upTo}`}<//>
        ${words && !isStopped && fe`<button class="link small" onClick=${acts.stopLooking}>不找了</button>`}</div>`;
  }
  const isOne = on.length === 1;
  const failed = on.filter(({ place: place2 }) => olderOn(state, place2).failure);
  const isStillReading = on.some(({ place: place2 }) => state.mine[place2].value.orca.kind === "reading");
  return fe`
    ${failed.map((one) => fe`<${Problem} key=${one.place} what=${isOne ? "更早的会话没读到" : `${called(one)}上更早的会话没读到`} why=${fe`<${Linked} app=${app} text=${olderOn(state, one.place).failure.text} />`}><button class="btn sm" onClick=${acts.readOlderOwn}>重新读取</button><//>`)}
    ${late.map((one) => fe`<div key=${`late ${one.place}`} class="mt8 pad"><${Going}>${called(one)}回得慢，读到了会插进来<//></div>`)}
    ${since !== null && nextOlder(state) && !isStillReading && fe`<div class="row gap6 mt8 pad small muted"><span>${`${upTo}为止。`}</span><button class="link" onClick=${acts.readOlderOwn}>${words ? "接着往前找" : "更早的会话"}</button></div>`}`;
}
function Lacking({ app, on }) {
  const { state, acts } = app;
  const listOf = ({ place: place2 }) => state.mine[place2].value;
  const inOrca = onlyRead(listOf(on.find(isHere) ?? on[0]));
  const failed = listOf(on.find(isHere) ?? on[0]).orca.kind === "failed";
  const others = on.flatMap((one) => aboutOthers(listOf(one), one.place, on.length === 1 ? void 0 : called(one)));
  return fe`
    ${inOrca && fe`<div class="tiny muted mt8 pad" role="status">${inOrca}${failed && fe` <button class="link" onClick=${acts.readMine}>重试</button>`}</div>`}
    ${others.map((words) => fe`<div key=${words} class="tiny muted mt8 pad">${words}</div>`)}`;
}

// src/view/orca-side/line.ts
var ABOUT = "同事的会话，点开就是 Orca 的聊天";
var COMING = "正在放到 Orca 左边，第一次最多等半分钟…";
function Trouble3({ app: { state: { left: { value, going } }, acts } }) {
  return fe`<div class="row gap6"><span class="grow small" role="alert">${value.why}</span>
    <button class="btn sm" disabled=${going !== null} onClick=${value.isLeftover ? acts.takeOffLeft : acts.showOnLeft}>${going ? "正在试…" : "再试一次"}</button></div>`;
}
function LeftInList({ app }) {
  const { state: { left: { value, going, failure } }, acts } = app;
  J(() => {
    void acts.readLeft();
  }, []);
  if (!value || value.state === "on" || value.isDeclined || value.isRead) return null;
  const { state, why } = value;
  const cross = state === "off" ? { name: "不用了", act: acts.takeOffLeft } : why ? { name: "收起", act: acts.closeLeftWhy } : null;
  return fe`
    <div class="mt8 mb8" role="group" aria-label="在 Orca 左边显示">
      <div class="row gap6">
        ${state === "off" && fe`<span class="grow small muted">${ABOUT}</span>
          <button class="btn sm" disabled=${going !== null} onClick=${acts.showOnLeft}>${going === "show" ? "正在放过去…" : "在 Orca 左边显示"}</button>`}
        ${state === "coming" && fe`<span class="grow small muted">${why ?? COMING}</span>`}
        ${state === "trouble" && fe`<div class="grow"><${Trouble3} app=${app} /></div>`}
        ${cross && fe`<button class="icon" title=${cross.name} aria-label=${cross.name} disabled=${going !== null} onClick=${cross.act}><${Cross} /></button>`}
      </div>
      ${state === "off" && failure && fe`<${NotDone} what=${failure.what} failure=${failure.why} />`}
    </div>`;
}
function LeftInSettings({ app }) {
  const { state: { left: { value, going, failure } }, acts } = app;
  J(() => {
    void acts.readLeft();
  }, []);
  if (!value) return null;
  const about = value.state === "coming" ? value.why ?? COMING : "他们共享给你的，点开就是 Orca 的聊天";
  return fe`
    <${OnOff} label="在 Orca 左边显示同事的会话" about=${about} on=${value.state !== "off" && !value.isLeftover} isBusy=${going !== null} onChange=${(on) => void (on ? acts.showOnLeft() : acts.takeOffLeft())} />
    ${value.state === "trouble" ? fe`<${Trouble3} app=${app} />` : failure && fe`<${NotDone} what=${failure.what} failure=${failure.why} />`}`;
}

// src/view/shelves/drag.ts
var [NEW2, REST] = ["new", "rest"];
var [FAR, EDGE3] = [5, 36];
function useDrag(given) {
  const [drag, setDrag] = G(null);
  const ghost = Q(null);
  const now = Q(given);
  now.current = given;
  const held = Q(null);
  const place2 = () => {
    const [one, its] = [ghost.current, held.current];
    if (!one || !its) return;
    one.style.transform = "none";
    const { left: left2, top, width } = one.getBoundingClientRect();
    one.style.transform = `translate(${Math.min(its.x + 12, document.documentElement.clientWidth - width - 6) - left2}px, ${its.y + 10 - top}px)`;
  };
  K(place2, [drag]);
  K(() => {
    let frame = 0;
    const view = document.defaultView;
    const under = ({ key, isShelf, x: x2, y: y2 }) => {
      const { box, shelfOf } = now.current;
      const at = document.elementFromPoint(x2, y2);
      if (!at || !box.current?.contains(at)) return null;
      const of = (name) => at.closest(`[data-${name}]`)?.dataset[name];
      const row = of("key");
      if (isShelf) {
        const onto = of("shelf") ?? (row ? shelfOf(row) : null);
        return onto === key ? null : onto;
      }
      const into = of("drop") ?? of("shelf") ?? (row && shelfOf(row) || REST);
      return into === (shelfOf(key) ?? REST) ? null : into;
    };
    const look = () => {
      const its = held.current;
      place2();
      const into = under(its);
      if (into === its.into) return;
      its.into = into;
      setDrag({ key: its.key, into, isShelf: its.isShelf });
    };
    const scroll = () => {
      frame = 0;
      const [its, list] = [held.current, now.current.box.current?.closest(".body")];
      if (!its?.isMoving || its.isOff || !list) return;
      const { top, bottom } = list.getBoundingClientRect();
      const beyond = Math.min(0, its.y - top - EDGE3) || Math.max(0, its.y - bottom + EDGE3);
      if (beyond === 0) return;
      list.scrollTop += Math.max(-EDGE3, Math.min(EDGE3, beyond)) / 3;
      look();
      frame = view.requestAnimationFrame(scroll);
    };
    const end = () => {
      if (held.current?.isMoving) setDrag(null);
      held.current = null;
      view.cancelAnimationFrame(frame);
      frame = 0;
    };
    const onDown = (event) => {
      end();
      const target = event.target;
      const { isOn, box } = now.current;
      const [row, head] = [target.closest("[data-key]"), target.closest(".shelf-head[data-shelf]")];
      const one = row ?? head;
      if (!isOn || event.button !== 0 || event.pointerType === "touch" || !one || !box.current?.contains(one) || target.closest("button:not(.u-fold), input, a")) return;
      held.current = { key: row ? row.dataset.key : head.dataset.shelf, isShelf: !row, x: event.clientX, y: event.clientY, into: null, isMoving: false };
    };
    const onMove = (event) => {
      const its = held.current;
      if (!its || its.isOff) return;
      if (event.buttons === 0) return end();
      if (!its.isMoving && Math.hypot(event.clientX - its.x, event.clientY - its.y) < FAR) return;
      Object.assign(its, { x: event.clientX, y: event.clientY });
      if (!its.isMoving) {
        its.isMoving = true;
        setDrag({ key: its.key, into: null, isShelf: its.isShelf });
      }
      look();
      if (frame === 0) scroll();
    };
    const onUp = () => {
      const its = held.current;
      end();
      if (!its?.isMoving) return;
      const swallow = (event) => {
        event.preventDefault();
        event.stopPropagation();
      };
      document.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", swallow, true));
      if (its.into !== null && !its.isOff) (its.isShelf ? now.current.placeShelf : now.current.drop)(its.key, its.into);
    };
    const onKey = (event) => {
      const its = held.current;
      if (event.key !== "Escape" || !its?.isMoving || its.isOff) return;
      event.preventDefault();
      event.stopPropagation();
      end();
      held.current = { ...its, isOff: true };
    };
    const onOwnWay = (event) => held.current && event.preventDefault();
    const heard = { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: end, keydown: onKey, selectstart: onOwnWay, dragstart: onOwnWay };
    for (const [what, listener] of Object.entries(heard)) document.addEventListener(what, listener, true);
    view.addEventListener("blur", end);
    return () => {
      for (const [what, listener] of Object.entries(heard)) document.removeEventListener(what, listener, true);
      view.removeEventListener("blur", end);
      view.cancelAnimationFrame(frame);
    };
  }, []);
  return { drag, ghost };
}

// src/view/shelves/list.ts
function shelvesOf({ shelves, shelved, active, listed, narrowed: narrowed2 }, records, now) {
  if (!shelves) return [];
  const all = [.../* @__PURE__ */ new Set([...shelved, ...active, ...listed])].map((key) => records[key]).filter(Boolean);
  const isNarrowed = Object.keys(narrowed2).length > 0;
  return shelves.map(({ id, name }) => {
    const own = all.filter(({ shelf }) => shelf === id).toSorted((a2, b2) => b2.updatedAt - a2.updatedAt);
    return { id, name, keys: groupTeam(own, own, now).flatMap(({ keys }) => keys) };
  }).filter(({ keys }) => keys.length > 0 || !isNarrowed);
}
function ShelfHead({ app, id, name, recs, looks }) {
  const { state: { foldedShelves, shelfField, menu }, acts } = app;
  if (shelfField?.kind === "shelf" && shelfField.id === id) return fe`<${ShelfNaming} app=${app} />`;
  const isFolded2 = foldedShelves.includes(id);
  const counts = [[WAITING, recs.filter(({ state }) => state === "waiting").length], [RUNNING, recs.filter(({ state }) => isRunning(state)).length]];
  const note2 = isFolded2 && counts.filter(([, count]) => count > 0).map(([how, count]) => `${count} 个${how}`).join(" · ");
  return fe`<${Group2} title=${name} note=${note2} count=${recs.length} isFolded=${isFolded2} onToggle=${() => acts.foldShelf(id)} menu=${menuOn({ kind: "shelf", id }, menu)} looks=${`shelf-head ${looks}`} more=${{ "data-shelf": id }} />`;
}
var ShelfNaming = ({ app }) => fe`<div class="u-group"><${ShelfField} app=${app} label="分组名字" hint="给分组起个名字" most=${40} /></div>`;
function ShelfField({ app: { state: { shelfField: field }, acts }, label, hint, most }) {
  const box = Q(null);
  K(() => {
    box.current?.select();
  }, []);
  const isSaving = Boolean(field?.isSaving);
  K(() => {
    if (!isSaving) box.current?.focus();
  }, [isSaving]);
  if (!field) return null;
  const onKey = (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === "Enter") acts.saveShelfField();
    if (event.key === "Escape") acts.openShelfField(null);
  };
  return fe`<input class="input shelf-field" ref=${box} maxlength=${most} aria-label=${label} placeholder=${hint} value=${field.words} readonly=${isSaving} onKeyDown=${onKey} onBlur=${() => acts.saveShelfField(true)}
    onClick=${(event) => event.stopPropagation()} onInput=${(event) => acts.typeShelfField(event.target.value)} />`;
}

// src/view/screens/team.ts
var meIn = ({ status }) => status.value?.me?.id;
var isSearching = ({ team, search }) => team.reading && team.value !== null && team.value.searched !== search;
function TeamHead({ app }) {
  const { state, acts } = app;
  const hasShelves = Boolean(state.team.value?.shelves);
  return fe`<${SearchBox} name="搜索" hint=${`搜标题、${hasShelves ? "备注、" : ""}对话、文件名、命令`} words=${state.typed} isSearching=${isSearching(state)} onType=${acts.type} onEnter=${acts.searchNow} />
    <${Filters} app=${app} />
    ${hasShelves && !state.search && fe`<button class="icon" title="新建分组" aria-label="新建分组" onClick=${() => acts.openShelfField({ kind: "shelf", id: null, words: "" })}><${NewFolder} /></button>`}`;
}
function Filters({ app }) {
  const { state, acts } = app;
  const { narrowing } = state;
  const agents = new Map([...narrowing.agent ? [agentOf(narrowing.agent)] : [], ...Object.values(state.records).filter(({ id }) => id !== null).map((rec) => rec.agent)].map(({ kind, name }) => [kind, name]));
  const choice = (title, by, all) => ({ title, value: narrowing[by], all, pick: (id) => acts.narrow({ [by]: id }) });
  return fe`
    <${FilterTool} hint="筛选：谁的、哪个项目、哪种 AI" clear=${fe`<${OfferButton} offer=${clearing(app)} look="ghost" />`} choices=${[
    choice("谁的", "ownerId", state.people.map(({ id, name, online }) => ({ id, name: `${id === meIn(state) ? "你" : name}${online ? "（在线）" : ""}` }))),
    choice("项目", "project", state.projects.map((name) => ({ id: name, name }))),
    choice("哪种 AI", "agent", [...agents].toSorted(([, a2], [, b2]) => a2.localeCompare(b2)).map(([id, name]) => ({ id, name })))
  ]} />`;
}
function Team({ app }) {
  const { state, acts } = app;
  const { value, reading, failure } = byItself(state.team);
  const again = fe`<button class="btn sm" disabled=${reading} onClick=${acts.readTeam}>${reading ? "正在读取…" : "重新读取"}</button>`;
  if (!value) return failure ? fe`<${Problem} what="没读到团队的会话" why=${failure.text}>${again}<//>` : fe`<${Waiting} what=${state.isServerSlow ? "团队的会话，团队服务器没有答，正在重试" : "团队的会话"} />`;
  return fe`${failure && fe`<${Problem} what="团队的会话没更新到，下面是上次读到的" why=${failure.text}>${again}<//>`}<${LeftInList} app=${app} /><${Sessions2} app=${app} list=${value} />`;
}
function Sessions2({ app, list }) {
  const { state, acts } = app;
  const { records } = state;
  const recs = (keys) => keys.map((key) => records[key]).filter(Boolean);
  const [listed, active] = [recs(list.listed), recs(list.active)];
  const isOutdated = state.search !== list.searched || state.narrowing !== list.narrowed;
  const sought = wordsIn(list.searched);
  const shelves = list.searched ? [] : shelvesOf(list, records, state.now);
  const inShelves = new Set(shelves.flatMap(({ keys }) => keys));
  const besides2 = (all) => all.filter(({ key }) => !inShelves.has(key));
  const next = list.searched ? [{ name: "", keys: listed.map(({ key }) => key) }] : groupTeam(besides2(listed), besides2(active), state.now);
  const runs2 = (key) => Boolean(records[key]) && isRunning(records[key].state);
  const { box, groups, own } = useHeldGroups(next, contentsOf(state, "team"), runs2, shelves.map(({ id, keys }) => ({ name: id, keys })));
  const shelfOf = (key) => shelves.find(({ keys }) => keys.includes(key))?.id ?? null;
  const drop = (key, into) => into === NEW2 ? acts.openShelfField({ kind: "shelf", id: null, key, words: "" }) : acts.putInShelf(key, into === REST ? null : into);
  const [isNaming, first2] = [state.shelfField?.kind === "shelf" && state.shelfField.id === null, own[0]?.name];
  const before = Q({ isNaming, first: first2 });
  K(() => {
    const isMade = before.current.isNaming && before.current.first !== first2;
    before.current = { isNaming, first: first2 };
    if (isMade) box.current?.closest(".body")?.scrollTo({ top: 0 });
  }, [isNaming, first2]);
  const { drag, ghost } = useDrag({ box, isOn: list.shelves !== null && !list.searched, shelfOf, drop, placeShelf: (id, onto) => void acts.placeShelf(id, onto) });
  const isEmpty = listed.length === 0 && (Boolean(list.searched) || active.length === 0);
  const [rowDrag, shelfDrag] = [drag && !drag.isShelf ? drag : null, drag?.isShelf ? drag : null];
  const nameOf6 = (id) => shelves.find((one) => one.id === id)?.name;
  const isAbove = (id, onto) => shelves.findIndex((one) => one.id === id) < shelves.findIndex((one) => one.id === onto);
  const row = (rec, looks) => fe`<${SessionRow} key=${rec.key} app=${app} rec=${rec} excerpt=${list.excerpts[rec.key]} sought=${sought} looks=${`${looks} ${rowDrag?.key === rec.key ? "shelf-gone" : ""}`.trim()} />`;
  const strip = (into, words) => fe`<div key=${`drop ${into}`} class=${`shelf-drop shelf-${into} ${rowDrag?.into === into ? "shelf-into" : ""}`} data-drop=${into}>${words}</div>`;
  const drawnShelf = ({ name: id, keys }) => {
    const looks = rowDrag?.into === id ? "shelf-into" : shelfDrag?.key === id ? "shelf-gone" : "";
    const side = shelfDrag?.into === id ? isAbove(shelfDrag.key, id) ? "shelf-under" : "shelf-over" : null;
    const isFolded2 = state.foldedShelves.includes(id);
    const body = isFolded2 ? [] : keys.length === 0 ? [fe`<div key=${`none in ${id}`} class=${`shelf-empty ${side === "shelf-under" ? side : looks}`} data-shelf=${id}>还没有会话，拖一个进来</div>`] : recs(keys).map((rec, at) => row(rec, `shelf-row ${side === "shelf-under" && at === keys.length - 1 ? side : looks}`));
    return [
      fe`<${ShelfHead} key=${`shelf ${id}`} app=${app} id=${id} name=${nameOf6(id)} recs=${recs(keys)} looks=${side === "shelf-over" || side && isFolded2 ? side : looks} />`,
      ...body
    ];
  };
  const drawn3 = ({ name, keys }) => {
    const shown3 = name === RUNNING && !state.allRunning ? keys.slice(0, RUNNING_SHOWN) : keys;
    return [
      name && fe`<${Group2} key=${`team ${name}`} title=${name} />`,
      ...recs(shown3).map((rec) => row(rec, "")),
      keys.length > shown3.length && fe`<${Further} key="more" count=${keys.length - shown3.length} onPress=${acts.toggleAllRunning} />`
    ];
  };
  return fe`
    <div class=${[isOutdated && "outdated", drag && "shelf-moving"].filter(Boolean).join(" ")} ref=${box}>${[
    rowDrag && strip(NEW2, "拖到这里，新建一个分组"),
    isNaming && fe`<${ShelfNaming} key="new shelf" app=${app} />`,
    ...own.filter(({ name }) => nameOf6(name) !== void 0).flatMap(drawnShelf),
    rowDrag && shelfOf(rowDrag.key) && strip(REST, `拖到这里，移出“${nameOf6(shelfOf(rowDrag.key))}”`),
    ...isEmpty ? [fe`<${NothingFound} key="nothing" app=${app} searched=${list.searched} />`] : groups.flatMap(drawn3)
  ]}</div>
    ${rowDrag && records[rowDrag.key] && fe`<div class="shelf-ghost" ref=${ghost}><b class="cut">${titleOf(records[rowDrag.key])}</b>${wouldBe(rowDrag.into, nameOf6(rowDrag.into), nameOf6(shelfOf(rowDrag.key)))}</div>`}
    ${shelfDrag && fe`<div class="shelf-ghost" ref=${ghost}><b class="cut">${nameOf6(shelfDrag.key)}</b>${shelfDrag.into === null ? "松手就放回原处" : `松手就放到“${nameOf6(shelfDrag.into)}”${isAbove(shelfDrag.key, shelfDrag.into) ? "下面" : "上面"}`}</div>`}
    ${state.older.failure && fe`<${Problem} what="更早的会话没读到" why=${state.older.failure.text} />`}
    ${(list.isCut || state.older.reading || state.older.failure) && fe`<div class="pad mt8"><button class="link small" disabled=${state.older.reading} onClick=${acts.showOlder}>${state.older.reading ? "正在读取…" : "更早的会话"}</button></div>`}`;
}
function wouldBe(into, name, from2) {
  if (into === NEW2) return "松手就新建一个分组，把它放进去";
  if (into === REST) return `松手就移出“${from2}”`;
  return name === void 0 ? "松手就放回原处" : `松手就放进“${name}”`;
}
function NothingFound({ app: { state, acts }, searched }) {
  if (searched || Object.keys(state.narrowing).length > 0) {
    const person = state.people.find(({ id }) => id === state.narrowing.ownerId);
    const { title, text } = nothingFound(searched, state.narrowing, person ? { name: person.name, isMe: person.id === meIn(state) } : null);
    return fe`<${Nothing} icon=${fe`<${Funnel} />`} title=${title} act=${fe`<button class="btn sm" onClick=${acts.clearAll}>清除搜索和筛选</button>`}>${text}<//>`;
  }
  if (state.people.length <= 1 && state.status.value?.me?.isAdmin) {
    return fe`<${Nothing} icon=${fe`<${Chat} />`} title="团队里还只有你" act=${fe`<button class="btn sm pri" onClick=${acts.inviteColleague}>邀请同事</button>`}>同事进来以后，他们共享的会话会出现在这里。<//>`;
  }
  return fe`
    <${Nothing} icon=${fe`<${Chat} />`} title="还没有人共享会话" act=${fe`<button class="btn sm" onClick=${() => acts.showTab("mine")}>去“我的”</button>`}>
      谁把会话共享给团队，就会出现在这里。你也可以把自己的共享出去。<//>`;
}
function SessionRow({ app, rec, excerpt: excerpt2, sought, looks }) {
  const { state, acts } = app;
  const { key } = rec;
  const found2 = excerpt2 && markedText(excerpt(excerpt2, sought), sought).map(({ text, hit }) => hit ? fe`<mark>${text}</mark>` : text);
  const shelf = sought.length > 0 && state.team.value?.shelves?.find(({ id }) => id === rec.shelf);
  const facts = [rec.mine ? "你" : rec.owner, rec.project, rec.agent.name, rec.note && `原名“${rec.title}”`, shelf && `在“${shelf.name}”里`].filter(Boolean).join(" · ");
  const isNamed = state.shelfField?.kind === "note" && state.shelfField.key === key;
  const onlyRead2 = isOnlyRead(rec) && fe` · <span title=${`${rec.owner} 只让你看。要往里发话，请他在共享设置里选“${ROLES.edit.label}”。`}>只能看</span>`;
  const isOpen3 = state.open === key;
  return fe`
    <${Row} id=${key} isOn=${isOpen3} isNew=${!isOpen3 && hasNews(rec, state)} looks=${looks} title=${titleOf(rec)} marks=${fe`<${DraftMark} app=${app} rec=${rec} /><${TerminalMark} rec=${rec} />`} at=${state.showing.includes(key) ? OPENING : ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)} menu=${menuOn({ kind: "session", key, where: "team" }, state.menu)}
      field=${isNamed && fe`<${ShelfField} app=${app} label="备注" hint=${`备注，空着就用原名“${rec.title}”`} most=${60} />`} isFaint=${isAway2(rec)} lead=${fe`<${Avatar} id=${rec.ownerId} name=${rec.owner} isPale online=${!isAway2(rec)} />`} sub=${found2 ? fe`<div title=${excerpt2}>${found2}</div><div>${facts}${onlyRead2}</div>` : fe`${facts}${onlyRead2}`}
      is=${fe`<${HowItIs} rec=${rec} />`} quick=${rec.canOpen && fe`<${OfferButton} offer=${takingOver(app, rec)} />`}
      below=${!isOpen3 && state.notShown[key] && fe`<${NotDone} what="没有打开" failure=${state.notShown[key]} />`} />`;
}

// src/view/shell/sessions.ts
var HALVES = [{ id: "mine", name: "我的" }, { id: "team", name: "团队" }];
function SessionsHead({ app }) {
  const { state: { tab }, acts } = app;
  return fe`
    <div class="row gap6 toolbar"><${Switch} label="谁的会话" halves=${HALVES} value=${tab} pick=${(id) => acts.showTab(id)} />
      ${tab === "mine" ? fe`<${MineHead} app=${app} />` : fe`<${TeamHead} app=${app} />`}</div>`;
}
var Sessions3 = ({ app }) => app.state.tab === "mine" ? fe`<${Mine} app=${app} />` : fe`<${Team} app=${app} />`;

// src/view/parts/settled.ts
var REST2 = 1500;
var NEAR3 = 8;
function placeOf3(element) {
  const place2 = { top: 0, left: 0 };
  for (let one = element; one; one = one.offsetParent) {
    place2.top += one.offsetTop;
    place2.left += one.offsetLeft;
  }
  return place2;
}
function useSettled(what, later) {
  const at = Q(null);
  const before = Q(null);
  const callOff = Q(() => {
  });
  const [rests, setRests] = G("moved");
  function isStill() {
    if (!at.current) return false;
    const [was, now] = [before.current, { what, ...placeOf3(at.current) }];
    before.current = now;
    const isOther = was !== null && was.what !== what;
    if (was !== null && !isOther && Math.abs(was.top - now.top) <= NEAR3 && Math.abs(was.left - now.left) <= NEAR3) return true;
    setRests((so) => isOther || so === "changed" ? "changed" : "moved");
    callOff.current();
    callOff.current = later(REST2, () => setRests(null));
    return false;
  }
  K(() => void isStill());
  J(() => () => callOff.current(), []);
  return { at, rests, isStill };
}

// src/view/agent-drafts/card.ts
var JUST_CHANGED = "AI 刚换了一版";
var sizeOf = (bytes) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
function AgentDraftPage({ app, id }) {
  const draft = app.state.agentDrafts.drafts.find((one) => String(one.id) === id);
  if (!draft || !isOpen2(draft)) {
    const said = draft?.state === "taken" ? "AI 把它收回了，不用发了。" : draft?.said ? `${draft.said}。` : "";
    return fe`<${BesideHead} app=${app} title=${draft?.title ?? "没有这一份了"} /><div class="body"><${Empty} title="这里没有要发的">${said}<//></div>`;
  }
  const { agent, title, who, at, session } = draft;
  return fe`
    <${BesideHead} app=${app} title=${title} mark=${agent && fe`<span class="tool big"><${AgentMark} agent=${agent} /></span>`}
      sub=${fe`${who} 写的 · <span title=${inFull(at)}>${ago(at, app.state.now)}</span>`}
      actions=${session && fe`<button class="btn sm ghost" onClick=${() => app.acts.showAgentOf(draft)}>去那个会话</button>`} />
    <div class="body"><${AgentDraftCard} key=${draft.id} app=${app} draft=${draft} /></div>`;
}
function DraftsOfSession({ app, rec }) {
  const drafts = rec.mine ? app.state.agentDrafts.drafts.filter((one) => isOpen2(one) && one.sourceIds.includes(rec.own?.id ?? "")) : [];
  return drafts.map((draft) => fe`<div key=${draft.id} class="card mt12"><b>${draft.title}</b><${AgentDraftCard} app=${app} draft=${draft} /></div>`);
}
function AgentDraftCard({ app, draft }) {
  const { state, acts } = app;
  const { state: at, to, text, facts, effects, files, seal, why, unread: unread3, mayBeEmpty = false } = draft;
  const [words, before] = [wordsIn2(state.agentDrafts, draft), wordsBefore(state.agentDrafts, draft)];
  const isGoing = at === "sending" || state.agentDrafts.doing.includes(`draft ${draft.id}`);
  return fe`
    <div class="small mt4 anywhere"><span class="muted">发到</span> ${to}</div>
    ${(text || mayBeEmpty) && fe`<textarea class="input msg mt8" rows=${Math.min(14, Math.max(3, words.split("\n").length + 1))} aria-label="要发的话" placeholder=${mayBeEmpty ? "为什么，可以不写" : ""} readonly=${isGoing || at === "unsure"} value=${words} onInput=${(event) => acts.typeInAgentDraft(draft, event.currentTarget.value)}></textarea>`}
    ${state.agentDrafts.notKept.includes(draft.id) && fe`<div class="tiny dangerfg" role="alert">你改的字没存下来，关掉面板就没了。先复制到别处，或者现在就发。</div>`}
    ${before !== null && fe`
      <div class="note warn mt8" role="alert">
        <div class="anywhere agent-draft-fact">AI 换了一版，上面是新的。你之前改的是：\n${before}</div>
        <div class="row gap6 mt4"><button class="btn sm" disabled=${isGoing} onClick=${() => void acts.chooseWords(draft, before)}>用我改的</button><button class="btn sm" disabled=${isGoing} onClick=${() => void acts.chooseWords(draft, words)}>用上面这份</button></div>
      </div>`}
    ${facts.length > 0 && fe`<div class="kv mt8">${facts.map(({ name, value }) => fe`<span>${name}</span><span class="anywhere agent-draft-fact">${value}</span>`)}</div>`}
    ${files.map((file, nth) => fe`<${GoesAlong} key=${`${seal} ${nth}`} app=${app} draft=${draft} nth=${nth} name=${file.name} bytes=${file.bytes} />`)}
    ${at === "failed" && why && fe`<div class="note danger mt8" role="alert"><b>没有发出去</b>：${why}</div>`}
    ${at === "unsure" ? fe`<${Unsure} app=${app} draft=${draft} isGoing=${isGoing} />` : fe`<${Buttons} app=${app} draft=${draft} isGoing=${isGoing} canSend=${before === null && unread3 === void 0 && (mayBeEmpty || text.trim() === "" || words.trim() !== "")} />`}
    <div class="tiny muted mt4">以你的名义发。${effects.map((one) => `${one}。`).join("")}</div>`;
}
function Unsure({ app: { acts }, draft, isGoing }) {
  const [where, setWhere] = G("");
  const settle = (isSent, more = {}) => () => void acts.settleAgentDraft(draft, isSent, more);
  const no = fe`<button class="btn sm" disabled=${isGoing} onClick=${settle(false)}>没有发出去</button>`;
  return fe`
    <div class="note warn mt8" role="alert"><b>不确定发出去没有</b>：${draft.why}</div>
    ${draft.asks ? fe`
      <div class="small mt8">${draft.asks}。</div>
      <input class="input mt4" aria-label="单号或者链接" value=${where} onInput=${(event) => setWhere(event.currentTarget.value)} />
      <div class="row gap6 mt8 wrap"><button class="btn sm" disabled=${isGoing || !where.trim()} onClick=${settle(true, { where: where.trim() })}>开好了，剩下的传到这一张</button><button class="btn sm" disabled=${isGoing} onClick=${settle(true, { isAll: true })}>开好了，剩下的不传了</button>${no}</div>` : fe`
      <div class="row gap6 mt8 wrap"><button class="btn sm" disabled=${isGoing} onClick=${settle(true)}>已经发出去了</button>${no}</div>`}`;
}
function Buttons({ app: { acts }, draft, isGoing, canSend: canSend2 }) {
  const { seal, press, less, unread: unread3 } = draft;
  const [isRefusing, setRefusing] = G(false);
  const [reason, setReason] = G("");
  const { at, rests, isStill } = useSettled(seal, acts.later);
  const isResting = rests !== null;
  const meant = (act) => () => {
    if (isStill()) act();
  };
  if (isRefusing) {
    return fe`
      <textarea class="input mt8" rows="2" aria-label="为什么不要" placeholder="跟 AI 说一句为什么，可以不写" value=${reason} onInput=${(event) => setReason(event.currentTarget.value)}></textarea>
      <div ref=${at} class="row gap6 mt8"><button class="btn sm pri danger" disabled=${isGoing || isResting} onClick=${meant(() => void acts.dropAgentDraft(draft, reason))}>${rests === "changed" ? JUST_CHANGED : "不要了"}</button><button class="btn sm ghost" onClick=${() => setRefusing(false)}>再想想</button></div>`;
  }
  return fe`
    ${unread3 !== void 0 && fe`<div class="note warn mt8 row gap6" role="alert"><span class="grow anywhere"><b>现在核对不了，先不能发</b>：${unread3}</span><button class="btn sm" onClick=${acts.checkAgentDrafts}>再核对一次</button></div>`}
    <div ref=${at} class="row gap6 mt8 wrap">
      <button class="btn sm pri" disabled=${!canSend2 || isGoing || isResting} onClick=${meant(() => acts.sendAgentDraft(draft))}>${isGoing ? "正在发…" : rests === "changed" ? JUST_CHANGED : press || "发送"}</button>
      ${less && fe`<button class="btn sm" disabled=${!canSend2 || isGoing || isResting} onClick=${meant(() => acts.sendAgentDraft(draft, true))}>${less}</button>`}
      <button class="btn sm ghost" disabled=${isGoing} onClick=${() => setRefusing(true)}>不要了</button>
    </div>`;
}
function GoesAlong({ app: { acts }, draft, nth, name, bytes }) {
  const [shown3, setShown] = G(null);
  J(() => {
    let isGone = false;
    if (draft.seal) void acts.readDraftFile(draft, nth).then((one) => {
      if (!isGone) setShown(one);
    });
    return () => {
      isGone = true;
    };
  }, [draft.seal, nth]);
  return fe`
    <div class="mt8">
      <div class="small">一起传上去：${name}（${sizeOf(bytes)}）</div>
      ${shown3 === null ? fe`<div class="tiny muted" role="status">正在打开……</div>` : "why" in shown3 ? fe`<div class="tiny warnfg">${shown3.why}</div>` : shown3.type.startsWith("image/") ? fe`<img class="agent-draft-shot" src=${`data:${shown3.type};base64,${shown3.data}`} alt=${name} />` : shown3.type === "text/plain" ? fe`<pre class="agent-draft-text">${wordsFrom(shown3.data)}</pre>` : fe`<div class="tiny warnfg">这种文件在这里看不了。拿不准是什么，就先不要发。</div>`}
    </div>`;
}
var MOST_SHOWN = 2e4;
function wordsFrom(data) {
  const text = new TextDecoder().decode(Uint8Array.from(atob(data), (sign) => sign.charCodeAt(0)));
  return text.length > MOST_SHOWN ? `${text.slice(0, MOST_SHOWN)}
……（后面还有 ${text.length - MOST_SHOWN} 个字）` : text;
}

// src/view/agent-drafts/rows.ts
var MOST6 = 180;
function agentDraftRows(app) {
  const { state: { agentDrafts }, acts } = app;
  const waiting = agentDrafts.drafts.filter((one) => isOpen2(one) && one.state !== "sending");
  return waiting.toSorted((one, other) => Number(other.isUrgent) - Number(one.isUrgent)).map((draft) => {
    const { id, at, title, who, to, press, isUrgent: isUrgent2, files } = draft;
    const words = wordsIn2(agentDrafts, draft);
    const [trouble, whole3] = [troubleOf(draft), wholeOf(draft, words)];
    const isWhole2 = trouble === null && files.length === 0 && wordsBefore(agentDrafts, draft) === null && whole3.length <= MOST6 && !whole3.includes("\n");
    const open = () => acts.openAgentDraft(id);
    const send = { name: press, act: () => acts.sendAgentDraft(draft), isMain: true, isBusy: agentDrafts.doing.includes(`draft ${id}`), rests: words === draft.text ? JUST_CHANGED : "刚改过" };
    return {
      id: keyOfBeside({ page: "todo", kind: DRAFT_PAGE, id: String(id) }),
      title,
      sub: isWhole2 ? who : `${who} · 发到${to}`,
      at,
      ...isWhole2 && { words: whole3 },
      note: trouble ?? (isUrgent2 ? "致命的单子" : void 0),
      act: isWhole2 ? send : { name: trouble ? "去看一眼" : "先看一眼", act: open },
      more: [{ label: "打开", act: open }, { label: "不要了", danger: true, act: () => void acts.dropAgentDraft(draft, "") }],
      open
    };
  });
}
function troubleOf({ state, why, unread: unread3 }) {
  if (state === "unsure") return "不确定发出去没有";
  if (unread3 !== void 0) return `现在核对不了，先不能发：${unread3}`;
  return state === "failed" && why ? `没有发出去：${why}` : null;
}
var wholeOf = ({ to, facts, effects }, words) => inSentences([`发到${to}${words && `：“${words}”`}`, ...facts.map(({ name, value }) => `${name}：${value}`), ...effects]);

// src/view/session-circle/rows.ts
var sharedRows = ({ state, acts }) => state.circle.inbox.filter(({ block: block2, kind }) => block2 === BLOCK2 && kind === "shared").map((item) => {
  const open = () => acts.goToItem(item);
  const about = Object.values(state.records).find(({ id }) => id !== null && id === item.sessionId);
  return { lead: item.by && fe`<${Avatar} id=${item.by.id} name=${item.by.name} />`, id: about?.key ?? item.sessionId ?? `circle ${item.id}`, title: `${item.by?.name ?? "有人"}${item.text}`, sub: [about?.project, about?.agent.name].filter(Boolean).join(" · "), at: item.at, act: { name: "打开", act: open, isBusy: about !== void 0 && state.showing.includes(about.key), going: OPENING }, open };
});

// src/view/todo/rows.ts
var foundIn3 = ({ state, acts }) => state.status.value?.me?.isAdmin && acts.pagesNow().some(({ id }) => id === "knowledge") ? state.pageStates.knowledge?.page ?? { value: null, reading: false, failure: null } : null;
var KINDS5 = [
  { name: "同事共享给你", Sign: Chat, rows: sharedRows, failure: ({ state }) => state.circle.unread, isUnheard: ({ state }) => !state.circle.isInboxKnown },
  { name: "AI 写好的草稿", Sign: Pen, rows: agentDraftRows, failure: ({ state }) => state.agentDrafts.unread },
  { name: "每晚整理出新知识", Sign: Moon, rows: (app) => app.acts.pagesNow().flatMap((page2) => page2.todo(app)), failure: (app) => foundIn3(app)?.failure ?? null, isUnheard: (app) => foundIn3(app)?.value === null }
];
var rowsFor = (app) => KINDS5.flatMap(({ name, Sign, rows }) => saidOr(app, name, () => rows(app), []).map((row) => ({ ...row, name, Sign })));
var isUnheard = (app) => KINDS5.some((kind) => kind.isUnheard?.(app));
var notRead = (app) => KINDS5.flatMap(({ name, failure }) => {
  const why = failure(app);
  return why ? [{ name, failure: why }] : [];
});

// src/view/todo/list.ts
function Todo({ app }) {
  const { state, acts } = app;
  const [rows, unread3, beside2] = [rowsFor(app), notRead(app), state.beside.at(-1)];
  const open = state.open ?? (beside2 && keyOfBeside(beside2));
  return fe`
    ${unread3.map(({ name, failure }) => fe`
      <${Problem} key=${name} what=${`没读到“${name}”`} why=${failure.text}><button class="btn sm" disabled=${state.refreshing} onClick=${acts.refresh}>${state.refreshing ? "正在读取…" : "重新读取"}</button><//>`)}
    ${rows.length === 0 && unread3.length === 0 && (isUnheard(app) ? fe`<${Waiting} rows=${2} what="等你的事" />` : fe`<${Nothing} title="现在没有等你的事" />`)}
    ${rows.map((row) => fe`<${TodoItem} key=${row.id} row=${row} isOn=${row.id === open} now=${state.now} later=${acts.later} />`)}`;
}
function TodoItem({ row, isOn, now, later }) {
  const { id, name, Sign, lead, title, sub, at, words, note: note2, act: { act, isMain, isBusy, going = "正在发…", rests, ...button }, more, open } = row;
  const settled2 = useSettled([title, sub, words, button.name].join("\n"), later);
  const isResting = rests !== void 0 && settled2.rests !== null;
  const press = () => {
    if (rests === void 0 || settled2.isStill()) act();
  };
  const main = fe`<button class=${`btn sm ${isMain ? "pri" : ""}`} disabled=${isBusy || isResting} onClick=${press}>${isBusy ? going : settled2.rests === "changed" && rests ? rests : button.name}</button>`;
  const [about, warning] = [[at === void 0 ? "" : ago(at, now), sub].filter(Boolean).join(" · "), note2 && fe`<span class="warnfg">${note2}</span>`];
  const given = { id, isOn, open, title, sub: about, items: more && more.length > 0 ? () => more : void 0, acts: main, below: warning };
  const sign = lead ?? fe`<span class="todo-sign" title=${name}><${Sign} /></span>`;
  return fe`<div ref=${settled2.at}>${words === void 0 ? fe`<${Row} ...${given} is="" lead=${sign} />` : fe`<${Row} ...${given} isStacked lead=${sign} whole=${words} />`}</div>`;
}

// src/view/shell/top.ts
var NEWS = "有新的";
function toBeside(event) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!step || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const tabs = [...event.currentTarget.querySelectorAll("[role=tab]")];
  const at = tabs.indexOf(event.target);
  const next = at === -1 ? void 0 : tabs.at((at + step) % tabs.length);
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.click();
}
function Top({ app, shown: shown3 }) {
  const { state, acts } = app;
  const count = rowsFor(app).length;
  const needsLook = acts.pagesNow().flatMap((page2) => page2.settings?.needsLook(state) ? [page2.settings.name] : []);
  const words = needsLook.length > 0 ? `${SETTINGS}：${needsLook.join("、")}还要登录` : SETTINGS;
  const tab = (id, label, sign = null) => {
    const isOn = shown3 === id;
    return fe`<button key=${id} role="tab" aria-selected=${isOn} class=${isOn ? "on" : ""} onClick=${() => isOn && areListsHidden() ? acts.closeRight() : acts.showPage(id)}>${label}${sign}</button>`;
  };
  const dot = fe`<i class="unseen" role="img" aria-label=${NEWS} title=${NEWS}></i>`;
  return fe`
    <div class="row top">
      <div class="tabs grow" role="tablist" aria-label="团队会话" onKeyDown=${toBeside}>
        ${tab("sessions", "会话")}${acts.pagesNow().map((page2) => tab(page2.id, page2.name, saidOr(app, `“${page2.name}”的点`, () => page2.hasDot(state), false) && dot))}${tab("todo", "待办", count > 0 && fe`<span class="n" aria-label=${`${count} 件`}>${count}</span>`)}
      </div>
      <button class="icon" title="刷新" aria-label="刷新" aria-busy=${state.refreshing} disabled=${state.refreshing} onClick=${acts.refresh}>
        ${state.refreshing ? fe`<span class="spin quiet"></span>` : fe`<${Again} />`}</button>
      <button class=${`icon ${state.inSettings ? "on" : ""}`} title=${words} aria-label=${words} aria-pressed=${state.inSettings} onClick=${acts.toggleSettings}><${Gear} />${needsLook.length > 0 && fe`<i class="unseen in-icon"></i>`}</button>
    </div>`;
}

// src/view/session-circle/box-left.ts
function BoxesLeft({ app: { state: { circle, beside: beside2 }, acts } }) {
  const [first2, ...more] = circle.ready.filter(({ id, state }) => state !== "sent" && state !== "sending" && beside2.at(-1)?.id !== id);
  if (!first2) return null;
  const how = first2.state === "ready" ? "备好了，还没发" : first2.state === "unsure" ? "不确定送到没有" : "没送到";
  return fe`
    <div class="note plain mt8 row gap6" role="status">
      <span class="grow anywhere">框里的话${how}：${first2.title}${more.length > 0 && `，另外还有 ${more.length} 段`}</span>
      <button class="link" onClick=${() => acts.openBox(first2.id)}>${first2.state === "ready" ? "去发" : "去看看"}</button>
      <button class="link" onClick=${() => acts.dropBox(first2.id)}>不发了</button>
    </div>`;
}

// src/view/session-circle/box.ts
var keyOf2 = ({ kind, id }) => `${kind} ${id}`;
var isSaid = ({ kind, text }) => kind === SAID3 && Boolean(text);
function Box({ app, id }) {
  const { state: { circle } } = app;
  const ready = circle.ready.find((one) => one.id === id);
  if (!ready) return fe`<${BesideHead} app=${app} title="发出去了" /><div class="body"><${Empty} title="这里没有要发的">在“我的”里找到那个会话，看它做到哪了。<//></div>`;
  return fe`<${Open} key=${id} app=${app} ready=${ready} />`;
}
function Open({ app, ready }) {
  const { acts, state: { circle } } = app;
  const { id, goes, along, words, state } = ready;
  const field = Q(null);
  K(() => {
    field.current?.focus();
    if (!Object.values(app.state.mine).some(({ value }) => value)) void acts.readMine();
  }, []);
  const isGoing = state === "sending" || circle.doing.includes(`send ${id}`);
  const isMoving = circle.doing.includes(`box ${id}`);
  const isNew = goes.to === "new";
  const agent = isNew ? goes.start.agent : goes.place.agent;
  const isMaybeThere = state === "unsure" && !isNew;
  const canSend2 = words.trim() !== "" && !isGoing && !isMoving && !(isNew && !goes.start.workspace);
  const onKey = (event) => {
    if (!sendsOn(event)) return;
    event.preventDefault();
    if (canSend2) acts.sendBox(id);
  };
  return fe`
    <${BesideHead} app=${app} title=${ready.title} mark=${fe`<span class="tool big"><${AgentMark} agent=${agent} /></span>`} sub="还没发，看一眼再发"
      actions=${fe`<button class="btn sm ghost" disabled=${isGoing} onClick=${() => acts.dropBox(id)}>不发了</button>`} />
    <div class="body">
      <${Where2} app=${app} ready=${ready} isGoing=${isGoing || isMoving} />
      ${along.some((one) => !isSaid(one)) && fe`
        <div class="along mt12">
          ${along.filter((one) => !isSaid(one)).map((one) => fe`
            <span class="tagalong" key=${keyOf2(one)} title=${one.about}>
              <span class="cut">${one.name}</span>${one.mark && fe`<b>${one.mark}</b>`}
              ${!one.stays && fe`<button aria-label=${`不带 ${one.name}`} title="不带" disabled=${isGoing} onClick=${() => acts.changeBox(id, { along: along.filter((other) => other !== one).map(keyOf2) })}>×</button>`}
            </span>`)}
        </div>`}
      <textarea class="input msg mt8" rows="6" aria-label="发话" ref=${field} readonly=${isGoing} value=${words}
        onInput=${(event) => acts.typeInBox(id, event.currentTarget.value)} onKeyDown=${onKey}></textarea>
      ${along.filter(isSaid).map((one) => fe`<div class="quote mt8" key=${keyOf2(one)}><b>${one.name}</b>：<span class="words">${one.text}</span></div>`)}
      ${(state === "failed" || state === "unsure") && ready.why && fe`<div class=${`note mt8 ${state === "failed" ? "danger" : "warn"}`} role="alert"><b>${state === "failed" ? "没送到" : "不确定送到没有"}</b>：${ready.why}${isMaybeThere && `。${HEARD_TWICE}`}</div>`}
      <div class="row gap6 mt8">
        <span class="tiny muted grow hint">${isGoing ? "正在送……" : isNew && !goes.start.workspace ? "先选一个工作区" : SENDS}</span>
        <button class="btn pri sm" disabled=${!canSend2} onClick=${() => acts.sendBox(id)}>${isGoing ? "正在送…" : state === "ready" ? "发送" : isMaybeThere ? "再发一次" : "重试"}</button>
      </div>
      <div class="tiny muted mt8">点了发送，${isNew ? "新会话才启动，" : ""}Orca 的${isNew && goes.start.way === "terminal" ? "终端" : "聊天"}会到前面来，话已经在里面。</div>
    </div>`;
}
function Where2({ app, ready: { id, goes }, isGoing }) {
  const { acts, state } = app;
  const isNew = goes.to === "new";
  const [isPicking, setPicking] = G(isNew && !goes.start.workspace);
  K(() => {
    if (isPicking) void acts.readWorkspaces("");
  }, [isPicking]);
  const others = Object.values(state.records).filter((rec) => rec.mine && rec.own && rec.state !== "closed" && !(goes.to === "place" && goes.place.title === rec.title)).toSorted((one, other) => other.updatedAt - one.updatedAt).slice(0, 12);
  const pick = (event) => {
    const { value } = event.currentTarget;
    const rec = others.find(({ key }) => key === value);
    if (rec) acts.changeBox(id, { into: intoRec(rec) });
    else if (value === "new" && !isNew) acts.changeBox(id, { into: "new" });
  };
  return fe`
    <div class="row gap6 wrap">
      <span class="small muted">发到</span>
      <select class="input grow" aria-label="发到哪个会话" disabled=${isGoing} value=${isNew ? "new" : "place"} onChange=${pick}>
        ${goes.to === "place" && fe`<option value="place">「${goes.place.title}」</option>`}
        <option value="new">一个新的会话</option>
        ${others.map((rec) => fe`<option key=${rec.key} value=${rec.key}>「${rec.title}」· ${rec.agent.name}</option>`)}
      </select>
      ${isNew && fe`<button class="btn sm" aria-expanded=${isPicking} disabled=${isGoing} onClick=${() => setPicking(!isPicking)}>交给 ${goes.start.agent.name} ▾</button>`}
    </div>
    ${isNew && isPicking && fe`<${StartPicker} app=${app} start=${goes.start} pick=${(start2) => acts.changeBox(id, { start: start2 })} />`}`;
}
var intoRec = (rec) => ({
  session: { workspaceId: rec.workspaceId ?? null, agent: rec.agent.kind, sessionId: sourceOf(rec.own.id).id, title: rec.title, hostId: rec.own.hostId }
});
function StartPicker({ app, start: start2, pick }) {
  const { state, acts } = app;
  const { workspace, agent, way, setup } = start2;
  const choices = state.workspaces.value ?? [];
  const at = workspace?.id ?? null;
  const agents = at !== null && state.agents.workspaceId === at ? state.agents.value : null;
  K(() => {
    if (at) void acts.readAgents(at);
  }, [at]);
  const noChat = agents?.find(({ kind }) => kind === agent.kind)?.noChat;
  const shownWay = noChat ? "terminal" : way;
  return fe`
    <div class="card mt8">
      <label class="lbl" for="circle-where">工作区</label>
      <select id="circle-where" class="input" value=${at ?? ""} onChange=${(event) => {
    const one = choices.find(({ id }) => id === event.currentTarget.value);
    if (one) pick({ ...start2, workspace: { id: one.id, name: `${one.project} / ${one.name}` } });
  }}>
        ${!choices.some(({ id }) => id === at) && fe`<option value=${at ?? ""}>${workspace?.name ?? (state.workspaces.reading ? "正在读取……" : "选一个工作区")}</option>`}
        ${choices.map((one) => fe`<option key=${one.id} value=${one.id}>${one.project} / ${one.name}${one.branch && one.branch !== one.name ? `（${one.branch}）` : ""}${one.computer ? ` · ${one.computer}` : ""}</option>`)}
      </select>
      <${Further2} words=${setupWords(setup).join(" · ")}>
        ${agents && fe`
          <${AgentPicker} label="用哪个 AI 工具" fixed="" agents=${agents.map((one) => ({ kind: one.kind, name: one.name, isOwn: false }))} chosen=${agent} setup=${setup} setupOf=${(kind) => kind === agent.kind ? setup : {}}
            modelsOf=${(kind) => state.models[`${kind} ${at}`]} read=${(kind) => at && acts.readModels(at, kind)}
            pick=${(kind, chosen) => {
    const one = agents.find((other) => other.kind === kind);
    if (one) pick({ ...start2, agent: { kind: one.kind, name: one.name }, setup: chosen, way: one.noChat ? "terminal" : way });
  }} />`}
        <div class="lbl">打开方式</div>
        <div class="seg sm" role="radiogroup" aria-label="打开方式">
          ${["chat", "terminal"].map((one) => fe`<button key=${one} role="radio" aria-checked=${shownWay === one} class=${shownWay === one ? "on" : ""} disabled=${one === "chat" && Boolean(noChat)} onClick=${() => pick({ ...start2, way: one })}>${one === "chat" ? "聊天" : "终端"}</button>`)}
        </div>
      <//>
    </div>`;
}

// src/view/joining/other-copy.ts
var nameOf5 = ({ other }) => `${other.from === "folder" ? "从压缩包装的那一份" : "从网址装的那一份"}${other.version && `，${other.version} 版`}`;
var BY_HAND2 = "。也可以在 Orca 左边的“插件”里做";
var NotTaken = ({ failure }) => failure && fe`<${NotDone} what="没有做成" failure=${{ ...failure, text: `${failure.text}${BY_HAND2}` }} />`;
var whereToFind = ({ other }) => /^0\.1\./.test(other.version) ? "点它右上角的齿轮，在“我的电脑”里点“生成登录码”（有的写着“＋ 添加电脑”，点它再选“那台也装了 Orca”）" : "点它右上角的齿轮，在“我的电脑”里点“＋ 添加电脑”，选“那台也装了 Orca”";
function OtherCopyHere({ app: { state: { copies }, acts } }) {
  const { other, isMoving, doing } = copies;
  if (!other) return null;
  if (!other.isConnected && !other.onlyReads) {
    return fe`
      <div class="note plain mt12">Orca 里还装着另一份团队会话（${nameOf5(copies)}），它没有加入团队。两份只留一份。
        <button class="link" disabled=${doing !== null} onClick=${() => acts.turnOffCopy("other")}>停用那一份</button>
        <${NotTaken} ...${copies} />
      </div>`;
  }
  return fe`
    <div class="note info mt12" role="status">
      <b>${other.isConnected ? `这台电脑上已经有一份团队会话连着（${nameOf5(copies)}），两份只留一份。` : `这台电脑上已经有一份团队会话加入了团队（${nameOf5(copies)}），只看同事的，没有连这台电脑。两份只留一份。`}</b>
      <div class="row gap6 mt8"><span class="grow">用原来的：把这一份停用就行。</span><button class="btn sm" disabled=${doing !== null} onClick=${() => acts.turnOffCopy("this")}>${doing === "this" ? "正在停用…" : "停用这一份"}</button></div>
      <div class="row gap6 mt8"><span class="grow">换到这一份：还是你，共享过的会话都在。</span><button class="btn sm" aria-expanded=${isMoving} onClick=${acts.moveHere}>${isMoving ? "收起" : "换过来"}</button></div>
      ${isMoving && fe`
        <ol class="small mt8" style="margin-bottom:0;padding-left:18px">
          <li><button class="link" disabled=${doing !== null} onClick=${acts.showOtherCopy}>打开原来的那份</button>，${whereToFind(copies)}，再点“复制”。</li>
          <li class="mt4">回到这里，贴到下面“${LINK_FIELD}”里，点“加入”。</li>
          <li class="mt4">加入以后，最上面会有“停用那一份”，点一下就换好了。</li>
        </ol>
        <div class="tiny muted mt4">Orca 给每一份各锁着一个登录，互相读不到，所以要你自己带过来。</div>`}
      <${NotTaken} ...${copies} />
    </div>`;
}
function BothConnected({ app: { state: { copies }, acts } }) {
  if (!copies.other?.isConnected) return null;
  return fe`
    <div class="bars"><div class="bar" role="status">
      <b>另一份团队会话（${nameOf5(copies)}）也连着这台电脑，两份只留一份。</b>留这一份就 <button class="link" disabled=${copies.doing !== null} onClick=${() => acts.turnOffCopy("other")}>${copies.doing === "other" ? "正在停用…" : "停用那一份"}</button>
      <${NotTaken} ...${copies} />
    </div></div>`;
}

// src/view/joining/come-back.ts
var RELOGIN = "设置 → 团队 → 成员";
var inShell = (name) => /^[\p{L}\p{N}_-]+$/u.test(name) ? name : /["$`\\%!^&|<>]/.test(name) || !name ? "" : `"${name}"`;
function onServer(name, isAlone) {
  return {
    text: `${isAlone ? "你是唯一的管理员，没有别人能给你重新登录码" : "你自己就是管理员，又没有别的管理员能帮你"}：在团队服务器上运行这一行${inShell(name) ? "" : "（最后两个字换成你的名字）"}，把它给的码贴到下面。不用 Docker 的，在服务器程序的文件夹里运行 DATA=<数据文件夹> node server/relogin.mjs ${inShell(name) || "名字"}。`,
    copies: { name: "复制命令", words: `docker exec team-sessions node server/relogin.mjs ${inShell(name) || "名字"}` },
    isForAdmins: true
  };
}
function waysBack({ name, isAdmin: isAdmin2, admins, others }) {
  if (!name) return [onServer(name, false)];
  const ask = `我是${name}，团队会话登录不了了。请在“${RELOGIN}”里点我那一行的 ⋯，选“重新登录码”，把生成的那一段发给我。`;
  const whom = admins && admins.length > 0 ? `管理员 ${admins.slice(0, 3).join("、")}` : "管理员";
  const isAlone = isAdmin2 && admins?.length === 0;
  return [
    ...others.length > 0 ? [{ text: `在你另一台还登录着的电脑（${others.slice(0, 3).join("、")}）上，点“设置 → 我的电脑 → 添加电脑”，把那里给的一串贴到下面。` }] : [],
    ...isAlone ? [] : [{ text: `请${whom}给你“重新登录码”，把收到的贴到下面。`, copies: { name: "复制一句话发给管理员", words: ask } }],
    ...isAdmin2 ? [onServer(name, isAlone)] : []
  ];
}
var placeOf4 = (server) => server.replace(/^https?:\/\//i, "");

// src/view/joining/back.ts
function ComeBack({ app: { acts }, before }) {
  const [isAll, setAll] = G(false);
  const ways = waysBack(before);
  const [first2, ...rest] = ways[0].isForAdmins && !before.isAdmin ? [null, ...ways] : ways;
  const line = ({ text, copies }) => fe`
    <div class="mt4" key=${text}>${text}
      ${copies && fe`<div class="row gap6 mt4 wrap"><button class="btn sm" onClick=${() => acts.copied(copy(copies.words))}>${copies.name}</button>${/^docker/.test(copies.words) && fe`<code class="mono small anywhere">${copies.words}</code>`}</div>`}
    </div>`;
  return fe`
    <div class="note plain mt12">
      <b>你以前在这台电脑上用过${before.name && `，名字是「${before.name}」`}，服务器是 ${placeOf4(before.server)}。</b>
      ${first2 ? line(first2) : fe`<div class="mt4">照下面写的弄到一串，贴进去就回来了。</div>`}
      ${rest.length > 0 && (isAll ? rest.map((one) => line(one)) : fe`<button class="link mt4" onClick=${() => setAll(true)}>${rest.every((one) => one.isForAdmins) ? "我自己就是管理员" : "还有别的办法"}</button>`)}
    </div>`;
}

// src/view/joining/what-it-does.ts
function WhatItDoes2() {
  const [isOpen3, setOpen] = G(false);
  return fe`
    <button class="fold mt8" aria-expanded=${isOpen3} onClick=${() => setOpen(!isOpen3)}><span class="tri" aria-hidden="true">${isOpen3 ? "▾" : "▸"}</span><span>它会读什么、传什么、做什么</span></button>
    ${isOpen3 && fe`
      <div class="card mt4">
        <div class="small">连接只是让你自己在这里看得到这台电脑上的会话。你不点“共享”，哪个会话都不会上传。连接以后，这台电脑上的一个后台程序会：</div>
        <div class="kv mt8">
          <span>会读</span><span>这台电脑上你和各种 AI 工具（Claude、Codex、Gemini 等，Orca 认得的都算）的会话，和 Orca 说的它们是在运行、在等你，还是只是开着。你把会话接到飞书机器人以后，还会读项目里的 .env 文件、这些工具记着的账号和密钥：只用来把它们从发到飞书的话里去掉，本身不上传。</span>
          <span>会传</span><span><b>只有你点了“共享”的会话</b>，原样传：对话里出现过的密码，看得到它的同事也看得到。没共享的会话不会存到服务器：只有你在一台电脑上看另一台（SSH、WSL，或者另外装了 Orca 的）的会话时，标题、文件夹、分支这些才经过服务器转给你自己的面板，说了什么，你点开才转，都不保存。只有一种会留下：你把会话接到自己的飞书机器人以后，在飞书里问的和答的，服务器留 30 天，在面板里只有你看得到。服务器还知道这台电脑叫什么、连着没有，装了哪些团队的技能；插件出错时，哪一步出错、为什么、各是哪一版。</span>
          <span>会做</span><span>你选了“还能往里发话”的同事发来的话，会直接进那个会话，它的 AI 工具就在这台电脑上动手；是 Claude 或 Codex 的、又没开着，会先在这台电脑上打开它。他们也能看那个会话文件夹里的文件，放密钥的除外。</span>
        </div>
      </div>`}`;
}

// src/view/joining/where-from.ts
var WhereFrom = ({ wasHere }) => fe`
  <dl class="join-from">
    <dt>自己的另一台电脑</dt><dd>在已经登录的那台上点 齿轮 → 我的电脑 → 添加电脑，选“那台也装了 Orca”。</dd>
    <dt>第一次加入</dt><dd>让管理员点 齿轮 → 团队 → 邀请同事，把那一串发给你。</dd>
    ${wasHere && fe`<dt>以前加入过</dt><dd>没有别的电脑登录着的，让管理员点 齿轮 → 团队 → 成员，在你那一行的 ⋯ 里点“重新登录码”，发给你。</dd>`}
  </dl>`;

// src/view/joining/whose.ts
function Whose({ app: { state, acts }, unsure: { name, server, connect } }) {
  const { busy, failure } = state.join;
  return fe`
    <div class="pane"><div class="body"><div class="join">
      <h1>这是 ${name} 的登录</h1>
      <div>刚才那个码是给 ${name} 的（${placeOf4(server)}），和填的名字不一样。你是 ${name} 吗？</div>
      <div class="small muted">现在还什么都没做：点“我是 ${name}”以后，才${connect ? "连接这台电脑、读上面的会话" : "用这个身份打开团队的会话"}。不是你的话，点“不是我”，再告诉发码的人贴错了。</div>
      ${failure && fe`<${Problem} what="没有成功" why=${failure.text} />`}
      <div class="row gap6 wrap">
        <button class="btn pri" disabled=${busy} onClick=${() => void acts.settleLogin(true)}>我是 ${name}</button>
        <button class="btn" disabled=${busy} onClick=${() => void acts.settleLogin(false)}>不是我</button>
      </div>
    </div></div></div>`;
}

// src/view/screens/join.ts
function Join({ app }) {
  const { state, acts } = app;
  const { server, connect, busy, failure, pasted, isApart, whose: whose3, code, reach } = state.join;
  const { problem: reason, before, unsure } = state.status.value;
  const isElsewhere = Boolean(state.copies.other?.isConnected || state.copies.other?.onlyReads);
  if (unsure) return fe`<${Whose} app=${app} unsure=${unsure} />`;
  const lacking = missing(state.join);
  const isUnderstood = code !== "" && !isApart;
  const isGuessed = isUnderstood && !invitationIn(pasted);
  const isPasted = isUnderstood && !isGuessed;
  const onPaste = (event) => {
    const found2 = invitationIn(event.clipboardData?.getData("text") ?? "");
    if (!found2) return;
    event.preventDefault();
    if (isApart) acts.setJoin(found2);
    else acts.takeLink(event.clipboardData.getData("text").trim());
    onceDrawn(() => document.getElementById("join-name")?.focus());
  };
  const onKey = (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    if (lacking.length > 0) document.getElementById(`join-${lacking[0].key}`)?.focus();
    else void acts.join();
  };
  const field = (key) => ({
    id: `join-${key}`,
    class: "input",
    value: state.join[key],
    onPaste,
    onKeyDown: onKey,
    onInput: (event) => acts.setJoin({ [key]: event.target.value })
  });
  const choice = (value, title, about) => fe`<${Choice} on=${connect === value} title=${title} about=${about} onPick=${() => acts.setJoin({ connect: value })} />`;
  return fe`
    <div class="pane"><div class="body"><div class="join">
      ${isElsewhere && fe`<${OtherCopyHere} app=${app} />`}
      <div><h1>加入团队</h1><div class="small muted">加入后能看到同事的 AI 在做什么，也能把自己的会话共享出去。</div></div>
      ${!isElsewhere && fe`<${OtherCopyHere} app=${app} />`}
      ${reason && fe`<${Hint} tone="warn"><span role="alert">${reason}</span><//>`}
      ${before && !isElsewhere && !isPasted && fe`<${ComeBack} app=${app} before=${before} />`}

      ${isApart ? fe`
        <div class="u-field"><label class="u-label" for="join-server">${SERVER_FIELD}</label><input placeholder="https://sessions.example.com" ...${field("server")} /></div>
        <div class="u-field"><label class="u-label" for="join-code">${CODE_FIELD}</label><input placeholder="粘贴收到的码，整段也行" aria-describedby="join-code-from" ...${field("code")} />
          <div id="join-code-from" class="small muted">用登录码、重新登录码的，填你原来的名字。 <button class="link" onClick=${() => acts.fillApart(false)}>只贴一串</button></div></div>` : fe`
        <div class="u-field"><label class="u-label" for="join-link">贴上${LINK_FIELD}</label>
          <textarea id="join-link" class="input mono" rows="3" placeholder="把收到的链接或者整段话贴在这里" aria-describedby="join-link-from" value=${pasted} onPaste=${onPaste} onKeyDown=${onKey}
            onInput=${(event) => acts.takeLink(event.target.value)}></textarea>
          <div id="join-link-from" class="small">
            ${isGuessed ? fe`<${Seen} is="unsure" title=${`会用在你以前在的 ${placeOf4(server)}`}>这一串里没有服务器地址。点“加入”才发过去；不是那里的码，就点“分开填”写上地址。<//>` : isUnderstood && reach === "asking" ? fe`<${Seen} is="unsure" title=${`正在连 ${placeOf4(server)}……`}><//>` : isUnderstood && reach !== null && typeof reach === "object" ? fe`<${Seen} is="wrong" title=${`连不上 ${placeOf4(server)}`}>${reach.text}<//>` : isUnderstood ? fe`<${Seen} is="ok" title=${`连上了：${placeOf4(server)}`}>${whose3 && fe`这是 <b>${whose3.name}</b> 的登录。你是 ${whose3.name} 就接着点下面，名字沿用原来的。不是的话先别点：码贴错了，请告诉发给你的人。`}<//>` : pasted.trim() ? fe`<${Seen} is="wrong" title="认不出这一串">要整段复制：是一个带 /join# 的链接，或者写着“${SERVER_FIELD}”和“邀请码”的几行字。<//>` : !before?.name && fe`<${WhereFrom} wasHere=${Boolean(before)} />`}
            ${(!isUnderstood || isGuessed) && fe` <button class="link" onClick=${() => acts.fillApart(true)}>分开填</button>`}
          </div></div>`}
      ${isUnencrypted(server) && (isApart || code !== "") && fe`<${Hint} tone="warn"><span role="alert"><b>这个地址没有加密。</b>会话内容在网络上可能被别人看到，最好用 https 开头的地址。</span><//>`}
      ${!whose3 && fe`<div class="u-field"><label class="u-label" for="join-name">${NAME_FIELD}</label><input placeholder="同事看到的名字，比如：小李" maxlength="40" ...${field("name")} /></div>`}

      <div class="u-field"><div class="u-label">这台电脑</div>
        <div role="radiogroup" aria-label="这台电脑">
          ${choice(true, "连接这台电脑", "你的会话会出现在“我的”里，可以共享给同事，也能接管同事的会话。")}
          ${choice(false, "先不连电脑", "只看同事的会话。以后可以在“设置 → 我的电脑”里再连。")}
        </div>
        ${connect && fe`<${WhatItDoes2} />`}</div>
    </div></div>
    <div class="foot"><div class="join">
      ${failure && fe`<${Problem} what="没有加入" why=${failure.text} />`}
      <div class="row gap6">
        <button class="btn pri" disabled=${lacking.length > 0 || busy} onClick=${() => acts.join()}>${busy ? "正在加入…" : whose3 ? `我是 ${whose3.name}，登录` : "加入"}</button>
        ${lacking.length > 0 && fe`<span class="small muted">还没填：${lacking.map((one) => one.label).join("、")}</span>`}
      </div>
      <div class="small muted mt4">插件出错时，会把哪一步出错、为什么、版本报给你们团队自己的服务器，方便查。不报会话内容、标题、路径。</div>
    </div></div></div>`;
}
function Seen({ is, title, children }) {
  return fe`
    <div class="row gap6 join-seen" role=${is === "wrong" ? "alert" : "status"}><span class=${is === "ok" ? "okfg" : is === "wrong" ? "dangerfg" : "muted"}>${is === "ok" ? fe`<${Check} />` : fe`<${Alarm} />`}</span>
      <div class="grow"><div class="anywhere">${title}</div>${children && fe`<div class="muted anywhere">${children}</div>`}</div></div>`;
}

// src/view/feishu/bot/in-session.ts
function AnswersIn({ app, rec }) {
  const { state, acts } = app;
  const groups = state.pageStates.feishu?.bots?.todo.groups ?? [];
  const its = groups.filter(({ by }) => by && (rec.id && by.key === rec.id || rec.own && by.isMine && by.here === rec.own.id));
  if (its.length === 0) return null;
  const [{ bot, name, id }] = its;
  const show = () => acts.openBeside({ page: "feishu", ...its.length > 1 ? { kind: KINDS2.bot, id: bot.id } : { kind: KINDS2.place, id } });
  return fe`<div class="mt4"><button class="chip" title=${`群里 @${bot.name}，由它来答。和共享给谁没有关系`} onClick=${show}>在飞书的「${name || "一个群"}」${its.length > 1 ? `等 ${its.length} 个群` : ""}里答</button></div>`;
}

// src/view/logic/questions.ts
var questionsIn = (exchanges) => exchanges.flatMap(({ id, at, said }) => {
  if (said.kind !== "person") return [];
  const words = said.parts.map((part) => part.kind === "words" ? part.text : "").join(" ").replace(/\s+/g, " ").trim();
  return [{ id, at, who: said.isMe ? "我" : said.name, text: words || "一张图片" }];
});
var currentOf = (questions, at) => questions.findLastIndex((question) => question.at <= at);
var MOST_MARKS2 = 20;
function marked2(questions, current) {
  if (questions.length <= MOST_MARKS2) return questions;
  const last = questions.length - 1;
  const chosen = new Set(Array.from({ length: MOST_MARKS2 }, (_2, nth) => Math.round(nth * last / (MOST_MARKS2 - 1))));
  if (current > 0 && !chosen.has(current)) {
    chosen.delete([...chosen].filter((nth) => nth !== 0 && nth !== last).reduce((near, nth) => Math.abs(nth - current) < Math.abs(near - current) ? nth : near));
    chosen.add(current);
  }
  return questions.filter((_2, nth) => chosen.has(nth));
}

// src/view/logic/recall.ts
function saidBy2(me, isOwner, turns, outgoing) {
  const mine = turns.filter((turn) => isSaidBy(turn, me, isOwner)).map(({ text, cut }) => ({ text, ...cut && { of: cut.of } }));
  return [...mine, ...outgoing.map((text) => ({ text }))].filter(({ text }, at, all) => text.trim() !== "" && text !== all[at - 1]?.text);
}
function recall(said, draft, now, key) {
  const isActive = now !== null && now.text === draft;
  if (!isActive && (key === "ArrowDown" || draft !== "")) return null;
  const nth = isActive ? now.nth + (key === "ArrowUp" ? -1 : 1) : said.length - 1;
  if (said[nth] !== void 0) return { now: { nth, text: said[nth].text }, draft: said[nth].text, ...said[nth].of && { of: said[nth].of } };
  return key === "ArrowDown" ? { now: null, draft: "" } : null;
}
var isAtEdge = ({ value, selectionStart, selectionEnd }, key) => key === "ArrowUp" ? !value.slice(0, selectionStart).includes("\n") : !value.slice(selectionEnd).includes("\n");

// src/view/screens/composer.ts
var isOnlyFiles = (given) => Boolean(given && given.types.includes("Files") && !given.types.includes("text/plain"));
function Composer({ app: { state, acts }, rec, opened: opened4, field, said }) {
  const recalled = Q(null);
  const id = readAs(rec);
  if (!id || !rec.composer) return null;
  const draft = draftIn(state.drafts, rec);
  const queues = goesToQueue(state.queue.value, rec.state);
  const box = boxOf({ ...rec, composer: rec.composer, inChat: rec.inChat || isInChat(state.queue.value), queues, waitsForOwner: waitsForOwner(state.queue.value) }, draft);
  if (box.kind === "none") return fe`<div class="small muted anywhere only">${box.text}</div>`;
  const note2 = draftNote(opened4.fromBefore ? draftOpened(draft) : draftTyped(draft));
  const mayGoNow = isTold(state.queue.value) && rec.state !== "waiting" && !waitsForOwner(state.queue.value);
  const isTooLong = tooLong(draft);
  const seenBy2 = opened4.knowsWhoSees && wasPrivate(state.drafts, rec) ? seenByMany(rec, state.people) : "";
  const send = (now = false) => {
    if (now) acts.sendNow();
    else acts.send();
    field.current?.focus();
  };
  const onKey = (event) => {
    const { key, shiftKey, altKey, ctrlKey, metaKey, isComposing } = event;
    const isNow = mayGoNow && sendsNowOn(event);
    if (isNow || sendsOn(event)) {
      event.preventDefault();
      return isNow && draft.trim() === "" ? acts.queue.sendFirstNow() : send(isNow);
    }
    if (key !== "ArrowUp" && key !== "ArrowDown" || shiftKey || altKey || ctrlKey || metaKey || isComposing) return;
    const box2 = event.currentTarget;
    const found2 = isAtEdge(box2, key) ? recall(said(), draft, recalled.current, key) : null;
    if (!found2) return;
    event.preventDefault();
    const callBack = (words) => {
      recalled.current = found2.now && { ...found2.now, text: words };
      acts.typeDraft(words);
      box2.setSelectionRange(words.length, words.length);
    };
    if (!found2.of) return callBack(found2.draft);
    void acts.wholeOf(found2.of).then((words) => {
      if (words !== null && box2.isConnected && box2.value === draft) callBack(words);
    });
  };
  const onPaste = (event) => {
    if (isOnlyFiles(event.clipboardData)) acts.wantFiles();
  };
  const place2 = placeWords(state.queue.value, state.status.value?.me?.id ?? "", draft, rec.state);
  return fe`
    <div class="tiny muted hint" title=${box.about || void 0}>${note2}${place2 ? fe`<b>${place2}</b> ` : ""}${box.line}${!rec.id && !passedOnWords(rec) ? "没有共享，只有你自己看得到。" : ""}</div>
    <div class="row gap6 write">
      <textarea class="input msg grow" rows="1" aria-label="发话" placeholder=${box.placeholder} value=${draft} ref=${field}
        onInput=${(event) => acts.typeDraft(event.currentTarget.value)} onKeyDown=${onKey} onPaste=${onPaste}></textarea>
      ${mayGoNow && queues && fe`<button class="btn" title=${`${NOW_HINT}（Ctrl+Shift+Enter）`} disabled=${!canSend(draft)} onMouseDown=${(event) => event.preventDefault()} onClick=${() => send(true)}>立即发送</button>`}
      <button class="btn pri" title="Enter" disabled=${!canSend(draft)} onMouseDown=${(event) => event.preventDefault()} onClick=${() => send()}>发送</button>
    </div>
    ${opened4.wantsFiles && fe`<div class="tiny warnfg" role="alert">这里只能发文字，图片和文件发不过去。${rec.mine ? "要给它看图，到 Orca 里的这个会话贴。" : ""}</div>`}
    ${isTooLong && fe`<div class="tiny dangerfg" role="alert">${isTooLong}</div>`}
    ${seenBy2 && fe`<div class="tiny warnfg" role="alert">这个会话已经共享给${seenBy2}，他们会看到这句。确定要发，再点一次“发送”。</div>`}
    ${draft && state.notKept.includes(draftUnder(state.drafts, rec) ?? id) && fe`<div class="tiny dangerfg" role="alert">这段话没存下来，关掉面板就没了。先复制到别处。</div>`}
    ${box.warning && fe`<div class="tiny warnfg">${box.warning}</div>`}`;
}

// src/view/parts/folded.ts
function opening(name, { folds, onFold }) {
  const isOpen3 = folds[name] ?? false;
  return [isOpen3, (event) => onFold(name, !isOpen3, event.currentTarget.closest("[data-fold]"))];
}
function Folded({ name, head, isWanted = false, folding, children }) {
  const [isOpened, toggle] = opening(name, folding);
  const isOpen3 = isOpened || isWanted;
  return fe`
    <div class="folded" data-fold=${name}>
      <button class="fold" aria-expanded=${isOpen3 ? "true" : "false"} onClick=${toggle}><span class="tri">${isOpen3 ? "▾" : "▸"}</span>${head}</button>
      ${isOpen3 && fe`<div class="inner">${children}</div>`}
    </div>`;
}

// src/view/screens/texts.ts
var has = (text, finding) => finding.trim() !== "" && text.toLowerCase().includes(finding.toLowerCase());
function Rest({ cut, texts }) {
  if (!cut) return null;
  const { left: left2, lost, of } = cut;
  const asked3 = texts.wholes[nameOf3(of)];
  const more = left2 > 0 && !asked3 && fe`<button class="btn sm ghost" onClick=${() => texts.onWhole(of)}>显示全部（还有 ${left2} 个字）</button>`;
  const failed = asked3?.failure && fe`<span class="dangerfg" role="alert">没读到后面的：${asked3.failure.text}</span> <button class="link" onClick=${() => texts.onWhole(of)}>重试</button>`;
  const gone = lost > 0 && (left2 === 0 || asked3?.value) && fe`<span class="muted">后面还有 ${lost} 个字，它的电脑没有传上来</span>`;
  const tooLong2 = left2 > 0 && asked3?.value && fe`<span class="muted">太长了，这里只放得下开头；后面还有 ${left2} 个字</span>`;
  return fe`<div class="rest tiny">${more}${asked3?.reading ? fe`<span class="muted" role="status">正在读取后面的…</span>` : failed}${tooLong2}${gone}</div>`;
}
function useIsCutOff(box, isOpen3, text) {
  const [isCutOff, setCutOff] = G(null);
  K(() => {
    const element = box.current;
    if (!element || isOpen3) return;
    const measure = () => {
      if (element.clientHeight > 0) setCutOff(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const watcher = new element.ownerDocument.defaultView.ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [isOpen3, text]);
  return isCutOff;
}
function openingAll(name, cut, texts) {
  const [isOpen3, toggle] = opening(name, texts);
  return [isOpen3, (event) => {
    if (!isOpen3 && cut && cut.left > 0 && !texts.wholes[nameOf3(cut.of)]) texts.onWhole(cut.of);
    toggle(event);
  }];
}
var allOrLess = (isOpen3, cut) => isOpen3 ? "收起" : `展开全部${cut && cut.left > 0 ? `（还有 ${cut.left} 个字）` : ""}`;
function Code({ name, text, cut, failed = false, texts }) {
  const box = Q(null);
  const [isOpen3, toggle] = openingAll(name, cut, texts);
  const isCutOff = useIsCutOff(box, isOpen3, text);
  return fe`
    <div class="codepiece" data-fold="">
      <pre class=${`code ${failed ? "failed" : ""} ${isOpen3 ? "all" : ""}`} ref=${box}>${plain2(text, texts.sought, texts.onLink)}</pre>
      ${isOpen3 && fe`<${Rest} cut=${cut} texts=${texts} />`}
      ${(isOpen3 || isCutOff || cut && cut.left > 0) && fe`<button class="btn sm ghost" aria-expanded=${isOpen3 ? "true" : "false"} onClick=${toggle}>${allOrLess(isOpen3, cut)}</button>`}
      ${!isOpen3 && cut && cut.left === 0 && fe`<${Rest} cut=${cut} texts=${texts} />`}
    </div>`;
}
function LongWords({ name, text, cut, texts, children }) {
  const box = Q(null);
  const [isOpened, toggle] = openingAll(name, cut, texts);
  const isOpen3 = isOpened || has(text, texts.finding);
  const isCutOff = useIsCutOff(box, isOpen3, text);
  const fits = !isOpen3 && isCutOff === false && !(cut && cut.left > 0);
  return fe`
    <div data-fold=${name}>
      <div class=${isOpen3 ? "" : fits ? "clipped" : "clipped faded"} ref=${box}>${children}</div>
      ${isOpen3 && fe`<${Rest} cut=${cut} texts=${texts} />`}
      ${!fits && fe`<div class="unfold"><button class="btn sm ghost" aria-expanded=${isOpen3 ? "true" : "false"} onClick=${toggle}>${allOrLess(isOpen3, cut)}</button></div>`}
    </div>`;
}

// src/view/screens/no-answer.ts
function NoAnswerView({ piece, agent, texts, now, again }) {
  const { is, next } = whyNot4(piece, now);
  const its = fe`<${Words} text=${piece.text} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${piece.cut} texts=${texts} />`;
  const button = again && fe`<div class="mt4"><button class="btn sm" title="把上一句原样再发一次" onClick=${again}>再发一次</button></div>`;
  if (!is) return fe`<div class="note danger"><b>${agent} 没能回答：</b>${its}${button}</div>`;
  return fe`
    <div class="note danger">
      <div><b>${agent} 没能回答：</b>${is}。</div>
      <div class="mt4">${next}。</div>
      ${button}
      <${Folded} name=${`${piece.id} its words`} head=${fe`<span class="tiny">它的原话</span>`} isWanted=${has(piece.text, texts.finding)} folding=${texts}>${its}<//>
    </div>`;
}

// src/view/screens/conversation.ts
var lit = (text, sought) => markedText(text, sought).map(({ text: words, hit }) => hit ? fe`<mark>${words}</mark>` : words);
var callHas = ({ input, output }, finding) => has(input, finding) || has(output, finding);
var pieceHas = (piece, finding) => piece.kind === "calls" ? piece.calls.some((call) => callHas(call, finding)) : has(piece.text, finding);
function CallView({ call, texts }) {
  const { id, title, about, command, input, inputCut, output, outputCut, failed } = call;
  const head = fe`<b class=${failed ? "bad" : ""}>${title}</b><span class="mono cut" title=${about}>${lit(about, texts.sought)}</span>`;
  return fe`
    <div class="step" ...${menuOn({ kind: "step", command, output, isCut: Boolean(outputCut) })}>${(command !== void 0 || output !== NO_OUTPUT) && fe`<${More} />`}<${Folded} name=${id} head=${head} isWanted=${callHas(call, texts.finding)} folding=${texts}>
      ${input && fe`<${Code} name=${`${id} input`} text=${input} cut=${inputCut} texts=${texts} />`}
      <${Code} name=${`${id} output`} text=${output} cut=${outputCut} failed=${failed} texts=${texts} />
    <//></div>`;
}
function PieceView({ piece, inProcess, ...how }) {
  const { texts } = how;
  if (piece.kind === "text") return fe`<${Markdown} text=${piece.text} cut=${piece.cut} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${piece.cut} texts=${texts} />`;
  if (piece.kind === "failed") return fe`<${NoAnswerView} piece=${piece} agent=${how.agent.name} texts=${texts} now=${how.now} again=${how.again} />`;
  const calls = piece.calls.map((call) => fe`<${CallView} key=${call.id} call=${call} ...${how} />`);
  const open = piece.unfinished && fe`<div class="tiny muted">${piece.unfinished}</div>`;
  if (inProcess || piece.calls.length === 0) return [calls, open];
  return [fe`<${Folded} name=${`${piece.calls[0].id} and after`} head=${workHead(piece.title, piece.failed)} isWanted=${pieceHas(piece, texts.finding)} folding=${texts}>${calls}<//>`, open];
}
var workHead = (title, failed) => fe`${title && fe`<span class="cut" title=${title}>${title}</span>`}${failed && fe`<span class="bad">${failed}</span>`}`;
function SaidView({ id, said, at, texts, now }) {
  const { sought, onLink, finding } = texts;
  if (said.kind !== "person") {
    if (["earlier", "anew", "moved"].includes(said.kind)) return fe`<div class="tiny muted">${said.title}</div>`;
    const [chip, first2] = said.kind === "summary" ? ["摘要", said.title] : [said.title, said.text.trim().split("\n")[0].slice(0, 60)];
    const head = fe`<span class="chip">${chip}</span><span class="cut">${first2}</span>`;
    return fe`
      <${Folded} name=${`${id} said`} head=${head} isWanted=${has(said.text, finding)} folding=${texts}>
        ${said.kind === "summary" ? fe`<${Markdown} text=${said.text} cut=${said.cut} sought=${sought} onLink=${onLink} />` : fe`<div ...${menuOn({ kind: "words", text: said.text, isCut: Boolean(said.cut) })}><${More} /><${Words} text=${said.text} sought=${sought} onLink=${onLink} /></div>`}
        <${Rest} cut=${said.cut} texts=${texts} />
      <//>`;
  }
  const words = said.parts.map((part) => part.kind === "picture" ? fe`<div class="picture">［图片］<span class="tiny">图片不上传，这里看不到</span></div>` : fe`<${Words} text=${part.text} sought=${sought} onLink=${onLink} />`);
  const all = said.parts.flatMap((part) => part.kind === "words" ? [part.text] : []).join("\n");
  return fe`
    <div class="row gap6 said">
      <${Avatar} id=${said.id} name=${said.name} size=${22} />
      <div class="bubble" ...${menuOn({ kind: "words", text: all, isCut: Boolean(said.cut) })}>${all && fe`<${More} />`}
        <div class="row gap6 tiny muted wrap"><b class="who">${said.isMe ? "我" : said.name}</b><span title=${inFull(at)}>${ago(at, now)}</span></div>
        ${said.isLong ? fe`<${LongWords} name=${`${id} words`} text=${all} cut=${said.cut} texts=${texts}>${words}<//>` : words}
      </div>
    </div>`;
}
var NewLine = () => fe`<div class="newline" role="separator" aria-label="以下是新的">以下是新的</div>`;
function ExchangeView({ exchange, newOver, ...how }) {
  const { id, said, at, process, answer, after } = exchange;
  const { agent, texts } = how;
  const pieces = (all, inProcess) => all.map((piece) => fe`<${PieceView} piece=${piece} inProcess=${inProcess} ...${how} />`);
  return fe`
    ${newOver === "turn" && fe`<${NewLine} />`}
    <div class="turn" data-at=${at}>
      <${SaidView} id=${id} said=${said} at=${at} ...${how} />
      ${(process || answer !== null || after.length > 0) && fe`
        <div class="ans">
          ${process && fe`
            <${Folded} name=${`${id} process`} head=${workHead(process.title && `${agent.name} ${process.title}`, process.failed)} isWanted=${process.pieces.some((piece) => pieceHas(piece, texts.finding))} folding=${texts}>${pieces(process.pieces, true)}<//>`}
          ${newOver === "answer" && fe`<${NewLine} />`}
          ${answer && fe`<${Markdown} text=${answer.text} cut=${answer.cut} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${answer.cut} texts=${texts} />`}
          ${pieces(after, false)}
        </div>`}
    </div>`;
}
function Older({ older: { reading, failure, waits }, onOlder }) {
  const button = (words) => fe`<button class="btn sm" onClick=${onOlder}>${words}</button>`;
  if (failure) return fe`<div class="older row gap6 tiny"><span class="cut dangerfg" role="alert" title=${failure.text}>没读到更早的对话：${failure.text}</span>${button("重试")}</div>`;
  if (waits) return fe`<div class="older row gap6 tiny"><span class="muted" role="status">更早的还在传，传到了自己接在这里</span></div>`;
  return fe`<div class="older row gap6 tiny">${reading ? fe`<span class="muted" role="status">正在读取更早的对话…</span>` : button("更早的对话")}</div>`;
}
function Conversation({ shown: shown3, agent, older, isCutOff, replaced, newFrom: newFrom2, hasOutgoing, now, onOlder, onAgain, texts }) {
  const unanswered = hasOutgoing ? null : wordsWithoutAnswer(shown3.exchanges.at(-1));
  return fe`
    ${replaced && fe`<div class="note info" role="status">${REPLACED}</div>`}
    ${shown3.hasOlder && fe`<${Older} older=${older} onOlder=${onOlder} />`}
    ${isCutOff && !shown3.hasOlder && shown3.exchanges.length > 0 && fe`<div class="older tiny muted">更早的没有存：这个会话太长，到了团队服务器的上限。这里从 ${inFull(shown3.exchanges[0].at)} 开始。</div>`}
    ${shown3.nothing && !hasOutgoing && fe`<div class="muted small mt8">${shown3.nothing}</div>`}
    ${shown3.exchanges.map((exchange) => fe`<${ExchangeView} key=${exchange.id} exchange=${exchange} newOver=${newFrom2?.turn === exchange.id ? newFrom2.over : null} agent=${agent} texts=${texts} now=${now} again=${onAgain && unanswered !== null && exchange === shown3.exchanges.at(-1) ? () => onAgain(unanswered) : void 0} />`)}`;
}

// src/view/logic/find.ts
var BLOCKS = ".words, .md p, .md li, .md td, .md th, .md .h, pre";
var TEXTS2 = 4;
function findIn(root, wanted) {
  const find = wanted.trim() ? finder([wanted]) : null;
  return find ? [...root.querySelectorAll(BLOCKS)].flatMap((block2) => rangesIn(block2, find)) : [];
}
function rangesIn(block2, find) {
  const { ownerDocument: page2 } = block2;
  const walker = page2.createTreeWalker(block2, TEXTS2);
  const texts = [];
  let all = "";
  while (walker.nextNode()) {
    const node = walker.currentNode;
    texts.push({ node, from: all.length });
    all += node.data;
  }
  return [...all.matchAll(find)].map(({ index, 0: found2 }) => {
    const range = page2.createRange();
    const [first2, last] = [texts.findLast(({ from: from2 }) => from2 <= index), texts.findLast(({ from: from2 }) => from2 < index + found2.length)];
    range.setStart(first2.node, index - first2.from);
    range.setEnd(last.node, index + found2.length - last.from);
    return range;
  });
}
var spotOf = ({ startContainer, startOffset }) => ({ node: startContainer, offset: startOffset });
function sameOrNext(found2, { node, offset }) {
  const same2 = found2.findIndex(({ startContainer, startOffset }) => startContainer === node && startOffset === offset);
  if (same2 !== -1 || !node.isConnected) return same2;
  const isAfter2 = ({ startContainer, startOffset }) => startContainer === node ? startOffset > offset : Boolean(node.compareDocumentPosition(startContainer) & 4);
  return found2.findIndex(isAfter2);
}
var stepFrom = (at, count, by) => at === -1 ? by === 1 ? 0 : count - 1 : (at + by + count) % count;

// src/view/screens/find.ts
var [ALL2, THIS] = ["found", "found-now"];
function mark(name, ranges) {
  if (typeof Highlight !== "function") return;
  const marks = new Highlight();
  for (const range of ranges) marks.add(range);
  CSS.highlights.set(name, marks);
}
function FindBar({ box, drawn: drawn3, words, hasOlder, handle, onType, onClose, bringUp }) {
  const [bar, input] = [Q(null), Q(null)];
  const [before] = G(() => document.activeElement);
  const found2 = Q([]);
  const spot = Q(null);
  const searched = Q(null);
  const [{ at, count }, setShown] = G({ at: -1, count: 0 });
  const under = () => bar.current ? bar.current.offsetTop + bar.current.offsetHeight : 0;
  const show = (next) => {
    const range = found2.current[next];
    spot.current = range ? spotOf(range) : null;
    mark(THIS, range ? [range] : []);
    setShown({ at: next, count: found2.current.length });
  };
  const step = (by) => {
    if (found2.current.length === 0) return;
    const next = stepFrom(at, found2.current.length, by);
    show(next);
    bringUp(found2.current[next], under());
  };
  handle.current = {
    focus() {
      input.current?.focus();
      input.current?.select();
    },
    close() {
      const range = found2.current[at];
      const around2 = [];
      for (let fold = range?.startContainer.parentElement?.closest("[data-fold]"); fold; fold = fold.parentElement?.closest("[data-fold]")) around2.push(fold.dataset.fold);
      onClose(around2.filter(Boolean));
      if (range?.startContainer.isConnected) bringUp(range, 0);
      const back = before?.isConnected && box.current?.closest(".pane")?.contains(before) ? before : box.current;
      back?.focus({ preventScroll: true });
    }
  };
  K(() => {
    handle.current.focus();
    return () => {
      handle.current = null;
      mark(ALL2, []);
      mark(THIS, []);
    };
  }, []);
  K(() => {
    const body = box.current;
    found2.current = findIn(body, words);
    mark(ALL2, found2.current);
    const isNew = searched.current !== words;
    searched.current = words;
    const kept3 = !isNew && spot.current ? sameOrNext(found2.current, spot.current) : -1;
    const top = body.getBoundingClientRect().top;
    const next = kept3 !== -1 ? kept3 : found2.current.findIndex((range) => range.getBoundingClientRect().bottom >= top);
    show(next === -1 ? found2.current.length - 1 : next);
    if (isNew && found2.current.length > 0) bringUp(found2.current[next === -1 ? found2.current.length - 1 : next], under());
  }, [words, drawn3]);
  const onKey = (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
  };
  const isBlank = words.trim() === "";
  const button = (name, sign, by) => fe`<button class="icon" title=${name} aria-label=${name} disabled=${count === 0} onMouseDown=${(event) => event.preventDefault()} onClick=${() => step(by)}>${sign}</button>`;
  return fe`
    <div class="findbar" role="search" ref=${bar}>
      <div class="row gap4">
        <input type="text" class="grow" aria-label="在对话里找" placeholder="在对话里找" value=${words} ref=${input}
          onInput=${(event) => onType(event.currentTarget.value)} onKeyDown=${onKey} />
        <span class="tiny muted" role="status">${isBlank ? "" : count === 0 ? "没有找到" : `${at + 1}/${count}`}</span>
        ${button("上一处（Shift+Enter）", "↑", -1)}${button("下一处（Enter）", "↓", 1)}
        <button class="icon" title="关掉查找（Esc）" aria-label="关掉查找" onClick=${() => handle.current.close()}><${Cross} /></button>
      </div>
      ${hasOlder && !isBlank && fe`<div class="tiny muted">只找了读出来的部分，往上翻会接着读。</div>`}
    </div>`;
}

// src/view/logic/keys.ts
var isToFind = ({ key, ctrlKey, metaKey, altKey, shiftKey }) => key.toLowerCase() === "f" && (ctrlKey || metaKey) && !altKey && !shiftKey;
function isForBox({ key, ctrlKey, metaKey, altKey, shiftKey, isComposing }) {
  if (isComposing || altKey) return false;
  if (ctrlKey || metaKey) return key.toLowerCase() === "v";
  return key.length === 1 && key !== " " || !shiftKey && (key === "Backspace" || key === "Delete") || shiftKey && key === "Insert";
}
var OWN_KEYS = "input, textarea, select, [contenteditable], [role=menuitem], [role=radio]";
var pageOf = ({ key, ctrlKey, metaKey, altKey, shiftKey }) => ctrlKey || metaKey || altKey || shiftKey ? 0 : key === "PageUp" ? -1 : key === "PageDown" ? 1 : 0;

// src/view/screens/keys.ts
var quietly = { preventScroll: true };
var focusIn = ({ field, box }) => (field.current ?? box.current)?.focus(quietly);
function useSessionKeys(session) {
  const now = Q(session);
  now.current = session;
  K(() => {
    if (!document.activeElement?.matches(OWN_KEYS)) focusIn(now.current);
  }, []);
  K(() => {
    const paneOf = () => now.current.box.current.closest(".pane");
    let isInLists = false;
    const onUse = ({ target }) => {
      const side = target?.closest?.(".pane");
      if (side) isInLists = side !== paneOf();
    };
    const isHere2 = (target) => {
      const [pane, element] = [paneOf(), target];
      const isPages = !pane.contains(element) && element.contains(pane) && (!isInLists || areListsHidden());
      return (pane.contains(element) || isPages) && !document.querySelector("[aria-modal=true], [role=menu]");
    };
    const actOf = (event) => {
      const { box, field, isFinding, onFind, onFound } = now.current;
      const [body, target] = [box.current, event.target];
      if (isToFind(event)) return onFind;
      if (event.key === "Escape" && !event.isComposing) {
        if (isFinding) return onFound;
        return target === field.current && field.current.value !== "" ? () => body.focus(quietly) : null;
      }
      const isFull = target === field.current && target.scrollHeight > target.clientHeight;
      const page2 = target === field.current && !isFull ? pageOf(event) : 0;
      return page2 === 0 ? null : () => {
        body.scrollTop += page2 * (body.clientHeight - 40);
      };
    };
    const onKey = (event) => {
      if (event.defaultPrevented || !isHere2(event.target)) return;
      const act = actOf(event);
      if (act) {
        event.preventDefault();
        event.stopPropagation();
        return act();
      }
      if (isForBox(event) && !event.target.matches(OWN_KEYS)) now.current.field.current?.focus(quietly);
    };
    const onRelease = (event) => {
      if (event.button !== 3 || !isHere2(event.target)) return;
      event.preventDefault();
      now.current.onBack();
    };
    document.addEventListener("pointerdown", onUse, true);
    document.addEventListener("focusin", onUse, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("mouseup", onRelease, true);
    return () => {
      document.removeEventListener("pointerdown", onUse, true);
      document.removeEventListener("focusin", onUse, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mouseup", onRelease, true);
    };
  }, []);
}

// src/view/screens/outgoing.ts
function outgoingOf(app, rec) {
  const { state: { queue, jobs, opened: opened4 } } = app;
  const all = allOutgoingIn(app.state, rec);
  const here = goesToQueue(queue.value, rec.state) && !isAwayFrom(jobs, readAs(rec) ?? "") ? all.filter(({ tone, waits }) => tone !== "going" || waits) : all;
  return here.map((one) => one.tone === "unsure" && opened4 && isStillRead(opened4, one.messageId) ? { ...one, ...LOOKING } : one);
}
var isStillRead = ({ conversation: { value, failure, reading }, lookedFor }, messageId) => !lookedFor.includes(messageId) && (value !== null || reading || failure?.kind === "unreachable");
var mayGoAgain = (app, rec) => isWritable(rec) && allOutgoingIn(app.state, rec).length === 0 && entriesOf(app.state.queue.value).length === 0;
var TONES = { going: "muted", arrived: "okfg", failed: "dangerfg", unsure: "warnfg" };
function OutgoingView({ app: { state, acts }, rec, one, onEdit }) {
  const me = state.status.value.me;
  const { messageId, text, at, tone, note: note2, waits } = one;
  const isStuck = tone === "failed" || tone === "unsure";
  const edit = () => {
    void acts.takeBack(messageId, "to change it");
    onEdit();
  };
  return fe`
    <div class="turn">
      <div class="row gap6 said">
        <${Avatar} id=${me.id} name=${me.name} size=${22} />
        <div class="bubble" ...${menuOn({ kind: "words", text })}><${More} />
          <div class="row gap6 tiny muted"><b class="who">我</b><span>${ago(at, state.now)}</span></div>
          <${Words} text=${text} sought=${[]} onLink=${acts.openLink} />
        </div>
      </div>
      <div class="delivery tiny" role=${isStuck ? "alert" : "status"}>
        <span class=${TONES[tone]}>${note2}</span>
        ${waits && fe`<button class="btn sm" title="放回输入框，不送了" onClick=${() => acts.callOff(messageId)}>不送了</button>`}
        ${isStuck && fe`
          ${isWritable(rec) && fe`
            <button class="btn sm" onClick=${() => acts.sendAgain(messageId)}>${againWords(one)}</button>
            <button class="btn sm ghost" title="把这句放回输入框" onClick=${edit}>编辑</button>`}
          <button class="btn sm ghost" title="把这句从这里去掉" onClick=${() => void acts.takeBack(messageId, "for good")}>删除</button>`}
      </div>
    </div>`;
}

// src/view/screens/questions.ts
var BELOW = 8;
var placeOf5 = ({ at }) => ({ at, offset: -BELOW });
function Questions({ box, timeAt, nearest, questions, isAtEnd, now, onGo, onOlder, onEnd }) {
  const isAt = () => currentOf(questions, isAtEnd ? Infinity : timeAt(BELOW + 1) ?? Infinity);
  const [current, setCurrent] = G(isAt);
  const [shown3, setShown] = G(null);
  const marks = Q(null);
  const latest = Q(isAt);
  latest.current = isAt;
  K(() => setCurrent(latest.current()), [questions, isAtEnd]);
  K(() => {
    const body = box.current;
    const onScroll = () => setCurrent(latest.current());
    body.addEventListener("scroll", onScroll);
    return () => body.removeEventListener("scroll", onScroll);
  }, []);
  if (questions.length < 2) return null;
  const go = (way) => {
    const to = nearest(questions.map(placeOf5), way);
    if (to) onGo(to);
    else if (way === "up") onOlder();
    else onEnd();
  };
  const chosen = marked2(questions, current);
  const reached = chosen.find(({ id }) => id === questions[current]?.id) ?? chosen[0];
  const preview = chosen.find(({ id }) => id === shown3);
  const keepFocus = (event) => event.preventDefault();
  const onKey = (event) => {
    const all = [...marks.current.querySelectorAll("button")];
    const from2 = all.indexOf(event.target);
    const to = { ArrowUp: from2 - 1, ArrowDown: from2 + 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === void 0 || !all[to]) return;
    event.preventDefault();
    all[to].focus();
  };
  return fe`
    <div class="updown">
      <button class="icon" title="上一问" aria-label="上一问" onMouseDown=${keepFocus} onClick=${() => go("up")}>↑</button>
      <button class="icon" title="下一问" aria-label="下一问" disabled=${isAtEnd} onMouseDown=${keepFocus} onClick=${() => go("down")}>↓</button>
    </div>
    <div class="questions" role="toolbar" aria-label="说过的话" aria-orientation="vertical" ref=${marks} onKeyDown=${onKey} onMouseLeave=${() => setShown(null)}>
      ${chosen.map((question) => fe`
        <button key=${question.id} aria-label=${`${question.who}：${question.text.slice(0, 80)}`} aria-current=${question === reached ? "true" : void 0} tabindex=${question === reached ? 0 : -1}
          onMouseEnter=${() => setShown(question.id)} onFocus=${() => setShown(question.id)} onBlur=${() => setShown(null)} onMouseDown=${keepFocus} onClick=${() => onGo(placeOf5(question))}><span class="mark"></span></button>`)}
      ${preview && fe`
        <div class="preview" aria-hidden="true" style=${`top:${(chosen.indexOf(preview) + 0.5) / chosen.length * 100}%`}>
          <div class="row gap6 tiny muted"><b class="who">${preview.who}</b>${ago(preview.at, now)}</div><div class="lines2 anywhere">${preview.text}</div>
        </div>`}
    </div>`;
}

// src/view/screens/queue.ts
var ONE_LINE = 60;
function QueueList({ app, rec }) {
  const box = Q(null);
  const [room, setRoom] = G(0);
  K(() => {
    const place2 = box.current;
    if (!place2) return;
    const look = () => setRoom(place2.clientWidth);
    look();
    if (typeof ResizeObserver === "undefined") return;
    const watching = new ResizeObserver(look);
    watching.observe(place2);
    return () => watching.disconnect();
  }, []);
  return fe`<div ref=${box}><${List} app=${app} rec=${rec} room=${room} /></div>`;
}
function List({ app, rec, room }) {
  const { state: { queue, status, now, jobs, begun }, acts } = app;
  const { value, doing, editing } = queue;
  if (!value || value.kind === "none" || value.kind === "reading") return null;
  const me = status.value?.me;
  if (!me) return null;
  const about = { owner: rec.owner, mine: rec.mine, state: rec.state, agent: rec.agent.name };
  const id = rec.id ?? "";
  const entries = shownEntries(value, isAwayFrom(jobs, id) ? [] : goingIn({ jobs, begun }, id), me, rec.state);
  const first2 = value.kind === "listed" ? value.wentFirst : [];
  const paused = value.kind === "listed" && value.paused !== null;
  if (entries.length === 0 && first2.length === 0 && !paused) return rec.composer?.kind !== "none" && inTerminal(value, about) ? fe`<div class="tiny muted">${inTerminal(value, about)}</div>` : null;
  const saidFirst = fe`<div role="status">${first2.map((one) => fe`<div class="tiny warnfg went" key=${one.id}>${wentFirstWords(one)}</div>`)}</div>`;
  if (entries.length === 0 && !paused) return saidFirst;
  const folded = isFolded(queue, room) && !editing;
  const head = headOf(value, entries.length, folded);
  const why = whyAllWait(value, about);
  return fe`
    <section class="queue" aria-label="排队的消息">
      <div class="row gap6">
        <button class="fold grow" aria-expanded=${folded ? "false" : "true"} onClick=${() => acts.queue.fold(!folded)}>
          <span class="tri">${folded ? "▸" : "▾"}</span><b>${head.title}</b>${head.paused && fe`<span class="cut warnfg">${head.paused}</span>`}
        </button>
        ${value.kind === "listed" && value.mayResume && fe`<button class="btn sm pri" disabled=${Boolean(doing.resume)} onClick=${acts.queue.resume}>继续</button>`}
      </div>
      ${saidFirst}
      ${!folded && fe`
        ${why && fe`<div class="tiny muted">${why}</div>`}
        <${Entries2} app=${app} entries=${entries} about=${about} me=${me.id} now=${now} editing=${editing} />
        ${value.kind === "listed" && value.more && fe`<div class="tiny muted">后面还有 ${value.more} 条，这里没有列出来</div>`}`}
    </section>`;
}
function Entries2({ app, entries, about, me, now, editing }) {
  const [drag, setDrag] = G(null);
  const { queue } = app.acts;
  const drop = () => {
    if (drag && drag.id !== drag.over) queue.move(drag.id, { on: drag.over });
    setDrag(null);
  };
  return fe`
    <ol class="waiting">
      ${entries.map((entry, at) => editing?.id === entry.id ? fe`<li key=${entry.id} class="wait"><${Editor2} app=${app} editing=${editing} /></li>` : fe`<${Entry} key=${entry.id} app=${app} entry=${entry} at=${at} isBehind=${besides(entries, entry.id, "up") !== null} about=${about} me=${me} now=${now} editsOther=${editing !== null}
            isOver=${drag?.over === entry.id && drag.id !== entry.id} onDrag=${(id) => setDrag({ id, over: id })} onOver=${() => drag && setDrag({ ...drag, over: entry.id })} onDrop=${drop} onEnd=${() => setDrag(null)} />`)}
    </ol>`;
}
function Entry({ app: { state, acts: { queue } }, entry, at, isBehind: isBehind2, about, me, now, editsOther, isOver, onDrag, onOver, onDrop, onEnd }) {
  const [open, setOpen] = G(false);
  const { id, may } = entry;
  const words = wordsOf(entry, about);
  const isLong2 = words.length > ONE_LINE || words.includes("\n");
  const note2 = noteOf(entry, about);
  const doing = state.queue.doing[id];
  const busy = Boolean(doing);
  const now_ = nowWords(about.state);
  const tool = (words2, Icon, does, off = false) => fe`<button class="icon" title=${words2} aria-label=${words2} disabled=${busy || off} onClick=${does}><${Icon} /></button>`;
  const onKey = (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (!busy) queue.move(id, event.key === "ArrowUp" ? "up" : "down");
  };
  return fe`
    <li class=${`wait ${isOver ? "over" : ""}`} data-entry=${id} ondragover=${(event) => {
    event.preventDefault();
    onOver();
  }} ondrop=${(event) => {
    event.preventDefault();
    onDrop();
  }}>
      <div class="row gap4">
        ${may.includes("move") ? fe`<button class="icon grip" draggable="true" title="拖动可重新排序，或使用上、下方向键" aria-label="重新排序消息" aria-keyshortcuts="ArrowUp ArrowDown" disabled=${busy} onKeyDown=${onKey} ondragstart=${() => onDrag(id)} ondragend=${onEnd}><${Grip} /></button>` : fe`<span class="grip"></span>`}
        <span class="nth tiny muted">${at + 1}</span>
        <span class="grow cut tiny"><b class="who">${authorOf(entry, me)}</b>${entry.at !== null && fe`<span class="muted"> · ${ago(entry.at, now)}</span>`}</span>
        ${may.includes("move") && isBehind2 && tool("移到最前", ToTop, () => queue.move(id))}
        ${may.includes("edit") && tool("编辑消息", Pen, () => void queue.edit(id), editsOther)}
        ${may.includes("delete") && tool("删除", Bin, () => queue.remove(id))}
        ${may.includes("now") && fe`<button class="btn sm" title=${now_.hint} disabled=${busy || about.state === "waiting"} onClick=${() => queue.sendNow(id)}>${doing === "now" ? "正在送…" : now_.label}</button>`}
      </div>
      <div class=${`said-in ${entry.text === null ? "muted" : ""}`}>
        ${isLong2 ? fe`<button class=${`all ${open ? "words" : "cut"}`} aria-expanded=${open ? "true" : "false"} title=${open ? "收起" : "显示完整消息"} onClick=${() => setOpen(!open)}>${open ? words : words.replace(/\s+/g, " ")}</button>` : fe`<div class="words">${words}</div>`}
      </div>
      ${note2 && fe`<div class=${`tiny ${note2.tone === "danger" ? "bad" : note2.tone === "warn" ? "warnfg" : "muted"}`}>${note2.text}</div>`}
      ${entry.cleaned && may.includes("delete") && fe`<div class="tiny muted">里面有只有那台电脑上才看得到的文件夹，在这里改会把它弄丢，所以不能编辑</div>`}
    </li>`;
}
function Editor2({ app: { acts: { queue } }, editing }) {
  const box = Q(null);
  K(() => {
    box.current?.focus();
    box.current?.setSelectionRange(editing.text.length, editing.text.length);
  }, []);
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      void queue.stopEditing();
    } else if (sendsOn(event)) {
      event.preventDefault();
      void queue.saveEdit();
    }
  };
  return fe`
    <textarea class="input msg" rows="2" aria-label="编辑消息" value=${editing.text} disabled=${editing.saving} ref=${box}
      onInput=${(event) => queue.typeEdit(event.currentTarget.value)} onKeyDown=${onKey}></textarea>
    <div class="row gap6 mt4">
      <span class="tiny muted grow">改完之前，这条和后面的都先等着；两分钟没动就不等了</span>
      <button class="btn sm ghost" disabled=${editing.saving} onClick=${() => void queue.stopEditing()}>取消</button>
      <button class="btn sm pri" disabled=${editing.saving || !editing.text.trim()} onClick=${() => void queue.saveEdit()}>${editing.saving ? "正在保存…" : "保存"}</button>
    </div>`;
}

// src/view/screens/session-head.ts
function SessionHead({ app, rec, children }) {
  const { state, acts } = app;
  const computer = rec.mine ? computerOf(state, rec) : void 0;
  const { title, under } = wordsOf2(rec.space ?? { name: rec.project });
  const where = rec.mine ? [title, under, computer && !isHere(computer) ? computer.name : ""] : [`${rec.owner} 的`, rec.project];
  const facts = [...where, rec.agent.name, rec.mine && isShared(rec) ? sharedWith(rec) : ""].filter(Boolean).join(" · ");
  const more = [
    rec.note && `原名：${rec.title}`,
    rec.space?.folder,
    rec.branch && `分支 ${rec.branch}`,
    shortModel(rec.model),
    rec.messages ? `${rec.messages} 条，命令和它的结果也各算一条` : "",
    `最后更新：${inFull(rec.updatedAt)}（${ago(rec.updatedAt, state.now)}）`
  ].filter(Boolean).join("\n");
  return fe`
    <${DetailHead} title=${titleOf(rec)} tag=${fe`<${StateTag} rec=${rec} />`} meta=${fe`<span title=${more}>${facts}</span>`} back=${acts.closeSession} close=${acts.closeSession}
      acts=${fe`<button class="icon" title="在会话里找字（Ctrl+F）" aria-label="在会话里找字" onClick=${() => acts.find()}><${Search} /></button>${rec.mine ? fe`<${OfOnesOwn} app=${app} rec=${rec} />` : fe`<${OfAColleague} app=${app} rec=${rec} />`}`}>${children}<//>`;
}
function OfAColleague({ app, rec }) {
  const words = talking(app, rec);
  return fe`${words && fe`<${OfferButton} offer=${words} look="pri" />`}<${OfferButton} offer=${takingOver(app, rec)} look=${words ? "" : "pri"} />`;
}
function OfOnesOwn({ app, rec }) {
  const show = showing(app, rec);
  const why = show ? whyNotOpened(rec)?.why : whereElse(app, rec);
  const copy2 = takingOver(app, rec);
  return fe`
    ${show && !why ? fe`<${OfferButton} offer=${show} look="pri" />` : why && fe`<button class="btn sm pri" disabled title=${why}>${IN_ORCA}</button>`}
    ${rec.own && fe`<${OfferButton} offer=${sharing(app, rec)} />`}
    <${MenuButton} label="更多操作" items=${() => [{ label: copy2.name, act: copy2.act }]} />`;
}

// src/view/screens/scrolling.ts
var OLDER_FROM = 600;
var MOST_IN_A_ROW = 4;
var topOf = (element) => element.getBoundingClientRect().top;
var isSeen = (body) => body.clientHeight > 0;
var fromEnd = (body) => body.scrollHeight - body.scrollTop - body.clientHeight;
function heldIn(body, below = 0) {
  const edge = topOf(body) + below;
  let element;
  for (let next = body; next; next = [...next.children].find((child) => child.getBoundingClientRect().bottom > edge)) element = next;
  if (!element || element === body) return null;
  const { top, height } = element.getBoundingClientRect();
  return { element, part: height > 0 ? (edge - top) / height : 0 };
}
function placeOf6(body, held) {
  const turn = held?.element.closest("[data-at]");
  return turn ? { at: Number(turn.dataset.at), offset: topOf(body) - topOf(turn) } : null;
}
function topsOf(places, body) {
  const turns = [...body.querySelectorAll("[data-at]")];
  const [now, edge, end] = [body.scrollTop, topOf(body), Math.max(0, body.scrollHeight - body.clientHeight)];
  return places.map(({ at, offset }) => {
    const turn = turns.findLast((one) => Number(one.dataset.at) <= at);
    return turn ? Math.min(end, Math.max(0, now + topOf(turn) - edge + offset)) : now;
  });
}
function useScrolling({ opened: opened4, oldest, hasOlder, acts }) {
  const box = Q(null);
  const now = Q({ opened: opened4, hasOlder });
  now.current = { opened: opened4, hasOlder };
  const place2 = Q({ oldest: "", fromEnd: 0, held: null });
  const ours = Q(-1);
  const wentTo = Q(null);
  const inARow = Q(0);
  const isByHand = Q(false);
  const note2 = (body) => {
    Object.assign(place2.current, { fromEnd: fromEnd(body), held: heldIn(body) });
    acts.readAt(placeOf6(body, place2.current.held));
  };
  const goTo = (body, top) => {
    if (Math.abs(top - body.scrollTop) < 1) return;
    body.scrollTop = top;
    ours.current = body.scrollTop;
  };
  const keep = (body, isOlder) => {
    const { fromEnd: before, held } = place2.current;
    const end = Math.max(0, body.scrollHeight - body.clientHeight);
    if (now.current.opened.following.atNewest) goTo(body, end);
    else if (held?.element.isConnected) goTo(body, body.scrollTop + topOf(held.element) + held.part * held.element.getBoundingClientRect().height - topOf(body));
    else if (isOlder) goTo(body, Math.max(0, end - before));
  };
  const readOlder = () => {
    const body = box.current;
    const { opened: { following, older, conversation }, hasOlder: isMore } = now.current;
    if (!body || !isSeen(body) || !conversation.value || !isMore || older.reading || older.failure || older.waits || inARow.current === MOST_IN_A_ROW) return;
    if (following.atNewest ? body.scrollHeight > body.clientHeight : body.scrollTop >= OLDER_FROM) return;
    inARow.current++;
    acts.readOlderPage();
  };
  K(() => {
    const body = box.current;
    const isOlder = oldest !== place2.current.oldest && place2.current.oldest !== "";
    place2.current.oldest = oldest;
    if (!body || !isSeen(body)) return;
    if (opened4.place && oldest && opened4.place !== wentTo.current) {
      wentTo.current = opened4.place;
      body.scrollTop = topsOf([opened4.place], body)[0];
      acts.moved({ kind: "scrolled", fromEnd: fromEnd(body) });
    } else if (!isByHand.current) keep(body, isOlder);
    note2(body);
    void Promise.resolve().then(readOlder);
  });
  K(() => {
    const body = box.current;
    const watcher = new body.ownerDocument.defaultView.ResizeObserver(() => {
      if (!isSeen(body)) return;
      keep(body, false);
      moved(body);
      readOlder();
    });
    watcher.observe(body);
    return () => watcher.disconnect();
  }, []);
  const moved = (body) => {
    note2(body);
    acts.moved({ kind: "scrolled", fromEnd: fromEnd(body) });
  };
  return {
    box,
    /** The time of the turn that is so far below the upper edge; null where nothing is drawn. */
    timeAt: (below) => (box.current && placeOf6(box.current, heldIn(box.current, below))?.at) ?? null,
    /** The nearest of these places over what is at the upper edge, or under it: one that leads somewhere else. */
    nearest(places, way) {
      const body = box.current;
      const tops = topsOf(places, body);
      return way === "up" ? places.findLast((_2, nth) => tops[nth] < body.scrollTop - 1) : places.find((_2, nth) => tops[nth] > body.scrollTop + 1);
    },
    /** The reader asked for the page before. Where that holds little, those before it are read with it. */
    onOlder() {
      inARow.current = 0;
      acts.showOlderPage();
    },
    onScroll(event) {
      const body = event.currentTarget;
      if (Math.abs(body.scrollTop - ours.current) < 1) {
        ours.current = -1;
        note2(body);
      } else {
        inARow.current = 0;
        moved(body);
      }
      readOlder();
    },
    /** `change` opens or closes something by the reader's own hand: what is below it moves. Closed from far down in it, its beginning is in sight. */
    byHand(whole3, change) {
      const body = box.current;
      isByHand.current = true;
      change();
      isByHand.current = false;
      const above = topOf(body) - topOf(whole3);
      if (above > 0) body.scrollTop -= above;
      moved(body);
    },
    /** Puts this in the middle of what is seen below `under`, unless it is in sight already; also in a box that scrolls by itself. */
    bringUp(range, under) {
      const body = box.current;
      if (!body) return;
      const middle = ({ top, bottom }) => (top + bottom) / 2;
      for (let around2 = range.startContainer.parentElement; around2 && around2 !== body; around2 = around2.parentElement) {
        if (around2.scrollHeight > around2.clientHeight && around2.classList.contains("code")) around2.scrollTop += middle(range.getBoundingClientRect()) - middle(around2.getBoundingClientRect());
      }
      const [found2, seen] = [range.getBoundingClientRect(), body.getBoundingClientRect()];
      if (found2.top < seen.top + under || found2.bottom > seen.bottom) body.scrollTop += middle(found2) - (seen.top + under + seen.bottom) / 2;
      moved(body);
    }
  };
}

// src/view/screens/session.ts
function Session({ app, rec }) {
  const { state, acts } = app;
  const opened4 = state.opened;
  if (rec && opened4?.key === rec.key) return fe`<${Open2} key=${rec.key} app=${app} rec=${rec} opened=${opened4} />`;
  return fe`
    <${DetailHead} title=${rec?.title ?? "会话"} back=${acts.closeSession} close=${acts.closeSession} />
    <div class="body">
      ${opened4?.conversation.reading ? fe`<div class="muted small mt8" role="status">正在读取……</div>` : fe`<${Empty} title="这个会话现在不在列表里">它可能已经停止共享，或者还没读到。回到列表再点一次。<div class="mt12"><button class="btn sm" onClick=${acts.closeSession}>回到列表</button></div><//>`}
    </div>`;
}
function Lasting({ since, acts }) {
  const [now, setNow] = G(since);
  K(() => acts.everySecond(setNow), []);
  return fe`<span class="muted lasting" aria-hidden="true">${lasting(since, now)}</span>`;
}
function Running({ rec, since, begin, acts }) {
  const [time, setTime] = G(begin);
  K(() => acts.everySecond(setTime), []);
  const now = nowLine(rec, time);
  return now?.kind === "running" && fe`
    <div class="note plain row gap6" role="status"><span class="spin"></span>
      <span class="col grow">
        <span class="cut" title=${`${now.lasts ?? ""}${now.text}`}>${now.lasts && fe`<span aria-hidden="true">${now.lasts}</span>`}${now.text}</span>
        ${now.note && fe`<span class="tiny muted">${now.note}</span>`}
      </span>
      ${since && fe`<${Lasting} since=${since} acts=${acts} />`}
    </div>`;
}
function useNames({ state, acts }, isElsewhere) {
  const isWanted = isElsewhere && state.computers.value === null && !state.computers.reading;
  K(() => {
    if (isWanted) void Promise.resolve().then(acts.settings.readComputers);
  }, [isElsewhere]);
}
function Open2({ app, rec, opened: opened4 }) {
  const { state, acts } = app;
  const me = state.status.value?.me;
  const read = opened4.conversation.value;
  const field = Q(null);
  const turns = Y(() => read ? turnsOf(read) : [], [read]);
  const hasOlder = read !== null && olderFrom(read) !== null;
  const { box, timeAt, nearest, onOlder, onScroll, byHand, bringUp } = useScrolling({ opened: opened4, oldest: turns[0]?.id ?? "", hasOlder, acts });
  const findBar = Q(null);
  const { find } = opened4;
  useSessionKeys({
    box,
    field,
    isFinding: find.isOpen,
    onBack: acts.closeSession,
    onFind: () => findBar.current ? findBar.current.focus() : acts.find(),
    onFound: () => findBar.current?.close()
  });
  const outgoing = outgoingOf(app, rec);
  const hasOutgoing = outgoing.length > 0;
  const mayAgain = mayGoAgain(app, rec);
  const ended = opened4.following.atNewest && rec.preview?.failed && !(rec.preview.retry && isRunning(rec.state)) ? rec.preview : null;
  const all = Y(() => read && me ? shown2(read, rec, me.id, opened4.wholes, ended && { ...ended, at: rec.updatedAt }) : null, [read, rec.ownerId, rec.owner, rec.mine, rec.state, me?.id, opened4.wholes, ended?.text]);
  const questions = Y(() => questionsIn(all?.exchanges ?? []), [all]);
  const talk = Y(() => {
    const texts = {
      sought: opened4.sought,
      finding: find.isOpen ? find.words : "",
      wholes: opened4.wholes,
      folds: opened4.folds,
      onLink: acts.openLink,
      onWhole: acts.readWhole,
      onFold: (name, isOpen3, whole3) => byHand(whole3, () => acts.folded(name, isOpen3))
    };
    const line = me && opened4.line !== null ? newFrom(turns, opened4.line, (turn) => isSaidBy(turn, me.id, rec.mine), hasOlder) : null;
    return all && fe`
      <${Conversation} shown=${all} agent=${rec.agent} older=${opened4.older} isCutOff=${rec.earlier === "full"} replaced=${opened4.replaced} newFrom=${line} hasOutgoing=${hasOutgoing} now=${state.now}
        onOlder=${onOlder} onAgain=${mayAgain ? acts.sayOnceMore : null} texts=${texts} />`;
  }, [all, rec.agent.kind, rec.earlier, opened4.older, opened4.replaced, opened4.line, opened4.sought, find.isOpen && find.words, opened4.wholes, opened4.folds, hasOutgoing, mayAgain, state.now]);
  const said = () => saidBy2(me?.id ?? "", rec.mine, turns, outgoing.map(({ text }) => text));
  const onDrag = (event) => {
    if (!isOnlyFiles(event.dataTransfer) || !field.current) return;
    event.preventDefault();
    if (event.type === "drop") acts.wantFiles();
  };
  const way = wayToNewest(opened4.following);
  const toNewest = () => acts.moved({ kind: "toNewest" });
  const at = { ...rec, updatedAt: quietSince(newestOf(rec, turns), opened4), doing: rec.id || rec.state === "waiting" ? rec.doing : stepAtEnd(opened4.following.atNewest ? turns : null) };
  const now = nowLine(at, state.now);
  const since = opened4.following.atNewest ? begunAt(turns, at.doing) : null;
  const confirm = confirming(app, rec);
  const [elsewhere, passedOn] = [whereElse(app, rec), passedOnWords(rec)];
  useNames(app, elsewhere !== "");
  K(() => {
    if (opened4.toBox > 0) field.current?.focus();
  }, [opened4.toBox]);
  return fe`
    <div ...${menuOn({ kind: "session", key: rec.key, where: "page" })}><${SessionHead} app=${app} rec=${rec}>
      ${passedOn && fe`<div class="tiny muted">${passedOn}。</div>`}
      ${twinWords(rec) && fe`<div class="tiny warnfg">${twinWords(rec)}。</div>`}
      <${NotDone} what="没有在 Orca 里打开" failure=${state.notShown[rec.key]} />
      <${InChatNote} app=${app} rec=${rec} />
      <${AnswersIn} app=${app} rec=${rec} />
      ${opened4.sought.length > 0 && fe`
        <div class="row gap6 small mt8">
          <span class="grow title">在找“${opened4.sought.join(" ")}”，对话里对上的字标黄了</span>
          <button class="btn sm ghost" onClick=${acts.stopFinding}>不找了</button>
        </div>`}
    <//></div>
    <div class="talk" ondragover=${onDrag} ondrop=${onDrag}>
      <div class="body" ref=${box} tabindex="0" role="region" aria-label="对话" onScroll=${onScroll}>
        <${Reading} read=${byItself(opened4.conversation)} what="对话" retry=${acts.readConversation}>${() => talk}<//>
        ${outgoing.map((one) => fe`<${OutgoingView} key=${one.messageId} app=${app} rec=${rec} one=${one} onEdit=${() => field.current?.focus()} />`)}
        ${acts.pagesNow().map((page2) => page2.onSession(app, rec))}
        <${DraftsOfSession} app=${app} rec=${rec} />
      </div>
      ${find.isOpen && fe`<${FindBar} box=${box} drawn=${talk} words=${find.words} hasOlder=${hasOlder} handle=${findBar} onType=${acts.find} onClose=${acts.endFinding} bringUp=${bringUp} />`}
      <${Questions} box=${box} timeAt=${timeAt} nearest=${nearest} questions=${questions} isAtEnd=${opened4.following.atNewest} now=${state.now} onGo=${acts.goTo} onOlder=${onOlder} onEnd=${toNewest} />
      ${way && fe`<button class=${`tonewest ${opened4.following.news ? "news" : ""}`} onMouseDown=${(event) => event.preventDefault()} onClick=${toNewest}>${way} ↓</button>`}
    </div>
    <div class="foot" ondragover=${onDrag} ondrop=${onDrag}>
      ${now?.kind === "running" && fe`<${Running} rec=${at} since=${since} begin=${state.now} acts=${acts} />`}
      ${now?.kind === "waiting" && fe`<div class="note warn row gap6"><span class="grow" role="status">${now.text}${now.note && fe`<div class="tiny muted">${now.note}</div>`}</span>${confirm && fe`<${OfferButton} offer=${confirm} />`}</div>`}
      ${now?.kind === "away" && fe`<div class="note plain" role="status">${now.text}<div class="tiny muted">${now.note}</div></div>`}
      <${QueueList} app=${app} rec=${rec} />
      <${Composer} app=${app} rec=${rec} opened=${opened4} field=${field} said=${said} />
    </div>`;
}

// src/view/settings/admin-page.ts
var BLOCK3 = "admin-page";
var hasAdminPage = ({ status }) => status.value?.blocks?.includes(BLOCK3) ?? false;
function AdminPage({ app: { state, acts } }) {
  const { doing, failed } = state.settings;
  const isOpening = doing.includes("admin page");
  return fe`
    <section class="u-section" aria-label="管理后台"><div class="u-lines">
      <${Leads} label="管理后台" about="谁在线、运行日志、机器人，在浏览器里看" now=${isOpening ? "正在打开…" : "打开"} onPress=${() => {
    if (!isOpening) void acts.settings.openAdminPage();
  }} />
      <${NotDone} what="没有打开" failure=${failed["admin page"]} />
    </div></section>`;
}

// src/view/parts/in-sight.ts
function useInSight(what) {
  const [at, was] = [Q(null), Q(what)];
  K(() => {
    if (what && what !== was.current) at.current?.scrollIntoView?.({ block: "nearest" });
    was.current = what;
  }, [what]);
  return at;
}

// src/view/computers/add.ts
function AddComputer({ app }) {
  const { state, acts } = app;
  const { adding } = state.computersMore;
  const isOpen3 = adding !== null;
  const opened4 = useInSight(isOpen3);
  return fe`
    <button class="btn sm" aria-expanded=${isOpen3} onClick=${acts.addComputer}>${isOpen3 ? "收起" : "＋ 添加电脑"}</button>
    ${isOpen3 && fe`
      <div class="card mt8" style="width:100%" ref=${opened4}>
        <div class="small strong">哪一种？</div>
        <div role="radiogroup" aria-label="哪一种电脑">
          <${Choice} on=${adding.kind === "orca"} title="那台也装了 Orca" about="办公室、家里的另一台电脑" onPick=${() => acts.chooseKind("orca")} />
          <${Choice} on=${adding.kind === "reached"} title="通过 SSH 连的开发机，或者这台电脑里的 WSL" about="你在这个 Orca 里打开它上面的文件夹" onPick=${() => acts.chooseKind("reached")} />
        </div>
        ${adding.kind === "orca" && fe`<${WithOrca} app=${app} />`}
        ${adding.kind === "reached" && fe`<${Reached} app=${app} />`}
      </div>`}`;
}
function WithOrca({ app }) {
  const { state, acts } = app;
  const { codes, doing, failed } = state.settings;
  const isMaking = doing.includes("code self");
  const there = newOnes(state.computers.value ?? [], state);
  const string = useInSight(codes.self?.code);
  return fe`
    <div class="small mt12">在那台电脑上装好这个插件，打开右侧的“团队会话”，把这一串贴进去，点“加入”。</div>
    ${codes.self && fe`<div ref=${string}><${CodeToPass} code=${codes.self} onCopied=${(done) => acts.settings.copied("self", done)} /></div>`}
    <${NotDone} what="没有生成" failure=${failed["code self"]} />
    <div class="mt4"><button class="link" disabled=${isMaking} onClick=${acts.newString}>${isMaking ? "正在生成…" : "重新生成"}</button></div>
    ${there.length === 0 ? fe`<div class="row gap6 small muted mt8" role="status"><span class="spin quiet"></span>等那台电脑连上…可以先关掉这里，连上了会出现在电脑列表里。</div>` : there.map((one) => fe`<div key=${one.place} class="row gap6 mt8 wrap" role="status"><span class="grow small"><b>${one.name}</b> 连上了</span><${LookThere} app=${app} computer=${one} /></div>`)}`;
}
function Reached({ app }) {
  const { state: { computersMore: { reachable } }, acts } = app;
  return fe`
    <div class="mt8">
      <${Reading} read=${reachable} what="Orca 认得的主机" retry=${acts.readReachable}>${(all) => all.map((one) => fe`<${ReachedRow} key=${one.place} app=${app} one=${one} />`)}<//>
      <div class="small muted mt8">${reachable.value?.length === 0 ? "你的 Orca 里还没有 SSH 主机。" : "没有你要的那台？"}在 Orca 左边栏点“添加项目”，主机那里选“添加 SSH 主机”，填好以后打开它上面的一个文件夹。加好了，这里会自己出现。</div>
    </div>`;
}
function ReachedRow({ app, one }) {
  const { state, acts } = app;
  const { place: place2, name, online, needsFolder, usedBy } = one;
  const job = connectingOf(state.jobs, place2);
  const going = goingOn(state.jobs, "connect", place2);
  const isNew = newOnes([one], state).length > 0;
  const connect = () => {
    if (job) acts.dismissJob(job.id);
    void acts.begin({ kind: "connect", title: name, place: place2 });
  };
  return fe`
    <div class="item plain">
      <div class="col grow">
        <div class="row gap6">
          <span class="grow anywhere">${name}</span>
          ${online ? fe`<span class="tiny" style="flex:none;color:var(--p-ok)">已连接</span>` : !needsFolder && fe`<button class="btn sm pri" disabled=${Boolean(going)} onClick=${connect}>${going ? doingWords(going) : job ? "再试一次" : "连接"}</button>`}
          ${isNew && fe`<${LookThere} app=${app} computer=${one} />`}
        </div>
        ${!online && needsFolder && fe`<div class="tiny muted">${folderWords(name)}</div>`}
        ${usedBy && fe`<div class="tiny warnfg">${takenBy(usedBy)}。</div>`}
        ${going && fe`<${Steps3} job=${going} />`}
        ${job?.state === "failed" && fe`<${NotConnected} job=${job} onRead=${() => acts.dismissJob(job.id)} />`}
      </div>
    </div>`;
}

// src/view/settings/computers.ts
var COMPUTERS_AT = "settings-computers";
function MyComputers({ app }) {
  const { state, acts } = app;
  return fe`
    <div id=${COMPUTERS_AT}>
      <${Section} title="我的电脑" why="会话在哪台电脑上，就要连接哪台。连着的，“我的”里会列出那里的会话。">
        <${Reading} read=${state.computers} what="你的电脑" retry=${acts.settings.readComputers}>${(all) => fe`<div class="settings-box">${all.map((computer) => fe`<${ComputerRow} key=${computer.place} app=${app} computer=${computer} />`)}</div>`}<//>
        <div><${AddComputer} app=${app} /></div>
      <//>
    </div>`;
}
var whatIt = (computer) => isHere(computer) ? "你现在用的这台" : hasOwnOrca(computer) ? "装了 Orca 的电脑" : computer.place.startsWith("wsl:") ? "这台电脑里的 WSL" : "通过 SSH 连的开发机";
function ComputerRow({ app, computer }) {
  const { state } = app;
  const { place: place2, name, online } = computer;
  const { connect } = offersFor(computer, app);
  const Icon = isHere(computer) || hasOwnOrca(computer) ? Laptop : Machine;
  return fe`
    <div class="settings-row" ...${menuOn({ kind: "computer", place: place2 }, state.menu)}>
      <${Held} label=${name} lead=${fe`<${Icon} />`} about=${fe`<${AboutIt} app=${app} computer=${computer} />`} change=${fe`<span class=${`small settings-there ${online ? "on" : ""}`}>${online ? "在线" : "不在线"}</span>${connect && fe`<${OfferButton} offer=${connect} look="pri" />`}<${More} />`}>
        <${ComputerName} app=${app} computer=${{ ...computer, name: name.replace(/（这台）$/, "") }} />
      <//>
    </div>`;
}
function AboutIt({ app, computer }) {
  const { state, acts } = app;
  const { place: place2, name, online, usedBy, seenAt, needsFolder } = computer;
  const status = state.status.value;
  const { update } = offersFor(computer, app);
  const connecting = connectingOf(state.jobs, place2);
  return fe`
    <div>${whatIt(computer)}${!online && seenAt && fe` · 最后在线 <span title=${inFull(seenAt)}>${ago(seenAt, state.now)}</span>`}</div>
    ${!online && needsFolder && fe`<div>${folderWords(name)}</div>`}
    ${isHere(computer) && !online && fe`<div>${!status.connects ? "加入时选了先不连。连接以后，才看得到你自己的会话，才能共享它们，或者接管同事的会话。" : status.problem ? "没有连上，原因在上面。" : "正在连接团队服务器。"}</div>`}
    ${usedBy && fe`<div class="warnfg">${takenBy(usedBy)}。</div>`}
    ${update && fe`<div class="row gap6 mt4 wrap"><span class="warnfg">这台电脑上的程序是旧版</span><${OfferButton} offer=${update} /></div>`}
    ${connecting?.state === "running" && !isHere(computer) && fe`<${Steps3} job=${connecting} />`}
    ${connecting?.state === "failed" && fe`<${NotConnected} job=${connecting} onRead=${() => acts.dismissJob(connecting.id)} />`}
    <${NotDone} what="没有断开" failure=${state.settings.failed[`disconnect ${place2}`]} />`;
}

// src/view/settings/log.ts
var [LISTED, FIRST4] = [50, 6];
function Log({ app: { state, acts } }) {
  const { log, wholeLog } = state.settings;
  const [isOpen3, setOpen] = G(false);
  return fe`
    <section class="u-section" aria-label="操作记录">
      <${Leads} label="操作记录" about="管理员做过的事，留 180 天" isOpen=${isOpen3} onPress=${() => setOpen(!isOpen3)} />
      ${isOpen3 && fe`<${Reading} read=${log} what="操作记录" retry=${acts.settings.readLog}>${(entries) => fe`
        <div>
          ${entries.length === 0 && fe`<div class="small muted">还没有。邀请、移除、设管理员、重新登录码、开关功能，都会记在这里。</div>`}
          ${(wholeLog ? entries : entries.slice(0, FIRST4)).map((entry, nth) => fe`<${LogLine} key=${`${entry.at} ${nth}`} entry=${entry} now=${state.now} />`)}
          ${entries.length > FIRST4 && fe`<button class="btn sm ghost" aria-expanded=${wholeLog} onClick=${acts.settings.toggleWholeLog}>${wholeLog ? `只看前 ${FIRST4} 条` : `再看 ${entries.length - FIRST4} 条`}</button>`}
          ${entries.length >= LISTED && wholeLog && fe`<div class="small muted">只列出最近 ${LISTED} 条。</div>`}
        </div>`}<//>`}
    </section>`;
}
function LogLine({ entry: { at, name, text }, now }) {
  const { words, isWhole: isWhole2, isCut, toggle } = useTwoLines(`${name}${text}`);
  return fe`
    <div class="row gap6 small logline">
      <span class=${`grow anywhere ${isWhole2 ? "" : "lines2"}`} ref=${words}>${name}${text}</span>
      <span class="col tiny" style="flex:none;align-items:flex-end">
        <span class="muted" style="white-space:nowrap" title=${inFull(at)}>${ago(at, now)}</span>
        ${isCut && fe`<button class="link" aria-expanded=${isWhole2} onClick=${toggle}>${isWhole2 ? "收起" : "展开"}</button>`}
      </span>
    </div>`;
}

// src/view/settings/invitations.ts
var Invitations = ({ app }) => fe`
  <${Reading} read=${app.state.settings.invitations} what="还能用的邀请" retry=${app.acts.settings.readInvitations}>${(all) => all.length > 0 && fe`
    <div role="group" aria-label="还能用的邀请">
      <div class="small muted">还能用的邀请</div>
      <div class="settings-box mt4">${all.map((one) => fe`<${InvitationRow} key=${one.id} app=${app} invitation=${one} />`)}</div>
    </div>`}<//>`;
function InvitationRow({ app: { state, acts }, invitation: { id, by, at, until, joined: joined2 } }) {
  const { doing, failed } = state.settings;
  const isEnding = doing.includes(`call off ${id}`);
  const whose3 = by.id === state.status.value.me.id ? "你" : `${by.name} `;
  return fe`
    <${Held} label=${`${whose3}发的邀请码`} about=${fe`<div class="anywhere">${cameIn(joined2)}</div><${NotDone} what="没有作废" failure=${failed[`call off ${id}`]} />`}
      change=${fe`<button class="btn sm" disabled=${isEnding} title="拿着它的人进不来了；已经进来的不受影响" onClick=${() => void acts.settings.callOff(id)}>${isEnding ? "正在作废…" : "作废"}</button>`}>
      ${whose3}<span title=${inFull(at)}>${ago(at, state.now)}</span>发的，${stillFor(until, state.now)}
    <//>`;
}

// src/view/settings/question.ts
var Question = ({ title, button, doing, isDanger = false, isBusy = false, isWaiting = false, stay, failure, onDo, onClose, children }) => fe`
  <${Dialog} title=${title} onClose=${onClose} foot=${fe`
    ${stay && !isBusy ? fe`<button class="btn" onClick=${onClose}>${stay}</button>` : fe`<${Leave} isGoingOn=${isBusy} onClose=${onClose} />`}
    ${button && fe`<button class=${`btn pri ${isDanger ? "danger" : ""}`} disabled=${isBusy || isWaiting} onClick=${onDo}>${isBusy ? doing : button}</button>`}`}>
    <div class="anywhere">${children}</div>
    <${NotDone} what="没有做成" failure=${failure} />
  <//>`;

// src/view/settings/members.ts
var MEMBERS_AT = "settings-members";
function Members({ app }) {
  const { state, acts } = app;
  return fe`
    <div id=${MEMBERS_AT}>
      <${Section} title="成员" why="点“邀请同事”会给你一串，几个人都用它：贴到 Orca 里就能加入。" end=${fe`<${InviteButton} app=${app} />`}>
        <${Invited} app=${app} />
        <${Reading} read=${state.settings.members} what="成员" retry=${acts.settings.readMembers}>${(all) => fe`<div class="settings-box">${all.map((member) => fe`<${MemberRow} key=${member.id} app=${app} member=${member} />`)}</div>`}<//>
        <${Invitations} app=${app} />
      <//>
    </div>`;
}
function MemberRow({ app: { state, acts }, member }) {
  const { id, name, isAdmin: isAdmin2, leftAt } = member;
  const { codes, failed, doing } = state.settings;
  const isMe = id === state.status.value.me.id;
  const hasMenu = !isMe || canChange(state);
  const failure = failed[`code ${id}`];
  const string = useInSight(codes[id]?.code);
  const about = (codes[id] || failure || doing.includes(`code ${id}`)) && fe`
    ${doing.includes(`code ${id}`) && fe`<span role="status">正在生成…</span>`}
    ${codes[id] && fe`<div ref=${string}><${CodeToPass} code=${codes[id]} onCopied=${(done) => acts.settings.copied(id, done)} /></div>`}
    <${NotDone} what="没有生成" failure=${failure} />`;
  return fe`
    <div class="settings-row" title=${memberFacts(member)} ...${hasMenu ? menuOn({ kind: "member", id }, state.menu) : {}}>
      <${Held} label=${name} lead=${fe`<${Avatar} id=${id} name=${name} size=${28} online=${leftAt ? void 0 : isOnline(member)} />`} about=${about} change=${fe`${leftAt ? fe`<${Tag}>已离开<//>` : isAdmin2 && fe`<span class="small muted">管理员</span>`}${hasMenu && fe`<${More} />`}`}>
        <span class=${leftAt ? "muted" : ""}>${name}${isMe ? "（你）" : ""}</span>
      <//>
    </div>`;
}
function InviteButton({ app: { state: { settings: { doing, codes } }, acts } }) {
  const isMaking = doing.includes("code colleague");
  return fe`<button class="btn sm pri" disabled=${isMaking} onClick=${() => acts.settings.invite("colleague")}>${isMaking ? "正在生成…" : codes.colleague ? "再生成一个" : "邀请同事"}</button>`;
}
function Invited({ app: { state, acts } }) {
  const { failed, codes, invitations } = state.settings;
  const isOver = codes.colleague?.id !== void 0 && !invitations.reading && !invitations.failure && !invitations.value?.some(({ id }) => id === codes.colleague.id);
  const string = useInSight(codes.colleague?.code);
  return fe`
    <${NotDone} what="没有生成" failure=${failed["code colleague"]} />
    ${codes.colleague && !isOver && fe`<div ref=${string}><${CodeToPass} code=${codes.colleague} onCopied=${(done) => acts.settings.copied("colleague", done)} /></div>`}`;
}
function AboutMember({ app: { state, acts } }) {
  const { managing, members, doing, failed } = state.settings;
  const member = members.value?.find(({ id }) => id === managing?.id);
  if (!member) return null;
  const { deed, keepsInvitations, keepsWayIn, goes } = managing;
  const [isCounting, unread3] = [deed === "remove" && goes === void 0, goes?.ok === false ? goes : void 0];
  const { stopManaging, keep, carryOut } = acts.settings;
  if (deed === "demote" && isOnlyAdmin(member.id, members.value)) return fe`<${Question} title="现在取消不了" stay="知道了" onClose=${stopManaging}>${ONLY_ADMIN}<//>`;
  const invitations = state.settings.invitations.value ?? [];
  const me = state.status.value.me;
  const [theirs, wayIn2] = [madeBy(member, invitations).length, wayInOf(member, invitations)];
  const { title, button, doing: going, text, stay } = questionFor(deed, member, { isMe: member.id === me.id, invitations, goes: goes?.ok ? goes.value : {} });
  return fe`
    <${Question} title=${title} button=${unread3 ? "再看一次" : button} doing=${going} stay=${stay} isDanger=${deed === "remove" && !unread3} isWaiting=${isCounting} isBusy=${doing.includes(`deed ${member.id}`)} failure=${failed[`deed ${member.id}`]} onDo=${() => void carryOut()} onClose=${stopManaging}>
      ${text}
      ${isCounting && fe`<div class="small muted" role="status">正在看会一起删掉什么…</div>`}
      <${NotDone} what="没能看到会一起删掉什么，先不能移除" failure=${unread3} />
      ${deed === "remove" && wayIn2 && fe`<div class="mt8"><${Tick} on=${!keepsWayIn} title=${`作废${wayIn2.by.id === me.id ? "你" : ` ${wayIn2.by.name} `}发的那个邀请码，他就是用它进来的`} about="不作废，他拿着那一串能换个名字再进来。作废以后，还没进来的人要重新要一个。" onChange=${(on) => keep({ keepsWayIn: !on })} /></div>`}
      ${deed === "remove" && theirs > 0 && fe`<div class="mt8"><${Tick} on=${!keepsInvitations} title=${`作废他发出去的 ${theirs} 个邀请码`} about="不作废，拿着它们的人还能进团队。" onChange=${(on) => keep({ keepsInvitations: !on })} /></div>`}
    <//>`;
}

// src/view/settings/pages.ts
var ABOUT2 = {
  feishu: "看缺陷，群里 @ 机器人由会话回答",
  knowledge: "每晚从会话里整理出来，AI 回答时能查",
  skills: "团队共用的技能和 MCP"
};
function Pages({ app: { state, acts } }) {
  const { pages, doing, failed } = state.settings;
  return fe`
    <${Section} title="打开哪几块" why="关掉的，团队里谁都看不到；以前的都还在，再打开就有。">
      <${Reading} read=${pages} what="哪几块功能开着" retry=${acts.settings.readPages}>${(all) => fe`
        <div class="u-lines">${all.map(({ name, label, isOn }) => fe`
          <div key=${name}>
            <${OnOff} label=${label} about=${ABOUT2[name]} on=${isOn} isBusy=${doing.includes(`page ${name}`)} onChange=${(on) => acts.settings.turnPage(name, on)} />
            <${NotDone} what=${isOn ? "没有关掉" : "没有打开"} failure=${failed[`page ${name}`]} />
          </div>`)}</div>`}<//>
    <//>`;
}

// src/view/settings/drawer.ts
function Settings3({ app }) {
  const { state, acts } = app;
  const status = state.status.value;
  const { isAdmin: isAdmin2 } = status.me;
  const { wanted, members, doing, saved } = state.settings;
  const { isChanged, why } = changesIn(state);
  K(() => {
    if (wanted) document.getElementById(wanted === "members" ? MEMBERS_AT : wanted === "computers" ? COMPUTERS_AT : `settings-of-${wanted}`)?.scrollIntoView({ block: "start" });
  }, [wanted, members.value === null, state.computers.value === null]);
  const close = () => {
    acts.settings.dropName();
    acts.closeSettings();
  };
  const isSaving = doing.includes("name");
  const bar = fe`<${SaveBar} isChanged=${isChanged} isSaving=${isSaving} times=${saved} why=${why} onCancel=${acts.settings.dropName} onSave=${() => void acts.settings.saveName()} />`;
  const half = isAdmin2 ? state.settings.half : "me";
  const parts = isAdmin2 && fe`<${Switch} label="谁的设置" halves=${[{ id: "me", name: "我的设置" }, { id: "team", name: "团队" }]} value=${half} pick=${(id) => acts.settings.showHalf(id)} />`;
  return fe`
    <${Dialog} isDrawer title=${SETTINGS} head=${parts || void 0} sub=${parts ? void 0 : status.server.replace(/^https?:\/\//, "")} onClose=${close} filled=${isChanged && !isSaving} foot=${bar}>
      <div class="settings-page">
        <${MissingPages} app=${app} />
        ${half === "me" ? fe`
          <${Mine2} app=${app} />
          <${MyComputers} app=${app} />
          <button class="link small dangerfg settings-out" onClick=${() => acts.settings.setLeaving(true)}>退出团队…</button>` : fe`
          ${hasAdminPage(state) && fe`<${AdminPage} app=${app} />`}
          <${Members} app=${app} />
          ${canChange(state) && fe`<${Pages} app=${app} />`}
          <${Log} app=${app} />`}
      </div>
    <//>
    ${isAdmin2 && state.settings.managing && fe`<${AboutMember} app=${app} />`}
    ${state.settings.isLeaving && fe`<${Leaving} app=${app} />`}`;
}
var Mine2 = ({ app }) => fe`
  <section class="u-section" aria-label="我的">
    <div class="u-lines"><${MyName} app=${app} /><${LeftInSettings} app=${app} /></div>
  </section>
  ${app.acts.pagesNow().map((page2) => page2.settings && fe`<div key=${page2.id} id=${`settings-of-${page2.id}`}>${page2.settings.draw(app)}</div>`)}`;
function MyName({ app: { state, acts } }) {
  const { me } = state.status.value;
  const { name, failed } = state.settings;
  const [isAsked, setAsked] = G(false);
  if (!canChange(state)) return fe`<div class="row gap6 settings-same"><span class="grow feishu-name">名字</span><span class="small muted anywhere">${me.name}</span></div>`;
  const isOpen3 = isAsked || name !== null || failed.name !== void 0;
  const flip = () => {
    if (isOpen3) acts.settings.dropName();
    setAsked(!isOpen3);
  };
  return fe`
    <${Leads} label="名字" about="同事看到的名字" now=${me.name} isOpen=${isOpen3} onPress=${flip} />
    ${isOpen3 && fe`<input class="input settings-name" maxlength="40" aria-label="我的名字" value=${name ?? me.name} onInput=${(event) => acts.settings.typeName(event.target.value)} />`}
    <${NotDone} what="没有改名" failure=${failed.name} />`;
}
function Leaving({ app: { state, acts } }) {
  const { doing, failed } = state.settings;
  return fe`
    <${Question} title="在这台电脑上退出团队？" button="退出" doing="正在退出…" isDanger isBusy=${doing.includes("leave")} failure=${failed.leave} onDo=${() => void acts.settings.leave()} onClose=${() => acts.settings.setLeaving(false)}>
      再进来要向管理员要“重新登录码”。${state.status.value.me.isAdmin && "你是管理员，先确认还有别的管理员。"}这台电脑不再连着团队，看不到同事的会话。已经共享出去的还留在服务器上，要收回，先停止共享。连接过的其他电脑会继续上传，要停就先在“我的电脑”里点“断开”。
    <//>`;
}

// src/view/shelves/remove.ts
function RemoveShelfDialog({ app: { state, acts }, id }) {
  const shelf = state.team.value?.shelves?.find((one) => one.id === id);
  if (!shelf) return fe`<${Dialog} title="删除分组" onClose=${acts.closeDialog}><div class="note plain">这个分组已经不在了。</div><//>`;
  const count = Object.values(state.records).filter((rec) => rec.shelf === id).length;
  const remove = () => {
    acts.closeDialog();
    void acts.removeShelf(id);
  };
  return fe`
    <${Dialog} title=${`删除分组：${shelf.name}`} onClose=${acts.closeDialog}
      foot=${fe`<button class="btn" data-first onClick=${acts.closeDialog}>取消</button><button class="btn pri danger" onClick=${remove}>删除分组</button>`}>
      <div>全团队都不再有这个分组。${count > 0 ? `里面的 ${count} 个会话都还在，回到下面，按时间排。` : "里面没有你看得到的会话。"}</div>
    <//>`;
}

// src/view/screens/frame.ts
var Frame = ({ app }) => fe`
  <${Safe} app=${app} part="面板" again=${() => app.acts.reopen(true)} around=${(said) => fe`<div class="app"><div class="body">${said}</div></div>`}><${Whole} app=${app} /><//>`;
function Whole({ app }) {
  const { state, acts } = app;
  const root = Q(null);
  const lastOpen = Q(null);
  const beside2 = state.beside.at(-1) ?? null;
  const open = state.open ?? (beside2 && keyOfBeside(beside2));
  K(() => {
    const before = lastOpen.current;
    lastOpen.current = open;
    if (open) focusOpened();
    else if (before) [...root.current?.querySelectorAll("[data-key]") ?? []].find((row) => row.dataset.key === before)?.focus();
  }, [open]);
  useEscape(() => {
    if (state.open) acts.closeSession();
    else if (beside2) acts.closeBeside();
    else return false;
  });
  const status = state.status.value;
  if (!status) {
    return fe`
      <div class="app"><div class="body">
        ${state.status.failure ? fe`<${NotRead} what="登录状态" failure=${state.status.failure} reading=${state.status.reading} retry=${acts.readTeam} />` : fe`<div class="muted small" role="status">正在打开……</div>`}
      </div><${Menus} app=${app} /></div>`;
  }
  if (!status.me) return fe`<div class="app"><${Notices} app=${app} /><${Join} app=${app} /><${Menus} app=${app} /></div>`;
  const dialog = state.dialog;
  const shown3 = pageIn(state);
  const page2 = acts.pagesNow().find(({ id }) => id === shown3);
  const half = page2 ? halfIn(page2, state) : "";
  const screen = screenIn(state, half);
  const aside = !state.open && beside2 && acts.pagesNow().find(({ id }) => id === (beside2.by ?? beside2.page));
  const written2 = !state.open && beside2?.kind === DRAFT_PAGE ? beside2 : null;
  const box = !state.open && beside2?.page === "sessions" ? beside2 : null;
  const ofPage = dialog?.kind === "page" && acts.pagesNow().find(({ id }) => id === dialog.page);
  const isOpen3 = Boolean(state.open || aside || box || written2);
  const isAcross = page2?.isAcross === true;
  const isAlone = !isOpen3;
  const named2 = page2 ? `“${page2.name}”` : shown3 === "todo" ? "“待办”" : "“会话”";
  const again = () => acts.reopen();
  const onRight = (said) => fe`<${DetailHead} title="没画出来" back=${acts.closeRight} close=${acts.closeRight} /><div class="body">${said}</div>`;
  const inDialog = (onClose) => (said) => fe`<${Dialog} title="没画出来" onClose=${onClose}>${said}<//>`;
  return fe`
    <div class=${`app ${isOpen3 ? "detail" : ""}`} ref=${root}>
      <${Bars} status=${status} />
      <${BothConnected} app=${app} />
      <${Safe} app=${app} part="上面的提示" around=${(said) => fe`<div class="toasts"><div class="toast danger">${said}</div></div>`}><${Notices} app=${app} /><//>
      <div class="framed">
        <${Top} app=${app} shown=${shown3} />
        ${isAcross && fe`<div class="across"><${PageSwitch} app=${app} page=${page2} half=${half} /></div>`}
        <${Sides} isAlone=${isAlone} open=${open} width=${state.listWidth}>
          <div class="pane left">
            <${Safe} app=${app} part=${`${named2}上面这一块`} of=${screen} look="head" again=${again} around=${(said) => fe`${page2 && !isAcross && fe`<${PageSwitch} app=${app} page=${page2} half=${half} />`}${said}`}>
              ${page2 ? fe`${!isAcross && fe`<${PageSwitch} app=${app} page=${page2} half=${half} />`}${page2.head(app, half)}` : shown3 === "sessions" && fe`<${SessionsHead} app=${app} />`}
            <//>
            <${Safe} app=${app} part=${`${named2}这一页`} of=${screen} again=${again} around=${(said) => fe`<div class="body">${said}</div>`}>
              <${Scrolled} key=${screen} app=${app} screen=${screen} ...${menuOn({ kind: "list" })}>
                ${shown3 === "sessions" && fe`<${BoxesLeft} app=${app} /><${FirstSteps} app=${app} />`}
                ${page2 ? page2.body(app, half) : shown3 === "todo" ? fe`<${Todo} app=${app} />` : fe`<${Sessions3} app=${app} />`}
              <//>
            <//>
            <${Safe} app=${app} part=${`${named2}下面这一块`} of=${screen} again=${again} around=${(said) => fe`<div class="foot">${said}</div>`}>${page2?.foot(app, half)}<//>
          </div>
          ${!isAlone && fe`<${Divider} onWidth=${acts.setListWidth} />`}
          ${state.open && fe`<${Safe} app=${app} part="这个会话" of=${state.open} look="pane right" again=${acts.refresh} around=${onRight}><${Session} app=${app} rec=${state.records[state.open]} /><//>`}
          ${aside && fe`<${Safe} key=${keyOfBeside(beside2)} app=${app} part=${`“${aside.name}”打开的这一个`} look="pane right" again=${acts.refresh} around=${onRight}>${aside.beside(app, halfIn(aside, state), beside2)}<//>`}
          ${written2 && fe`<${Safe} key=${keyOfBeside(written2)} app=${app} part="这一份草稿" look="pane right" again=${acts.refresh} around=${onRight}><${AgentDraftPage} app=${app} id=${written2.id} /><//>`}
          ${box && fe`<${Safe} key=${keyOfBeside(box)} app=${app} part="要发的这一份" look="pane right" again=${acts.refresh} around=${onRight}><${Box} app=${app} id=${box.id} /><//>`}
        <//>
        ${state.inSettings && fe`<${Safe} app=${app} part="设置" again=${acts.refresh} around=${inDialog(acts.closeSettings)}><${Settings3} app=${app} /><//>`}
        ${dialog && fe`
          <${Safe} key=${dialog.kind === "page" ? `${dialog.page} ${dialog.name}` : dialog.kind} app=${app} part="这个窗口" around=${inDialog(acts.closeDialog)}>
            ${dialog.kind === "share" && fe`<${ShareDialog} app=${app} rec=${state.records[dialog.key]} isStopping=${dialog.isStopping} />`}
            ${dialog.kind === "takeOver" && fe`<${TakeOverDialog} app=${app} rec=${state.records[dialog.key]} />`}
            ${dialog.kind === "disconnect" && fe`<${DisconnectDialog} app=${app} place=${dialog.place} />`}
            ${dialog.kind === "removeShelf" && fe`<${RemoveShelfDialog} app=${app} id=${dialog.id} />`}
            ${dialog.kind === "page" && ofPage && ofPage.dialog(app, halfIn(ofPage, state), dialog.name, dialog.about)}
          <//>`}
      </div>
      <${Safe} app=${app} part="这个菜单" again=${acts.closeMenu}><${Menus} app=${app} /><//>
    </div>`;
}
function PageSwitch({ app, page: page2, half }) {
  const halves = page2.halves(app.state);
  const tools = page2.tools(app, half);
  return (halves.length > 0 || tools) && fe`
    <div class="row gap6 switch">
      ${halves.length > 0 && fe`<${Switch} label=${page2.label} halves=${halves} value=${half} pick=${(id) => id === half && areListsHidden() ? app.acts.closeRight() : app.acts.showHalf(page2.id, id)} />`}
      <span class="grow"></span>${tools}
    </div>`;
}

// src/view/sight.ts
var sightOf = (page2) => ({
  isInSight: () => !page2.hidden,
  watch(listener) {
    page2.addEventListener("visibilitychange", listener);
    return () => page2.removeEventListener("visibilitychange", listener);
  },
  watchLeaving(listener) {
    const window = page2.defaultView;
    window?.addEventListener("blur", listener);
    window?.addEventListener("pagehide", listener);
    return () => {
      window?.removeEventListener("blur", listener);
      window?.removeEventListener("pagehide", listener);
    };
  }
});

// src/view/main.ts
function start(root, orca, clock = realClock) {
  const time = stoppable(clock);
  const reports = createReports(orca, time);
  const unlisten = reports.listen(root.ownerDocument.defaultView);
  const sinceThen = (began, text) => {
    const ms = time.now() - began;
    if (ms > DRAWN_WITHIN) reports.note("panel.slow", null, { level: "warn", text, ms });
  };
  const store = createStore(initialState(time.now()));
  const sight = sightOf(root.ownerDocument);
  const acts = createActs2(store, createAsker(orca, time, reports.asked), createKeeper(orca, time), createUnsentKeeper(orca, time.wait), time, sight);
  const draw = () => {
    const began = time.now();
    M(fe`<${Frame} app=${{ state: store.get(), acts, note: reports.note }} />`, root);
    sinceThen(began, "画了很久");
  };
  const drawing = drawnLater(draw);
  const unwatch = store.watch(drawing.ask);
  const unfollow = followPlaces(store, reports);
  const unhear = orca.plugin.on("changed", acts.hear);
  const unhearHello = orca.plugin.on("cli.hello", (hello) => void orca.plugin.request("cli.greet", hello).catch(() => {
  }));
  const unwatchSight = sight.watch(acts.sightChanged);
  const unwatchLeaving = sight.watchLeaving(acts.keepNow);
  draw();
  const opened4 = time.now();
  const unwait = store.watch(() => {
    const { value, failure } = store.get().status;
    if (!value && !failure) return;
    unwait();
    sinceThen(opened4, "打开以后很久才有东西看");
  });
  return {
    store,
    acts,
    started: acts.start(),
    stop() {
      acts.stop();
      time.stop();
      unwatch();
      unwait();
      unfollow();
      unlisten();
      drawing.stop();
      unhear.dispose();
      unhearHello.dispose();
      unwatchSight();
      unwatchLeaving();
      M(null, root);
    }
  };
}
var page = globalThis;
if (page.orca && page.document) start(page.document.getElementById("root"), page.orca);
export {
  start
};
