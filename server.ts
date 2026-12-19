import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { INITIAL_ACCOUNT, RECEIVING_BANK_ACCOUNTS } from './src/data/maxpayData.ts';
import {
  applyOrderToAccount,
  computeBuyOrderMetrics,
  maskPhoneNumber,
  phoneToAuthEmail,
  validateSellOrderRequest,
  validateTransferRequest,
} from './src/lib/maxpayEngine.ts';
import type {
  AdminActivityEvent,
  AdminActivityKind,
  AdminAgentRecord,
  AdminBankRecord,
  AdminBlockedTarget,
  AdminInviteRecord,
  AdminOrderRecord,
  AdminPasskeyInfo,
  AdminSiteSettings,
  AdminUpiRecord,
  AdminWebsiteRecord,
  LinkedUpi,
  MaxPayAccount,
  MaxPayOrder,
  TeamMember,
} from './src/types/maxpay.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function cleanEnv(val: string | undefined): string {
  return (val || '').trim().replace(/^["']+|["']+$/g, '');
}

function normalizePhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

const SUPABASE_URL =
  cleanEnv(process.env.SUPABASE_URL) ||
  cleanEnv(process.env.VITE_SUPABASE_URL) ||
  'https://lepeniecsgsxvezaljcc.supabase.co';

type SupabaseKeyKind = 'secret' | 'public' | 'unknown';

function classifySupabaseKey(key: string): SupabaseKeyKind {
  if (!key) return 'unknown';
  if (key.startsWith('sb_secret_')) return 'secret';
  if (key.startsWith('sb_publishable_')) return 'public';
  if (key.startsWith('eyJ')) {
    const parts = key.split('.');
    if (parts.length >= 2) {
      try {
        const payload = JSON.parse(
          Buffer.from(parts[1], 'base64url').toString('utf8')
        ) as { role?: string };
        if (payload.role === 'service_role') return 'secret';
        if (payload.role === 'anon') return 'public';
      } catch {
        return 'unknown';
      }
    }
  }
  return 'unknown';
}

function getJwtRef(key: string): string {
  if (!key.startsWith('eyJ')) return '';
  const parts = key.split('.');
  if (parts.length < 2) return '';
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8')
    ) as { ref?: string };
    return payload.ref || '';
  } catch {
    return '';
  }
}

const SERVER_KEY_NAMES = [
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
];

const candidateKeyEntries = SERVER_KEY_NAMES.map((name) => {
  const val = cleanEnv(process.env[name]);
  return {
    name,
    val,
    kind: classifySupabaseKey(val),
  };
}).filter(
  (e) => Boolean(e.val) && !e.val.startsWith('YOUR_') && !e.val.endsWith('..')
);

const selectedSecretEntry =
  candidateKeyEntries.find((e) => e.kind === 'secret') ||
  candidateKeyEntries[0];

const SUPABASE_SECRET_KEY = selectedSecretEntry?.val || '';
const SUPABASE_KEY_KIND = selectedSecretEntry?.kind || 'unknown';
const SUPABASE_KEY_REF = getJwtRef(SUPABASE_SECRET_KEY);
const isProjectRefMismatch = Boolean(
  SUPABASE_KEY_REF && !SUPABASE_URL.includes(SUPABASE_KEY_REF)
);

let isSupabaseBackendConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_SECRET_KEY &&
    SUPABASE_KEY_KIND === 'secret' &&
    !isProjectRefMismatch &&
    !SUPABASE_SECRET_KEY.startsWith('YOUR_') &&
    !SUPABASE_SECRET_KEY.endsWith('..')
);

let adminClient: SupabaseClient | null = null;

function getAdminClient(): SupabaseClient | null {
  if (!isSupabaseBackendConfigured) return null;
  if (!adminClient) {
    adminClient = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return adminClient;
}

function createEphemeralAuthClient(): SupabaseClient | null {
  if (!isSupabaseBackendConfigured) return null;
  return createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function createUserScopedClient(accessToken: string): SupabaseClient | null {
  if (!isSupabaseBackendConfigured || !accessToken) return null;
  return createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

function getDbClient(accessToken?: string): SupabaseClient | null {
  if (SUPABASE_KEY_KIND === 'public' && accessToken) {
    return createUserScopedClient(accessToken);
  }
  return getAdminClient();
}

function formatNowDateTime(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function mapAccountRow(accRow: Record<string, unknown>): MaxPayAccount {
  return {
    phone: String(accRow.phone ?? ''),
    password: '',
    agentId: String(accRow.agent_id ?? ''),
    upiId: String(accRow.upi_id ?? ''),
    inviteCode: String(accRow.invite_code ?? ''),
    invitedBy: String(accRow.invited_by ?? ''),
    balance: Number(accRow.balance ?? 0),
    todayProfit: Number(accRow.today_profit ?? 0),
    totalProfit: Number(accRow.total_profit ?? 0),
    baseRewardPct: Number(accRow.base_reward_pct ?? 3.5),
    autoSelling: Boolean(accRow.auto_selling),
    sellFasterEnabled: Boolean(accRow.sell_faster_enabled),
    minOrderSize: Number(accRow.min_order_size ?? 100),
    maxOrderSize: Number(accRow.max_order_size ?? 100000),
    spentTotal: Number(accRow.spent_total ?? 0),
    bonusTotal: Number(accRow.bonus_total ?? 0),
    dailyBuyProgress: Number(accRow.daily_buy_progress ?? 0),
    teamCount: Number(accRow.team_count ?? 0),
    totalTeamCommission: Number(accRow.total_team_commission ?? 0),
    todayDirectBuy: Number(accRow.today_direct_buy ?? 0),
    todayDirectUsdt: Number(accRow.today_direct_usdt ?? 0),
    yesterdayTeamCommission: Number(accRow.yesterday_team_commission ?? 0),
    todayTeamCommission: Number(accRow.today_team_commission ?? 0),
  };
}

function accountToDbRow(userId: string, account: MaxPayAccount) {
  return {
    user_id: userId,
    phone: account.phone,
    agent_id: account.agentId,
    upi_id: account.upiId,
    invite_code: account.inviteCode,
    invited_by: account.invitedBy,
    balance: account.balance,
    today_profit: account.todayProfit,
    total_profit: account.totalProfit,
    base_reward_pct: account.baseRewardPct,
    auto_selling: account.autoSelling,
    sell_faster_enabled: account.sellFasterEnabled,
    min_order_size: account.minOrderSize,
    max_order_size: account.maxOrderSize,
    spent_total: account.spentTotal,
    bonus_total: account.bonusTotal,
    daily_buy_progress: account.dailyBuyProgress,
    team_count: account.teamCount,
    total_team_commission: account.totalTeamCommission,
    today_direct_buy: account.todayDirectBuy,
    today_direct_usdt: account.todayDirectUsdt,
    yesterday_team_commission: account.yesterdayTeamCommission,
    today_team_commission: account.todayTeamCommission,
    updated_at: new Date().toISOString(),
  };
}

async function fetchUserBundle(sb: SupabaseClient, userId: string) {
  const { data: accRow, error: accErr } = await sb
    .from('maxpay_accounts')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (accErr || !accRow) return null;

  const [{ data: ordRows }, { data: upiRows }, { data: teamRows }] =
    await Promise.all([
      sb
        .from('maxpay_orders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      sb
        .from('maxpay_linked_upis')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      sb
        .from('maxpay_team_members')
        .select('*')
        .eq('referrer_user_id', userId)
        .order('created_at', { ascending: false }),
    ]);

  const account = mapAccountRow(accRow as Record<string, unknown>);

  const orders: MaxPayOrder[] = (ordRows || []).map((r) => ({
    id: String(r.id),
    type: r.type as MaxPayOrder['type'],
    channel: String(r.channel),
    amount: Number(r.amount),
    rewardPct: Number(r.reward_pct ?? 0),
    bonusEarned: Number(r.bonus_earned ?? 0),
    status: r.status as MaxPayOrder['status'],
    dateTime: String(r.date_time),
    upiId: r.upi_id ? String(r.upi_id) : undefined,
    targetAgentId: r.target_agent_id ? String(r.target_agent_id) : undefined,
    note: r.note ? String(r.note) : undefined,
  }));

  const linkedUpis: LinkedUpi[] = (upiRows || []).map((r) => ({
    id: String(r.id),
    upiId: String(r.upi_id),
    channelType: r.channel_type as 'buy' | 'sell',
    label: String(r.label),
    partnerId: r.partner_id ? String(r.partner_id) : undefined,
    active: Boolean(r.active),
    addedAt: String(r.added_at),
  }));

  const teamMembers: TeamMember[] = (teamRows || []).map((r) => ({
    id: String(r.id),
    agentId: String(r.agent_id),
    phoneMasked: String(r.phone_masked),
    joinedAt: String(r.joined_at),
    todayBuy: Number(r.today_buy ?? 0),
    commissionEarned: Number(r.commission_earned ?? 0),
  }));

  return { account, orders, linkedUpis, teamMembers };
}

interface AuthedRequest extends Request {
  userId?: string;
  accessToken?: string;
  authMode?: 'supabase' | 'local';
}

interface LocalUserRecord {
  userId: string;
  phone: string;
  passwordHash: string;
  account: MaxPayAccount;
  orders: MaxPayOrder[];
  linkedUpis: LinkedUpi[];
  teamMembers: TeamMember[];
  createdAt: string;
  lastLoginAt: string;
}

const LOCAL_USERS_FILE = path.join(__dirname, '.maxpay-users.json');
const localUsers = new Map<string, LocalUserRecord>();
const localUsersByPhone = new Map<string, string>();
const localSessions = new Map<string, { userId: string; expiresAt: number }>();
const localAuthRateLimits = new Map<
  string,
  { count: number; resetAt: number }
>();
const LOCAL_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = parts[1];
  const expectedHex = parts[2];
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function loadLocalUsers(): void {
  try {
    if (!fs.existsSync(LOCAL_USERS_FILE)) return;
    const raw = fs.readFileSync(LOCAL_USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { users?: LocalUserRecord[] };
    if (!Array.isArray(parsed.users)) return;
    localUsers.clear();
    localUsersByPhone.clear();
    for (const u of parsed.users) {
      if (!u || !u.userId || !u.phone || !u.passwordHash || !u.account) continue;
      const sanitized: LocalUserRecord = {
        ...u,
        account: { ...u.account, password: '' },
        orders: Array.isArray(u.orders) ? u.orders.slice(0, 300) : [],
        linkedUpis: Array.isArray(u.linkedUpis) ? u.linkedUpis : [],
        teamMembers: Array.isArray(u.teamMembers) ? u.teamMembers : [],
      };
      localUsers.set(sanitized.userId, sanitized);
      localUsersByPhone.set(sanitized.phone, sanitized.userId);
    }
  } catch {
    // Ignore corrupted store
  }
}

function saveLocalUsers(): void {
  try {
    const payload = JSON.stringify({
      users: Array.from(localUsers.values()).map((u) => ({
        ...u,
        account: { ...u.account, password: '' },
        orders: u.orders.slice(0, 300),
      })),
    });
    const tmp = `${LOCAL_USERS_FILE}.tmp`;
    fs.writeFileSync(tmp, payload, { mode: 0o600 });
    fs.renameSync(tmp, LOCAL_USERS_FILE);
  } catch {
    // Ignore write failure in read-only env
  }
}

loadLocalUsers();

function buildLocalUserBundle(u: LocalUserRecord) {
  return {
    account: { ...u.account, password: '' },
    orders: u.orders,
    linkedUpis: u.linkedUpis,
    teamMembers: u.teamMembers,
  };
}

function issueLocalSessionToken(userId: string): string {
  const now = Date.now();
  for (const [k, v] of localSessions.entries()) {
    if (v.expiresAt <= now) localSessions.delete(k);
  }
  const token = `lcl_${crypto.randomBytes(32).toString('base64url')}`;
  localSessions.set(token, { userId, expiresAt: now + LOCAL_SESSION_TTL_MS });
  return token;
}

function revokeLocalSessionsForKeys(keys: Set<string>): void {
  for (const [tok, sess] of localSessions.entries()) {
    const u = localUsers.get(sess.userId);
    if (
      keys.has(sess.userId) ||
      (u && (keys.has(u.phone) || keys.has(u.account.agentId)))
    ) {
      localSessions.delete(tok);
    }
  }
}

function isOriginMatchingHost(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    return originHost === host;
  } catch {
    return false;
  }
}

function checkLocalAuthRateLimit(ipKey: string, maxAttempts = 25): boolean {
  const now = Date.now();
  const bucket = localAuthRateLimits.get(ipKey);
  if (bucket && bucket.resetAt > now && bucket.count >= maxAttempts) {
    return false;
  }
  localAuthRateLimits.set(ipKey, {
    count: bucket && bucket.resetAt > now ? bucket.count + 1 : 1,
    resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + 10 * 60 * 1000,
  });
  return true;
}

function formatLocalNowDateTime(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function sanitizeSafeProofImage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (
    /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
    trimmed.length <= 450_000
  ) {
    return trimmed;
  }
  return undefined;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === 'https';
}

function buildCookieString(
  name: string,
  value: string,
  maxAgeSeconds: number,
  https: boolean
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

function setSessionCookies(
  req: Request,
  res: Response,
  accessToken: string,
  refreshToken?: string
): void {
  const https = isHttpsRequest(req);
  const cookies = [
    buildCookieString('maxpay_access', accessToken, 60 * 60 * 24 * 7, https),
  ];
  if (refreshToken) {
    cookies.push(
      buildCookieString('maxpay_refresh', refreshToken, 60 * 60 * 24 * 30, https)
    );
  }
  res.setHeader('Set-Cookie', cookies);
}

function clearSessionCookies(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  res.setHeader('Set-Cookie', [
    buildCookieString('maxpay_access', '', 0, https),
    buildCookieString('maxpay_refresh', '', 0, https),
  ]);
}

async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const isCookieAuth = !bearerToken;

  // Verify CSRF origin on cookie-authenticated mutations
  if (
    isCookieAuth &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !isOriginMatchingHost(req)
  ) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }

  const sb = getAdminClient();
  const authClient = createEphemeralAuthClient();
  if (!sb || !authClient) {
    const localToken = bearerToken || cookies.maxpay_access || '';
    if (localToken && localToken.startsWith('lcl_')) {
      const sess = localSessions.get(localToken);
      if (sess && sess.expiresAt > Date.now()) {
        const u = localUsers.get(sess.userId);
        if (u) {
          req.userId = u.userId;
          req.accessToken = localToken;
          req.authMode = 'local';
          next();
          return;
        }
      }
      localSessions.delete(localToken);
    }
    clearSessionCookies(req, res);
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  let token = bearerToken || cookies.maxpay_access || '';

  if (token) {
    const { data, error } = await sb.auth.getUser(token);
    if (!error && data.user) {
      req.userId = data.user.id;
      req.accessToken = token;
      req.authMode = 'supabase';
      next();
      return;
    }
  }

  if (cookies.maxpay_refresh) {
    const { data: refreshed, error: refreshErr } =
      await authClient.auth.refreshSession({
        refresh_token: cookies.maxpay_refresh,
      });
    if (!refreshErr && refreshed.session && refreshed.user) {
      token = refreshed.session.access_token;
      setSessionCookies(
        req,
        res,
        refreshed.session.access_token,
        refreshed.session.refresh_token
      );
      req.userId = refreshed.user.id;
      req.accessToken = token;
      req.authMode = 'supabase';
      next();
      return;
    }
  }

  clearSessionCookies(req, res);
  res.status(401).json({ error: 'Authentication required.' });
}

async function verifySupabaseAdminAtBoot(): Promise<void> {
  const sb = getAdminClient();
  if (!sb) return;
  try {
    const { error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (error && /invalid api key|not allowed|unauthorized|forbidden/i.test(error.message)) {
      isSupabaseBackendConfigured = false;
      adminClient = null;
      console.warn(
        '[MaxPay] SUPABASE_SECRET_KEY was rejected by Supabase; using local mode until a valid sb_secret_... key is saved in Secrets.'
      );
    }
  } catch {
    // Keep configured flag on transient network error
  }
}

async function startServer() {
  await verifySupabaseAdminAtBoot();
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const geminiApiKey = cleanEnv(process.env.GEMINI_API_KEY);
  const geminiAi = geminiApiKey
    ? new GoogleGenAI({
        apiKey: geminiApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;
  const proofVerifyRateLimits = new Map<
    string,
    { count: number; resetAt: number }
  >();

  // Route-level JSON parser for payment proof verification & event proof thumbnail
  app.post(
    '/api/verify-payment-proof',
    express.json({ limit: '4mb' }),
    async (req: Request, res: Response) => {
      const ipKey = req.ip || 'unknown';
      const now = Date.now();
      const bucket = proofVerifyRateLimits.get(ipKey);
      if (bucket && bucket.resetAt > now && bucket.count >= 20) {
        res.status(429).json({
          ok: false,
          verified: false,
          error: 'Too many verification attempts. Please wait a minute and try again.',
        });
        return;
      }
      proofVerifyRateLimits.set(ipKey, {
        count: bucket && bucket.resetAt > now ? bucket.count + 1 : 1,
        resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + 60000,
      });

      const expectedAmount = Number(req.body?.expectedAmount);
      const enteredAmount = Number(req.body?.enteredAmount);
      const rawUtr = String(req.body?.enteredUtr ?? '');
      const enteredUtr = rawUtr.replace(/[\s\-_]/g, '').toUpperCase();
      const imageDataUrl =
        typeof req.body?.imageDataUrl === 'string'
          ? req.body.imageDataUrl.trim()
          : '';

      if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) {
        res.status(400).json({
          ok: false,
          verified: false,
          error: 'Invalid order amount.',
        });
        return;
      }

      if (
        !Number.isFinite(enteredAmount) ||
        Math.abs(enteredAmount - expectedAmount) > 0.01
      ) {
        res.json({
          ok: true,
          verified: false,
          reason: 'amount_mismatch',
          message: `Amount match nahi hua! Order amount ₹${expectedAmount} hai, isliye bilkul ₹${expectedAmount} dalein.`,
        });
        return;
      }

      if (enteredUtr.length < 6 || enteredUtr.length > 26 || !/^[A-Z0-9]+$/.test(enteredUtr)) {
        res.json({
          ok: true,
          verified: false,
          reason: 'invalid_utr',
          message: 'Sahi UTR / Reference number dalein (6–26 letters/digits, jo screenshot me dikh raha hai).',
        });
        return;
      }

      const match = imageDataUrl.match(
        /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );
      if (!match || match[2].length > 3_500_000) {
        res.status(400).json({
          ok: false,
          verified: false,
          error: 'Valid JPG, PNG, or WEBP payment screenshot upload karein.',
        });
        return;
      }
      const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
      const base64Data = match[2];

      if (!geminiAi) {
        res.status(503).json({
          ok: false,
          verified: false,
          error: 'Payment screenshot verification service is currently unavailable. Please contact support.',
        });
        return;
      }

      try {
        const interaction = await geminiAi.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are a strict Indian UPI & bank payment receipt reader. Read the uploaded image carefully and extract exact facts only. Do not guess or invent numbers. Include every visible payment/transfer amount in detectedAmounts and every visible UTR, UPI Ref No, Bank Ref, RRN, or Transaction Reference number in detectedUtrs (strip spaces/hyphens inside IDs). Set isPaymentScreenshot=true only if the image is a genuine payment confirmation/receipt screen (PhonePe, Google Pay, Paytm, BHIM, bank transfer, etc.). Set paymentStatus to "success", "pending", "failed", or "unknown".',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: 'Extract isPaymentScreenshot, paymentStatus, primaryAmount (number), detectedAmounts (number[]), detectedUtrs (string[]), and a short summary from this payment receipt image.',
            },
          ],
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                isPaymentScreenshot: { type: 'boolean' },
                paymentStatus: { type: 'string' },
                primaryAmount: { type: 'number' },
                detectedAmounts: { type: 'array', items: { type: 'number' } },
                detectedUtrs: { type: 'array', items: { type: 'string' } },
                summary: { type: 'string' },
              },
              required: [
                'isPaymentScreenshot',
                'paymentStatus',
                'primaryAmount',
                'detectedAmounts',
                'detectedUtrs',
                'summary',
              ],
            },
          },
        });

        const rawJson = (interaction.output_text || '{}').trim();
        let parsed: {
          isPaymentScreenshot?: boolean;
          paymentStatus?: string;
          primaryAmount?: number;
          detectedAmounts?: number[];
          detectedUtrs?: string[];
          summary?: string;
        } = {};
        try {
          parsed = JSON.parse(rawJson);
        } catch {
          res.status(502).json({
            ok: false,
            verified: false,
            error: 'Screenshot clear read nahi ho paya. Saaf screenshot upload karke dubara try karein.',
          });
          return;
        }

        const isPaymentShot = Boolean(parsed.isPaymentScreenshot);
        const paymentStatus = String(parsed.paymentStatus || 'unknown').toLowerCase();
        const detectedAmounts: number[] = Array.isArray(parsed.detectedAmounts)
          ? parsed.detectedAmounts
              .map((n) => Number(n))
              .filter((n) => Number.isFinite(n) && n > 0)
          : [];
        if (
          Number.isFinite(Number(parsed.primaryAmount)) &&
          Number(parsed.primaryAmount) > 0
        ) {
          detectedAmounts.push(Number(parsed.primaryAmount));
        }

        const normalizedDetectedUtrs = Array.isArray(parsed.detectedUtrs)
          ? parsed.detectedUtrs
              .map((u) => String(u ?? '').replace(/[\s\-_]/g, '').toUpperCase())
              .filter((u) => u.length >= 6)
          : [];

        if (!isPaymentShot) {
          res.json({
            ok: true,
            verified: false,
            reason: 'not_payment_screenshot',
            message:
              'Yeh valid payment screenshot nahi lag raha. Sahi UPI/Bank payment success screenshot upload karein.',
          });
          return;
        }

        if (paymentStatus === 'failed') {
          res.json({
            ok: true,
            verified: false,
            reason: 'payment_failed',
            message:
              'Screenshot me payment FAILED dikh raha hai. Sirf successful payment ka screenshot upload karein.',
          });
          return;
        }

        const amountMatched = detectedAmounts.some(
          (amt) => Math.abs(amt - expectedAmount) <= 0.01
        );
        if (!amountMatched) {
          const foundLabel =
            detectedAmounts.length > 0
              ? `Screenshot me ₹${detectedAmounts[0]} dikh raha hai`
              : 'Screenshot me exact amount clear nahi mila';
          res.json({
            ok: true,
            verified: false,
            reason: 'amount_mismatch',
            message: `Amount match nahi hua! ${foundLabel}, lekin order ₹${expectedAmount} ka hai. Exact ₹${expectedAmount} ka sahi screenshot upload karein.`,
          });
          return;
        }

        const utrMatched = normalizedDetectedUtrs.some((u) => u === enteredUtr);
        if (!utrMatched) {
          const utrHint =
            normalizedDetectedUtrs.length > 0
              ? 'Entered UTR screenshot ke UTR number se match nahi kar raha.'
              : 'Screenshot me UTR / Ref number clear nahi dikh raha. Poora UTR dikhne wala saaf screenshot upload karein.';
          res.json({
            ok: true,
            verified: false,
            reason: 'utr_mismatch',
            message: `UTR match nahi hua! ${utrHint}`,
          });
          return;
        }

        res.json({
          ok: true,
          verified: true,
          matchedAmount: expectedAmount,
          matchedUtr: enteredUtr,
          paymentStatus,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Verification failed';
        const status =
          msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
            ? 429
            : msg.includes('403') || msg.includes('API_KEY_INVALID')
            ? 403
            : 502;
        res.status(status).json({
          ok: false,
          verified: false,
          error:
            status === 429
              ? 'Verification limit reached right now. Please try again in a few seconds.'
              : 'Screenshot verify karte waqt error aaya. Please dubara try karein.',
        });
      }
    }
  );

  app.use('/api/events', express.json({ limit: '256kb' }));
  app.use('/api/orders', express.json({ limit: '512kb' }));
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/status', (_req: Request, res: Response) => {
    res.json({
      supabaseConfigured: isSupabaseBackendConfigured,
      serverAuthReady: true,
    });
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    if (!checkLocalAuthRateLimit(req.ip || 'unknown', 25)) {
      res.status(429).json({
        error: 'Too many requests. Please wait a few minutes and try again.',
      });
      return;
    }
    const sb = getAdminClient();
    const authClient = createEphemeralAuthClient();
    if (!sb || !authClient) {
      const phone = normalizePhone(req.body?.phone);
      const password = String(req.body?.password ?? '');
      const upiId = String(req.body?.upiId ?? '').trim().slice(0, 100);
      const invitedBy = String(req.body?.invitedBy ?? '').trim().slice(0, 32);

      if (!/^\d{10}$/.test(phone)) {
        res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res
          .status(400)
          .json({ error: 'Password must be between 6 and 128 characters.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+$/.test(upiId) || upiId.length < 5) {
        res
          .status(400)
          .json({ error: 'Enter a valid UPI ID (e.g. 98xxxx@ybl).' });
        return;
      }
      if (localUsersByPhone.has(phone)) {
        res.status(409).json({
          error: 'This phone number is already registered. Please login.',
        });
        return;
      }
      if (blockedKeys.has(phone) || blockedKeys.has(upiId.toLowerCase())) {
        res.status(403).json({
          error: 'This phone number or UPI ID is blocked by admin.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const todayDate = nowIso.slice(0, 10);
      const baseTs = Date.now();
      const userId = `lcl_${crypto.randomUUID()}`;
      const newAgentId = String(
        232000000 + Math.floor(10000 + Math.random() * 89999)
      );
      const personalInviteCode = crypto.randomBytes(4).toString('hex');

      const newAccount: MaxPayAccount = {
        ...INITIAL_ACCOUNT,
        phone,
        password: '',
        agentId: newAgentId,
        upiId,
        inviteCode: personalInviteCode,
        invitedBy,
        baseRewardPct: adminSiteSettings.defaultRewardPct,
      };
      const initialUpis: LinkedUpi[] = [
        {
          id: `UPI-${baseTs}-buy`,
          upiId,
          channelType: 'buy',
          label: 'Primary UPI',
          active: true,
          addedAt: todayDate,
        },
        {
          id: `UPI-${baseTs}-sell`,
          upiId,
          channelType: 'sell',
          label: 'Primary UPI',
          active: true,
          addedAt: todayDate,
        },
      ];

      const record: LocalUserRecord = {
        userId,
        phone,
        passwordHash: hashPasswordScrypt(password),
        account: newAccount,
        orders: [],
        linkedUpis: initialUpis,
        teamMembers: [],
        createdAt: formatActivityTimestamp(),
        lastLoginAt: formatActivityTimestamp(),
      };

      localUsers.set(userId, record);
      localUsersByPhone.set(phone, userId);

      // Link referral if a matching inviteCode exists
      if (invitedBy) {
        const cleanCode = invitedBy.toLowerCase();
        for (const ref of localUsers.values()) {
          if (
            ref.userId !== userId &&
            ref.account.inviteCode.toLowerCase() === cleanCode
          ) {
            ref.teamMembers.unshift({
              id: `TM-${baseTs}-${newAgentId.slice(-4)}`,
              agentId: newAgentId,
              phoneMasked: maskPhoneNumber(phone),
              phoneFull: phone,
              upiId,
              joinedAt: todayDate,
              lastLoginAt: record.lastLoginAt,
              todayBuy: 0,
              commissionEarned: 0,
            });
            ref.account.teamCount = ref.teamMembers.length;
            break;
          }
        }
      }

      saveLocalUsers();
      recordAdminEvent({
        kind: 'register',
        badge: 'REGISTER',
        phone,
        agentId: newAgentId,
        userUpi: upiId || 'Not Linked',
        description: 'New agent account registered successfully.',
        accountInfo: upiId ? `UPI: ${upiId}` : 'No UPI linked',
      });
      const existingAdminAgent = adminLocalAgents.find(
        (a) => a.phone === phone || a.agentId === newAgentId
      );
      if (!existingAdminAgent) {
        adminLocalAgents.unshift({
          userId,
          agentId: newAgentId,
          phone,
          upiId,
          inviteCode: personalInviteCode,
          invitedBy,
          balance: 0,
          todayProfit: 0,
          totalProfit: 0,
          baseRewardPct: newAccount.baseRewardPct,
          autoSelling: false,
          sellFasterEnabled: false,
          minOrderSize: newAccount.minOrderSize,
          maxOrderSize: newAccount.maxOrderSize,
          spentTotal: 0,
          bonusTotal: 0,
          dailyBuyProgress: 0,
          teamCount: 0,
          totalBuyAmount: 0,
          totalBuyCount: 0,
          totalSellAmount: 0,
          createdAt: record.createdAt,
          lastLoginAt: record.lastLoginAt,
        });
        saveAdminState();
      }

      const token = issueLocalSessionToken(userId);
      setSessionCookies(req, res, token);
      res.status(201).json({
        configured: true,
        token,
        bundle: buildLocalUserBundle(record),
      });
      return;
    }
    if (isProjectRefMismatch) {
      res.status(400).json({
        error:
          'SUPABASE_SECRET_KEY in AI Studio Secrets belongs to an old project. Replace it with the Secret key (sb_secret_...) for project lepeniecsgsxvezaljcc and reload.',
      });
      return;
    }

    const phone = normalizePhone(req.body?.phone);
    const password = String(req.body?.password ?? '');
    const upiId = String(req.body?.upiId ?? '').trim();
    const invitedBy = String(req.body?.invitedBy ?? '').trim().slice(0, 32);

    if (!/^\d{10}$/.test(phone)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res
        .status(400)
        .json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }
    if (!upiId.includes('@') || upiId.length < 5 || upiId.length > 100) {
      res
        .status(400)
        .json({ error: 'Enter a valid UPI ID (e.g. 98xxxx@ybl).' });
      return;
    }

    try {
      const { data: existingPhone } = await sb
        .from('maxpay_accounts')
        .select('user_id')
        .eq('phone', phone)
        .maybeSingle();

      if (existingPhone) {
        res.status(409).json({
          error: 'This phone number is already registered. Please login.',
        });
        return;
      }

      const newAgentId = String(
        232000000 + Math.floor(10000 + Math.random() * 89999)
      );
      const personalInviteCode = Math.random().toString(36).slice(2, 10);
      const authEmail = phoneToAuthEmail(phone);

      let userId = '';
      let accessToken = '';
      let usedAdminCreate = false;

      if (SUPABASE_KEY_KIND !== 'public') {
        const { data: created, error: createErr } =
          await sb.auth.admin.createUser({
            email: authEmail,
            password,
            email_confirm: true,
            user_metadata: {
              phone,
              agent_id: newAgentId,
            },
          });

        if (!createErr && created.user) {
          userId = created.user.id;
          usedAdminCreate = true;
        } else if (createErr) {
          const msg = createErr.message || 'Registration failed.';
          if (/invalid api key|not allowed|unauthorized|forbidden/i.test(msg)) {
            isSupabaseBackendConfigured = false;
            adminClient = null;
            res.status(503).json({ configured: false });
            return;
          }
          const status = /already/i.test(msg) ? 409 : 400;
          res.status(status).json({
            error: /already/i.test(msg)
              ? 'This phone number is already registered. Please login.'
              : msg,
          });
          return;
        }
      }

      if (!userId) {
        const { data: signUpData, error: signUpErr } =
          await authClient.auth.signUp({
            email: authEmail,
            password,
            options: {
              data: {
                phone,
                agent_id: newAgentId,
              },
            },
          });

        const signUpMsg = signUpErr?.message || '';
        const alreadyRegistered =
          /already/i.test(signUpMsg) ||
          (signUpData.user &&
            Array.isArray(signUpData.user.identities) &&
            signUpData.user.identities.length === 0);

        if (alreadyRegistered) {
          res.status(409).json({
            error: 'This phone number is already registered. Please login.',
          });
          return;
        }

        if (signUpErr || !signUpData.user || !signUpData.session?.access_token) {
          const needsSecretKey =
            /not allowed|rate limit|confirm/i.test(signUpMsg) ||
            !signUpData.session?.access_token;
          res.status(400).json({
            error: needsSecretKey
              ? 'Please set SUPABASE_SECRET_KEY in AI Studio Secrets to your Supabase Secret key (sb_secret_...), not the Publishable/Anon key, and reload.'
              : signUpMsg || 'Registration failed.',
          });
          return;
        }

        userId = signUpData.user.id;
        accessToken = signUpData.session.access_token;
      }

      const dbClient = accessToken
        ? createUserScopedClient(accessToken) || sb
        : sb;

      const newAccount: MaxPayAccount = {
        ...INITIAL_ACCOUNT,
        phone,
        password: '',
        agentId: newAgentId,
        upiId,
        inviteCode: personalInviteCode,
        invitedBy,
      };

      const { error: accErr } = await dbClient
        .from('maxpay_accounts')
        .upsert(accountToDbRow(userId, newAccount), { onConflict: 'user_id' });

      if (accErr) {
        if (usedAdminCreate) {
          await sb.auth.admin.deleteUser(userId);
        }
        res.status(500).json({ error: accErr.message });
        return;
      }

      const todayDate = new Date().toISOString().slice(0, 10);
      const baseTs = Date.now();
      const initialUpis: LinkedUpi[] = [
        {
          id: `UPI-${baseTs}-buy`,
          upiId,
          channelType: 'buy',
          label: 'Primary UPI',
          active: true,
          addedAt: todayDate,
        },
        {
          id: `UPI-${baseTs}-sell`,
          upiId,
          channelType: 'sell',
          label: 'Primary UPI',
          active: true,
          addedAt: todayDate,
        },
      ];

      const { error: upiErr } = await dbClient.from('maxpay_linked_upis').upsert(
        initialUpis.map((u) => ({
          id: u.id,
          user_id: userId,
          agent_id: newAgentId,
          upi_id: u.upiId,
          channel_type: u.channelType,
          label: u.label,
          partner_id: null,
          active: u.active,
          added_at: u.addedAt,
        })),
        { onConflict: 'id' }
      );

      if (upiErr) {
        if (usedAdminCreate) {
          await sb.auth.admin.deleteUser(userId);
        }
        res.status(500).json({ error: upiErr.message });
        return;
      }

      if (invitedBy) {
        if (usedAdminCreate && SUPABASE_KEY_KIND !== 'public') {
          const { data: referrer } = await sb
            .from('maxpay_accounts')
            .select('user_id, team_count')
            .eq('invite_code', invitedBy)
            .neq('user_id', userId)
            .maybeSingle();

          if (referrer?.user_id) {
            await sb.from('maxpay_team_members').insert({
              id: `TM-${Date.now()}-${userId.slice(0, 4)}`,
              referrer_user_id: referrer.user_id,
              referred_user_id: userId,
              agent_id: newAgentId,
              phone_masked: maskPhoneNumber(phone),
              joined_at: todayDate,
              today_buy: 0,
              commission_earned: 0,
            });

            await sb
              .from('maxpay_accounts')
              .update({
                team_count: Number(referrer.team_count ?? 0) + 1,
                updated_at: new Date().toISOString(),
              })
              .eq('user_id', referrer.user_id);
          }
        } else if (accessToken) {
          await dbClient.rpc('register_referral', {
            p_invite_code: invitedBy,
            p_new_agent_id: newAgentId,
            p_new_phone: phone,
          });
        }
      }

      let refreshToken = '';
      if (!accessToken) {
        const { data: signInData, error: signInErr } =
          await authClient.auth.signInWithPassword({
            email: authEmail,
            password,
          });

        if (signInErr || !signInData.session) {
          res.status(500).json({
            error: signInErr?.message || 'Account created, please log in.',
          });
          return;
        }
        accessToken = signInData.session.access_token;
        refreshToken = signInData.session.refresh_token;
      }

      recordAdminEvent({
        kind: 'register',
        badge: 'REGISTER',
        phone,
        agentId: newAgentId,
        userUpi: upiId || 'Not Linked',
        description: 'New agent account registered successfully.',
        accountInfo: upiId ? `UPI: ${upiId}` : 'No UPI linked',
      });
      setSessionCookies(req, res, accessToken, refreshToken);
      res.status(201).json({
        configured: true,
        token: accessToken,
        bundle: {
          account: newAccount,
          orders: [],
          linkedUpis: initialUpis,
          teamMembers: [],
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Registration failed.',
      });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    if (!checkLocalAuthRateLimit(req.ip || 'unknown', 30)) {
      res.status(429).json({
        error: 'Too many login attempts. Please wait a few minutes.',
      });
      return;
    }
    const sb = getAdminClient();
    const authClient = createEphemeralAuthClient();
    if (!sb || !authClient) {
      const phone = normalizePhone(req.body?.phone);
      const password = String(req.body?.password ?? '');
      if (!/^\d{10}$/.test(phone) || password.length < 4) {
        res
          .status(400)
          .json({ error: 'Enter a valid 10-digit phone number and password.' });
        return;
      }

      const userId = localUsersByPhone.get(phone);
      const record = userId ? localUsers.get(userId) : undefined;
      if (!record) {
        res.status(401).json({
          error: 'Account not found. Please register first.',
        });
        return;
      }
      if (!verifyPasswordScrypt(password, record.passwordHash)) {
        res.status(401).json({
          error: 'Incorrect password. Please check and try again.',
        });
        return;
      }
      if (
        blockedKeys.has(record.userId) ||
        blockedKeys.has(record.phone) ||
        blockedKeys.has(record.account.agentId)
      ) {
        res
          .status(403)
          .json({ error: 'This account has been blocked by admin.' });
        return;
      }

      record.lastLoginAt = formatActivityTimestamp();
      saveLocalUsers();
      recordAdminEvent({
        kind: 'login',
        badge: 'LOGIN',
        phone: record.phone,
        agentId: record.account.agentId,
        userUpi: record.account.upiId || 'Not Linked',
        description: 'Agent logged in to MaxPay Pro.',
        accountInfo: `Agent ID: ${record.account.agentId}`,
      });
      const adminAgent = adminLocalAgents.find(
        (a) => a.phone === record.phone || a.agentId === record.account.agentId
      );
      if (adminAgent) {
        adminAgent.lastLoginAt = record.lastLoginAt;
        saveAdminState();
      }

      const token = issueLocalSessionToken(record.userId);
      setSessionCookies(req, res, token);
      res.json({
        configured: true,
        token,
        bundle: buildLocalUserBundle(record),
      });
      return;
    }
    if (isProjectRefMismatch) {
      res.status(400).json({
        error:
          'SUPABASE_SECRET_KEY in AI Studio Secrets belongs to an old project. Replace it with the Secret key (sb_secret_...) for project lepeniecsgsxvezaljcc and reload.',
      });
      return;
    }

    const phone = normalizePhone(req.body?.phone);
    const password = String(req.body?.password ?? '');

    if (!/^\d{10}$/.test(phone) || password.length < 4) {
      res
        .status(400)
        .json({ error: 'Enter a valid 10-digit phone number and password.' });
      return;
    }

    if (blockedKeys.has(phone)) {
      res
        .status(403)
        .json({ error: 'This account has been blocked by admin.' });
      return;
    }

    try {
      const { data, error } = await authClient.auth.signInWithPassword({
        email: phoneToAuthEmail(phone),
        password,
      });

      if (error || !data.user || !data.session) {
        const msg = error?.message || '';
        if (/invalid api key/i.test(msg)) {
          isSupabaseBackendConfigured = false;
          adminClient = null;
          res.status(503).json({ configured: false });
          return;
        }
        res.status(401).json({
          error: 'Invalid phone number or password.',
        });
        return;
      }

      const db = getDbClient(data.session.access_token);
      if (!db) {
        res.status(503).json({ configured: false });
        return;
      }
      let bundle = await fetchUserBundle(db, data.user.id);
      if (!bundle) {
        const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
        const recoveredAgentId =
          String(meta.agent_id || '').trim() ||
          String(232000000 + Math.floor(10000 + Math.random() * 89999));
        const recoveredAccount: MaxPayAccount = {
          ...INITIAL_ACCOUNT,
          phone,
          password: '',
          agentId: recoveredAgentId,
          upiId: `${phone}@upi`,
          inviteCode: Math.random().toString(36).slice(2, 10),
          invitedBy: '',
        };
        await db
          .from('maxpay_accounts')
          .upsert(accountToDbRow(data.user.id, recoveredAccount), {
            onConflict: 'user_id',
          });
        bundle = (await fetchUserBundle(db, data.user.id)) || {
          account: recoveredAccount,
          orders: [],
          linkedUpis: [],
          teamMembers: [],
        };
      }

      if (
        blockedKeys.has(data.user.id) ||
        blockedKeys.has(bundle.account.phone) ||
        blockedKeys.has(bundle.account.agentId)
      ) {
        res
          .status(403)
          .json({ error: 'This account has been blocked by admin.' });
        return;
      }

      recordAdminEvent({
        kind: 'login',
        badge: 'LOGIN',
        phone: bundle.account.phone || phone,
        agentId: bundle.account.agentId,
        userUpi: bundle.account.upiId || 'Not Linked',
        description: 'Agent logged in to MaxPay Pro.',
        accountInfo: `Agent ID: ${bundle.account.agentId}`,
      });

      setSessionCookies(
        req,
        res,
        data.session.access_token,
        data.session.refresh_token
      );
      res.json({
        configured: true,
        token: data.session.access_token,
        bundle,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Login failed.',
      });
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const token = bearerToken || cookies.maxpay_access || '';
    if (token && token.startsWith('lcl_')) {
      localSessions.delete(token);
    }
    const sb = getAdminClient();
    if (sb && token && !token.startsWith('lcl_')) {
      try {
        await sb.auth.admin.signOut(token);
      } catch {
        // Ignore signOut errors; cookies are cleared regardless
      }
    }
    clearSessionCookies(req, res);
    res.json({ ok: true });
  });

  app.get(
    '/api/session',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u || !req.accessToken) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        if (
          blockedKeys.has(u.userId) ||
          blockedKeys.has(u.phone) ||
          blockedKeys.has(u.account.agentId)
        ) {
          localSessions.delete(req.accessToken);
          clearSessionCookies(req, res);
          res.status(403).json({ error: 'This account has been blocked by admin.' });
          return;
        }
        res.json({
          configured: true,
          token: req.accessToken,
          bundle: buildLocalUserBundle(u),
        });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId || !req.accessToken) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const bundle = await fetchUserBundle(sb, req.userId);
      if (!bundle) {
        res.status(404).json({ error: 'Account profile not found.' });
        return;
      }
      res.json({ configured: true, token: req.accessToken, bundle });
    }
  );

  app.patch(
    '/api/account',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        if (typeof req.body?.autoSelling === 'boolean') {
          u.account.autoSelling = req.body.autoSelling;
        }
        if (typeof req.body?.sellFasterEnabled === 'boolean') {
          u.account.sellFasterEnabled = req.body.sellFasterEnabled;
        }
        if (
          req.body?.minOrderSize !== undefined &&
          req.body?.maxOrderSize !== undefined
        ) {
          const minVal = Math.max(
            100,
            Math.floor(Number(req.body.minOrderSize) || 100)
          );
          const maxVal = Math.max(
            minVal,
            Math.min(500000, Math.floor(Number(req.body.maxOrderSize) || 100000))
          );
          u.account.minOrderSize = minVal;
          u.account.maxOrderSize = maxVal;
        }
        saveLocalUsers();
        const adminAgent = adminLocalAgents.find(
          (a) => a.userId === u.userId || a.phone === u.phone
        );
        if (adminAgent) {
          adminAgent.autoSelling = u.account.autoSelling;
          adminAgent.sellFasterEnabled = u.account.sellFasterEnabled;
          adminAgent.minOrderSize = u.account.minOrderSize;
          adminAgent.maxOrderSize = u.account.maxOrderSize;
          saveAdminState();
        }
        res.json({ account: { ...u.account, password: '' } });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      if (typeof req.body?.autoSelling === 'boolean') {
        patch.auto_selling = req.body.autoSelling;
      }
      if (typeof req.body?.sellFasterEnabled === 'boolean') {
        patch.sell_faster_enabled = req.body.sellFasterEnabled;
      }
      if (
        req.body?.minOrderSize !== undefined &&
        req.body?.maxOrderSize !== undefined
      ) {
        const minVal = Math.max(
          100,
          Math.floor(Number(req.body.minOrderSize) || 100)
        );
        const maxVal = Math.max(
          minVal,
          Math.min(500000, Math.floor(Number(req.body.maxOrderSize) || 100000))
        );
        patch.min_order_size = minVal;
        patch.max_order_size = maxVal;
      }

      const { data: updated, error } = await sb
        .from('maxpay_accounts')
        .update(patch)
        .eq('user_id', req.userId)
        .select('*')
        .single();

      if (error || !updated) {
        res.status(400).json({ error: error?.message || 'Update failed.' });
        return;
      }

      res.json({ account: mapAccountRow(updated as Record<string, unknown>) });
    }
  );

  app.post(
    '/api/orders',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        const type = String(req.body?.type ?? '');
        const channel = String(req.body?.channel ?? '').trim().slice(0, 80);
        const amount = Number(req.body?.amount ?? 0);
        const rawStatus = String(req.body?.status ?? 'Completed');
        const upiId = req.body?.upiId
          ? String(req.body.upiId).trim().slice(0, 120)
          : undefined;
        const targetAgentId = req.body?.targetAgentId
          ? String(req.body.targetAgentId).trim().slice(0, 24)
          : undefined;
        const utr = req.body?.utr
          ? String(req.body.utr).trim().slice(0, 40)
          : undefined;
        const bankRef = req.body?.bankRef
          ? String(req.body.bankRef).trim().slice(0, 160)
          : undefined;
        const proofDataUrl = sanitizeSafeProofImage(req.body?.proofDataUrl);

        if (!['buy', 'sell', 'transfer'].includes(type)) {
          res.status(400).json({ error: 'Invalid order type.' });
          return;
        }
        if (!channel) {
          res.status(400).json({ error: 'Channel is required.' });
          return;
        }
        if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
          res.status(400).json({ error: 'Invalid order amount.' });
          return;
        }
        if (
          blockedKeys.has(u.userId) ||
          blockedKeys.has(u.phone) ||
          blockedKeys.has(u.account.agentId) ||
          (upiId && blockedKeys.has(upiId.toLowerCase()))
        ) {
          res
            .status(403)
            .json({ error: 'Your account or UPI is blocked from placing orders.' });
          return;
        }

        const status: 'Completed' | 'Cancelled' =
          type === 'buy' && rawStatus === 'Cancelled' ? 'Cancelled' : 'Completed';

        if (type === 'sell') {
          const hasMatchingUpi = u.linkedUpis.some(
            (item) =>
              item.channelType === 'sell' &&
              item.active &&
              (!upiId || item.upiId === upiId)
          );
          const sellValidation = validateSellOrderRequest({
            amount,
            balance: u.account.balance,
            minOrderSize: u.account.minOrderSize,
            maxOrderSize: u.account.maxOrderSize,
            hasActiveSellUpi: hasMatchingUpi,
          });
          if (!sellValidation.ok) {
            res.status(400).json({ error: sellValidation.error });
            return;
          }
        }
        if (type === 'transfer') {
          const trfValidation = validateTransferRequest({
            targetAgentId: targetAgentId || '',
            amount,
            balance: u.account.balance,
          });
          if (!trfValidation.ok) {
            res.status(400).json({ error: trfValidation.error });
            return;
          }
          if (targetAgentId === u.account.agentId) {
            res
              .status(400)
              .json({ error: 'Cannot transfer to your own Agent ID.' });
            return;
          }
        }

        const rewardPct = type === 'transfer' ? 0 : u.account.baseRewardPct;
        const { totalBonus } =
          type === 'buy'
            ? computeBuyOrderMetrics(
                amount,
                rewardPct,
                u.account.dailyBuyProgress,
                status
              )
            : { totalBonus: 0 };
        const prefix = type === 'transfer' ? 'TRF' : 'ORD';
        const nowStr = formatLocalNowDateTime();
        const newOrder: MaxPayOrder = {
          id: `${prefix}-${Date.now().toString().slice(-6)}-${Math.floor(
            100 + Math.random() * 899
          )}`,
          type: type as MaxPayOrder['type'],
          channel,
          amount,
          rewardPct,
          bonusEarned: totalBonus,
          status,
          dateTime: nowStr,
          updatedAt: nowStr,
          upiId,
          bankRef,
          utr,
          proofDataUrl,
          targetAgentId,
        };
        u.orders.unshift(newOrder);
        if (u.orders.length > 300) u.orders.length = 300;
        if (status === 'Completed') {
          u.account = { ...applyOrderToAccount(u.account, newOrder), password: '' };
        }
        saveLocalUsers();

        adminLocalOrders.unshift({
          ...newOrder,
          agentId: u.account.agentId,
          userId: u.userId,
          phone: u.phone,
          userUpi: u.account.upiId || 'Not Linked',
        });
        if (adminLocalOrders.length > 300) adminLocalOrders.length = 300;
        const adminAgent = adminLocalAgents.find(
          (a) => a.userId === u.userId || a.phone === u.phone
        );
        if (adminAgent) {
          adminAgent.balance = u.account.balance;
          adminAgent.todayProfit = u.account.todayProfit;
          adminAgent.totalProfit = u.account.totalProfit;
          adminAgent.spentTotal = u.account.spentTotal;
          adminAgent.bonusTotal = u.account.bonusTotal;
          adminAgent.dailyBuyProgress = u.account.dailyBuyProgress;
          if (type === 'buy' && status === 'Completed') {
            adminAgent.totalBuyAmount = Number(
              ((adminAgent.totalBuyAmount ?? 0) + amount).toFixed(2)
            );
            adminAgent.totalBuyCount = (adminAgent.totalBuyCount ?? 0) + 1;
            adminAgent.lastBuyAmount = amount;
            adminAgent.lastBuyAt = nowStr;
          }
          if (type === 'sell' && status === 'Completed') {
            adminAgent.totalSellAmount = Number(
              ((adminAgent.totalSellAmount ?? 0) + amount).toFixed(2)
            );
          }
        }
        saveAdminState();
        recordAdminEvent({
          kind:
            status === 'Cancelled'
              ? 'failed'
              : type === 'sell'
              ? 'sell'
              : 'buy',
          badge:
            status === 'Cancelled'
              ? 'FAILED / CANCELLED'
              : type === 'sell'
              ? 'SELL ORDER'
              : proofDataUrl
              ? 'BUY COMPLETED (PROOF VERIFIED)'
              : 'BUY COMPLETED',
          phone: u.phone,
          agentId: u.account.agentId,
          userUpi: u.account.upiId || 'Not Linked',
          description:
            status === 'Cancelled'
              ? `Order cancelled / failed (${channel}).`
              : type === 'sell'
              ? `Sell order completed for ₹${amount.toLocaleString('en-IN')}.`
              : type === 'transfer'
              ? `Transfer to Agent ${targetAgentId || '-'} completed.`
              : `Buy order completed for ₹${amount.toLocaleString('en-IN')}.`,
          accountInfo: upiId || bankRef || channel,
          orderId: newOrder.id,
          amount,
          utr,
          proofDataUrl,
        });
        res.status(201).json({
          order: newOrder,
          account: { ...u.account, password: '' },
        });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const type = String(req.body?.type ?? '');
      const channel = String(req.body?.channel ?? '').trim().slice(0, 80);
      const amount = Number(req.body?.amount ?? 0);
      const rawStatus = String(req.body?.status ?? 'Completed');
      const upiId = req.body?.upiId
        ? String(req.body.upiId).trim().slice(0, 120)
        : undefined;
      const targetAgentId = req.body?.targetAgentId
        ? String(req.body.targetAgentId).trim().slice(0, 24)
        : undefined;

      if (!['buy', 'sell', 'transfer'].includes(type)) {
        res.status(400).json({ error: 'Invalid order type.' });
        return;
      }
      if (!channel) {
        res.status(400).json({ error: 'Channel is required.' });
        return;
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 500000) {
        res.status(400).json({ error: 'Invalid order amount.' });
        return;
      }

      const { data: accRow, error: accErr } = await sb
        .from('maxpay_accounts')
        .select('*')
        .eq('user_id', req.userId)
        .maybeSingle();

      if (accErr || !accRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const currentAccount = mapAccountRow(accRow as Record<string, unknown>);
      if (
        blockedKeys.has(req.userId) ||
        blockedKeys.has(currentAccount.phone) ||
        blockedKeys.has(currentAccount.agentId)
      ) {
        res
          .status(403)
          .json({ error: 'Your account is blocked from placing orders.' });
        return;
      }
      const status: 'Completed' | 'Cancelled' =
        type === 'buy' && rawStatus === 'Cancelled' ? 'Cancelled' : 'Completed';

      if (type === 'sell') {
        const { data: activeSellUpis } = await sb
          .from('maxpay_linked_upis')
          .select('id, upi_id')
          .eq('user_id', req.userId)
          .eq('channel_type', 'sell')
          .eq('active', true);

        const hasMatchingUpi = Boolean(
          activeSellUpis &&
            activeSellUpis.some(
              (u) => !upiId || String(u.upi_id) === upiId
            )
        );
        const sellValidation = validateSellOrderRequest({
          amount,
          balance: currentAccount.balance,
          minOrderSize: currentAccount.minOrderSize,
          maxOrderSize: currentAccount.maxOrderSize,
          hasActiveSellUpi: hasMatchingUpi,
        });
        if (!sellValidation.ok) {
          res.status(400).json({ error: sellValidation.error });
          return;
        }
      }

      if (type === 'transfer') {
        const trfValidation = validateTransferRequest({
          targetAgentId: targetAgentId || '',
          amount,
          balance: currentAccount.balance,
        });
        if (!trfValidation.ok) {
          res.status(400).json({ error: trfValidation.error });
          return;
        }
        if (targetAgentId === currentAccount.agentId) {
          res
            .status(400)
            .json({ error: 'Cannot transfer to your own Agent ID.' });
          return;
        }
      }

      const rewardPct =
        type === 'transfer' ? 0 : currentAccount.baseRewardPct;
      const { totalBonus } =
        type === 'buy'
          ? computeBuyOrderMetrics(
              amount,
              rewardPct,
              currentAccount.dailyBuyProgress,
              status
            )
          : { totalBonus: 0 };

      const prefix = type === 'transfer' ? 'TRF' : 'ORD';
      const newOrder: MaxPayOrder = {
        id: `${prefix}-${Date.now().toString().slice(-6)}-${Math.floor(
          100 + Math.random() * 899
        )}`,
        type: type as MaxPayOrder['type'],
        channel,
        amount,
        rewardPct,
        bonusEarned: totalBonus,
        status,
        dateTime: formatNowDateTime(),
        upiId,
        targetAgentId,
      };

      const { error: ordErr } = await sb.from('maxpay_orders').insert({
        id: newOrder.id,
        user_id: req.userId,
        agent_id: currentAccount.agentId,
        type: newOrder.type,
        channel: newOrder.channel,
        amount: newOrder.amount,
        reward_pct: newOrder.rewardPct,
        bonus_earned: newOrder.bonusEarned,
        status: newOrder.status,
        date_time: newOrder.dateTime,
        upi_id: newOrder.upiId ?? null,
        target_agent_id: newOrder.targetAgentId ?? null,
        note: newOrder.note ?? null,
      });

      if (ordErr) {
        res.status(500).json({ error: ordErr.message });
        return;
      }

      const nextAccount = applyOrderToAccount(currentAccount, newOrder);
      if (status === 'Completed') {
        const { error: updErr } = await sb
          .from('maxpay_accounts')
          .update(accountToDbRow(req.userId, nextAccount))
          .eq('user_id', req.userId);

        if (updErr) {
          res.status(500).json({ error: updErr.message });
          return;
        }
      }

      recordAdminEvent({
        kind:
          status === 'Cancelled'
            ? 'failed'
            : type === 'sell'
            ? 'sell'
            : 'buy',
        badge:
          status === 'Cancelled'
            ? 'FAILED / CANCELLED'
            : type === 'sell'
            ? 'SELL ORDER'
            : 'BUY COMPLETED',
        phone: currentAccount.phone || 'Unknown',
        agentId: currentAccount.agentId,
        userUpi: currentAccount.upiId || 'Not Linked',
        description:
          status === 'Cancelled'
            ? `Order cancelled / failed (${channel}).`
            : type === 'sell'
            ? `Sell order completed for ₹${amount.toLocaleString('en-IN')}.`
            : type === 'transfer'
            ? `Transfer to Agent ${targetAgentId || '-'} completed.`
            : `Buy order completed for ₹${amount.toLocaleString('en-IN')}.`,
        accountInfo: upiId || channel,
        orderId: newOrder.id,
        amount,
      });

      res.status(201).json({ order: newOrder, account: nextAccount });
    }
  );

  app.post(
    '/api/upis',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        const upiId = String(req.body?.upiId ?? '').trim().slice(0, 100);
        const channelMode = String(req.body?.channelMode ?? '');
        const label = String(req.body?.label ?? '').trim().slice(0, 80);
        const partnerId = req.body?.partnerId
          ? String(req.body.partnerId).trim().slice(0, 60)
          : undefined;
        if (!upiId.includes('@') || upiId.length < 5) {
          res.status(400).json({ error: 'Valid UPI ID is required.' });
          return;
        }
        if (!['buy', 'sell', 'both'].includes(channelMode) || !label) {
          res.status(400).json({ error: 'Invalid UPI channel configuration.' });
          return;
        }
        if (blockedKeys.has(u.phone) || blockedKeys.has(upiId.toLowerCase())) {
          res.status(403).json({ error: 'This UPI or account is blocked by admin.' });
          return;
        }
        const channels: ('buy' | 'sell')[] =
          channelMode === 'both'
            ? ['buy', 'sell']
            : [channelMode as 'buy' | 'sell'];
        const nowDate = formatLocalNowDateTime().slice(0, 10);
        const stamp = Date.now();
        const additions: LinkedUpi[] = channels
          .filter(
            (ch) =>
              !u.linkedUpis.some(
                (existing) =>
                  existing.upiId.toLowerCase() === upiId.toLowerCase() &&
                  existing.channelType === ch
              )
          )
          .map((ch, idx) => ({
            id: `UPI-${stamp}-${ch}-${idx}`,
            upiId,
            channelType: ch,
            label,
            partnerId,
            active: true,
            addedAt: nowDate,
          }));
        if (additions.length > 0) {
          u.linkedUpis.unshift(...additions);
          saveLocalUsers();
        }
        res.status(201).json({ additions });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const upiId = String(req.body?.upiId ?? '').trim().slice(0, 100);
      const channelMode = String(req.body?.channelMode ?? '');
      const label = String(req.body?.label ?? '').trim().slice(0, 80);
      const partnerId = req.body?.partnerId
        ? String(req.body.partnerId).trim().slice(0, 60)
        : undefined;

      if (!upiId.includes('@') || upiId.length < 5) {
        res.status(400).json({ error: 'Valid UPI ID is required.' });
        return;
      }
      if (!['buy', 'sell', 'both'].includes(channelMode) || !label) {
        res.status(400).json({ error: 'Invalid UPI channel configuration.' });
        return;
      }

      const { data: accRow } = await sb
        .from('maxpay_accounts')
        .select('agent_id')
        .eq('user_id', req.userId)
        .maybeSingle();

      if (!accRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const { data: existingRows } = await sb
        .from('maxpay_linked_upis')
        .select('upi_id, channel_type')
        .eq('user_id', req.userId);

      const channels: ('buy' | 'sell')[] =
        channelMode === 'both'
          ? ['buy', 'sell']
          : [channelMode as 'buy' | 'sell'];
      const nowDate = formatNowDateTime().slice(0, 10);
      const stamp = Date.now();

      const additions: LinkedUpi[] = channels
        .filter(
          (ch) =>
            !(existingRows || []).some(
              (existing) =>
                String(existing.upi_id).toLowerCase() === upiId.toLowerCase() &&
                existing.channel_type === ch
            )
        )
        .map((ch, idx) => ({
          id: `UPI-${stamp}-${ch}-${idx}`,
          upiId,
          channelType: ch,
          label,
          partnerId,
          active: true,
          addedAt: nowDate,
        }));

      if (additions.length > 0) {
        const { error: insErr } = await sb.from('maxpay_linked_upis').insert(
          additions.map((u) => ({
            id: u.id,
            user_id: req.userId,
            agent_id: String(accRow.agent_id),
            upi_id: u.upiId,
            channel_type: u.channelType,
            label: u.label,
            partner_id: u.partnerId ?? null,
            active: u.active,
            added_at: u.addedAt,
          }))
        );
        if (insErr) {
          res.status(500).json({ error: insErr.message });
          return;
        }
      }

      res.status(201).json({ additions });
    }
  );

  app.patch(
    '/api/upis/activate-all',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        u.linkedUpis = u.linkedUpis.map((item) => ({ ...item, active: true }));
        saveLocalUsers();
        res.json({ ok: true });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const { error } = await sb
        .from('maxpay_linked_upis')
        .update({ active: true })
        .eq('user_id', req.userId);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.patch(
    '/api/upis/:id',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        const id = String(req.params.id ?? '').trim();
        const active = Boolean(req.body?.active);
        u.linkedUpis = u.linkedUpis.map((item) =>
          item.id === id ? { ...item, active } : item
        );
        saveLocalUsers();
        res.json({ ok: true });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const id = String(req.params.id ?? '').trim();
      const active = Boolean(req.body?.active);

      const { error } = await sb
        .from('maxpay_linked_upis')
        .update({ active })
        .eq('id', id)
        .eq('user_id', req.userId);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/upis/:id',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        const id = String(req.params.id ?? '').trim();
        u.linkedUpis = u.linkedUpis.filter((item) => item.id !== id);
        saveLocalUsers();
        res.json({ ok: true });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const id = String(req.params.id ?? '').trim();

      const { error } = await sb
        .from('maxpay_linked_upis')
        .delete()
        .eq('id', id)
        .eq('user_id', req.userId);

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/reset',
    requireAuth,
    async (req: AuthedRequest, res: Response) => {
      if (req.authMode === 'local') {
        const u = req.userId ? localUsers.get(req.userId) : undefined;
        if (!u) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        u.account = {
          ...INITIAL_ACCOUNT,
          phone: u.phone,
          password: '',
          agentId: u.account.agentId,
          upiId: u.account.upiId,
          inviteCode: u.account.inviteCode,
          invitedBy: u.account.invitedBy,
        };
        u.orders = [];
        u.teamMembers = [];
        saveLocalUsers();
        res.json({ account: { ...u.account, password: '' } });
        return;
      }
      const sb = getDbClient(req.accessToken);
      if (!sb || !req.userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const { data: accRow } = await sb
        .from('maxpay_accounts')
        .select('*')
        .eq('user_id', req.userId)
        .maybeSingle();

      if (!accRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const resetAccount: MaxPayAccount = {
        ...INITIAL_ACCOUNT,
        phone: String(accRow.phone ?? ''),
        password: '',
        agentId: String(accRow.agent_id ?? ''),
        upiId: String(accRow.upi_id ?? ''),
        inviteCode: String(accRow.invite_code ?? ''),
        invitedBy: String(accRow.invited_by ?? ''),
      };

      await Promise.all([
        sb
          .from('maxpay_accounts')
          .update(accountToDbRow(req.userId, resetAccount))
          .eq('user_id', req.userId),
        sb.from('maxpay_orders').delete().eq('user_id', req.userId),
        sb
          .from('maxpay_team_members')
          .delete()
          .eq('referrer_user_id', req.userId),
      ]);

      res.json({ account: resetAccount });
    }
  );

  // =========================================================================
  // Admin Panel Security & Management Endpoints (server-side Bearer sessions)
  // =========================================================================
  const ENV_ADMIN_PASSWORD = cleanEnv(process.env.ADMIN_PASSWORD);
  const ADMIN_STATE_FILE = path.join(__dirname, '.maxpay-admin-state.json');
  let claimedAdminHash: string | null = null;
  const adminSessions = new Map<string, { expiresAt: number }>();
  const adminLoginAttempts = new Map<
    string,
    { count: number; resetAt: number }
  >();
  const activityRateLimits = new Map<
    string,
    { count: number; resetAt: number }
  >();

  // Persistent operational stores (atomic JSON file, zero destructive changes to Supabase schema)
  const adminEvents: AdminActivityEvent[] = [];
  const blockedKeys = new Set<string>();
  const blockedBankKeys = new Set<string>();
  const adminBlockedTargets: AdminBlockedTarget[] = [];
  const adminWebsites: AdminWebsiteRecord[] = [];
  const adminCustomBanks: AdminBankRecord[] = [];
  const soldOrdersMap = new Map<string, { soldAt: string; soldOrderId: string }>();
  const adminLocalAgents: AdminAgentRecord[] = [];
  const adminLocalOrders: AdminOrderRecord[] = [];
  const DEFAULT_SITE_SETTINGS: AdminSiteSettings = {
    appLink: '',
    appButtonLabel: 'Download Official App',
    appVersion: '3.0.0',
    startingOrderNo: '628265000000100',
    extraLiveBuyOrders: 0,
    tokenName: 'IToken',
    usdtRate: 108.2,
    defaultRewardPct: 3.5,
    dailyTarget: 5000,
    dailyBonus: 210,
    siteName: 'MaxPay',
    siteTagline: 'Agent Payment Gateway',
  };
  const adminSiteSettings: AdminSiteSettings = { ...DEFAULT_SITE_SETTINGS };

  interface PersistedAdminState {
    passwordHash?: string;
    siteSettings?: Partial<AdminSiteSettings>;
    websites?: AdminWebsiteRecord[];
    customBanks?: AdminBankRecord[];
    blockedTargets?: AdminBlockedTarget[];
    blockedKeys?: string[];
    blockedBankKeys?: string[];
    soldOrders?: Record<string, { soldAt: string; soldOrderId: string }>;
    events?: AdminActivityEvent[];
    localAgents?: AdminAgentRecord[];
    localOrders?: AdminOrderRecord[];
  }

  function loadAdminState(): void {
    try {
      if (!fs.existsSync(ADMIN_STATE_FILE)) return;
      const raw = fs.readFileSync(ADMIN_STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedAdminState;
      if (!parsed || typeof parsed !== 'object') return;
      if (typeof parsed.passwordHash === 'string' && parsed.passwordHash.includes(':')) {
        claimedAdminHash = parsed.passwordHash;
      }
      if (parsed.siteSettings && typeof parsed.siteSettings === 'object') {
        Object.assign(adminSiteSettings, DEFAULT_SITE_SETTINGS, parsed.siteSettings);
      }
      if (Array.isArray(parsed.websites)) {
        adminWebsites.splice(0, adminWebsites.length, ...parsed.websites.slice(0, 200));
      }
      if (Array.isArray(parsed.customBanks)) {
        adminCustomBanks.splice(0, adminCustomBanks.length, ...parsed.customBanks.slice(0, 100));
      }
      if (Array.isArray(parsed.blockedTargets)) {
        adminBlockedTargets.splice(0, adminBlockedTargets.length, ...parsed.blockedTargets.slice(0, 300));
      }
      if (Array.isArray(parsed.blockedKeys)) {
        for (const k of parsed.blockedKeys) {
          if (typeof k === 'string' && k) blockedKeys.add(k);
        }
      }
      if (Array.isArray(parsed.blockedBankKeys)) {
        for (const k of parsed.blockedBankKeys) {
          if (typeof k === 'string' && k) blockedBankKeys.add(k);
        }
      }
      if (parsed.soldOrders && typeof parsed.soldOrders === 'object') {
        for (const [k, v] of Object.entries(parsed.soldOrders)) {
          if (v && typeof v.soldAt === 'string' && typeof v.soldOrderId === 'string') {
            soldOrdersMap.set(k, { soldAt: v.soldAt, soldOrderId: v.soldOrderId });
          }
        }
      }
      if (Array.isArray(parsed.events)) {
        adminEvents.splice(0, adminEvents.length, ...parsed.events.slice(0, 150));
      }
      if (Array.isArray(parsed.localAgents)) {
        adminLocalAgents.splice(0, adminLocalAgents.length, ...parsed.localAgents.slice(0, 300));
      }
      if (Array.isArray(parsed.localOrders)) {
        adminLocalOrders.splice(0, adminLocalOrders.length, ...parsed.localOrders.slice(0, 300));
      }
    } catch {
      // Ignore corrupt or unreadable state file
    }
  }

  function saveAdminState(): void {
    try {
      const soldOrders: Record<string, { soldAt: string; soldOrderId: string }> = {};
      for (const [k, v] of soldOrdersMap.entries()) {
        soldOrders[k] = v;
      }
      const payload: PersistedAdminState = {
        passwordHash: claimedAdminHash || undefined,
        siteSettings: adminSiteSettings,
        websites: adminWebsites.slice(0, 200),
        customBanks: adminCustomBanks.slice(0, 100),
        blockedTargets: adminBlockedTargets.slice(0, 300),
        blockedKeys: Array.from(blockedKeys),
        blockedBankKeys: Array.from(blockedBankKeys),
        soldOrders,
        events: adminEvents.slice(0, 150),
        localAgents: adminLocalAgents.slice(0, 300),
        localOrders: adminLocalOrders.slice(0, 300),
      };
      const tmpPath = `${ADMIN_STATE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(tmpPath, ADMIN_STATE_FILE);
    } catch {
      // Ignore read-only filesystem errors
    }
  }

  loadAdminState();

  interface StoredPasskey {
    id: string;
    publicKeySpkiBase64: string;
    alg: number;
    counter: number;
    label: string;
    rpId?: string;
    createdAt: string;
    lastUsedAt?: string;
  }
  const PASSKEYS_FILE = path.join(__dirname, '.maxpay-passkeys.json');
  function loadAdminPasskeys(): StoredPasskey[] {
    try {
      if (!fs.existsSync(PASSKEYS_FILE)) return [];
      const raw = fs.readFileSync(PASSKEYS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (p): p is StoredPasskey =>
          Boolean(
            p &&
              typeof p.id === 'string' &&
              typeof p.publicKeySpkiBase64 === 'string' &&
              typeof p.label === 'string' &&
              typeof p.createdAt === 'string'
          )
      );
    } catch {
      return [];
    }
  }
  const adminPasskeys: StoredPasskey[] = loadAdminPasskeys();
  function saveAdminPasskeys(): void {
    try {
      const tmpPath = `${PASSKEYS_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(adminPasskeys, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(tmpPath, PASSKEYS_FILE);
    } catch {
      // Ignore read-only filesystem errors
    }
  }
  const webauthnChallenges = new Map<
    string,
    {
      purpose: 'register' | 'login' | 'reauth';
      rpId: string;
      expectedOrigin: string;
      expiresAt: number;
    }
  >();

  function formatActivityTimestamp(date: Date = new Date()): string {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const day = String(date.getDate()).padStart(2, '0');
    const month = months[date.getMonth()];
    const year = date.getFullYear();
    let hours = date.getHours();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12 || 12;
    const mins = String(date.getMinutes()).padStart(2, '0');
    const secs = String(date.getSeconds()).padStart(2, '0');
    return `${day} ${month} ${year}, ${String(hours).padStart(2, '0')}:${mins}:${secs} ${ampm}`;
  }

  function recordAdminEvent(input: {
    kind: AdminActivityKind;
    badge: string;
    phone: string;
    agentId: string;
    userUpi: string;
    description: string;
    accountInfo: string;
    orderId?: string;
    amount?: number;
    utr?: string;
    proofDataUrl?: string;
  }): AdminActivityEvent {
    const safeProof =
      typeof input.proofDataUrl === 'string' &&
      input.proofDataUrl.startsWith('data:image/') &&
      input.proofDataUrl.length <= 160000
        ? input.proofDataUrl
        : undefined;
    const event: AdminActivityEvent = {
      id: `EVT-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      kind: input.kind,
      badge: input.badge,
      phone: input.phone.slice(0, 32),
      agentId: input.agentId.slice(0, 32),
      userUpi: (input.userUpi || 'Not Linked').slice(0, 100),
      description: input.description.slice(0, 220),
      accountInfo: input.accountInfo.slice(0, 180),
      orderId: input.orderId ? input.orderId.slice(0, 64) : undefined,
      amount:
        typeof input.amount === 'number' && Number.isFinite(input.amount)
          ? input.amount
          : undefined,
      utr: input.utr ? input.utr.slice(0, 40) : undefined,
      proofDataUrl: safeProof,
      timestamp: formatActivityTimestamp(),
    };
    adminEvents.unshift(event);
    if (adminEvents.length > 500) {
      adminEvents.length = 500;
    }
    saveAdminState();
    return event;
  }

  function sanitizeHttpUrl(raw: unknown): string | null {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    try {
      const parsed = new URL(s);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }

  function getRequestRpContext(req: Request): {
    rpId: string;
    expectedOrigin: string;
  } | null {
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const rawHost = forwardedHost || String(req.headers.host || '').trim();
    if (!rawHost) return null;
    const hostname = rawHost.split(':')[0].toLowerCase();
    const originHeader = String(req.headers.origin || '').trim();
    if (originHeader) {
      try {
        const parsedOrigin = new URL(originHeader);
        if (
          parsedOrigin.protocol !== 'https:' &&
          !(
            parsedOrigin.protocol === 'http:' &&
            (parsedOrigin.hostname === 'localhost' ||
              parsedOrigin.hostname === '127.0.0.1')
          )
        ) {
          return null;
        }
        if (parsedOrigin.hostname.toLowerCase() !== hostname) {
          return null;
        }
        return {
          rpId: hostname,
          expectedOrigin: parsedOrigin.origin,
        };
      } catch {
        return null;
      }
    }
    const proto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim() || (hostname === 'localhost' || hostname === '127.0.0.1' ? 'http' : 'https');
    return {
      rpId: hostname,
      expectedOrigin: `${proto}://${rawHost}`,
    };
  }

  function buildAdminStatusPayload(authenticated: boolean) {
    return {
      hasEnvPassword: Boolean(ENV_ADMIN_PASSWORD),
      claimed: Boolean(claimedAdminHash),
      passwordOverridden: Boolean(claimedAdminHash),
      authenticated,
      supabaseConnected: isSupabaseBackendConfigured,
      hasPasskey: adminPasskeys.length > 0,
      passkeyCount: adminPasskeys.length,
    };
  }

  function listPasskeyInfo(): AdminPasskeyInfo[] {
    return adminPasskeys.map((p) => ({
      id: p.id,
      label: p.label,
      rpId: p.rpId,
      createdAt: p.createdAt,
      lastUsedAt: p.lastUsedAt,
    }));
  }

  function listCombinedBanks(): AdminBankRecord[] {
    return [
      ...adminCustomBanks.map((b) => ({
        ...b,
        blocked:
          blockedBankKeys.has(b.id) ||
          blockedBankKeys.has(b.accountNumber),
      })),
      ...RECEIVING_BANK_ACCOUNTS.map((b) => ({
        ...b,
        isCustom: false,
        blocked:
          blockedBankKeys.has(b.id) ||
          blockedBankKeys.has(b.accountNumber),
      })),
    ];
  }

  // Public non-sensitive site config used live by Buy Checkout & app UI
  app.get('/api/public/config', (_req: Request, res: Response) => {
    res.json({
      settings: adminSiteSettings,
      banks: listCombinedBanks(),
      blockedTargets: adminBlockedTargets,
      websites: adminWebsites.filter((w) => w.active),
    });
  });

  function pruneChallenges(): void {
    const now = Date.now();
    for (const [key, entry] of webauthnChallenges.entries()) {
      if (entry.expiresAt <= now) webauthnChallenges.delete(key);
    }
  }

  function parseAuthenticatorData(authData: Buffer): {
    rpIdHash: Buffer;
    flags: number;
    signCount: number;
  } | null {
    if (authData.length < 37) return null;
    return {
      rpIdHash: authData.subarray(0, 32),
      flags: authData[32],
      signCount: authData.readUInt32BE(33),
    };
  }

  // Optional lightweight event recorder (e.g. buy_started when clicking Buy / Go pay)
  app.post('/api/events', (req: Request, res: Response) => {
    const ipKey = req.ip || 'unknown';
    const now = Date.now();
    const bucket = activityRateLimits.get(ipKey);
    if (bucket && bucket.resetAt > now && bucket.count >= 40) {
      res.status(429).json({ error: 'Rate limit exceeded.' });
      return;
    }
    activityRateLimits.set(ipKey, {
      count: bucket && bucket.resetAt > now ? bucket.count + 1 : 1,
      resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + 60000,
    });

    const kind = String(req.body?.kind ?? '');
    if (
      !['register', 'login', 'buy_started', 'buy', 'sell', 'failed'].includes(
        kind
      )
    ) {
      res.status(400).json({ error: 'Invalid event kind.' });
      return;
    }

    const badgeMap: Record<AdminActivityKind, string> = {
      register: 'REGISTER',
      login: 'LOGIN',
      buy_started: 'BUY STARTED',
      buy: 'BUY COMPLETED',
      sell: 'SELL ORDER',
      failed: 'FAILED / CANCELLED',
    };
    const typedKind = kind as AdminActivityKind;
    const rawAmount =
      req.body?.amount !== undefined ? Number(req.body.amount) : undefined;
    const safeAmount =
      rawAmount !== undefined && Number.isFinite(rawAmount) && rawAmount >= 0
        ? rawAmount
        : undefined;

    const event = recordAdminEvent({
      kind: typedKind,
      badge: badgeMap[typedKind],
      phone: String(req.body?.phone ?? '').replace(/[^\d+]/g, '').slice(0, 20) || 'Unknown',
      agentId: String(req.body?.agentId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'N/A',
      userUpi: String(req.body?.userUpi ?? 'Not Linked').trim() || 'Not Linked',
      description: String(req.body?.description ?? '').trim() || badgeMap[typedKind],
      accountInfo: String(req.body?.accountInfo ?? '').trim() || '-',
      orderId: req.body?.orderId ? String(req.body.orderId).trim() : undefined,
      amount: safeAmount,
      utr: req.body?.utr ? String(req.body.utr).trim() : undefined,
      proofDataUrl:
        typeof req.body?.proofDataUrl === 'string'
          ? req.body.proofDataUrl
          : undefined,
    });

    // Mirror non-sensitive agent & order records into persistent local Admin directory
    if (event.phone && event.phone !== 'Unknown') {
      let agent = adminLocalAgents.find(
        (a) => a.phone === event.phone || (event.agentId !== 'N/A' && a.agentId === event.agentId)
      );
      if (!agent) {
        agent = {
          userId: event.phone,
          agentId: event.agentId !== 'N/A' ? event.agentId : event.phone.slice(-9),
          phone: event.phone,
          upiId: event.userUpi !== 'Not Linked' ? event.userUpi : '',
          inviteCode: event.agentId !== 'N/A' ? event.agentId : '',
          invitedBy: '',
          balance: 0,
          todayProfit: 0,
          totalProfit: 0,
          baseRewardPct: adminSiteSettings.defaultRewardPct,
          autoSelling: false,
          sellFasterEnabled: false,
          minOrderSize: 100,
          maxOrderSize: 100000,
          spentTotal: 0,
          bonusTotal: 0,
          dailyBuyProgress: 0,
          teamCount: 0,
          totalBuyAmount: 0,
          totalBuyCount: 0,
          totalSellAmount: 0,
          createdAt: event.timestamp,
        };
        adminLocalAgents.unshift(agent);
        if (adminLocalAgents.length > 300) adminLocalAgents.length = 300;
      }
      if (event.userUpi && event.userUpi !== 'Not Linked') {
        agent.upiId = event.userUpi;
      }
      if (typedKind === 'login' || typedKind === 'register') {
        agent.lastLoginAt = event.timestamp;
      }
      if (typedKind === 'buy' && safeAmount) {
        const rewardPct = agent.baseRewardPct || adminSiteSettings.defaultRewardPct;
        const bonus = Number(((safeAmount * rewardPct) / 100).toFixed(2));
        agent.balance = Number((agent.balance + safeAmount + bonus).toFixed(2));
        agent.todayProfit = Number((agent.todayProfit + bonus).toFixed(2));
        agent.totalProfit = Number((agent.totalProfit + bonus).toFixed(2));
        agent.spentTotal = Number((agent.spentTotal + safeAmount).toFixed(2));
        agent.bonusTotal = Number((agent.bonusTotal + bonus).toFixed(2));
        agent.totalBuyAmount = Number(((agent.totalBuyAmount ?? 0) + safeAmount).toFixed(2));
        agent.totalBuyCount = (agent.totalBuyCount ?? 0) + 1;
        agent.lastBuyAmount = safeAmount;
        agent.lastBuyAt = event.timestamp;
      }
      if (typedKind === 'sell' && safeAmount) {
        agent.balance = Math.max(0, Number((agent.balance - safeAmount).toFixed(2)));
        agent.totalSellAmount = Number(((agent.totalSellAmount ?? 0) + safeAmount).toFixed(2));
      }
    }

    if (
      event.orderId &&
      ['buy_started', 'buy', 'sell', 'failed'].includes(typedKind) &&
      safeAmount !== undefined
    ) {
      const existing = adminLocalOrders.find((o) => o.id === event.orderId);
      const nextStatus: MaxPayOrder['status'] =
        typedKind === 'failed'
          ? 'Cancelled'
          : typedKind === 'buy_started'
          ? 'Pending'
          : 'Completed';
      const nextType: MaxPayOrder['type'] = typedKind === 'sell' ? 'sell' : 'buy';
      const soldInfo = soldOrdersMap.get(event.orderId);
      if (existing) {
        existing.status = nextStatus;
        existing.updatedAt = event.timestamp;
        if (event.utr) existing.utr = event.utr;
        if (event.proofDataUrl) existing.proofDataUrl = event.proofDataUrl;
        if (event.accountInfo && event.accountInfo !== '-') {
          existing.bankRef = event.accountInfo;
          existing.upiId = event.accountInfo;
        }
        if (soldInfo) {
          existing.soldAt = soldInfo.soldAt;
          existing.soldOrderId = soldInfo.soldOrderId;
        }
      } else {
        const rewardPct = adminSiteSettings.defaultRewardPct;
        const bonus =
          nextType === 'buy' && nextStatus === 'Completed'
            ? Number(((safeAmount * rewardPct) / 100).toFixed(2))
            : 0;
        adminLocalOrders.unshift({
          id: event.orderId,
          type: nextType,
          channel: nextType === 'sell' ? 'UPI Sell' : 'UPI',
          amount: safeAmount,
          rewardPct: nextType === 'buy' ? rewardPct : 0,
          bonusEarned: bonus,
          status: nextStatus,
          dateTime: event.timestamp,
          updatedAt: event.timestamp,
          upiId: event.accountInfo !== '-' ? event.accountInfo : undefined,
          bankRef: event.accountInfo !== '-' ? event.accountInfo : undefined,
          utr: event.utr,
          proofDataUrl: event.proofDataUrl,
          soldAt: soldInfo?.soldAt,
          soldOrderId: soldInfo?.soldOrderId,
          agentId: event.agentId,
          phone: event.phone,
          userUpi: event.userUpi,
        });
        if (adminLocalOrders.length > 300) adminLocalOrders.length = 300;
      }
    }

    saveAdminState();
    res.status(201).json({ ok: true, id: event.id });
  });

  function hashAdminPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt:${salt}:${derived}`;
  }

  function verifyAdminPasswordHash(password: string, stored: string): boolean {
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = parts[1];
    const expectedHex = parts[2];
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  function verifyAdminPasscode(input: string): boolean {
    if (!input) return false;
    if (claimedAdminHash) {
      return verifyAdminPasswordHash(input, claimedAdminHash);
    }
    if (ENV_ADMIN_PASSWORD) {
      const a = crypto.createHash('sha256').update(input).digest();
      const b = crypto.createHash('sha256').update(ENV_ADMIN_PASSWORD).digest();
      return crypto.timingSafeEqual(a, b);
    }
    return false;
  }

  function issueAdminToken(): string {
    const now = Date.now();
    for (const [tok, meta] of adminSessions.entries()) {
      if (meta.expiresAt <= now) adminSessions.delete(tok);
    }
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, { expiresAt: now + 1000 * 60 * 60 * 24 });
    return token;
  }

  function extractBearerToken(req: Request): string {
    const authHeader = req.headers.authorization || '';
    return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  }

  function isValidAdminToken(token: string): boolean {
    if (!token) return false;
    const entry = adminSessions.get(token);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      adminSessions.delete(token);
      return false;
    }
    return true;
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const token = extractBearerToken(req);
    if (!isValidAdminToken(token)) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    next();
  }

  app.get('/api/admin/status', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    res.json(buildAdminStatusPayload(isValidAdminToken(token)));
  });

  app.post('/api/admin/setup', (req: Request, res: Response) => {
    if (ENV_ADMIN_PASSWORD) {
      res.status(409).json({
        error: 'Admin password is already configured on the server.',
      });
      return;
    }
    if (claimedAdminHash) {
      res.status(409).json({
        error: 'Admin account is already set up. Please sign in.',
      });
      return;
    }
    const password = String(req.body?.password ?? '');
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({
        error: 'Admin password must be between 6 and 128 characters.',
      });
      return;
    }
    claimedAdminHash = hashAdminPassword(password);
    saveAdminState();
    const token = issueAdminToken();
    res.status(201).json({
      ok: true,
      token,
      status: buildAdminStatusPayload(true),
    });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const ipKey = req.ip || 'unknown';
    const now = Date.now();
    const record = adminLoginAttempts.get(ipKey);
    if (record && record.resetAt > now && record.count >= 8) {
      res.status(429).json({
        error: 'Too many failed attempts. Please wait a few minutes.',
      });
      return;
    }

    if (!ENV_ADMIN_PASSWORD && !claimedAdminHash) {
      res.status(400).json({
        error: 'Admin password is not set up yet. Complete first-run setup.',
      });
      return;
    }

    const password = String(req.body?.password ?? '');
    if (!verifyAdminPasscode(password)) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      adminLoginAttempts.set(ipKey, {
        count: nextCount,
        resetAt: record && record.resetAt > now ? record.resetAt : now + 300000,
      });
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }

    adminLoginAttempts.delete(ipKey);
    const token = issueAdminToken();
    res.json({
      ok: true,
      token,
      status: buildAdminStatusPayload(true),
    });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) adminSessions.delete(token);
    res.json({ ok: true });
  });

  function verifyWebAuthnAssertion(
    payload: unknown,
    expectedPurpose: 'login' | 'reauth'
  ): { ok: true; stored: StoredPasskey } | { ok: false; status: number; error: string } {
    pruneChallenges();
    const body = (payload || {}) as {
      id?: string;
      clientDataJSON?: string;
      authenticatorData?: string;
      signature?: string;
    };
    const credentialId = String(body.id ?? '').trim();
    const clientDataJSONB64 = String(body.clientDataJSON ?? '').trim();
    const authenticatorDataB64 = String(body.authenticatorData ?? '').trim();
    const signatureB64 = String(body.signature ?? '').trim();

    if (
      !credentialId ||
      !clientDataJSONB64 ||
      !authenticatorDataB64 ||
      !signatureB64
    ) {
      return { ok: false, status: 400, error: 'Incomplete fingerprint assertion.' };
    }

    const stored = adminPasskeys.find((p) => p.id === credentialId);
    if (!stored) {
      return { ok: false, status: 401, error: 'Fingerprint credential not recognized.' };
    }

    const clientDataBuf = Buffer.from(clientDataJSONB64, 'base64url');
    let clientData: { type?: string; challenge?: string; origin?: string };
    try {
      clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
        type?: string;
        challenge?: string;
        origin?: string;
      };
    } catch {
      return { ok: false, status: 400, error: 'Invalid clientDataJSON.' };
    }

    if (clientData.type !== 'webauthn.get' || !clientData.challenge) {
      return { ok: false, status: 400, error: 'Invalid assertion type.' };
    }

    const challengeEntry = webauthnChallenges.get(clientData.challenge);
    webauthnChallenges.delete(clientData.challenge);
    if (
      !challengeEntry ||
      challengeEntry.purpose !== expectedPurpose ||
      challengeEntry.expiresAt <= Date.now()
    ) {
      return { ok: false, status: 401, error: 'Fingerprint challenge expired.' };
    }

    if (clientData.origin !== challengeEntry.expectedOrigin) {
      return { ok: false, status: 401, error: 'Origin mismatch.' };
    }

    const authDataBuf = Buffer.from(authenticatorDataB64, 'base64url');
    const parsedAuth = parseAuthenticatorData(authDataBuf);
    if (!parsedAuth) {
      return { ok: false, status: 400, error: 'Invalid authenticator data.' };
    }

    const expectedRpHash = crypto
      .createHash('sha256')
      .update(challengeEntry.rpId)
      .digest();
    if (!crypto.timingSafeEqual(parsedAuth.rpIdHash, expectedRpHash)) {
      return { ok: false, status: 401, error: 'RP ID verification failed.' };
    }

    // Require User Present (0x01) flag
    if ((parsedAuth.flags & 0x01) === 0) {
      return { ok: false, status: 401, error: 'User presence check failed.' };
    }

    if (
      (stored.counter > 0 || parsedAuth.signCount > 0) &&
      parsedAuth.signCount <= stored.counter
    ) {
      return { ok: false, status: 401, error: 'Replay counter verification failed.' };
    }

    const clientDataHash = crypto
      .createHash('sha256')
      .update(clientDataBuf)
      .digest();
    const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
    const sigBuf = Buffer.from(signatureB64, 'base64url');

    let verified = false;
    try {
      const pubKey = crypto.createPublicKey({
        key: Buffer.from(stored.publicKeySpkiBase64, 'base64url'),
        format: 'der',
        type: 'spki',
      });
      verified = crypto.verify('sha256', signedPayload, pubKey, sigBuf);
    } catch {
      verified = false;
    }

    if (!verified) {
      return { ok: false, status: 401, error: 'Fingerprint signature verification failed.' };
    }

    stored.counter = parsedAuth.signCount;
    stored.lastUsedAt = formatActivityTimestamp();
    if (!stored.rpId) {
      stored.rpId = challengeEntry.rpId;
    }
    saveAdminPasskeys();
    return { ok: true, stored };
  }

  app.post(
    '/api/admin/password',
    requireAdmin,
    (req: Request, res: Response) => {
      const newPassword = String(req.body?.newPassword ?? '');
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({
          error: 'New password must be between 6 and 128 characters.',
        });
        return;
      }

      if (adminPasskeys.length === 0) {
        res.status(403).json({
          error:
            'Pehle Fingerprint register karein — bina Fingerprint verify kiye password change nahi hoga.',
        });
        return;
      }

      const passkeyAssertion = req.body?.passkeyAssertion;
      if (!passkeyAssertion || typeof passkeyAssertion !== 'object') {
        res.status(403).json({
          error:
            'Fingerprint verification zaroori hai — bina Fingerprint diye password change nahi hoga.',
        });
        return;
      }
      const check = verifyWebAuthnAssertion(passkeyAssertion, 'reauth');
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }

      claimedAdminHash = hashAdminPassword(newPassword);
      saveAdminState();

      // Revoke all other admin sessions while keeping the caller signed in
      const currentToken = extractBearerToken(req);
      for (const tok of Array.from(adminSessions.keys())) {
        if (tok !== currentToken) {
          adminSessions.delete(tok);
        }
      }

      res.json({ ok: true, status: buildAdminStatusPayload(true) });
    }
  );

  app.get(
    '/api/admin/overview',
    requireAdmin,
    async (_req: Request, res: Response) => {
      const sb = getAdminClient();
      if (!sb) {
        const agentMap = new Map<string, AdminAgentRecord>();
        for (const a of adminLocalAgents) {
          agentMap.set(a.phone || a.agentId, {
            ...a,
            blocked:
              blockedKeys.has(a.phone) ||
              blockedKeys.has(a.agentId) ||
              (a.userId ? blockedKeys.has(a.userId) : false),
          });
        }
        const localUpisList: AdminUpiRecord[] = [];
        const localInvitesList: AdminInviteRecord[] = [];
        for (const u of localUsers.values()) {
          const completedBuys = u.orders.filter(
            (o) => o.type === 'buy' && o.status === 'Completed'
          );
          const completedSells = u.orders.filter(
            (o) => o.type === 'sell' && o.status === 'Completed'
          );
          agentMap.set(u.phone, {
            userId: u.userId,
            agentId: u.account.agentId,
            phone: u.phone,
            upiId: u.account.upiId,
            inviteCode: u.account.inviteCode,
            invitedBy: u.account.invitedBy,
            balance: u.account.balance,
            todayProfit: u.account.todayProfit,
            totalProfit: u.account.totalProfit,
            baseRewardPct: u.account.baseRewardPct,
            autoSelling: u.account.autoSelling,
            sellFasterEnabled: u.account.sellFasterEnabled,
            minOrderSize: u.account.minOrderSize,
            maxOrderSize: u.account.maxOrderSize,
            spentTotal: u.account.spentTotal,
            bonusTotal: u.account.bonusTotal,
            dailyBuyProgress: u.account.dailyBuyProgress,
            teamCount: u.teamMembers.length,
            totalBuyAmount: Number(
              completedBuys.reduce((s, o) => s + o.amount, 0).toFixed(2)
            ),
            totalBuyCount: completedBuys.length,
            totalSellAmount: Number(
              completedSells.reduce((s, o) => s + o.amount, 0).toFixed(2)
            ),
            createdAt: u.createdAt,
            lastLoginAt: u.lastLoginAt,
            lastBuyAmount: completedBuys[0]?.amount,
            lastBuyAt: completedBuys[0]?.dateTime,
            blocked:
              blockedKeys.has(u.userId) ||
              blockedKeys.has(u.phone) ||
              blockedKeys.has(u.account.agentId),
          });
          for (const upi of u.linkedUpis) {
            localUpisList.push({
              ...upi,
              agentId: u.account.agentId,
              userId: u.userId,
            });
          }
          for (const m of u.teamMembers) {
            localInvitesList.push({
              id: m.id,
              referrerAgentId: u.account.agentId,
              referrerPhone: u.phone,
              referrerInviteCode: u.account.inviteCode,
              agentId: m.agentId,
              phoneMasked: m.phoneMasked,
              joinedUserPhone: m.phoneFull || m.phoneMasked,
              joinedUserUpi: m.upiId || 'Not Linked',
              joinedAt: m.joinedAt,
              lastLoginAt: m.lastLoginAt || 'Never',
              todayBuy: m.todayBuy,
              commissionEarned: m.commissionEarned,
            });
          }
        }
        const agentsWithBlock = Array.from(agentMap.values());
        const orderMap = new Map<string, AdminOrderRecord>();
        for (const o of adminLocalOrders) {
          const sold = soldOrdersMap.get(o.id);
          orderMap.set(
            o.id,
            sold ? { ...o, soldAt: sold.soldAt, soldOrderId: sold.soldOrderId } : o
          );
        }
        for (const u of localUsers.values()) {
          for (const o of u.orders) {
            const sold = soldOrdersMap.get(o.id);
            orderMap.set(o.id, {
              ...o,
              agentId: u.account.agentId,
              userId: u.userId,
              phone: u.phone,
              userUpi: u.account.upiId || 'Not Linked',
              ...(sold ? { soldAt: sold.soldAt, soldOrderId: sold.soldOrderId } : {}),
            });
          }
        }
        const ordersWithSold = Array.from(orderMap.values());
        const completedList = ordersWithSold.filter((o) => o.status === 'Completed');
        const completedBuys = completedList.filter((o) => o.type === 'buy');
        const completedSells = completedList.filter((o) => o.type === 'sell');
        const pendingOrders = ordersWithSold.filter((o) => o.status === 'Pending').length;
        const cancelledOrders = ordersWithSold.filter((o) => o.status === 'Cancelled').length;
        const totalBuy = Number(completedBuys.reduce((s, o) => s + o.amount, 0).toFixed(2));
        const totalSell = Number(completedSells.reduce((s, o) => s + o.amount, 0).toFixed(2));
        res.json({
          mode: 'local',
          stats: {
            totalAgents: agentsWithBlock.length,
            blockedUsers: agentsWithBlock.filter((a) => a.blocked).length,
            totalBalance: Number(agentsWithBlock.reduce((s, a) => s + a.balance, 0).toFixed(2)),
            totalBuy,
            totalSell,
            awaitingPay: pendingOrders,
            failedCount: cancelledOrders,
            totalOrders: ordersWithSold.length,
            completedOrders: completedList.length,
            pendingOrders,
            cancelledOrders,
            completedVolume: Number(completedList.reduce((s, o) => s + o.amount, 0).toFixed(2)),
            totalUpis: localUpisList.length,
            activeUpis: localUpisList.filter((u) => u.active).length,
          },
          agents: agentsWithBlock,
          orders: ordersWithSold,
          upis: localUpisList,
          events: adminEvents,
          invites: localInvitesList,
          websites: adminWebsites,
          banks: listCombinedBanks(),
          blockedTargets: adminBlockedTargets,
          siteSettings: adminSiteSettings,
          passkeys: listPasskeyInfo(),
        });
        return;
      }

      const [
        { data: accRows, error: accErr },
        { data: ordRows, error: ordErr },
        { data: upiRows, error: upiErr },
        { data: teamRows },
      ] = await Promise.all([
        sb
          .from('maxpay_accounts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500),
        sb
          .from('maxpay_orders')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500),
        sb
          .from('maxpay_linked_upis')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500),
        sb
          .from('maxpay_team_members')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(500),
      ]);

      if (accErr || ordErr || upiErr) {
        res.status(500).json({
          error:
            accErr?.message ||
            ordErr?.message ||
            upiErr?.message ||
            'Failed to load admin overview.',
        });
        return;
      }

      const agentByUserId = new Map<
        string,
        { phone: string; upiId: string; agentId: string; inviteCode: string }
      >();
      const agents: AdminAgentRecord[] = (accRows || []).map((r) => {
        const userId = String(r.user_id);
        const agentId = String(r.agent_id ?? '');
        const phone = String(r.phone ?? '');
        const upiId = String(r.upi_id ?? '');
        const inviteCode = String(r.invite_code ?? '');
        agentByUserId.set(userId, { phone, upiId, agentId, inviteCode });
        return {
          userId,
          agentId,
          phone,
          upiId,
          inviteCode,
          invitedBy: String(r.invited_by ?? ''),
          balance: Number(r.balance ?? 0),
          todayProfit: Number(r.today_profit ?? 0),
          totalProfit: Number(r.total_profit ?? 0),
          baseRewardPct: Number(r.base_reward_pct ?? 3.5),
          autoSelling: Boolean(r.auto_selling),
          sellFasterEnabled: Boolean(r.sell_faster_enabled),
          minOrderSize: Number(r.min_order_size ?? 100),
          maxOrderSize: Number(r.max_order_size ?? 100000),
          spentTotal: Number(r.spent_total ?? 0),
          bonusTotal: Number(r.bonus_total ?? 0),
          dailyBuyProgress: Number(r.daily_buy_progress ?? 0),
          teamCount: Number(r.team_count ?? 0),
          blocked:
            blockedKeys.has(userId) ||
            (phone ? blockedKeys.has(phone) : false) ||
            (agentId ? blockedKeys.has(agentId) : false),
          createdAt: r.created_at ? String(r.created_at) : undefined,
        };
      });

      const orders: AdminOrderRecord[] = (ordRows || []).map((r) => {
        const userId = String(r.user_id);
        const owner = agentByUserId.get(userId);
        const ordId = String(r.id);
        const soldInfo = soldOrdersMap.get(ordId);
        return {
          id: ordId,
          userId,
          agentId: String(r.agent_id ?? owner?.agentId ?? ''),
          phone: owner?.phone,
          userUpi: owner?.upiId || 'Not Linked',
          type: r.type as MaxPayOrder['type'],
          channel: String(r.channel ?? ''),
          amount: Number(r.amount ?? 0),
          rewardPct: Number(r.reward_pct ?? 0),
          bonusEarned: Number(r.bonus_earned ?? 0),
          status: r.status as MaxPayOrder['status'],
          dateTime: String(r.date_time ?? ''),
          upiId: r.upi_id ? String(r.upi_id) : undefined,
          soldAt: soldInfo?.soldAt,
          soldOrderId: soldInfo?.soldOrderId,
          targetAgentId: r.target_agent_id ? String(r.target_agent_id) : undefined,
          note: r.note ? String(r.note) : undefined,
        };
      });

      // Enrich agents with per-user buy/sell totals and latest activity timestamps
      for (const agent of agents) {
        const userOrders = orders.filter((o) => o.agentId === agent.agentId);
        const completedBuys = userOrders.filter(
          (o) => o.type === 'buy' && o.status === 'Completed'
        );
        const completedSells = userOrders.filter(
          (o) => o.type === 'sell' && o.status === 'Completed'
        );
        agent.totalBuyAmount = Number(
          completedBuys.reduce((s, o) => s + o.amount, 0).toFixed(2)
        );
        agent.totalBuyCount = completedBuys.length;
        agent.totalSellAmount = Number(
          completedSells.reduce((s, o) => s + o.amount, 0).toFixed(2)
        );
        if (completedBuys.length > 0) {
          agent.lastBuyAmount = completedBuys[0].amount;
          agent.lastBuyAt = completedBuys[0].dateTime;
        }
        const lastLoginEv = adminEvents.find(
          (e) => e.kind === 'login' && (e.agentId === agent.agentId || e.phone === agent.phone)
        );
        if (lastLoginEv) {
          agent.lastLoginAt = lastLoginEv.timestamp;
        }
      }

      const upis: AdminUpiRecord[] = (upiRows || []).map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        agentId: String(r.agent_id ?? ''),
        upiId: String(r.upi_id ?? ''),
        channelType: r.channel_type as 'buy' | 'sell',
        label: String(r.label ?? ''),
        partnerId: r.partner_id ? String(r.partner_id) : undefined,
        active: Boolean(r.active),
        addedAt: String(r.added_at ?? ''),
      }));

      const invites: AdminInviteRecord[] = (teamRows || []).map((r) => {
        const refOwner = agentByUserId.get(String(r.referrer_user_id ?? ''));
        const joinedAgent = agents.find((a) => a.agentId === String(r.agent_id ?? ''));
        return {
          id: String(r.id),
          referrerAgentId: refOwner?.agentId || 'Unknown',
          referrerPhone: refOwner?.phone,
          referrerInviteCode: refOwner?.inviteCode,
          agentId: String(r.agent_id ?? ''),
          phoneMasked: String(r.phone_masked ?? ''),
          joinedUserPhone: joinedAgent?.phone,
          joinedUserUpi: joinedAgent?.upiId,
          joinedAt: String(r.joined_at ?? ''),
          lastLoginAt: joinedAgent?.lastLoginAt,
          todayBuy: Number(r.today_buy ?? 0),
          commissionEarned: Number(r.commission_earned ?? 0),
        };
      });

      // Merge live events with derived order/registration events if feed is sparse
      const knownOrderIds = new Set(
        adminEvents.filter((e) => e.orderId).map((e) => e.orderId as string)
      );
      const derivedEvents: AdminActivityEvent[] = [];
      for (const ord of orders.slice(0, 120)) {
        if (knownOrderIds.has(ord.id)) continue;
        const owner = ord.userId ? agentByUserId.get(ord.userId) : undefined;
        const kind: AdminActivityKind =
          ord.status === 'Cancelled'
            ? 'failed'
            : ord.type === 'sell'
            ? 'sell'
            : ord.status === 'Pending'
            ? 'buy_started'
            : 'buy';
        derivedEvents.push({
          id: `ORD-EVT-${ord.id}`,
          kind,
          badge:
            ord.status === 'Cancelled'
              ? 'FAILED / CANCELLED'
              : ord.type === 'sell'
              ? 'SELL ORDER'
              : ord.status === 'Pending'
              ? 'BUY STARTED'
              : 'BUY COMPLETED',
          phone: owner?.phone || ord.phone || 'Unknown',
          agentId: ord.agentId,
          userUpi: owner?.upiId || 'Not Linked',
          description:
            ord.status === 'Cancelled'
              ? `Order cancelled / failed (${ord.channel}).`
              : ord.type === 'sell'
              ? `Sell payout order (${ord.channel}).`
              : `${ord.channel} ${ord.status.toLowerCase()} order.`,
          accountInfo: ord.upiId || ord.channel,
          orderId: ord.id,
          amount: ord.amount,
          timestamp: ord.dateTime,
        });
      }
      const combinedEvents = [...adminEvents, ...derivedEvents].slice(0, 300);

      const totalBalance = Number(
        agents.reduce((sum, a) => sum + a.balance, 0).toFixed(2)
      );
      const completedOrdersList = orders.filter(
        (o) => o.status === 'Completed'
      );
      const totalBuy = Number(
        completedOrdersList
          .filter((o) => o.type === 'buy')
          .reduce((s, o) => s + o.amount, 0)
          .toFixed(2)
      );
      const totalSell = Number(
        completedOrdersList
          .filter((o) => o.type === 'sell')
          .reduce((s, o) => s + o.amount, 0)
          .toFixed(2)
      );
      const completedVolume = Number(
        completedOrdersList.reduce((sum, o) => sum + o.amount, 0).toFixed(2)
      );
      const pendingOrders = orders.filter((o) => o.status === 'Pending').length;
      const buyStartedCount = adminEvents.filter(
        (e) => e.kind === 'buy_started'
      ).length;
      const cancelledOrders = orders.filter(
        (o) => o.status === 'Cancelled'
      ).length;

      res.json({
        mode: 'supabase',
        stats: {
          totalAgents: agents.length,
          blockedUsers: agents.filter((a) => a.blocked).length,
          totalBalance,
          totalBuy,
          totalSell,
          awaitingPay: pendingOrders + buyStartedCount,
          failedCount: cancelledOrders,
          totalOrders: orders.length,
          completedOrders: completedOrdersList.length,
          pendingOrders,
          cancelledOrders,
          completedVolume,
          totalUpis: upis.length,
          activeUpis: upis.filter((u) => u.active).length,
        },
        agents,
        orders,
        upis,
        events: combinedEvents,
        invites,
        websites: adminWebsites,
        banks: listCombinedBanks(),
        blockedTargets: adminBlockedTargets,
        siteSettings: adminSiteSettings,
        passkeys: listPasskeyInfo(),
      });
    }
  );

  app.patch(
    '/api/admin/agents/:userId',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getAdminClient();
      if (!sb) {
        const userId = String(req.params.userId ?? '').trim();
        const localUser =
          localUsers.get(userId) ||
          Array.from(localUsers.values()).find(
            (u) => u.phone === userId || u.account.agentId === userId
          );
        const localAgent = adminLocalAgents.find(
          (a) => a.userId === userId || a.phone === userId || a.agentId === userId
        );
        if (!localAgent && !localUser) {
          res.status(404).json({ error: 'Agent not found.' });
          return;
        }
        const applyPatch = (target: {
          balance: number;
          baseRewardPct: number;
          minOrderSize: number;
          maxOrderSize: number;
          autoSelling: boolean;
          sellFasterEnabled: boolean;
        }) => {
          if (req.body?.balance !== undefined) {
            const val = Number(req.body.balance);
            if (Number.isFinite(val) && val >= 0) target.balance = Number(val.toFixed(2));
          }
          if (req.body?.baseRewardPct !== undefined) {
            const val = Number(req.body.baseRewardPct);
            if (Number.isFinite(val) && val >= 0 && val <= 50) {
              target.baseRewardPct = Number(val.toFixed(2));
            }
          }
          if (req.body?.minOrderSize !== undefined) {
            target.minOrderSize = Math.max(100, Math.floor(Number(req.body.minOrderSize) || 100));
          }
          if (req.body?.maxOrderSize !== undefined) {
            target.maxOrderSize = Math.min(
              500000,
              Math.max(target.minOrderSize, Math.floor(Number(req.body.maxOrderSize) || 100000))
            );
          }
          if (typeof req.body?.autoSelling === 'boolean') target.autoSelling = req.body.autoSelling;
          if (typeof req.body?.sellFasterEnabled === 'boolean') {
            target.sellFasterEnabled = req.body.sellFasterEnabled;
          }
        };
        if (localUser) {
          applyPatch(localUser.account);
          saveLocalUsers();
        }
        if (localAgent) {
          applyPatch(localAgent);
          saveAdminState();
        }
        res.json({ ok: true, agent: localAgent || (localUser ? { ...localUser.account, userId: localUser.userId } : null) });
        return;
      }
      const userId = String(req.params.userId ?? '').trim();
      if (!userId) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };

      if (req.body?.balance !== undefined) {
        const balanceVal = Number(req.body.balance);
        if (!Number.isFinite(balanceVal) || balanceVal < 0 || balanceVal > 100000000) {
          res.status(400).json({ error: 'Invalid balance amount.' });
          return;
        }
        patch.balance = Number(balanceVal.toFixed(2));
      }
      if (req.body?.baseRewardPct !== undefined) {
        const pct = Number(req.body.baseRewardPct);
        if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
          res.status(400).json({ error: 'Reward % must be between 0 and 50.' });
          return;
        }
        patch.base_reward_pct = Number(pct.toFixed(2));
      }
      if (req.body?.minOrderSize !== undefined) {
        const minVal = Math.max(100, Math.floor(Number(req.body.minOrderSize) || 100));
        patch.min_order_size = minVal;
      }
      if (req.body?.maxOrderSize !== undefined) {
        const maxVal = Math.min(500000, Math.max(100, Math.floor(Number(req.body.maxOrderSize) || 100000)));
        patch.max_order_size = maxVal;
      }
      if (
        patch.min_order_size !== undefined &&
        patch.max_order_size !== undefined &&
        Number(patch.max_order_size) < Number(patch.min_order_size)
      ) {
        patch.max_order_size = patch.min_order_size;
      }
      if (typeof req.body?.autoSelling === 'boolean') {
        patch.auto_selling = req.body.autoSelling;
      }
      if (typeof req.body?.sellFasterEnabled === 'boolean') {
        patch.sell_faster_enabled = req.body.sellFasterEnabled;
      }

      const { data: updated, error } = await sb
        .from('maxpay_accounts')
        .update(patch)
        .eq('user_id', userId)
        .select('*')
        .single();

      if (error || !updated) {
        res.status(400).json({ error: error?.message || 'Agent update failed.' });
        return;
      }

      res.json({
        ok: true,
        agent: {
          userId: String(updated.user_id),
          agentId: String(updated.agent_id ?? ''),
          phone: String(updated.phone ?? ''),
          upiId: String(updated.upi_id ?? ''),
          inviteCode: String(updated.invite_code ?? ''),
          invitedBy: String(updated.invited_by ?? ''),
          balance: Number(updated.balance ?? 0),
          todayProfit: Number(updated.today_profit ?? 0),
          totalProfit: Number(updated.total_profit ?? 0),
          baseRewardPct: Number(updated.base_reward_pct ?? 3.5),
          autoSelling: Boolean(updated.auto_selling),
          sellFasterEnabled: Boolean(updated.sell_faster_enabled),
          minOrderSize: Number(updated.min_order_size ?? 100),
          maxOrderSize: Number(updated.max_order_size ?? 100000),
          spentTotal: Number(updated.spent_total ?? 0),
          bonusTotal: Number(updated.bonus_total ?? 0),
          dailyBuyProgress: Number(updated.daily_buy_progress ?? 0),
          teamCount: Number(updated.team_count ?? 0),
          createdAt: updated.created_at ? String(updated.created_at) : undefined,
        } satisfies AdminAgentRecord,
      });
    }
  );

  app.patch(
    '/api/admin/orders/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getAdminClient();
      if (!sb) {
        const orderId = String(req.params.id ?? '').trim();
        const nextStatus = String(req.body?.status ?? '');
        if (!['Pending', 'Completed', 'Cancelled'].includes(nextStatus)) {
          res.status(400).json({ error: 'Invalid order status.' });
          return;
        }
        const localOrd = adminLocalOrders.find((o) => o.id === orderId);
        let userOrd: MaxPayOrder | undefined;
        let ownerUser: LocalUserRecord | undefined;
        for (const u of localUsers.values()) {
          const found = u.orders.find((o) => o.id === orderId);
          if (found) {
            userOrd = found;
            ownerUser = u;
            break;
          }
        }
        if (!localOrd && !userOrd) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        const nowTs = formatActivityTimestamp();
        if (localOrd) {
          localOrd.status = nextStatus as MaxPayOrder['status'];
          localOrd.updatedAt = nowTs;
          saveAdminState();
        }
        if (userOrd && ownerUser) {
          const prevStatus = userOrd.status;
          userOrd.status = nextStatus as MaxPayOrder['status'];
          userOrd.updatedAt = nowTs;
          if (prevStatus !== 'Completed' && nextStatus === 'Completed') {
            ownerUser.account = {
              ...applyOrderToAccount(ownerUser.account, userOrd),
              password: '',
            };
          }
          saveLocalUsers();
        }
        res.json({ ok: true, id: orderId, status: nextStatus });
        return;
      }
      const orderId = String(req.params.id ?? '').trim();
      const nextStatus = String(req.body?.status ?? '');
      if (!['Pending', 'Completed', 'Cancelled'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }

      const { data: ordRow, error: fetchErr } = await sb
        .from('maxpay_orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (fetchErr || !ordRow) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const prevStatus = String(ordRow.status);
      const { error: updOrdErr } = await sb
        .from('maxpay_orders')
        .update({ status: nextStatus })
        .eq('id', orderId);

      if (updOrdErr) {
        res.status(500).json({ error: updOrdErr.message });
        return;
      }

      if (prevStatus !== 'Completed' && nextStatus === 'Completed') {
        const userId = String(ordRow.user_id);
        const { data: accRow } = await sb
          .from('maxpay_accounts')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();

        if (accRow) {
          const currentAccount = mapAccountRow(
            accRow as Record<string, unknown>
          );
          const nextAccount = applyOrderToAccount(currentAccount, {
            type: ordRow.type as MaxPayOrder['type'],
            channel: String(ordRow.channel ?? ''),
            amount: Number(ordRow.amount ?? 0),
            bonusEarned: Number(ordRow.bonus_earned ?? 0),
            status: 'Completed',
          });
          await sb
            .from('maxpay_accounts')
            .update(accountToDbRow(userId, nextAccount))
            .eq('user_id', userId);
        }
      }

      res.json({ ok: true, id: orderId, status: nextStatus });
    }
  );

  app.post(
    '/api/admin/orders/:id/sell',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getAdminClient();
      if (!sb) {
        const orderId = String(req.params.id ?? '').trim();
        if (soldOrdersMap.has(orderId)) {
          res.status(409).json({ error: 'This buy order has already been sold.' });
          return;
        }
        const localOrd = adminLocalOrders.find((o) => o.id === orderId);
        if (!localOrd) {
          res.status(404).json({ error: 'Order not found.' });
          return;
        }
        if (localOrd.type !== 'buy' || localOrd.status !== 'Completed') {
          res.status(400).json({ error: 'Only completed buy orders can be sold.' });
          return;
        }
        const soldAt = formatActivityTimestamp();
        const sellOrderId = `SELL-${Date.now().toString().slice(-6)}`;
        localOrd.soldAt = soldAt;
        localOrd.soldOrderId = sellOrderId;
        localOrd.updatedAt = soldAt;
        soldOrdersMap.set(orderId, { soldAt, soldOrderId: sellOrderId });
        const channel = `${localOrd.channel || 'UPI'} Sell`;
        adminLocalOrders.unshift({
          id: sellOrderId,
          type: 'sell',
          channel,
          amount: localOrd.amount,
          rewardPct: 0,
          bonusEarned: 0,
          status: 'Completed',
          dateTime: soldAt,
          updatedAt: soldAt,
          upiId: localOrd.userUpi || localOrd.upiId,
          bankRef: localOrd.bankRef,
          utr: localOrd.utr,
          agentId: localOrd.agentId,
          phone: localOrd.phone,
          userUpi: localOrd.userUpi,
          note: `Admin quick sell from #${orderId}`,
        });
        const localAgent = adminLocalAgents.find(
          (a) =>
            (localOrd.phone && a.phone === localOrd.phone) ||
            (localOrd.agentId && a.agentId === localOrd.agentId)
        );
        if (localAgent) {
          localAgent.balance = Math.max(0, Number((localAgent.balance - localOrd.amount).toFixed(2)));
          localAgent.totalSellAmount = Number(
            ((localAgent.totalSellAmount ?? 0) + localOrd.amount).toFixed(2)
          );
        }
        for (const u of localUsers.values()) {
          const found = u.orders.find((o) => o.id === orderId);
          if (found) {
            found.soldAt = soldAt;
            found.soldOrderId = sellOrderId;
            found.updatedAt = soldAt;
            u.orders.unshift({
              id: sellOrderId,
              type: 'sell',
              channel,
              amount: localOrd.amount,
              rewardPct: 0,
              bonusEarned: 0,
              status: 'Completed',
              dateTime: soldAt,
              updatedAt: soldAt,
              upiId: localOrd.userUpi || localOrd.upiId,
              bankRef: localOrd.bankRef,
              utr: localOrd.utr,
              note: `Admin quick sell from #${orderId}`,
            });
            u.account.balance = Math.max(
              0,
              Number((u.account.balance - localOrd.amount).toFixed(2))
            );
            saveLocalUsers();
            break;
          }
        }
        saveAdminState();
        recordAdminEvent({
          kind: 'sell',
          badge: 'SELL ORDER',
          phone: localOrd.phone || 'Unknown',
          agentId: localOrd.agentId,
          userUpi: localOrd.userUpi || 'Not Linked',
          description: `Quick sell executed from Buy #${orderId} (${channel}).`,
          accountInfo: localOrd.userUpi || localOrd.upiId || channel,
          orderId: sellOrderId,
          amount: localOrd.amount,
          utr: localOrd.utr,
          proofDataUrl: localOrd.proofDataUrl,
        });
        res.json({ ok: true, soldAt, soldOrderId: sellOrderId, amount: localOrd.amount });
        return;
      }
      const orderId = String(req.params.id ?? '').trim();
      if (soldOrdersMap.has(orderId)) {
        res.status(409).json({ error: 'This buy order has already been sold.' });
        return;
      }

      const { data: ordRow, error: fetchErr } = await sb
        .from('maxpay_orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (fetchErr || !ordRow) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (String(ordRow.type) !== 'buy' || String(ordRow.status) !== 'Completed') {
        res.status(400).json({ error: 'Only completed buy orders can be sold.' });
        return;
      }

      const userId = String(ordRow.user_id);
      const agentId = String(ordRow.agent_id ?? '');
      const sellAmount = Number(ordRow.amount ?? 0);
      const soldAt = formatActivityTimestamp();
      const sellOrderId = `SELL-${Date.now().toString().slice(-6)}`;

      const { data: accRow } = await sb
        .from('maxpay_accounts')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      const userUpi = accRow ? String(accRow.upi_id ?? '') : '';
      const userPhone = accRow ? String(accRow.phone ?? '') : 'Unknown';
      const channel = `${String(ordRow.channel ?? 'UPI')} Sell`;

      const { error: insErr } = await sb.from('maxpay_orders').insert({
        id: sellOrderId,
        user_id: userId,
        agent_id: agentId,
        type: 'sell',
        channel,
        amount: sellAmount,
        reward_pct: 0,
        bonus_earned: 0,
        status: 'Completed',
        date_time: soldAt,
        upi_id: userUpi || (ordRow.upi_id ? String(ordRow.upi_id) : null),
        target_agent_id: null,
        note: `Admin quick sell from #${orderId}`,
      });

      if (insErr) {
        res.status(500).json({ error: insErr.message });
        return;
      }

      if (accRow) {
        const currentAccount = mapAccountRow(accRow as Record<string, unknown>);
        const nextBalance = Math.max(
          0,
          Number((currentAccount.balance - sellAmount).toFixed(2))
        );
        await sb
          .from('maxpay_accounts')
          .update(accountToDbRow(userId, { ...currentAccount, balance: nextBalance }))
          .eq('user_id', userId);
      }

      soldOrdersMap.set(orderId, { soldAt, soldOrderId: sellOrderId });
      saveAdminState();
      recordAdminEvent({
        kind: 'sell',
        badge: 'SELL ORDER',
        phone: userPhone,
        agentId,
        userUpi: userUpi || 'Not Linked',
        description: `Quick sell executed from Buy #${orderId} (${channel}).`,
        accountInfo: userUpi || String(ordRow.upi_id ?? channel),
        orderId: sellOrderId,
        amount: sellAmount,
      });

      res.json({ ok: true, soldAt, soldOrderId: sellOrderId, amount: sellAmount });
    }
  );

  app.patch(
    '/api/admin/upis/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getAdminClient();
      if (!sb) {
        res.status(503).json({ error: 'Supabase backend is not connected.' });
        return;
      }
      const id = String(req.params.id ?? '').trim();
      const active = Boolean(req.body?.active);
      const { error } = await sb
        .from('maxpay_linked_upis')
        .update({ active })
        .eq('id', id);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/admin/upis/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const sb = getAdminClient();
      if (!sb) {
        res.status(503).json({ error: 'Supabase backend is not connected.' });
        return;
      }
      const id = String(req.params.id ?? '').trim();
      const { error } = await sb
        .from('maxpay_linked_upis')
        .delete()
        .eq('id', id);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
    }
  );

  // User block / unblock toggle (enforced on login & orders)
  app.patch(
    '/api/admin/agents/:id/block',
    requireAdmin,
    (req: Request, res: Response) => {
      const id = String(req.params.id ?? '').trim();
      const blocked = Boolean(req.body?.blocked);
      const keys = [
        id,
        String(req.body?.phone ?? '').trim(),
        String(req.body?.agentId ?? '').trim(),
      ].filter(Boolean);
      if (keys.length === 0) {
        res.status(400).json({ error: 'Agent identifier required.' });
        return;
      }
      for (const k of keys) {
        if (blocked) blockedKeys.add(k);
        else blockedKeys.delete(k);
      }
      if (blocked) {
        revokeLocalSessionsForKeys(new Set(keys));
      }
      saveAdminState();
      res.json({ ok: true, blocked });
    }
  );

  // Admin Websites & Content management (Buy Orders, App Links, Banners, Guides, Support, Cards)
  app.post(
    '/api/admin/websites',
    requireAdmin,
    (req: Request, res: Response) => {
      const category =
        String(req.body?.category ?? 'Custom Website Card')
          .trim()
          .slice(0, 50) || 'Custom Website Card';
      const rawUrl = String(req.body?.url ?? '').trim();
      const validatedUrl = rawUrl ? sanitizeHttpUrl(rawUrl) : '';
      if (rawUrl && !validatedUrl) {
        res.status(400).json({
          error: 'URL must start with http:// or https://',
        });
        return;
      }

      const partnerName = String(req.body?.partnerName ?? '').trim().slice(0, 80);
      const walletTag = String(req.body?.walletTag ?? '').trim().slice(0, 50);
      const rawChannel = String(req.body?.channel ?? 'UPI Plus');
      const channel: 'UPI Plus' | 'UPI' | 'USDT' =
        rawChannel === 'UPI' || rawChannel === 'USDT' ? rawChannel : 'UPI Plus';
      const orderPrice =
        req.body?.orderPrice !== undefined && req.body?.orderPrice !== ''
          ? Math.max(1, Math.min(500000, Number(req.body.orderPrice) || 0))
          : undefined;
      const rewardPct =
        req.body?.rewardPct !== undefined && req.body?.rewardPct !== ''
          ? Math.max(0, Math.min(50, Number(req.body.rewardPct) || 0))
          : undefined;
      const tagText = String(req.body?.tagText ?? '').trim().slice(0, 50);

      const name =
        String(req.body?.name ?? '').trim().slice(0, 120) ||
        (category === 'Buy Order' && orderPrice
          ? `${partnerName || channel} · ₹${orderPrice}`
          : '');

      if (!name) {
        res.status(400).json({
          error:
            category === 'Buy Order'
              ? 'Order Price is required for Buy Order items.'
              : 'Title / Name is required.',
        });
        return;
      }

      const record: AdminWebsiteRecord = {
        id: `WEB-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        name,
        url: validatedUrl || '',
        category,
        partnerName: partnerName || undefined,
        walletTag: walletTag || undefined,
        channel,
        orderPrice,
        rewardPct,
        tagText: tagText || undefined,
        active: true,
        addedAt: formatActivityTimestamp(),
      };
      adminWebsites.unshift(record);
      saveAdminState();
      res.status(201).json({ ok: true, website: record });
    }
  );

  app.patch(
    '/api/admin/websites/:id',
    requireAdmin,
    (req: Request, res: Response) => {
      const id = String(req.params.id ?? '').trim();
      const target = adminWebsites.find((w) => w.id === id);
      if (!target) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }
      target.active = Boolean(req.body?.active);
      saveAdminState();
      res.json({ ok: true, website: target });
    }
  );

  app.delete(
    '/api/admin/websites/:id',
    requireAdmin,
    (req: Request, res: Response) => {
      const id = String(req.params.id ?? '').trim();
      const idx = adminWebsites.findIndex((w) => w.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Website not found.' });
        return;
      }
      adminWebsites.splice(idx, 1);
      saveAdminState();
      res.json({ ok: true });
    }
  );

  // Admin custom receiving bank accounts management
  app.post('/api/admin/banks', requireAdmin, (req: Request, res: Response) => {
    const holderName = String(req.body?.holderName ?? '').trim().slice(0, 80);
    const accountNumber = String(req.body?.accountNumber ?? '')
      .replace(/\s+/g, '')
      .slice(0, 32);
    const ifsc = String(req.body?.ifsc ?? '').trim().toUpperCase().slice(0, 16);
    const bankName = String(req.body?.bankName ?? '').trim().slice(0, 80);
    const tier = req.body?.tier === 'high' ? 'high' : 'standard';

    if (!holderName || !accountNumber || !ifsc || !bankName) {
      res.status(400).json({ error: 'All bank fields are required.' });
      return;
    }
    const bank: AdminBankRecord = {
      id: `bk-custom-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      holderName,
      accountNumber,
      ifsc,
      bankName,
      tier,
      isCustom: true,
    };
    adminCustomBanks.unshift(bank);
    saveAdminState();
    res.status(201).json({ ok: true, bank });
  });

  app.delete(
    '/api/admin/banks/:id',
    requireAdmin,
    (req: Request, res: Response) => {
      const id = String(req.params.id ?? '').trim();
      const idx = adminCustomBanks.findIndex((b) => b.id === id);
      if (idx === -1) {
        res
          .status(404)
          .json({ error: 'Custom bank not found (default banks cannot be deleted).' });
        return;
      }
      adminCustomBanks.splice(idx, 1);
      saveAdminState();
      res.json({ ok: true });
    }
  );

  app.patch(
    '/api/admin/banks/:id/block',
    requireAdmin,
    (req: Request, res: Response) => {
      const id = String(req.params.id ?? '').trim();
      const accountNumber = String(req.body?.accountNumber ?? '').trim();
      const blocked = Boolean(req.body?.blocked);
      if (blocked) {
        if (id) blockedBankKeys.add(id);
        if (accountNumber) blockedBankKeys.add(accountNumber);
      } else {
        if (id) blockedBankKeys.delete(id);
        if (accountNumber) blockedBankKeys.delete(accountNumber);
      }
      saveAdminState();
      res.json({ ok: true, blocked });
    }
  );

  // Block / Unblock any custom UPI ID or Bank Account Number
  app.post(
    '/api/admin/blocked-targets',
    requireAdmin,
    (req: Request, res: Response) => {
      const target = String(req.body?.target ?? '').trim().slice(0, 120);
      const label = String(req.body?.label ?? '').trim().slice(0, 80) || 'Custom Block';
      if (!target) {
        res.status(400).json({ error: 'UPI ID or Account Number is required.' });
        return;
      }
      const existingIdx = adminBlockedTargets.findIndex(
        (b) => b.target.toLowerCase() === target.toLowerCase()
      );
      if (existingIdx >= 0) {
        adminBlockedTargets.splice(existingIdx, 1);
        blockedKeys.delete(target);
        blockedBankKeys.delete(target);
        saveAdminState();
        res.json({ ok: true, action: 'unblocked', target });
        return;
      }
      const entry: AdminBlockedTarget = {
        id: `BLK-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        target,
        label,
        addedAt: formatActivityTimestamp(),
      };
      adminBlockedTargets.unshift(entry);
      blockedKeys.add(target);
      blockedBankKeys.add(target);
      saveAdminState();
      res.status(201).json({ ok: true, action: 'blocked', entry });
    }
  );

  // Website / Token / Order Boost / App Link settings
  app.post(
    '/api/admin/settings',
    requireAdmin,
    (req: Request, res: Response) => {
      const rawAppLink = String(req.body?.appLink ?? '').trim();
      if (rawAppLink) {
        const cleanUrl = sanitizeHttpUrl(rawAppLink);
        if (!cleanUrl) {
          res.status(400).json({
            error: 'App Download Link must start with http:// or https://',
          });
          return;
        }
        adminSiteSettings.appLink = cleanUrl;
      } else if (req.body?.appLink === '') {
        adminSiteSettings.appLink = '';
      }
      if (typeof req.body?.appButtonLabel === 'string') {
        adminSiteSettings.appButtonLabel =
          req.body.appButtonLabel.trim().slice(0, 60) || 'Download Official App';
      }
      if (typeof req.body?.appVersion === 'string') {
        adminSiteSettings.appVersion =
          req.body.appVersion.trim().slice(0, 20) || '3.0.0';
      }
      if (req.body?.startingOrderNo !== undefined) {
        const digits = String(req.body.startingOrderNo).replace(/\D/g, '').slice(0, 24);
        if (digits) adminSiteSettings.startingOrderNo = digits;
      }
      if (req.body?.extraLiveBuyOrders !== undefined) {
        const n = Math.floor(Number(req.body.extraLiveBuyOrders) || 0);
        adminSiteSettings.extraLiveBuyOrders = Math.max(0, Math.min(50, n));
      }
      if (typeof req.body?.tokenName === 'string') {
        adminSiteSettings.tokenName =
          req.body.tokenName.trim().slice(0, 24) || 'IToken';
      }
      if (req.body?.usdtRate !== undefined) {
        const rate = Number(req.body.usdtRate);
        if (Number.isFinite(rate) && rate > 0 && rate < 10000) {
          adminSiteSettings.usdtRate = Number(rate.toFixed(2));
        }
      }
      if (req.body?.defaultRewardPct !== undefined) {
        const pct = Number(req.body.defaultRewardPct);
        if (Number.isFinite(pct) && pct >= 0 && pct <= 50) {
          adminSiteSettings.defaultRewardPct = Number(pct.toFixed(2));
        }
      }
      if (req.body?.dailyTarget !== undefined) {
        const dt = Number(req.body.dailyTarget);
        if (Number.isFinite(dt) && dt >= 100 && dt <= 10000000) {
          adminSiteSettings.dailyTarget = Math.floor(dt);
        }
      }
      if (req.body?.dailyBonus !== undefined) {
        const db = Number(req.body.dailyBonus);
        if (Number.isFinite(db) && db >= 0 && db <= 1000000) {
          adminSiteSettings.dailyBonus = Math.floor(db);
        }
      }
      if (typeof req.body?.siteName === 'string') {
        adminSiteSettings.siteName =
          req.body.siteName.trim().slice(0, 40) || 'MaxPay';
      }
      if (typeof req.body?.siteTagline === 'string') {
        adminSiteSettings.siteTagline =
          req.body.siteTagline.trim().slice(0, 80) || 'Agent Payment Gateway';
      }
      saveAdminState();
      res.json({ ok: true, settings: adminSiteSettings });
    }
  );

  // Safe operational Zero All Data (clears activity logs, custom items & blocks; never deletes Supabase tables/users, admin password, or passkeys)
  app.post(
    '/api/admin/zero-all',
    requireAdmin,
    (_req: Request, res: Response) => {
      adminEvents.length = 0;
      adminWebsites.length = 0;
      adminBlockedTargets.length = 0;
      adminCustomBanks.length = 0;
      blockedKeys.clear();
      blockedBankKeys.clear();
      soldOrdersMap.clear();
      adminLocalAgents.length = 0;
      adminLocalOrders.length = 0;
      for (const u of localUsers.values()) {
        u.orders = [];
        u.teamMembers = [];
        u.account = {
          ...INITIAL_ACCOUNT,
          phone: u.phone,
          password: '',
          agentId: u.account.agentId,
          upiId: u.account.upiId,
          inviteCode: u.account.inviteCode,
          invitedBy: u.account.invitedBy,
        };
      }
      saveLocalUsers();
      Object.assign(adminSiteSettings, DEFAULT_SITE_SETTINGS);
      saveAdminState();
      res.json({ ok: true, settings: adminSiteSettings });
    }
  );

  // =========================================================================
  // WebAuthn Fingerprint / Biometric Passkey Endpoints (Admin Panel)
  // =========================================================================
  app.post(
    '/api/admin/passkey/register/options',
    requireAdmin,
    (req: Request, res: Response) => {
      pruneChallenges();
      const ctx = getRequestRpContext(req);
      if (!ctx) {
        res.status(400).json({
          error: 'Could not verify request origin for biometric setup.',
        });
        return;
      }
      const challenge = crypto.randomBytes(32).toString('base64url');
      webauthnChallenges.set(challenge, {
        purpose: 'register',
        rpId: ctx.rpId,
        expectedOrigin: ctx.expectedOrigin,
        expiresAt: Date.now() + 120000,
      });
      res.json({
        challenge,
        rp: { name: 'MaxPay Admin Panel', id: ctx.rpId },
        user: {
          id: Buffer.from('maxpay-admin-owner').toString('base64url'),
          name: 'admin@maxpay',
          displayName: 'MaxPay Admin',
        },
        excludeCredentials: adminPasskeys.map((p) => ({
          id: p.id,
          type: 'public-key',
        })),
      });
    }
  );

  app.post(
    '/api/admin/passkey/register/verify',
    requireAdmin,
    (req: Request, res: Response) => {
      pruneChallenges();
      const credentialId = String(req.body?.id ?? '').trim();
      const clientDataJSONB64 = String(req.body?.clientDataJSON ?? '').trim();
      const publicKeySpkiB64 = String(req.body?.publicKeySpki ?? '').trim();
      const alg = Number(req.body?.alg ?? -7);
      const label =
        String(req.body?.label ?? 'Fingerprint Device').trim().slice(0, 60) ||
        'Fingerprint Device';

      if (!credentialId || !clientDataJSONB64 || !publicKeySpkiB64) {
        res.status(400).json({ error: 'Incomplete passkey registration data.' });
        return;
      }

      let clientData: { type?: string; challenge?: string; origin?: string };
      try {
        clientData = JSON.parse(
          Buffer.from(clientDataJSONB64, 'base64url').toString('utf8')
        ) as { type?: string; challenge?: string; origin?: string };
      } catch {
        res.status(400).json({ error: 'Invalid clientDataJSON payload.' });
        return;
      }

      if (clientData.type !== 'webauthn.create' || !clientData.challenge) {
        res.status(400).json({ error: 'Invalid passkey registration type.' });
        return;
      }

      const challengeEntry = webauthnChallenges.get(clientData.challenge);
      webauthnChallenges.delete(clientData.challenge);
      if (
        !challengeEntry ||
        challengeEntry.purpose !== 'register' ||
        challengeEntry.expiresAt <= Date.now()
      ) {
        res.status(400).json({ error: 'Passkey challenge expired. Try again.' });
        return;
      }
      if (clientData.origin !== challengeEntry.expectedOrigin) {
        res.status(400).json({
          error: 'Origin mismatch during fingerprint registration.',
        });
        return;
      }

      try {
        const spkiBuf = Buffer.from(publicKeySpkiB64, 'base64url');
        // Validate that the supplied key parses as a real SPKI public key
        crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });
      } catch {
        res.status(400).json({ error: 'Invalid biometric public key format.' });
        return;
      }

      const existingIdx = adminPasskeys.findIndex((p) => p.id === credentialId);
      const record: StoredPasskey = {
        id: credentialId,
        publicKeySpkiBase64: publicKeySpkiB64,
        alg: alg === -257 ? -257 : -7,
        counter: 0,
        label,
        rpId: challengeEntry.rpId,
        createdAt: formatActivityTimestamp(),
      };
      if (existingIdx >= 0) {
        adminPasskeys[existingIdx] = record;
      } else {
        adminPasskeys.push(record);
      }
      saveAdminPasskeys();

      res.status(201).json({
        ok: true,
        status: buildAdminStatusPayload(true),
        passkeys: listPasskeyInfo(),
      });
    }
  );

  app.delete(
    '/api/admin/passkey/:id',
    requireAdmin,
    (req: Request, res: Response) => {
      const id = String(req.params.id ?? '').trim();
      const idx = adminPasskeys.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Fingerprint passkey not found.' });
        return;
      }
      adminPasskeys.splice(idx, 1);
      saveAdminPasskeys();
      res.json({
        ok: true,
        status: buildAdminStatusPayload(true),
        passkeys: listPasskeyInfo(),
      });
    }
  );

  app.post('/api/admin/passkey/login/options', (_req: Request, res: Response) => {
    res.status(403).json({
      error:
        'Admin panel bina password diye nahi khulega. Pehle Admin password se sign in karein.',
    });
  });

  app.post(
    '/api/admin/passkey/reauth/options',
    requireAdmin,
    (req: Request, res: Response) => {
      pruneChallenges();
      if (adminPasskeys.length === 0) {
        res.status(400).json({
          error: 'Pehle Fingerprint setup karein, phir Fingerprint se password change verify kar sakte hain.',
        });
        return;
      }
      const ctx = getRequestRpContext(req);
      if (!ctx) {
        res.status(400).json({ error: 'Could not verify request origin.' });
        return;
      }
      const matching = adminPasskeys.filter((p) => !p.rpId || p.rpId === ctx.rpId);
      if (matching.length === 0) {
        const otherRp = adminPasskeys[0]?.rpId || 'dusre link';
        res.status(409).json({
          error: `Ye fingerprint "${otherRp}" par set hua tha. Password change karne ke liye usi link par kholein ya is link par naya Fingerprint set karein.`,
        });
        return;
      }
      const challenge = crypto.randomBytes(32).toString('base64url');
      webauthnChallenges.set(challenge, {
        purpose: 'reauth',
        rpId: ctx.rpId,
        expectedOrigin: ctx.expectedOrigin,
        expiresAt: Date.now() + 120000,
      });
      res.json({
        challenge,
        rpId: ctx.rpId,
        allowCredentials: matching.map((p) => ({
          id: p.id,
          type: 'public-key',
        })),
      });
    }
  );

  app.post('/api/admin/passkey/login/verify', (_req: Request, res: Response) => {
    res.status(403).json({
      error:
        'Admin panel bina password diye nahi khulega. Pehle Admin password se sign in karein.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`MaxPay server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
