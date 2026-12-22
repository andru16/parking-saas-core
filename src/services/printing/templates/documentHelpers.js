import { typeLabel } from '../constants.js';
import {
  formatCurrency,
  formatDateInTz,
  formatDateTimeInTz,
  formatTimeInTz,
} from '#utils/localeFormat.js';

/**
 * Helpers compartidos de plantillas de impresión.
 * No generan HTML; solo construyen el documento canónico.
 */

export function formatDateTime(value, locale = {}) {
  return formatDateTimeInTz(value, {
    timezone: locale.timezone,
    currency: locale.currency,
    locale: locale.locale,
    timeFormat: locale.timeFormat,
  });
}

export function formatDate(value, locale = {}) {
  return formatDateInTz(value, {
    timezone: locale.timezone,
    currency: locale.currency,
    locale: locale.locale,
  });
}

export function formatTime(value, locale = {}) {
  return formatTimeInTz(value, {
    timezone: locale.timezone,
    currency: locale.currency,
    locale: locale.locale,
    timeFormat: locale.timeFormat,
  });
}

export function formatMoney(amount, currency = 'COP', localeCode) {
  return formatCurrency(amount, { currency, locale: localeCode });
}

export function userName(user) {
  if (!user) return '—';
  if (typeof user === 'string') return user;
  return `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || '—';
}

export function buildHeader(configBundle) {
  const { organization, print } = configBundle;
  return {
    showLogo: print.showLogo,
    logoUrl: print.showLogo ? print.logoUrl || organization.logoUrl : null,
    parkingName: print.showParkingName ? organization.name : null,
    address: print.showAddress ? organization.address : null,
    city: print.showAddress ? organization.city || null : null,
    phone: print.showPhone ? organization.phone : null,
    taxId: print.showTaxId ? organization.taxId : null,
    headerText: print.header || null,
  };
}

export function buildCodes(print, payload, numberLabel) {
  return {
    qr: {
      enabled: Boolean(print.enableQr),
      payload: String(payload),
      label: 'QR (estructura preparada)',
    },
    barcode: {
      enabled: Boolean(print.enableBarcode),
      payload: String(numberLabel),
      label: 'Código de barras (estructura preparada)',
    },
  };
}

export function buildMeta({
  type,
  resourceType,
  resourceId,
  documentNumber,
  print,
  locale,
  isPreview = false,
  extra = {},
}) {
  return {
    type,
    typeLabel: typeLabel(type),
    resourceType,
    resourceId: resourceId ? String(resourceId) : null,
    ticketId: extra.ticketId ? String(extra.ticketId) : null,
    ticketNumber: extra.ticketNumber ?? null,
    documentNumber: documentNumber ?? extra.ticketNumber ?? null,
    paperSize: print.paperSize,
    copies: print.copies,
    currency: locale.currency,
    generatedAt: new Date().toISOString(),
    isPreview,
    preferredAdapter: print.preferredAdapter || 'browser',
    extensions: {
      electronicInvoice: false,
      autoPrint: false,
      multiPrinter: false,
      customTemplates: true,
      bluetooth: false,
      lan: false,
      usb: false,
    },
  };
}

export function createPrintDocument({
  meta,
  header,
  lines,
  codes,
  messages,
  footer,
}) {
  return {
    meta,
    header,
    lines: lines.filter(Boolean),
    codes,
    messages: {
      primary: messages?.primary || null,
      secondary: messages?.secondary || null,
      lostTicketPolicy: messages?.lostTicketPolicy || null,
    },
    footer: { text: footer?.text || null },
  };
}
