import { expect, it } from 'vitest';
import { auditActionLabel, auditSummaryText } from '../src';

it('describes audit entries in plain English', () => {
  expect(auditActionLabel('bracket.create')).toBe('Bracket created');
  expect(auditActionLabel('some_new.thing')).toBe('Some new thing');
  expect(auditSummaryText('bracket.create', 'Championship Bracket: 8 teams, single_elimination, size 8')).toBe('Championship Bracket');
  expect(auditSummaryText('tournament.transition', 'published_open → draft')).toBe('Registration Open → Draft');
  expect(auditSummaryText('game.finalize', 'in_progress 4-3 → final 7-4 (winner advanced)')).toBe('In Progress 4-3 → Final 7-4 (winner advanced)');
  expect(auditSummaryText('schedule.publish', 'v1: +51 ~0 -0')).toBeNull();
  expect(auditSummaryText('division.create', '10U final_four')).toBe('10U final_four');
});
