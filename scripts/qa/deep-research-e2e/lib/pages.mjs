// Deterministic page text in several languages. The topic words are repeated so a relevance filter
// that looks for the question's words finds them. Nothing here is real reporting: it is filler.
import { hash32, rng } from './util.mjs';

/** Sentence templates per language; `{t}` is the topic. dir is the text direction of the language. */
export const LANGS = {
  en: {
    dir: 'ltr',
    label: 'English',
    sentences: [
      'A new survey on {t} finds that interest keeps growing across many regions.',
      'Researchers who study {t} say the evidence is mixed but the direction of travel is clear.',
      'Local officials described {t} as a priority for the coming year and promised a public report.',
      'Critics of the current approach to {t} argue that costs were underestimated from the start.',
      'In interviews, residents explained how {t} changed their daily routine over the last decade.',
      'An independent review of {t} compared three methods and found only small differences in outcome.',
      'The history of {t} shows repeated cycles of enthusiasm followed by careful correction.',
      'Experts agree that better data on {t} would help both supporters and sceptics.',
    ],
  },
  ar: {
    dir: 'rtl',
    label: 'العربية',
    sentences: [
      'يظهر استطلاع جديد حول {t} أن الاهتمام يتزايد في مناطق كثيرة.',
      'يقول الباحثون الذين يدرسون {t} إن الأدلة متباينة لكن الاتجاه العام واضح.',
      'وصف مسؤولون محليون {t} بأنه أولوية للعام المقبل ووعدوا بنشر تقرير علني.',
      'يرى المنتقدون أن تكاليف {t} قُدّرت بأقل من حقيقتها منذ البداية.',
      'شرح السكان في مقابلات كيف غيّر {t} روتينهم اليومي خلال العقد الماضي.',
      'قارنت مراجعة مستقلة حول {t} ثلاث طرق ولم تجد سوى فروق صغيرة في النتائج.',
      'يبيّن تاريخ {t} دورات متكررة من الحماس تليها مراجعة دقيقة.',
      'يتفق الخبراء على أن بيانات أفضل عن {t} ستفيد المؤيدين والمشككين معاً.',
    ],
  },
  zh: {
    dir: 'ltr',
    label: '中文',
    sentences: [
      '一项关于{t}的新调查显示，许多地区对此的兴趣持续增长。',
      '研究{t}的学者表示，证据并不一致，但总体方向很明确。',
      '地方官员称{t}是来年的优先事项，并承诺发布公开报告。',
      '批评者认为，{t}的成本从一开始就被低估了。',
      '在采访中，居民讲述了{t}在过去十年里如何改变了他们的日常生活。',
      '一项独立评估比较了关于{t}的三种方法，发现结果差异很小。',
      '{t}的历史表明，热情与谨慎修正总是交替出现。',
      '专家一致认为，更好的{t}数据将同时帮助支持者和怀疑者。',
    ],
  },
  ja: {
    dir: 'ltr',
    label: '日本語',
    sentences: [
      '{t}に関する新しい調査で、多くの地域で関心が高まり続けていることが分かった。',
      '{t}を研究する専門家は、証拠はまちまちだが方向性は明らかだと述べている。',
      '地元の当局者は{t}を来年の優先課題と位置づけ、公開報告書を約束した。',
      '現在の{t}への取り組みを批判する人々は、費用が当初から過小評価されていたと主張する。',
      '住民へのインタビューでは、{t}がこの十年で日常をどう変えたかが語られた。',
      '独立した評価は{t}の三つの方法を比較し、結果の差は小さいと結論づけた。',
    ],
  },
  es: {
    dir: 'ltr',
    label: 'Español',
    sentences: [
      'Una nueva encuesta sobre {t} indica que el interés sigue creciendo en muchas regiones.',
      'Los investigadores de {t} dicen que la evidencia es mixta pero la dirección es clara.',
      'Funcionarios locales calificaron {t} como una prioridad para el próximo año.',
      'Los críticos sostienen que los costos de {t} se subestimaron desde el principio.',
      'Una revisión independiente de {t} comparó tres métodos y halló diferencias pequeñas.',
    ],
  },
  fr: {
    dir: 'ltr',
    label: 'Français',
    sentences: [
      'Une nouvelle enquête sur {t} montre que l’intérêt continue de croître dans de nombreuses régions.',
      'Les chercheurs qui étudient {t} jugent les preuves partagées mais la direction claire.',
      'Des élus locaux ont fait de {t} une priorité pour l’année à venir.',
      'Une revue indépendante de {t} a comparé trois méthodes et trouvé peu de différences.',
    ],
  },
  de: {
    dir: 'ltr',
    label: 'Deutsch',
    sentences: [
      'Eine neue Umfrage zu {t} zeigt, dass das Interesse in vielen Regionen weiter wächst.',
      'Forschende zu {t} sagen, die Belege seien gemischt, die Richtung aber klar.',
      'Kommunale Vertreter nannten {t} eine Priorität für das kommende Jahr.',
      'Eine unabhängige Prüfung von {t} verglich drei Methoden mit geringen Unterschieden.',
    ],
  },
  ru: {
    dir: 'ltr',
    label: 'Русский',
    sentences: [
      'Новый опрос о {t} показывает, что интерес растёт во многих регионах.',
      'Исследователи {t} говорят, что данные неоднозначны, но направление ясно.',
      'Местные власти назвали {t} приоритетом на следующий год.',
      'Независимый обзор {t} сравнил три метода и нашёл небольшие различия.',
    ],
  },
  hi: {
    dir: 'ltr',
    label: 'हिन्दी',
    sentences: [
      '{t} पर एक नए सर्वेक्षण से पता चलता है कि कई क्षेत्रों में रुचि बढ़ रही है।',
      '{t} का अध्ययन करने वाले शोधकर्ता कहते हैं कि प्रमाण मिश्रित हैं पर दिशा स्पष्ट है।',
      'स्थानीय अधिकारियों ने {t} को अगले वर्ष की प्राथमिकता बताया।',
    ],
  },
  pt: {
    dir: 'ltr',
    label: 'Português',
    sentences: [
      'Uma nova pesquisa sobre {t} mostra que o interesse continua crescendo em várias regiões.',
      'Pesquisadores de {t} dizem que as evidências são mistas, mas a direção é clara.',
      'Autoridades locais chamaram {t} de prioridade para o próximo ano.',
    ],
  },
  tr: {
    dir: 'ltr',
    label: 'Türkçe',
    sentences: [
      '{t} hakkındaki yeni bir anket, ilginin birçok bölgede artmaya devam ettiğini gösteriyor.',
      '{t} üzerine çalışan araştırmacılar kanıtların karışık ama yönün net olduğunu söylüyor.',
      'Yerel yetkililer {t} konusunu gelecek yılın önceliği olarak tanımladı.',
    ],
  },
};

export function langOf(code) {
  return LANGS[code] ?? LANGS.en;
}

/** Paragraphs for one (topic, language, seed). The same arguments always give the same text. */
export function paragraphs(topic, lang, seed, count = 9) {
  const { sentences } = langOf(lang);
  const next = rng(hash32(`${seed}|${topic}|${lang}`));
  const out = [];
  for (let p = 0; p < count; p += 1) {
    const parts = [];
    const length = 3 + Math.floor(next() * 3);
    for (let s = 0; s < length; s += 1) {
      const sentence = sentences[Math.floor(next() * sentences.length)];
      parts.push(sentence.replaceAll('{t}', topic));
    }
    out.push(parts.join(' '));
  }
  return out;
}

export function articleHtml({
  title,
  topic,
  lang,
  seed,
  siteLabel,
  extraHead = '',
  extraBody = '',
  count,
}) {
  const { dir } = langOf(lang);
  const body = paragraphs(topic, lang, seed, count)
    .map((text) => `<p>${text}</p>`)
    .join('\n');
  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head><meta charset="utf-8"><title>${title}</title>
<meta name="description" content="${title}">${extraHead}</head>
<body><header><nav><a href="/">${siteLabel}</a></nav></header>
<main><article><h1>${title}</h1>
${body}
${extraBody}
</article></main><footer>${siteLabel}</footer></body></html>`;
}
