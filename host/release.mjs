/**
 * Which release of the plugin this is, and of the program for computers that Orca reaches over SSH or WSL: one more
 * with every release, see README. `CAN`: what it can do of that which the team server only asks of programs that say
 * so; each block of new things that needs this puts its name here. Every request says both to the server, which notes
 * them for the login. Programs from before there was a count say nothing.
 */
export const RELEASE = 2
/** It knows that a session can be of another agent than Claude, and says of which. A plugin that does not would show it as one of Claude's. */
export const KNOWS_AGENTS = 'agents'
/** @type {string[]} names of small letters, digits and hyphens */
export const CAN = [KNOWS_AGENTS]

export const PROGRAM_HEADER = 'x-team-sessions-program'
/** `<release>`, or `<release> <name>,<name>`. A server takes no notice of what a later release adds after another space. */
export const ABOUT_PROGRAM = { [PROGRAM_HEADER]: [RELEASE, ...(CAN.length > 0 ? [CAN.join(',')] : [])].join(' ') }

/**
 * The fingerprints (`fingerprintOf` in program-files.mjs) of the programs that the released servers hand out, the
 * oldest first: a plugin connects a computer only with one of these or with its own. After every release, add the
 * one of that release; `test/release.test.mjs` fails until it is here, and says which it is.
 */
export const RELEASED_PROGRAMS = ['58a82be4b50394510a3e4f5f5bbe40a5', '93e942490a68cd501cd6f1fbdc0705f2']
