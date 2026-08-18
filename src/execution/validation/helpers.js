/**
 * @typedef {import('../models/ExecutionValidation.ts').ValidationIssue} ValidationIssue
 * @typedef {import('../models/ExecutionValidation.ts').ValidationPassResult} ValidationPassResult
 */

/**
 * @param {string} pass
 * @param {ValidationIssue[]} issues
 * @returns {ValidationPassResult}
 */
export function createPassResult(pass, issues) {
  return {
    pass,
    valid: !issues.some((issue) => issue.severity === 'error'),
    issues,
  };
}

/**
 * @param {string} code
 * @param {string} message
 * @param {'error'|'warning'|'info'} severity
 * @param {Object} [extra]
 * @returns {ValidationIssue}
 */
export function issue(code, message, severity, extra = {}) {
  return { code, message, severity, ...extra };
}

/**
 * @param {ValidationPassResult[]} passes
 * @returns {import('../models/ExecutionValidation.ts').ExecutionValidationResult}
 */
export function aggregatePassResults(passes) {
  const errors = [];
  const warnings = [];

  for (const pass of passes) {
    for (const entry of pass.issues) {
      if (entry.severity === 'error') errors.push(entry);
      else if (entry.severity === 'warning') warnings.push(entry);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    passes,
  };
}
