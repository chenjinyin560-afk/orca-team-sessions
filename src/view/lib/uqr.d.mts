/** What the panel uses of uqr; see README.md beside this file for where `uqr.mjs` comes from. */

/** @param text what is read when somebody scans it. `ecc`: how much of it may be covered; `border`: so many empty squares around it */
export function encode(text: string, options: { ecc: 'L' | 'M'; border: number }): { size: number; data: boolean[][] }
