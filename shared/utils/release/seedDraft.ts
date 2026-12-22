import { buildDescription, formatSize, type TitleDetails } from './description';
import { DESCRIPTION_LABELS, type DescriptionLanguage } from './labels';
import { parseReleaseName, type ReleaseName } from './releaseName';
import type { SeedPreview } from './crossSeed';

export interface SeedCategory {
  id: string;
  name: string;
  slug: string;
  newznabId: number | null;
  parentId: string | null;
}

export interface SeedTitle {
  id: number;
  kind: 'movie' | 'tv';
  title: string;
  originalTitle: string | null;
  year: number | null;
  hasPoster: boolean;
  overview?: string;
}

export interface SeedDraft {
  name: string;
  categoryId: string;
  release: ReleaseName;
  kind?: SeedTitle['kind'];
  technical: string[];
  description: string;
  edited: boolean;
  query: string;
  results?: SeedTitle[];
  title?: SeedTitle;
  /** Full TMDB sheet and file list: unattended import only */
  details?: TitleDetails;
  files?: { path: string; size: number }[];
  poster: boolean;
  lang: DescriptionLanguage;
  size: number;
  count: number;
}

export const normalize = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const roots = {
  movies: [2000, 'films', 'cinema'], tv: [5000, 'series', 'tv series', 'series tv', 'tv shows'],
  audio: [3000, 'music', 'musique'], games: [4050, 'jeux', 'jeux video'],
  books: [7000, 'livres', 'ebooks'], software: [4000, 'logiciels', 'applications'],
} as const;

export function categoryFor(categories: SeedCategory[], root?: keyof typeof roots, sub?: string) {
  if (!root) return '';
  const [id, ...aliases] = roots[root];
  const parents = categories.filter(c => !c.parentId);
  const parent = parents.find(c => c.slug === root) ?? parents.find(c => c.newznabId === id)
    ?? parents.find(c => [root, ...aliases].some(alias => alias === normalize(c.name)));
  if (!parent) return '';
  const child = sub && categories.find(c => c.parentId === parent.id &&
    (c.slug === parent.slug + '-' + sub || normalize(c.name) === normalize(sub)));
  return child ? child.id : parent.id;
}

const extensions = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|mpg|mpeg|flac|mp3|wav|ogg|m4a|opus|aac|epub|mobi|pdf|cbz|cbr|nsp|xci|apk|dmg|msi|iso|exe|zip|rar|7z)$/i;
const languageTokens = /\b(?:MULTI|VOSTFR|VFF|VFQ|VF2|VFI|TRUEFRENCH|FRENCH|ENGLISH|GERMAN|SPANISH|ITALIAN|JAPANESE|DUAL)\b/gi;
const codecTokens = /\b(?:[xh][ .-]?26[45]|HEVC|AVC|AV1|VP9|XVID|AAC|FLAC|MP3|OPUS|AC3|EAC3|DDP|DTS(?:-HD)?|TRUEHD|ATMOS|HDR(?:10)?|DOLBY VISION)\b/gi;

export const videoCategory = (resolution: string | null) => {
  const pixels = parseInt(resolution ?? '0');
  return pixels >= 2160 ? 'uhd' : pixels >= 720 ? 'hd' : pixels ? 'sd' : undefined;
};

const seasonRange = /\b(?:S\d{1,2} ?- ?S\d{1,2}|(?:saisons?|seasons?) ?\d{1,2}(?: (?:a|à|to|et|and) |-)\d{1,2})\b/i;
const wholeSeries = /\b(?:int[ée]grale|complete)\b/i;
const editions = /(?:\s+(?:int[ée]grale|complete|extended|remastered|uncut|unrated|repack|proper|custom|theatrical|imax))+$/i;

/** A title TMDB can find: no site or group prefix, no technical words */
function cleanTitle(title: string, bounded: boolean) {
  const start = title.replace(/^(?:\[[^\]]*\]\s*)+/, '').replace(/^www (?:[\w-]+ ){1,3}- /i, '');
  const cut = start.split(/\s+(?:saisons?|seasons?|S\d{1,2} ?-|int[ée]grale|multi|vostfr|vff|vfq|french|truefrench|web[- ]?dl|hdlight|blu[- ]?ray|[xh] ?26[45]|hevc)\b/i)[0]!;
  // With a year after it, "A Complete Unknown" or "Final Cut" is the title
  const clean = (bounded ? cut : cut.replace(editions, '')).replace(/[\s\-([]+$/, '').trim();
  return clean || title;
}

export function createSeedDraft(item: SeedPreview, categories: SeedCategory[], lang: DescriptionLanguage): SeedDraft {
  const name = item.name.slice(0, 255);
  const stem = name.replace(extensions, '');
  const sample = item.largestFile.slice(-512);
  const tokens = (name + ' ' + sample).replace(/[._]/g, ' ');
  const ext = sample.match(extensions)?.[1]?.toLowerCase();
  const release = parseReleaseName(stem);
  if (release.group && release.title === stem.replace(/[._]+/g, ' ')) release.group = null;
  const video = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|mpg|mpeg)$/i.test(sample);
  const audio = /\.(flac|mp3|wav|ogg|m4a|opus|aac)$/i.test(sample);
  const technical = [...new Set([...(tokens.match(languageTokens) ?? []), ...(tokens.match(codecTokens) ?? [])]
    .map(v => v.toUpperCase().replace(/^([HX])[ .-]/, '$1')))];
  let root: keyof typeof roots | undefined;
  let sub: string | undefined;
  if (audio) {
    root = 'audio';
    sub = ext === 'wav' ? 'lossless' : ext;
  } else if (/\.(epub|mobi|pdf|cbz|cbr)$/i.test(sample)) {
    root = 'books';
    sub = ext === 'cbz' || ext === 'cbr' ? 'comics' : ext;
  } else if (/\.(nsp|xci)$/i.test(sample) || /\b(?:PS[345]|XBOX|GOG|STEAM|PC GAME|NINTENDO SWITCH)\b/i.test(tokens) && !video) {
    root = 'games';
    sub = /\bPS[345]\b/i.test(tokens) ? 'playstation' : /\bXBOX\b/i.test(tokens) ? 'xbox'
      : /\bSWITCH\b/i.test(tokens) || /\.(nsp|xci)$/i.test(sample) ? 'switch' : 'pc';
  } else if (/\.(apk|dmg|msi|exe)$/i.test(sample)) {
    root = 'software';
    sub = ext === 'apk' ? 'android' : ext === 'dmg' ? 'mac' : 'windows';
  } else if (video || release.season !== null || release.resolution) {
    const file = parseReleaseName(sample);
    const season = tokens.match(/\b(?:saison|season)\s*(\d{1,2})\b/i);
    const anime = /^\[/.test(name) && stem.match(/ - (\d{2,3})\b/);
    release.season ??= season ? Number(season[1]) : null;
    // A whole series is not the season of its largest file
    const pack = seasonRange.test(tokens) || (release.season === null && wholeSeries.test(tokens));
    release.season ??= file.season;
    const series = release.season !== null || !!anime;
    if (pack) release.season = null;
    release.resolution ??= file.resolution;
    release.source ??= file.source;
    if (sample !== name) release.group ??= file.group;
    if (/^(dl|ray|rip|hd|[xh]26[45])$/i.test(release.group ?? '')) release.group = null;
    root = series ? 'tv' : 'movies';
    sub = videoCategory(release.resolution);
    if (anime) release.title = release.title.replace(/ - \d{2,3}\b.*$/, '');
    release.title = cleanTitle(release.title, release.year !== null);
  }
  if (root !== 'movies' && root !== 'tv') {
    // A hyphen in a track or book title is not a release group.
    release.group = null;
    release.title = stem.replace(/[._]+/g, ' ');
    release.year = null;
  }
  const draft: SeedDraft = {
    name, categoryId: categoryFor(categories, root, sub), release, technical,
    kind: root === 'movies' ? 'movie' : root === 'tv' ? 'tv' : undefined,
    query: release.title.slice(0, 200), description: '', edited: false, poster: false,
    lang, size: item.size, count: item.fileCount,
  };
  draft.description = describeSeed(draft);
  return draft;
}

export function describeSeed(draft: SeedDraft) {
  const { lang, release, title } = draft;
  const labels = DESCRIPTION_LABELS[lang];
  const languages = draft.technical.filter(v => v.match(languageTokens));
  const audio = draft.technical.filter(v => /^(?:AAC|FLAC|MP3|OPUS|AC3|EAC3|DDP|DTS|TRUEHD|ATMOS)/.test(v));
  const text = buildDescription({
    lang, title: draft.details?.title ?? title?.title ?? release.title,
    release: { ...release, year: release.year ?? title?.year },
    notes: draft.details ? null : title?.overview, details: draft.details, files: draft.files,
    technical: { languages, audio, video: draft.technical.filter(v => !languages.includes(v) && !audio.includes(v)) },
  });
  const count = draft.files && draft.files.length > 1 ? '' : ` · ${labels.files} (${draft.count})`;
  return `${text}\n\n[b]${labels.size}:[/b] ${formatSize(draft.size, lang)}${count}`;
}

export function pickSeedTitle(draft: SeedDraft, title?: SeedTitle) {
  draft.title = title;
  draft.poster = !!title?.hasPoster;
  if (!draft.edited) draft.description = describeSeed(draft);
}

export function suggestSeedTitle(draft: SeedDraft, results: SeedTitle[]) {
  draft.results = results.filter(r => r.kind === draft.kind);
  const q = normalize(draft.query);
  const matches = draft.results.filter(r => q && [r.title, r.originalTitle].some(t => t && normalize(t) === q)
    && (draft.release.year == null || r.year === draft.release.year));
  pickSeedTitle(draft, matches.length === 1 ? matches[0] : undefined);
}

export function needsReview(draft: SeedDraft) {
  return !draft.categoryId || !draft.name.trim() || (!!draft.results && !draft.title);
}
