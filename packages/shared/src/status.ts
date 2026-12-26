// The one place that decides what a tournament's status is right now. The stored status is what staff
// chose; the calendar (Eastern) overrides it once the event starts or ends. Public pages, Game Day,
// Admin and the registration rules all use these functions.
import { STATUS_LABELS, type TournamentStatus } from './enums';
import { easternDateKey, formatCalendarDate } from './time';

export type RegistrationState = 'not_yet_open' | 'open' | 'closed';

interface Dated {
  status: TournamentStatus;
  startsOn: string;
  endsOn: string;
}

/** Drafts and cancellations never change with the date; everything else follows the event's dates. */
export function currentTournamentStatus(t: Dated, now = new Date()): TournamentStatus {
  if (t.status === 'draft' || t.status === 'canceled' || t.status === 'completed') return t.status;
  const today = easternDateKey(now);
  if (today > t.endsOn) return 'completed';
  if (today >= t.startsOn) return 'in_progress';
  return t.status === 'in_progress' ? 'registration_closed' : t.status;
}

export function registrationState(t: Dated & { registrationOpensAt: Date | null; registrationClosesAt: Date | null }, now = new Date()): RegistrationState {
  const status = currentTournamentStatus(t, now);
  if (status !== 'published_open') return status === 'draft' || status === 'coming_soon' ? 'not_yet_open' : 'closed';
  if (t.registrationOpensAt && now < t.registrationOpensAt) return 'not_yet_open';
  if (t.registrationClosesAt && now >= t.registrationClosesAt) return 'closed';
  return 'open';
}

export interface StatusView {
  /** Result of `currentTournamentStatus`. */
  status: TournamentStatus;
  registrationState: RegistrationState;
  registrationOpensAt: string | null;
  allDivisionsFull: boolean;
}

/** Wording for the status badge. Families only need "Full"; staff see that registration is also still open. */
export function tournamentStatusLabel(t: StatusView, opts: { waitlist?: boolean; staff?: boolean } = {}): string {
  if (t.status !== 'published_open' && t.status !== 'registration_closed') return STATUS_LABELS.tournament[t.status];
  if (t.registrationState === 'open') {
    const open = STATUS_LABELS.tournament.published_open;
    if (!t.allDivisionsFull) return open;
    return opts.staff ? `${open} - Full` : opts.waitlist ? 'Waitlist' : 'Full';
  }
  if (t.registrationState === 'not_yet_open') {
    return t.registrationOpensAt ? `Opens ${formatCalendarDate(easternDateKey(t.registrationOpensAt), { month: 'short', day: 'numeric' })}` : 'Coming Soon';
  }
  return STATUS_LABELS.tournament.registration_closed;
}
