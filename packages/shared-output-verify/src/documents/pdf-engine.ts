import type * as Pdf from 'pdfjs-dist/legacy/build/pdf.mjs';

const ENGINE = 'pdfjsWorker';

type PdfReader = typeof Pdf;

let reader: Promise<PdfReader> | undefined;

/**
 * Every pdf.js version leaves its engine under one global name, takes whatever it finds there and
 * keeps it for good. A host may run another version for uploads, so ours is made to settle on its own
 * engine, and the name is put back as it was: either may then load first.
 */
async function settle(): Promise<PdfReader> {
  const before: unknown = Reflect.get(globalThis, ENGINE);
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // The module has no types; loading it puts our engine under the name.
  const { WorkerMessageHandler }: { WorkerMessageHandler: unknown } = await import(
    // @ts-expect-error -- pdf.js ships no declaration for its worker file
    'pdfjs-dist/legacy/build/pdf.worker.mjs'
  );
  Reflect.set(globalThis, ENGINE, { WorkerMessageHandler });
  // The name is read while this runs, never later, so nothing else can come in between.
  const worker = new pdf.PDFWorker();
  if (before === undefined) {
    Reflect.deleteProperty(globalThis, ENGINE);
  } else {
    Reflect.set(globalThis, ENGINE, before);
  }
  await worker.promise;
  worker.destroy();
  return pdf;
}

export async function pdfReader(): Promise<PdfReader> {
  reader ??= settle();
  return reader;
}
