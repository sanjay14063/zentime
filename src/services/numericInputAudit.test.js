import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('numeric input audit', () => {
  const root = path.dirname(fileURLToPath(import.meta.url));

  it('does not coerce Pomodoro and wind-down settings with Number(event) on every keystroke', () => {
    const settings = readFileSync(path.join(root, '../views/SettingsView.jsx'), 'utf8');
    expect(settings).toMatch(/NumericDraftInput/);
    expect(settings).not.toMatch(/handlePomodoroSettingChange\('focusDuration', Number\(/);
    expect(settings).not.toMatch(/windDownMinutes: Number\(e\.target\.value\)/);
  });

  it('keeps task duration as a string draft instead of Number("")', () => {
    const taskForm = readFileSync(path.join(root, '../components/TaskForm.jsx'), 'utf8');
    expect(taskForm).toMatch(/setDuration\(e\.target\.value\)/);
    expect(taskForm).not.toMatch(/setDuration\(Number\(/);
  });
});
