import { describe, it, expect } from 'vitest';
import { membershipPricingService } from '#services/membership/membershipPricing.service.js';

const carPlan = {
  id: 'plan-car',
  name: 'Mensual Carro',
  durationDays: 30,
  price: 120000,
  isActive: true,
  vehicleCategoryId: 'cat-car',
};
const motoPlan = {
  id: 'plan-moto',
  name: 'Mensual Moto',
  durationDays: 30,
  price: 60000,
  isActive: true,
  vehicleCategoryId: 'cat-moto',
};
const generalPlan = {
  id: 'plan-general',
  name: 'Mensual General',
  durationDays: 30,
  price: 90000,
  isActive: true,
  vehicleCategoryId: null,
};

describe('MembershipPricingService', () => {
  const plans = [carPlan, motoPlan, generalPlan];

  it('prioriza el monto explícito por vehículo', () => {
    const resolved = membershipPricingService.resolveAmount(plans, {
      amount: 150000,
      planId: 'plan-car',
      vehicleCategoryId: 'cat-car',
    });
    expect(resolved.amount).toBe(150000);
    expect(resolved.source).toBe('explicit');
  });

  it('usa el plan seleccionado cuando no hay monto explícito', () => {
    const resolved = membershipPricingService.resolveAmount(plans, {
      planId: 'plan-moto',
      vehicleCategoryId: 'cat-car',
    });
    expect(resolved.amount).toBe(60000);
    expect(resolved.planId).toBe('plan-moto');
    expect(resolved.source).toBe('plan');
  });

  it('sugiere el plan de la categoría del vehículo', () => {
    const resolved = membershipPricingService.resolveAmount(plans, {
      vehicleCategoryId: 'cat-moto',
    });
    expect(resolved.amount).toBe(60000);
    expect(resolved.source).toBe('category');
  });

  it('usa el plan general como fallback si la categoría no tiene plan', () => {
    const resolved = membershipPricingService.resolveAmount(plans, {
      vehicleCategoryId: 'cat-bike',
    });
    expect(resolved.amount).toBe(90000);
    expect(resolved.source).toBe('general');
  });

  it('planes legacy sin vehicleCategoryId siguen resolviendo como generales', () => {
    const resolved = membershipPricingService.resolveAmount([generalPlan], {
      vehicleCategoryId: 'cat-car',
    });
    expect(resolved.amount).toBe(90000);
    expect(resolved.planId).toBe('plan-general');
  });
});
