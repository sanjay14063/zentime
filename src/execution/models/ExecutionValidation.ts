/**
 * Severity of a validation issue.
 */
export type ValidationSeverity = 'error' | 'warning' | 'info';

/**
 * A single validation finding from an input pass.
 */
export interface ValidationIssue {
  /** Stable machine code (e.g. `'duplicate_id.task'`). */
  code: string;

  /** Human-readable description. */
  message: string;

  /** How prominently this issue should surface. */
  severity: ValidationSeverity;

  /** Dot-path to the affected field when applicable. */
  path?: string;

  /** ID of the affected entity (task, commitment, project). */
  entityId?: string;
}

/**
 * Result of one named validation pass.
 */
export interface ValidationPassResult {
  /** Pass identifier (e.g. `'duplicateIds'`). */
  pass: string;

  /** Whether this pass completed without errors. */
  valid: boolean;

  /** Issues raised by this pass. */
  issues: ValidationIssue[];
}

/**
 * Aggregated output of all validation passes on an ExecutionContext.
 */
export interface ExecutionValidationResult {
  /** `true` when no pass reported errors. */
  valid: boolean;

  /** All error-severity issues across passes. */
  errors: ValidationIssue[];

  /** All warning-severity issues across passes. */
  warnings: ValidationIssue[];

  /** Per-pass breakdown. */
  passes: ValidationPassResult[];
}
