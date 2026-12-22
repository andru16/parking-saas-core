import { describe, it, expect } from 'vitest';
import { rateCalculatorService } from '#services/rate/rateCalculator.service.js';

const baseRate = {
  billingMode: 'per_minute',
  value: 100,
  graceMinutes: 0,
};

describe('RateCalculatorService — gracia y primera unidad', () => {
  it('sin gracia y durationMinutes=0 con elapsed < 60s cobra 1 minuto (per_minute)', () => {
    const result = rateCalculatorService.calculate(baseRate, 0, 0, 15_000);
    expect(result.total).toBe(100);
    expect(result.breakdown.billableMinutes).toBe(1);
    expect(result.breakdown.reason).toBe('minimum_billable_unit');
    expect(result.breakdown.reason).not.toBe('within_grace_period');
  });

  it('con gracia > 0 y elapsed < 60s sigue retornando 0 within_grace_period', () => {
    const result = rateCalculatorService.calculate({ ...baseRate, graceMinutes: 10 }, 0, 0, 15_000);
    expect(result.total).toBe(0);
    expect(result.breakdown.reason).toBe('within_grace_period');
    expect(result.breakdown.billableMinutes).toBe(0);
  });

  it('gracia operativa de la organización también mantiene el 0 dentro del periodo', () => {
    const result = rateCalculatorService.calculate(baseRate, 0, 5, 20_000);
    expect(result.total).toBe(0);
    expect(result.breakdown.graceMinutes).toBe(5);
    expect(result.breakdown.reason).toBe('within_grace_period');
  });

  it('per_hour sin gracia cobra la primera hora aunque durationMinutes sea 0', () => {
    const result = rateCalculatorService.calculate(
      { billingMode: 'per_hour', value: 3000, graceMinutes: 0 },
      0,
      0,
      8_000,
    );
    expect(result.total).toBe(3000);
    expect(result.breakdown.billableMinutes).toBe(1);
  });

  it('hour_fraction sin gracia cobra la primera fracción aunque durationMinutes sea 0', () => {
    const result = rateCalculatorService.calculate(
      {
        billingMode: 'hour_fraction',
        value: 2000,
        fractionPrice: 2000,
        minFractionMinutes: 30,
        graceMinutes: 0,
      },
      0,
      0,
      12_000,
    );
    expect(result.total).toBe(2000);
  });

  it('daily sin gracia cobra el primer día aunque durationMinutes sea 0', () => {
    const result = rateCalculatorService.calculate(
      { billingMode: 'daily', value: 15000, graceMinutes: 0 },
      0,
      0,
      5_000,
    );
    expect(result.total).toBe(15000);
  });

  it('fixed cobra el valor único aunque durationMinutes sea 0', () => {
    const result = rateCalculatorService.calculate(
      { billingMode: 'fixed', value: 5000, graceMinutes: 10 },
      0,
      10,
      1_000,
    );
    expect(result.total).toBe(5000);
  });

  it('con gracia, al superar los minutos de gracia cobra normalmente', () => {
    const result = rateCalculatorService.calculate(
      { ...baseRate, graceMinutes: 5 },
      6,
      0,
      6 * 60_000,
    );
    expect(result.total).toBe(100);
    expect(result.breakdown.billableMinutes).toBe(1);
  });

  it('elapsed = 0 y sin gracia no inventa cobro', () => {
    const result = rateCalculatorService.calculate(baseRate, 0, 0, 0);
    expect(result.total).toBe(0);
    expect(result.breakdown.reason).toBe('within_grace_period');
  });

  it('durationMinutes > 0 sin gracia no altera el cálculo habitual', () => {
    const result = rateCalculatorService.calculate(baseRate, 3, 0, 3 * 60_000);
    expect(result.total).toBe(300);
    expect(result.breakdown.billableMinutes).toBe(3);
  });
});
