// Response DTOs. Public types are deliberately narrow "safe projections" (spec §14):
// they never contain contact details or payment data, and player names only in PublicTeamPage (ADR-029).
import type { BracketFormat, BracketSide } from './bracket';
import type {
  AnnouncementCategory,
  AnnouncementScope,
  AnnouncementSeverity,
  AnnouncementStatus,
  GameResultType,
  GameStage,
  GameStatus,
  PaymentStatus,
  RegistrationStatus,
  ReviewMode,
  StaffRole,
  TournamentStatus,
} from './enums';
import type { Tiebreaker } from './results';
import type { GeneratorSettings } from './schemas';
import type { RegistrationState } from './status';

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PublicVenueRef {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  state: string | null;
}

export interface PublicDivision {
  id: string;
  name: string;
  ageLabel: string;
  classification: string | null;
  entryFeeCents: number | null;
  /** Null until the team limit is decided. */
  capacity: number | null;
  /** Null when the count shouldn't be shown (e.g. registration not open). */
  spotsRemaining: number | null;
  /** Teams holding a spot (confirmed or under review). */
  teamsEntered: number;
  isFull: boolean;
  waitlistAvailable: boolean;
  gameFormat: string | null;
  rulesText: string | null;
}

export interface PublicTournamentSummary {
  id: string;
  slug: string;
  title: string;
  /** Status right now: staff's choice adjusted for the event dates (see status.ts). */
  status: TournamentStatus;
  startsOn: string;
  endsOn: string;
  region: string | null;
  summary: string | null;
  category: string | null;
  /** Lowest to highest division fee, e.g. "$100-$400". Null when no division has one. */
  feeRange: string | null;
  feeInfo: string | null;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  registrationState: RegistrationState;
  venues: PublicVenueRef[];
  ageLabels: string[];
  allDivisionsFull: boolean;
  schedulePublishedAt: string | null;
  isDemo: boolean;
}

export interface PublicTournamentDetail extends PublicTournamentSummary {
  gameGuarantee: string | null;
  ageCutoff: string | null;
  description: string | null;
  rulesText: string | null;
  refundPolicyUrl: string | null;
  operationalContacts: string | null;
  divisions: PublicDivision[];
  rosterLocksAt: string | null;
  activeAlerts: PublicAnnouncement[];
}

export interface PublicTeamRef {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
}

/** A confirmed team's page inside one tournament. */
export interface PublicTeamPage extends PublicTeamRef {
  divisions: string[];
  roster: { playerName: string; jerseyNumber: string }[];
}

export interface PublicGame {
  id: string;
  divisionId: string;
  divisionName: string;
  stage: GameStage;
  poolLabel: string | null;
  label: string | null;
  startsAt: string | null;
  durationMinutes: number;
  field: { id: string; name: string; venueId: string; venueName: string; venueSlug: string } | null;
  home: PublicTeamRef | null;
  away: PublicTeamRef | null;
  homePlaceholder: string | null;
  awayPlaceholder: string | null;
  status: GameStatus;
  resultType: GameResultType;
  homeScore: number | null;
  awayScore: number | null;
  winner: 'home' | 'away' | null;
  updatedAt: string;
  bracketRoundName: string | null;
}

export interface PublicSchedule {
  tournamentId: string;
  publishedAt: string | null;
  versionNumber: number | null;
  lastUpdatedAt: string | null;
  games: PublicGame[];
  /** Divisions staff have only draft games for. The ids alone, never the games. */
  unpostedDivisionIds: string[];
}

export interface PublicAnnouncement {
  id: string;
  tournamentId: string | null;
  tournamentSlug: string | null;
  scope: AnnouncementScope;
  scopeLabel: string;
  severity: AnnouncementSeverity;
  category: AnnouncementCategory;
  status: AnnouncementStatus;
  title: string;
  body: string;
  effectiveAt: string | null;
  expiresAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
  allClearMessage: string | null;
  affectedGameIds: string[];
  linkUrl: string | null;
  source: string | null;
  authorName: string | null;
}

export interface PublicBracketSlot {
  id: string;
  position: 'top' | 'bottom';
  seed: number | null;
  isBye: boolean;
  team: PublicTeamRef | null;
  placeholder: string;
}

export interface PublicBracketMatchup {
  id: string;
  round: number;
  position: number;
  slots: [PublicBracketSlot, PublicBracketSlot];
  game: PublicGame | null;
  winnerSlot: 'top' | 'bottom' | null;
  advancesTo: { matchupId: string; slot: 'top' | 'bottom' } | null;
}

export interface PublicBracket {
  id: string;
  divisionId: string;
  divisionName: string;
  name: string;
  size: number;
  format: BracketFormat;
  rounds: { round: number; name: string; side: BracketSide }[];
  matchups: PublicBracketMatchup[];
  publishedAt: string | null;
  updatedAt: string;
}

export interface PublicStandingsDivision {
  divisionId: string;
  divisionName: string;
  pools: {
    poolLabel: string | null;
    official: boolean;
    explanation: string[];
    rows: {
      rank: number;
      team: PublicTeamRef;
      gamesPlayed: number;
      wins: number;
      losses: number;
      ties: number;
      runsScored: number;
      runsAllowed: number;
      runDifferential: number;
      winPct: number;
      unresolvedTie: boolean;
    }[];
  }[];
}

// ---- Authenticated -------------------------------------------------------------------------

export interface MeResponse {
  user: { id: string; name: string; email: string; emailVerified: boolean; twoFactorEnabled: boolean } | null;
  roles: { role: StaffRole; tournamentId: string | null }[];
  isStaff: boolean;
}

export interface ManagerTeam {
  id: string;
  name: string;
  organizationName: string | null;
  ageGroup: string;
  city: string | null;
  state: string | null;
  coachContactName: string | null;
  coachContactPhone: string | null;
  coachContactEmail: string | null;
  rosterCount: number;
  rosterVersion: number;
  version: number;
  activeRegistrations: number;
  createdAt: string;
}

export interface RosterEntryDto {
  id: string;
  playerName: string;
  jerseyNumber: string;
}

export interface RosterDto {
  teamId: string;
  version: number;
  entries: RosterEntryDto[];
  /** Locks from registrations whose tournament roster deadline has passed. */
  locks: { registrationId: string; tournamentTitle: string; lockedAt: string }[];
  isLocked: boolean;
}

export interface RosterSnapshotDto {
  id: string;
  registrationId: string;
  revision: number;
  entries: { playerName: string; jerseyNumber: string }[];
  createdAt: string;
  reason: string | null;
}

export interface RegistrationDto {
  id: string;
  referenceCode: string;
  status: RegistrationStatus;
  paymentStatus: PaymentStatus;
  team: { id: string; name: string };
  tournament: { id: string; slug: string; title: string; startsOn: string; endsOn: string; rosterLocksAt: string | null };
  division: { id: string; name: string; ageLabel: string };
  waitlistPosition: number | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  timeline: { at: string; from: RegistrationStatus | null; to: RegistrationStatus; reason: string | null; byStaff: boolean }[];
  latestSnapshot: RosterSnapshotDto | null;
}

export interface AdminRegistrationDto extends RegistrationDto {
  manager: { id: string; name: string; email: string };
  rosterCount: number;
  notes: string | null;
}

export interface AdminTournament {
  id: string;
  slug: string;
  title: string;
  /** What staff last set. Lifecycle buttons work from this. */
  status: TournamentStatus;
  /** Status right now, the same value the public pages show. */
  currentStatus: TournamentStatus;
  registrationState: RegistrationState;
  allDivisionsFull: boolean;
  startsOn: string;
  endsOn: string;
  region: string | null;
  category: string | null;
  summary: string | null;
  description: string | null;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  rosterLocksAt: string | null;
  feeInfo: string | null;
  gameGuarantee: string | null;
  ageCutoff: string | null;
  refundPolicyUrl: string | null;
  rulesText: string | null;
  operationalContacts: string | null;
  reviewMode: ReviewMode;
  waitlistEnabled: boolean;
  paymentRequired: boolean;
  publicTeamNames: boolean;
  fieldBufferMinutes: number;
  minTeamRestMinutes: number;
  venueIds: string[];
  isDemo: boolean;
  version: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  divisions: AdminDivision[];
  counts: { confirmed: number; pending: number; waitlisted: number; games: number; unpublishedGameChanges: number };
}

export interface AdminDivision {
  id: string;
  name: string;
  ageLabel: string;
  classification: string | null;
  entryFeeCents: number | null;
  capacity: number | null;
  rosterMin: number | null;
  rosterMax: number | null;
  allowDuplicateJersey: boolean;
  rulesText: string | null;
  gameFormat: string | null;
  defaultGameMinutes: number;
  tiesAllowedInPool: boolean;
  tiebreakers: Tiebreaker[];
  runDifferentialCap: number | null;
  standingsSignedOff: boolean;
  sortOrder: number;
  version: number;
  heldSpots: number;
  waitlisted: number;
}

export interface AdminGame {
  id: string;
  version: number;
  divisionId: string;
  stage: GameStage;
  poolLabel: string | null;
  label: string | null;
  fieldId: string | null;
  startsAt: string | null;
  date: string | null;
  time: string | null;
  durationMinutes: number;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homePlaceholder: string | null;
  awayPlaceholder: string | null;
  status: GameStatus;
  resultType: GameResultType;
  homeScore: number | null;
  awayScore: number | null;
  forfeitWinner: 'home' | 'away' | null;
  bracketMatchupId: string | null;
  isPublished: boolean;
  hasUnpublishedChanges: boolean;
  updatedAt: string;
}

export interface AuditEventDto {
  id: string;
  at: string;
  actor: { id: string; name: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  tournamentId: string | null;
  reason: string | null;
  summary: string | null;
}

/** What the generator created, or would create on a dry run. */
export interface GenerateResult {
  divisionId: string;
  divisionName: string;
  teams: number;
  pools: number[];
  poolGames: number;
  /** Fewest and most pool games any team plays. */
  poolGamesPerTeam: [number, number] | null;
  bracketTeams: number;
  /** Every bracket game, consolation included. */
  bracketGames: number;
  consolationGames: number;
  /** What it replaces. */
  existing: { games: number; brackets: number; isPublic: boolean };
  days: { date: string; games: number; lastStart: string }[];
  games: { stage: GameStage; label: string; home: string; away: string; fieldId: string; fieldName: string; startsAt: string }[];
  /** Why the games don't fit; nothing can be saved until this is null. */
  problem: string | null;
  previewToken: string;
}

/** Everything the generate buttons and settings form need. */
export interface BracketGeneratorDto {
  days: string[];
  fields: { id: string; name: string; venueName: string }[];
  divisions: {
    id: string;
    name: string;
    teams: number;
    status: 'none' | 'draft' | 'published';
    /** Families can see games or a bracket now, even if a newer draft is waiting. */
    isPublic: boolean;
    /** Why it can't be generated again; null when it can. */
    blocked: string | null;
    defaultGameMinutes: number;
    settings: GeneratorSettings | null;
  }[];
}

export interface HomepagePhoto {
  id: string;
  /** May be blank. */
  altText: string;
  focusX: number;
  focusY: number;
  /** Same photo at each stored width, smallest first. */
  sizes: { width: number; url: string }[];
}
export interface AdminHomepagePhoto extends HomepagePhoto {
  version: number;
  isVisible: boolean;
  isDemo: boolean;
}
