// Bracket generator: pools, bracket and draft schedule for one division in one step.
// Everything it writes is a draft; families see nothing until the schedule and bracket are published.
import {
  assignSlots,
  bracketSide,
  buildBracket,
  DEFAULT_TIEBREAKERS,
  easternDateKey,
  easternWallTimeToUtc,
  formatCalendarDate,
  isPoolToBracket,
  makePools,
  MAX_BRACKET_SIZE,
  nextPowerOfTwo,
  poolPairings,
  withConsolation,
  type BracketFormat,
  type BracketGenerateInput,
  type BracketGeneratorDto,
  type BracketPlan,
  type GenerateResult,
  type GeneratorSettings,
  type SlotRequest,
} from '@fd/shared';
import { createHash } from 'node:crypto';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, ne, notInArray } from 'drizzle-orm';
import { db } from '../db/client';
import { brackets, divisions, fields, games, gameVersions, registrations, teams, tournaments, tournamentVenues, venues } from '../db/schema';
import { audit } from '../lib/audit';
import type { AuthedContext } from '../lib/context';
import { ApiError, notFound } from '../lib/errors';
import { insertBracket, matchupLabel, retireDivision, seedNewBracket, started } from './brackets';
import { tournamentFieldIds, toProjection, type GameRow } from './schedule';
import { lockTournament } from './tournaments';

const DAY = 86_400_000;
const datesBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = Date.parse(from); d <= Date.parse(to); d += DAY) out.push(new Date(d).toISOString().slice(0, 10));
  return out;
};
const poolName = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
const dayName = (d: string) => formatCalendarDate(d, { weekday: 'long', month: 'long', day: 'numeric' });

const blockedReason = (list: GameRow[]) =>
  list.some((g) => !g.deletedAt && started(g)) ? "Some of this division's games are live or have scores, so its bracket can't be generated again." : null;

/** Per-division status, saved settings and the fields to choose from. */
export async function bracketGenerator(tournamentId: string): Promise<BracketGeneratorDto> {
  const [t] = await db.select().from(tournaments).where(eq(tournaments.id, tournamentId));
  if (!t) throw notFound('Tournament');
  const divs = await db.select().from(divisions).where(eq(divisions.tournamentId, tournamentId)).orderBy(asc(divisions.sortOrder), asc(divisions.name));
  const confirmed = await db.select({ divisionId: registrations.divisionId }).from(registrations).where(and(eq(registrations.tournamentId, tournamentId), eq(registrations.status, 'confirmed')));
  const allGames = await db.select().from(games).where(eq(games.tournamentId, tournamentId));
  const allBrackets = await db.select().from(brackets).where(eq(brackets.tournamentId, tournamentId));
  const parkFields = await db
    .select({ id: fields.id, name: fields.name, venueName: venues.name })
    .from(fields)
    .innerJoin(venues, eq(venues.id, fields.venueId))
    .innerJoin(tournamentVenues, eq(tournamentVenues.venueId, venues.id))
    .where(and(eq(tournamentVenues.tournamentId, tournamentId), eq(fields.isActive, true)));
  return {
    days: datesBetween(t.startsOn, t.endsOn),
    fields: parkFields.sort((a, b) => a.venueName.localeCompare(b.venueName) || a.name.localeCompare(b.name, 'en', { numeric: true })),
    divisions: divs.map((d) => {
      const gs = allGames.filter((g) => g.divisionId === d.id);
      const bs = allBrackets.filter((b) => b.divisionId === d.id);
      const current = gs.filter((g) => !g.deletedAt);
      const currentBrackets = bs.filter((b) => !b.replacedAt);
      const isDraft = current.length ? current.some((g) => !g.published) : currentBrackets.some((b) => b.status === 'draft');
      return {
        id: d.id,
        name: d.name,
        teams: confirmed.filter((r) => r.divisionId === d.id).length,
        status: !current.length && !currentBrackets.length ? 'none' : isDraft ? 'draft' : 'published',
        isPublic: gs.some((g) => g.published) || bs.some((b) => b.status === 'published'),
        blocked: blockedReason(gs),
        defaultGameMinutes: d.defaultGameMinutes,
        settings: d.generatorSettings,
      };
    }),
  };
}

/** Carries a finished dry run out of its transaction, which undoes everything it wrote. */
class DryRun extends Error {
  constructor(public result: GenerateResult) {
    super('dry run');
  }
}

/**
 * A dry run does the real work and then rolls it back, so the preview is exactly what saving creates.
 * Saving needs the preview's token: if anything it depends on changed since, nothing is saved.
 */
export async function generateBracket(ctx: AuthedContext, tournamentId: string, input: BracketGenerateInput): Promise<GenerateResult> {
  try {
    return await generate(ctx, tournamentId, input);
  } catch (e) {
    if (e instanceof DryRun) return e.result;
    throw e;
  }
}

function generate(ctx: AuthedContext, tournamentId: string, input: BracketGenerateInput): Promise<GenerateResult> {
  return db.transaction(async (tx) => {
    const t = await lockTournament(tx, tournamentId);
    if (t.status === 'completed' || t.status === 'canceled') throw new ApiError('INVALID_TRANSITION', `This tournament is ${t.status}.`);
    const [d] = await tx.select().from(divisions).where(and(eq(divisions.id, input.divisionId), eq(divisions.tournamentId, tournamentId)));
    if (!d) throw new ApiError('VALIDATION_FAILED', 'Choose a division in this tournament.', { fields: { divisionId: 'Invalid' } });

    // ---- Settings
    const parkFields = await tournamentFieldIds(tx, tournamentId);
    if (!parkFields.size) throw new ApiError('CONFLICT', "This tournament's facility has no active fields. Add them in Venues & fields first.");
    if (input.fieldIds.some((f) => !parkFields.has(f))) {
      throw new ApiError('VALIDATION_FAILED', "Choose active fields at this tournament's facility.", { fields: { fieldIds: 'Invalid' } });
    }
    const days = datesBetween(t.startsOn, t.endsOn);
    if (days.some((x) => !input.startTimes[x]) || Object.keys(input.startTimes).length !== days.length) {
      throw new ApiError('VALIDATION_FAILED', 'Enter an earliest start time for each tournament day.', { fields: { startTimes: 'Invalid' } });
    }
    // The time between starts covers the tournament's field turnaround, so the game itself is what is left.
    const durationMinutes = input.minutesBetweenStarts - t.fieldBufferMinutes;
    if (durationMinutes < 15) {
      throw new ApiError('VALIDATION_FAILED', `Allow at least ${t.fieldBufferMinutes + 15} minutes between starts. This tournament keeps ${t.fieldBufferMinutes} minutes free after each game.`, { fields: { minutesBetweenStarts: 'Too short' } });
    }
    // Locking the fields makes admins who share them (even from another tournament) take turns.
    const chosen = (await tx.select().from(fields).where(inArray(fields.id, input.fieldIds)).orderBy(asc(fields.id)).for('update')).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

    // ---- What is there now
    const current = {
      games: await tx.select().from(games).where(and(eq(games.divisionId, d.id), isNull(games.deletedAt))).orderBy(asc(games.id)).for('update'),
      brackets: await tx.select().from(brackets).where(and(eq(brackets.divisionId, d.id), isNull(brackets.replacedAt))).orderBy(asc(brackets.id)).for('update'),
    };
    const blocked = blockedReason(current.games);
    if (blocked) throw new ApiError('CONFLICT', blocked);
    const isPublic =
      (await tx.$count(games, and(eq(games.divisionId, d.id), isNotNull(games.published)))) > 0 || (await tx.$count(brackets, and(eq(brackets.divisionId, d.id), eq(brackets.status, 'published')))) > 0;

    const teamIds = (
      await tx
        .select({ teamId: registrations.teamId })
        .from(registrations)
        .where(and(eq(registrations.divisionId, d.id), eq(registrations.status, 'confirmed')))
        .orderBy(asc(registrations.createdAt), asc(registrations.id))
    ).map((r) => r.teamId);
    const min = input.format === 'double_elimination' ? 3 : 2;
    if (teamIds.length < min) throw new ApiError('CONFLICT', `${d.name} needs at least ${min} confirmed teams (has ${teamIds.length}).`);

    // ---- Matchups
    const poolToBracket = isPoolToBracket(input.format);
    const bracketFormat: BracketFormat | null = input.format === 'pool_to_single' || input.format === 'pool_to_single_no_consolation' ? 'single_elimination' : input.format === 'round_robin' ? null : input.format;
    const entrants = Math.min((poolToBracket && input.advance) || teamIds.length, teamIds.length);
    if (bracketFormat && entrants > MAX_BRACKET_SIZE) throw new ApiError('CONFLICT', `Brackets hold up to ${MAX_BRACKET_SIZE} teams (${d.name} has ${entrants}).`);
    const pools = input.format === 'round_robin' ? [teamIds] : poolToBracket ? makePools(teamIds, input.poolGames) : [];
    const poolGames = pools
      .flatMap((pool, pi) => poolPairings(pool, input.format === 'round_robin' ? Infinity : input.poolGames).map((p, i) => ({ ...p, key: `pool:${pi}:${i}`, pool: poolName(pi) })))
      .sort((a, b) => a.round - b.round);
    const main = bracketFormat && buildBracket(bracketFormat, { size: nextPowerOfTwo(entrants), entrants });
    const plan: BracketPlan | null = main && input.format === 'pool_to_single' ? withConsolation(main) : main;
    const played = (plan?.matchups.filter((m) => !m.slots.some((s) => s.isBye)) ?? []).sort((a, b) => a.round - b.round);
    const playedKeys = new Set(played.map((m) => m.key));

    // ---- Times and fields. Pools on every day but the last, bracket on the last; a one-day event fits both in.
    const split = poolToBracket && days.length > 1;
    const poolDays = split ? days.slice(0, -1) : days;
    const bracketDays = split ? days.slice(-1) : days;
    const windows = (dates: string[]) => dates.map((x) => ({ firstStart: easternWallTimeToUtc(x, input.startTimes[x]!), lastStart: easternWallTimeToUtc(x, input.lastStart) }));
    const requests: SlotRequest[] = [
      ...poolGames.map((g) => ({ key: g.key, durationMinutes, teamIds: [g.home, g.away], after: [], windows: windows(poolDays) })),
      ...played.map((m) => ({
        key: m.key,
        durationMinutes,
        teamIds: poolToBracket ? [] : m.slots.flatMap((s) => (s.seed ? [teamIds[s.seed - 1]!] : [])),
        after: [...plan!.edges.filter((e) => e.to === m.key && playedKeys.has(e.from)).map((e) => e.from), ...(split ? [] : poolGames.map((g) => g.key))],
        windows: windows(bracketDays),
      })),
    ];
    // Every other division's games count as taken, including other tournaments at the same park.
    const others = await tx
      .select()
      .from(games)
      .where(
        and(
          ne(games.divisionId, d.id),
          isNull(games.deletedAt),
          notInArray(games.status, ['canceled', 'postponed']),
          gte(games.startsAt, new Date(Date.parse(days[0]!) - DAY)),
          lt(games.startsAt, new Date(Date.parse(days.at(-1)!) + 2 * DAY)),
        ),
      );
    const slots = assignSlots(requests, {
      fieldIds: chosen.map((f) => f.id),
      fieldBufferMinutes: t.fieldBufferMinutes,
      minTeamRestMinutes: t.minTeamRestMinutes,
      busy: others.map((g) => ({ fieldId: g.fieldId, startsAt: g.startsAt!, durationMinutes: g.durationMinutes, teamIds: [g.homeTeamId, g.awayTeamId].filter((x) => x !== null) })),
    });

    const perTeam = pools.flat().map((id) => poolGames.filter((g) => g.home === id || g.away === id).length);
    const result: GenerateResult = {
      divisionId: d.id,
      divisionName: d.name,
      teams: teamIds.length,
      pools: pools.map((x) => x.length),
      poolGames: poolGames.length,
      poolGamesPerTeam: perTeam.length ? [Math.min(...perTeam), Math.max(...perTeam)] : null,
      bracketTeams: plan ? entrants : 0,
      bracketGames: played.length,
      consolationGames: played.filter((m) => bracketSide(m.key) === 'consolation').length,
      existing: { games: current.games.length, brackets: current.brackets.length, isPublic },
      days: [],
      games: [],
      problem: null,
      previewToken: '',
    };

    if (slots.size < requests.length) {
      const missing = (list: { key: string }[], kind: string, dates: string[]) => {
        const n = list.filter((g) => !slots.has(g.key)).length;
        return n ? [`${n} of ${list.length} ${kind} games on ${dates.map(dayName).join(' and ')}`] : [];
      };
      const what = [...missing(poolGames, 'pool', poolDays), ...missing(played, 'bracket', bracketDays)].join('; ');
      result.problem = `These games don't fit: ${what}. Nothing was saved. Add more fields, start earlier, or shorten the time between starts.`;
      if (input.dryRun) return result;
      throw new ApiError('CONFLICT', result.problem);
    }
    if (!input.dryRun && !input.replace && (current.games.length || current.brackets.length)) {
      throw new ApiError('CONFLICT', `${d.name} already has games or a bracket. Confirm that you want to replace them.`);
    }

    // ---- Write the draft
    await retireDivision(tx, ctx, current);
    const base = { tournamentId, divisionId: d.id, durationMinutes };
    const rows: (typeof games.$inferInsert)[] = poolGames.map((g) => ({ ...base, stage: 'pool', poolLabel: g.pool, homeTeamId: g.home, awayTeamId: g.away, ...slots.get(g.key)! }));
    const { format, poolGames: perTeamGames, advance, fieldIds, startTimes, minutesBetweenStarts, lastStart } = input;
    const settings: GeneratorSettings = { format, poolGames: perTeamGames, advance, fieldIds, startTimes, minutesBetweenStarts, lastStart };
    // Rank the standings the way the bracket will be seeded, unless the director already chose tie-breakers.
    const tiebreakers = poolToBracket && !d.tiebreakers.length ? { tiebreakers: DEFAULT_TIEBREAKERS, version: d.version + 1, updatedAt: new Date() } : {};
    await tx.update(divisions).set({ generatorSettings: settings, ...tiebreakers }).where(eq(divisions.id, d.id));
    let bracketId: string | null = null;
    if (plan) {
      const { bracket, matchupIds } = await insertBracket(tx, ctx, { tournamentId, divisionId: d.id, name: 'Championship Bracket', format: bracketFormat! }, plan);
      bracketId = bracket.id;
      for (const m of played) {
        const round = plan.rounds.find((r) => r.round === m.round)!;
        const label = matchupLabel(round.name, m.position, plan.matchups.filter((x) => x.round === m.round).length);
        rows.push({ ...base, stage: 'bracket', label, bracketMatchupId: matchupIds.get(m.key)!, homePlaceholder: 'TBD', awayPlaceholder: 'TBD', ...slots.get(m.key)! });
      }
    }
    const created = await tx.insert(games).values(rows).returning();
    await tx.insert(gameVersions).values(created.map((g) => ({ gameId: g.id, kind: 'draft_edit' as const, snapshot: toProjection(g), actorUserId: ctx.user.id, reason: 'Generated' })));
    // Seeds follow registration order when there is no pool play; otherwise they wait for the standings.
    if (bracketId) await seedNewBracket(tx, ctx, bracketId, poolToBracket ? [] : teamIds);

    // ---- Report
    const saved = await tx.select().from(games).where(inArray(games.id, created.map((g) => g.id)));
    const names = new Map((await tx.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, teamIds))).map((x) => [x.id, x.name]));
    const fieldOrder = new Map(chosen.map((f, i) => [f.id, i]));
    result.games = saved
      .sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime() || fieldOrder.get(a.fieldId!)! - fieldOrder.get(b.fieldId!)!)
      .map((g) => ({
        stage: g.stage,
        label: g.label ?? `Pool ${g.poolLabel}`,
        home: names.get(g.homeTeamId!) ?? g.homePlaceholder!,
        away: names.get(g.awayTeamId!) ?? g.awayPlaceholder!,
        fieldId: g.fieldId!,
        fieldName: chosen.find((f) => f.id === g.fieldId)!.name,
        startsAt: g.startsAt!.toISOString(),
      }));
    result.days = days.map((date) => {
      const times = result.games.filter((g) => easternDateKey(g.startsAt) === date).map((g) => g.startsAt);
      return { date, games: times.length, lastStart: times.at(-1) ?? '' };
    }).filter((x) => x.games);
    const before = [...current.games, ...current.brackets].map((x) => `${x.id}:${x.version}`);
    result.previewToken = createHash('sha256').update(JSON.stringify([settings, durationMinutes, teamIds, before, result.games])).digest('hex').slice(0, 32);
    if (input.dryRun) throw new DryRun(result);
    if (input.previewToken !== result.previewToken) {
      throw new ApiError('CONFLICT', 'Teams, games or fields changed since your preview, so nothing was saved. Review the updated preview, then save again.');
    }

    const starts = days.map((x) => `${dayName(x)} ${input.startTimes[x]}`).join(', ');
    await audit(tx, ctx, {
      action: 'bracket.generate',
      entityType: 'division',
      entityId: d.id,
      tournamentId,
      summary: `${d.name}: ${input.format}, ${created.length} games on ${chosen.map((f) => f.name).join(', ')}. Earliest starts: ${starts}. ${input.minutesBetweenStarts} minutes between starts.`,
      data: { division: d.name, ...settings, fieldNames: chosen.map((f) => f.name), replaced: result.existing },
    });
    return result;
  });
}
