// Tournament generator: pools, bracket and draft schedule for whole divisions in one step.
// Everything it writes is a draft; families see nothing until the schedule and brackets are published.
import {
  assignSlots,
  bracketSide,
  buildBracket,
  DEFAULT_TIEBREAKERS,
  easternDateKey,
  easternTimeKey,
  easternWallTimeToUtc,
  makePools,
  MAX_BRACKET_SIZE,
  nextPowerOfTwo,
  poolPairings,
  withConsolation,
  type BracketFormat,
  type BracketGenerateInput,
  type BracketPlan,
  type GenerateResult,
  type SlotRequest,
} from '@fd/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { brackets, divisions, games, gameVersions, registrations } from '../db/schema';
import { audit } from '../lib/audit';
import type { AuthedContext } from '../lib/context';
import { ApiError } from '../lib/errors';
import { insertBracket, matchupLabel, removeBracket, seedNewBracket } from './brackets';
import { toProjection, tournamentFieldIds } from './schedule';
import { lockTournament } from './tournaments';

const datesBetween = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = Date.parse(from); d <= Date.parse(to); d += 86_400_000) out.push(new Date(d).toISOString().slice(0, 10));
  return out;
};

const poolName = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

export async function generateBrackets(ctx: AuthedContext, tournamentId: string, input: BracketGenerateInput): Promise<GenerateResult> {
  return db.transaction(async (tx) => {
    const t = await lockTournament(tx, tournamentId);
    if (t.status === 'completed' || t.status === 'canceled') throw new ApiError('INVALID_TRANSITION', `This tournament is ${t.status}.`);
    const wanted = new Set(input.divisionIds);
    const divs = (await tx.select().from(divisions).where(eq(divisions.tournamentId, tournamentId)).orderBy(asc(divisions.sortOrder))).filter((d) => wanted.has(d.id));
    if (divs.length !== wanted.size) throw new ApiError('VALIDATION_FAILED', 'Choose divisions in this tournament.', { fields: { divisionIds: 'Invalid' } });
    const fieldIds = [...(await tournamentFieldIds(tx, tournamentId))];
    if (!fieldIds.length) throw new ApiError('CONFLICT', 'Add a venue with fields to this tournament first.');

    const regs = await tx
      .select({ divisionId: registrations.divisionId, teamId: registrations.teamId })
      .from(registrations)
      .where(and(eq(registrations.tournamentId, tournamentId), eq(registrations.status, 'confirmed')))
      .orderBy(asc(registrations.createdAt), asc(registrations.id));
    const current = await tx.select().from(games).where(and(eq(games.tournamentId, tournamentId), isNull(games.deletedAt))).for('update');
    const currentBrackets = await tx.select().from(brackets).where(eq(brackets.tournamentId, tournamentId)).for('update');

    const days = datesBetween(t.startsOn, t.endsOn);
    const windows = (dates: string[]) => dates.map((d) => ({ firstStart: easternWallTimeToUtc(d, input.firstStart), lastStart: easternWallTimeToUtc(d, input.lastStart) }));
    const pooled = input.format === 'pool_to_single' || input.format === 'round_robin';
    const bracketFormat: BracketFormat | null = input.format === 'pool_to_single' ? 'single_elimination' : input.format === 'round_robin' ? null : input.format;
    // Pools on every day but the last, bracket on the last. A one-day event fits both into that day.
    const split = input.format === 'pool_to_single' && days.length > 1;
    const poolWindows = windows(split ? days.slice(0, -1) : days);
    const bracketWindows = windows(split ? days.slice(-1) : days);

    const plans = divs.map((d) => {
      const teamIds = regs.filter((r) => r.divisionId === d.id).map((r) => r.teamId);
      const existing = { games: current.filter((g) => g.divisionId === d.id), brackets: currentBrackets.filter((b) => b.divisionId === d.id) };
      const min = input.format === 'double_elimination' ? 3 : 2;
      const entrants = Math.min(input.format === 'pool_to_single' && input.advance ? input.advance : teamIds.length, teamIds.length);
      const skipped =
        existing.brackets.some((b) => b.status === 'published') || existing.games.some((g) => g.published || g.status !== 'scheduled' || g.homeScore !== null || g.awayScore !== null)
          ? 'Already has a published bracket, or games that are published or started.'
          : teamIds.length < min
            ? `Needs at least ${min} confirmed teams (has ${teamIds.length}).`
            : bracketFormat && entrants > MAX_BRACKET_SIZE
              ? `Brackets hold up to ${MAX_BRACKET_SIZE} teams (has ${entrants}).`
              : null;

      const pools = skipped || !pooled ? [] : input.format === 'round_robin' ? [teamIds] : makePools(teamIds, input.poolGames);
      const poolGames = pools.flatMap((pool, pi) =>
        poolPairings(pool, input.format === 'round_robin' ? Infinity : input.poolGames).map((p, i) => ({ ...p, key: `${d.id}:pool:${pi}:${i}`, pool: poolName(pi) })),
      );
      const main = skipped || !bracketFormat ? null : buildBracket(bracketFormat, { size: nextPowerOfTwo(entrants), entrants });
      const bracket: BracketPlan | null = main && input.format === 'pool_to_single' ? withConsolation(main) : main;
      const played = bracket?.matchups.filter((m) => !m.slots.some((s) => s.isBye)) ?? [];
      return { d, teamIds, existing, skipped, pools, poolGames, bracket, played, entrants };
    });
    const included = plans.filter((p) => !p.skipped);
    const clears = (divisionId: string) => included.some((p) => p.d.id === divisionId);

    // ---- Times and fields. Pool games go round by round across divisions; bracket games go to the
    // division with the most rounds still to play.
    const poolRequests = included
      .flatMap((p) => p.poolGames.map((g) => ({ round: g.round, req: { key: g.key, durationMinutes: p.d.defaultGameMinutes, teamIds: [g.home, g.away], after: [], windows: poolWindows } satisfies SlotRequest })))
      .sort((a, b) => a.round - b.round);
    const bracketRequests = included
      .flatMap((p) => {
        const playedKeys = new Set(p.played.map((m) => m.key));
        return p.played.map((m) => ({
          left: p.bracket!.rounds.length - m.round,
          req: {
            key: `${p.d.id}:${m.key}`,
            durationMinutes: p.d.defaultGameMinutes,
            teamIds: input.format === 'pool_to_single' ? [] : m.slots.flatMap((s) => (s.seed ? [p.teamIds[s.seed - 1]!] : [])),
            after: [
              ...p.bracket!.edges.filter((e) => e.to === m.key && playedKeys.has(e.from)).map((e) => `${p.d.id}:${e.from}`),
              ...(split ? [] : p.poolGames.map((g) => g.key)),
            ],
            windows: bracketWindows,
          } satisfies SlotRequest,
        }));
      })
      .sort((a, b) => b.left - a.left);
    const requests = [...poolRequests, ...bracketRequests].map((r) => r.req);
    const slots = assignSlots(requests, {
      fieldIds,
      fieldBufferMinutes: t.fieldBufferMinutes,
      minTeamRestMinutes: t.minTeamRestMinutes,
      busy: current.flatMap((g) => (!clears(g.divisionId) && g.fieldId && g.startsAt && g.status !== 'canceled' && g.status !== 'postponed' ? [{ fieldId: g.fieldId, startsAt: g.startsAt, durationMinutes: g.durationMinutes }] : [])),
    });

    const byDay = new Map<string, string[]>();
    for (const s of slots.values()) byDay.set(easternDateKey(s.startsAt), [...(byDay.get(easternDateKey(s.startsAt)) ?? []), easternTimeKey(s.startsAt)]);
    const result: GenerateResult = {
      divisions: plans.map((p) => {
        const perTeam = p.pools.flat().map((id) => p.poolGames.filter((g) => g.home === id || g.away === id).length);
        return {
          divisionId: p.d.id,
          divisionName: p.d.name,
          teams: p.teamIds.length,
          skipped: p.skipped,
          pools: p.pools.map((x) => x.length),
          poolGames: p.poolGames.length,
          poolGamesPerTeam: perTeam.length ? [Math.min(...perTeam), Math.max(...perTeam)] : null,
          bracketTeams: p.bracket ? p.entrants : 0,
          bracketGames: p.played.length,
          consolationGames: p.played.filter((m) => bracketSide(m.key) === 'consolation').length,
          existing: { games: p.existing.games.length, brackets: p.existing.brackets.length },
          unplaced: [...p.poolGames.map((g) => g.key), ...p.played.map((m) => `${p.d.id}:${m.key}`)].filter((k) => !slots.has(k)).length,
        };
      }),
      days: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, times]) => ({ date, games: times.length, firstStart: times.sort()[0]!, lastStart: times.at(-1)! })),
      unplaced: requests.length - slots.size,
    };
    if (input.dryRun) return result;

    // ---- Write drafts
    if (!included.length) throw new ApiError('CONFLICT', `Nothing to generate. ${plans.map((p) => `${p.d.name}: ${p.skipped}`).join(' ')}`);
    if (!input.replace && included.some((p) => p.existing.games.length || p.existing.brackets.length)) {
      throw new ApiError('CONFLICT', 'Some of these divisions already have draft games or brackets. Confirm that you want to replace them.');
    }
    const slotOf = (key: string) => ({ fieldId: slots.get(key)?.fieldId ?? null, startsAt: slots.get(key)?.startsAt ?? null });
    for (const p of included) {
      for (const b of p.existing.brackets) await removeBracket(tx, ctx, b.id);
      const old = p.existing.games.filter((g) => !g.bracketMatchupId).map((g) => g.id);
      if (old.length) await tx.delete(games).where(inArray(games.id, old));

      const base = { tournamentId, divisionId: p.d.id, durationMinutes: p.d.defaultGameMinutes };
      const rows: (typeof games.$inferInsert)[] = p.poolGames.map((g) => ({ ...base, stage: 'pool', poolLabel: g.pool, homeTeamId: g.home, awayTeamId: g.away, ...slotOf(g.key) }));
      // Rank the standings the way the bracket will be seeded, unless the director already chose tie-breakers.
      if (input.format === 'pool_to_single' && !p.d.tiebreakers.length) {
        await tx.update(divisions).set({ tiebreakers: DEFAULT_TIEBREAKERS, version: p.d.version + 1, updatedAt: new Date() }).where(eq(divisions.id, p.d.id));
      }
      let bracketId: string | null = null;
      if (p.bracket) {
        const { bracket, matchupIds } = await insertBracket(tx, ctx, { tournamentId, divisionId: p.d.id, name: 'Championship Bracket', format: bracketFormat! }, p.bracket);
        bracketId = bracket.id;
        for (const m of p.played) {
          const round = p.bracket.rounds.find((r) => r.round === m.round)!;
          const label = matchupLabel(round.name, m.position, p.bracket.matchups.filter((x) => x.round === m.round).length);
          rows.push({ ...base, stage: 'bracket', label, bracketMatchupId: matchupIds.get(m.key)!, homePlaceholder: 'TBD', awayPlaceholder: 'TBD', ...slotOf(`${p.d.id}:${m.key}`) });
        }
      }
      const created = await tx.insert(games).values(rows).returning();
      await tx.insert(gameVersions).values(created.map((g) => ({ gameId: g.id, kind: 'draft_edit' as const, snapshot: toProjection(g), actorUserId: ctx.user.id, reason: 'Generated' })));
      // Seeds follow registration order when there is no pool play; otherwise they wait for the standings.
      if (bracketId) await seedNewBracket(tx, ctx, bracketId, input.format === 'pool_to_single' ? [] : p.teamIds);
    }
    await audit(tx, ctx, {
      action: 'bracket.generate',
      entityType: 'tournament',
      entityId: tournamentId,
      tournamentId,
      summary: `${input.format}: ${included.length} division(s), ${requests.length} games${result.unplaced ? `, ${result.unplaced} without a time` : ''}`,
      data: { ...input },
    });
    return result;
  });
}
