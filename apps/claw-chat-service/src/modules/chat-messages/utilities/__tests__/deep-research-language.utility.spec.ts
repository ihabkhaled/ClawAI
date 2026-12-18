import {
  explicitLanguageOf,
  languageOfText,
  reportLanguageOf,
} from '../deep-research-language.utility';

describe('the language of a message', () => {
  it.each([
    ['ما هي أسباب ارتفاع الأسعار في مصر', 'ar'],
    ['Quelles sont les causes de la hausse des prix dans les pays européens ?', 'fr'],
    ['What are the causes of rising prices in the European market?', 'en'],
    ['¿Cuáles son las causas de la subida de los precios en el mercado?', 'es'],
    ['Warum steigen die Preise für Energie in der Industrie?', 'de'],
    ['Каковы причины роста цен на энергию', 'ru'],
    ['Які причини зростання цін на енергію в країні', 'uk'],
    ['物価上昇の原因は何ですか', 'ja'],
    ['价格上涨的原因是什么', 'zh'],
    ['قیمت‌ها چرا در ایران بالا رفته است؟ پژوهش کنید', 'fa'],
  ])('reads %s as %s', (text, tag) => {
    expect(languageOfText(text)).toBe(tag);
  });

  it('says nothing for numbers, names or an empty text', () => {
    expect(languageOfText('')).toBeUndefined();
    expect(languageOfText('2024')).toBeUndefined();
    expect(languageOfText('Tesla BYD')).toBeUndefined();
  });

  it('lets an explicit request win over the message language', () => {
    expect(explicitLanguageOf('Please write the report in English')).toBe('en');
    expect(explicitLanguageOf('اكتب التقرير بالفرنسية من فضلك')).toBe('fr');
    expect(explicitLanguageOf('Schreibe den Bericht auf Englisch')).toBe('en');
    expect(explicitLanguageOf('Escribe el informe en francés')).toBe('fr');
    expect(explicitLanguageOf('The news in English media is biased')).toBeUndefined();
    expect(reportLanguageOf('ابحث عن الطاقة الشمسية واكتب بالإنجليزية')).toBe('en');
  });

  it("falls back to the language of the user's earlier turns, never the assistant's", () => {
    expect(
      reportLanguageOf('https://example.test', [
        { role: 'USER', content: 'Quelle est la situation des marchés dans les pays du Golfe ?' },
        { role: 'ASSISTANT', content: 'The markets are doing well in the region and the economy' },
      ]),
    ).toBe('fr');
    expect(reportLanguageOf('https://example.test', [])).toBeUndefined();
  });
});
