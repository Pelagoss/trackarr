import { describe, expect, it } from 'vitest';
import { ONE_SEASON, SEASON_RANGES, WHOLE_SERIES } from '../server/utils/seasonSearch';

// Same meaning in JavaScript, except for the word boundaries
const js = (pattern: string) => new RegExp(pattern.replace(/\\[mM]/g, '\\b'), 'i');
const range = (name: string) => {
  const found = SEASON_RANGES.map((pattern) => js(pattern).exec(name)).find(Boolean);
  return found ? [Number(found[1]), Number(found[2])] : null;
};
const whole = (name: string) => js(WHOLE_SERIES).test(name) && !js(ONE_SEASON).test(name);

describe('season packs in Torznab searches', () => {
  it.each([
    ['The.Walking.Dead.iNTEGRALE.MULTi.1080p.NF.WEB.DL.H265-TyHD', true, null],
    ['Show.COMPLETE.1080p.WEB-DL-GRP', true, null],
    ['Show.S02.COMPLETE.1080p-GRP', false, null],
    ['Show.Saison.2.COMPLETE.1080p', false, null],
    ['Friends.S01-S10.iNTEGRALE.MULTi', false, [1, 10]],
    ['Show Saisons 1-5 VFF', false, [1, 5]],
    ['Show.Saison.1.a.5.COMPLETE', false, [1, 5]],
    ['Show.S06E01.1080p', false, null],
    ['Show.S01E01-E10.1080p', false, null],
    ['Incomplete.Story.2020.1080p', false, null],
  ])('reads %s', (name, isWhole, seasons) => {
    expect(whole(name)).toBe(isWhole);
    expect(range(name)).toEqual(seasons);
  });
});
