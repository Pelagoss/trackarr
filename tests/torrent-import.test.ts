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
  id: 603, kind: 'movie', title: 'Matrix', originalTitle: 'The Matrix', year: 1999, overview: 'Neo', posterPath: '/m.jpg',
};
const movies = { id: 'movies', name: 'Movies', slug: 'movies', newznabId: 2000, parentId: null };
const saved = { infoHash: 'a'.repeat(40), name, isActive: true, isApproved: true, uploaderId: 'other' };

describe('unattended torrent import', () => {
  // Rows returned by the selects, in order: panic state, categories, then
  // the hash, content and name lookups; again (minus categories) in the transaction
  let rows: unknown[][];
  let inserted: Record<string, any>[];
  const user = { id: 'me', isAdmin: true, isModerator: false, passkey: 'p' };
  const searchTmdb = vi.fn();

  beforeEach(() => {
    rows = [];
    inserted = [];
    searchTmdb.mockReset().mockResolvedValue([matrix]);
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
    vi.doMock('../server/utils/memberRoles', () => ({ requireRolePermission: vi.fn() }));
    vi.doMock('../server/utils/uploaderAuth', () => ({ requireUploader: async () => user }));
    vi.doMock('../server/utils/tmdb', () => ({
      tmdbEnabled: () => true, searchTmdb, batchPoster: async () => Buffer.from('webp'),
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

  it('writes a listing that waits for review, even for an administrator', async () => {
    rows = [[], [movies]];
    const result = await send({ query: { lang: 'fr' } });
    expect(result).toMatchObject({
      status: 'created', data: { isApproved: false, categoryId: 'movies', tmdbId: 603, needsReview: false, posterFailed: false },
    });
    const row = inserted.find((value) => value.torrentData)!;
    expect(row).toMatchObject({ isApproved: false, uploaderId: 'me', categoryId: 'movies', tmdbId: 603, size: 10 });
    expect(row.description).toContain('Neo');
    expect(row.poster).toBe(inserted[0]!.name);
    expect(row.infoHash).toBe(prepareSeed(torrent(), 'cross-seed', 'new.example').hash);
    expect(row.torrentData.includes('secret')).toBe(false);
  });

  it.each([['hash', 0], ['content', 1], ['name', 2]])('refuses a duplicate by %s without writing', async (match, before) => {
    rows = [[], [movies], ...Array(before).fill([]), [saved]];
    expect(await send()).toEqual({
      success: true, status: 'duplicate', match, data: { infoHash: saved.infoHash, name, isApproved: true },
    });
    expect(searchTmdb).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it('says nothing about a withdrawn release and checks again before writing', async () => {
    rows = [[], [movies], [], [], [], [], [{ ...saved, isActive: false }]];
    expect(await send()).toMatchObject({ status: 'duplicate', data: null });
    expect(inserted).toEqual([]);
  });

  it('keeps the import when TMDB is down and flags it', async () => {
    rows = [[], [movies]];
    searchTmdb.mockRejectedValue(new Error('down'));
    expect(await send()).toMatchObject({ status: 'created', data: { tmdbId: null, needsReview: true } });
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
