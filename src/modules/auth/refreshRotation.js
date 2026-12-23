import env from '#config/env.js';
import RefreshToken from '#modules/auth/refreshToken.model.js';

const DEFAULT_GRACE_MS = 15_000;

/**
 * Ventana de gracia para rotaciones concurrentes (pestañas / requests en paralelo).
 */
export function getRefreshRotationGraceMs() {
  const value = env.jwt.refreshRotationGraceMs;
  if (!Number.isFinite(value) || value < 0) return DEFAULT_GRACE_MS;
  return value;
}

/**
 * True si el token se revocó dentro de la ventana de gracia de rotación concurrente.
 */
export function isWithinRefreshRotationGrace(revokedAt, now = Date.now()) {
  if (!revokedAt) return false;
  const revokedAtMs = new Date(revokedAt).getTime();
  if (!Number.isFinite(revokedAtMs)) return false;
  return now - revokedAtMs <= getRefreshRotationGraceMs();
}

/**
 * Token de reemplazo aún usable: misma familia, no revocado y no expirado.
 */
export async function findActiveReplacement(storedToken) {
  if (!storedToken?.replacedByJti || !storedToken?.familyId) return null;

  const replacement = await RefreshToken.findOne({
    jti: storedToken.replacedByJti,
    familyId: storedToken.familyId,
  });

  if (!replacement || replacement.revokedAt) return null;
  if (replacement.expiresAt < new Date()) return null;
  return replacement;
}

/**
 * Reuso concurrente legítimo: el token se rotó hace poco y su reemplazo sigue activo.
 * Logout u otras revocaciones sin replacedByJti no aplican.
 */
export async function canRecoverConcurrentRotation(storedToken) {
  if (!storedToken?.revokedAt || !storedToken?.replacedByJti) return false;
  if (!isWithinRefreshRotationGrace(storedToken.revokedAt)) return false;
  const replacement = await findActiveReplacement(storedToken);
  return Boolean(replacement);
}
