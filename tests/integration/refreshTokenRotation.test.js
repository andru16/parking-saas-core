import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import RefreshToken from '#modules/auth/refreshToken.model.js';
import {
  startTestDb,
  stopTestDb,
  resetBusinessData,
  api,
  UA,
  registerOrganization,
  loginAs,
  loginSuperAdmin,
} from '../helpers/testApp.js';

function cookiePair(setCookieHeaders, name) {
  const header = (setCookieHeaders ?? []).find((c) => String(c).startsWith(`${name}=`));
  if (!header) return null;
  return header.split(';')[0];
}

function cookieValue(pair) {
  if (!pair) return null;
  return decodeURIComponent(pair.slice(pair.indexOf('=') + 1));
}

async function refreshTenant(cookieHeader) {
  return api().post('/api/auth/refresh').set('User-Agent', UA).set('Cookie', cookieHeader);
}

async function refreshAdmin(cookieHeader) {
  return api().post('/api/admin/auth/refresh').set('User-Agent', UA).set('Cookie', cookieHeader);
}

async function familyState(refreshJwt) {
  const payload = jwt.decode(refreshJwt);
  const stored = await RefreshToken.findOne({ jti: payload.jti }).lean();
  const tokens = await RefreshToken.find({ familyId: stored.familyId }).lean();
  return {
    stored,
    tokens,
    active: tokens.filter((t) => !t.revokedAt),
    familyId: stored.familyId,
  };
}

describe('Refresh token rotation — gracia concurrente multi-pestaña', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await resetBusinessData();
  });

  it('rotación normal emite access token y revoca el refresh anterior', async () => {
    const { email, password } = await registerOrganization();
    const { cookies } = await loginAs(email, password);
    const originalCookie = cookiePair(cookies, 'refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const res = await refreshTenant(originalCookie);
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();

    const rotatedCookie = cookiePair(res.headers['set-cookie'], 'refresh_token');
    expect(rotatedCookie).toBeTruthy();
    expect(cookieValue(rotatedCookie)).not.toBe(originalJwt);

    const original = await familyState(originalJwt);
    expect(original.stored.revokedAt).toBeTruthy();
    expect(original.stored.replacedByJti).toBeTruthy();
    expect(original.active.length).toBeGreaterThanOrEqual(1);

    const next = await refreshTenant(rotatedCookie);
    expect(next.status).toBe(200);
  });

  it('login Set-Cookie usa Path /api/auth, HttpOnly y SameSite', async () => {
    const { email, password } = await registerOrganization();
    const login = await loginAs(email, password);
    const header = (login.cookies ?? []).find((c) => c.startsWith('refresh_token='));
    expect(header).toBeTruthy();
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/Path=\/api\/auth/i);
    expect(header).toMatch(/SameSite=Lax/i);
  });

  it('segundo refresh con el token recién rotado dentro de la gracia no revoca la familia', async () => {
    const { email, password } = await registerOrganization();
    const { cookies } = await loginAs(email, password);
    const originalCookie = cookiePair(cookies, 'refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const first = await refreshTenant(originalCookie);
    expect(first.status).toBe(200);
    const firstRotatedCookie = cookiePair(first.headers['set-cookie'], 'refresh_token');

    const second = await refreshTenant(originalCookie);
    expect(second.status).toBe(200);
    expect(second.body.data.accessToken).toBeTruthy();

    const recoveredCookie = cookiePair(second.headers['set-cookie'], 'refresh_token');
    expect(recoveredCookie).toBeTruthy();

    const family = await familyState(originalJwt);
    expect(family.active.length).toBeGreaterThanOrEqual(1);
    expect(family.tokens.every((t) => t.revokedAt) === false).toBe(true);

    const firstTabStillWorks = await refreshTenant(firstRotatedCookie);
    expect(firstTabStillWorks.status).toBe(200);

    const recoveredWorks = await refreshTenant(recoveredCookie);
    expect(recoveredWorks.status).toBe(200);
  });

  it('dos refresh concurrentes con el mismo token no cierran la sesión', async () => {
    const { email, password } = await registerOrganization();
    const { cookies } = await loginAs(email, password);
    const originalCookie = cookiePair(cookies, 'refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const [a, b] = await Promise.all([
      refreshTenant(originalCookie),
      refreshTenant(originalCookie),
    ]);

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);

    const family = await familyState(originalJwt);
    expect(family.active.length).toBeGreaterThanOrEqual(1);

    const cookieA = cookiePair(a.headers['set-cookie'], 'refresh_token');
    const cookieB = cookiePair(b.headers['set-cookie'], 'refresh_token');
    expect((await refreshTenant(cookieA)).status).toBe(200);
    expect((await refreshTenant(cookieB)).status).toBe(200);
  });

  it('replay del token rotado DESPUÉS de la gracia revoca la familia y responde 401', async () => {
    const { email, password } = await registerOrganization();
    const { cookies } = await loginAs(email, password);
    const originalCookie = cookiePair(cookies, 'refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const first = await refreshTenant(originalCookie);
    expect(first.status).toBe(200);
    const rotatedCookie = cookiePair(first.headers['set-cookie'], 'refresh_token');

    const payload = jwt.decode(originalJwt);
    await RefreshToken.updateOne(
      { jti: payload.jti },
      { $set: { revokedAt: new Date(Date.now() - 20_000) } },
    );

    const replay = await refreshTenant(originalCookie);
    expect(replay.status).toBe(401);

    const family = await familyState(originalJwt);
    expect(family.active).toHaveLength(0);

    const afterRevoke = await refreshTenant(rotatedCookie);
    expect(afterRevoke.status).toBe(401);
  });

  it('hash distinto revoca la familia aunque el jti exista', async () => {
    const { email, password } = await registerOrganization();
    const { cookies } = await loginAs(email, password);
    const originalCookie = cookiePair(cookies, 'refresh_token');
    const originalJwt = cookieValue(originalCookie);
    const payload = jwt.decode(originalJwt);

    await RefreshToken.updateOne({ jti: payload.jti }, { $set: { tokenHash: '0'.repeat(64) } });

    const res = await refreshTenant(originalCookie);
    expect(res.status).toBe(401);

    const stored = await RefreshToken.findOne({ jti: payload.jti }).lean();
    const active = await RefreshToken.countDocuments({
      familyId: stored.familyId,
      revokedAt: null,
    });
    expect(active).toBe(0);
  });
});

describe('Super Admin refresh rotation — misma gracia concurrente', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await resetBusinessData();
  });

  it('rotación normal de Super Admin marca replacedByJti', async () => {
    const { cookies } = await loginSuperAdmin();
    const originalCookie = cookiePair(cookies, 'admin_refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const res = await refreshAdmin(originalCookie);
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();

    const stored = await RefreshToken.findOne({ jti: jwt.decode(originalJwt).jti }).lean();
    expect(stored.revokedAt).toBeTruthy();
    expect(stored.replacedByJti).toBeTruthy();
  });

  it('segundo refresh Super Admin dentro de la gracia no revoca la familia', async () => {
    const { cookies } = await loginSuperAdmin();
    const originalCookie = cookiePair(cookies, 'admin_refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const first = await refreshAdmin(originalCookie);
    expect(first.status).toBe(200);
    const firstRotatedCookie = cookiePair(first.headers['set-cookie'], 'admin_refresh_token');

    const second = await refreshAdmin(originalCookie);
    expect(second.status).toBe(200);

    const family = await familyState(originalJwt);
    expect(family.active.length).toBeGreaterThanOrEqual(1);

    expect((await refreshAdmin(firstRotatedCookie)).status).toBe(200);
  });

  it('replay Super Admin después de la gracia revoca la familia', async () => {
    const { cookies } = await loginSuperAdmin();
    const originalCookie = cookiePair(cookies, 'admin_refresh_token');
    const originalJwt = cookieValue(originalCookie);

    const first = await refreshAdmin(originalCookie);
    expect(first.status).toBe(200);
    const rotatedCookie = cookiePair(first.headers['set-cookie'], 'admin_refresh_token');

    await RefreshToken.updateOne(
      { jti: jwt.decode(originalJwt).jti },
      { $set: { revokedAt: new Date(Date.now() - 20_000) } },
    );

    const replay = await refreshAdmin(originalCookie);
    expect(replay.status).toBe(401);

    const family = await familyState(originalJwt);
    expect(family.active).toHaveLength(0);
    expect((await refreshAdmin(rotatedCookie)).status).toBe(401);
  });
});
