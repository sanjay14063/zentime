/**
 * @typedef {Object} BlockNeighbor
 * @property {string} id
 * @property {string} type
 * @property {string|null} title
 * @property {number} startMinutes
 * @property {number} endMinutes
 */

/**
 * A task placement as it exists on the final timeline.
 *
 * Derived by `explain/derivePlacements.js` after optimization — never captured
 * mid-pipeline — so every field describes the schedule the user actually sees.
 *
 * @typedef {Object} PlacementRecord
 * @property {string} blockId
 * @property {string} taskId
 * @property {string} dateKey
 * @property {number} startMinutes
 * @property {number} endMinutes
 * @property {number} duration
 * @property {number} windowMinutes Size of the enclosing free window
 * @property {number} [windowStartMinutes] Enclosing free window start
 * @property {number} [windowEndMinutes] Enclosing free window end
 * @property {number} segmentIndex
 * @property {number} segmentTotal
 * @property {'low'|'medium'|'high'} energy
 * @property {boolean} forcedToday
 * @property {boolean} energyAlternation
 * @property {boolean} projectMix
 * @property {number} dayScore
 * @property {number} [slotQuality] Window quality 0–100 at the final start time
 * @property {boolean} [peakAligned] Task energy matched to slot quality
 * @property {BlockNeighbor|null} [previousBlock] Block immediately before, on the final day
 * @property {BlockNeighbor|null} [nextBlock] Block immediately after, on the final day
 * @property {number} [dayPlannedMinutes] Total task minutes on the final day
 * @property {number} [dayCapacityMinutes] Sustainable focus capacity for the final day
 * @property {string} [sessionId] Work session this block belongs to
 * @property {string} [sessionKind] Config key of the session's kind
 * @property {string} [sessionLabel] Display name of the session's kind
 * @property {number} [positionInSession] Position within the session, counting from 1
 * @property {number} [sessionTaskCount] Tasks batched into the session
 * @property {number} [sessionStartMinutes] Session start on the final day
 * @property {number} [sessionEndMinutes] Session end on the final day
 * @property {string[]} [sessionPeers] Titles of other tasks in the same session
 */

export {};
