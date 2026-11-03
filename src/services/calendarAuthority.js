/**
 * Google Calendar events are read-only in ZenTime.
 * Local time proposals never replace synchronized start/end values.
 */

/**
 * @param {Record<string, unknown>|null|undefined} event
 * @returns {{
 *   start: unknown,
 *   end: unknown,
 *   startMinutes: number|undefined,
 *   endMinutes: number|undefined,
 *   eventDate: unknown,
 * }}
 */
export function getAuthoritativeCalendarTimes(event = {}) {
  return {
    start: event.start,
    end: event.end,
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
    eventDate: event.eventDate,
  };
}

/**
 * Attach a suggested time without mutating the authoritative Google interval.
 *
 * @param {Record<string, unknown>} event
 * @param {{ startMinutes: number, endMinutes: number, suggestedAt?: string }} proposal
 */
export function withCalendarTimeProposal(event, proposal) {
  return {
    ...event,
    timeProposal: {
      startMinutes: proposal.startMinutes,
      endMinutes: proposal.endMinutes,
      suggestedAt: proposal.suggestedAt ?? new Date().toISOString(),
      label: 'Suggested change',
    },
  };
}

/**
 * After a Calendar sync, Google times win. A leftover proposal is kept only
 * as a suggestion and never copied onto start/end.
 *
 * @param {Record<string, unknown>|null|undefined} previous
 * @param {Record<string, unknown>} synced
 */
export function mergeSyncedCalendarEvent(previous, synced) {
  const proposal = previous?.timeProposal;
  const proposalDiffers = Boolean(
    proposal
    && (
      Number(proposal.startMinutes) !== Number(synced.startMinutes)
      || Number(proposal.endMinutes) !== Number(synced.endMinutes)
    )
  );

  return {
    ...previous,
    ...synced,
    start: synced.start,
    end: synced.end,
    startMinutes: synced.startMinutes,
    endMinutes: synced.endMinutes,
    eventDate: synced.eventDate,
    syncedAt: synced.syncedAt ?? new Date().toISOString(),
    timeProposal: proposalDiffers ? proposal : null,
  };
}
