import type { TitleDetails } from '../../shared/utils/release/description';
import { normalize } from '../../shared/utils/release/seedDraft';
import { optimizePoster, POSTER_MAX_INPUT_BYTES } from './poster';
import { tmdbCredential } from './artworkProviderKey';

/**
 * TMDB lookups, from the server only (issue #168). Visitors never reach
 * TMDB: the poster is downloaded once and stored with the torrent, and
 * search results carry no TMDB image URL.
 *
 * TMDB_API_KEY: a v3 API key or a v4 read access token (Bearer). Without it
 * the feature is off. TMDB_API_URL / TMDB_IMAGE_URL: tests point them at a
 * local stand-in.
 */

const apiBase = () => process.env.TMDB_API_URL || 'https://api.themoviedb.org/3';
const imageBase = () => process.env.TMDB_IMAGE_URL || 'https://image.tmdb.org/t/p';
const TIMEOUT_MS = 8000;

export async function tmdbKey(): Promise<string> {
  return (await tmdbCredential()).value;
}

export async function tmdbEnabled(): Promise<boolean> {
  return Boolean(await tmdbKey());
}

export type TmdbKind = 'movie' | 'tv';

export interface TmdbResult {
  id: number;
  kind: TmdbKind;
  title: string;
  originalTitle: string | null;
  overview?: string;
  year: number | null;
  /** Path on TMDB (/abc.jpg), never sent to the browser as a URL */
  posterPath: string | null;
  /** Optional wide image path on TMDB, for tracker banners only. */
  backdropPath?: string;
}

const imagePath = (value: unknown) => {
  const path = str(value);
  return path && /^\/[\w.-]+$/.test(path) ? path : null;
};

async function tmdbGet(path: string, params: Record<string, string> = {}): Promise<unknown> {
  const key = await tmdbKey();
  if (!key) throw createError({ statusCode: 503, message: 'TMDB is not configured' });

  const url = new URL(apiBase() + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = { accept: 'application/json' };
  // v4 tokens are JWTs; v3 keys are 32 hex characters
  if (key.includes('.')) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (!res) throw createError({ statusCode: 502, message: 'TMDB is unreachable' });
  if (res.status === 404) return null;
  if (!res.ok) {
    // Preserve an upstream rate limit so background jobs can apply a longer
    // backoff instead of treating it as an ordinary transient failure.
    const retryAfterSeconds = Number(res.headers.get('retry-after'));
    throw createError({
      statusCode: res.status === 429 ? 429 : 502,
      message: `TMDB answered ${res.status}`,
      data: Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? { retryAfterSeconds } : undefined,
    });
  }
  return res.json();
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** One entry of /search/multi, /find or /movie|tv/{id}; people and others are dropped */
export function toTmdbResult(raw: unknown, fallbackKind?: TmdbKind): TmdbResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = (r.media_type ?? fallbackKind) as unknown;
  if (kind !== 'movie' && kind !== 'tv') return null;
  if (typeof r.id !== 'number' || !Number.isInteger(r.id)) return null;
  const title = str(kind === 'movie' ? r.title : r.name);
  if (!title) return null;
  const original = str(kind === 'movie' ? r.original_title : r.original_name);
  const date = str(kind === 'movie' ? r.release_date : r.first_air_date);
  const year = date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null;
  const posterPath = imagePath(r.poster_path);
  const backdropPath = imagePath(r.backdrop_path);
  return {
    id: r.id,
    kind,
    title,
    ...(str(r.overview) ? { overview: str(r.overview)!.slice(0, 4000) } : {}),
    originalTitle: original && original !== title ? original : null,
    year,
    posterPath,
    ...(backdropPath ? { backdropPath } : {}),
  };
}

export async function searchTmdb(query: string, language: string): Promise<TmdbResult[]> {
  const data = (await tmdbGet('/search/multi', { query, language, include_adult: 'false' })) as {
    results?: unknown[];
  } | null;
  return (data?.results ?? [])
    .map((r) => toTmdbResult(r))
    .filter((r): r is TmdbResult => r !== null)
    .slice(0, 10);
}

async function searchKind(kind: TmdbKind, query: string, language: string): Promise<TmdbResult[]> {
  const data = (await tmdbGet(`/search/${kind}`, { query: query.slice(0, 200), language, include_adult: 'false' })) as {
    results?: unknown[];
  } | null;
  return (data?.results ?? []).map((r) => toTmdbResult(r, kind)).filter((r): r is TmdbResult => r !== null);
}

// "Oceans Eleven" is "Ocean's Eleven", "L Attaque" is "L'Attaque"
const titleKey = (title: string) => normalize(title.replace(/&/g, ' and ')).replace(/ /g, '');

/**
 * The film or series a release name most likely means. `certain` is false
 * when somebody should check: same title several times, or another spelling.
 */
export async function matchRelease(release: {
  title: string; year: number | null; kind: TmdbKind;
}, language: string): Promise<{ title: TmdbResult; certain: boolean } | null> {
  const { title, year, kind } = release;
  const key = titleKey(title);
  if (!key) return null;
  const gap = (r: TmdbResult) => (year === null ? 0 : r.year === null ? 99 : Math.abs(r.year - year));
  // The year in a series name is often the one of the season
  const exact = (list: TmdbResult[], type: TmdbKind) => list
    .filter((r) => [r.title, r.originalTitle].some((v) => v && titleKey(v) === key) && (type === 'tv' || gap(r) <= 1))
    .sort((a, b) => gap(a) - gap(b));
  const pick = (found: TmdbResult[]) => ({
    title: found[0]!,
    certain: gap(found[0]!) <= 1 && (found.length === 1 || (year !== null && gap(found[1]!) > gap(found[0]!))),
  });

  const local = await searchKind(kind, title, language);
  let found = exact(local, kind);
  if (found.length) return pick(found);
  // Named in English, whatever the language of the site
  if (language !== 'en') {
    found = exact(await searchKind(kind, title, 'en'), kind);
    if (found.length) return pick(found);
  }
  // Another spelling: TMDB also searches alternative titles
  const words = normalize(title).split(' ');
  const close = local.find((r) => year !== null
    ? gap(r) <= 1
    : [r.title, r.originalTitle].some((v) => v && words.every((w) => normalize(v).split(' ').includes(w))));
  if (close) return { title: close, certain: false };
  // A series without any season number looks like a film
  const other = kind === 'movie' ? 'tv' : 'movie';
  found = exact(await searchKind(other, title, language), other);
  return found.length ? { title: found[0]!, certain: false } : null;
}

type Raw = Record<string, any>;
const names = (list: unknown): string[] =>
  Array.isArray(list) ? list.map((v: Raw) => str(v?.name)).filter((v): v is string => v !== null) : [];
const positive = (v: unknown) => (typeof v === 'number' && v > 0 ? v : null);

/** Everything the listing shows about a title, in one request (two without a translated synopsis) */
export async function tmdbDetails(kind: TmdbKind, id: number, language: string): Promise<
  (TitleDetails & { posterPath: string | null }) | null
> {
  const path = `/${kind}/${id}`;
  const raw = (await tmdbGet(path, {
    language, append_to_response: 'credits,external_ids,videos', include_video_language: `${language},en`,
  })) as Raw | null;
  const base = toTmdbResult(raw, kind);
  if (!raw || !base) return null;
  const overview = base.overview ?? (language === 'en' ? undefined
    : toTmdbResult(await tmdbGet(path, { language: 'en' }).catch(() => null), kind)?.overview);
  const date = str(kind === 'movie' ? raw.release_date : raw.first_air_date);
  const videos: Raw[] = Array.isArray(raw.videos?.results) ? raw.videos.results : [];
  const trailers = videos.filter((v) => v?.site === 'YouTube' && v.type === 'Trailer' && /^[\w-]{6,20}$/.test(v.key));
  const trailer = trailers.find((v) => v.iso_639_1 === language) ?? trailers[0];
  const imdb = str(raw.external_ids?.imdb_id);
  const cast: Raw[] = Array.isArray(raw.credits?.cast) ? raw.credits.cast : [];
  const crew: Raw[] = Array.isArray(raw.credits?.crew) ? raw.credits.crew : [];
  return {
    kind,
    tmdbId: base.id,
    imdbId: imdb && /^tt\d{7,9}$/.test(imdb) ? imdb : null,
    tvdbId: kind === 'tv' && Number.isInteger(raw.external_ids?.tvdb_id) ? positive(raw.external_ids.tvdb_id) : null,
    title: base.title,
    originalTitle: base.originalTitle,
    tagline: str(raw.tagline)?.slice(0, 300) ?? null,
    overview: overview ?? null,
    date: date && /^\d{4}-\d\d-\d\d$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null,
    runtime: positive(kind === 'movie' ? raw.runtime : raw.episode_run_time?.[0]),
    genres: names(raw.genres),
    countries: (Array.isArray(raw.production_countries) ? raw.production_countries : [])
      .map((c: Raw) => str(c?.iso_3166_1)).filter((c: string | null): c is string => !!c && /^[A-Z]{2}$/.test(c)).slice(0, 5),
    rating: positive(raw.vote_count) && positive(raw.vote_average),
    makers: (kind === 'tv' ? names(raw.created_by) : names(crew.filter((c) => c?.job === 'Director'))).slice(0, 5),
    cast: cast.slice(0, 10).flatMap((c) => {
      const name = str(c?.name);
      return name ? [{ name, role: str(c.character)?.slice(0, 100) ?? null }] : [];
    }),
    seasons: kind === 'tv' ? positive(raw.number_of_seasons) : null,
    episodes: kind === 'tv' ? positive(raw.number_of_episodes) : null,
    trailer: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
    posterPath: base.posterPath,
  };
}

/**
 * The title a torrent points at: TMDB id first (movie, then TV), else the
 * IMDb id through /find. Existing callers look for a usable poster.
 */
export async function findTmdbTitle(ids: {
  tmdbId?: number | null;
  imdbId?: string | null;
  kind?: TmdbKind;
  artwork?: 'poster' | 'banner' | 'any';
}): Promise<TmdbResult | null> {
  const suitable = (title: TmdbResult | null): title is TmdbResult => {
    if (!title) return false;
    if (ids.artwork === 'any') return Boolean(title.posterPath || title.backdropPath);
    return Boolean(ids.artwork === 'banner' ? title.backdropPath : title.posterPath);
  };
  if (ids.tmdbId) {
    const kinds: TmdbKind[] = ids.kind ? [ids.kind] : ['movie', 'tv'];
    for (const kind of kinds) {
      const found = toTmdbResult(await tmdbGet(`/${kind}/${ids.tmdbId}`), kind);
      if (suitable(found)) return found;
    }
  }
  if (ids.imdbId) {
    const data = (await tmdbGet(`/find/${encodeURIComponent(ids.imdbId)}`, { external_source: 'imdb_id' })) as Record<
      string,
      unknown
    > | null;
    for (const [field, kind] of [['movie_results', 'movie'], ['tv_results', 'tv']] as const) {
      const list = Array.isArray(data?.[field]) ? (data![field] as unknown[]) : [];
      const found = list.map((r) => toTmdbResult(r, kind)).find(suitable);
      if (found) return found;
    }
  }
  return null;
}

/** Download a poster from TMDB's image server, w780 is enough for 500 px */
async function downloadTmdbImage(path: string, size: 'w780' | 'w1280'): Promise<Uint8Array> {
  if (!/^\/[\w.-]+$/.test(path)) throw createError({ statusCode: 400, message: 'Invalid TMDB image path' });
  const res = await fetch(`${imageBase()}/${size}${path}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
  }).catch(() => null);
  if (!res?.ok) {
    const retryAfterSeconds = Number(res?.headers.get('retry-after'));
    throw createError({
      statusCode: res?.status === 429 ? 429 : 502,
      message: 'Could not download the poster from TMDB',
      data: Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? { retryAfterSeconds } : undefined,
    });
  }
  const length = Number(res.headers.get('content-length') || 0);
  if (length > POSTER_MAX_INPUT_BYTES) throw createError({ statusCode: 502, message: 'TMDB poster too large' });
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length > POSTER_MAX_INPUT_BYTES) throw createError({ statusCode: 502, message: 'TMDB poster too large' });
  return data;
}

/** Download a portrait poster. The caller still re-encodes it before storage. */
export async function downloadTmdbPoster(posterPath: string): Promise<Uint8Array> {
  return downloadTmdbImage(posterPath, 'w780');
}

/** Download a wide backdrop for a tracker banner. */
export async function downloadTmdbBackdrop(backdropPath: string): Promise<Uint8Array> {
  return downloadTmdbImage(backdropPath, 'w1280');
}

// Many episodes in one batch share a series. Reuse the optimized bytes
// briefly, but give each torrent its own upload so removal stays independent.
const batchPosters = new Map<string, { expires: number; data: Buffer }>();

/** `posterPath`: the poster of a language, else the default one of the title */
export async function batchPoster(tmdbId: number, kind: TmdbKind, posterPath?: string | null) {
  if (!await tmdbEnabled()) return null;
  const key = posterPath || kind + '/' + tmdbId;
  const cached = batchPosters.get(key);
  if (cached && cached.expires > Date.now()) return cached.data;

  const path = posterPath || (await findTmdbTitle({ tmdbId, kind }))?.posterPath;
  if (!path) return null;
  const data = await optimizePoster(await downloadTmdbPoster(path));
  if (data.length <= 512 * 1024) {
    if (batchPosters.size >= 16) batchPosters.delete(batchPosters.keys().next().value!);
    batchPosters.set(key, { data, expires: Date.now() + 10 * 60_000 });
  }
  return data;
}
