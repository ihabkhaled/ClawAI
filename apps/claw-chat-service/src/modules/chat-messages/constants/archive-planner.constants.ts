import { ArchiveOutputFormat } from '@claw/shared-types';

import type { ArchiveNewPassword } from '../types/archive-turn.types';

export const ARCHIVE_NO_NEW_PASSWORD: ArchiveNewPassword = { kind: 'NONE' };

/** Fallback wording only, for a turn no planner model answered (rule 67). Any match counts. */
export const ARCHIVE_REPACK_PATTERNS: readonly RegExp[] = [
  /\b(?:rezip|re-zip|repack|re-pack|repackage|compress|convert)\b/iu,
  /\b(?:in|to|as|new|into) (?:a )?\.?zip\b/iu,
  /\bzip (?:it|them|file)\b/iu,
  /\bmake\b[^\n]{0,40}\bzip\b/iu,
  /\.zip\b[^\n]{0,80}\bpassword\b/iu,
  /اضغط|أضغط|ضغطهم|ضغطها|مضغوط جديد|压缩成|圧縮して/u,
];
export const ARCHIVE_EXTRACT_PATTERNS: readonly RegExp[] = [
  /\b(?:extract|unzip|unpack|decompress|export)\b/iu,
  /فك الضغط|استخرج|استخراج|解压|解凍/u,
];
export const ARCHIVE_PROTECT_PATTERNS: readonly RegExp[] = [
  /\b(?:with|add|set|using)\b[^.\n]{0,20}\bpassword\b/iu,
  // "password-protected" asks for protection only as a wish; "the archive is ..." describes it.
  /\b(?:make|keep|create|want|need|give|send|provide)\b[^.\n]{0,30}\bpassword[- ]protected\b/iu,
  /\b(?:new|into|as|to) (?:a |an )?password[- ]protected\b/iu,
  /\b(?:zip|compress|pack|rezip|repack) (?:it|them|this|all)\b[^.\n]{0,20}\bpassword[- ]protected\b/iu,
  /\bprotect(?:ed)? (?:it )?with\b/iu,
  /(?<!محمي |محمية |محمى )(?:بكلمة سر|بكلمة مرور|بباسورد)/u,
  /(?:اجعله|خليه|اعمله|اعملها)[^.\n]{0,30}(?:محمي|بكلمة|بباسورد)/u,
];
/** On an archive that is already locked, only this asks to lock what is extracted. */
export const ARCHIVE_NEW_LOCK_PATTERN = /\bnew pass(?:word|code)\b|\bprotect (?:it|them|the)\b/iu;
export const ARCHIVE_SAME_PASSWORD_PATTERNS: readonly RegExp[] = [
  /\bsame pass(?:word|code)\b/iu,
  /نفس كلمة السر|نفس كلمة المرور|نفس الباسورد|نفس الرقم السري/u,
];

/** Fallback wording for the new archive's format. Order matters: a refused format wins. */
export const ARCHIVE_TARGET_FORMAT_PATTERNS: ReadonlyArray<
  readonly [ArchiveOutputFormat, readonly RegExp[]]
> = [
  [
    ArchiveOutputFormat.UNSUPPORTED,
    [
      /\b(?:to|as|into|in|new) (?:a |an )?\.?(?:rar|tgz|tar)\b/iu,
      /\bmake\b[^\n]{0,20}\b(?:rar|tgz|tar)\b/iu,
      /(?:إلى|الى|بصيغة|صيغة)\s*\.?(?:rar|tar)/iu,
    ],
  ],
  [
    ArchiveOutputFormat.SEVEN_ZIP,
    [
      /\b(?:to|as|into|new) (?:a |an )?\.?(?:7z|7zip|7-zip)\b/iu,
      /\bin (?:a |an )?\.?7z\b/iu,
      /\bmake\b[^\n]{0,20}\b7z\b/iu,
      /(?:إلى|الى|بصيغة|صيغة)\s*\.?7z/iu,
    ],
  ],
  [
    ArchiveOutputFormat.ZIP,
    [
      /\b(?:to|as|into|in|new) (?:a |an )?\.?zip\b/iu,
      /\bmake\b[^\n]{0,20}(?<!-)\bzip\b/iu,
      /(?:إلى|الى|بصيغة|صيغة)\s*\.?zip/iu,
    ],
  ],
];

/** A bare format name, read only as the answer to "which format?". */
export const ARCHIVE_NAMED_FORMAT_PATTERNS: ReadonlyArray<readonly [ArchiveOutputFormat, RegExp]> =
  [
    [ArchiveOutputFormat.SEVEN_ZIP, /\b(?:7z|7zip|7-zip)\b/iu],
    [ArchiveOutputFormat.ZIP, /\bzip\b/iu],
  ];

export const ARCHIVE_WINDOWS_PATTERNS: readonly RegExp[] = [
  /\bzipcrypto\b/iu,
  /\bwindows (?:explorer|built-?in)\b/iu,
  /\bopen(?:s|able)? (?:in|on|with|by) windows\b/iu,
  /\bwithout (?:any )?(?:extra |additional |other )?(?:software|tools?|programs?)\b/iu,
  /مستكشف (?:ملفات )?(?:ويندوز|windows)/iu,
];
