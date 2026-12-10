/**
 * User agents that scanning tools send by default. A TAG only: it never lowers a severity or hides a
 * finding (anyone can type any user agent, and a research scanner that gets content still matters).
 */
export const SCANNER_AGENTS: readonly (readonly [marker: string, name: string])[] = [
  ['sqlmap', 'sqlmap'],
  ['nikto', 'Nikto'],
  ['nmap scripting engine', 'Nmap'],
  ['masscan', 'masscan'],
  ['zgrab', 'ZGrab'],
  ['nuclei', 'Nuclei'],
  ['gobuster', 'Gobuster'],
  ['dirbuster', 'DirBuster'],
  ['feroxbuster', 'feroxbuster'],
  ['fuzz faster u fool', 'ffuf'],
  ['wpscan', 'WPScan'],
  ['acunetix', 'Acunetix'],
  ['nessus', 'Nessus'],
  ['openvas', 'OpenVAS'],
  ['netsparker', 'Netsparker'],
  ['censysinspect', 'Censys'],
  ['expanse, a palo alto networks company', 'Palo Alto Expanse'],
  ['l9explore', 'LeakIX'],
  ['l9scan', 'LeakIX'],
];

export function scannerNameOf(userAgent: string): string | null {
  const agent = userAgent.toLowerCase();
  return SCANNER_AGENTS.find(([marker]) => agent.includes(marker))?.[1] ?? null;
}
