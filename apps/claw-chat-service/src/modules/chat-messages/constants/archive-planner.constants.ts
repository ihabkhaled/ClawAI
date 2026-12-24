import { ArchiveOutputFormat, FileFormat } from '@claw/shared-types';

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
  /\bsame (?:pass(?:word|code)?|pw)\b/iu,
  /نفس (?:كلمة|كلمه) (?:السر|المرور)|نفس (?:ال)?باسوو?رد|نفس الرقم السري/u,
  /\bnafs (?:el-|el |el)?(?:pass\w*|basw[ou]rd)/iu,
  /(?:gleiche[ns]?|selbe[ns]?) (?:passwort|kennwort)|misma (?:contraseña|clave)|même mot de passe/iu,
  /stessa (?:password|parola)|mesma senha|т(?:ем|от) же парол/iu,
  /(?:उसी|वही|समान) पासवर्ड|همان (?:رمز|پسورد|گذرواژه)|همون (?:رمز|پسورد)/u,
  /รหัส(?:ผ่าน)?เดิม|รหัส(?:ผ่าน)?เดียวกัน|(?:同样的?|相同的?|同一个|一样的)密码|同じパスワード/u,
];
/** Right before it: "not the same password". A bare "no" or "لا" is "no, the same one". */
export const NOT_THE_SAME_BEFORE =
  /(?:(?<!\p{L})(?:not|other than|m[ei]?sh|bala?sh|nicht|pas|não|don['’]?t|مش|موش|بلاش|ليست?|لا ت\p{L}+|не)(?!\p{L})[^.,،!\n]{0,16}|(?<!\p{L})(?:no (?:con |uses )?la |ب?غير )|[不别][^，。\n]{0,4})$/iu;
/** Right after it, where the negation comes last. */
export const NOT_THE_SAME_AFTER = /^[^.,،!\n]{0,12}(?:नहीं|نباش|じゃな|ではな|使わな)/u;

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

/** Routing's names of the two archives the step writes. "same" is the source's own type. */
export const ARCHIVE_FORMATS: ReadonlyMap<string, ArchiveOutputFormat> = new Map([
  [FileFormat.ZIP, ArchiveOutputFormat.ZIP],
  [FileFormat.SEVEN_Z, ArchiveOutputFormat.SEVEN_ZIP],
]);

/** "without a password", "remove the lock": the new archive opens for everybody. */
export const ARCHIVE_UNLOCK_PATTERNS: readonly RegExp[] = [
  /(?<!\b(?:don'?t|do not|never|not) )\b(?:remove|delete|drop|strip|clear|take off|get rid of)\b[^\n.]{0,20}\b(?:pass(?:word|code)?|lock|protection|encryption)\b/iu,
  /\b(?:no|without|w\/o) (?:(?:a|any|the) )?(?:pass(?:word|code)?|lock|protection|encryption)\b/iu,
  /\bun(?:protected|locked|encrypted)\b/iu,
  // A verb with "do not" before it starts with another letter in Arabic, so it never matches here.
  /(?<!\p{L})[وف]?(?:شيل|شيلي|شيلو|الغي|إلغ|الغ|احذف|امسح|ازل|أزل|ازيل)[^\n.،]{0,12}(?:باسورد|باسوورد|كلمة|كلمه|الرقم السري|رمز|قفل|حماية)/u,
  /(?:بدون|من غير|من دون|بلا|بغير)\s+(?:ال|أي |اي )?(?:باسورد|باسوورد|پسورد|كلمة|كلمه|کلمه|رقم|رمز|قفل|حماية|گذرواژه)/u,
  /\bm[ie]?n +(?:8er|8eir|gh?e?ir|gh?er) +(?:el |el)?(?:pass\w*|basw[ou]rd)/iu,
  /\b(?:sh[ie]+l|el8[iy]|elgh[iy])\w* +(?:el-|el |el)?(?:pass\w*|basw[ou]rd)/iu,
  /ohne (?:ein |das )?(?:passwort|kennwort|schutz)|(?:passwort|kennwort|schutz) (?:entfernen|weg|raus|löschen)|entfern\p{L}* [^\n.]{0,12}(?:passwort|kennwort|schutz)/iu,
  /sin (?:la )?(?:contraseña|clave|protección)|(?<!\bno )(?:qu[ií]t|elimin|borr)\p{L}* [^\n.]{0,12}(?:contraseña|clave|protección)/iu,
  /sans (?:le )?mot de passe|(?<!\bne )(?:enl[eè]v|supprim|retir)\p{L}* [^\n.]{0,12}(?:mot de passe|protection)/iu,
  /senza (?:la )?(?:password|parola|protezione)|(?<!\bnon |\p{L})(?:togli|rimuovi|elimina)\p{L}* [^\n.]{0,12}(?:password|parola|protezione)/iu,
  /sem (?:a )?(?:senha|password|proteção)|(?<!\bnão |\p{L})(?:tir|remov|retir)\p{L}* [^\n.]{0,12}(?:senha|proteção)/iu,
  /без парол|(?<!не )(?:убер|удал|сним|сня)\p{L}* [^\n.]{0,12}парол/iu,
  /बिना (?:पासवर्ड|लॉक)|पासवर्ड (?:को )?(?:हटा|निकाल)/u,
  /(?:پسورد|رمز|گذرواژه)\S* ?(?:را |رو )?(?:بردار|حذف|پاک)/u,
  /ไม่(?:มี|ใส่|เอา|ต้องมี|ต้องใส่|ต้องการ) ?รหัส|(?<!ไม่ต้อง|อย่า)(?:ลบ|เอา|ปลด) ?รหัส/u,
  /(?:不要|不用|无|無|去掉|去除|删除|刪除|移除|取消|不加|没有|沒有)(?:密码|密碼|加密)/u,
  /パスワード(?:なし|無し|を?(?:外|解除|削除|取|はず))/u,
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
