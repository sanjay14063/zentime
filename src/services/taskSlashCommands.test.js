import { describe, expect, it } from 'vitest';
import { filterSlashCommands, findSlashQuery } from './taskSlashCommands.js';

describe('taskSlashCommands', () => {
  it('returns all commands for an empty query', () => {
    expect(filterSlashCommands('').map((item) => item.id)).toContain('checklist');
  });

  it('filters checklist when typing /che', () => {
    const results = filterSlashCommands('che');
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('checklist');
  });

  it('detects a slash query at the end of the current text', () => {
    expect(findSlashQuery('Notes /che')).toEqual({ query: 'che', fromOffset: 6 });
    expect(findSlashQuery('Notes /')).toEqual({ query: '', fromOffset: 6 });
    expect(findSlashQuery('Notes hello')).toBeNull();
  });
});
