import Setting from '#modules/setting/setting.model.js';
import VehicleCategory from '#modules/vehicleCategory/vehicleCategory.model.js';
import { ApiError } from '#utils/ApiError.js';

function idOf(value) {
  if (!value) return null;
  return String(value._id ?? value);
}

function normalizePlan(plan) {
  return {
    id: idOf(plan._id ?? plan.id),
    name: plan.name,
    durationDays: plan.durationDays,
    price: Number(plan.price) || 0,
    benefits: plan.benefits ?? [],
    reminderDaysBefore: plan.reminderDaysBefore ?? 3,
    isActive: plan.isActive !== false,
    vehicleCategoryId: plan.vehicleCategoryId ? idOf(plan.vehicleCategoryId) : null,
  };
}

/**
 * Resuelve precio mensual sugerido por plan / categoría.
 * Planes sin vehicleCategoryId siguen siendo fallback general.
 */
export class MembershipPricingService {
  async getPlans(organizationId) {
    const setting = await Setting.findOne({ organizationId }).select('membershipConfig').lean();
    return (setting?.membershipConfig?.plans ?? []).map(normalizePlan);
  }

  findPlan(plans, planId) {
    if (!planId) return null;
    return plans.find((p) => p.id === String(planId)) ?? null;
  }

  /**
   * @returns {{ amount: number, planId: string|null, plan: object|null, source: string }}
   */
  resolveAmount(plans, { amount, planId, vehicleCategoryId, fallbackAmount } = {}) {
    if (amount !== undefined && amount !== null && amount !== '') {
      const parsed = Number(amount);
      if (Number.isNaN(parsed) || parsed < 0) {
        throw new ApiError(400, 'El monto del vehículo no puede ser negativo');
      }
      const plan = planId ? this.findPlan(plans, planId) : null;
      if (planId && !plan) {
        throw new ApiError(400, 'Plan de membresía no encontrado');
      }
      return {
        amount: parsed,
        planId: plan?.id ?? (planId ? String(planId) : null),
        plan,
        source: 'explicit',
      };
    }

    if (planId) {
      const plan = this.findPlan(plans, planId);
      if (!plan || plan.isActive === false) {
        throw new ApiError(400, 'Plan de membresía no encontrado');
      }
      return { amount: plan.price, planId: plan.id, plan, source: 'plan' };
    }

    const active = plans.filter((p) => p.isActive !== false);

    if (vehicleCategoryId) {
      const categoryPlan = active.find(
        (p) => p.vehicleCategoryId && p.vehicleCategoryId === String(vehicleCategoryId),
      );
      if (categoryPlan) {
        return {
          amount: categoryPlan.price,
          planId: categoryPlan.id,
          plan: categoryPlan,
          source: 'category',
        };
      }
    }

    const generalPlan = active.find((p) => !p.vehicleCategoryId);
    if (generalPlan) {
      return {
        amount: generalPlan.price,
        planId: generalPlan.id,
        plan: generalPlan,
        source: 'general',
      };
    }

    return {
      amount: Number(fallbackAmount) || 0,
      planId: null,
      plan: null,
      source: 'fallback',
    };
  }

  async preview(organizationId, { vehicleCategoryId, planId } = {}) {
    const [plans, categories] = await Promise.all([
      this.getPlans(organizationId),
      VehicleCategory.find({
        organizationId,
        isDeleted: false,
        isActive: true,
      })
        .sort({ displayOrder: 1, name: 1 })
        .select('name color icon')
        .lean(),
    ]);

    const activePlans = plans.filter((p) => p.isActive !== false);

    if (planId) {
      const plan = this.findPlan(plans, planId);
      if (!plan) throw new ApiError(404, 'Plan de membresía no encontrado');
    }

    const categoryFilter = vehicleCategoryId ? String(vehicleCategoryId) : null;
    const visibleCategories = categoryFilter
      ? categories.filter((c) => String(c._id) === categoryFilter)
      : categories;

    if (categoryFilter && visibleCategories.length === 0) {
      throw new ApiError(404, 'Categoría de vehículo no encontrada');
    }

    const suggestions = visibleCategories.map((category) => {
      const resolved = this.resolveAmount(plans, {
        planId: planId || undefined,
        vehicleCategoryId: category._id,
      });
      return {
        vehicleCategoryId: String(category._id),
        vehicleCategoryName: category.name,
        color: category.color ?? null,
        icon: category.icon ?? null,
        planId: resolved.planId,
        planName: resolved.plan?.name ?? null,
        durationDays: resolved.plan?.durationDays ?? null,
        price: resolved.amount,
        source: resolved.source,
      };
    });

    return {
      plans: activePlans,
      suggestions,
    };
  }
}

export const membershipPricingService = new MembershipPricingService();
