/** Words that single one file out of several: its kind, or "only". Types and "the first" have lists of their own. */
export const SINGLES_OUT_PATTERN =
  /(?<!\p{L})(?:only|just|photos?|pics?|pictures?|images?|videos?|clips?|songs?|audios?|sheets?|tables?|documents?|docs?|sora|soura|el sowar|foto\p{L}*|bild\p{L}*|imagen\p{L}*|imag\p{L}*|immagin\p{L}*|vid[eé]o\p{L}*|nur|solo|seulement|только|фото|картин\p{L}*|видео)(?!\p{L})|صور|فيديو|فديو|اغني|أغني|جدول|مستند|فقط|عکس|ویدیو|फोटो|तस्वीर|वीडियो|सिर्फ|照片|图片|圖片|视频|視頻|写真|画像|動画|だけ|只|รูป|ภาพ|วิดีโอ|เฉพาะ/iu;
