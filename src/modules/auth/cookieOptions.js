import env from '#config/env.js';

const SAME_SITE_VALUES = new Set(['lax', 'strict', 'none']);

export function resolveCookieSameSite(raw = env.cookies.sameSite) {
  const value = String(raw ?? 'lax')
    .trim()
    .toLowerCase();
  return SAME_SITE_VALUES.has(value) ? value : 'lax';
}

/**
 * Opciones de cookie HttpOnly para refresh tokens.
 *
 * Funcionan en los dos despliegues habituales:
 * - Proxy same-origin en Vercel (`/api/*` reescrito al core): el navegador ve el host
 *   del frontend; la cookie host-only (sin Domain) y Path `/api/auth` se envían al refresh.
 * - Llamadas directas al API (otro origen): SameSite=None + Secure en producción.
 *
 * SameSite=None exige Secure. No se fija Domain salvo COOKIE_DOMAIN explícito, para no
 * romper el proxy (la cookie debe pertenecer al host que ve el navegador).
 */
export function buildRefreshCookieOptions(path) {
  const sameSite = resolveCookieSameSite();
  const secure = Boolean(env.cookies.secure) || sameSite === 'none';

  return {
    httpOnly: env.cookies.httpOnly,
    secure,
    sameSite,
    path,
    domain: env.cookies.domain || undefined,
  };
}

/** Mismas flags que al crear la cookie; el navegador exige coincidencia para borrarla. */
export function buildClearRefreshCookieOptions(path) {
  const { httpOnly, secure, sameSite, domain } = buildRefreshCookieOptions(path);
  return { httpOnly, secure, sameSite, path, domain };
}
