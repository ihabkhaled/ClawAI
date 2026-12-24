import { describe, expect, it } from 'vitest';
import cases from '../../__tests__/fixtures/file-request-cases.json';
import { detectFileIntent } from '../file-intent.utility';

/**
 * The keyword detector serves the turns that carry no list of files. It sees the message alone, so
 * the two rows whose answer depends on the chat ("pdf" and "make a pdf" with nothing to put in it)
 * stand apart; every other ordinary message must stay in chat.
 */
const NEEDS_THE_CHAT = new Set(['pdf', 'make a pdf']);
type Case = readonly [message: string, chat: string, wanted: string];

const chatRows = Object.entries(cases as unknown as Record<string, Case[]>).flatMap(
  ([language, rows]) => {
    // The same words may ask for a file in another chat ("smaller").
    const asked = new Set(rows.filter(([, , wanted]) => wanted !== 'chat').map(([text]) => text));
    return rows
      .filter(([text, , wanted]) => wanted === 'chat' && !asked.has(text))
      .filter(([text]) => !NEEDS_THE_CHAT.has(text))
      .map(([text]) => [language, text] as const);
  },
);

describe('detectFileIntent keeps ordinary chat in chat', () => {
  it.each(chatRows)('%s: %s', (_language, message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(false);
  });
});

describe('detectFileIntent and code', () => {
  it.each([
    'write a script that converts csv to json',
    'build a flask app that lets users download a pdf',
    'write code to export to excel',
    'create a function that saves as pdf',
    'make a python program that opens an xlsx',
    'write a macro for my excel sheet',
    'schreib ein Skript das eine csv liest',
    'escribe un script que convierta csv a excel',
    'napisz skrypt który zapisuje pdf',
    'schrijf een script dat een csv leest',
  ])('leaves "%s" in chat', (message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(false);
  });

  it.each([
    'export the code as a zip file',
    'save this script as a file',
    'make a pdf about python functions',
    'create a pdf guide about writing a sql query',
    'make a training program as a pdf',
  ])('still makes a file for "%s"', (message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(true);
  });
});

/** Written before the first run of the rules they test: 6 of 35 ordinary messages failed then. */
describe('detectFileIntent on sentences nobody tuned it on', () => {
  it.each([
    'make a pdf in hindi about yoga',
    'fais un pdf de ce texte',
    'build me an excel sheet with formulas for my budget',
    'create a word document explaining what an api is',
    'write a pdf report on how python became popular',
    'export these numbers to excel',
    'turn the code above into a pdf',
    'genera un pdf con el código',
    'make a website launch plan in excel',
    'create a pdf brochure for my app',
    'make a pdf on why sleep matters',
    'give me this as a txt file',
    'zip these files',
    'create slides about machine learning algorithms',
    'make a workout program pdf',
    'erstelle eine Exceltabelle mit meinen Ausgaben',
    'crie um pdf sobre a história do brasil',
    'اعمل ملف اكسل بالمصاريف',
    'создай pdf про кошек',
    '做一个关于茶的pdf',
    '猫についてのPDFを作って',
    'สร้างไฟล์ pdf เกี่ยวกับแมว',
    'बिल्लियों पर एक PDF बनाओ',
    'یک pdf درباره گربه بساز',
    'xlsx budget for a small cafe',
    'pdf: packing list',
    'create a csv of european capitals',
    'write my cv and save it as docx',
    'crée un document word sur le climat',
    'generate an invoice pdf for 3 hours of design',
  ])('makes a file for "%s"', (message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(true);
  });

  it.each([
    'i already made the pdf thanks',
    'create an api that returns json',
    'explain this pdf',
    'fix the csv import in my app',
    'is excel better than sheets',
    'build a pdf viewer in react',
    'write a bash script to zip a folder',
    'make a table comparing pdf and epub',
    'what does the file say',
    'generate a unit test for the csv reader',
    'create a function that exports to pdf',
    'write a query for the excel import',
    'mach eine Funktion die pdf erzeugt',
    'crea una app que lea pdf',
    'اعمل برنامج يحول pdf لوورد',
    '写一个转换pdf的程序',
    'напиши программу которая создаёт pdf',
    'fais un script qui lit un excel',
    'make the summary of the pdf shorter',
    'create a class PdfWriter in java',
    'write a regex to match file names',
    'the presentation went well today',
    'give me tips for my presentation',
    'write a poem about a zip',
    'create a database schema for documents',
    'generate a dockerfile for a pdf service',
    'my excel is slow, any advice',
  ])('leaves "%s" in chat', (message) => {
    expect(detectFileIntent(message).isFileRequest).toBe(false);
  });
});
