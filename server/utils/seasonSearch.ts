import { and, ilike, not, or, sql, type SQL } from 'drizzle-orm';
import { torrents } from '../db/schema';

/** PostgreSQL patterns, case-insensitive. \m and \M are word boundaries */
export const WHOLE_SERIES = String.raw`\m(int[eéÉ]grale|complete)\M`;
export const ONE_SEASON = String.raw`\m(S\d{1,2}(E\d+)?|(saisons?|seasons?)[ ._]?\d{1,2})\M`;
/** S01-S10, Saisons 1-5, Season 1 to 5: first and last season */
export const SEASON_RANGES = [
  String.raw`\mS(\d{1,2})[ ._]?-[ ._]?S(\d{1,2})\M`,
  String.raw`\m(?:saisons?|seasons?)[ ._]?(\d{1,2})(?:-|[ ._](?:-|a|à|to)[ ._])(\d{1,2})\M`,
];

/**
 * Torrents holding a season: named after it (S06, S06E01), or packs of
 * several seasons, whose name has no "S06" to find (qui
 * searches a whole series by the season of its largest file).
 */
export function holdsSeason(season: number): SQL {
  const { name } = torrents;
  const named = ilike(name, `%S${String(season).padStart(2, '0')}%`);
  // Specials (0) and years used as seasons are not part of a pack
  if (season < 1 || season > 99) return named;
  return or(
    named,
    and(sql`${name} ~* ${WHOLE_SERIES}`, not(sql`${name} ~* ${ONE_SEASON}`)),
    ...SEASON_RANGES.map((pattern) => sql`exists (
      select 1 from regexp_matches(${name}, ${pattern}, 'i') as range(seasons)
      where ${season}::int between seasons[1]::int and seasons[2]::int)`),
  )!;
}
