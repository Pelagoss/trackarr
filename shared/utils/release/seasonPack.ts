const video = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|mpg|mpeg)$/i;
const spaced = (text: string) => text.replace(/[._]/g, ' ');
const named = /\b(?:S\d{1,2}(?: ?E\d+)*|\d{1,2}x\d{2,3}|(?:saisons?|seasons?) ?\d{1,2})\b/i;
// Where the title of a release name ends. Language names written in full are
// often part of a title ("The French Chef"): only in capitals here
const technical = [
  /\b(?:MULTI|VOSTFR|VOST|VFF|VFQ|VF2|VFI|VF|VO|TRUEFRENCH|SUBFRENCH|(?:2160|1440|1080|720|576|480)[pi]|4K|UHD|WEB|WEB-?(?:DL|RIP)|HDLIGHT|HDTV|BLU-?RAY|BD-?RIP|BRRIP|REMUX|DVD|DVD-?RIP|[XH] ?26[45]|HEVC|AVC|AV1|XVID)\b/i,
  /\b(?:FRENCH|ENGLISH|GERMAN|SPANISH|ITALIAN|JAPANESE|DUAL|NF|AMZN|DSNP|HMAX|ATVP|PCOK|PMTP|HULU)\b/,
];

/** Season of an episode: from its own name, else from its closest folder */
function seasonOf(path: string) {
  const [file, ...folders] = path.split('/').reverse().map(spaced);
  const episode = file!.match(/\bS(\d{1,2}) ?E\d+/i) ?? file!.match(/\b(\d{1,2})x\d{2,3}\b/i);
  if (episode) return Number(episode[1]);
  for (const folder of folders) {
    const season = folder.match(/\b(?:S|(?:saison|season) ?)(\d{1,2})\b/i);
    if (season) return Number(season[1]);
  }
  return null;
}

/**
 * The release name with the seasons its files hold: "Show.iNTEGRALE.MULTi"
 * becomes "Show.iNTEGRALE.S01-S11.MULTi", which season searches can match.
 * Unchanged when it already has a season, or when the files do not hold
 * several seasons in a row. Specials (season 0) do not count.
 */
export function nameSeasons(name: string, paths: string[]) {
  if (named.test(spaced(name))) return name;
  const found = new Set(paths.filter((path) => video.test(path)).map(seasonOf).filter((season) => season));
  const seasons = [...found].map(Number).sort((a, b) => a - b);
  const first = seasons[0]!;
  const last = seasons.at(-1)!;
  if (seasons.length < 2 || last - first !== seasons.length - 1) return name;

  // Same length as the name: positions match
  const starts = technical.map((words) => spaced(name).search(words)).filter((index) => index > 0);
  const end = starts.length ? Math.min(...starts) : name.replace(/-[A-Za-z0-9]+$/, '').length;
  const title = name.slice(0, end).replace(/[\s._\-([]+$/, '');
  const separator = /\s/.test(name) ? ' ' : name.includes('_') && !name.includes('.') ? '_' : '.';
  const range = [first, last].map((season) => `S${String(season).padStart(2, '0')}`).join('-');
  const result = title + separator + range + name.slice(title.length);
  return title && result.length <= 255 ? result : name;
}
