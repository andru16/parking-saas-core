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
  createMembership,
  ticketIdOf,
  vehicleIdOf,
} from '../helpers/testApp.js';
import VehicleCategory from '#modules/vehicleCategory/vehicleCategory.model.js';
import ParkingMembership from '#modules/parkingMembership/parkingMembership.model.js';
import MembershipPayment from '#modules/parkingMembership/membershipPayment.model.js';
import Member from '#modules/member/member.model.js';
import Vehicle from '#modules/vehicle/vehicle.model.js';
import Setting from '#modules/setting/setting.model.js';
import { parkingMembershipQueryService } from '#services/membership/parkingMembershipQuery.service.js';

function isoDaysFromNow(days) {
  return new Date(Date.now() + days * 86400000).toISOString();
}

async function setupMembershipOrg() {
  const { email, password } = await registerOrganization();
  const { token, user } = await loginAs(email, password);
  const { category } = await seedOpsBasics(user.organizationId);
  const moto = await VehicleCategory.create({
    organizationId: user.organizationId,
    name: 'Moto',
    color: '#F59E0B',
    isActive: true,
  });
  return { token, organizationId: user.organizationId, car: category, moto };
}

async function savePlans(token, carId, motoId) {
  const res = await api()
    .put('/api/settings/sections/memberships')
    .set(authHeader(token))
    .send({
      plans: [
        {
          name: 'Mensual Carro',
          durationDays: 30,
          price: 120000,
          vehicleCategoryId: String(carId),
          isActive: true,
        },
        {
          name: 'Mensual Moto',
          durationDays: 30,
          price: 60000,
          vehicleCategoryId: String(motoId),
          isActive: true,
        },
        {
          name: 'Mensual General',
          durationDays: 30,
          price: 90000,
          isActive: true,
        },
      ],
    });
  expect(res.status).toBe(200);
  return res.body.data.data.plans;
}

describe('Membresías multi-vehículo', () => {
  beforeAll(async () => {
    await startTestDb();
  });
  afterAll(async () => {
    await stopTestDb();
  });
  beforeEach(async () => {
    await resetBusinessData();
  });

  it('planes de settings aceptan vehicleCategoryId y conservan planes generales', async () => {
    const { token, car, moto } = await setupMembershipOrg();
    const plans = await savePlans(token, car._id, moto._id);

    expect(plans).toHaveLength(3);
    expect(plans.find((p) => p.name === 'Mensual Carro').vehicleCategoryId).toBe(String(car._id));
    expect(plans.find((p) => p.name === 'Mensual General').vehicleCategoryId).toBeNull();

    const pricing = await api().get('/api/parking-memberships/pricing').set(authHeader(token));
    expect(pricing.status).toBe(200);
    const carSuggestion = pricing.body.data.suggestions.find(
      (s) => s.vehicleCategoryId === String(car._id),
    );
    const motoSuggestion = pricing.body.data.suggestions.find(
      (s) => s.vehicleCategoryId === String(moto._id),
    );
    expect(carSuggestion.price).toBe(120000);
    expect(motoSuggestion.price).toBe(60000);
  });

  it('crea membresía legacy de un solo vehículo sin vehicles[]', async () => {
    const { token, car } = await setupMembershipOrg();
    const res = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Legacy', documentNumber: 'LEG-001' },
        plate: 'LEG001',
        vehicleCategoryId: car._id,
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
        amount: 80000,
        name: 'Mensualidad',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.membership).toBeTruthy();
    expect(res.body.data.membership.amount).toBe(80000);
    expect(res.body.data.membership.vehicleId.plate).toBe('LEG001');
    expect(res.body.data.memberships).toHaveLength(1);
  });

  it('crea 1, 2 y 3 vehículos con precio por categoría y total combinado', async () => {
    const { token, car, moto } = await setupMembershipOrg();
    await savePlans(token, car._id, moto._id);

    const one = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Uno', documentNumber: 'MV-001' },
        vehicles: [{ plate: 'CAR001', vehicleCategoryId: car._id }],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
      });
    expect(one.status).toBe(201);
    expect(one.body.data.memberships).toHaveLength(1);
    expect(one.body.data.totalAmount).toBe(120000);
    expect(one.body.data.memberships[0].amount).toBe(120000);

    const two = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Dos', documentNumber: 'MV-002' },
        vehicles: [
          { plate: 'CAR002', vehicleCategoryId: car._id },
          { plate: 'MOT002', vehicleCategoryId: moto._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
        recordPayment: true,
        paymentMethod: 'cash',
      });
    expect(two.status).toBe(201);
    expect(two.body.data.memberships).toHaveLength(2);
    expect(two.body.data.totalAmount).toBe(180000);
    expect(two.body.data.groupId).toBeTruthy();
    expect(two.body.data.payment.amount).toBe(180000);
    expect(two.body.data.payment.lines).toHaveLength(2);
    const amounts = two.body.data.memberships.map((m) => m.amount).sort((a, b) => a - b);
    expect(amounts).toEqual([60000, 120000]);

    const three = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Tres', documentNumber: 'MV-003' },
        vehicles: [
          { plate: 'CAR003', vehicleCategoryId: car._id, amount: 110000 },
          { plate: 'MOT003', vehicleCategoryId: moto._id, amount: 50000 },
          { plate: 'CAR033', vehicleCategoryId: car._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
      });
    expect(three.status).toBe(201);
    expect(three.body.data.memberships).toHaveLength(3);
    expect(three.body.data.totalAmount).toBe(110000 + 50000 + 120000);
    const custom = three.body.data.memberships.find((m) => m.vehicleId.plate === 'CAR003');
    expect(custom.amount).toBe(110000);
  });

  it('rechaza placas duplicadas y vehículos ya activos sin dejar escrituras parciales', async () => {
    const { token, organizationId, car } = await setupMembershipOrg();

    const dup = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Dup', documentNumber: 'DUP-001' },
        vehicles: [
          { plate: 'DUP001', vehicleCategoryId: car._id },
          { plate: 'DUP001', vehicleCategoryId: car._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
      });
    expect(dup.status).toBe(400);
    expect(await Member.countDocuments({ organizationId, documentNumber: 'DUP-001' })).toBe(0);
    expect(await ParkingMembership.countDocuments({ organizationId })).toBe(0);

    const first = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Activo', documentNumber: 'ACT-001' },
        plate: 'ACT001',
        vehicleCategoryId: car._id,
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
        amount: 70000,
      });
    expect(first.status).toBe(201);

    const conflict = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cliente Nuevo', documentNumber: 'NEW-009' },
        vehicles: [
          { plate: 'NEW001', vehicleCategoryId: car._id },
          { plate: 'ACT001', vehicleCategoryId: car._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
      });
    expect(conflict.status).toBe(409);
    expect(await Member.countDocuments({ organizationId, documentNumber: 'NEW-009' })).toBe(0);
    expect(await Vehicle.countDocuments({ organizationId, plate: 'NEW001' })).toBe(0);
    expect(await ParkingMembership.countDocuments({ organizationId })).toBe(1);
  });

  it('lista agrupada, busca antes de paginar y filtra vehículos por memberId', async () => {
    const { token, car, moto } = await setupMembershipOrg();
    await savePlans(token, car._id, moto._id);

    const created = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Busqueda Cliente', documentNumber: 'SRC-001' },
        vehicles: [
          { plate: 'SRC111', vehicleCategoryId: car._id },
          { plate: 'SRC222', vehicleCategoryId: moto._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
      });
    expect(created.status).toBe(201);
    const memberId =
      created.body.data.membership.memberId._id ?? created.body.data.membership.memberId;
    const groupId = created.body.data.groupId;

    await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Otro Cliente', documentNumber: 'SRC-002' },
        plate: 'ZZZ999',
        vehicleCategoryId: car._id,
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
        amount: 10000,
      });

    const grouped = await api()
      .get('/api/parking-memberships')
      .query({ grouped: 'true', search: 'SRC111', page: 1, limit: 1 })
      .set(authHeader(token));
    expect(grouped.status).toBe(200);
    expect(grouped.body.data.grouped).toBe(true);
    expect(grouped.body.data.items).toHaveLength(1);
    expect(grouped.body.data.items[0].vehicleCount).toBe(2);
    expect(grouped.body.data.items[0].totalAmount).toBe(180000);
    expect(grouped.body.data.pagination.total).toBe(1);

    const group = await api()
      .get(`/api/parking-memberships/groups/${groupId}`)
      .set(authHeader(token));
    expect(group.status).toBe(200);
    expect(group.body.data.vehicles).toHaveLength(2);

    const vehicles = await api().get('/api/vehicles').query({ memberId }).set(authHeader(token));
    expect(vehicles.status).toBe(200);
    const plates = vehicles.body.data.items.map((v) => v.plate).sort();
    expect(plates).toEqual(['SRC111', 'SRC222']);
  });

  it('renueva un grupo con montos por vehículo y registra pago con lines', async () => {
    const { token, car, moto } = await setupMembershipOrg();
    await savePlans(token, car._id, moto._id);

    const created = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Renueva Grupo', documentNumber: 'REN-001' },
        vehicles: [
          { plate: 'REN111', vehicleCategoryId: car._id },
          { plate: 'REN222', vehicleCategoryId: moto._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(10),
      });
    const groupId = created.body.data.groupId;
    const memberships = created.body.data.memberships;
    const previousEnd = new Date(memberships[0].endDate).getTime();

    const renewed = await api()
      .post(`/api/parking-memberships/groups/${groupId}/renew`)
      .set(authHeader(token))
      .send({
        days: 30,
        amounts: memberships.map((m) => ({
          parkingMembershipId: m._id,
          amount: m.vehicleId.plate === 'REN111' ? 130000 : 55000,
        })),
        recordPayment: true,
        method: 'transfer',
      });

    expect(renewed.status).toBe(200);
    expect(renewed.body.data.totalAmount).toBe(185000);
    expect(renewed.body.data.payment.amount).toBe(185000);
    expect(renewed.body.data.payment.lines).toHaveLength(2);
    expect(new Date(renewed.body.data.memberships[0].endDate).getTime()).toBeGreaterThan(
      previousEnd,
    );

    const payments = await api()
      .get('/api/parking-memberships/payments')
      .query({ groupId })
      .set(authHeader(token));
    expect(payments.status).toBe(200);
    expect(payments.body.data.items.length).toBeGreaterThanOrEqual(1);
  });

  it('cubre entrada/salida por vehículo con findActiveForVehicle y membresías legacy', async () => {
    const { token, organizationId, car, moto } = await setupMembershipOrg();
    await savePlans(token, car._id, moto._id);
    await openCash(token);

    const created = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Cubre Flujo', documentNumber: 'COV-001' },
        vehicles: [
          { plate: 'COV111', vehicleCategoryId: car._id },
          { plate: 'COV222', vehicleCategoryId: moto._id },
        ],
        startDate: new Date(Date.now() - 60_000).toISOString(),
        endDate: isoDaysFromNow(30),
      });
    expect(created.status).toBe(201);

    const carMembership = created.body.data.memberships.find((m) => m.vehicleId.plate === 'COV111');
    const motoMembership = created.body.data.memberships.find(
      (m) => m.vehicleId.plate === 'COV222',
    );

    const activeCar = await parkingMembershipQueryService.findActiveForVehicle(
      organizationId,
      carMembership.vehicleId._id ?? carMembership.vehicleId,
    );
    const activeMoto = await parkingMembershipQueryService.findActiveForVehicle(
      organizationId,
      motoMembership.vehicleId._id ?? motoMembership.vehicleId,
    );
    expect(String(activeCar._id)).toBe(String(carMembership._id));
    expect(String(activeMoto._id)).toBe(String(motoMembership._id));

    const entry = await api()
      .post('/api/tickets/entry')
      .set(authHeader(token))
      .send({ plate: 'COV111', vehicleCategoryId: car._id });
    expect(entry.status).toBe(201);
    const ticketId = ticketIdOf(entry.body.data.ticket);

    const preview = await api().get(`/api/tickets/${ticketId}/exit-preview`).set(authHeader(token));
    expect(preview.body.data.preview.coveredByMembership).toBe(true);
    expect(preview.body.data.preview.total).toBe(0);

    const collect = await api()
      .post(`/api/tickets/${ticketId}/collect`)
      .set(authHeader(token))
      .send({ payments: [] });
    expect(collect.status).toBe(200);

    const legacyVehicleEntry = await api()
      .post('/api/tickets/entry')
      .set(authHeader(token))
      .send({ plate: 'LEGACY1', vehicleCategoryId: car._id });
    const legacyVehicleId = vehicleIdOf(legacyVehicleEntry.body.data.ticket);
    await createMembership({ organizationId, vehicleId: legacyVehicleId });
    const legacyActive = await parkingMembershipQueryService.findActiveForVehicle(
      organizationId,
      legacyVehicleId,
    );
    expect(legacyActive).toBeTruthy();
    expect(legacyActive.groupId ?? null).toBeNull();

    const stored = await ParkingMembership.find({
      organizationId,
      groupId: created.body.data.groupId,
    });
    expect(stored).toHaveLength(2);
    expect(stored.every((m) => m.vehicleId)).toBe(true);
  });

  it('permite registrar un pago con groupId y lines, e imprime el grupo', async () => {
    const { token, car, moto } = await setupMembershipOrg();
    await savePlans(token, car._id, moto._id);

    const created = await api()
      .post('/api/parking-memberships')
      .set(authHeader(token))
      .send({
        member: { name: 'Pago Grupo', documentNumber: 'PAY-001' },
        vehicles: [
          { plate: 'PAY111', vehicleCategoryId: car._id },
          { plate: 'PAY222', vehicleCategoryId: moto._id },
        ],
        startDate: new Date().toISOString(),
        endDate: isoDaysFromNow(30),
      });

    const memberId =
      created.body.data.membership.memberId._id ?? created.body.data.membership.memberId;
    const payment = await api()
      .post('/api/parking-memberships/payments')
      .set(authHeader(token))
      .send({
        memberId,
        groupId: created.body.data.groupId,
        amount: 180000,
        method: 'cash',
        kind: 'other',
        lines: created.body.data.memberships.map((m) => ({
          parkingMembershipId: m._id,
          vehicleId: m.vehicleId._id ?? m.vehicleId,
          amount: m.amount,
          plate: m.vehicleId.plate,
        })),
      });
    expect(payment.status).toBe(201);
    expect(payment.body.data.payment.lines).toHaveLength(2);

    const storedPayment = await MembershipPayment.findById(payment.body.data.payment._id).lean();
    expect(String(storedPayment.groupId)).toBe(String(created.body.data.groupId));

    const printed = await api()
      .get(`/api/printing/memberships/${created.body.data.membership._id}/document`)
      .query({ type: 'membership_new', format: 'text', scope: 'group' })
      .set(authHeader(token));
    expect(printed.status).toBe(200);
    const payload = JSON.stringify(printed.body.data);
    expect(payload).toContain('PAY111');
    expect(payload).toContain('PAY222');
  });

  it('planes legacy sin vehicleCategoryId siguen funcionando como fallback general', async () => {
    const { token, organizationId, car } = await setupMembershipOrg();
    await Setting.findOneAndUpdate(
      { organizationId },
      {
        $set: {
          organizationId,
          membershipConfig: {
            plans: [{ name: 'Plan Viejo', durationDays: 30, price: 75000, isActive: true }],
          },
        },
      },
      { upsert: true },
    );

    const pricing = await api()
      .get('/api/parking-memberships/pricing')
      .query({ vehicleCategoryId: String(car._id) })
      .set(authHeader(token));
    expect(pricing.status).toBe(200);
    expect(pricing.body.data.suggestions[0].price).toBe(75000);
    expect(pricing.body.data.suggestions[0].source).toBe('general');
  });
});
