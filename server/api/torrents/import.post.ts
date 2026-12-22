import { randomBytes, randomUUID } from 'crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db';
import type { Tx } from '../../utils/bonus';
import { requireRolePermission } from '../../utils/memberRoles';
import { PANIC_LOCK_ID } from '../../utils/panic';
import { rateLimit } from '../../utils/rateLimit';
import { batchPoster, searchTmdb, tmdbEnabled } from '../../utils/tmdb';
import { normalizeTorrent } from '../../utils/torrentFile';
import { requireUploader } from '../../utils/uploaderAuth';
import { canAccessTorrent } from '../../../shared/utils/contentRights';
import { MAX_TORRENT_BYTES, prepareSeed } from '../../../shared/utils/release/crossSeed';
import { DESCRIPTION_LANGUAGES } from '../../../shared/utils/release/labels';
import { createSeedDraft, needsReview, suggestSeedTitle } from '../../../shared/utils/release/seedDraft';

const querySchema = z.object({
  lang: z.enum(DESCRIPTION_LANGUAGES).default('en'),
  dryRun: z.enum(['0', '1']).default('0'),
});

/** The info hashes a release can have here, its content and its name */
interface Release {
  hashes: string[];
  fingerprint: string;
  name: string;
  size: number;
}

const { torrents: t, seedFingerprints: f } = schema;
const fields = {
  infoHash: t.infoHash, name: t.name, isActive: t.isActive, isApproved: t.isApproved, uploaderId: t.uploaderId,
};

/**
 * The release already on the tracker, drafts and hidden ones included:
 * same info hash, same files under another source tag, or, when another
 * tracker cut the files into different pieces, same name and exact size.
 */
async function findDuplicate(conn: typeof db | Tx, release: Release) {
  const [exact] = await conn.select(fields).from(t).where(inArray(t.infoHash, release.hashes)).limit(1);
  if (exact) return { match: 'hash', torrent: exact };
  const [content] = await conn.select(fields).from(t).innerJoin(f, eq(f.infoHash, t.infoHash))
    .where(eq(f.fingerprint, release.fingerprint)).limit(1);
  if (content) return { match: 'content', torrent: content };
  const [named] = await conn.select(fields).from(t)
    .where(and(eq(t.name, release.name), eq(t.size, release.size))).limit(1);
  return named ? { match: 'name', torrent: named } : null;
}

/**
 * POST /api/torrents/import?lang=fr&dryRun=1
 * Unattended import of a .torrent from another tracker (torrent client hook).
 * The listing is written from the release name and TMDB, and always waits for
 * review, whoever uploads. Session or `Authorization: Bearer <API key>`.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUploader(event);
  await requireRolePermission(user, 'canUpload');
  // A client can finish several torrents at once: larger than the budget of
  // manual uploads, and no blacklisting of a script that retries
  await rateLimit(event, { windowSec: 60, maxRequests: 30, prefix: 'auto-import' });

  const query = querySchema.safeParse(getQuery(event));
  if (!query.success) throw createError({ statusCode: 400, message: 'Invalid lang or dryRun' });
  const { lang } = query.data;

  const locked = () => createError({ statusCode: 503, message: 'Uploads are disabled while the site is locked' });
  const [panic] = await db.select().from(schema.panicState).limit(1);
  if (panic?.isEncrypted) throw locked();

  const form = await readMultipartFormData(event);
  const file = form?.find((part) => part.name === 'torrent');
  if (!file?.data.length) throw createError({ statusCode: 400, message: 'No .torrent file in the "torrent" field' });
  if (file.data.length > MAX_TORRENT_BYTES) throw createError({ statusCode: 413, message: 'Maximum 5 MB per torrent' });

  // Rebuilt from the fields describing the files: the announce URL, passkey
  // and comments of the other tracker are never stored
  let item: ReturnType<typeof prepareSeed>;
  try {
    item = prepareSeed(file.data, 'cross-seed', getRequestURL(event).hostname);
  } catch {
    throw createError({ statusCode: 422, message: 'Invalid or unsupported torrent (BitTorrent v1 only)' });
  }

  const categories = await db.select({
    id: schema.categories.id, name: schema.categories.name, slug: schema.categories.slug,
    newznabId: schema.categories.newznabId, parentId: schema.categories.parentId,
  }).from(schema.categories).orderBy(asc(schema.categories.name));
  const draft = createSeedDraft(item, categories, lang);

  const release: Release = {
    hashes: [item.hash, item.original], fingerprint: item.fingerprint, name: draft.name, size: item.size,
  };
  const duplicate = ({ match, torrent }: NonNullable<Awaited<ReturnType<typeof findDuplicate>>>) => ({
    success: true,
    status: 'duplicate' as const,
    match,
    // Another member's pending torrent, or a withdrawn one: say no more
    data: canAccessTorrent(user, torrent)
      ? { infoHash: torrent.infoHash, name: torrent.name, isApproved: torrent.isApproved }
      : null,
  });
  const existing = await findDuplicate(db, release);
  if (existing) return duplicate(existing);

  // The listing is still useful without TMDB: a failure must not lose the import
  let tmdbFailed = false;
  if (draft.kind && draft.query && tmdbEnabled()) {
    try {
      const results = await searchTmdb(draft.query, lang);
      suggestSeedTitle(draft, results.map(({ posterPath, ...r }) => ({ ...r, hasPoster: posterPath !== null })));
    } catch {
      tmdbFailed = true;
    }
  }

  const data = {
    infoHash: item.hash,
    name: draft.name,
    size: item.size,
    categoryId: draft.categoryId || null,
    tmdbId: draft.title?.id ?? null,
    title: draft.title?.title ?? draft.release.title,
    description: draft.description,
    isApproved: false,
    // No category, or no certain TMDB match
    needsReview: tmdbFailed || needsReview(draft),
  };
  if (query.data.dryRun === '1') return { success: true, status: 'new' as const, data };

  let poster: typeof schema.uploads.$inferInsert | undefined;
  if (draft.title && draft.poster) {
    const image = await batchPoster(draft.title.id, draft.title.kind).catch(() => null);
    if (image) {
      poster = { name: 'poster-' + randomBytes(8).toString('hex') + '.webp', data: image, contentType: 'image/webp' };
    }
  }

  const normalized = normalizeTorrent(item.torrent);
  const id = randomUUID();
  const raced = await db.transaction(async (tx) => {
    // The site can be locked while TMDB answers
    await tx.execute(sql`select pg_advisory_xact_lock_shared(${PANIC_LOCK_ID})`);
    const [state] = await tx.select().from(schema.panicState).limit(1);
    if (state?.isEncrypted) throw locked();
    // Two clients can finish the same release together: one at a time per name
    await tx.execute(sql`select pg_advisory_xact_lock(7202615, hashtext(${draft.name}))`);
    const found = await findDuplicate(tx, release);
    if (found) return found;

    if (poster) await tx.insert(schema.uploads).values(poster);
    const [created] = await tx.insert(t).values({
      id,
      infoHash: normalized.infoHash,
      name: draft.name,
      size: item.size,
      description: draft.description,
      torrentData: normalized.data,
      poster: poster?.name ?? null,
      tmdbId: draft.title?.id ?? null,
      uploaderId: user.id,
      categoryId: draft.categoryId || null,
      isApproved: false,
    }).onConflictDoNothing().returning({ id: t.id });
    // A manual upload does not take the lock above
    if (!created) throw createError({ statusCode: 409, message: 'Concurrent upload, try again' });
    await tx.insert(f).values({ infoHash: normalized.infoHash, fingerprint: item.fingerprint });
    await tx.insert(schema.torrentStats).values({ infoHash: normalized.infoHash });
    return null;
  });
  if (raced) return duplicate(raced);

  setResponseStatus(event, 201);
  return { success: true, status: 'created' as const, data: { id, ...data, posterFailed: draft.poster && !poster } };
});
