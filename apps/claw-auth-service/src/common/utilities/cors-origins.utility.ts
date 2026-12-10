/** The browser origins this install serves: CORS_ORIGINS, else the CLAW_HOSTNAME pair. */
export function resolveCorsOrigins(): string[] {
  const clawHost = process.env['CLAW_HOSTNAME'] ?? 'claw.local';
  const configured = process.env['CORS_ORIGINS']?.split(',') ?? [
    `https://${clawHost}`,
    `https://${clawHost}:3000`,
  ];
  return configured.map((origin) => origin.trim()).filter((origin) => origin.length > 0);
}
