import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  startTestDb,
  stopTestDb,
  resetBusinessData,
  api,
  registerOrganization,
  loginAs,
  authHeader,
  seedOpsBasics,
  openCash,
  ticketIdOf,
} from '../helpers/testApp.js';
import Rate from '#modules/rate/rate.model.js';
import Ticket from '#modules/ticket/ticket.model.js';
import Setting from '#modules/setting/setting.model.js';

async function setupRatedOrg({ billingMode, value, graceMinutes = 0, extra = {} }) {
  const { email, password } = await registerOrganization();
  const { token, user } = await loginAs(email, password);
  const { category, rate } = await seedOpsBasics(user.organizationId);
  await Rate.updateOne(
    { _id: rate._id },
    {
      $set: {
        billingMode,
        value,
        graceMinutes,
        ...extra,
      },
    },
  );
  await openCash(token);
  return { token, organizationId: user.organizationId, category, rate };
}

async function enterAndAge(token, categoryId, plate, elapsedMs) {
  const entry = await api()
    .post('/api/tickets/entry')
    .set(authHeader(token))
    .send({ plate, vehicleCategoryId: categoryId });
  expect(entry.status).toBe(201);
  const ticketId = ticketIdOf(entry.body.data.ticket);
  await Ticket.updateOne(
    { _id: ticketId },
    { $set: { entryAt: new Date(Date.now() - elapsedMs) } },
  );
  return ticketId;
}

describe('exit-preview — tarifa estimada sin gracia en el primer minuto', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await resetBusinessData();
  });

  it('per_minute sin gracia cobra 1 minuto aunque elapsed < 60s', async () => {
    const { token, category } = await setupRatedOrg({
      billingMode: 'per_minute',
      value: 150,
      graceMinutes: 0,
    });
    const ticketId = await enterAndAge(token, category._id, 'FEE001', 20_000);

    const preview = await api().get(`/api/tickets/${ticketId}/exit-preview`).set(authHeader(token));

    expect(preview.status).toBe(200);
    expect(preview.body.data.preview.durationMinutes).toBe(0);
    expect(preview.body.data.preview.total).toBe(150);
    expect(preview.body.data.preview.calculationBreakdown.reason).not.toBe('within_grace_period');
    expect(preview.body.data.preview.requiresPayment).toBe(true);
  });

  it('con graceMinutes > 0 en la tarifa retorna 0 durante el primer minuto', async () => {
    const { token, category } = await setupRatedOrg({
      billingMode: 'per_minute',
      value: 150,
      graceMinutes: 10,
    });
    const ticketId = await enterAndAge(token, category._id, 'FEE002', 20_000);

    const preview = await api().get(`/api/tickets/${ticketId}/exit-preview`).set(authHeader(token));

    expect(preview.status).toBe(200);
    expect(preview.body.data.preview.total).toBe(0);
    expect(preview.body.data.preview.calculationBreakdown.reason).toBe('within_grace_period');
  });

  it('con gracia operativa de la organización retorna 0 aunque la tarifa tenga gracia 0', async () => {
    const { token, organizationId, category } = await setupRatedOrg({
      billingMode: 'per_hour',
      value: 4000,
      graceMinutes: 0,
    });
    await Setting.findOneAndUpdate(
      { organizationId },
      { $set: { graceMinutes: 8, organizationId } },
      { upsert: true },
    );
    const ticketId = await enterAndAge(token, category._id, 'FEE003', 25_000);

    const preview = await api().get(`/api/tickets/${ticketId}/exit-preview`).set(authHeader(token));

    expect(preview.status).toBe(200);
    expect(preview.body.data.preview.total).toBe(0);
    expect(preview.body.data.preview.calculationBreakdown.reason).toBe('within_grace_period');
  });

  it('per_hour sin gracia cobra la primera hora en elapsed < 60s', async () => {
    const { token, category } = await setupRatedOrg({
      billingMode: 'per_hour',
      value: 4000,
      graceMinutes: 0,
    });
    const ticketId = await enterAndAge(token, category._id, 'FEE004', 10_000);

    const preview = await api().get(`/api/tickets/${ticketId}/exit-preview`).set(authHeader(token));

    expect(preview.status).toBe(200);
    expect(preview.body.data.preview.total).toBe(4000);
  });

  it('hour_fraction y daily sin gracia cobran la primera unidad', async () => {
    const fractionOrg = await setupRatedOrg({
      billingMode: 'hour_fraction',
      value: 2500,
      graceMinutes: 0,
      extra: { minFractionMinutes: 30, fractionPrice: 2500 },
    });
    const fractionTicket = await enterAndAge(
      fractionOrg.token,
      fractionOrg.category._id,
      'FEE005',
      12_000,
    );
    const fractionPreview = await api()
      .get(`/api/tickets/${fractionTicket}/exit-preview`)
      .set(authHeader(fractionOrg.token));
    expect(fractionPreview.body.data.preview.total).toBe(2500);

    await resetBusinessData();

    const dailyOrg = await setupRatedOrg({
      billingMode: 'daily',
      value: 18000,
      graceMinutes: 0,
    });
    const dailyTicket = await enterAndAge(dailyOrg.token, dailyOrg.category._id, 'FEE006', 9_000);
    const dailyPreview = await api()
      .get(`/api/tickets/${dailyTicket}/exit-preview`)
      .set(authHeader(dailyOrg.token));
    expect(dailyPreview.body.data.preview.total).toBe(18000);
  });

  it('el cobro real también aplica la primera unidad sin gracia', async () => {
    const { token, category } = await setupRatedOrg({
      billingMode: 'per_minute',
      value: 200,
      graceMinutes: 0,
    });
    const ticketId = await enterAndAge(token, category._id, 'FEE007', 18_000);

    const collect = await api()
      .post(`/api/tickets/${ticketId}/collect`)
      .set(authHeader(token))
      .send({ payments: [{ method: 'cash', amount: 200 }] });

    expect(collect.status).toBe(200);
    expect(collect.body.data.ticket.total).toBe(200);
  });
});
