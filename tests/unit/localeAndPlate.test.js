import { describe, it, expect } from 'vitest';
import {
  getLocaleForCurrency,
  formatCurrency,
  isColombianOrganization,
} from '#utils/localeFormat.js';
import {
  formatMoney,
  formatDateTime,
} from '#services/printing/templates/documentHelpers.js';
import {
  normalizePlate,
  isValidInternationalPlate,
  resolveCategoryFromPlate,
} from '#utils/colombianPlate.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('Formato multi-país (moneda, locale e impresión)', () => {
  it('mapea correctamente monedas soportadas a sus locales', () => {
    expect(getLocaleForCurrency('COP')).toBe('es-CO');
    expect(getLocaleForCurrency('USD')).toBe('en-US');
    expect(getLocaleForCurrency('MXN')).toBe('es-MX');
    expect(getLocaleForCurrency('PEN')).toBe('es-PE');
    expect(getLocaleForCurrency('CLP')).toBe('es-CL');
    expect(getLocaleForCurrency('ARS')).toBe('es-AR');
    expect(getLocaleForCurrency('EUR')).toBe('es-ES');
  });

  it('formatea dinero según moneda sin forzar COP ni es-CO', () => {
    const usd = formatMoney(19.5, 'USD');
    const cop = formatMoney(5000, 'COP');
    const eur = formatCurrency(25.5, { currency: 'EUR' });

    expect(usd).toContain('19.50');
    expect(usd).toContain('$');
    expect(cop).toContain('5.000');
    expect(eur).toContain('25,50');
    expect(eur).toContain('€');
  });

  it('formatea fecha/hora respetando zona horaria de la organización', () => {
    const iso = '2026-12-22T15:00:00.000Z';
    const bogota = formatDateTime(iso, { timezone: 'America/Bogota', currency: 'COP', timeFormat: '24h' });
    const madrid = formatDateTime(iso, { timezone: 'Europe/Madrid', currency: 'EUR', timeFormat: '24h' });

    expect(bogota).toContain('10:00');
    expect(madrid).toContain('16:00');
  });
});

describe('Placas colombianas e internacionales', () => {
  const categories = [
    { _id: 'cat-car', name: 'Carro', icon: 'car' },
    { _id: 'cat-moto', name: 'Moto', icon: 'motorcycle' },
  ];

  it('mantiene auto-detección colombiana para organizaciones de Colombia', () => {
    expect(isColombianOrganization({ country: 'Colombia', currency: 'COP' })).toBe(true);
    const car = resolveCategoryFromPlate('ABC123', categories, { country: 'Colombia', currency: 'COP' });
    const moto = resolveCategoryFromPlate('ZGT26F', categories, { country: 'CO', currency: 'COP' });

    expect(car.categoryId).toBe('cat-car');
    expect(car.autoDetected).toBe(true);
    expect(moto.categoryId).toBe('cat-moto');
    expect(moto.autoDetected).toBe(true);
  });

  it('acepta placas internacionales sin bloquear por formato colombiano', () => {
    expect(normalizePlate(' 1234-BCD ')).toBe('1234BCD');
    expect(isValidInternationalPlate('1234-BCD')).toBe(true);
    expect(isValidInternationalPlate('ABC-1234')).toBe(true);

    const mx = resolveCategoryFromPlate('ABC1234', categories, { country: 'México', currency: 'MXN' });
    expect(mx.reason).toBe('manual_selection');
    expect(mx.message).toBeNull();

    // Incluso si el parqueadero de México solo opera carros y la placa parece moto colombiana, NO bloquea
    const onlyCars = [{ _id: 'cat-car', name: 'Carro', icon: 'car' }];
    const es = resolveCategoryFromPlate('ZGT26F', onlyCars, { country: 'España', currency: 'EUR' });
    expect(es.categoryId).toBe('cat-car');
    expect(es.reason).toBe('single_category');
    expect(es.message).toBeNull();
  });

  it('orgUsers.service usa crypto.randomInt y no Math.random para contraseñas temporales', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'src/modules/users/orgUsers.service.js'),
      'utf8',
    );
    expect(src).toContain('crypto.randomInt');
    expect(src).not.toContain('Math.random()');
  });
});
