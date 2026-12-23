import { compileLexicon } from '../utilities/file-lexicon.utility';
import type { FileLexicon } from '../types/file-lexicon.types';
import {
  FILE_LEXICON_HI,
  FILE_LEXICON_ID,
  FILE_LEXICON_JA,
  FILE_LEXICON_KO,
  FILE_LEXICON_TH,
  FILE_LEXICON_TR,
  FILE_LEXICON_VI,
  FILE_LEXICON_ZH,
} from './file-lexicon-asia.constants';
import {
  FILE_LEXICON_NL,
  FILE_LEXICON_PL,
  FILE_LEXICON_RO,
  FILE_LEXICON_UK,
} from './file-lexicon-europe.constants';
import {
  FILE_LEXICON_AR,
  FILE_LEXICON_FA,
  FILE_LEXICON_FRANCO,
  FILE_LEXICON_HE,
  FILE_LEXICON_UR,
} from './file-lexicon-rtl.constants';
import {
  FILE_LEXICON_AM,
  FILE_LEXICON_CS,
  FILE_LEXICON_EL,
  FILE_LEXICON_FI,
  FILE_LEXICON_HU,
  FILE_LEXICON_SCANDINAVIAN,
} from './file-lexicon-more.constants';
import { FILE_LEXICON_MS, FILE_LEXICON_SW, FILE_LEXICON_TL } from './file-lexicon-south.constants';
import {
  FILE_LEXICON_BN,
  FILE_LEXICON_MR,
  FILE_LEXICON_TA,
  FILE_LEXICON_TE,
} from './file-lexicon-south-asia.constants';
import {
  FILE_LEXICON_DE,
  FILE_LEXICON_EN,
  FILE_LEXICON_ES,
  FILE_LEXICON_FR,
  FILE_LEXICON_IT,
  FILE_LEXICON_PT,
  FILE_LEXICON_RU,
  FILE_LEXICON_SHARED,
} from './file-lexicon-west.constants';

/** One entry per language, with the tag its users are answered by (Franco-Arabic is Arabic): a message is read with the words of one language at a time. */
export const FILE_LEXICONS: readonly FileLexicon[] = (
  [
    ['en', FILE_LEXICON_EN],
    ['ar', FILE_LEXICON_AR],
    ['ar', FILE_LEXICON_FRANCO],
    ['fa', FILE_LEXICON_FA],
    ['ur', FILE_LEXICON_UR],
    ['hi', FILE_LEXICON_HI],
    ['tr', FILE_LEXICON_TR],
    ['fr', FILE_LEXICON_FR],
    ['es', FILE_LEXICON_ES],
    ['de', FILE_LEXICON_DE],
    ['pt', FILE_LEXICON_PT],
    ['it', FILE_LEXICON_IT],
    ['ru', FILE_LEXICON_RU],
    ['zh', FILE_LEXICON_ZH],
    ['ja', FILE_LEXICON_JA],
    ['ko', FILE_LEXICON_KO],
    ['th', FILE_LEXICON_TH],
    ['vi', FILE_LEXICON_VI],
    ['id', FILE_LEXICON_ID],
    ['pl', FILE_LEXICON_PL],
    ['nl', FILE_LEXICON_NL],
    ['uk', FILE_LEXICON_UK],
    ['ro', FILE_LEXICON_RO],
    ['he', FILE_LEXICON_HE],
    ['bn', FILE_LEXICON_BN],
    ['mr', FILE_LEXICON_MR],
    ['ta', FILE_LEXICON_TA],
    ['te', FILE_LEXICON_TE],
    ['sw', FILE_LEXICON_SW],
    ['fil', FILE_LEXICON_TL],
    ['ms', FILE_LEXICON_MS],
    ['el', FILE_LEXICON_EL],
    ['cs', FILE_LEXICON_CS],
    ['sv', FILE_LEXICON_SCANDINAVIAN],
    ['hu', FILE_LEXICON_HU],
    ['fi', FILE_LEXICON_FI],
    ['am', FILE_LEXICON_AM],
  ] as const
).map(([language, source]) => compileLexicon(language, source, FILE_LEXICON_SHARED));
