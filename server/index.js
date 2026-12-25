import 'dotenv/config';
import express from 'express';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initializeDatabase } from './db.js';
import { isDarajaConfigured, sendStkPush } from './mpesa.js';

const app = express();
const port = Number(process.env.PORT || 3000);
const appRoot = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const distPath = path.join(appRoot, 'dist');
app.use(express.json({ limit: '100kb' }));
const SESSION_COOKIE = 'tapflow_session';
const SESSION_LENGTH = 7 * 24 * 60 * 60;
const failedLogins = new Map();

const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
const normalizeUid = (uid) => String(uid || '').trim().toUpperCase();
const validPhone = (phone) => /^254(?:7|1)\d{8}$/.test(String(phone || ''));
const publicMember = (member) => ({ ...member, active: Boolean(member.active) });
const userView = (user) => ({
  id: user.id,
  username: user.username,
  display_name: user.display_name,
  role: user.role,
});
const cookieToken = (req) => {
  const cookie = req.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? decodeURIComponent(cookie.slice(SESSION_COOKIE.length + 1)) : '';
};
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const safeEqual = (left, right) => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};
const sessionCookie = (token, maxAge) => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
};

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = failedLogins.get(ip);
  if (attempts && attempts.count >= 5 && now - attempts.startedAt < 15 * 60 * 1000) {
    res.set('Retry-After', String(Math.ceil((15 * 60 * 1000 - (now - attempts.startedAt)) / 1000)));
    return res.status(429).json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' });
  }
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const user = (await db.query(
    'SELECT * FROM users WHERE LOWER(username) = LOWER($1)',
    [username],
  )).rows[0];
  const passwordHash = user ? scryptSync(password, user.password_salt, 64).toString('hex') : '';
  if (!user || !safeEqual(passwordHash, user.password_hash)) {
    const sameWindow = attempts && now - attempts.startedAt < 15 * 60 * 1000;
    failedLogins.set(ip, {
      count: sameWindow ? attempts.count + 1 : 1,
      startedAt: sameWindow ? attempts.startedAt : now,
    });
    return res.status(401).json({ error: 'The username or password is incorrect.' });
  }
  failedLogins.delete(ip);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = Math.floor(now / 1000) + SESSION_LENGTH;
  await db.query('DELETE FROM sessions WHERE expires_at <= $1', [Math.floor(now / 1000)]);
  await db.query(`
    INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)
  `, [tokenHash(token), user.id, expiresAt]);
  res.set('Set-Cookie', sessionCookie(token, SESSION_LENGTH));
  return res.json({ user: userView(user) });
}));

app.get('/api/auth/session', asyncHandler(async (req, res) => {
  const token = cookieToken(req);
  if (!token) return res.json({ user: null });
  const session = (await db.query(`
    SELECT u.id, u.username, u.display_name, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > $2
  `, [tokenHash(token), Math.floor(Date.now() / 1000)])).rows[0];
  if (!session) {
    res.set('Set-Cookie', sessionCookie('', 0));
    return res.json({ user: null });
  }
  return res.json({ user: userView(session) });
}));

app.post('/api/auth/logout', asyncHandler(async (req, res) => {
  const token = cookieToken(req);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
  res.set('Set-Cookie', sessionCookie('', 0));
  res.json({ status: 'ok' });
}));

app.use('/api', asyncHandler(async (req, res, next) => {
  if (req.path === '/health' || req.path === '/auth/login' || req.path === '/auth/session' ||
      req.path === '/auth/logout' || req.path === '/mpesa/callback') return next();
  if (req.path.startsWith('/rfid/')) {
    const deviceToken = process.env.RFID_DEVICE_TOKEN;
    const bearerToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (deviceToken && safeEqual(bearerToken, deviceToken)) return next();
    const sessionToken = cookieToken(req);
    if (sessionToken) {
      const user = (await db.query(`
        SELECT id, username, display_name, role FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > $2
      `, [tokenHash(sessionToken), Math.floor(Date.now() / 1000)])).rows[0];
      if (user?.role === 'admin') {
        req.user = user;
        return next();
      }
    }
    if (!deviceToken && process.env.NODE_ENV === 'production') {
      return res.status(503).json({ error: 'Configure RFID_DEVICE_TOKEN for device access.' });
    }
    return res.status(401).json({ error: 'Administrator sign-in or device authentication is required.' });
  }
  const token = cookieToken(req);
  if (!token) return res.status(401).json({ error: 'Sign in to continue.', code: 'AUTH_REQUIRED' });
  const user = (await db.query(`
    SELECT u.id, u.username, u.display_name, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = $1 AND s.expires_at > $2
  `, [tokenHash(token), Math.floor(Date.now() / 1000)])).rows[0];
  if (!user) {
    res.set('Set-Cookie', sessionCookie('', 0));
    return res.status(401).json({ error: 'Your session has expired. Sign in again.', code: 'AUTH_REQUIRED' });
  }
  req.user = user;
  return next();
}));

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.' });
  return next();
}

app.get('/api/health', (_req, res) => res.json({ status: 'ok', darajaConfigured: isDarajaConfigured() }));

app.get('/api/accounts', requireAdmin, asyncHandler(async (_req, res) => {
  const rows = (await db.query(`
    SELECT id, username, display_name, role, created_at FROM users ORDER BY id
  `)).rows;
  res.json(rows);
}));

app.post('/api/accounts', requireAdmin, asyncHandler(async (req, res) => {
  const displayName = String(req.body?.display_name || '').trim();
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (!displayName || displayName.length > 80 || !/^[A-Za-z0-9._-]{3,30}$/.test(username) ||
      password.length < 10 || password.length > 128) {
    return res.status(400).json({
      error: 'Enter a display name, a 3–30 character username, and a password of at least 10 characters.',
    });
  }
  const salt = randomBytes(16).toString('hex');
  const passwordHash = scryptSync(password, salt, 64).toString('hex');
  try {
    const result = await db.query(`
      INSERT INTO users (username, display_name, password_salt, password_hash, role)
      VALUES ($1, $2, $3, $4, 'viewer')
      RETURNING id, username, display_name, role, created_at
    `, [username, displayName, salt, passwordHash]);
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'That username is already in use.' });
    }
    throw error;
  }
}));

app.get('/api/dashboard', asyncHandler(async (_req, res) => {
  const stats = (await db.query(`
    SELECT
      COALESCE(SUM(amount) FILTER (
        WHERE status = 'Paid'
          AND (created_at AT TIME ZONE 'Africa/Nairobi')::date =
              (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Nairobi')::date
      ), 0)::INTEGER AS collected_today,
      COUNT(*) FILTER (
        WHERE status = 'Paid'
          AND (created_at AT TIME ZONE 'Africa/Nairobi')::date =
              (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Nairobi')::date
      )::INTEGER AS checkins_today,
      (SELECT COUNT(*)::INTEGER FROM transactions WHERE status = 'Pending') AS pending_pushes,
      (SELECT COUNT(*)::INTEGER FROM members WHERE active = TRUE) AS registered_cards
    FROM transactions
  `)).rows[0];
  const recent = (await db.query(`
    SELECT t.*, m.full_name AS member_name
    FROM transactions t LEFT JOIN members m ON m.id = t.member_id
    ORDER BY t.id DESC LIMIT 25
  `)).rows;
  const lastUnregistered = (await db.query(`
    SELECT card_uid, created_at FROM transactions
    WHERE status = 'Unregistered' ORDER BY id DESC LIMIT 1
  `)).rows[0] || null;
  res.json({ stats, recent, last_unregistered: lastUnregistered });
}));

app.get('/api/members', asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const status = req.query.status === 'inactive' ? false : req.query.status === 'active' ? true : null;
  const rows = (await db.query(`
    SELECT * FROM members
    WHERE ($1 = '' OR full_name ILIKE $2 OR phone ILIKE $2 OR card_uid ILIKE $2)
      AND ($3::BOOLEAN IS NULL OR active = $3)
    ORDER BY id DESC
  `, [search, `%${search}%`, status])).rows;
  res.json(rows.map(publicMember));
}));

app.post('/api/members', requireAdmin, asyncHandler(async (req, res) => {
  const { full_name, phone, membership_type, fee_amount, card_uid } = req.body || {};
  const uid = normalizeUid(card_uid);
  if (!String(full_name || '').trim() || !validPhone(phone) || !String(membership_type || '').trim() ||
      !Number.isInteger(Number(fee_amount)) || Number(fee_amount) <= 0 || !uid) {
    return res.status(400).json({ error: 'Enter a name, valid 254 phone number, membership, positive whole KES fee, and card UID.' });
  }
  try {
    const result = await db.query(`
      INSERT INTO members (full_name, phone, membership_type, fee_amount, card_uid)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [String(full_name).trim(), phone, membership_type, Number(fee_amount), uid]);
    return res.status(201).json(publicMember(result.rows[0]));
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That RFID card is already registered.' });
    throw error;
  }
}));

app.patch('/api/members/:id', requireAdmin, asyncHandler(async (req, res) => {
  const memberId = Number(req.params.id);
  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    return res.status(404).json({ error: 'Member not found.' });
  }
  const existing = (await db.query('SELECT * FROM members WHERE id = $1', [memberId])).rows[0];
  if (!existing) return res.status(404).json({ error: 'Member not found.' });
  const fields = {
    full_name: req.body.full_name ?? existing.full_name,
    phone: req.body.phone ?? existing.phone,
    membership_type: req.body.membership_type ?? existing.membership_type,
    fee_amount: req.body.fee_amount ?? existing.fee_amount,
    card_uid: normalizeUid(req.body.card_uid ?? existing.card_uid),
    active: req.body.active === undefined ? existing.active : (req.body.active ? 1 : 0),
  };
  if (!String(fields.full_name).trim() || !validPhone(fields.phone) || !String(fields.membership_type).trim() ||
      !Number.isInteger(Number(fields.fee_amount)) || Number(fields.fee_amount) <= 0 || !fields.card_uid) {
    return res.status(400).json({ error: 'Member details are invalid.' });
  }
  try {
    const result = await db.query(`
      UPDATE members SET full_name = $1, phone = $2, membership_type = $3,
        fee_amount = $4, card_uid = $5, active = $6
      WHERE id = $7
      RETURNING *
    `, [
      fields.full_name,
      fields.phone,
      fields.membership_type,
      Number(fields.fee_amount),
      fields.card_uid,
      Boolean(fields.active),
      memberId,
    ]);
    return res.json(publicMember(result.rows[0]));
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That RFID card is already registered.' });
    throw error;
  }
}));

app.get('/api/transactions', asyncHandler(async (req, res) => {
  const status = ['Paid', 'Pending', 'Failed', 'Unregistered'].includes(req.query.status) ? req.query.status : '';
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : null;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : null;
  const rows = (await db.query(`
    SELECT t.*, m.full_name AS member_name
    FROM transactions t LEFT JOIN members m ON m.id = t.member_id
    WHERE ($1 = '' OR t.status = $1)
      AND ($2::DATE IS NULL OR (t.created_at AT TIME ZONE 'Africa/Nairobi')::date >= $2::DATE)
      AND ($3::DATE IS NULL OR (t.created_at AT TIME ZONE 'Africa/Nairobi')::date <= $3::DATE)
    ORDER BY t.id DESC LIMIT 500
  `, [status, from, to])).rows;
  res.json(rows);
}));

app.post('/api/rfid/tap', asyncHandler(async (req, res) => {
  const uid = normalizeUid(req.body?.card_uid);
  const deviceId = String(req.body?.device_id || 'dashboard-simulator').slice(0, 80);
  if (!uid) return res.status(400).json({ error: 'card_uid is required.' });
  const member = (await db.query('SELECT * FROM members WHERE card_uid = $1', [uid])).rows[0];
  if (!member || !member.active) {
    const row = (await db.query(`
      INSERT INTO transactions (member_id, card_uid, phone, amount, status, device_id)
      VALUES ($1, $2, $3, 0, 'Unregistered', $4)
      RETURNING *
    `, [member?.id ?? null, uid, member?.phone ?? null, deviceId])).rows[0];
    return res.json({ status: 'unregistered', card_uid: uid, transaction: row });
  }
  const created = (await db.query(`
    INSERT INTO transactions (member_id, card_uid, phone, amount, status, device_id)
    VALUES ($1, $2, $3, $4, 'Pending', $5)
    RETURNING id
  `, [member.id, uid, member.phone, member.fee_amount, deviceId])).rows[0];
  const transactionId = created.id;
  if (!isDarajaConfigured()) {
    const checkoutId = `DEMO-${Date.now()}-${transactionId}`;
    await db.query(
      'UPDATE transactions SET checkout_request_id = $1 WHERE id = $2',
      [checkoutId, transactionId],
    );
    return res.status(201).json({
      status: 'stk_sent', checkout_request_id: checkoutId, demo: true,
      message: 'Demo STK request created. Complete it from the dashboard.',
    });
  }
  try {
    const result = await sendStkPush({ phone: member.phone, amount: member.fee_amount, accountReference: `TF${transactionId}` });
    await db.query(`
      UPDATE transactions SET checkout_request_id = $1, merchant_request_id = $2 WHERE id = $3
    `, [result.CheckoutRequestID, result.MerchantRequestID || null, transactionId]);
    return res.status(201).json({ status: 'stk_sent', checkout_request_id: result.CheckoutRequestID });
  } catch (error) {
    await db.query(`
      UPDATE transactions SET status = 'Failed', result_description = $1,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
    `, [error.message, transactionId]);
    throw error;
  }
}));

app.get('/api/rfid/status/:checkout_request_id', asyncHandler(async (req, res) => {
  const transaction = (await db.query(`
    SELECT status, checkout_request_id, mpesa_receipt, result_description
    FROM transactions WHERE checkout_request_id = $1
  `, [req.params.checkout_request_id])).rows[0];
  if (!transaction) return res.status(404).json({ error: 'Checkout request not found.' });
  res.json({
    status: transaction.status === 'Paid' ? 'Paid' : transaction.status === 'Failed' ? 'Failed' : 'Pending',
    mpesa_receipt: transaction.mpesa_receipt,
    result_description: transaction.result_description,
  });
}));

app.post('/api/mpesa/callback', asyncHandler(async (req, res) => {
  const callback = req.body?.Body?.stkCallback;
  if (!callback?.CheckoutRequestID) return res.status(400).json({ error: 'Invalid Daraja callback payload.' });
  const success = Number(callback.ResultCode) === 0;
  const metadata = callback.CallbackMetadata?.Item || [];
  const receipt = metadata.find((item) => item.Name === 'MpesaReceiptNumber')?.Value || null;
  await db.query(`
    UPDATE transactions
    SET status = $1, mpesa_receipt = $2, result_description = $3,
      updated_at = CURRENT_TIMESTAMP
    WHERE checkout_request_id = $4
  `, [success ? 'Paid' : 'Failed', receipt, callback.ResultDesc || null, callback.CheckoutRequestID]);
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}));

app.post('/api/demo/complete/:checkout_request_id', asyncHandler(async (req, res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.' });
  if (isDarajaConfigured()) return res.status(403).json({ error: 'Demo completion is disabled when Daraja credentials are configured.' });
  const transaction = (await db.query(
    'SELECT * FROM transactions WHERE checkout_request_id = $1',
    [req.params.checkout_request_id],
  )).rows[0];
  if (!transaction) return res.status(404).json({ error: 'Checkout request not found.' });
  if (transaction.status !== 'Pending') return res.status(409).json({ error: 'This transaction is no longer pending.' });
  const receipt = `DEMO${Date.now().toString().slice(-8)}`;
  await db.query(`
    UPDATE transactions SET status = 'Paid', mpesa_receipt = $1,
      result_description = 'Demo payment completed', updated_at = CURRENT_TIMESTAMP
    WHERE id = $2
  `, [receipt, transaction.id]);
  res.json({ status: 'Paid', mpesa_receipt: receipt });
}));

app.use(express.static(distPath));
app.get(/^\/(?!api\/).*/, (_req, res, next) => {
  const indexPath = path.join(distPath, 'index.html');
  if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
  return next();
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(502).json({ error: error.message || 'The payment request could not be completed.' });
});

await initializeDatabase();
app.listen(port, '0.0.0.0', () => console.log(`TapFlow API listening on port ${port}`));
