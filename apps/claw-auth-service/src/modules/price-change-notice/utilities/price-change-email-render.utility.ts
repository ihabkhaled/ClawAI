import { COPYRIGHT_NOTICE, COPYRIGHT_URL, MICRO_USD_PER_USD } from '@claw/shared-constants';

import {
  AUTH_EMAIL_RTL_LOCALES,
  AUTH_EMAIL_THEME,
} from '../../auth/email/constants/auth-email-theme.constants';
import { AUTH_EMAIL_DICTIONARIES } from '../../auth/email/copy';
import {
  PRICE_CHANGE_FORMAT_LOCALES,
  PRICE_CHANGE_NOTICE_BILLING_PATH,
} from '../constants/price-change-notice.constants';
import { PRICE_CHANGE_COPY } from '../copy';
import type {
  PriceChangeEmailInput,
  RenderedPriceChangeEmail,
} from '../types/price-change-notice.types';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fill(template: string, values: ReadonlyArray<readonly [string, string]>): string {
  return values.reduce((text, [name, value]) => text.replaceAll(name, () => value), template);
}

/** One paragraph and one button, inside the same frame and greeting as every other auth email. */
export function renderPriceChangeEmail(input: PriceChangeEmailInput): RenderedPriceChangeEmail {
  const copy = PRICE_CHANGE_COPY[input.locale];
  const chrome = AUTH_EMAIL_DICTIONARIES[input.locale].chrome;
  const format = PRICE_CHANGE_FORMAT_LOCALES[input.locale];
  const money = new Intl.NumberFormat(format, { style: 'currency', currency: input.currency });
  const values: ReadonlyArray<readonly [string, string]> = [
    ['{plan}', input.planName],
    [
      '{end}',
      new Intl.DateTimeFormat(format, { dateStyle: 'long', timeZone: 'UTC' }).format(input.endsAt),
    ],
    ['{old}', money.format(input.oldAmountMinor / 100)],
    ['{new}', money.format(input.newAmountMinor / 100)],
    ['{credit}', money.format(Number(input.creditMicroUsd) / MICRO_USD_PER_USD)],
    ['{term}', copy.terms[input.interval]],
  ];
  const subject = fill(copy.subject, values);
  const body = fill(copy.body, values);
  const name = input.firstName?.trim() ?? '';
  const greeting =
    name === '' ? chrome.greetingFallback : chrome.greeting.replaceAll('{value}', () => name);
  const url = new URL(PRICE_CHANGE_NOTICE_BILLING_PATH, input.siteUrl).toString();
  const isRtl = AUTH_EMAIL_RTL_LOCALES.has(input.locale);
  const dir = isRtl ? 'rtl' : 'ltr';
  const align = isRtl ? 'right' : 'left';
  const paragraph = (text: string): string =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:${AUTH_EMAIL_THEME.bodyColor};text-align:${align}">${escapeHtml(text)}</p>`;

  const html = [
    `<!doctype html><html lang="${input.locale.toLowerCase()}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>`,
    `<body dir="${dir}" style="margin:0;padding:32px 16px;background:${AUTH_EMAIL_THEME.pageColor};font-family:${AUTH_EMAIL_THEME.fontStack}">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;margin:0 auto;background:${AUTH_EMAIL_THEME.cardColor};border:1px solid ${AUTH_EMAIL_THEME.borderColor};border-radius:16px"><tr><td style="padding:28px 32px;text-align:${align}">`,
    `<h1 style="margin:0 0 20px;font-size:22px;color:${AUTH_EMAIL_THEME.headingColor}">${escapeHtml(subject)}</h1>`,
    paragraph(greeting),
    paragraph(body),
    paragraph(copy.currencyNote),
    `<p style="margin:8px 0 20px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 28px;border-radius:10px;font-weight:600;text-decoration:none;background:${AUTH_EMAIL_THEME.accentColor};color:${AUTH_EMAIL_THEME.accentTextColor}">${escapeHtml(copy.actionLabel)}</a></p>`,
    paragraph(chrome.signOff),
    paragraph(chrome.teamName),
    `<p style="margin:16px 0 0;font-size:12px;color:${AUTH_EMAIL_THEME.mutedColor}">${escapeHtml(chrome.footerNote)}<br><a href="${COPYRIGHT_URL}" style="color:${AUTH_EMAIL_THEME.mutedColor}"><span dir="ltr">${COPYRIGHT_NOTICE}</span> ${escapeHtml(chrome.rightsReserved)}</a></p>`,
    `</td></tr></table></body></html>`,
  ].join('');

  const text = [
    subject,
    '',
    greeting,
    '',
    body,
    '',
    copy.currencyNote,
    '',
    `${copy.actionLabel}: ${url}`,
    '',
    chrome.signOff,
    chrome.teamName,
    '',
    chrome.footerNote,
    `${COPYRIGHT_NOTICE} ${chrome.rightsReserved} ${COPYRIGHT_URL}`,
  ].join('\n');

  return { subject, text, html };
}
