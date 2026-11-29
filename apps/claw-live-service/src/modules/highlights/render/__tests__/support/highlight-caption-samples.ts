/**
 * One caption sentence per UI language, each with digits and a Latin name, used to check wrapping
 * and (in the real-ffmpeg check) shaping, direction and fonts.
 */
export const HIGHLIGHT_CAPTION_SAMPLES: Readonly<Record<string, string>> = {
  ar: 'PlayerOne فاز بالجولة الأخيرة بنتيجة 13 مقابل 11، يا له من أداء رائع!',
  de: 'PlayerOne gewinnt die letzte Runde mit 13 zu 11, was für eine großartige Leistung!',
  en: 'PlayerOne wins the final round 13 to 11, what an unbelievable performance that was!',
  es: 'PlayerOne gana la última ronda por 13 a 11, ¡qué actuación tan increíble!',
  fa: 'PlayerOne دور آخر را 13 بر 11 برد، چه عملکرد فوق\u200Cالعاده\u200Cای! می\u200Cشود باور کرد؟',
  fr: 'PlayerOne remporte la dernière manche 13 à 11, quelle performance incroyable !',
  hi: 'PlayerOne ने आखिरी राउंड 13 से 11 से जीत लिया, क्या शानदार प्रदर्शन था!',
  it: "PlayerOne vince l'ultimo round 13 a 11, che prestazione davvero incredibile!",
  ja: 'PlayerOneが最終ラウンドを13対11で制しました。本当に信じられないほど素晴らしいプレーでした！',
  pt: 'PlayerOne vence a última rodada por 13 a 11, que atuação inacreditável!',
  ru: 'PlayerOne выигрывает последний раунд со счётом 13:11, какое невероятное выступление!',
  th: 'PlayerOne ชนะรอบสุดท้ายด้วยคะแนน 13 ต่อ 11 เป็นการเล่นที่น่าเหลือเชื่อจริงๆ',
  zh: 'PlayerOne以13比11赢下了最后一回合，这场表现真是令人难以置信，太精彩了！',
};
