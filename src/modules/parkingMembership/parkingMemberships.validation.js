import { body, param, query } from 'express-validator';
import {
  assertEmail,
  assertPersonName,
  assertPhone,
  EMAIL_MESSAGE,
  PHONE_MESSAGE,
} from '#utils/fieldValidation.js';

export const membershipIdParam = [param('id').isMongoId()];
export const membershipGroupIdParam = [param('groupId').isMongoId()];

export const listMembershipsValidation = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('status').optional().isIn(['active', 'expired', 'suspended', 'cancelled', 'expiring']),
  query('search').optional().isString().trim().isLength({ max: 120 }),
  query('memberId').optional().isMongoId(),
  query('grouped').optional().isIn(['true', 'false', '1', '0']),
];

export const pricingQueryValidation = [
  query('vehicleCategoryId').optional().isMongoId(),
  query('planId').optional().isMongoId(),
];

export const listPaymentsValidation = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('memberId').optional().isMongoId(),
  query('groupId').optional().isMongoId(),
];

const memberFieldsValidation = [
  body('memberId').optional().isMongoId(),
  body('member').optional().isObject(),
  body('member.name')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('El nombre del cliente es obligatorio')
    .isLength({ max: 150 })
    .custom((value) => assertPersonName(value, 'El nombre')),
  body('member.documentType').optional().isIn(['CC', 'CE', 'NIT', 'PASSPORT', 'OTHER']),
  body('member.documentNumber')
    .optional({ nullable: true })
    .isString()
    .trim()
    .isLength({ max: 30 }),
  body('member.email')
    .optional({ values: 'falsy' })
    .trim()
    .custom((value) => assertEmail(value))
    .withMessage(EMAIL_MESSAGE)
    .normalizeEmail(),
  body('member.phone')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ max: 20 })
    .custom((value) => assertPhone(value))
    .withMessage(PHONE_MESSAGE),
  body('member.address').optional({ nullable: true }).isString().trim().isLength({ max: 300 }),
  body('member.notes').optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
];

export const createMembershipValidation = [
  ...memberFieldsValidation,
  body('vehicleId').optional().isMongoId(),
  body('plate').optional().isString().trim().isLength({ min: 3, max: 15 }),
  body('vehicleCategoryId').optional().isMongoId(),
  body('planId').optional().isMongoId(),
  body('vehicles').optional().isArray({ min: 1, max: 20 }),
  body('vehicles.*.vehicleId').optional().isMongoId(),
  body('vehicles.*.plate').optional().isString().trim().isLength({ min: 3, max: 15 }),
  body('vehicles.*.vehicleCategoryId').optional().isMongoId(),
  body('vehicles.*.planId').optional().isMongoId(),
  body('vehicles.*.amount').optional().isFloat({ min: 0 }).toFloat(),
  body().custom((_, { req }) => {
    const hasMember = Boolean(req.body.memberId) || Boolean(req.body.member?.name);
    const vehicles = Array.isArray(req.body.vehicles) ? req.body.vehicles : [];
    const hasVehicle =
      Boolean(req.body.vehicleId) || Boolean(req.body.plate) || vehicles.length > 0;
    if (!hasMember) {
      throw new Error('Debe indicar un cliente existente o los datos del nuevo cliente');
    }
    if (!hasVehicle) {
      throw new Error('Debe indicar un vehículo o una placa');
    }
    if (vehicles.length > 0) {
      vehicles.forEach((item, index) => {
        if (!item?.vehicleId && !item?.plate) {
          throw new Error(`El vehículo #${index + 1} debe indicar vehicleId o plate`);
        }
      });
    }
    return true;
  }),
  body('name').optional().trim().isLength({ max: 100 }),
  body('membershipType').optional().trim().isLength({ max: 100 }),
  body('planType').optional().trim().isLength({ max: 100 }),
  body('startDate').isISO8601().toDate(),
  body('endDate').isISO8601().toDate(),
  body('amount').optional().isFloat({ min: 0 }).toFloat(),
  body('autoRenew').optional().isBoolean().toBoolean(),
  body('notes').optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
  body('recordPayment').optional().isBoolean().toBoolean(),
  body('paymentMethod').optional().isString().trim(),
  body('method').optional().isString().trim(),
];

export const updateMembershipValidation = [
  body('name').optional().trim().notEmpty().isLength({ max: 100 }),
  body('membershipType').optional().trim().isLength({ max: 100 }),
  body('startDate').optional().isISO8601().toDate(),
  body('endDate').optional().isISO8601().toDate(),
  body('amount').optional().isFloat({ min: 0 }).toFloat(),
  body('autoRenew').optional().isBoolean().toBoolean(),
  body('planId').optional({ nullable: true }).isMongoId(),
  body('notes').optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
];

export const statusMembershipValidation = [
  body('status').isIn(['active', 'expired', 'suspended', 'cancelled']),
];

export const renewMembershipValidation = [
  body('days').optional().isInt({ min: 1, max: 730 }).toInt(),
  body('amount').optional().isFloat({ min: 0 }).toFloat(),
  body('amounts').optional().isArray(),
  body('amounts.*.parkingMembershipId').optional().isMongoId(),
  body('amounts.*.amount').optional().isFloat({ min: 0 }).toFloat(),
  body('method').optional().isString().trim(),
  body('paymentMethod').optional().isString().trim(),
  body('recordPayment').optional().isBoolean().toBoolean(),
  body('notes').optional({ nullable: true }).isString(),
  body('lines').optional().isArray(),
  body('lines.*.parkingMembershipId').optional({ nullable: true }).isMongoId(),
  body('lines.*.vehicleId').optional({ nullable: true }).isMongoId(),
  body('lines.*.amount').optional().isFloat({ min: 0 }).toFloat(),
  body('lines.*.plate').optional({ nullable: true }).isString().trim().isLength({ max: 15 }),
];

export const createMembershipPaymentValidation = [
  body('memberId').isMongoId(),
  body('vehicleId').optional({ nullable: true }).isMongoId(),
  body('parkingMembershipId').optional({ nullable: true }).isMongoId(),
  body('groupId').optional({ nullable: true }).isMongoId(),
  body('amount').isFloat({ min: 0 }).toFloat(),
  body('method').trim().notEmpty(),
  body('paidAt').optional().isISO8601().toDate(),
  body('notes').optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
  body('kind').optional().isIn(['new', 'renewal', 'other']),
  body('lines').optional().isArray(),
  body('lines.*.parkingMembershipId').optional({ nullable: true }).isMongoId(),
  body('lines.*.vehicleId').optional({ nullable: true }).isMongoId(),
  body('lines.*.amount').isFloat({ min: 0 }).toFloat(),
  body('lines.*.plate').optional({ nullable: true }).isString().trim().isLength({ max: 15 }),
];
