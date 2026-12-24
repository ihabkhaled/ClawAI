/**
 * The line chat-service stores as the reply of a turn that planned a video (13 languages). A copy of
 * `planned` in chat-service `video-project-replies.constants.ts`; the test reads that file and fails when
 * the two differ. The chat hides the line once the video is no longer being made.
 */
export const VIDEO_PROJECT_PLANNED_LINES: ReadonlySet<string> = new Set([
  'Your video is planned. Check the card below.',
  'تم تخطيط الفيديو. تابع البطاقة أدناه.',
  'Dein Video ist geplant. Sieh dir die Karte unten an.',
  'Tu vídeo está planeado. Mira la tarjeta de abajo.',
  'ویدیوی شما برنامه‌ریزی شد. کارت زیر را ببینید.',
  'Votre vidéo est planifiée. Regardez la carte ci-dessous.',
  'आपका वीडियो तैयार किया गया है। नीचे का कार्ड देखें।',
  'Il tuo video è pianificato. Guarda la scheda qui sotto.',
  '動画の構成ができました。下のカードをご覧ください。',
  'Seu vídeo está planejado. Veja o cartão abaixo.',
  'Видео спланировано. Смотрите карточку ниже.',
  'วางแผนวิดีโอของคุณแล้ว ดูการ์ดด้านล่าง',
  '视频已规划好，请查看下方卡片。',
]);
