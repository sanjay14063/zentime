import type { DateKey } from '../models/common';

/**
 * A single hard-constraint violation on a candidate schedule.
 * Internal engine use only.
 */
export interface HardConstraintViolation {
  code: string;
  message: string;
  blockId?: string;
  taskId?: string;
  dateKey?: DateKey;
}

/**
 * Result of validating a schedule against hard constraints.
 */
export interface HardConstraintValidationResult {
  valid: boolean;
  violations: HardConstraintViolation[];
}
