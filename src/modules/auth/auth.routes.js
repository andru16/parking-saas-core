import { Router } from 'express';
import { validate } from '#middlewares/validate.js';
import {
  loginValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  changePasswordValidation,
} from './auth.validation.js';
import {
  loginRateLimiter,
  refreshRateLimiter,
  forgotPasswordRateLimiter,
  resetPasswordRateLimiter,
} from './auth.rateLimit.js';
import { authenticate, optionalAuthenticate, requireRequestMetadata } from './auth.middleware.js';
import * as authController from './auth.controller.js';
import { AUTH_ROUTES } from './constants.js';

const router = Router();

router.post(
  AUTH_ROUTES.LOGIN,
  loginRateLimiter,
  requireRequestMetadata,
  validate(loginValidation),
  authController.login,
);

router.post(
  AUTH_ROUTES.LOGOUT,
  optionalAuthenticate,
  requireRequestMetadata,
  authController.logout,
);

router.post(
  AUTH_ROUTES.REFRESH,
  refreshRateLimiter,
  requireRequestMetadata,
  authController.refresh,
);

router.post(
  AUTH_ROUTES.FORGOT_PASSWORD,
  forgotPasswordRateLimiter,
  validate(forgotPasswordValidation),
  authController.forgotPassword,
);

router.post(
  AUTH_ROUTES.RESET_PASSWORD,
  resetPasswordRateLimiter,
  validate(resetPasswordValidation),
  authController.resetPassword,
);

router.post(
  AUTH_ROUTES.CHANGE_PASSWORD,
  authenticate,
  validate(changePasswordValidation),
  authController.changePassword,
);

router.get(AUTH_ROUTES.ME, authenticate, authController.me);

export default router;
