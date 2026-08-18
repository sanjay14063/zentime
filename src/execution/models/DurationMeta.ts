/**
 * Duration provenance — how a task's scheduling duration was determined.
 */
export type DurationSourceType = 'USER' | 'HEURISTIC' | 'DEFAULT' | 'HISTORY';

/** How certain the scheduler should treat the duration. */
export type DurationConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export interface DurationEstimateComponents {
  verb?: string;
  verbTier?: 'quick' | 'medium' | 'heavy';
  categoryId?: string;
  categoryLabel?: string;
  objectHints?: string[];
  titleComplexity?: 'short' | 'medium' | 'long';
  projectContext?: boolean;
}

export interface ResolvedDuration {
  /** Scheduler uses this single value (midpoint of range when estimated). */
  minutes: number;
  minMinutes: number;
  maxMinutes: number;
  durationSource: DurationSourceType;
  durationConfidence: DurationConfidence;
  sourceLabel: string;
  ruleId?: string;
  matchedKeywords?: string[];
  reasoning?: string[];
  components?: DurationEstimateComponents;
}
