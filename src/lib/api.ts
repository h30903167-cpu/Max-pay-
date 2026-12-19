import type {
  AdminActivityKind,
  AdminAgentRecord,
  AdminBankRecord,
  AdminOverviewPayload,
  AdminPasskeyInfo,
  AdminSiteSettings,
  AdminStatusInfo,
  AdminWebsiteRecord,
  LinkedUpi,
  MaxPayAccount,
  MaxPayOrder,
  PublicSiteConfig,
  TeamMember,
} from '../types/maxpay';

export interface AccountBundle {
  account: MaxPayAccount;
  orders: MaxPayOrder[];
  linkedUpis: LinkedUpi[];
  teamMembers: TeamMember[];
}

// Keep verified Bearer session token strictly in JS memory (never in localStorage/sessionStorage)
let sessionBearerToken: string | null = null;

export function hasActiveBearerSession(): boolean {
  return Boolean(sessionBearerToken);
}

export function clearBearerSession(): void {
  sessionBearerToken = null;
}

function authHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (sessionBearerToken) {
    headers.Authorization = `Bearer ${sessionBearerToken}`;
  }
  return headers;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = 10000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function restoreSessionApi(): Promise<
  | { configured: false }
  | { configured: true; ok: true; bundle: AccountBundle }
  | { configured: true; ok: false }
> {
  try {
    const res = await fetchWithTimeout('/api/session', {
      method: 'GET',
      credentials: 'include',
      headers: authHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      token?: string;
      bundle?: AccountBundle;
    };
    if (res.status === 503 || data.configured === false) {
      return { configured: false };
    }
    if (!res.ok || !data.token || !data.bundle) {
      return { configured: true, ok: false };
    }
    sessionBearerToken = data.token;
    return { configured: true, ok: true, bundle: data.bundle };
  } catch {
    return { configured: false };
  }
}

export async function logoutViaApi(): Promise<void> {
  const headers = authHeaders();
  sessionBearerToken = null;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers,
    });
  } catch {
    // Ignore network failures on logout
  }
}

export async function registerViaApi(params: {
  phone: string;
  password: string;
  upiId: string;
  invitedBy: string;
}): Promise<
  | { configured: false }
  | { configured: true; ok: true; bundle: AccountBundle }
  | { configured: true; ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      token?: string;
      bundle?: AccountBundle;
      error?: string;
    };

    if (res.status === 503 || data.configured === false) {
      return { configured: false };
    }
    if (!res.ok || !data.token || !data.bundle) {
      return {
        configured: true,
        ok: false,
        error: data.error || 'Registration failed.',
      };
    }

    sessionBearerToken = data.token;
    return { configured: true, ok: true, bundle: data.bundle };
  } catch {
    return { configured: false };
  }
}

export async function loginViaApi(params: {
  phone: string;
  password: string;
}): Promise<
  | { configured: false }
  | { configured: true; ok: true; bundle: AccountBundle }
  | { configured: true; ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      token?: string;
      bundle?: AccountBundle;
      error?: string;
    };

    if (res.status === 503 || data.configured === false) {
      return { configured: false };
    }
    if (!res.ok || !data.token || !data.bundle) {
      return {
        configured: true,
        ok: false,
        error: data.error || 'Invalid phone number or password.',
      };
    }

    sessionBearerToken = data.token;
    return { configured: true, ok: true, bundle: data.bundle };
  } catch {
    return { configured: false };
  }
}

export async function patchAccountSettingsApi(patch: {
  autoSelling?: boolean;
  sellFasterEnabled?: boolean;
  minOrderSize?: number;
  maxOrderSize?: number;
}): Promise<{ ok: true; account: MaxPayAccount } | { ok: false; error?: string }> {
  if (!sessionBearerToken) return { ok: false };
  try {
    const res = await fetch('/api/account', {
      method: 'PATCH',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as {
      account?: MaxPayAccount;
      error?: string;
    };
    if (!res.ok || !data.account) {
      return { ok: false, error: data.error };
    }
    return { ok: true, account: data.account };
  } catch {
    return { ok: false };
  }
}

export async function createOrderApi(payload: {
  type: 'buy' | 'sell' | 'transfer';
  channel: string;
  amount: number;
  status: 'Completed' | 'Cancelled';
  upiId?: string;
  targetAgentId?: string;
  utr?: string;
  bankRef?: string;
  proofDataUrl?: string;
}): Promise<
  | { ok: true; order: MaxPayOrder; account: MaxPayAccount }
  | { ok: false; error?: string }
> {
  if (!sessionBearerToken) return { ok: false };
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      order?: MaxPayOrder;
      account?: MaxPayAccount;
      error?: string;
    };
    if (!res.ok || !data.order || !data.account) {
      return { ok: false, error: data.error };
    }
    return { ok: true, order: data.order, account: data.account };
  } catch {
    return { ok: false };
  }
}

export async function addUpiApi(payload: {
  upiId: string;
  channelMode: 'buy' | 'sell' | 'both';
  label: string;
  partnerId?: string;
}): Promise<{ ok: true; additions: LinkedUpi[] } | { ok: false; error?: string }> {
  if (!sessionBearerToken) return { ok: false };
  try {
    const res = await fetch('/api/upis', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      additions?: LinkedUpi[];
      error?: string;
    };
    if (!res.ok || !Array.isArray(data.additions)) {
      return { ok: false, error: data.error };
    }
    return { ok: true, additions: data.additions };
  } catch {
    return { ok: false };
  }
}

export async function toggleUpiApi(id: string, active: boolean): Promise<boolean> {
  if (!sessionBearerToken) return false;
  try {
    const res = await fetch(`/api/upis/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify({ active }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function activateAllUpisApi(): Promise<boolean> {
  if (!sessionBearerToken) return false;
  try {
    const res = await fetch('/api/upis/activate-all', {
      method: 'PATCH',
      credentials: 'include',
      headers: authHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteUpiApi(id: string): Promise<boolean> {
  if (!sessionBearerToken) return false;
  try {
    const res = await fetch(`/api/upis/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: authHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function resetAccountApi(): Promise<MaxPayAccount | null> {
  if (!sessionBearerToken) return null;
  try {
    const res = await fetch('/api/reset', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      account?: MaxPayAccount;
    };
    return res.ok && data.account ? data.account : null;
  } catch {
    return null;
  }
}

// ============================================================================
// Admin Panel API Helpers (token held strictly in JS memory)
// ============================================================================
let adminBearerToken: string | null = null;

function adminHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (adminBearerToken) {
    headers.Authorization = `Bearer ${adminBearerToken}`;
  }
  return headers;
}

export function clearAdminBearerSession(): void {
  adminBearerToken = null;
}

export async function fetchAdminStatusApi(): Promise<AdminStatusInfo | null> {
  try {
    const res = await fetchWithTimeout('/api/admin/status', {
      method: 'GET',
      headers: adminHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as AdminStatusInfo;
  } catch {
    return null;
  }
}

export async function setupAdminPasswordApi(
  password: string
): Promise<
  | { ok: true; status: AdminStatusInfo }
  | { ok: false; error: string; conflict?: boolean }
> {
  try {
    const res = await fetchWithTimeout('/api/admin/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      status?: AdminStatusInfo;
      error?: string;
    };
    if (!res.ok || !data.token || !data.status) {
      return {
        ok: false,
        error: data.error || 'Could not complete setup.',
        conflict: res.status === 409,
      };
    }
    adminBearerToken = data.token;
    return { ok: true, status: data.status };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

export async function loginAdminApi(
  password: string
): Promise<
  | { ok: true; status: AdminStatusInfo }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      status?: AdminStatusInfo;
      error?: string;
    };
    if (!res.ok || !data.token || !data.status) {
      return { ok: false, error: data.error || 'Incorrect admin password.' };
    }
    adminBearerToken = data.token;
    return { ok: true, status: data.status };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

export async function logoutAdminApi(): Promise<void> {
  const headers = adminHeaders();
  adminBearerToken = null;
  try {
    await fetch('/api/admin/logout', { method: 'POST', headers });
  } catch {
    // Ignore logout failures
  }
}

export interface PasskeyAssertionPayload {
  id: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

export async function changeAdminPasswordApi(payload: {
  newPassword: string;
  passkeyAssertion: PasskeyAssertionPayload;
}): Promise<{ ok: true; status?: AdminStatusInfo } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout('/api/admin/password', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      status?: AdminStatusInfo;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not update password.' };
    }
    return { ok: true, status: data.status };
  } catch {
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

export async function fetchAdminOverviewApi(): Promise<
  | { ok: true; data: AdminOverviewPayload }
  | { ok: false; unauthorized?: boolean; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/admin/overview', {
      method: 'GET',
      headers: adminHeaders(),
    });
    if (res.status === 401) {
      adminBearerToken = null;
      return { ok: false, unauthorized: true, error: 'Session expired.' };
    }
    const data = (await res.json().catch(() => ({}))) as AdminOverviewPayload & {
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to load admin data.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'Network error loading admin data.' };
  }
}

export async function adminUpdateAgentApi(
  userId: string,
  patch: Partial<{
    balance: number;
    baseRewardPct: number;
    minOrderSize: number;
    maxOrderSize: number;
    autoSelling: boolean;
    sellFasterEnabled: boolean;
  }>
): Promise<{ ok: true; agent: AdminAgentRecord } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/agents/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify(patch),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      agent?: AdminAgentRecord;
      error?: string;
    };
    if (!res.ok || !data.agent) {
      return { ok: false, error: data.error || 'Failed to update agent.' };
    }
    return { ok: true, agent: data.agent };
  } catch {
    return { ok: false, error: 'Network error updating agent.' };
  }
}

export async function adminUpdateOrderStatusApi(
  orderId: string,
  status: 'Pending' | 'Completed' | 'Cancelled'
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/orders/${encodeURIComponent(orderId)}`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify({ status }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update order.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error updating order.' };
  }
}

export async function adminToggleUpiApi(
  id: string,
  active: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/upis/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify({ active }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update UPI.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error updating UPI.' };
  }
}

export async function adminDeleteUpiApi(
  id: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/upis/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: adminHeaders(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to remove UPI.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error removing UPI.' };
  }
}

export function recordActivityEventApi(payload: {
  kind: AdminActivityKind;
  phone: string;
  agentId: string;
  userUpi: string;
  description: string;
  accountInfo: string;
  orderId?: string;
  amount?: number;
  utr?: string;
  proofDataUrl?: string;
}): void {
  fetch('/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Non-blocking activity telemetry
  });
}

export async function adminBlockAgentApi(
  id: string,
  params: { blocked: boolean; phone?: string; agentId?: string }
): Promise<{ ok: true; blocked: boolean } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/agents/${encodeURIComponent(id)}/block`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify(params),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      blocked?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update block status.' };
    }
    return { ok: true, blocked: Boolean(data.blocked) };
  } catch {
    return { ok: false, error: 'Network error updating block status.' };
  }
}

export async function adminAddWebsiteApi(payload: {
  name?: string;
  url?: string;
  category: string;
  partnerName?: string;
  walletTag?: string;
  channel?: 'UPI Plus' | 'UPI' | 'USDT';
  orderPrice?: number;
  rewardPct?: number;
  tagText?: string;
}): Promise<{ ok: true; website: AdminWebsiteRecord } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout('/api/admin/websites', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      website?: AdminWebsiteRecord;
      error?: string;
    };
    if (!res.ok || !data.website) {
      return { ok: false, error: data.error || 'Could not add website item.' };
    }
    return { ok: true, website: data.website };
  } catch {
    return { ok: false, error: 'Network error adding website item.' };
  }
}

export async function adminToggleWebsiteApi(
  id: string,
  active: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/websites/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify({ active }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not update website.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error updating website.' };
  }
}

export async function adminDeleteWebsiteApi(
  id: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/websites/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: adminHeaders(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not delete website.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error deleting website.' };
  }
}

export async function adminAddBankApi(payload: {
  holderName: string;
  accountNumber: string;
  ifsc: string;
  bankName: string;
  tier: 'high' | 'standard';
}): Promise<{ ok: true; bank: AdminBankRecord } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout('/api/admin/banks', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      bank?: AdminBankRecord;
      error?: string;
    };
    if (!res.ok || !data.bank) {
      return { ok: false, error: data.error || 'Could not add bank account.' };
    }
    return { ok: true, bank: data.bank };
  } catch {
    return { ok: false, error: 'Network error adding bank account.' };
  }
}

export async function adminDeleteBankApi(
  id: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/banks/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: adminHeaders(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not remove bank account.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error removing bank account.' };
  }
}

// ============================================================================
// WebAuthn Fingerprint / Biometric Helpers (Real Platform Authenticator)
// ============================================================================
function base64UrlToBytes(b64url: string): ArrayBuffer {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

function bytesToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function isPlatformFingerprintAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof window.PublicKeyCredential === 'undefined' ||
    !navigator.credentials
  ) {
    return false;
  }
  try {
    if (
      typeof window.PublicKeyCredential
        .isUserVerifyingPlatformAuthenticatorAvailable === 'function'
    ) {
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return false;
  }
}

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function formatWebAuthnError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: string }).name);
    if (name === 'NotAllowedError') {
      if (isEmbeddedInIframe()) {
        return 'AI Studio preview frame ke andar Fingerprint verify block hota hai. "Copy App Link" se link copy karke seedha Chrome / Safari me kholein, phir Fingerprint verify karein.';
      }
      return 'Fingerprint prompt cancel ya match nahi hua. Dobara tap karein (agar ye fingerprint kisi dusre link par set hua tha to upar se is link par dobara Set Fingerprint karein).';
    }
    if (name === 'SecurityError') {
      return 'Preview frame me fingerprint block hota hai. Neeche "Copy App Link" se link copy karke direct Chrome/Safari me khol kar Fingerprint set karein.';
    }
    if (name === 'InvalidStateError') {
      return 'Is phone ka fingerprint pehle se register hai!';
    }
    if (name === 'NotSupportedError') {
      return 'Yeh browser/device fingerprint passkey support nahi karta. Latest Chrome ya Safari use karein.';
    }
  }
  return err instanceof Error
    ? err.message
    : 'Fingerprint verification failed.';
}

export async function registerAdminFingerprintApi(
  label: string
): Promise<
  | { ok: true; status: AdminStatusInfo; passkeys: AdminPasskeyInfo[] }
  | { ok: false; error: string }
> {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    return {
      ok: false,
      error: 'Fingerprint / WebAuthn is not supported in this browser.',
    };
  }
  try {
    const optRes = await fetchWithTimeout('/api/admin/passkey/register/options', {
      method: 'POST',
      headers: adminHeaders(),
    });
    const opts = (await optRes.json().catch(() => ({}))) as {
      challenge?: string;
      rp?: { name: string; id: string };
      user?: { id: string; name: string; displayName: string };
      excludeCredentials?: { id: string; type: 'public-key' }[];
      error?: string;
    };
    if (!optRes.ok || !opts.challenge || !opts.rp || !opts.user) {
      return { ok: false, error: opts.error || 'Could not start fingerprint setup.' };
    }

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: base64UrlToBytes(opts.challenge),
        rp: opts.rp,
        user: {
          id: base64UrlToBytes(opts.user.id),
          name: opts.user.name,
          displayName: opts.user.displayName,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        excludeCredentials: (opts.excludeCredentials || []).map((c) => ({
          id: base64UrlToBytes(c.id),
          type: 'public-key' as const,
        })),
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      return { ok: false, error: 'Fingerprint registration cancelled.' };
    }

    const response = credential.response as AuthenticatorAttestationResponse;
    if (typeof response.getPublicKey !== 'function') {
      return {
        ok: false,
        error:
          'Your browser does not expose passkey public keys. Please use the latest Chrome, Edge, or Safari over HTTPS.',
      };
    }
    const spkiBuf = response.getPublicKey();
    if (!spkiBuf) {
      return { ok: false, error: 'Could not read device biometric public key.' };
    }
    const alg =
      typeof response.getPublicKeyAlgorithm === 'function'
        ? response.getPublicKeyAlgorithm()
        : -7;

    const verifyRes = await fetchWithTimeout('/api/admin/passkey/register/verify', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        id: bytesToBase64Url(credential.rawId),
        clientDataJSON: bytesToBase64Url(response.clientDataJSON),
        publicKeySpki: bytesToBase64Url(spkiBuf),
        alg,
        label: label.trim() || 'Fingerprint Device',
      }),
    });
    const data = (await verifyRes.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: AdminStatusInfo;
      passkeys?: AdminPasskeyInfo[];
      error?: string;
    };
    if (!verifyRes.ok || !data.status || !data.passkeys) {
      return {
        ok: false,
        error: data.error || 'Server rejected fingerprint registration.',
      };
    }
    return { ok: true, status: data.status, passkeys: data.passkeys };
  } catch (err) {
    return { ok: false, error: formatWebAuthnError(err) };
  }
}

export async function loginAdminWithFingerprintApi(): Promise<
  | { ok: true; status: AdminStatusInfo }
  | { ok: false; error: string }
> {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    return {
      ok: false,
      error: 'Fingerprint / WebAuthn is not supported in this browser.',
    };
  }
  try {
    const optRes = await fetchWithTimeout('/api/admin/passkey/login/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const opts = (await optRes.json().catch(() => ({}))) as {
      challenge?: string;
      rpId?: string;
      allowCredentials?: { id: string; type: 'public-key' }[];
      error?: string;
    };
    if (!optRes.ok || !opts.challenge || !opts.rpId) {
      return {
        ok: false,
        error: opts.error || 'No fingerprint registered yet.',
      };
    }

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBytes(opts.challenge),
        rpId: opts.rpId,
        allowCredentials: (opts.allowCredentials || []).map((c) => ({
          id: base64UrlToBytes(c.id),
          type: 'public-key' as const,
          transports: ['internal'] as AuthenticatorTransport[],
        })),
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, error: 'Fingerprint login cancelled.' };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const verifyRes = await fetchWithTimeout('/api/admin/passkey/login/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: bytesToBase64Url(assertion.rawId),
        clientDataJSON: bytesToBase64Url(response.clientDataJSON),
        authenticatorData: bytesToBase64Url(response.authenticatorData),
        signature: bytesToBase64Url(response.signature),
      }),
    });
    const data = (await verifyRes.json().catch(() => ({}))) as {
      ok?: boolean;
      token?: string;
      status?: AdminStatusInfo;
      error?: string;
    };
    if (!verifyRes.ok || !data.token || !data.status) {
      return {
        ok: false,
        error: data.error || 'Fingerprint verification failed.',
      };
    }
    adminBearerToken = data.token;
    return { ok: true, status: data.status };
  } catch (err) {
    return { ok: false, error: formatWebAuthnError(err) };
  }
}

export interface PasskeyReauthOptions {
  challenge: string;
  rpId: string;
  allowCredentials: { id: string; type: 'public-key' }[];
  fetchedAt: number;
}

export async function prefetchAdminPasskeyReauthOptionsApi(): Promise<
  | { ok: true; options: PasskeyReauthOptions }
  | { ok: false; error: string }
> {
  try {
    const optRes = await fetchWithTimeout('/api/admin/passkey/reauth/options', {
      method: 'POST',
      headers: adminHeaders(),
    });
    const opts = (await optRes.json().catch(() => ({}))) as {
      challenge?: string;
      rpId?: string;
      allowCredentials?: { id: string; type: 'public-key' }[];
      error?: string;
    };
    if (!optRes.ok || !opts.challenge || !opts.rpId) {
      return {
        ok: false,
        error: opts.error || 'Pehle Fingerprint setup karein.',
      };
    }
    return {
      ok: true,
      options: {
        challenge: opts.challenge,
        rpId: opts.rpId,
        allowCredentials: opts.allowCredentials || [],
        fetchedAt: Date.now(),
      },
    };
  } catch {
    return { ok: false, error: 'Network error preparing fingerprint check.' };
  }
}

export async function reauthAdminWithFingerprintApi(
  prefetched?: PasskeyReauthOptions | null
): Promise<
  | { ok: true; assertion: PasskeyAssertionPayload }
  | { ok: false; error: string }
> {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    return {
      ok: false,
      error: 'Fingerprint / WebAuthn is not supported in this browser.',
    };
  }
  try {
    let opts: PasskeyReauthOptions | null =
      prefetched && Date.now() - prefetched.fetchedAt < 90000
        ? prefetched
        : null;

    if (!opts) {
      const fresh = await prefetchAdminPasskeyReauthOptionsApi();
      if (!fresh.ok) {
        return { ok: false, error: fresh.error };
      }
      opts = fresh.options;
    }

    // Call navigator.credentials.get immediately while user tap gesture is active
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBytes(opts.challenge),
        rpId: opts.rpId,
        allowCredentials: opts.allowCredentials.map((c) => ({
          id: base64UrlToBytes(c.id),
          type: 'public-key' as const,
          transports: ['internal'] as AuthenticatorTransport[],
        })),
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, error: 'Fingerprint verification cancelled.' };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    return {
      ok: true,
      assertion: {
        id: bytesToBase64Url(assertion.rawId),
        clientDataJSON: bytesToBase64Url(response.clientDataJSON),
        authenticatorData: bytesToBase64Url(response.authenticatorData),
        signature: bytesToBase64Url(response.signature),
      },
    };
  } catch (err) {
    return { ok: false, error: formatWebAuthnError(err) };
  }
}

export async function deleteAdminPasskeyApi(
  id: string
): Promise<
  | { ok: true; status: AdminStatusInfo; passkeys: AdminPasskeyInfo[] }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/passkey/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: adminHeaders(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      status?: AdminStatusInfo;
      passkeys?: AdminPasskeyInfo[];
      error?: string;
    };
    if (!res.ok || !data.status || !data.passkeys) {
      return { ok: false, error: data.error || 'Could not remove fingerprint.' };
    }
    return { ok: true, status: data.status, passkeys: data.passkeys };
  } catch {
    return { ok: false, error: 'Network error removing fingerprint.' };
  }
}

export async function fetchPublicSiteConfigApi(): Promise<PublicSiteConfig | null> {
  try {
    const res = await fetchWithTimeout('/api/public/config', { method: 'GET' });
    if (!res.ok) return null;
    return (await res.json()) as PublicSiteConfig;
  } catch {
    return null;
  }
}

export async function adminToggleBankBlockApi(
  id: string,
  params: { blocked: boolean; accountNumber?: string }
): Promise<{ ok: true; blocked: boolean } | { ok: false; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/banks/${encodeURIComponent(id)}/block`,
      {
        method: 'PATCH',
        headers: adminHeaders(),
        body: JSON.stringify(params),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      blocked?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Could not update bank block status.' };
    }
    return { ok: true, blocked: Boolean(data.blocked) };
  } catch {
    return { ok: false, error: 'Network error updating bank status.' };
  }
}

export async function adminToggleBlockedTargetApi(
  target: string,
  label: string
): Promise<
  | { ok: true; action: 'blocked' | 'unblocked' }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/admin/blocked-targets', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ target, label }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      action?: 'blocked' | 'unblocked';
      error?: string;
    };
    if (!res.ok || !data.action) {
      return { ok: false, error: data.error || 'Could not block/unblock account.' };
    }
    return { ok: true, action: data.action };
  } catch {
    return { ok: false, error: 'Network error updating blocked target.' };
  }
}

export async function adminSaveSiteSettingsApi(
  settings: Partial<AdminSiteSettings>
): Promise<
  | { ok: true; settings: AdminSiteSettings }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/admin/settings', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(settings),
    });
    const data = (await res.json().catch(() => ({}))) as {
      settings?: AdminSiteSettings;
      error?: string;
    };
    if (!res.ok || !data.settings) {
      return { ok: false, error: data.error || 'Could not save settings.' };
    }
    return { ok: true, settings: data.settings };
  } catch {
    return { ok: false, error: 'Network error saving settings.' };
  }
}

export async function adminZeroAllDataApi(): Promise<
  | { ok: true; settings: AdminSiteSettings }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout('/api/admin/zero-all', {
      method: 'POST',
      headers: adminHeaders(),
    });
    const data = (await res.json().catch(() => ({}))) as {
      settings?: AdminSiteSettings;
      error?: string;
    };
    if (!res.ok || !data.settings) {
      return { ok: false, error: data.error || 'Could not reset admin data.' };
    }
    return { ok: true, settings: data.settings };
  } catch {
    return { ok: false, error: 'Network error resetting admin data.' };
  }
}

export async function adminSellOrderApi(
  orderId: string
): Promise<
  | { ok: true; soldAt: string; soldOrderId: string; amount: number }
  | { ok: false; error: string }
> {
  try {
    const res = await fetchWithTimeout(
      `/api/admin/orders/${encodeURIComponent(orderId)}/sell`,
      {
        method: 'POST',
        headers: adminHeaders(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      soldAt?: string;
      soldOrderId?: string;
      amount?: number;
      error?: string;
    };
    if (!res.ok || !data.soldOrderId) {
      return { ok: false, error: data.error || 'Could not sell this order.' };
    }
    return {
      ok: true,
      soldAt: data.soldAt || '',
      soldOrderId: data.soldOrderId,
      amount: Number(data.amount ?? 0),
    };
  } catch {
    return { ok: false, error: 'Network error selling order.' };
  }
}

export async function verifyPaymentProofApi(payload: {
  imageDataUrl: string;
  expectedAmount: number;
  enteredAmount: number;
  enteredUtr: string;
}): Promise<
  | {
      ok: true;
      verified: true;
      matchedAmount: number;
      matchedUtr: string;
      paymentStatus: string;
    }
  | {
      ok: true;
      verified: false;
      reason: string;
      message: string;
    }
  | {
      ok: false;
      error: string;
    }
> {
  try {
    const res = await fetchWithTimeout(
      '/api/verify-payment-proof',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      25000
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      verified?: boolean;
      matchedAmount?: number;
      matchedUtr?: string;
      paymentStatus?: string;
      reason?: string;
      message?: string;
      error?: string;
    };
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        error: data.error || 'Could not verify payment screenshot.',
      };
    }
    if (data.verified) {
      return {
        ok: true,
        verified: true,
        matchedAmount: Number(data.matchedAmount ?? payload.expectedAmount),
        matchedUtr: String(data.matchedUtr ?? payload.enteredUtr),
        paymentStatus: String(data.paymentStatus ?? 'success'),
      };
    }
    return {
      ok: true,
      verified: false,
      reason: data.reason || 'mismatch',
      message:
        data.message ||
        'Screenshot ka UTR ya Amount match nahi hua. Sahi photo aur UTR dalein.',
    };
  } catch {
    return {
      ok: false,
      error: 'Network error verifying screenshot. Please try again.',
    };
  }
}

