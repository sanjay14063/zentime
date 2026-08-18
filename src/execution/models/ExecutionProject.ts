/**
 * A project grouping tasks for batching and sequential execution rules.
 */
export interface ExecutionProject {
  /** Stable unique identifier. */
  id: string;

  /** Display name. */
  name: string;

  /**
   * How tasks within this project may be executed.
   * `sequential` blocks later tasks until earlier ones complete.
   */
  executionMode: 'independent' | 'sequential';

  /** Ordered or unordered list of member task IDs. */
  taskIds: string[];
}
