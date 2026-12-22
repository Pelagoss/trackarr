/**
 * BBCode description of a release, in the chosen language: title, release
 * details, video/audio/subtitle tracks, screenshots (thumbnail linking to the
 * full image), file list and the full MediaInfo report in spoilers.
 * Rendered by the site (shared/utils/bbcode.ts) and reusable elsewhere.
 */

import { DESCRIPTION_LABELS, type DescriptionLanguage } from './labels';
import { resolutionLabel, type MediaSummary } from './mediainfo';
import type { ReleaseName } from './releaseName';

export interface Screenshot {
  /** Full-size image page (pixhost show page) */
  page: string;
  /** Thumbnail URL */
  thumb: string;
}

/** What a film or series database says about the title (TMDB) */
export interface TitleDetails {
  kind: 'movie' | 'tv';
  tmdbId: number;
  imdbId: string | null;
  tvdbId: number | null;
  title: string;
  originalTitle: string | null;
  tagline: string | null;
  overview: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  runtime: number | null;
  genres: string[];
  /** ISO 3166-1 codes */
  countries: string[];
  /** Out of 10 */
  rating: number | null;
  /** Directors of a film, creators of a series */
  makers: string[];
  cast: { name: string; role: string | null }[];
  seasons: number | null;
  episodes: number | null;
  trailer: string | null;
}

export interface TechnicalTokens {
  video: string[];
  audio: string[];
  languages: string[];
}

export interface DescriptionInput {
  lang: DescriptionLanguage;
  title: string;
  release?: Partial<ReleaseName>;
  summary?: MediaSummary | null;
  mediaInfoText?: string | null;
  screenshots?: Screenshot[];
  files?: { path: string; size: number }[];
  notes?: string | null;
  details?: TitleDetails | null;
  /** Read from the release name, when there is no MediaInfo */
  technical?: TechnicalTokens;
}

/** BBCode closes on "[/": keep user text from opening or closing tags */
export function escapeBbcode(text: string): string {
  return text.replace(/\[/g, '(').replace(/\]/g, ')');
}

export function formatSize(bytes: number, lang: DescriptionLanguage): string {
  const units = DESCRIPTION_LABELS[lang].units;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 ? 0 : value < 10 ? 2 : value < 100 ? 1 : 0;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`;
}

export function formatDuration(seconds: number, lang: DescriptionLanguage): string {
  const { hours, minutes } = DESCRIPTION_LABELS[lang];
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${Math.max(m, seconds > 0 ? 1 : 0)} ${minutes}`;
  return `${h} ${hours} ${String(m).padStart(2, '0')} ${minutes}`;
}

export function formatBitrate(bps: number, lang: DescriptionLanguage): string {
  const nf = (n: number, d: number) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: d }).format(n);
  return bps >= 1_000_000 ? `${nf(bps / 1_000_000, 1)} Mb/s` : `${nf(bps / 1000, 0)} kb/s`;
}

/** "fr" -> "Français" in the description language; unknown codes as given */
export function languageName(code: string | null, lang: DescriptionLanguage): string | null {
  if (!code) return null;
  try {
    const name = new Intl.DisplayNames([lang], { type: 'language' }).of(code);
    if (name && name !== code) return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
  } catch {
    // Not a language tag: MediaInfo sometimes gives a full name
  }
  return code;
}

const join = (parts: (string | null | undefined | false)[]) =>
  parts.filter((p): p is string => Boolean(p)).join(' · ');

function regionName(code: string, lang: DescriptionLanguage): string {
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Facts, synopsis and cast of a film or series, one block each. No database
 * links: the page builds them from the ids of the torrent.
 */
export function describeTitle(d: TitleDetails, lang: DescriptionLanguage): string[] {
  const l = DESCRIPTION_LABELS[lang];
  const number = (n: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n);
  const line = (label: string, value: string | null | undefined | false) =>
    value ? `[b]${label}:[/b] ${escapeBbcode(value)}` : null;
  const facts = [
    line(l.originalTitle, d.originalTitle),
    line(l.releaseDate, d.date && new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(d.date))),
    line(l.genres, d.genres.join(', ')),
    line(l.country, d.countries.map((code) => regionName(code, lang)).join(', ')),
    line(l.duration, d.runtime && formatDuration(d.runtime * 60, lang)),
    line(l.seasons, d.seasons && number(d.seasons)),
    line(l.episodes, d.episodes && number(d.episodes)),
    line(d.kind === 'tv' ? l.creator : l.director, d.makers.join(', ')),
    line(l.rating, d.rating && `${number(d.rating)}/10`),
    d.trailer && `[b]${l.trailer}:[/b] [url]${d.trailer}[/url]`,
  ].filter(Boolean);
  const cast = d.cast.map((c) => `[*]${escapeBbcode(c.name)}${c.role ? ` (${escapeBbcode(c.role)})` : ''}`);
  return [
    d.tagline && `[center][i]${escapeBbcode(d.tagline)}[/i][/center]`,
    facts.length && `[b][size=4]${l.information}[/size][/b]\n${facts.join('\n')}`,
    d.overview && `[b][size=4]${l.synopsis}[/size][/b]\n${escapeBbcode(d.overview)}`,
    cast.length && `[b][size=4]${l.cast}[/size][/b]\n[list]\n${cast.join('\n')}\n[/list]`,
  ].filter((block): block is string => Boolean(block));
}

export function buildDescription(input: DescriptionInput): string {
  const { lang } = input;
  const l = DESCRIPTION_LABELS[lang];
  const nf = (n: number, d = 3) => new Intl.NumberFormat(lang, { maximumFractionDigits: d }).format(n);
  const out: string[] = [];
  const release = input.release ?? {};
  const summary = input.summary;

  // Title
  const heading = `${escapeBbcode(input.title)}${release.year ? ` (${release.year})` : ''}`;
  const episode =
    release.season !== null && release.season !== undefined
      ? join([`${l.season} ${release.season}`, release.episode ? `${l.episode} ${release.episode}` : null])
      : null;
  out.push(`[center][size=6][b]${heading}[/b][/size]${episode ? `\n[size=4]${episode}[/size]` : ''}[/center]`);

  if (input.details) out.push(...describeTitle(input.details, lang));

  if (input.notes?.trim()) {
    out.push(`[b]${l.notes}[/b]\n${escapeBbcode(input.notes.trim())}`);
  }

  // Release
  const video = summary?.video[0];
  const releaseItems = [
    release.source ? `[b]${l.source}:[/b] ${escapeBbcode(release.source)}` : null,
    release.resolution || resolutionLabel(video) || input.technical?.video.length
      ? `[b]${l.video}:[/b] ${join([release.resolution ?? resolutionLabel(video), ...(input.technical?.video ?? [])])}`
      : null,
    input.technical?.audio.length ? `[b]${l.audio}:[/b] ${join(input.technical.audio)}` : null,
    input.technical?.languages.length ? `[b]${l.languages}:[/b] ${join(input.technical.languages)}` : null,
    release.group ? `[b]${l.group}:[/b] ${escapeBbcode(release.group)}` : null,
  ].filter(Boolean);
  if (releaseItems.length) {
    out.push(`[b][size=4]${l.release}[/size][/b]\n${releaseItems.join('\n')}`);
  }

  if (summary) {
    // General
    out.push(
      `[b][size=4]${l.general}[/size][/b]\n` +
        [
          summary.container ? `[b]${l.container}:[/b] ${escapeBbcode(summary.container)}` : null,
          summary.duration ? `[b]${l.duration}:[/b] ${formatDuration(summary.duration, lang)}` : null,
          summary.size ? `[b]${l.size}:[/b] ${formatSize(summary.size, lang)}` : null,
          summary.bitrate ? `[b]${l.bitrate}:[/b] ${formatBitrate(summary.bitrate, lang)}` : null,
        ]
          .filter(Boolean)
          .join('\n')
    );

    const list = (title: string, items: string[]) =>
      items.length ? `[b][size=4]${title}[/size][/b]\n[list]\n${items.map((i) => `[*]${i}`).join('\n')}\n[/list]` : null;

    const videoBlock = list(
      l.video,
      summary.video.map((v) =>
        join([
          escapeBbcode(v.codec),
          v.width && v.height ? `${v.width}×${v.height}${resolutionLabel(v) ? ` (${resolutionLabel(v)})` : ''}` : null,
          v.fps ? `${nf(v.fps)} fps` : null,
          v.bitrate ? formatBitrate(v.bitrate, lang) : null,
          v.bitDepth ? `${v.bitDepth} ${l.bits}` : null,
          v.hdr,
        ])
      )
    );
    const audioBlock = list(
      l.audio,
      summary.audio.map((a) =>
        join([
          languageName(a.language, lang),
          escapeBbcode(a.codec),
          a.channels,
          a.bitrate ? formatBitrate(a.bitrate, lang) : null,
          a.title ? `"${escapeBbcode(a.title)}"` : null,
        ])
      )
    );
    const subtitleBlock = list(
      l.subtitles,
      summary.subtitles.map((s) =>
        join([
          `${languageName(s.language, lang) ?? '?'}${s.forced ? ` (${l.forced})` : ''}`,
          escapeBbcode(s.format),
          s.title ? `"${escapeBbcode(s.title)}"` : null,
        ])
      )
    );
    for (const block of [videoBlock, audioBlock, subtitleBlock]) if (block) out.push(block);
  }

  // Screenshots: two per line, thumbnail linking to the full image
  const shots = (input.screenshots ?? []).filter((s) => /^https:\/\//.test(s.page) && /^https:\/\//.test(s.thumb));
  if (shots.length) {
    const rows: string[] = [];
    for (let i = 0; i < shots.length; i += 2) {
      rows.push(shots.slice(i, i + 2).map((s) => `[url=${s.page}][img]${s.thumb}[/img][/url]`).join(' '));
    }
    out.push(`[b][size=4]${l.screenshots}[/size][/b]\n[center]${rows.join('\n')}[/center]`);
  }

  const files = input.files ?? [];
  if (files.length > 1) {
    out.push(
      `[spoiler=${l.files} (${files.length})][list]\n` +
        files.map((f) => `[*]${escapeBbcode(f.path)} (${formatSize(f.size, lang)})`).join('\n') +
        '\n[/list][/spoiler]'
    );
  }

  if (input.mediaInfoText?.trim()) {
    // Inside [code] nothing is parsed but its closing tag, in any form the
    // parser accepts ([/code], [/CODE], [/code=x])
    out.push(`[spoiler=MediaInfo][code]${input.mediaInfoText.trim().replace(/\[\/code(?![a-z])/gi, '[/c0de')}[/code][/spoiler]`);
  }

  return out.join('\n\n');
}
