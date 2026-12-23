import { describe, it, expect } from 'vitest';
import {
  getRefreshRotationGraceMs,
  isWithinRefreshRotationGrace,
} from '#modules/auth/refreshRotation.js';
import {
  buildClearRefreshCookieOptions,
  buildRefreshCookieOptions,
  resolveCookieSameSite,
} from '#modules/auth/cookieOptions.js';
import env from '#config/env.js';

describe('refresh rotation grace helpers', () => {
  it('usa 15000 ms por defecto', () => {
    expect(getRefreshRotationGraceMs()).toBe(15_000);
    expect(env.jwt.refreshRotationGraceMs).toBe(15_000);
  });

  it('considera dentro de gracia un revokedAt reciente', () => {
    const revokedAt = new Date(Date.now() - 1_000);
    expect(isWithinRefreshRotationGrace(revokedAt)).toBe(true);
  });

  it('considera fuera de gracia un revokedAt anterior a la ventana', () => {
    const revokedAt = new Date(Date.now() - 15_001);
    expect(isWithinRefreshRotationGrace(revokedAt)).toBe(false);
  });

  it('el límite exacto de la ventana sigue en gracia', () => {
    const now = Date.now();
    const revokedAt = new Date(now - 15_000);
    expect(isWithinRefreshRotationGrace(revokedAt, now)).toBe(true);
  });
});

describe('cookie options para proxy same-origin y API directa', () => {
  it('normaliza SameSite y cae a lax si el valor es inválido', () => {
    expect(resolveCookieSameSite('None')).toBe('none');
    expect(resolveCookieSameSite('LAX')).toBe('lax');
    expect(resolveCookieSameSite('invalid')).toBe('lax');
  });

  it('refresh cookie usa HttpOnly, Path /api/auth y SameSite configurado', () => {
    const options = buildRefreshCookieOptions('/api/auth');
    expect(options.httpOnly).toBe(true);
    expect(options.path).toBe('/api/auth');
    expect(options.sameSite).toBe('lax');
    expect(options.domain).toBeUndefined();
  });

  it('cookie admin usa Path /api/admin/auth para no enviarse a rutas tenant', () => {
    const options = buildRefreshCookieOptions('/api/admin/auth');
    expect(options.path).toBe('/api/admin/auth');
    expect(options.httpOnly).toBe(true);
  });

  it('clearCookie replica httpOnly, secure, sameSite y path', () => {
    const setOptions = buildRefreshCookieOptions('/api/auth');
    const clearOptions = buildClearRefreshCookieOptions('/api/auth');
    expect(clearOptions).toEqual({
      httpOnly: setOptions.httpOnly,
      secure: setOptions.secure,
      sameSite: setOptions.sameSite,
      path: setOptions.path,
      domain: setOptions.domain,
    });
  });
});
