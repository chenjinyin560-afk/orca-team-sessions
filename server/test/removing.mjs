/** Somebody is removed from the team as the panel does it: whoever does has read how much goes with them, and says it again. */

/**
 * @param {import('../../host/link.mjs').ServerLink} admin
 * @param {{ keepsInvitations?: boolean, keepsWayIn?: boolean }} [how]
 */
export async function removeMember(admin, userId, how) {
  const goes = await admin.call('GET', `/api/users/${userId}/leaving`)
  return admin.call('POST', `/api/users/${userId}/remove`, { goes, ...how })
}
