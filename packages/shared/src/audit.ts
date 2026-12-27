// Plain-English wording for the Admin "Recent changes" list. The full audit log keeps the raw names.
import { STATUS_LABELS } from './enums';
import { FORMAT_LABELS } from './generate';

const ACTIONS: Record<string, string> = {
  'announcement.all_clear': 'All clear posted',
  'announcement.edit_published': 'Notice edited',
  'announcement.publish': 'Notice posted',
  'announcement.withdraw': 'Notice withdrawn',
  'bracket.create': 'Bracket created',
  'bracket.delete': 'Bracket deleted',
  'bracket.generate': 'Brackets and games generated',
  'bracket.keep_downstream': 'Later bracket results kept',
  'bracket.override_slot': 'Bracket team changed',
  'bracket.publish': 'Bracket published',
  'bracket.reset_downstream': 'Later bracket results cleared',
  'bracket.seed': 'Bracket seeds saved',
  'division.create': 'Division added',
  'division.delete': 'Division deleted',
  'division.update': 'Division updated',
  'game.correct_final': 'Final score corrected',
  'game.draft_delete': 'Game removed from schedule',
  'game.finalize': 'Final score entered',
  'game.update': 'Game updated',
  'game_assignment.add': 'Scorekeeper assigned',
  'photo.delete': 'Homepage photo deleted',
  'photo.reorder': 'Homepage photos reordered',
  'photo.update': 'Homepage photo changed',
  'photo.upload': 'Homepage photo added',
  'registration.capacity_override': 'Team added over capacity',
  'registration.payment_status': 'Payment status changed',
  'registration.status': 'Registration status changed',
  'registrations.export': 'Registrations exported',
  'role.grant': 'Staff role added',
  'role.revoke': 'Staff role removed',
  'roster.staff_view': 'Roster viewed',
  'roster_snapshot.staff_revise': 'Submitted roster changed',
  'schedule.publish': 'Schedule published',
  'tournament.create': 'Tournament created',
  'tournament.roster_lock': 'Rosters locked',
  'tournament.roster_unlock': 'Rosters unlocked',
  'tournament.transition': 'Tournament status changed',
  'tournament.update': 'Tournament details updated',
};

const sentence = (s: string) => {
  const words = s.replace(/[._]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const auditActionLabel = (action: string) => ACTIONS[action] ?? sentence(action);

/** The stored summary with internal codes replaced; null when it adds nothing a reader could use. */
export function auditSummaryText(action: string, summary: string | null): string | null {
  if (!summary || action === 'schedule.publish') return null;
  if (action === 'bracket.create') return summary.split(':')[0]!;
  const kind = action.split('.')[0]!;
  const words: Record<string, string> = {
    ...FORMAT_LABELS,
    ...(kind === 'tournament' ? STATUS_LABELS.tournament : kind === 'game' ? STATUS_LABELS.game : kind === 'registration' ? { ...STATUS_LABELS.payment, ...STATUS_LABELS.registration } : {}),
  };
  // Only swap bare codes in summaries the system wrote; names and titles that people typed are left alone.
  const codes = action === 'tournament.transition' || kind === 'game' || kind === 'registration' || action === 'bracket.generate' || kind === 'role';
  if (!codes) return summary.replace(/^\[\w+\] /, '');
  return summary.replace(/\b[a-z]+(?:_[a-z]+)*\b/g, (w) => words[w] ?? w.replace(/_/g, ' ')).replace(/division\(s\)/, 'divisions').replace(/result\(s\)/, 'results');
}
