import { describe, it, expect } from 'vitest';
import { isAllowedOrigin, getAllowedOrigins } from '#config/cors.js';

describe('CORS estricto (producción y desarrollo)', () => {
  it('rechaza cualquier *.vercel.app arbitrario en producción (ej. foo.vercel.app)', () => {
    const opts = {
      frontendUrl: 'https://parking-saas-client.vercel.app',
      extraOrigins: [],
      isProduction: true,
    };
    expect(isAllowedOrigin('https://foo.vercel.app', opts)).toBe(false);
    expect(isAllowedOrigin('https://parking-saas-client-evil.vercel.app', opts)).toBe(false);
    expect(isAllowedOrigin('https://attacker.com', opts)).toBe(false);
  });

  it('acepta https://parking-saas-client.vercel.app en producción', () => {
    const opts = {
      frontendUrl: '',
      extraOrigins: [],
      isProduction: true,
    };
    expect(isAllowedOrigin('https://parking-saas-client.vercel.app', opts)).toBe(true);
    expect(isAllowedOrigin('https://parking-saas-client.vercel.app/', opts)).toBe(true);
  });

  it('acepta FRONTEND_URL y CORS_ORIGINS explícitos en producción', () => {
    const opts = {
      frontendUrl: 'https://app.miparqueadero.com',
      extraOrigins: ['https://admin.miparqueadero.com', 'https://ventas.miparqueadero.com'],
      isProduction: true,
    };
    expect(isAllowedOrigin('https://app.miparqueadero.com', opts)).toBe(true);
    expect(isAllowedOrigin('https://admin.miparqueadero.com', opts)).toBe(true);
    expect(isAllowedOrigin('https://ventas.miparqueadero.com', opts)).toBe(true);
    expect(isAllowedOrigin('https://otro.miparqueadero.com', opts)).toBe(false);
  });

  it('rechaza localhost en producción pero lo acepta en desarrollo', () => {
    const prodOpts = {
      frontendUrl: 'https://parking-saas-client.vercel.app',
      extraOrigins: [],
      isProduction: true,
    };
    const devOpts = { ...prodOpts, isProduction: false };

    expect(isAllowedOrigin('http://localhost:5173', prodOpts)).toBe(false);
    expect(isAllowedOrigin('http://127.0.0.1:3000', prodOpts)).toBe(false);
    expect(getAllowedOrigins(prodOpts).has('http://localhost:5173')).toBe(false);

    expect(isAllowedOrigin('http://localhost:5173', devOpts)).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:4173', devOpts)).toBe(true);
  });
});
