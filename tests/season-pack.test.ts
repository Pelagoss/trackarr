import { describe, expect, it } from 'vitest';
import { nameSeasons } from '../shared/utils/release/seasonPack';

const pack = (...seasons: number[]) => seasons.map((n) => `Show.S${String(n).padStart(2, '0')}E01.mkv`);

describe('seasons in the name of an imported pack', () => {
  it.each([
    ['The.Walking.Dead.iNTEGRALE.MULTi.1080p.NF.WEB.DL.H265-TyHD', pack(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11),
      'The.Walking.Dead.iNTEGRALE.S01-S11.MULTi.1080p.NF.WEB.DL.H265-TyHD'],
    ['Show.1080p.WEB-DL-GRP', pack(5, 3, 4), 'Show.S03-S05.1080p.WEB-DL-GRP'],
    ['Show.2010.COMPLETE.NF.WEB-DL-GRP', pack(0, 1, 2), 'Show.2010.COMPLETE.S01-S02.NF.WEB-DL-GRP'],
    ['Show (2010) [1080p]', ['Saison 1/01.mkv', 'Season.02/01.mkv'], 'Show (2010) S01-S02 [1080p]'],
    ['The.French.Chef.FRENCH.DVDRip-GRP', ['1x01.avi', '2x01.avi'], 'The.French.Chef.S01-S02.FRENCH.DVDRip-GRP'],
    ["Show L'intégrale", ['S1/a.mkv', 'S2/b.mkv'], "Show L'intégrale S01-S02"],
    ['Show.iNTEGRALE-GRP', pack(1, 2), 'Show.iNTEGRALE.S01-S02-GRP'],
  ])('completes %s', (name, files, expected) => {
    expect(nameSeasons(name, files)).toBe(expected);
  });

  it.each([
    ['a missing season', 'Show.iNTEGRALE.1080p', pack(1, 2, 5)],
    ['one season', 'Show.iNTEGRALE.1080p', pack(1)],
    ['no season number', 'Kaamelott', ['Livre 1/a.avi', 'Livre 2/a.avi']],
    ['no video', 'Show.iNTEGRALE', ['S01E01.srt', 'S02E01.srt']],
    ['a single file', 'Film.2020.1080p.mkv', []],
    ['a picture size', 'Film.2020', ['Film.1920x1080.mkv', 'Film.1280x720.mkv']],
    ['a season', 'Show.S02.1080p', pack(1, 2)],
    ['a range', 'Show.S01-S05.1080p', pack(1, 2)],
    ['a season in words', 'Show.Saison.3.1080p', pack(1, 2)],
    ['a name already at the limit', 'a'.repeat(250), pack(1, 2)],
  ])('leaves a name alone with %s', (_, name, files) => {
    expect(nameSeasons(name, files)).toBe(name);
  });
});
