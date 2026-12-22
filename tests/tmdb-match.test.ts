import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchRelease, tmdbDetails } from '../server/utils/tmdb';

const movie = (id: number, title: string, year: number, original_title = title) =>
  ({ id, title, original_title, release_date: `${year}-05-01`, poster_path: '/p.jpg' });
const show = (id: number, name: string, year: number, original_name = name) =>
  ({ id, name, original_name, first_air_date: `${year}-05-01`, poster_path: '/p.jpg' });

let answers: Record<string, unknown>;
beforeEach(() => {
  answers = {};
  vi.stubEnv('TMDB_API_KEY', 'k');
  vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
    const key = `${url.pathname.replace('/3', '')} ${url.searchParams.get('language')}`;
    return Response.json(answers[key] ?? { results: [] });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const match = async (title: string, year: number | null, kind: 'movie' | 'tv' = 'movie') => {
  const found = await matchRelease({ title, year, kind }, 'fr');
  return found && [found.title.id, found.title.kind, found.certain];
};

describe('TMDB match of a release name', () => {
  it('takes the same title and year, whatever the punctuation', async () => {
    answers['/search/movie fr'] = { results: [movie(1, 'Dune', 1984), movie(2, 'Dune', 2021)] };
    expect(await match('Dune', 2021)).toEqual([2, 'movie', true]);
    // Two films, no year: the first one of TMDB, to check
    expect(await match('Dune', null)).toEqual([1, 'movie', false]);
    answers['/search/movie fr'] = { results: [movie(3, "Ocean's Eleven", 2001)] };
    expect(await match('Oceans Eleven', 2001)).toEqual([3, 'movie', true]);
    // Same title, other film
    expect(await match('Oceans Eleven', 1960)).toBeNull();
  });

  it('recognises an English name of a translated title', async () => {
    answers['/search/tv fr'] = { results: [show(5, "L'Attaque des Titans", 2013, '進撃の巨人')] };
    answers['/search/tv en'] = { results: [show(5, 'Attack on Titan', 2013, '進撃の巨人')] };
    expect(await match('Attack on Titan', null, 'tv')).toEqual([5, 'tv', true]);
  });

  it('flags another spelling and refuses an unrelated result', async () => {
    answers['/search/movie fr'] = { results: [movie(7, 'Harry Potter à l’école des sorciers', 2001)] };
    expect(await match('Harry Potter 1', 2001)).toEqual([7, 'movie', false]);
    expect(await match('Holiday video', null)).toBeNull();
  });

  it('looks for a series when no film has this name', async () => {
    answers['/search/tv fr'] = { results: [show(9, 'Kaamelott', 2005)] };
    expect(await match('Kaamelott', null)).toEqual([9, 'tv', false]);
  });
});

describe('TMDB details', () => {
  it('reads the facts, falls back to the English synopsis and drops unsafe values', async () => {
    answers['/tv/1402 fr'] = {
      ...show(1402, 'The Walking Dead', 2010), overview: '', tagline: '', genres: [{ name: 'Drame' }, null],
      number_of_seasons: 11, number_of_episodes: 177, episode_run_time: [], vote_average: 8.1, vote_count: 9,
      created_by: [{ name: 'Frank Darabont' }], production_countries: [{ iso_3166_1: 'US' }, { iso_3166_1: '[b]' }],
      external_ids: { imdb_id: 'tt1520211', tvdb_id: 153021 },
      credits: { cast: [{ name: 'Andrew Lincoln', character: 'Rick' }, {}] },
      videos: { results: [
        { site: 'YouTube', type: 'Trailer', key: 'x][/url]', iso_639_1: 'fr' },
        { site: 'YouTube', type: 'Trailer', key: 'R1v0uFms68U', iso_639_1: 'en' },
      ] },
    };
    answers['/tv/1402 en'] = { ...show(1402, 'The Walking Dead', 2010), overview: 'Zombies.' };
    expect(await tmdbDetails('tv', 1402, 'fr')).toMatchObject({
      imdbId: 'tt1520211', tvdbId: 153021, overview: 'Zombies.', tagline: null, genres: ['Drame'], countries: ['US'],
      runtime: null, rating: 8.1, makers: ['Frank Darabont'], cast: [{ name: 'Andrew Lincoln', role: 'Rick' }],
      seasons: 11, episodes: 177, trailer: 'https://www.youtube.com/watch?v=R1v0uFms68U', posterPath: '/p.jpg',
    });
  });

  it('survives an almost empty answer', async () => {
    answers['/movie/1 en'] = { id: 1, title: 'X' };
    expect(await tmdbDetails('movie', 1, 'en')).toMatchObject({ title: 'X', date: null, cast: [], trailer: null });
  });
});
