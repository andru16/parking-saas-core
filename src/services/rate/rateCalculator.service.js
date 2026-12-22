/**
 * Motor de tarifas — cálculo básico al momento de la salida.
 * Usa el snapshot congelado en el Ticket (inmutabilidad histórica).
 *
 * Modalidades:
 * - per_minute / per_hour / hour_fraction / daily → con gracia
 * - fixed → monto único por estadía (la gracia NO anula el cobro)
 *
 * Sin gracia configurada (rate.graceMinutes + org.graceMinutes === 0),
 * una estadía con tiempo transcurrido cobra la primera unidad facturable
 * aunque durationMinutes haya quedado en 0 por floor de milisegundos.
 */
export class RateCalculatorService {
  /**
   * @param {object} rateSnapshot - Snapshot almacenado en el ticket
   * @param {number} durationMinutes - Minutos de permanencia (floor)
   * @param {number} [orgGraceMinutes=0] - Gracia operativa de la organización
   * @param {number|null} [elapsedMs=null] - Milisegundos transcurridos (opcional)
   */
  calculate(rateSnapshot, durationMinutes, orgGraceMinutes = 0, elapsedMs = null) {
    const mode = rateSnapshot.billingMode;
    const value = rateSnapshot.value ?? 0;
    const grace = mode === 'fixed' ? 0 : (rateSnapshot.graceMinutes ?? 0) + (orgGraceMinutes ?? 0);

    const duration = Math.max(0, Number(durationMinutes) || 0);
    const elapsed = elapsedMs == null ? duration * 60_000 : Math.max(0, Number(elapsedMs) || 0);

    let billableMinutes = Math.max(0, duration - grace);
    let chargedMinimumUnit = false;

    // Sin gracia: el primer minuto (incluso < 60s) cobra la unidad mínima.
    if (mode !== 'fixed' && billableMinutes === 0 && grace === 0 && elapsed > 0) {
      billableMinutes = 1;
      chargedMinimumUnit = true;
    }

    if (mode !== 'fixed' && billableMinutes === 0) {
      return {
        total: 0,
        breakdown: {
          durationMinutes: duration,
          graceMinutes: grace,
          billableMinutes: 0,
          billingMode: mode,
          reason: 'within_grace_period',
        },
      };
    }

    let total = 0;

    switch (mode) {
      case 'per_minute':
        total = billableMinutes * value;
        break;
      case 'per_hour':
        total = Math.ceil(billableMinutes / 60) * value;
        break;
      case 'hour_fraction': {
        const fraction = rateSnapshot.minFractionMinutes ?? 60;
        const fractions = Math.ceil(Math.max(billableMinutes, 1) / fraction);
        total = fractions * (rateSnapshot.fractionPrice ?? value);
        break;
      }
      case 'fixed':
        // Precio único por ingreso, independiente del tiempo.
        total = value;
        break;
      case 'daily':
        total = Math.ceil(Math.max(billableMinutes, 1) / (24 * 60)) * value;
        break;
      default:
        total = Math.ceil(billableMinutes / 60) * value;
    }

    if (rateSnapshot.maxDailyCharge != null && total > rateSnapshot.maxDailyCharge) {
      total = rateSnapshot.maxDailyCharge;
    }

    total = Math.round(total * 100) / 100;

    return {
      total,
      breakdown: {
        durationMinutes: duration,
        graceMinutes: grace,
        billableMinutes: mode === 'fixed' ? duration : billableMinutes,
        billingMode: mode,
        unitValue: value,
        calculatedTotal: total,
        ...(chargedMinimumUnit ? { reason: 'minimum_billable_unit' } : {}),
      },
    };
  }
}

export const rateCalculatorService = new RateCalculatorService();
