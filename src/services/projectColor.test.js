import { describe, expect, it } from 'vitest';
import {
  enrichBlocksWithProjectColor,
  getProjectColorFromMap,
  getProjectBlockStyle,
  isProjectColoredTaskBlock,
  normalizeProjectColor,
  resolveBlockProjectColor,
} from './projectColor.js';

describe('projectColor', () => {
  it('normalizes hex colors only', () => {
    expect(normalizeProjectColor('#6a82fb')).toBe('#6a82fb');
    expect(normalizeProjectColor('red')).toBeNull();
    expect(normalizeProjectColor(null)).toBeNull();
  });

  it('resolves project color from map', () => {
    const projects = new Map([['p1', { id: 'p1', color: '#4CAF50' }]]);
    expect(getProjectColorFromMap('p1', projects)).toBe('#4CAF50');
    expect(getProjectColorFromMap('missing', projects)).toBeNull();
  });

  it('enriches generated task blocks with project color', () => {
    const projects = new Map([['p1', { id: 'p1', color: '#E91E63' }]]);
    const tasksById = new Map([['t1', { id: 't1', projectId: 'p1' }]]);
    const blocks = [{
      id: 'b1',
      taskId: 't1',
      sourceType: 'task',
      layer: 'generated',
    }];

    const enriched = enrichBlocksWithProjectColor(blocks, projects, tasksById);
    expect(enriched[0].projectColor).toBe('#E91E63');
    expect(enriched[0].projectId).toBe('p1');
  });

  it('does not color commitment blocks', () => {
    expect(isProjectColoredTaskBlock({ sourceType: 'commitment', taskId: 't1' })).toBe(false);
    expect(resolveBlockProjectColor({ sourceType: 'commitment', taskId: 't1' }, new Map(), new Map())).toBeNull();
  });

  it('returns readable block styles via accent variables', () => {
    const style = getProjectBlockStyle('#6a82fb');
    expect(style['--project-accent']).toBe('#6a82fb');
    expect(style['--project-accent-surface']).toContain('#6a82fb');
    expect(style['--project-accent-surface']).toContain('26%');
  });

  it('prefers live project color over stale block color', () => {
    const projects = new Map([['p1', { id: 'p1', color: '#FF9800' }]]);
    const block = {
      taskId: 't1',
      sourceType: 'task',
      projectId: 'p1',
      projectColor: '#4CAF50',
    };
    expect(resolveBlockProjectColor(block, projects, new Map())).toBe('#FF9800');
  });

  it('colors scheduled blocks with taskId even without sourceType', () => {
    expect(isProjectColoredTaskBlock({ taskId: 't1', type: 'scheduled' })).toBe(true);
  });
});
