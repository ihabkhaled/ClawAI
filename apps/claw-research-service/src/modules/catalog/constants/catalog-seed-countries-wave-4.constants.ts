/**
 * Source catalogue seed, countries wave 4 (2026-12-18, slice dr-catalog-cleanup). The 16 smallest states had fewer than 10 domains because the news
 * directories hold no more for them, so this wave adds their public official, university, central-bank and broadcaster sites, found through the
 * Wikidata official-website property (P856, by country) and one web search for the news outlets of the smallest states. Each domain answered with a readable page
 * title that names the outlet, from the production host or a home connection, before it entered this list (report:
 * `scripts/qa/deep-research-catalog/reports/2026-12-18-probe-wave-prod.md`). No ownership label. Same line format as the regional seed files.
 */
export const CATALOG_SEED_COUNTRIES_WAVE_4: readonly string[] = [
  'GW|pt|NEWS|odemocratagb.com,jornalnopintcha.gw',
  'GW|en|NEWS|rispito.com',
  'GW|pt|OFFICIAL|parlamento.gw,presidencia.gw',
  'VC|en|ACADEMIC|svgcc.vc',
  'VC|en|OFFICIAL|assembly.gov.vc,bos.gov.vc,stats.gov.vc,cipo.gov.vc',
  'DJ|fr|NEWS|rtd.dj',
  'DJ|fr|OFFICIAL|banque-centrale.dj,ccd.dj,diplomatie.gouv.dj,instad.dj',
  'DJ|fr|ACADEMIC|univ.edu.dj',
  'KM|fr|NEWS|ortc.km',
  'KM|fr|OFFICIAL|banque-comores.km,beit-salam.km,inseed.km,anacm-comores.com',
  'KM|fr,ar,en|ACADEMIC|midocean.edu.km',
  'DM|en|OFFICIAL|dominica.gov.dm,electoraloffice.gov.dm,houseofassembly.gov.dm',
  'DM|en|ACADEMIC|iugrad.edu.dm',
  'TL|pt,tet|NEWS|rttlep.tl,timornews.tl',
  'TL|pt,tet|OFFICIAL|timor-leste.gov.tl,parlamento.tl,presidenciarepublica.tl',
  'TL|pt,en|OFFICIAL|bancocentral.tl',
  'TL|pt,tet|ACADEMIC|untl.edu.tl',
  'SZ|en|OFFICIAL|centralbank.org.sz,esccom.org.sz',
  'SZ|en|ACADEMIC|uneswa.ac.sz',
  'ST|pt|OFFICIAL|bcstp.st,ine.st',
  'ST|pt|ACADEMIC|ulstp.st',
  'LC|en|OFFICIAL|parliament.govt.lc,stats.gov.lc,nemo.gov.lc,met.gov.lc',
  'SM|it|ACADEMIC|unirsm.sm',
  'SM|it|OFFICIAL|consigliograndeegenerale.sm,iss.sm,turismo.sm,esteri.sm',
  'AG|en|OFFICIAL|ab.gov.ag,abbs.gov.ag,foreignaffairs.gov.ag,nods.gov.ag',
  'BN|en,ms|ACADEMIC|ubd.edu.bn',
  'BN|ms,en|OFFICIAL|jpm.gov.bn,dbp.gov.bn',
  'NR|en|NEWS|radionauru.nr',
  'NR|en|OFFICIAL|nauru.gov.nr',
  'NR|en|OTHER|cenpac.net.nr',
  'SC|en|ACADEMIC|unisey.ac.sc',
  'SC|en|OFFICIAL|cbs.sc,nbs.gov.sc',
  'GQ|es|NEWS|ahoraeg.com',
  'KI|en|OFFICIAL|nso.gov.ki,president.gov.ki,mcic.gov.ki',
];
