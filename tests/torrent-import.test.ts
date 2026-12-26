import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bencode from 'bencode';
import { prepareSeed } from '../shared/utils/release/crossSeed';

const leak = 'https://old.invalid/announce/secret';
const name = 'The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv';
const torrent = (changes = {}) => Buffer.from(bencode.encode({
  announce: leak, comment: leak,
  info: { private: 1, source: 'old', name, 'piece length': 16384, pieces: Buffer.alloc(20, 42), length: 10, ...changes },
}));
const matrix = {
  kind: 'movie', tmdbId: 603, imdbId: 'tt0133093', tvdbId: null, title: 'Matrix', originalTitle: 'The Matrix',
  tagline: null, overview: 'Neo [b]', date: '1999-03-30', runtime: 136, genres: ['Action'], countries: ['US'],
  rating: 8.2, makers: ['Lana Wachowski'], cast: [{ name: 'Keanu Reeves', role: 'Neo' }], seasons: null, episodes: null,
  trailer: 'https://www.youtube.com/watch?v=abc123', posterPath: '/m.jpg',
};
const movies = { id: 'movies', name: 'Movies', slug: 'movies', newznabId: 2000, parentId: null };
const saved = { infoHash: 'a'.repeat(40), name, isActive: true, isApproved: true, uploaderId: 'other' };

describe('unattended torrent import', () => {
  // Rows returned by the selects, in order: panic state, categories, then
  // the hash, content and name lookups; again (minus categories) in the transaction
  let rows: unknown[][];
  let inserted: Record<string, any>[];
  let user: { id: string; isAdmin: boolean; isModerator: boolean };
  let role: { allowed: boolean; skip: boolean } | undefined;
  const awardUploadBonus = vi.fn();
  const refreshMemberRoles = vi.fn();
  const recordApprovedUpload = vi.fn();
  const matchRelease = vi.fn();
  const tmdbDetails = vi.fn();
  let enabled = true;

  beforeEach(() => {
    rows = [];
    inserted = [];
    enabled = true;
    user = { id: 'me', isAdmin: false, isModerator: false };
    role = undefined;
    awardUploadBonus.mockReset().mockResolvedValue(undefined);
    refreshMemberRoles.mockReset();
    recordApprovedUpload.mockReset();
    matchRelease.mockReset().mockResolvedValue({ title: { id: 603, kind: 'movie' }, certain: true });
    tmdbDetails.mockReset().mockResolvedValue(matrix);
    const select = () => {
      const chain: any = { then: (ok: any, fail: any) => Promise.resolve(rows.shift() ?? []).then(ok, fail) };
      for (const step of ['from', 'innerJoin', 'where', 'orderBy', 'limit']) chain[step] = () => chain;
      return chain;
    };
    const insert = () => ({
      values(value: Record<string, any>) {
        inserted.push(value);
        return Object.assign(Promise.resolve(), {
          onConflictDoNothing: () => ({ returning: async () => [{ id: value.id }] }),
        });
      },
    });
    const conn = { select, insert, execute: vi.fn() };
    vi.doMock('../server/db', async () => ({
      db: { ...conn, transaction: (run: any) => run(conn) }, schema: await import('../server/db/schema'),
    }));
    vi.doMock('../server/utils/rateLimit', () => ({ rateLimit: vi.fn() }));
    vi.doMock('../server/utils/memberRoles', () => ({
      requireRolePermission: async () => role, lockRoleRules: vi.fn(), refreshMemberRoles,
    }));
    vi.doMock('../server/utils/quests', () => ({ recordApprovedUpload }));
    vi.doMock('../server/utils/bonus', () => ({ awardUploadBonus }));
    vi.doMock('../server/utils/uploaderAuth', () => ({ requireUploader: async () => user }));
    vi.doMock('../server/utils/tmdb', () => ({
      tmdbEnabled: async () => enabled, matchRelease, tmdbDetails, batchPoster: async () => Buffer.from('webp'),
    }));
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler);
    vi.stubGlobal('createError', (fields: object) => Object.assign(new Error(), fields));
    vi.stubGlobal('getQuery', (event: any) => event.query ?? {});
    vi.stubGlobal('getRequestURL', () => new URL('https://new.example/'));
    vi.stubGlobal('setResponseStatus', vi.fn());
    vi.stubGlobal('readMultipartFormData', async (event: any) => [{ name: 'torrent', data: event.file ?? torrent() }]);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function send(event: object = {}) {
    const { default: handler } = await import('../server/api/torrents/import.post');
    return handler(event as never) as Promise<any>;
  }

  it('writes a listing that waits for review', async () => {
    rows = [[], [movies]];
    const result = await send({ query: { lang: 'fr' } });
    expect(result).toMatchObject({
      status: 'created', data: { isApproved: false, categoryId: 'movies', tmdb: 'matched', tmdbId: 603, needsReview: false, posterFailed: false },
    });
    const row = inserted.find((value) => value.torrentData)!;
    expect(row).toMatchObject({ isApproved: false, uploaderId: 'me', categoryId: 'movies', tmdbId: 603, imdbId: 'tt0133093', size: 10 });
    expect(matchRelease).toHaveBeenCalledWith({ title: 'The Matrix', year: 1999, kind: 'movie' }, 'fr');
    for (const text of ['Matrix (1999)', 'Neo (b)', '30 mars 1999', '2 h 16 min', 'États-Unis', '8,2/10', 'Lana Wachowski',
      'Keanu Reeves (Neo)', '[url]https://www.youtube.com/watch?v=abc123[/url]', 'BluRay', '1080p · X264']) {
      expect(row.description).toContain(text);
    }
    expect(row.poster).toBe(inserted[0]!.name);
    expect(row.infoHash).toBe(prepareSeed(torrent(), 'cross-seed', 'new.example').hash);
    expect(row.torrentData.includes('secret')).toBe(false);
  });

  it('gives a release its own info hash, the same whoever imports it from any tracker', async () => {
    const original = prepareSeed(torrent(), 'cross-seed', 'new.example').original;
    const hashes = new Set<string>();
    for (const changes of [{}, { source: 'another tracker' }, { source: undefined, entropy: 'x' }]) {
      const info = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
      const file = bencode.decode(torrent(info));
      if ('source' in changes && changes.source === undefined) delete file.info.source;
      file.announce = 'https://tracker.invalid/' + hashes.size;
      rows = [[], [movies]];
      inserted = [];
      await send({ file: Buffer.from(bencode.encode(file)) });
      hashes.add(inserted.find((value) => value.torrentData)!.infoHash);
    }
    expect(hashes.size).toBe(1);
    expect(hashes).not.toContain(original);
  });

  it.each([
    ['an administrator', () => { user.isAdmin = true; }, {}, true],
    ['a moderator', () => { user.isModerator = true; }, {}, true],
    ['a trusted role', () => { role = { allowed: true, skip: true }; }, {}, true],
    ['another role', () => { role = { allowed: true, skip: false }; }, {}, false],
    ['a requested draft', () => { user.isAdmin = true; }, { draft: '1' }, false],
    ['an uncertain title', () => {
      user.isAdmin = true;
      matchRelease.mockResolvedValue({ title: { id: 603, kind: 'movie' }, certain: false });
    }, {}, false],
  ])('publishes only without doubt and with the permission: %s', async (_, setup, query, isApproved) => {
    rows = [[], [movies]];
    setup();
    expect((await send({ query })).data.isApproved).toBe(isApproved);
    expect(inserted.find((value) => value.torrentData)!.isApproved).toBe(isApproved);
    expect(awardUploadBonus).toHaveBeenCalledTimes(isApproved ? 1 : 0);
    expect(refreshMemberRoles).toHaveBeenCalledTimes(isApproved ? 1 : 0);
    expect(recordApprovedUpload).toHaveBeenCalledTimes(isApproved ? 1 : 0);
  });

  it('keeps an import without category pending', async () => {
    user.isAdmin = true;
    expect(await send()).toMatchObject({ data: { categoryId: null, needsReview: true, isApproved: false } });
  });

  it.each([['hash', 0], ['content', 1], ['name', 2]])('refuses a duplicate by %s without writing', async (match, before) => {
    rows = [[], [movies], ...Array(before).fill([]), [saved]];
    expect(await send()).toEqual({
      success: true, status: 'duplicate', match, data: { infoHash: saved.infoHash, name, isApproved: true },
    });
    expect(matchRelease).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it('says nothing about a withdrawn release and checks again before writing', async () => {
    rows = [[], [movies], [], [], [], [], [{ ...saved, isActive: false }]];
    expect(await send()).toMatchObject({ status: 'duplicate', data: null });
    expect(inserted).toEqual([]);
  });

  it('keeps the import when TMDB is down and flags it', async () => {
    rows = [[], [movies]];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    matchRelease.mockRejectedValue(new Error('down'));
    expect(await send()).toMatchObject({ status: 'created', data: { tmdb: 'failed', tmdbId: null, needsReview: true } });
  });

  it.each([
    ['disabled', () => { enabled = false; }],
    ['not-found', () => { matchRelease.mockResolvedValue(null); }],
    ['uncertain', () => { matchRelease.mockResolvedValue({ title: { id: 603, kind: 'movie' }, certain: false }); }],
  ])('tells why a listing needs a look: %s', async (tmdb, setup) => {
    rows = [[], [movies]];
    setup();
    expect(await send()).toMatchObject({ status: 'created', data: { tmdb, needsReview: true } });
  });

  it('files a series without season number with the series, and lists its files', async () => {
    rows = [[], [movies, { id: 'tv', name: 'TV', slug: 'tv', newznabId: 5000, parentId: null }]];
    tmdbDetails.mockResolvedValue({ ...matrix, kind: 'tv' });
    const files = [{ length: 4, path: ['Livre 1', 'a.avi'] }, { length: 6, path: ['Livre 1', 'b.avi'] }];
    const info: Record<string, unknown> = { private: 1, name: 'Kaamelott', 'piece length': 16384, pieces: Buffer.alloc(20, 1), files };
    const result = await send({ file: Buffer.from(bencode.encode({ info })) });
    expect(result.data.categoryId).toBe('tv');
    expect(result.data.description).toContain('[*]Livre 1/a.avi');
  });

  it('adds the seasons of a pack to its name', async () => {
    rows = [[], [movies]];
    const files = [1, 2, 3].map((n) => ({ length: n, path: [`Show.S0${n}E01.mkv`] }));
    const info: Record<string, unknown> = { private: 1, name: 'Show.iNTEGRALE.MULTi.1080p-GRP', 'piece length': 16384, pieces: Buffer.alloc(20, 1), files };
    const result = await send({ file: Buffer.from(bencode.encode({ info })) });
    expect(result.data.name).toBe('Show.iNTEGRALE.S01-S03.MULTi.1080p-GRP');
    expect(inserted.find((value) => value.torrentData)!.name).toBe(result.data.name);
    expect(matchRelease).toHaveBeenCalledWith({ title: 'Show', year: null, kind: 'tv' }, 'en');
  });

  it('previews without writing, and refuses bad input', async () => {
    rows = [[], [movies]];
    expect(await send({ query: { dryRun: '1' } })).toMatchObject({ status: 'new', data: { tmdbId: 603 } });
    expect(inserted).toEqual([]);
    await expect(send({ query: { lang: 'xx' } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(send({ file: Buffer.from('nope') })).rejects.toMatchObject({ statusCode: 422 });
    await expect(send({ file: torrent({ 'meta version': 2 }) })).rejects.toMatchObject({ statusCode: 422 });
    rows = [[{ isEncrypted: true }]];
    await expect(send()).rejects.toMatchObject({ statusCode: 503 });
  });
});
