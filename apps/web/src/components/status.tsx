import { STATUS_LABELS, tournamentStatusLabel, type GameStatus, type PaymentStatus, type RegistrationStatus, type StatusView } from '@fd/shared';
import { Radio } from 'lucide-react';
import { Badge, type Tone } from './ui';

/** Event-level badges (spec §4): text is always present; colour is reinforcement only. */
export function TournamentBadges({ waitlist, staff, ...t }: StatusView & { schedulePublishedAt?: string | null; waitlist?: boolean; staff?: boolean }) {
  const full = t.registrationState === 'open' && t.allDivisionsFull;
  const tone: Tone =
    t.status === 'canceled' ? 'danger'
    : t.status === 'in_progress' ? 'flame'
    : t.registrationState === 'open' ? (full ? (staff || waitlist ? 'warn' : 'danger') : 'ok')
    : t.registrationState === 'not_yet_open' && t.status !== 'draft' ? 'info'
    : 'neutral';
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge tone={tone}>{tournamentStatusLabel(t, { waitlist, staff })}</Badge>
      {t.schedulePublishedAt && t.status !== 'completed' && t.status !== 'canceled' && <Badge tone="info">Schedule Published</Badge>}
    </div>
  );
}

const regTone: Record<RegistrationStatus, Tone> = {
  draft: 'neutral',
  submitted: 'info',
  pending_review: 'warn',
  confirmed: 'ok',
  waitlisted: 'warn',
  rejected: 'danger',
  withdrawn: 'neutral',
  canceled: 'neutral',
};
export const RegistrationBadge = ({ status }: { status: RegistrationStatus }) => (
  <Badge tone={regTone[status]}>
    {STATUS_LABELS.registration[status]}
  </Badge>
);

const payTone: Record<PaymentStatus, Tone> = {
  not_required: 'neutral',
  not_started: 'neutral',
  pending_external: 'warn',
  paid_verified: 'ok',
  manually_verified: 'ok',
  failed: 'danger',
  refunded: 'neutral',
  disputed: 'danger',
};
export const PaymentBadge = ({ status }: { status: PaymentStatus }) => <Badge tone={payTone[status]}>{STATUS_LABELS.payment[status]}</Badge>;

const gameTone: Record<GameStatus, Tone> = {
  scheduled: 'neutral',
  delayed: 'warn',
  in_progress: 'flame',
  suspended: 'warn',
  postponed: 'warn',
  canceled: 'danger',
  final: 'sky',
};
export function GameStatusBadge({ status, forfeit }: { status: GameStatus; forfeit?: boolean }) {
  return (
    <Badge tone={gameTone[status]}>
      {status === 'in_progress' && <Radio className="size-3.5" aria-hidden />}
      {status === 'in_progress' ? 'Live' : status === 'final' && forfeit ? 'Final (Forfeit)' : STATUS_LABELS.game[status]}
    </Badge>
  );
}
