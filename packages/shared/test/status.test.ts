import { describe, expect, it } from 'vitest';
import { currentTournamentStatus, registrationState, tournamentStatusLabel, type TournamentStatus } from '../src';

const event = (status: TournamentStatus, over = {}) => ({ status, startsOn: '2026-10-15', endsOn: '2026-10-16', registrationOpensAt: null, registrationClosesAt: null, ...over });
const before = new Date('2026-10-01T12:00:00Z');
const during = new Date('2026-10-15T12:00:00Z');
const after = new Date('2026-10-17T12:00:00Z');
const label = (t: ReturnType<typeof event>, now: Date, full = false, opts = {}) =>
  tournamentStatusLabel({ status: currentTournamentStatus(t, now), registrationState: registrationState(t, now), registrationOpensAt: null, allDivisionsFull: full }, opts);

describe('tournament status by date', () => {
  it('before the event: follows what staff chose', () => {
    expect(currentTournamentStatus(event('published_open'), before)).toBe('published_open');
    expect(registrationState(event('published_open'), before)).toBe('open');
    expect(label(event('registration_closed'), before)).toBe('Registration Closed');
    // Marked in progress too early: nothing is being played yet.
    expect(currentTournamentStatus(event('in_progress'), before)).toBe('registration_closed');
  });

  it('during the event: in progress, with registration closed', () => {
    for (const s of ['published_open', 'registration_closed', 'in_progress'] as const) {
      expect(currentTournamentStatus(event(s), during)).toBe('in_progress');
      expect(registrationState(event(s), during)).toBe('closed');
    }
  });

  it('after the event: completed, never open for registration', () => {
    for (const s of ['published_open', 'registration_closed', 'in_progress', 'completed'] as const) {
      expect(currentTournamentStatus(event(s), after)).toBe('completed');
      expect(registrationState(event(s, { registrationClosesAt: new Date('2027-01-01') }), after)).toBe('closed');
      expect(label(event(s), after, true, { staff: true })).toBe('Completed');
    }
  });

  it('changes at midnight Eastern, not UTC', () => {
    expect(currentTournamentStatus(event('in_progress'), new Date('2026-10-17T03:59:00Z'))).toBe('in_progress'); // 11:59 PM EDT
    expect(currentTournamentStatus(event('in_progress'), new Date('2026-10-17T04:00:00Z'))).toBe('completed');
  });

  it('keeps canceled events canceled and drafts drafts on any date', () => {
    for (const now of [before, during, after]) {
      expect(label(event('canceled'), now, true)).toBe('Canceled');
      expect(label(event('draft'), now)).toBe('Draft');
      expect(registrationState(event('canceled'), now)).toBe('closed');
      expect(registrationState(event('draft'), now)).not.toBe('open');
    }
  });

  it('labels a full event for families and for staff', () => {
    const t = event('published_open');
    expect(label(t, before, true)).toBe('Full');
    expect(label(t, before, true, { waitlist: true })).toBe('Waitlist');
    expect(label(t, before, true, { staff: true })).toBe('Registration Open - Full');
    expect(label(t, before, false, { staff: true })).toBe('Registration Open');
  });

  it('registration opening soon: public wording until the event starts, never open', () => {
    const t = event('coming_soon');
    expect(label(t, before)).toBe('Registration opening soon');
    expect(registrationState(t, before)).toBe('not_yet_open');
    expect(label(t, during)).toBe('In Progress');
    expect(registrationState(t, during)).toBe('closed');
  });

  it('respects registration opening and closing times', () => {
    expect(registrationState(event('published_open', { registrationOpensAt: new Date('2026-10-02') }), before)).toBe('not_yet_open');
    expect(registrationState(event('published_open', { registrationClosesAt: before }), before)).toBe('closed');
  });
});
