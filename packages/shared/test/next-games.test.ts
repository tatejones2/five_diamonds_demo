import { describe, expect, it } from 'vitest';
import { divisionsWithGames, formatEasternRelativeDay, nextGames, type PublicGame } from '../src';

const now = new Date('2027-03-06T15:00:00Z'); // Saturday 10:00 AM Eastern
let n = 0;
const game = (startsAt: string | null, over: Partial<PublicGame> = {}) => ({ id: `g${++n}`, divisionId: '7U', startsAt, durationMinutes: 90, status: 'scheduled', ...over }) as PublicGame;
const show = (games: PublicGame[], division = '', at = now) => {
  const r = nextGames('in_progress', games, division, at);
  return [r.kind, ...r.games.map((g) => g.id)];
};

describe('next game box', () => {
  const nine = '2027-03-06T14:00:00Z', noon = '2027-03-06T17:00:00Z', two = '2027-03-06T19:00:00Z', sunday = '2027-03-07T14:00:00Z';

  it('canceled and finished tournaments win over any games', () => {
    const live = game(nine, { status: 'in_progress' });
    expect(nextGames('canceled', [live], '', now)).toEqual({ kind: 'canceled', games: [] });
    expect(nextGames('completed', [live], '', now)).toEqual({ kind: 'completed', games: [] });
  });

  it('says the schedule is not posted when there are no public games, overall or in the chosen division', () => {
    expect(show([])).toEqual(['not_posted']);
    expect(show([game(noon)], '8U')).toEqual(['not_posted']);
  });

  it('shows every live game before anything still to come', () => {
    const [a, b] = [game(nine, { status: 'in_progress' }), game(nine, { status: 'in_progress', divisionId: '8U' })];
    expect(show([game(noon), a, b])).toEqual(['live', a.id, b.id]);
    expect(show([game(noon), a, b], '8U')).toEqual(['live', b.id]);
  });

  it('shows the games sharing the next start time, skipping canceled, postponed and finished ones', () => {
    const [a, b, later] = [game(noon), game(noon, { status: 'delayed' }), game(two, { divisionId: '8U' })];
    const games = [later, a, b, game(noon, { status: 'canceled' }), game(noon, { status: 'postponed' }), game(noon, { status: 'final' })];
    expect(show(games)).toEqual(['upcoming', a.id, b.id]);
    expect(show(games, '8U')).toEqual(['upcoming', later.id]);
  });

  it('keeps an unmarked game up during its time slot, then moves on', () => {
    const [unmarked, next] = [game(nine), game(noon)];
    expect(show([unmarked, next])).toEqual(['upcoming', unmarked.id]);
    expect(show([unmarked, next], '', new Date('2027-03-06T15:31:00Z'))).toEqual(['upcoming', next.id]);
    // Nothing after it: still up later that day, gone the next.
    expect(show([unmarked], '', new Date('2027-03-06T22:00:00Z'))).toEqual(['upcoming', unmarked.id]);
    expect(show([unmarked], '', new Date('2027-03-07T15:00:00Z'))).toEqual(['none']);
  });

  it('shows games with no time yet only after those with one', () => {
    const [tbd, timed] = [game(null), game(sunday)];
    expect(show([tbd, timed])).toEqual(['upcoming', timed.id]);
    expect(show([tbd])).toEqual(['upcoming', tbd.id]);
  });

  it('ends with no more games, unless one was stopped partway', () => {
    expect(show([game(nine, { status: 'final' }), game(noon, { status: 'canceled' })])).toEqual(['none']);
    const stopped = game(nine, { status: 'suspended' });
    expect(show([stopped])).toEqual(['suspended', stopped.id]);
  });

  it('lists divisions with public games and those not posted yet', () => {
    expect([...divisionsWithGames({ games: [game(noon), game(two)], unpostedDivisionIds: ['9U'] })]).toEqual(['7U', '9U']);
  });

  it('names days by the Eastern calendar, across the clock change', () => {
    expect(formatEasternRelativeDay('2027-03-07T04:30:00Z', now)).toBe('Today'); // 11:30 PM
    expect(formatEasternRelativeDay('2027-03-07T05:30:00Z', now)).toBe('Tomorrow');
    expect(formatEasternRelativeDay('2027-03-13T15:00:00Z', now)).toBe('Sat, Mar 13');
    expect(formatEasternRelativeDay('2027-03-15T13:00:00Z', new Date('2027-03-14T05:30:00Z'))).toBe('Tomorrow'); // clocks change Mar 14
  });
});
