/**
 * "change the amount to 5,000", "غير السعر", "把标题改成": a word of the 13 UI languages for changing
 * what a file says. Only a hint: with it, and nothing in the reading of the request about words,
 * the small helper question is asked. What is changed to another type, or a password, is no words.
 */
export const NAMES_A_CHANGE_PATTERN =
  // oxlint-disable-next-line security/detect-unsafe-regex -- a list of words with bounded gaps; hostile text is timed in file-turn.unflagged-change.spec
  /(?<![\p{Script=Latin}\p{N}])(?:chang(?:e|ing)|replac(?:e|ing)|renam(?:e|ing)|correct|rewrit(?:e|ing)|rephrase|reword|update|fix|änder[en]?|ersetze?n?|korrigiere?n?|aktualisiere?n?|cambi(?:a|ar|e|are)|reemplaza[r]?|corrige[rz]?|actualiza[r]?|chang(?:er|ez)|remplace[rz]?|mets à jour|sostituisci|correggi|aggiorna|mud(?:a|ar|e)|troque|substitu(?:a|ir)|corrija|atualize)(?![\p{Script=Latin}\p{N}])(?!\s+(?:(?:the|its|das|den|die|el|la|le|il|o|a)\s+)?(?:it|this|that|them|these|both|all|es|sie|lo|los|ça|file|files|datei|archivo|fichier|arquivo|password|passwort|contraseña|senha|format|type|size|name)(?![\p{Script=Latin}]))|(?<!\p{L})و?(?:غي(?:ي|\u0651)?ر|بد(?:ل|\u0651)ل?|استبدل|صح(?:ح|\u0651)ح?|عد(?:ل|\u0651)ل?|حد(?:ث|\u0651)ث?)(?!\p{L})(?!\s+(?:ال)?(?:باسورد|كلمة|ملف|صيغة|حجم))|تغییر|عوض کن|اصلاح کن|बदल|ठीक कर|सुधार|変更|直して|書き換え|置き換え|に変えて|改成|改为|改為|更改|修改|替换|替換|更正|измени|замени|поменяй|исправь|обнови|เปลี่ยน|แก้|แทนที่/iu;
