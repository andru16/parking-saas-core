import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  startTestDb,
  stopTestDb,
  resetBusinessData,
  registerOrganization,
  login,
  loginAs,
  api,
  authHeader,
  UA,
} from '../helpers/testApp.js';
import VerificationToken from '#modules/verificationToken/verificationToken.model.js';
import RefreshToken from '#modules/auth/refreshToken.model.js';
import User from '#modules/user/user.model.js';
import { verificationTokenService } from '#services/verification/verificationToken.service.js';

describe('Recuperación y cambio de contraseña', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await resetBusinessData();
  });

  it('forgot-password responde 200 con mensaje genérico tanto si existe como si no existe el correo', async () => {
    const { email } = await registerOrganization();

    const resExisting = await api()
      .post('/api/auth/forgot-password')
      .set('User-Agent', UA)
      .send({ email });

    const resMissing = await api()
      .post('/api/auth/forgot-password')
      .set('User-Agent', UA)
      .send({ email: 'no-existe-jamas@example.com' });

    expect(resExisting.status).toBe(200);
    expect(resMissing.status).toBe(200);
    expect(resExisting.body.message).toBe(resMissing.body.message);

    const tokenCount = await VerificationToken.countDocuments({ type: 'password_reset' });
    expect(tokenCount).toBe(1);
  });

  it('reset-password cambia la contraseña, limpia passwordResetRequired y revoca refresh tokens', async () => {
    const { email, password } = await registerOrganization();
    const { user } = await loginAs(email, password);

    await User.updateOne({ _id: user.id }, { $set: { passwordResetRequired: true } });

    const { token: plainToken } = await verificationTokenService.createPasswordResetToken({
      userId: user.id,
      organizationId: user.organizationId,
    });

    const resetRes = await api()
      .post('/api/auth/reset-password')
      .set('User-Agent', UA)
      .send({
        token: plainToken,
        password: 'NewPassword9!',
        confirmPassword: 'NewPassword9!',
      });

    expect(resetRes.status).toBe(200);

    // Refresh tokens del usuario deben estar revocados
    const activeRefresh = await RefreshToken.countDocuments({
      userId: user.id,
      revokedAt: null,
    });
    expect(activeRefresh).toBe(0);

    // Token no puede reutilizarse
    const reuseRes = await api()
      .post('/api/auth/reset-password')
      .set('User-Agent', UA)
      .send({
        token: plainToken,
        password: 'AnotherPassword9!',
        confirmPassword: 'AnotherPassword9!',
      });
    expect(reuseRes.status).toBe(400);

    // Login con contraseña vieja falla; con nueva entra y passwordResetRequired es false
    const oldLogin = await login(email, password);
    expect(oldLogin.status).toBe(401);

    const newLogin = await login(email, 'NewPassword9!');
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.data.user.passwordResetRequired).toBe(false);
  });

  it('change-password autenticado valida contraseña actual, actualiza y limpia passwordResetRequired', async () => {
    const { email, password } = await registerOrganization();
    const { token, user } = await loginAs(email, password);

    await User.updateOne({ _id: user.id }, { $set: { passwordResetRequired: true } });

    const meBefore = await api().get('/api/auth/me').set(authHeader(token));
    expect(meBefore.status).toBe(200);
    expect(meBefore.body.data.user.passwordResetRequired).toBe(true);

    const badCurrent = await api()
      .post('/api/auth/change-password')
      .set(authHeader(token))
      .send({
        currentPassword: 'WrongPassword1!',
        newPassword: 'UpdatedPass2!',
        confirmPassword: 'UpdatedPass2!',
      });
    expect(badCurrent.status).toBe(400);

    const okChange = await api()
      .post('/api/auth/change-password')
      .set(authHeader(token))
      .send({
        currentPassword: password,
        newPassword: 'UpdatedPass2!',
        confirmPassword: 'UpdatedPass2!',
      });
    expect(okChange.status).toBe(200);

    const meAfter = await api().get('/api/auth/me').set(authHeader(token));
    expect(meAfter.body.data.user.passwordResetRequired).toBe(false);

    const loginNew = await login(email, 'UpdatedPass2!');
    expect(loginNew.status).toBe(200);
  });
});
