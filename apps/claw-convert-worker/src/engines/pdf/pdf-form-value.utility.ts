import {
  componentsToColor,
  drawImage,
  drawRectangle,
  type PDFDocument,
  PDFTextField,
} from 'pdf-lib';

import { drawWords, isRightToLeft } from './pdf-words.utility';
import { FIELD_PADDING, FIELD_SIZES, STRAIGHT } from './pdf.constants';
import type { DrawnWords, PdfWordField } from './pdf.types';

/** The largest listed size whose words fit the box; the smallest one, scaled down, when none does. */
async function wordsToFit(
  value: string,
  isMultiline: boolean,
  box: { width: number; height: number },
): Promise<DrawnWords> {
  const text = isMultiline ? value : value.replaceAll(/[\r\n]+/gu, ' ');
  let words: DrawnWords = { png: Buffer.alloc(0), width: 1, height: 1 };
  for (const size of FIELD_SIZES) {
    words = await drawWords(text, size, isMultiline ? box.width : undefined);
    if (words.width <= box.width && words.height <= box.height) {
      return words;
    }
  }
  const scale = Math.min(box.width / words.width, box.height / words.height);
  return { png: words.png, width: words.width * scale, height: words.height * scale };
}

/**
 * The built-in font draws Latin text only. Any other script is drawn as a picture of the value, over
 * the field's own border and background; the value itself stays in the field as editable text.
 */
export async function drawValue(
  document: PDFDocument,
  field: PdfWordField,
  value: string,
): Promise<void> {
  const isMultiline = field instanceof PDFTextField && field.isMultiline();
  for (const widget of field.acroField.getWidgets()) {
    const { width, height } = widget.getRectangle();
    const box = {
      width: Math.max(1, width - 2 * FIELD_PADDING),
      height: Math.max(1, height - 2 * FIELD_PADDING),
    };
    const words = await wordsToFit(value, isMultiline, box);
    const image = await document.embedPng(words.png);
    const left = isRightToLeft(value) ? width - FIELD_PADDING - words.width : FIELD_PADDING;
    const bottom = isMultiline
      ? height - FIELD_PADDING - words.height
      : (height - words.height) / 2;
    const look = widget.getAppearanceCharacteristics();
    const background = componentsToColor(look?.getBackgroundColor());
    const border = componentsToColor(look?.getBorderColor());
    const thickness = border === undefined ? 0 : (widget.getBorderStyle()?.getWidth() ?? 1);
    const appearance = document.context.formXObject(
      [
        ...drawRectangle({
          x: thickness / 2,
          y: thickness / 2,
          width: width - thickness,
          height: height - thickness,
          borderWidth: thickness,
          color: background,
          borderColor: border,
          ...STRAIGHT,
        }),
        ...drawImage('Value', {
          x: left,
          y: bottom,
          width: words.width,
          height: words.height,
          ...STRAIGHT,
        }),
      ],
      {
        BBox: document.context.obj([0, 0, width, height]),
        Resources: { XObject: { Value: image.ref } },
      },
    );
    widget.setNormalAppearance(document.context.register(appearance));
  }
  document.getForm().markFieldAsClean(field.ref);
}
