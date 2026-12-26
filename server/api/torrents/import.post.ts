import { randomBytes, randomUUID } from 'crypto';
import bencode from 'bencode';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db';
import { awardUploadBonus, type Tx } from '../../utils/bonus';
import { lockRoleRules, refreshMemberRoles, requireRolePermission } from '../../utils/memberRoles';
import { PANIC_LOCK_ID } from '../../utils/panic';
import { recordApprovedUpload } from '../../utils/quests';
import { rateLimit } from '../../utils/rateLimit';
import { batchPoster, matchRelease, tmdbDetails, tmdbEnabled } from '../../utils/tmdb';
import { normalizeTorrent } from '../../utils/torrentFile';
import { requireUploader } from '../../utils/uploaderAuth';
import { canAccessTorrent } from '../../../shared/utils/contentRights';
import { MAX_TORRENT_BYTES, prepareSeed } from '../../../shared/utils/release/crossSeed';
import { DESCRIPTION_LANGUAGES } from '../../../shared/utils/release/labels';
import { nameSeasons } from '../../../shared/utils/release/seasonPack';
import { categoryFor, createSeedDraft, describeSeed, videoCategory } from '../../../shared/utils/release/seedDraft';

const querySchema = z.object({
  lang: z.enum(DESCRIPTION_LANGUAGES).default('en'),
  dryRun: z.enum(['0', '1']).default('0'),
  draft: z.enum(['0', '1']).default('0'),
});

/** The info hashes a release can have here, its content and its name */
interface Release {
  hashes: string[];
  fingerprint: string;
  /** With and without the seasons added by the import */
  names: string[];
  size: number;
}

// Same limit as a manual upload
const MAX_DESCRIPTION_LENGTH = 50000;
const MAX_LISTED_FILES = 200;

/** Paths inside the torrent, without its root folder. prepareSeed validated them */
function listFiles(torrent: Uint8Array) {
  const files: { length: number; path: Uint8Array[] }[] = bencode.decode(Buffer.from(torrent)).info.files ?? [];
  return files.map((file) => ({
    path: file.path.map((part) => Buffer.from(part).toString('utf8')).join('/'), size: file.length,
  }));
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
    .where(and(inArray(t.name, release.names), eq(t.size, release.size))).limit(1);
  return named ? { match: 'name', torrent: named } : null;
}

/**
 * POST /api/torrents/import?lang=fr&dryRun=1&draft=1
 * Unattended import of a .torrent from another tracker (torrent client hook).
 * The listing is written from the release name and TMDB. It waits for review,
 * unless the member may skip moderation and nothing in it is in doubt. Session or `Authorization: Bearer <API key>`.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUploader(event);
  const role = await requireRolePermission(user, 'canUpload');
  // A client can finish several torrents at once: larger than the budget of
  // manual uploads, and no blacklisting of a script that retries
  await rateLimit(event, { windowSec: 60, maxRequests: 30, prefix: 'auto-import' });

  const query = querySchema.safeParse(getQuery(event));
  if (!query.success) throw createError({ statusCode: 400, message: 'Invalid lang, dryRun or draft' });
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
  const files = listFiles(item.torrent);
  const originalName = draft.name;
  draft.name = nameSeasons(originalName, files.map((file) => file.path));

  const release: Release = {
    hashes: [item.hash, item.original], fingerprint: item.fingerprint, names: [draft.name, originalName], size: item.size,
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
  let tmdb: 'matched' | 'uncertain' | 'not-found' | 'failed' | 'disabled' | 'not-video' = 'not-video';
  let details: Awaited<ReturnType<typeof tmdbDetails>> = null;
  if (draft.kind && !await tmdbEnabled()) tmdb = 'disabled';
  else if (draft.kind) {
    try {
      const found = await matchRelease({ title: draft.query, year: draft.release.year, kind: draft.kind }, lang);
      if (found) details = await tmdbDetails(found.title.kind, found.title.id, lang);
      tmdb = !found || !details ? 'not-found' : found.certain ? 'matched' : 'uncertain';
    } catch (error) {
      tmdb = 'failed';
      console.warn('[Import] TMDB lookup failed:', error instanceof Error ? error.message : error);
    }
  }
  if (details) {
    draft.details = details;
    draft.release.year ??= details.kind === 'movie' && details.date ? Number(details.date.slice(0, 4)) : null;
    if (details.kind !== draft.kind) {
      draft.categoryId = categoryFor(categories, details.kind === 'tv' ? 'tv' : 'movies', videoCategory(draft.release.resolution));
    }
  }
  draft.files = files.slice(0, MAX_LISTED_FILES);
  draft.description = describeSeed(draft);
  // Very long paths: the file list is the part nobody misses
  if (draft.description.length > MAX_DESCRIPTION_LENGTH) {
    draft.files = [];
    draft.description = describeSeed(draft);
  }

  // No category, or no certain TMDB match
  const needsReview = !draft.categoryId || (tmdb !== 'matched' && tmdb !== 'not-video');
  // Same permission as a manual upload
  const canPublish = user.isAdmin || user.isModerator || !!role?.skip;
  const isApproved = canPublish && !needsReview && query.data.draft === '0';
  const data = {
    infoHash: item.hash,
    name: draft.name,
    size: item.size,
    categoryId: draft.categoryId || null,
    tmdb,
    tmdbId: details?.tmdbId ?? null,
    imdbId: details?.imdbId ?? null,
    tvdbId: details?.tvdbId ?? null,
    title: details?.title ?? draft.release.title,
    description: draft.description,
    isApproved,
    needsReview,
  };
  if (query.data.dryRun === '1') return { success: true, status: 'new' as const, data };

  let poster: typeof schema.uploads.$inferInsert | undefined;
  if (details?.posterPath) {
    const image = await batchPoster(details.tmdbId, details.kind, details.posterPath).catch(() => null);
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
    if (isApproved) await lockRoleRules(tx);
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
      tmdbId: data.tmdbId,
      imdbId: data.imdbId,
      tvdbId: data.tvdbId,
      uploaderId: user.id,
      categoryId: draft.categoryId || null,
      isApproved,
    }).onConflictDoNothing().returning({ id: t.id });
    // A manual upload does not take the lock above
    if (!created) throw createError({ statusCode: 409, message: 'Concurrent upload, try again' });
    await tx.insert(f).values({ infoHash: normalized.infoHash, fingerprint: item.fingerprint });
    await tx.insert(schema.torrentStats).values({ infoHash: normalized.infoHash });
    if (isApproved) {
      await recordApprovedUpload(tx, user.id);
      await refreshMemberRoles(tx, [user.id]);
    }
    return null;
  });
  if (raced) return duplicate(raced);
  if (isApproved) {
    await awardUploadBonus(db, { id, infoHash: normalized.infoHash, uploaderId: user.id, name: draft.name }).catch((error) =>
      console.error('[Bonus] Upload bonus failed:', error));
  }

  setResponseStatus(event, 201);
  return { success: true, status: 'created' as const, data: { id, ...data, posterFailed: !!details?.posterPath && !poster } };
});
