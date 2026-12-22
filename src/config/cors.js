import env from '#config/env.js';

const LOCALHOST_ORIGIN_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * Origen por defecto de producción del cliente (mientras se conecta dominio propio).
 */
export const DEFAULT_PRODUCTION_ORIGINS = Object.freeze([
  'https://parking-saas-client.vercel.app',
]);

/** Normaliza orígenes para comparar sin barra final ni espacios. */
export const normalizeOrigin = (value) => {
  if (!value || typeof value !== 'string') return '';
  return value.trim().replace(/\/+$/, '');
};

/**
 * Orígenes permitidos explícitamente:
 * - FRONTEND_URL / CLIENT_URL
 * - CORS_ORIGINS (lista opcional separada por comas)
 * - https://parking-saas-client.vercel.app
 * - localhost / 127.0.0.1 SOLO cuando NODE_ENV !== 'production'
 */
export const getAllowedOrigins = ({
  frontendUrl = env.client.url,
  extraOrigins = env.cors.extraOrigins,
  isProduction = process.env.NODE_ENV === 'production',
} = {}) => {
  const set = new Set();

  const primary = normalizeOrigin(frontendUrl);
  if (primary) set.add(primary);

  for (const origin of DEFAULT_PRODUCTION_ORIGINS) {
    set.add(normalizeOrigin(origin));
  }

  for (const origin of extraOrigins ?? []) {
    const normalized = normalizeOrigin(origin);
    if (normalized) set.add(normalized);
  }

  if (!isProduction) {
    set.add('http://localhost:5173');
    set.add('http://127.0.0.1:5173');
  }

  return set;
};

/**
 * Evalúa si un Origin está autorizado.
 * Nunca acepta wildcards *.vercel.app.
 */
export const isAllowedOrigin = (
  origin,
  {
    frontendUrl = env.client.url,
    extraOrigins = env.cors.extraOrigins,
    isProduction = process.env.NODE_ENV === 'production',
  } = {},
) => {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return true;

  if (getAllowedOrigins({ frontendUrl, extraOrigins, isProduction }).has(normalized)) {
    return true;
  }

  if (!isProduction && LOCALHOST_ORIGIN_PATTERN.test(normalized)) {
    return true;
  }

  return false;
};

/**
 * CORS estricto para API cross-origin con credentials.
 */
export const corsOptions = {
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }

    if (isAllowedOrigin(origin)) {
      return callback(null, true);
    }

    console.warn(`[CORS] Origen rechazado: ${origin}`);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  optionsSuccessStatus: 204,
  preflightContinue: false,
};
