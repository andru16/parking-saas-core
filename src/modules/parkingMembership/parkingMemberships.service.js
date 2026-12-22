import mongoose from 'mongoose';
import ParkingMembership from '#modules/parkingMembership/parkingMembership.model.js';
import MembershipPayment from '#modules/parkingMembership/membershipPayment.model.js';
import Member from '#modules/member/member.model.js';
import Vehicle from '#modules/vehicle/vehicle.model.js';
import { ApiError } from '#utils/ApiError.js';
import { auditService } from '#services/audit/audit.service.js';
import { vehicleService } from '#services/vehicle/vehicle.service.js';
import { membersService } from '#modules/member/members.service.js';
import { membershipPricingService } from '#services/membership/membershipPricing.service.js';
import {
  MEMBERSHIP_AUDIT,
  MEMBERSHIP_EXPIRING_DAYS,
  MEMBERSHIP_STATUSES,
  resolveMembershipDisplayStatus,
} from './constants.js';

const POPULATE = [
  { path: 'memberId', select: 'name documentNumber phone email status' },
  {
    path: 'vehicleId',
    select: 'plate vehicleCategoryId status',
    populate: { path: 'vehicleCategoryId', select: 'name color' },
  },
];

function toObjectId(value) {
  if (!value) return null;
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (mongoose.Types.ObjectId.isValid(value)) return new mongoose.Types.ObjectId(value);
  return null;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function paymentMethodOf(payload) {
  return payload.paymentMethod || payload.method || 'cash';
}

export class ParkingMembershipsService {
  #format(doc) {
    const plain = doc.toObject?.() ?? doc;
    return {
      ...plain,
      displayStatus: resolveMembershipDisplayStatus(plain),
    };
  }

  #statusMatch(status) {
    const match = {};
    const now = new Date();

    if (status === 'expiring') {
      match.status = MEMBERSHIP_STATUSES.ACTIVE;
      match.endDate = {
        $gte: now,
        $lte: new Date(now.getTime() + MEMBERSHIP_EXPIRING_DAYS * 86400000),
      };
    } else if (status === 'expired') {
      match.$or = [
        { status: MEMBERSHIP_STATUSES.EXPIRED },
        { status: MEMBERSHIP_STATUSES.ACTIVE, endDate: { $lt: now } },
      ];
    } else if (status) {
      match.status = status;
    }

    return match;
  }

  async #searchMembershipIds(organizationId, { status, search, memberId } = {}) {
    const orgOid = toObjectId(organizationId);
    const match = { organizationId: orgOid, ...this.#statusMatch(status) };
    if (memberId) match.memberId = toObjectId(memberId);

    const pipeline = [{ $match: match }];

    if (search?.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      pipeline.push(
        {
          $lookup: {
            from: 'vehicles',
            localField: 'vehicleId',
            foreignField: '_id',
            as: 'vehicleDoc',
          },
        },
        {
          $lookup: {
            from: 'members',
            localField: 'memberId',
            foreignField: '_id',
            as: 'memberDoc',
          },
        },
        {
          $match: {
            $or: [
              { name: regex },
              { membershipType: regex },
              { 'vehicleDoc.plate': regex },
              { 'memberDoc.name': regex },
              { 'memberDoc.documentNumber': regex },
            ],
          },
        },
      );
    }

    pipeline.push({ $project: { _id: 1, groupId: 1, memberId: 1, endDate: 1 } });
    return ParkingMembership.aggregate(pipeline);
  }

  async list(organizationId, { status, search, page = 1, limit = 20, memberId, grouped } = {}) {
    const take = Math.min(100, Math.max(1, Number(limit) || 20));
    const currentPage = Math.max(1, Number(page) || 1);
    const skip = (currentPage - 1) * take;
    const groupedView = grouped === true || grouped === 'true' || grouped === '1';

    const matched = await this.#searchMembershipIds(organizationId, { status, search, memberId });

    if (groupedView) {
      const groupOrder = [];
      const seen = new Set();
      for (const row of matched) {
        const key = String(row.groupId ?? row._id);
        if (!seen.has(key)) {
          seen.add(key);
          groupOrder.push({
            key,
            endDate: row.endDate,
            groupId: row.groupId,
            membershipId: row._id,
          });
        }
      }

      const groups = new Map();
      for (const entry of groupOrder) {
        const siblings = entry.groupId
          ? await ParkingMembership.find({
              organizationId,
              groupId: entry.groupId,
            })
              .select('_id endDate')
              .lean()
          : [{ _id: entry.membershipId, endDate: entry.endDate }];
        groups.set(entry.key, siblings);
      }

      const groupEntries = [...groups.entries()].sort((a, b) => {
        const aEnd = Math.min(...a[1].map((m) => new Date(m.endDate).getTime()));
        const bEnd = Math.min(...b[1].map((m) => new Date(m.endDate).getTime()));
        return aEnd - bEnd;
      });

      const total = groupEntries.length;
      const pageKeys = groupEntries.slice(skip, skip + take);
      const pageIds = pageKeys.flatMap(([, rows]) => rows.map((r) => r._id));

      const docs = await ParkingMembership.find({ _id: { $in: pageIds } })
        .populate(POPULATE)
        .lean();
      const byId = new Map(docs.map((d) => [String(d._id), this.#format(d)]));

      const items = pageKeys.map(([groupKey, rows]) => {
        const memberships = rows.map((r) => byId.get(String(r._id))).filter(Boolean);
        return this.#formatGroup(groupKey, memberships);
      });

      return {
        items,
        grouped: true,
        pagination: {
          page: currentPage,
          limit: take,
          total,
          totalPages: Math.ceil(total / take) || 1,
        },
      };
    }

    const total = matched.length;
    const pageIds = matched
      .slice()
      .sort((a, b) => new Date(a.endDate) - new Date(b.endDate))
      .slice(skip, skip + take)
      .map((r) => r._id);

    const docs = await ParkingMembership.find({ _id: { $in: pageIds } })
      .populate(POPULATE)
      .lean();
    const byId = new Map(docs.map((d) => [String(d._id), this.#format(d)]));
    const items = pageIds.map((id) => byId.get(String(id))).filter(Boolean);

    return {
      items,
      grouped: false,
      pagination: {
        page: currentPage,
        limit: take,
        total,
        totalPages: Math.ceil(total / take) || 1,
      },
    };
  }

  #formatGroup(groupKey, memberships) {
    const first = memberships[0] ?? {};
    const vehicles = memberships.map((m) => ({
      parkingMembershipId: m._id,
      vehicleId: m.vehicleId?._id ?? m.vehicleId,
      plate: m.vehicleId?.plate ?? null,
      vehicleCategoryId:
        m.vehicleId?.vehicleCategoryId?._id ?? m.vehicleId?.vehicleCategoryId ?? null,
      vehicleCategoryName: m.vehicleId?.vehicleCategoryId?.name ?? null,
      amount: Number(m.amount) || 0,
      planId: m.planId ?? null,
      status: m.status,
      displayStatus: m.displayStatus,
      startDate: m.startDate,
      endDate: m.endDate,
    }));
    const totalAmount = vehicles.reduce((sum, v) => sum + (Number(v.amount) || 0), 0);

    return {
      groupId: first.groupId ?? groupKey,
      memberId: first.memberId?._id ?? first.memberId ?? null,
      member: first.memberId && typeof first.memberId === 'object' ? first.memberId : null,
      name: first.name ?? null,
      membershipType: first.membershipType ?? null,
      startDate: first.startDate ?? null,
      endDate: first.endDate ?? null,
      status: first.status ?? null,
      displayStatus: first.displayStatus ?? null,
      autoRenew: Boolean(first.autoRenew),
      vehicles,
      memberships,
      totalAmount,
      vehicleCount: vehicles.length,
    };
  }

  async getById(organizationId, id) {
    const doc = await ParkingMembership.findOne({ _id: id, organizationId })
      .populate(POPULATE)
      .lean();
    if (!doc) throw new ApiError(404, 'Membresía no encontrada');

    const paymentMatch = {
      organizationId,
      $or: [{ parkingMembershipId: id }],
    };
    if (doc.groupId) paymentMatch.$or.push({ groupId: doc.groupId });

    const payments = await MembershipPayment.find(paymentMatch)
      .populate('receivedByUserId', 'firstName lastName')
      .sort({ paidAt: -1 })
      .lean();

    let group = null;
    if (doc.groupId) {
      group = await this.getGroup(organizationId, doc.groupId);
    }

    return { membership: this.#format(doc), payments, group };
  }

  async getGroup(organizationId, groupId) {
    const memberships = await ParkingMembership.find({ organizationId, groupId })
      .populate(POPULATE)
      .sort({ createdAt: 1 })
      .lean();

    if (memberships.length === 0) {
      throw new ApiError(404, 'Grupo de membresías no encontrado');
    }

    const formatted = memberships.map((m) => this.#format(m));
    const payments = await MembershipPayment.find({ organizationId, groupId })
      .populate('receivedByUserId', 'firstName lastName')
      .sort({ paidAt: -1 })
      .lean();

    return {
      ...this.#formatGroup(String(groupId), formatted),
      payments,
    };
  }

  async previewPricing(organizationId, query = {}) {
    return membershipPricingService.preview(organizationId, query);
  }

  #normalizeVehicleInputs(payload) {
    if (Array.isArray(payload.vehicles) && payload.vehicles.length > 0) {
      return payload.vehicles.map((item) => ({
        vehicleId: item.vehicleId || null,
        plate: item.plate || null,
        vehicleCategoryId: item.vehicleCategoryId || payload.vehicleCategoryId || null,
        planId: item.planId || payload.planId || null,
        amount: item.amount,
      }));
    }

    return [
      {
        vehicleId: payload.vehicleId || null,
        plate: payload.plate || null,
        vehicleCategoryId: payload.vehicleCategoryId || null,
        planId: payload.planId || null,
        amount: payload.amount,
      },
    ];
  }

  #assertNoDuplicateVehicles(items) {
    const plates = new Set();
    const ids = new Set();

    for (const item of items) {
      if (item.vehicleId) {
        const key = String(item.vehicleId);
        if (ids.has(key)) {
          throw new ApiError(400, 'Hay vehículos duplicados en la solicitud');
        }
        ids.add(key);
      }
      if (item.plate) {
        const plate = vehicleService.normalizePlate(item.plate);
        if (plates.has(plate)) {
          throw new ApiError(400, 'Hay placas duplicadas en la solicitud');
        }
        plates.add(plate);
      }
      if (!item.vehicleId && !item.plate) {
        throw new ApiError(400, 'Debe indicar o registrar un vehículo (placa)');
      }
    }
  }

  async #resolveMember(organizationId, userId, payload, auditContext, rollback) {
    let memberId = payload.memberId;

    if (!memberId && payload.member?.name) {
      const createdMember = await membersService.create(
        organizationId,
        userId,
        {
          name: payload.member.name,
          memberType: payload.member.memberType || 'person',
          documentType: payload.member.documentType || 'CC',
          documentNumber: payload.member.documentNumber,
          email: payload.member.email,
          phone: payload.member.phone,
          address: payload.member.address,
          notes: payload.member.notes,
          status: 'active',
        },
        auditContext,
      );
      memberId = createdMember._id;
      rollback.createdMemberId = createdMember._id;
    }

    if (!memberId) throw new ApiError(400, 'Debe indicar o crear un cliente');

    const member = await Member.findOne({ _id: memberId, organizationId }).lean();
    if (!member) throw new ApiError(404, 'Cliente no encontrado');

    return member;
  }

  async #resolveVehicleForMembership(organizationId, memberId, item, rollback) {
    let vehicle = null;

    if (item.vehicleId) {
      vehicle = await Vehicle.findOne({ _id: item.vehicleId, organizationId });
      if (!vehicle) throw new ApiError(404, 'Vehículo no encontrado');
    } else if (item.plate) {
      const existing = await Vehicle.findOne({
        organizationId,
        plate: vehicleService.normalizePlate(item.plate),
      });

      if (existing) {
        vehicle = existing;
      } else {
        if (!item.vehicleCategoryId) {
          throw new ApiError(400, 'Seleccione la categoría del vehículo');
        }
        const created = await vehicleService.findOrCreateForMember(organizationId, {
          plate: item.plate,
          vehicleCategoryId: item.vehicleCategoryId,
          memberId,
        });
        rollback.createdVehicleIds.push(created._id);
        vehicle = await Vehicle.findById(created._id);
      }
    }

    if (!vehicle) throw new ApiError(400, 'Debe indicar o registrar un vehículo (placa)');

    if (String(vehicle.memberId ?? '') !== String(memberId)) {
      rollback.vehicleMemberRestores.push({
        vehicleId: vehicle._id,
        previousMemberId: vehicle.memberId ?? null,
      });
      vehicle.memberId = memberId;
      await vehicle.save();
    }

    return vehicle;
  }

  async #assertNoActiveMembership(organizationId, vehicleId) {
    const active = await ParkingMembership.findOne({
      organizationId,
      vehicleId,
      status: MEMBERSHIP_STATUSES.ACTIVE,
    }).lean();
    if (active) {
      throw new ApiError(409, 'El vehículo ya tiene una mensualidad activa');
    }
  }

  async #rollbackCreate(rollback) {
    if (rollback.paymentIds.length > 0) {
      await MembershipPayment.deleteMany({ _id: { $in: rollback.paymentIds } });
    }
    if (rollback.membershipIds.length > 0) {
      await ParkingMembership.deleteMany({ _id: { $in: rollback.membershipIds } });
    }
    for (const restore of rollback.vehicleMemberRestores) {
      await Vehicle.updateOne(
        { _id: restore.vehicleId },
        { $set: { memberId: restore.previousMemberId } },
      );
    }
    if (rollback.createdVehicleIds.length > 0) {
      await Vehicle.deleteMany({ _id: { $in: rollback.createdVehicleIds } });
    }
    if (rollback.createdMemberId) {
      await Member.deleteOne({ _id: rollback.createdMemberId });
    }
  }

  async create(organizationId, userId, payload, auditContext = {}) {
    const rollback = {
      createdMemberId: null,
      createdVehicleIds: [],
      vehicleMemberRestores: [],
      membershipIds: [],
      paymentIds: [],
    };

    try {
      return await this.#createInternal(organizationId, userId, payload, auditContext, rollback);
    } catch (error) {
      try {
        await this.#rollbackCreate(rollback);
      } catch {
        // Conserva el error original de validación/negocio.
      }
      throw error;
    }
  }

  async #createInternal(organizationId, userId, payload, auditContext, rollback) {
    const startDate = new Date(payload.startDate);
    const endDate = new Date(payload.endDate);
    if (endDate <= startDate) {
      throw new ApiError(400, 'La fecha de vencimiento debe ser posterior al inicio');
    }

    const vehicleInputs = this.#normalizeVehicleInputs(payload);
    this.#assertNoDuplicateVehicles(vehicleInputs);

    const member = await this.#resolveMember(
      organizationId,
      userId,
      payload,
      auditContext,
      rollback,
    );

    const plans = await membershipPricingService.getPlans(organizationId);
    const resolvedVehicles = [];

    for (const item of vehicleInputs) {
      const vehicle = await this.#resolveVehicleForMembership(
        organizationId,
        member._id,
        item,
        rollback,
      );
      await this.#assertNoActiveMembership(organizationId, vehicle._id);

      const categoryId = vehicle.vehicleCategoryId?._id ?? vehicle.vehicleCategoryId;
      const isMultiPayload = Array.isArray(payload.vehicles) && payload.vehicles.length > 0;
      const priced = isMultiPayload
        ? membershipPricingService.resolveAmount(plans, {
            amount: item.amount,
            planId: item.planId,
            vehicleCategoryId: categoryId,
            fallbackAmount: payload.amount,
          })
        : payload.amount !== undefined || payload.planId
          ? membershipPricingService.resolveAmount(plans, {
              amount: payload.amount,
              planId: payload.planId,
              vehicleCategoryId: categoryId,
              fallbackAmount: 0,
            })
          : {
              amount: 0,
              planId: null,
              plan: null,
              source: 'legacy',
            };

      resolvedVehicles.push({ vehicle, priced, input: item });
    }

    const uniqueVehicleIds = new Set(resolvedVehicles.map((r) => String(r.vehicle._id)));
    if (uniqueVehicleIds.size !== resolvedVehicles.length) {
      throw new ApiError(400, 'Hay vehículos duplicados en la solicitud');
    }

    const groupId = new mongoose.Types.ObjectId();
    const membershipName =
      payload.name || payload.membershipType || payload.planType || 'Mensualidad';
    const membershipType =
      payload.membershipType || payload.planType || payload.name || 'Mensualidad';

    const createdMemberships = [];
    for (const resolved of resolvedVehicles) {
      const membership = await ParkingMembership.create({
        organizationId,
        memberId: member._id,
        vehicleId: resolved.vehicle._id,
        groupId,
        planId: resolved.priced.planId || null,
        membershipType: resolved.priced.plan?.name || membershipType,
        name: resolved.priced.plan?.name || membershipName,
        startDate,
        endDate,
        amount: resolved.priced.amount,
        autoRenew: Boolean(payload.autoRenew),
        notes: payload.notes?.trim() || undefined,
        status: MEMBERSHIP_STATUSES.ACTIVE,
      });
      rollback.membershipIds.push(membership._id);
      createdMemberships.push(membership);
    }

    const totalAmount = createdMemberships.reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
    let payment = null;

    if (payload.recordPayment && totalAmount > 0) {
      const lines = createdMemberships.map((m, index) => ({
        parkingMembershipId: m._id,
        vehicleId: m.vehicleId,
        amount: Number(m.amount) || 0,
        plate: resolvedVehicles[index].vehicle.plate ?? null,
      }));

      payment = await MembershipPayment.create({
        organizationId,
        memberId: member._id,
        vehicleId: createdMemberships.length === 1 ? createdMemberships[0].vehicleId : null,
        parkingMembershipId: createdMemberships.length === 1 ? createdMemberships[0]._id : null,
        groupId,
        lines,
        amount: totalAmount,
        method: paymentMethodOf(payload),
        receivedByUserId: userId,
        paidAt: new Date(),
        notes: payload.notes?.trim() || null,
        kind: 'new',
      });
      rollback.paymentIds.push(payment._id);
    }

    const isMulti = createdMemberships.length > 1 || Array.isArray(payload.vehicles);

    await auditService.log({
      userId,
      organizationId,
      module: 'memberships',
      action: isMulti ? MEMBERSHIP_AUDIT.GROUP_CREATED : MEMBERSHIP_AUDIT.CREATED,
      description: isMulti
        ? `Mensualidad multi-vehículo creada (${createdMemberships.length} vehículos)`
        : `Mensualidad creada: ${createdMemberships[0].name}`,
      entityType: 'parking_membership',
      entityId: createdMemberships[0]._id,
      ip: auditContext.ip,
      userAgent: auditContext.userAgent,
      metadata: { groupId, vehicleCount: createdMemberships.length, totalAmount },
    });

    const detail = await this.getById(organizationId, createdMemberships[0]._id);
    const group = await this.getGroup(organizationId, groupId);

    return {
      ...detail,
      groupId,
      memberships: group.memberships,
      vehicles: group.vehicles,
      totalAmount,
      payment: payment ? payment.toObject() : null,
      group,
    };
  }

  async update(organizationId, userId, id, payload, auditContext = {}) {
    const membership = await ParkingMembership.findOne({ _id: id, organizationId });
    if (!membership) throw new ApiError(404, 'Membresía no encontrada');

    const fields = ['name', 'membershipType', 'notes', 'amount', 'autoRenew'];
    for (const f of fields) {
      if (payload[f] !== undefined) membership[f] = payload[f];
    }
    if (payload.startDate) membership.startDate = new Date(payload.startDate);
    if (payload.endDate) membership.endDate = new Date(payload.endDate);
    if (payload.planId !== undefined) membership.planId = payload.planId || null;

    await membership.save();

    await auditService.log({
      userId,
      organizationId,
      module: 'memberships',
      action: MEMBERSHIP_AUDIT.UPDATED,
      description: `Membresía actualizada: ${membership.name}`,
      entityType: 'parking_membership',
      entityId: membership._id,
      ip: auditContext.ip,
      userAgent: auditContext.userAgent,
    });

    return this.getById(organizationId, id);
  }

  async changeStatus(organizationId, userId, id, status, auditContext = {}) {
    if (!Object.values(MEMBERSHIP_STATUSES).includes(status)) {
      throw new ApiError(400, 'Estado inválido');
    }
    const membership = await ParkingMembership.findOne({ _id: id, organizationId });
    if (!membership) throw new ApiError(404, 'Membresía no encontrada');

    const prev = membership.status;
    membership.status = status;
    await membership.save();

    await auditService.log({
      userId,
      organizationId,
      module: 'memberships',
      action: MEMBERSHIP_AUDIT.STATUS_CHANGED,
      description: `Membresía ${prev} → ${status}`,
      entityType: 'parking_membership',
      entityId: membership._id,
      ip: auditContext.ip,
      userAgent: auditContext.userAgent,
      metadata: { from: prev, to: status },
    });

    return this.getById(organizationId, id);
  }

  #amountForMembership(membership, payload) {
    if (Array.isArray(payload.amounts)) {
      const line = payload.amounts.find(
        (item) => String(item.parkingMembershipId) === String(membership._id),
      );
      if (line && line.amount !== undefined) return Number(line.amount);
    }
    if (payload.amount !== undefined) return Number(payload.amount);
    return Number(membership.amount) || 0;
  }

  async #renewMemberships(organizationId, userId, memberships, payload, auditContext, { group }) {
    const days = Number(payload.days) || 30;
    const renewed = [];

    for (const membership of memberships) {
      const base = membership.endDate > new Date() ? new Date(membership.endDate) : new Date();
      membership.startDate =
        membership.status === MEMBERSHIP_STATUSES.ACTIVE ? membership.startDate : new Date();
      membership.endDate = new Date(base.getTime() + days * 86400000);
      membership.status = MEMBERSHIP_STATUSES.ACTIVE;
      membership.amount = this.#amountForMembership(membership, payload);
      await membership.save();
      renewed.push(membership);
    }

    const lines = [];
    for (const membership of renewed) {
      const vehicle = await Vehicle.findById(membership.vehicleId).select('plate').lean();
      lines.push({
        parkingMembershipId: membership._id,
        vehicleId: membership.vehicleId,
        amount: Number(membership.amount) || 0,
        plate: vehicle?.plate ?? null,
      });
    }

    const totalAmount = lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
    let payment = null;
    const shouldRecord = payload.recordPayment !== false && totalAmount > 0;

    if (shouldRecord) {
      payment = await MembershipPayment.create({
        organizationId,
        memberId: renewed[0].memberId,
        vehicleId: renewed.length === 1 ? renewed[0].vehicleId : null,
        parkingMembershipId: renewed.length === 1 ? renewed[0]._id : null,
        groupId: renewed[0].groupId ?? null,
        lines: payload.lines?.length ? payload.lines : lines,
        amount: payload.paymentAmount !== undefined ? Number(payload.paymentAmount) : totalAmount,
        method: paymentMethodOf(payload),
        receivedByUserId: userId,
        paidAt: new Date(),
        notes: payload.notes,
        kind: 'renewal',
      });
    }

    await auditService.log({
      userId,
      organizationId,
      module: 'memberships',
      action: group ? MEMBERSHIP_AUDIT.GROUP_RENEWED : MEMBERSHIP_AUDIT.RENEWED,
      description: group
        ? `Grupo de membresías renovado (${renewed.length} vehículos)`
        : `Membresía renovada hasta ${renewed[0].endDate.toISOString().slice(0, 10)}`,
      entityType: 'parking_membership',
      entityId: renewed[0]._id,
      ip: auditContext.ip,
      userAgent: auditContext.userAgent,
      metadata: { groupId: renewed[0].groupId ?? null, totalAmount },
    });

    return { renewed, payment, totalAmount, lines };
  }

  async renew(organizationId, userId, id, payload, auditContext = {}) {
    const membership = await ParkingMembership.findOne({ _id: id, organizationId });
    if (!membership) throw new ApiError(404, 'Membresía no encontrada');

    const { payment, totalAmount, lines } = await this.#renewMemberships(
      organizationId,
      userId,
      [membership],
      payload,
      auditContext,
      { group: false },
    );

    const detail = await this.getById(organizationId, id);
    return {
      ...detail,
      payment,
      totalAmount,
      amounts: lines,
    };
  }

  async renewGroup(organizationId, userId, groupId, payload, auditContext = {}) {
    const memberships = await ParkingMembership.find({ organizationId, groupId });
    if (memberships.length === 0) {
      throw new ApiError(404, 'Grupo de membresías no encontrado');
    }

    const { payment, totalAmount, lines } = await this.#renewMemberships(
      organizationId,
      userId,
      memberships,
      payload,
      auditContext,
      { group: true },
    );

    const group = await this.getGroup(organizationId, groupId);
    return {
      group,
      memberships: group.memberships,
      vehicles: group.vehicles,
      totalAmount,
      amounts: lines,
      payment,
    };
  }

  async recordUsage(organizationId, membershipId) {
    await ParkingMembership.updateOne(
      { _id: membershipId, organizationId },
      { $inc: { usageCount: 1 }, $set: { lastUsedAt: new Date() } },
    );
  }

  async recordPayment(organizationId, userId, payload, auditContext = {}) {
    const member = await Member.findOne({ _id: payload.memberId, organizationId }).lean();
    if (!member) throw new ApiError(404, 'Miembro no encontrado');

    if (payload.parkingMembershipId) {
      const m = await ParkingMembership.findOne({
        _id: payload.parkingMembershipId,
        organizationId,
      }).lean();
      if (!m) throw new ApiError(404, 'Membresía no encontrada');
    }

    if (payload.groupId) {
      const count = await ParkingMembership.countDocuments({
        organizationId,
        groupId: payload.groupId,
      });
      if (count === 0) throw new ApiError(404, 'Grupo de membresías no encontrado');
    }

    const lines = Array.isArray(payload.lines)
      ? payload.lines.map((line) => ({
          parkingMembershipId: line.parkingMembershipId || null,
          vehicleId: line.vehicleId || null,
          amount: Number(line.amount) || 0,
          plate: line.plate || null,
        }))
      : undefined;

    if (lines?.length) {
      const linesTotal = lines.reduce((sum, line) => sum + line.amount, 0);
      if (payload.amount !== undefined && Math.abs(Number(payload.amount) - linesTotal) > 0.009) {
        throw new ApiError(400, 'El monto total no coincide con el desglose por vehículo');
      }
    }

    const payment = await MembershipPayment.create({
      organizationId,
      memberId: payload.memberId,
      vehicleId: payload.vehicleId || null,
      parkingMembershipId: payload.parkingMembershipId || null,
      groupId: payload.groupId || null,
      lines,
      amount: Number(payload.amount),
      method: payload.method,
      receivedByUserId: userId,
      paidAt: payload.paidAt ? new Date(payload.paidAt) : new Date(),
      notes: payload.notes?.trim() || null,
      kind: payload.kind || 'other',
    });

    await auditService.log({
      userId,
      organizationId,
      module: 'memberships',
      action: MEMBERSHIP_AUDIT.PAYMENT_RECORDED,
      description: `Pago de membresía $${payment.amount}`,
      entityType: 'membership_payment',
      entityId: payment._id,
      ip: auditContext.ip,
      userAgent: auditContext.userAgent,
    });

    return payment.toObject();
  }

  async listPayments(organizationId, { page = 1, limit = 20, memberId, groupId } = {}) {
    const take = Math.min(100, Math.max(1, Number(limit) || 20));
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const match = { organizationId };
    if (memberId) match.memberId = memberId;
    if (groupId) match.groupId = groupId;

    const [items, total] = await Promise.all([
      MembershipPayment.find(match)
        .populate('memberId', 'name documentNumber')
        .populate('vehicleId', 'plate')
        .populate('parkingMembershipId', 'name')
        .populate('receivedByUserId', 'firstName lastName')
        .sort({ paidAt: -1 })
        .skip(skip)
        .limit(take)
        .lean(),
      MembershipPayment.countDocuments(match),
    ]);

    return {
      items,
      pagination: {
        page: Math.max(1, Number(page) || 1),
        limit: take,
        total,
        totalPages: Math.ceil(total / take) || 1,
      },
    };
  }
}

export const parkingMembershipsService = new ParkingMembershipsService();
