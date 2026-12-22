/**
 * Utilidades centralizadas de formato multi-país (moneda, locale y zona horaria).
 */

export const CURRENCY_LOCALE_MAP = Object.freeze({
  COP: 'es-CO',
  USD: 'en-US',
  MXN: 'es-MX',
  PEN: 'es-PE',
  CLP: 'es-CL',
  ARS: 'es-AR',
  EUR: 'es-ES',
});

export const ZERO_DECIMAL_CURRENCIES = new Set(['COP', 'CLP']);

export const DEFAULT_CURRENCY = 'COP';
export const DEFAULT_LOCALE = 'es-CO';
export const DEFAULT_TIMEZONE = 'America/Bogota';

/**
 * Devuelve el locale BCP-47 correspondiente a una moneda ISO-4217.
 */
export function getLocaleForCurrency(currency = DEFAULT_CURRENCY) {
  const code = String(currency || DEFAULT_CURRENCY).trim().toUpperCase();
  return CURRENCY_LOCALE_MAP[code] || DEFAULT_LOCALE;
}

/**
 * Determina si una organización corresponde a Colombia (por país o moneda).
 * Si no se pasa ni país ni moneda, devuelve true por compatibilidad retroactiva.
 */
export function isColombianOrganization({ country, currency } = {}) {
  const c = String(country ?? '').trim().toLowerCase();
  const cur = String(currency ?? '').trim().toUpperCase();

  if (!c && !cur) return true;
  if (c) {
    return c === 'co' || c === 'col' || c === 'colombia';
  }
  return cur === 'COP';
}

/**
 * Formatea un monto monetario respetando la moneda y locale de la organización.
 */
export function formatCurrency(amount, { currency = DEFAULT_CURRENCY, locale } = {}) {
  const value = Number(amount) || 0;
  const code = String(currency || DEFAULT_CURRENCY).trim().toUpperCase();
  const resolvedLocale = locale || getLocaleForCurrency(code);
  const zeroDec = ZERO_DECIMAL_CURRENCIES.has(code);
  const isWhole = Number.isInteger(value);

  try {
    return new Intl.NumberFormat(resolvedLocale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: zeroDec ? 0 : isWhole ? 0 : 2,
      maximumFractionDigits: zeroDec ? 0 : 2,
    }).format(value);
  } catch {
    return `$${value.toLocaleString(DEFAULT_LOCALE)}`;
  }
}

export function formatDateTimeInTz(
  value,
  { timezone = DEFAULT_TIMEZONE, currency = DEFAULT_CURRENCY, locale, timeFormat = '24h' } = {},
) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  const resolvedLocale = locale || getLocaleForCurrency(currency);
  return date.toLocaleString(resolvedLocale, {
    timeZone: timezone || DEFAULT_TIMEZONE,
    dateStyle: 'short',
    timeStyle: 'short',
    hour12: timeFormat === '12h',
  });
}

export function formatDateInTz(
  value,
  { timezone = DEFAULT_TIMEZONE, currency = DEFAULT_CURRENCY, locale } = {},
) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  const resolvedLocale = locale || getLocaleForCurrency(currency);
  return date.toLocaleDateString(resolvedLocale, {
    timeZone: timezone || DEFAULT_TIMEZONE,
  });
}

export function formatTimeInTz(
  value,
  { timezone = DEFAULT_TIMEZONE, currency = DEFAULT_CURRENCY, locale, timeFormat = '24h' } = {},
) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  const resolvedLocale = locale || getLocaleForCurrency(currency);
  return date.toLocaleTimeString(resolvedLocale, {
    timeZone: timezone || DEFAULT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat === '12h',
  });
}
