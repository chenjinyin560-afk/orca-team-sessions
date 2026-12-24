/** Something that the team server asked for was begun here and did not come to its end, or may have been begun: no other computer of this person's is to do it once more. */
export class BegunError extends Error {
  readonly code = 'unsure'
}
