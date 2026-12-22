import { PRINT_DOCUMENT_TYPES, PRINT_RESOURCE_TYPES } from '../constants.js';
import {
  buildCodes,
  buildHeader,
  buildMeta,
  createPrintDocument,
  formatDate,
  formatMoney,
  userName,
} from './documentHelpers.js';

function membershipNumber(id) {
  return `MEM-${String(id ?? '')
    .slice(-8)
    .toUpperCase()}`;
}

function groupVehicles(membership) {
  if (Array.isArray(membership.groupVehicles) && membership.groupVehicles.length > 0) {
    return membership.groupVehicles;
  }
  return [
    {
      plate: membership.vehicleId?.plate ?? '—',
      amount: membership.amount,
      parkingMembershipId: membership._id,
    },
  ];
}

function baseMembershipLines(membership, locale) {
  const memberName = membership.memberId?.name ?? '—';
  const vehicles = groupVehicles(membership);
  const isMulti = vehicles.length > 1;
  const totalAmount = vehicles.reduce((sum, v) => sum + (Number(v.amount) || 0), 0);

  const lines = [
    { label: 'Comprobante', value: membershipNumber(membership._id), emphasis: true },
    { label: 'Plan', value: membership.name || 'Membresía' },
    { label: 'Miembro', value: memberName },
  ];

  if (isMulti) {
    vehicles.forEach((vehicle, index) => {
      lines.push({
        label: `Vehículo ${index + 1}`,
        value: `${vehicle.plate ?? '—'}  ${formatMoney(vehicle.amount, locale.currency)}`,
        emphasis: true,
      });
    });
    lines.push({
      label: 'Total',
      value: formatMoney(totalAmount, locale.currency),
      emphasis: true,
    });
  } else {
    lines.push(
      { label: 'Placa', value: vehicles[0].plate ?? '—', emphasis: true },
      {
        label: 'Valor',
        value: formatMoney(vehicles[0].amount ?? membership.amount, locale.currency),
        emphasis: true,
      },
    );
  }

  lines.push(
    { label: 'Inicio', value: formatDate(membership.startDate, locale) },
    { label: 'Vence', value: formatDate(membership.endDate, locale) },
  );

  return lines;
}

function buildMembershipDocument({
  type,
  titleMessage,
  membership,
  configBundle,
  operator = null,
  isPreview = false,
}) {
  const { print, locale } = configBundle;
  const number = membershipNumber(membership._id);
  const lines = [
    ...baseMembershipLines(membership, locale),
    ...(operator ? [{ label: 'Atendió', value: userName(operator) }] : []),
  ];

  if (membership.notes) {
    lines.push({ label: 'Observaciones', value: membership.notes });
  }

  return createPrintDocument({
    meta: buildMeta({
      type,
      resourceType: PRINT_RESOURCE_TYPES.MEMBERSHIP,
      resourceId: membership._id,
      documentNumber: number,
      print,
      locale,
      isPreview,
    }),
    header: buildHeader(configBundle),
    lines,
    codes: buildCodes(print, membership._id, number),
    messages: {
      primary: print.customMessages.membership || titleMessage,
    },
    footer: { text: print.footer },
  });
}

export function buildMembershipPaymentDocument(ctx) {
  return buildMembershipDocument({
    ...ctx,
    type: PRINT_DOCUMENT_TYPES.MEMBERSHIP_PAYMENT,
    titleMessage: 'Comprobante de pago de membresía',
  });
}

export function buildMembershipRenewalDocument(ctx) {
  return buildMembershipDocument({
    ...ctx,
    type: PRINT_DOCUMENT_TYPES.MEMBERSHIP_RENEWAL,
    titleMessage: 'Renovación de membresía',
  });
}

export function buildMembershipNewDocument(ctx) {
  return buildMembershipDocument({
    ...ctx,
    type: PRINT_DOCUMENT_TYPES.MEMBERSHIP_NEW,
    titleMessage: 'Nueva membresía',
  });
}
