import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { RECEIVING_BANK_ACCOUNTS } from '../data/maxpayData';
import {
  adminAddBankApi,
  adminAddWebsiteApi,
  adminBlockAgentApi,
  adminDeleteBankApi,
  adminDeleteUpiApi,
  adminDeleteWebsiteApi,
  adminSaveSiteSettingsApi,
  adminSellOrderApi,
  adminToggleBankBlockApi,
  adminToggleBlockedTargetApi,
  adminToggleUpiApi,
  adminToggleWebsiteApi,
  adminUpdateAgentApi,
  adminUpdateOrderStatusApi,
  adminZeroAllDataApi,
  changeAdminPasswordApi,
  deleteAdminPasskeyApi,
  fetchAdminOverviewApi,
  fetchAdminStatusApi,
  loginAdminApi,
  logoutAdminApi,
  prefetchAdminPasskeyReauthOptionsApi,
  reauthAdminWithFingerprintApi,
  registerAdminFingerprintApi,
  setupAdminPasswordApi,
  type PasskeyReauthOptions,
} from '../lib/api';
import { applyOrderToAccount } from '../lib/maxpayEngine';
import type {
  AdminActivityEvent,
  AdminActivityKind,
  AdminAgentRecord,
  AdminBankRecord,
  AdminBlockedTarget,
  AdminInviteRecord,
  AdminOrderRecord,
  AdminOverviewPayload,
  AdminPasskeyInfo,
  AdminSiteSettings,
  AdminStatusInfo,
  AdminUpiRecord,
  AdminWebsiteRecord,
  LinkedUpi,
  MaxPayAccount,
  MaxPayOrder,
  RegisteredAccount,
  TeamMember,
  WebsiteItemCategory,
} from '../types/maxpay';
import { MaxPayIcon } from './MaxPayLogo';

interface AdminViewProps {
  onBack: () => void;
  localAccount: MaxPayAccount;
  localRegisteredAccounts: RegisteredAccount[];
  localOrders: MaxPayOrder[];
  localUpis: LinkedUpi[];
  localTeamMembers: TeamMember[];
  localEvents: AdminActivityEvent[];
  onLocalUpdateAccount: (patch: Partial<MaxPayAccount>) => void;
  onLocalUpdateOrderStatus: (
    orderId: string,
    status: 'Pending' | 'Completed' | 'Cancelled'
  ) => void;
  onLocalToggleUpi: (id: string) => void;
  onLocalRemoveUpi: (id: string) => void;
  onLocalSellOrder?: (
    order: AdminOrderRecord,
    opts?: { skipEvent?: boolean; soldOrderId?: string; soldAt?: string }
  ) => void;
  onLocalZeroAll?: () => void;
  onConfigChanged?: () => void;
}

type AdminSection =
  | 'activity'
  | 'orders'
  | 'invites'
  | 'users'
  | 'banks'
  | 'websites'
  | 'security';

type ActivityFilter = 'all' | 'register' | 'login' | 'buy' | 'failed' | 'sell';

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

const WEBSITE_CATEGORIES: WebsiteItemCategory[] = [
  'Buy Order',
  'App Download Link',
  'Home Banner / Notice',
  'Update / Guide',
  'Support / Telegram Link',
  'Custom Website Card',
];

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeImageDataUrl(url: string | undefined): url is string {
  return Boolean(url && url.startsWith('data:image/'));
}

function badgeStyle(kind: AdminActivityKind): string {
  switch (kind) {
    case 'failed':
      return 'bg-[#FEE2E2] text-[#DC2626]';
    case 'buy_started':
      return 'bg-[#FEF3C7] text-[#B45309]';
    case 'buy':
      return 'bg-[#DCFCE7] text-[#15803D]';
    case 'sell':
      return 'bg-[#E0F2FE] text-[#0369A1]';
    case 'register':
      return 'bg-[#DBEAFE] text-[#1D4ED8]';
    case 'login':
      return 'bg-[#EDE9FE] text-[#6D28D9]';
    default:
      return 'bg-slate-100 text-slate-700';
  }
}

export function AdminView({
  onBack,
  localAccount,
  localRegisteredAccounts,
  localOrders,
  localUpis,
  localTeamMembers,
  localEvents,
  onLocalUpdateAccount,
  onLocalUpdateOrderStatus,
  onLocalToggleUpi,
  onLocalRemoveUpi,
  onLocalSellOrder,
  onLocalZeroAll,
  onConfigChanged,
}: AdminViewProps) {
  const [status, setStatus] = useState<AdminStatusInfo | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusLoadFailed, setStatusLoadFailed] = useState(false);

  // Auth form state
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Dashboard state
  const [section, setSection] = useState<AdminSection>('activity');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Shared search + filters
  const [searchQuery, setSearchQuery] = useState('');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');

  // Local-mode blocked list
  const [localBlockedSet, setLocalBlockedSet] = useState<Set<string>>(
    () => new Set()
  );

  // Zero All Data confirmation modal
  const [showZeroConfirm, setShowZeroConfirm] = useState(false);
  const [zeroing, setZeroing] = useState(false);

  // Screenshot lightbox modal
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    orderId: string;
  } | null>(null);
  const [sellingOrderId, setSellingOrderId] = useState<string | null>(null);

  // Edit agent modal
  const [editingAgent, setEditingAgent] = useState<AdminAgentRecord | null>(null);
  const [editBalance, setEditBalance] = useState('');
  const [editReward, setEditReward] = useState('');
  const [editMinOrder, setEditMinOrder] = useState('');
  const [editMaxOrder, setEditMaxOrder] = useState('');
  const [editAutoSell, setEditAutoSell] = useState(false);
  const [editSellFaster, setEditSellFaster] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);

  // Banks / UPI forms
  const [bankNameInput, setBankNameInput] = useState('');
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccNo, setBankAccNo] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankTier, setBankTier] = useState<'high' | 'standard'>('high');
  const [addingBank, setAddingBank] = useState(false);

  const [blockTargetInput, setBlockTargetInput] = useState('');
  const [blockTargetLabel, setBlockTargetLabel] = useState('');
  const [blockingTarget, setBlockingTarget] = useState(false);

  // Website Settings & Order Boost form
  const [siteSettings, setSiteSettings] = useState<AdminSiteSettings>(
    DEFAULT_SITE_SETTINGS
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Add New Content to Website form
  const [webCategory, setWebCategory] =
    useState<WebsiteItemCategory>('Buy Order');
  const [webPartnerName, setWebPartnerName] = useState('');
  const [webWalletTag, setWebWalletTag] = useState('');
  const [webChannel, setWebChannel] = useState<'UPI Plus' | 'UPI' | 'USDT'>(
    'UPI Plus'
  );
  const [webOrderPrice, setWebOrderPrice] = useState('');
  const [webRewardPct, setWebRewardPct] = useState('3.5');
  const [webTagText, setWebTagText] = useState('Announcement');
  const [webTitle, setWebTitle] = useState('');
  const [webUrl, setWebUrl] = useState('');
  const [addingWeb, setAddingWeb] = useState(false);

  // Security: Password change (Fingerprint-only) & Fingerprint setup
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmNewAdminPass, setConfirmNewAdminPass] = useState('');
  const [showSecPass, setShowSecPass] = useState(false);
  const [changingPass, setChangingPass] = useState(false);
  const [passChangeMsg, setPassChangeMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [passkeyLabel, setPasskeyLabel] = useState('My Phone Fingerprint');
  const [passkeysList, setPasskeysList] = useState<AdminPasskeyInfo[]>([]);
  const [bioMsg, setBioMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [registeringBio, setRegisteringBio] = useState(false);
  const reauthOptsRef = useRef<PasskeyReauthOptions | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  const buildLocalOverview = useCallback(
    (serverSnapshot?: AdminOverviewPayload): AdminOverviewPayload => {
      const localMappedOrders: AdminOrderRecord[] = localOrders.map((o) => ({
        ...o,
        agentId: localAccount.agentId,
        phone: localAccount.phone,
        userUpi: localAccount.upiId || 'Not Linked',
      }));

      // Merge browser orders with server-persisted orders (dedup by id)
      const orderMap = new Map<string, AdminOrderRecord>();
      for (const sOrd of serverSnapshot?.orders || []) {
        orderMap.set(sOrd.id, sOrd);
      }
      for (const lOrd of localMappedOrders) {
        const existing = orderMap.get(lOrd.id);
        if (!existing) {
          orderMap.set(lOrd.id, lOrd);
        } else {
          // Preserve server-authoritative status/sold metadata when available,
          // and keep richer proof/utr fields from whichever side has them.
          const mergedStatus =
            existing.status === 'Completed' || existing.status === 'Cancelled'
              ? existing.status
              : lOrd.status;
          orderMap.set(lOrd.id, {
            ...existing,
            ...lOrd,
            status: mergedStatus,
            utr: existing.utr || lOrd.utr,
            bankRef: existing.bankRef || lOrd.bankRef,
            proofDataUrl: existing.proofDataUrl || lOrd.proofDataUrl,
            soldAt: existing.soldAt || lOrd.soldAt,
            soldOrderId: existing.soldOrderId || lOrd.soldOrderId,
            agentId: lOrd.agentId || existing.agentId,
            phone: lOrd.phone || existing.phone,
            userUpi: lOrd.userUpi || existing.userUpi,
          });
        }
      }
      const mappedOrders = Array.from(orderMap.values());

      const completedBuys = mappedOrders.filter(
        (o) => o.type === 'buy' && o.status === 'Completed'
      );
      const completedSells = mappedOrders.filter(
        (o) => o.type === 'sell' && o.status === 'Completed'
      );

      const isBlockedMatch = (phone?: string, agentId?: string) =>
        Boolean(
          (phone && localBlockedSet.has(phone)) ||
            (agentId && localBlockedSet.has(agentId))
        );

      const mergedAgents: AdminAgentRecord[] = [];
      const agentIndexByKey = new Map<string, number>();
      const registerAgentKey = (a: AdminAgentRecord, idx: number) => {
        if (a.phone && a.phone !== 'local') agentIndexByKey.set(`p:${a.phone}`, idx);
        if (a.agentId) agentIndexByKey.set(`a:${a.agentId}`, idx);
      };
      const findAgentIdx = (phone?: string, agentId?: string) => {
        if (phone && phone !== 'local' && agentIndexByKey.has(`p:${phone}`)) {
          return agentIndexByKey.get(`p:${phone}`)!;
        }
        if (agentId && agentIndexByKey.has(`a:${agentId}`)) {
          return agentIndexByKey.get(`a:${agentId}`)!;
        }
        return -1;
      };

      // Seed from server-persisted agents first so all devices appear
      for (const sAgent of serverSnapshot?.agents || []) {
        const idx = mergedAgents.length;
        mergedAgents.push({
          ...sAgent,
          blocked: Boolean(
            sAgent.blocked || isBlockedMatch(sAgent.phone, sAgent.agentId)
          ),
        });
        registerAgentKey(sAgent, idx);
      }

      // Overlay current browser's active account
      if (localAccount.phone || localAccount.agentId) {
        const lastLoginEv = localEvents.find(
          (e) => e.kind === 'login' && e.phone === localAccount.phone
        );
        const regEv = localEvents.find(
          (e) => e.kind === 'register' && e.phone === localAccount.phone
        );
        const ownBuys = completedBuys.filter(
          (o) => o.agentId === localAccount.agentId || o.phone === localAccount.phone
        );
        const ownSells = completedSells.filter(
          (o) => o.agentId === localAccount.agentId || o.phone === localAccount.phone
        );
        const existingIdx = findAgentIdx(localAccount.phone, localAccount.agentId);
        const serverAgent = existingIdx >= 0 ? mergedAgents[existingIdx] : undefined;
        const localEntry: AdminAgentRecord = {
          ...(serverAgent || {}),
          userId: serverAgent?.userId || localAccount.phone || localAccount.agentId,
          agentId: localAccount.agentId,
          phone: localAccount.phone || serverAgent?.phone || 'local',
          upiId: localAccount.upiId || serverAgent?.upiId || '',
          inviteCode: localAccount.inviteCode || serverAgent?.inviteCode || '',
          invitedBy: localAccount.invitedBy || serverAgent?.invitedBy || '',
          balance: Math.max(localAccount.balance, serverAgent?.balance ?? 0),
          todayProfit: Math.max(
            localAccount.todayProfit,
            serverAgent?.todayProfit ?? 0
          ),
          totalProfit: Math.max(
            localAccount.totalProfit,
            serverAgent?.totalProfit ?? 0
          ),
          baseRewardPct: localAccount.baseRewardPct,
          autoSelling: localAccount.autoSelling,
          sellFasterEnabled: localAccount.sellFasterEnabled,
          minOrderSize: localAccount.minOrderSize,
          maxOrderSize: localAccount.maxOrderSize,
          spentTotal: Math.max(localAccount.spentTotal, serverAgent?.spentTotal ?? 0),
          bonusTotal: Math.max(localAccount.bonusTotal, serverAgent?.bonusTotal ?? 0),
          dailyBuyProgress: Math.max(
            localAccount.dailyBuyProgress,
            serverAgent?.dailyBuyProgress ?? 0
          ),
          teamCount: Math.max(localAccount.teamCount, serverAgent?.teamCount ?? 0),
          totalBuyAmount: Number(
            Math.max(
              ownBuys.reduce((s, o) => s + o.amount, 0),
              serverAgent?.totalBuyAmount ?? 0
            ).toFixed(2)
          ),
          totalBuyCount: Math.max(ownBuys.length, serverAgent?.totalBuyCount ?? 0),
          totalSellAmount: Number(
            Math.max(
              ownSells.reduce((s, o) => s + o.amount, 0),
              serverAgent?.totalSellAmount ?? 0
            ).toFixed(2)
          ),
          lastLoginAt: lastLoginEv?.timestamp || serverAgent?.lastLoginAt,
          createdAt: regEv?.timestamp || serverAgent?.createdAt,
          lastBuyAmount: ownBuys[0]?.amount ?? serverAgent?.lastBuyAmount,
          lastBuyAt: ownBuys[0]?.dateTime ?? serverAgent?.lastBuyAt,
          blocked: Boolean(
            serverAgent?.blocked ||
              isBlockedMatch(localAccount.phone, localAccount.agentId)
          ),
        };
        if (existingIdx >= 0) {
          mergedAgents[existingIdx] = localEntry;
        } else {
          const idx = mergedAgents.length;
          mergedAgents.push(localEntry);
          registerAgentKey(localEntry, idx);
        }
      }

      for (const reg of localRegisteredAccounts) {
        if (findAgentIdx(reg.phone, reg.agentId) >= 0) continue;
        const idx = mergedAgents.length;
        const entry: AdminAgentRecord = {
          userId: reg.phone || reg.agentId,
          agentId: reg.agentId,
          phone: reg.phone,
          upiId: reg.upiId,
          inviteCode: reg.inviteCode,
          invitedBy: reg.invitedBy,
          balance: 0,
          todayProfit: 0,
          totalProfit: 0,
          baseRewardPct: 3.5,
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
          createdAt: reg.registeredAt,
          lastLoginAt: reg.lastLoginAt,
          blocked: isBlockedMatch(reg.phone, reg.agentId),
        };
        mergedAgents.push(entry);
        registerAgentKey(entry, idx);
      }

      const mappedUpis: AdminUpiRecord[] = localUpis.map((u) => ({
        ...u,
        agentId: localAccount.agentId,
      }));
      const mappedInvites: AdminInviteRecord[] = localTeamMembers.map((m) => ({
        id: m.id,
        referrerAgentId: localAccount.agentId,
        referrerPhone: localAccount.phone,
        referrerInviteCode: localAccount.inviteCode,
        agentId: m.agentId,
        phoneMasked: m.phoneMasked,
        joinedUserPhone: m.phoneFull || m.phoneMasked,
        joinedUserUpi: m.upiId || 'Not Linked',
        joinedAt: m.joinedAt,
        lastLoginAt: m.lastLoginAt || 'Never',
        todayBuy: m.todayBuy,
        commissionEarned: m.commissionEarned,
      }));

      // Merge server events + local events + derived events from merged orders
      const serverEvents = serverSnapshot?.events || [];
      const combinedEvents: AdminActivityEvent[] = [];
      const seenIds = new Set<string>();
      const seenOrderIds = new Set<string>();

      for (const ev of [...serverEvents, ...localEvents]) {
        if (seenIds.has(ev.id)) continue;
        seenIds.add(ev.id);
        if (ev.orderId) seenOrderIds.add(ev.orderId);
        combinedEvents.push(ev);
      }

      for (const ord of mappedOrders) {
        if (seenOrderIds.has(ord.id)) continue;
        const kind: AdminActivityKind =
          ord.status === 'Cancelled'
            ? 'failed'
            : ord.type === 'sell'
            ? 'sell'
            : ord.status === 'Pending'
            ? 'buy_started'
            : 'buy';
        combinedEvents.push({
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
          phone: ord.phone || localAccount.phone || 'Unknown',
          agentId: ord.agentId,
          userUpi: ord.userUpi || localAccount.upiId || 'Not Linked',
          description:
            ord.status === 'Cancelled'
              ? `Order cancelled / failed (${ord.channel}).`
              : ord.type === 'sell'
              ? `Sell payout order (${ord.channel}).`
              : `${ord.channel} ${ord.status.toLowerCase()} order.`,
          accountInfo: ord.upiId || ord.channel,
          orderId: ord.id,
          amount: ord.amount,
          utr: ord.utr,
          proofDataUrl: ord.proofDataUrl,
          timestamp: ord.dateTime,
        });
      }

      const completedList = mappedOrders.filter((o) => o.status === 'Completed');
      const totalBuy = Number(
        completedBuys.reduce((s, o) => s + o.amount, 0).toFixed(2)
      );
      const totalSell = Number(
        completedSells.reduce((s, o) => s + o.amount, 0).toFixed(2)
      );
      const pendingOrders = mappedOrders.filter(
        (o) => o.status === 'Pending'
      ).length;
      const buyStartedCount = combinedEvents.filter(
        (e) => e.kind === 'buy_started'
      ).length;
      const cancelledOrders = mappedOrders.filter(
        (o) => o.status === 'Cancelled'
      ).length;

      const banks: AdminBankRecord[] =
        serverSnapshot?.banks ||
        RECEIVING_BANK_ACCOUNTS.map((b) => ({
          ...b,
          isCustom: false,
          blocked: false,
        }));

      return {
        mode: 'local',
        stats: {
          totalAgents: mergedAgents.length,
          blockedUsers: mergedAgents.filter((a) => a.blocked).length,
          totalBalance: Number(
            mergedAgents.reduce((s, a) => s + a.balance, 0).toFixed(2)
          ),
          totalBuy,
          totalSell,
          awaitingPay: pendingOrders + buyStartedCount,
          failedCount: cancelledOrders,
          totalOrders: mappedOrders.length,
          completedOrders: completedList.length,
          pendingOrders,
          cancelledOrders,
          completedVolume: Number(
            completedList.reduce((s, o) => s + o.amount, 0).toFixed(2)
          ),
          totalUpis: mappedUpis.length,
          activeUpis: mappedUpis.filter((u) => u.active).length,
        },
        agents: mergedAgents,
        orders: mappedOrders,
        upis: mappedUpis,
        events: combinedEvents,
        invites: mappedInvites,
        websites: serverSnapshot?.websites || [],
        banks,
        blockedTargets: serverSnapshot?.blockedTargets || [],
        siteSettings: serverSnapshot?.siteSettings || DEFAULT_SITE_SETTINGS,
        passkeys: serverSnapshot?.passkeys || [],
      };
    },
    [
      localAccount,
      localRegisteredAccounts,
      localOrders,
      localUpis,
      localTeamMembers,
      localEvents,
      localBlockedSet,
    ]
  );

  const loadOverview = useCallback(async () => {
    setLoadingData(true);
    setDataError('');
    const res = await fetchAdminOverviewApi();
    setLoadingData(false);
    if (!res.ok) {
      if (res.unauthorized) {
        setStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
        return;
      }
      setDataError(res.error);
      return;
    }
    setPasskeysList(res.data.passkeys || []);
    if (res.data.siteSettings) {
      setSiteSettings(res.data.siteSettings);
    }
    if (res.data.mode === 'local') {
      setOverview(buildLocalOverview(res.data));
    } else {
      setOverview(res.data);
    }
  }, [buildLocalOverview]);

  const refreshAdminStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusLoadFailed(false);
    const s = await fetchAdminStatusApi();
    if (!s) {
      setStatusLoadFailed(true);
      setLoadingStatus(false);
      return;
    }
    setStatus(s);
    setLoadingStatus(false);
  }, []);

  useEffect(() => {
    void refreshAdminStatus();
    return () => {
      void logoutAdminApi();
    };
  }, [refreshAdminStatus]);

  useEffect(() => {
    if (status?.authenticated) {
      void loadOverview();
    }
  }, [status?.authenticated, loadOverview]);

  useEffect(() => {
    if (status?.authenticated && overview?.mode === 'local') {
      setOverview((prev) => (prev ? buildLocalOverview(prev) : prev));
    }
  }, [
    status?.authenticated,
    overview?.mode,
    localAccount,
    localOrders,
    localUpis,
    localRegisteredAccounts,
    localTeamMembers,
    localEvents,
    localBlockedSet,
    buildLocalOverview,
  ]);

  const refreshReauthChallenge = useCallback(async () => {
    const res = await prefetchAdminPasskeyReauthOptionsApi();
    if (res.ok) {
      reauthOptsRef.current = res.options;
    } else {
      reauthOptsRef.current = null;
    }
  }, []);

  // Pre-fetch a single-use WebAuthn reauth challenge so tapping Verify launches
  // the fingerprint sensor immediately without losing Chrome's user gesture on slow 4G.
  useEffect(() => {
    if (!status?.authenticated || section !== 'security' || passkeysList.length === 0) {
      reauthOptsRef.current = null;
      return;
    }
    void refreshReauthChallenge();
    const timer = window.setInterval(() => {
      void refreshReauthChallenge();
    }, 75000);
    return () => window.clearInterval(timer);
  }, [status?.authenticated, section, passkeysList.length, refreshReauthChallenge]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (passwordInput.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (passwordInput !== confirmInput) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthSubmitting(true);
    const res = await setupAdminPasswordApi(passwordInput);
    setAuthSubmitting(false);
    if (!res.ok) {
      if (res.conflict) {
        const fresh = await fetchAdminStatusApi();
        if (fresh) {
          setStatus(fresh);
        }
        setPasswordInput('');
        setConfirmInput('');
        setAuthError(
          'Admin password pehle se set hai — apne password ya Fingerprint se sign in karein.'
        );
        return;
      }
      setAuthError(res.error);
      return;
    }
    setPasswordInput('');
    setConfirmInput('');
    setStatus(res.status);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!passwordInput.trim()) {
      setAuthError('Enter your admin password.');
      return;
    }
    setAuthSubmitting(true);
    const res = await loginAdminApi(passwordInput);
    setAuthSubmitting(false);
    if (!res.ok) {
      setAuthError(res.error);
      return;
    }
    setPasswordInput('');
    setStatus(res.status);
  };

  const handleCloseAdmin = () => {
    void logoutAdminApi();
    setOverview(null);
    onBack();
  };

  const handleLogout = async () => {
    await logoutAdminApi();
    setOverview(null);
    setStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
  };

  const handleZeroAllConfirm = async () => {
    setZeroing(true);
    const res = await adminZeroAllDataApi();
    setZeroing(false);
    setShowZeroConfirm(false);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    setSiteSettings(res.settings);
    setLocalBlockedSet(new Set());
    onLocalZeroAll?.();
    onConfigChanged?.();
    showToast('ok', 'Operational logs, blocks, and custom items cleared to zero.');
    void loadOverview();
  };

  const openEditAgent = (agent: AdminAgentRecord) => {
    setEditingAgent(agent);
    setEditBalance(String(agent.balance));
    setEditReward(String(agent.baseRewardPct));
    setEditMinOrder(String(agent.minOrderSize));
    setEditMaxOrder(String(agent.maxOrderSize));
    setEditAutoSell(agent.autoSelling);
    setEditSellFaster(agent.sellFasterEnabled);
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgent) return;
    const balanceVal = Number(editBalance);
    const rewardVal = Number(editReward);
    const minVal = Math.max(100, Math.floor(Number(editMinOrder) || 100));
    const maxVal = Math.max(
      minVal,
      Math.min(500000, Math.floor(Number(editMaxOrder) || 100000))
    );

    if (!Number.isFinite(balanceVal) || balanceVal < 0) {
      showToast('err', 'Enter a valid non-negative balance.');
      return;
    }
    if (!Number.isFinite(rewardVal) || rewardVal < 0 || rewardVal > 50) {
      showToast('err', 'Reward % must be between 0 and 50.');
      return;
    }

    setSavingAgent(true);
    const patchPayload = {
      balance: Number(balanceVal.toFixed(2)),
      baseRewardPct: Number(rewardVal.toFixed(2)),
      minOrderSize: minVal,
      maxOrderSize: maxVal,
      autoSelling: editAutoSell,
      sellFasterEnabled: editSellFaster,
    };

    const targetId =
      editingAgent.userId || editingAgent.phone || editingAgent.agentId;
    if (overview?.mode === 'supabase' && editingAgent.userId) {
      const res = await adminUpdateAgentApi(editingAgent.userId, patchPayload);
      setSavingAgent(false);
      if (!res.ok) {
        showToast('err', res.error);
        return;
      }
      setEditingAgent(null);
      showToast('ok', `Agent ${editingAgent.agentId} updated.`);
      void loadOverview();
      return;
    }

    if (targetId) {
      const res = await adminUpdateAgentApi(targetId, patchPayload);
      if (!res.ok && !res.error.toLowerCase().includes('not found')) {
        setSavingAgent(false);
        showToast('err', res.error);
        return;
      }
    }

    const isCurrentLocalAccount =
      (editingAgent.phone && editingAgent.phone === localAccount.phone) ||
      (editingAgent.agentId && editingAgent.agentId === localAccount.agentId);
    if (isCurrentLocalAccount) {
      onLocalUpdateAccount(patchPayload);
    }
    setSavingAgent(false);
    setEditingAgent(null);
    showToast('ok', `Agent ${editingAgent.agentId} updated.`);
    void loadOverview();
  };

  const handleToggleBlockAgent = async (agent: AdminAgentRecord) => {
    const nextBlocked = !agent.blocked;
    const targetId = agent.userId || agent.phone || agent.agentId;
    const res = await adminBlockAgentApi(targetId, {
      blocked: nextBlocked,
      phone: agent.phone,
      agentId: agent.agentId,
    });
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    setLocalBlockedSet((prev) => {
      const next = new Set(prev);
      if (nextBlocked) {
        if (agent.phone) next.add(agent.phone);
        if (agent.agentId) next.add(agent.agentId);
      } else {
        if (agent.phone) next.delete(agent.phone);
        if (agent.agentId) next.delete(agent.agentId);
      }
      return next;
    });
    showToast(
      'ok',
      `${agent.phone || agent.agentId} ${nextBlocked ? 'blocked' : 'unblocked'}.`
    );
    void loadOverview();
  };

  const handleOrderStatus = async (
    order: AdminOrderRecord,
    nextStatus: 'Pending' | 'Completed' | 'Cancelled'
  ) => {
    if (overview?.mode === 'supabase') {
      const res = await adminUpdateOrderStatusApi(order.id, nextStatus);
      if (!res.ok) {
        showToast('err', res.error);
        return;
      }
      showToast(
        'ok',
        `Order #${order.id} marked ${
          nextStatus === 'Completed' ? 'Paid' : 'Failed'
        }.`
      );
      void loadOverview();
      return;
    }

    const res = await adminUpdateOrderStatusApi(order.id, nextStatus);
    if (!res.ok && !res.error.toLowerCase().includes('not found')) {
      showToast('err', res.error);
      return;
    }

    const isLocalOrd = localOrders.some((o) => o.id === order.id);
    if (isLocalOrd) {
      onLocalUpdateOrderStatus(order.id, nextStatus);
      if (order.status !== 'Completed' && nextStatus === 'Completed') {
        const nextAcc = applyOrderToAccount(localAccount, {
          type: order.type,
          channel: order.channel,
          amount: order.amount,
          bonusEarned: order.bonusEarned,
          status: 'Completed',
        });
        onLocalUpdateAccount({
          balance: nextAcc.balance,
          todayProfit: nextAcc.todayProfit,
          totalProfit: nextAcc.totalProfit,
          spentTotal: nextAcc.spentTotal,
          bonusTotal: nextAcc.bonusTotal,
          dailyBuyProgress: nextAcc.dailyBuyProgress,
        });
      }
    }
    showToast(
      'ok',
      `Order #${order.id} marked ${
        nextStatus === 'Completed' ? 'Paid' : 'Failed'
      }.`
    );
    void loadOverview();
  };

  const handleQuickSell = async (order: AdminOrderRecord) => {
    if (order.type !== 'buy' || order.status !== 'Completed') return;
    if (order.soldOrderId || order.soldAt) {
      showToast('err', `Order #${order.id} is already sold.`);
      return;
    }
    setSellingOrderId(order.id);
    const res = await adminSellOrderApi(order.id);
    if (overview?.mode === 'supabase') {
      setSellingOrderId(null);
      if (!res.ok) {
        showToast('err', res.error);
        if (res.error.toLowerCase().includes('already')) void loadOverview();
        return;
      }
      showToast(
        'ok',
        `Sold ₹${res.amount.toLocaleString('en-IN')} instantly (#${res.soldOrderId}).`
      );
      void loadOverview();
      return;
    }

    if (res.ok) {
      if (localOrders.some((o) => o.id === order.id)) {
        onLocalSellOrder?.(order, {
          skipEvent: true,
          soldOrderId: res.soldOrderId,
          soldAt: res.soldAt,
        });
      }
      setSellingOrderId(null);
      showToast(
        'ok',
        `Sold ₹${res.amount.toLocaleString('en-IN')} instantly (#${res.soldOrderId}).`
      );
      void loadOverview();
      return;
    }

    if (res.error.toLowerCase().includes('already')) {
      setSellingOrderId(null);
      showToast('err', res.error);
      void loadOverview();
      return;
    }

    // Order exists only in this browser's local storage (never pushed to server)
    if (res.error.toLowerCase().includes('not found')) {
      onLocalSellOrder?.(order);
      setSellingOrderId(null);
      showToast(
        'ok',
        `Sold ₹${order.amount.toLocaleString('en-IN')} from order #${order.id}!`
      );
      return;
    }

    setSellingOrderId(null);
    showToast('err', res.error);
  };

  const handleToggleUpi = async (upi: AdminUpiRecord) => {
    if (overview?.mode === 'supabase') {
      const res = await adminToggleUpiApi(upi.id, !upi.active);
      if (!res.ok) {
        showToast('err', res.error);
        return;
      }
      showToast('ok', `${upi.upiId} ${!upi.active ? 'activated' : 'paused'}.`);
      void loadOverview();
      return;
    }
    onLocalToggleUpi(upi.id);
    showToast('ok', `${upi.upiId} ${!upi.active ? 'activated' : 'paused'}.`);
  };

  const handleDeleteUpi = async (upi: AdminUpiRecord) => {
    if (overview?.mode === 'supabase') {
      const res = await adminDeleteUpiApi(upi.id);
      if (!res.ok) {
        showToast('err', res.error);
        return;
      }
      showToast('ok', `${upi.upiId} removed.`);
      void loadOverview();
      return;
    }
    onLocalRemoveUpi(upi.id);
    showToast('ok', `${upi.upiId} removed.`);
  };

  const handleAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !bankNameInput.trim() ||
      !bankHolder.trim() ||
      !bankAccNo.trim() ||
      !bankIfsc.trim()
    ) {
      showToast('err', 'Please fill all bank account fields.');
      return;
    }
    setAddingBank(true);
    const res = await adminAddBankApi({
      bankName: bankNameInput.trim(),
      holderName: bankHolder.trim(),
      accountNumber: bankAccNo.trim(),
      ifsc: bankIfsc.trim().toUpperCase(),
      tier: bankTier,
    });
    setAddingBank(false);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    setBankNameInput('');
    setBankHolder('');
    setBankAccNo('');
    setBankIfsc('');
    onConfigChanged?.();
    showToast('ok', `${res.bank.bankName} is now live in Buy Checkout.`);
    void loadOverview();
  };

  const handleToggleBankBlock = async (bank: AdminBankRecord) => {
    const nextBlocked = !bank.blocked;
    const res = await adminToggleBankBlockApi(bank.id, {
      blocked: nextBlocked,
      accountNumber: bank.accountNumber,
    });
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    onConfigChanged?.();
    showToast(
      'ok',
      `${bank.bankName} · ${bank.holderName} ${
        nextBlocked ? 'blocked' : 'unblocked'
      }.`
    );
    void loadOverview();
  };

  const handleDeleteBank = async (bank: AdminBankRecord) => {
    const res = await adminDeleteBankApi(bank.id);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    onConfigChanged?.();
    showToast('ok', `${bank.bankName} removed.`);
    void loadOverview();
  };

  const handleBlockCustomTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTargetInput.trim()) {
      showToast('err', 'Enter a UPI ID or Account Number to block/unblock.');
      return;
    }
    setBlockingTarget(true);
    const res = await adminToggleBlockedTargetApi(
      blockTargetInput.trim(),
      blockTargetLabel.trim() || 'Custom Account'
    );
    setBlockingTarget(false);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    showToast(
      'ok',
      `${blockTargetInput.trim()} ${res.action}.`
    );
    setBlockTargetInput('');
    setBlockTargetLabel('');
    onConfigChanged?.();
    void loadOverview();
  };

  const bumpStartingOrderNo = (delta: number) => {
    setSiteSettings((prev) => {
      try {
        const next = BigInt(prev.startingOrderNo || '628265000000100') + BigInt(delta);
        return { ...prev, startingOrderNo: next.toString() };
      } catch {
        return prev;
      }
    });
  };

  const bumpExtraOrders = (delta: number) => {
    setSiteSettings((prev) => ({
      ...prev,
      extraLiveBuyOrders: Math.min(50, Math.max(0, prev.extraLiveBuyOrders + delta)),
    }));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (siteSettings.appLink.trim() && !isSafeHttpUrl(siteSettings.appLink)) {
      showToast('err', 'App link must start with https:// or http://');
      return;
    }
    setSavingSettings(true);
    const res = await adminSaveSiteSettingsApi(siteSettings);
    setSavingSettings(false);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    setSiteSettings(res.settings);
    onConfigChanged?.();
    showToast('ok', 'Website, Token & App Link settings saved live.');
  };

  const handleAddWebsiteContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (webCategory === 'Buy Order') {
      const priceVal = Number(webOrderPrice);
      if (!Number.isFinite(priceVal) || priceVal < 1) {
        showToast('err', 'Enter a valid Order Price for Buy Order.');
        return;
      }
    } else if (!webTitle.trim()) {
      showToast('err', 'Enter a title for this website item.');
      return;
    }
    if (webUrl.trim() && !isSafeHttpUrl(webUrl)) {
      showToast('err', 'Link URL must start with https:// or http://');
      return;
    }

    setAddingWeb(true);
    const res = await adminAddWebsiteApi({
      category: webCategory,
      name:
        webCategory === 'Buy Order'
          ? `${webPartnerName.trim() || webChannel} · ₹${Number(webOrderPrice)}`
          : webTitle.trim(),
      url: webUrl.trim() || undefined,
      partnerName: webPartnerName.trim() || undefined,
      walletTag: webWalletTag.trim() || undefined,
      channel: webChannel,
      orderPrice: webCategory === 'Buy Order' ? Number(webOrderPrice) : undefined,
      rewardPct:
        webCategory === 'Buy Order' ? Number(webRewardPct) || 3.5 : undefined,
      tagText: webTagText.trim() || undefined,
    });
    setAddingWeb(false);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    setWebPartnerName('');
    setWebWalletTag('');
    setWebOrderPrice('');
    setWebTitle('');
    setWebUrl('');
    onConfigChanged?.();
    showToast('ok', `"${res.website.name}" published to website.`);
    void loadOverview();
  };

  const handleToggleWebsite = async (site: AdminWebsiteRecord) => {
    const res = await adminToggleWebsiteApi(site.id, !site.active);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    onConfigChanged?.();
    showToast('ok', `${site.name} ${!site.active ? 'activated' : 'paused'}.`);
    void loadOverview();
  };

  const handleDeleteWebsite = async (site: AdminWebsiteRecord) => {
    const res = await adminDeleteWebsiteApi(site.id);
    if (!res.ok) {
      showToast('err', res.error);
      return;
    }
    onConfigChanged?.();
    showToast('ok', `${site.name} removed.`);
    void loadOverview();
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassChangeMsg(null);
    if (passkeysList.length === 0) {
      setPassChangeMsg({
        type: 'err',
        text: 'Pehle upar "Set Fingerprint" se fingerprint register karein — bina Fingerprint diye password change nahi hoga.',
      });
      return;
    }
    if (newAdminPass.length < 6) {
      setPassChangeMsg({
        type: 'err',
        text: 'New password kam se kam 6 characters ka hona chahiye.',
      });
      return;
    }
    if (newAdminPass !== confirmNewAdminPass) {
      setPassChangeMsg({
        type: 'err',
        text: 'New password aur Confirm password match nahi kar rahe.',
      });
      return;
    }

    setChangingPass(true);
    const cachedOpts = reauthOptsRef.current;
    reauthOptsRef.current = null;
    const bio = await reauthAdminWithFingerprintApi(cachedOpts);
    if (!bio.ok) {
      setChangingPass(false);
      setPassChangeMsg({ type: 'err', text: bio.error });
      void refreshReauthChallenge();
      return;
    }
    const res = await changeAdminPasswordApi({
      newPassword: newAdminPass,
      passkeyAssertion: bio.assertion,
    });
    setChangingPass(false);
    void refreshReauthChallenge();
    if (!res.ok) {
      setPassChangeMsg({ type: 'err', text: res.error });
      return;
    }
    if (res.status) setStatus(res.status);
    setNewAdminPass('');
    setConfirmNewAdminPass('');
    setPassChangeMsg({
      type: 'ok',
      text: 'Fingerprint verify ho gaya! Admin password successfully change ho gaya.',
    });
  };

  const handleRegisterFingerprint = async () => {
    setBioMsg(null);
    setRegisteringBio(true);
    const res = await registerAdminFingerprintApi(passkeyLabel);
    setRegisteringBio(false);
    if (!res.ok) {
      setBioMsg({ type: 'err', text: res.error });
      return;
    }
    setStatus(res.status);
    setPasskeysList(res.passkeys);
    setBioMsg({
      type: 'ok',
      text: 'Fingerprint enabled! You can now unlock Admin Panel with your fingerprint.',
    });
  };

  const handleDeletePasskey = async (pk: AdminPasskeyInfo) => {
    setBioMsg(null);
    const res = await deleteAdminPasskeyApi(pk.id);
    if (!res.ok) {
      setBioMsg({ type: 'err', text: res.error });
      return;
    }
    setStatus(res.status);
    setPasskeysList(res.passkeys);
    setBioMsg({ type: 'ok', text: `Removed "${pk.label}".` });
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredEvents = useMemo(() => {
    return (overview?.events || []).filter((ev) => {
      if (activityFilter === 'buy') {
        if (ev.kind !== 'buy' && ev.kind !== 'buy_started') return false;
      } else if (activityFilter !== 'all' && ev.kind !== activityFilter) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        ev.phone.toLowerCase().includes(normalizedQuery) ||
        ev.agentId.toLowerCase().includes(normalizedQuery) ||
        (ev.orderId || '').toLowerCase().includes(normalizedQuery) ||
        ev.userUpi.toLowerCase().includes(normalizedQuery) ||
        ev.description.toLowerCase().includes(normalizedQuery) ||
        ev.accountInfo.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [overview?.events, activityFilter, normalizedQuery]);

  const filteredOrders = useMemo(() => {
    return (overview?.orders || []).filter((o) => {
      if (!normalizedQuery) return true;
      return (
        o.id.toLowerCase().includes(normalizedQuery) ||
        o.agentId.toLowerCase().includes(normalizedQuery) ||
        (o.phone || '').toLowerCase().includes(normalizedQuery) ||
        (o.userUpi || '').toLowerCase().includes(normalizedQuery) ||
        (o.upiId || '').toLowerCase().includes(normalizedQuery) ||
        o.channel.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [overview?.orders, normalizedQuery]);

  const filteredInvites = useMemo(() => {
    const list = overview?.invites || [];
    if (!normalizedQuery) return list;
    return list.filter(
      (i) =>
        i.agentId.toLowerCase().includes(normalizedQuery) ||
        i.referrerAgentId.toLowerCase().includes(normalizedQuery) ||
        (i.referrerPhone || '').toLowerCase().includes(normalizedQuery) ||
        (i.joinedUserPhone || '').toLowerCase().includes(normalizedQuery) ||
        i.phoneMasked.toLowerCase().includes(normalizedQuery)
    );
  }, [overview?.invites, normalizedQuery]);

  const filteredAgents = useMemo(() => {
    const list = overview?.agents || [];
    if (!normalizedQuery) return list;
    return list.filter(
      (a) =>
        a.agentId.toLowerCase().includes(normalizedQuery) ||
        a.phone.toLowerCase().includes(normalizedQuery) ||
        a.upiId.toLowerCase().includes(normalizedQuery) ||
        a.inviteCode.toLowerCase().includes(normalizedQuery)
    );
  }, [overview?.agents, normalizedQuery]);

  const filteredBanks = useMemo(() => {
    const list = overview?.banks || [];
    if (!normalizedQuery) return list;
    return list.filter(
      (b) =>
        b.bankName.toLowerCase().includes(normalizedQuery) ||
        b.holderName.toLowerCase().includes(normalizedQuery) ||
        b.accountNumber.toLowerCase().includes(normalizedQuery) ||
        b.ifsc.toLowerCase().includes(normalizedQuery)
    );
  }, [overview?.banks, normalizedQuery]);

  const filteredUpis = useMemo(() => {
    const list = overview?.upis || [];
    if (!normalizedQuery) return list;
    return list.filter(
      (u) =>
        u.upiId.toLowerCase().includes(normalizedQuery) ||
        u.agentId.toLowerCase().includes(normalizedQuery) ||
        u.label.toLowerCase().includes(normalizedQuery)
    );
  }, [overview?.upis, normalizedQuery]);

  const filteredWebsites = useMemo(() => {
    const list = overview?.websites || [];
    if (!normalizedQuery) return list;
    return list.filter(
      (w) =>
        w.name.toLowerCase().includes(normalizedQuery) ||
        w.url.toLowerCase().includes(normalizedQuery) ||
        w.category.toLowerCase().includes(normalizedQuery)
    );
  }, [overview?.websites, normalizedQuery]);

  if (loadingStatus) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-500">
          Loading Admin Panel...
        </div>
      </div>
    );
  }

  if (statusLoadFailed || !status) {
    return (
      <div className="max-w-md mx-auto py-10 px-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900 mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <div className="bg-white border border-slate-200 rounded-3xl shadow-sm p-6 text-center space-y-4">
          <div className="mx-auto w-fit">
            <MaxPayIcon size={42} />
          </div>
          <h1 className="text-lg font-bold text-[#0F172A]">
            Admin Panel Connect Nahi Hua
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Server abhi reload ho raha tha ya network timeout hua. Retry par tap
            karein — aapka password aur fingerprint safe hai.
          </p>
          <button
            type="button"
            onClick={() => void refreshAdminStatus()}
            className="w-full py-3 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-sm font-semibold"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // First-Run Setup or Password-Only Login Gate
  if (!status?.authenticated) {
    const isSetupMode = !status?.hasEnvPassword && !status?.claimed;
    return (
      <div className="max-w-md mx-auto py-8 sm:py-12 px-1">
        <button
          type="button"
          onClick={handleCloseAdmin}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900 mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="bg-white border border-slate-200 rounded-3xl shadow-sm p-6 space-y-5">
          <div className="flex items-center gap-3.5">
            <MaxPayIcon size={42} />
            <div>
              <h1 className="text-xl font-bold text-[#0F172A]">
                {isSetupMode ? 'Admin Setup' : 'Admin Panel Login'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {isSetupMode
                  ? 'Create your admin password to lock & access the panel'
                  : 'Admin panel bina sahi password ke nahi khulega'}
              </p>
            </div>
          </div>

          <form
            onSubmit={isSetupMode ? handleSetupSubmit : handleLoginSubmit}
            className="space-y-4"
          >
            <div>
              <label
                htmlFor="admin-pass"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                {isSetupMode ? 'Create Admin Password' : 'Admin Password'}
              </label>
              <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl border border-slate-200 bg-white focus-within:border-[#0B74FF] focus-within:ring-2 focus-within:ring-[#0B74FF]/15">
                <Lock className="w-4 h-4 text-[#0B74FF] shrink-0" />
                <input
                  id="admin-pass"
                  type={showPass ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    setAuthError('');
                  }}
                  placeholder={
                    isSetupMode
                      ? 'Minimum 6 characters'
                      : 'Enter admin password'
                  }
                  className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="text-slate-400 hover:text-slate-600"
                  aria-label="Toggle password visibility"
                >
                  {showPass ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label
                  htmlFor="admin-pass-confirm"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl border border-slate-200 bg-white focus-within:border-[#0B74FF] focus-within:ring-2 focus-within:ring-[#0B74FF]/15">
                  <ShieldCheck className="w-4 h-4 text-[#16A34A] shrink-0" />
                  <input
                    id="admin-pass-confirm"
                    type={showPass ? 'text' : 'password'}
                    value={confirmInput}
                    onChange={(e) => {
                      setConfirmInput(e.target.value);
                      setAuthError('');
                    }}
                    placeholder="Re-enter password"
                    className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {authError && (
              <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full py-3 text-sm font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 rounded-xl transition-colors"
            >
              {authSubmitting
                ? 'Please wait...'
                : isSetupMode
                ? 'Set Password & Open Admin Panel'
                : 'Sign In with Password'}
            </button>
          </form>

          <p className="text-[11px] text-slate-500 leading-relaxed text-center">
            {isSetupMode
              ? 'After signing in, open the Security tab to register Fingerprint for password changes.'
              : 'Har baar Admin Panel kholne ke liye password zaroori hai. Password change sirf Fingerprint verify karke hoga.'}
          </p>
        </div>
      </div>
    );
  }

  const stats = overview?.stats || {
    totalAgents: 0,
    blockedUsers: 0,
    totalBalance: 0,
    totalBuy: 0,
    totalSell: 0,
    awaitingPay: 0,
    failedCount: 0,
    totalOrders: 0,
    completedOrders: 0,
    pendingOrders: 0,
    cancelledOrders: 0,
    completedVolume: 0,
    totalUpis: 0,
    activeUpis: 0,
  };

  const navTabs: {
    id: AdminSection;
    label: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'activity',
      label: 'Live Activity',
      icon: <Activity className="w-4 h-4" />,
    },
    {
      id: 'orders',
      label: 'Orders (UTR/Sell)',
      icon: <Clock className="w-4 h-4" />,
    },
    { id: 'invites', label: 'Invites', icon: <Share2 className="w-4 h-4" /> },
    {
      id: 'users',
      label: 'Users & Block',
      icon: <Users className="w-4 h-4" />,
    },
    {
      id: 'banks',
      label: 'Banks / UPI',
      icon: <CreditCard className="w-4 h-4" />,
    },
    {
      id: 'websites',
      label: 'Website Add',
      icon: <Globe className="w-4 h-4" />,
    },
    {
      id: 'security',
      label: 'Security',
      icon: <Fingerprint className="w-4 h-4" />,
    },
  ];

  const extractBankRef = (ord: AdminOrderRecord): string => {
    if (ord.bankRef) return ord.bankRef;
    if (ord.upiId) {
      const part = ord.upiId.split('·')[0]?.trim();
      return part || ord.upiId;
    }
    return ord.channel;
  };

  const extractUtr = (ord: AdminOrderRecord): string => {
    if (ord.utr) return ord.utr;
    if (ord.upiId && ord.upiId.includes('UTR')) {
      const idx = ord.upiId.indexOf('UTR');
      return ord.upiId.slice(idx + 3).trim();
    }
    return '';
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* Exact Dark Navy Top Action Bar matching Screenshots */}
      <div className="-mx-4 sm:mx-0 px-3 sm:px-4 py-2.5 bg-[#0A1628] sm:rounded-2xl flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-[#0B74FF] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={() => setShowZeroConfirm(true)}
            className="px-3.5 py-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-bold whitespace-nowrap transition-colors"
          >
            Zero All Data
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loadingData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-white text-xs font-semibold transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-white text-xs font-semibold transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
          <button
            type="button"
            onClick={handleCloseAdmin}
            className="w-9 h-9 rounded-xl bg-[#1E293B] hover:bg-[#334155] text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label="Close Admin Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
              : 'bg-red-50 text-[#DC2626] border-red-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      {dataError && (
        <div className="px-4 py-2.5 rounded-xl text-xs font-medium bg-red-50 text-[#DC2626] border border-red-200">
          {dataError}
        </div>
      )}

      {/* Exact 3x2 KPI Grid */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Users</p>
          <p className="text-lg sm:text-xl font-bold text-[#0F172A] tabular-nums mt-0.5">
            {stats.totalAgents}
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Blocked</p>
          <p className="text-lg sm:text-xl font-bold text-[#DC2626] tabular-nums mt-0.5">
            {stats.blockedUsers}
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Total Buy</p>
          <p className="text-base sm:text-xl font-bold text-[#16A34A] tabular-nums mt-0.5 truncate">
            ₹{stats.totalBuy.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Total Sell</p>
          <p className="text-base sm:text-xl font-bold text-[#0B74FF] tabular-nums mt-0.5 truncate">
            ₹{stats.totalSell.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Awaiting Pay</p>
          <p className="text-lg sm:text-xl font-bold text-[#EA580C] tabular-nums mt-0.5">
            {stats.awaitingPay}
          </p>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Failed</p>
          <p className="text-lg sm:text-xl font-bold text-[#DC2626] tabular-nums mt-0.5">
            {stats.failedCount}
          </p>
        </div>
      </div>

      {/* Horizontal Scrollable Pill Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {navTabs.map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'bg-[#EEF2F6] text-[#334155] hover:bg-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Shared Search Bar */}
      {section !== 'security' && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 focus-within:border-[#0B74FF] focus-within:ring-2 focus-within:ring-[#0B74FF]/15 shadow-2xs">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search phone, ID, order..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-slate-400 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: LIVE ACTIVITY                                              */}
      {/* ================================================================= */}
      {section === 'activity' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'All Events' },
                { id: 'register', label: 'Register' },
                { id: 'login', label: 'Login' },
                { id: 'buy', label: 'Buy' },
                { id: 'failed', label: 'Failed' },
                { id: 'sell', label: 'Sell' },
              ] as const
            ).map((f) => {
              const active = activityFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActivityFilter(f.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#0B74FF] text-white shadow-2xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-3">
            {filteredEvents.map((ev) => {
              const matchedOrder = ev.orderId
                ? (overview?.orders || []).find((o) => o.id === ev.orderId)
                : undefined;
              const evUtr = ev.utr || (matchedOrder ? extractUtr(matchedOrder) : '');
              const evProof = isSafeImageDataUrl(ev.proofDataUrl)
                ? ev.proofDataUrl
                : matchedOrder && isSafeImageDataUrl(matchedOrder.proofDataUrl)
                ? matchedOrder.proofDataUrl
                : undefined;

              return (
                <div
                  key={ev.id}
                  className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wide ${badgeStyle(
                        ev.kind
                      )}`}
                    >
                      {ev.badge}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-900">
                      Phone:{' '}
                      <span className="font-mono">{ev.phone || 'Unknown'}</span>
                    </span>
                    <span className="text-xs font-mono text-slate-500">
                      ID: {ev.agentId}
                    </span>
                  </div>

                  <div>
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#E0F2FE] text-[#0369A1] text-[11px] font-semibold">
                      User UPI: {ev.userUpi || 'Not Linked'}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {ev.description} ·{' '}
                    <span className="text-slate-500">Account/Number:</span>{' '}
                    <span className="font-semibold text-slate-900 break-words">
                      {ev.accountInfo}
                    </span>
                  </p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span>{ev.timestamp}</span>
                    </span>
                    {ev.orderId && (
                      <span className="font-mono">Order #{ev.orderId}</span>
                    )}
                  </div>

                  {(evUtr || evProof) && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {evUtr && (
                        <span className="text-xs font-mono font-bold text-[#15803D]">
                          UTR: {evUtr}
                        </span>
                      )}
                      {evProof && (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              src: evProof,
                              orderId: ev.orderId || ev.id,
                            })
                          }
                          className="inline-flex items-center gap-2 text-xs font-bold text-[#0B74FF] hover:underline"
                        >
                          <img
                            src={evProof}
                            alt={`Proof for ${ev.orderId || ev.id}`}
                            className="w-9 h-9 rounded-lg border border-slate-200 object-cover bg-white"
                          />
                          <span>View Proof Photo</span>
                        </button>
                      )}
                    </div>
                  )}

                  {typeof ev.amount === 'number' && ev.amount > 0 && (
                    <p className="text-base font-mono font-bold text-[#0F172A] tabular-nums">
                      ₹{ev.amount.toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
              );
            })}

            {filteredEvents.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                No activity events match the current filter yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: ORDERS (UTR / SELL) — Exact Screenshot Layout              */}
      {/* ================================================================= */}
      {section === 'orders' && (
        <div className="space-y-3">
          <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500 px-1">
            CHECKOUT PAYMENT ORDERS ({filteredOrders.length})
          </h2>

          <div className="space-y-3">
            {filteredOrders.map((ord) => {
              const utrText = extractUtr(ord);
              const hasProof = isSafeImageDataUrl(ord.proofDataUrl);
              const bankRef = extractBankRef(ord);
              const statusBadge =
                ord.status === 'Cancelled'
                  ? {
                      text: 'FAILED',
                      cls: 'bg-[#FEE2E2] text-[#DC2626]',
                    }
                  : ord.status === 'Pending'
                  ? {
                      text: 'AWAITING PAYMENT & PROOF',
                      cls: 'bg-[#FEF3C7] text-[#B45309]',
                    }
                  : ord.type === 'sell'
                  ? {
                      text: 'SELL COMPLETED',
                      cls: 'bg-[#E0F2FE] text-[#0369A1]',
                    }
                  : hasProof
                  ? {
                      text: 'PROOF SUBMITTED · BUY COMPLETE',
                      cls: 'bg-[#DCFCE7] text-[#15803D]',
                    }
                  : {
                      text: 'PAID / COMPLETED',
                      cls: 'bg-[#DCFCE7] text-[#15803D]',
                    };

              return (
                <div
                  key={ord.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3"
                >
                  {/* Header row */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wide ${statusBadge.cls}`}
                    >
                      {statusBadge.text}
                    </span>
                    <span className="text-xs font-mono font-bold text-slate-900">
                      #{ord.id}
                    </span>
                    <span className="text-sm font-mono font-bold text-[#0B74FF]">
                      ₹{ord.amount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {/* Details */}
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
                      <span>
                        User Phone:{' '}
                        <span className="font-mono font-bold text-slate-900">
                          {ord.phone || 'Unknown'}
                        </span>
                      </span>
                      <span>
                        Agent ID:{' '}
                        <span className="font-mono font-bold text-slate-900">
                          {ord.agentId}
                        </span>
                      </span>
                    </div>
                    <p className="text-slate-600">
                      User UPI ID:{' '}
                      <span className="font-mono font-semibold text-[#0B74FF]">
                        {ord.userUpi || 'Not Linked'}
                      </span>
                    </p>
                    <p className="text-slate-600">
                      To Bank/Ref:{' '}
                      <span className="font-mono font-bold text-slate-900">
                        {bankRef}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Created: {ord.dateTime} · Updated:{' '}
                      {ord.updatedAt || ord.dateTime}
                    </p>
                  </div>

                  {/* Entered UTR Number box */}
                  <div className="rounded-xl bg-[#ECFDF5] border border-[#BBF7D0] px-3.5 py-2.5 space-y-0.5">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#047857]">
                      ENTERED UTR NUMBER
                    </p>
                    <p className="text-sm font-mono font-semibold text-slate-900">
                      {utrText || 'Pending user UTR'}
                    </p>
                  </div>

                  {/* Payment Proof Photo card */}
                  {hasProof ? (
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          src: ord.proofDataUrl!,
                          orderId: ord.id,
                        })
                      }
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-3 text-left hover:border-[#0B74FF] transition-colors"
                    >
                      <img
                        src={ord.proofDataUrl}
                        alt={`Payment proof for order ${ord.id}`}
                        className="w-16 h-16 rounded-lg border border-slate-200 object-cover shrink-0 bg-white"
                      />
                      <div className="min-w-0">
                        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B74FF]">
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Payment Proof Photo</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Tap to view full screenshot
                        </p>
                      </div>
                    </button>
                  ) : (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 space-y-0.5">
                      <p className="text-xs font-semibold text-slate-700">
                        Payment Proof Photo
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Not uploaded yet by user
                      </p>
                    </div>
                  )}

                  {/* Actions */}
                  {ord.status !== 'Completed' ? (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void handleOrderStatus(ord, 'Completed')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark Paid</span>
                      </button>
                      {ord.status !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => void handleOrderStatus(ord, 'Cancelled')}
                          className="px-4 py-2 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-bold transition-colors"
                        >
                          Fail
                        </button>
                      )}
                      {!hasProof && (
                        <span className="inline-block px-3 py-1.5 rounded-xl bg-[#FEF3C7] border border-[#FDE68A] text-[#92400E] text-[11px] font-semibold">
                          No Proof Yet · Buy Incomplete
                        </span>
                      )}
                    </div>
                  ) : ord.type === 'buy' ? (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {ord.soldOrderId || ord.soldAt ? (
                        <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D] text-xs font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            Sold{ord.soldOrderId ? ` (#${ord.soldOrderId})` : ''}
                          </span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={sellingOrderId === ord.id}
                          onClick={() => void handleQuickSell(ord)}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#9333EA] hover:bg-[#7E22CE] disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-colors"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>
                            {sellingOrderId === ord.id ? 'Selling...' : 'Sell'}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {filteredOrders.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                No checkout orders found.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: INVITES — Exact Screenshot Layout                          */}
      {/* ================================================================= */}
      {section === 'invites' && (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 max-w-md">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Invite Link Register &amp; Login Tracking ({filteredInvites.length})
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Shows exactly which Person A invited Person B, invite source,
                registration time, and last login time.
              </p>
            </div>
            <span className="px-3 py-1 rounded-lg bg-[#F3E8FF] text-[#7E22CE] text-[10px] font-bold uppercase tracking-wide shrink-0">
              LIVE INVITE TREE
            </span>
          </div>

          <div className="space-y-3">
            {filteredInvites.map((inv) => (
              <div
                key={inv.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#F3E8FF] text-[#7E22CE] text-[10px] font-bold uppercase">
                  INVITE LINK
                </span>

                <p className="text-xs sm:text-sm font-mono font-bold text-slate-900 leading-snug">
                  Inviter (A): {inv.referrerPhone || 'Agent'} (ID{' '}
                  {inv.referrerAgentId}
                  {inv.referrerInviteCode
                    ? ` · Code ${inv.referrerInviteCode}`
                    : ''}
                  )
                </p>

                <p className="text-xs text-slate-600">
                  Joined User (B):{' '}
                  <span className="font-mono font-bold text-[#0B74FF]">
                    {inv.joinedUserPhone || inv.phoneMasked} (ID {inv.agentId})
                  </span>
                </p>

                <p className="text-xs text-slate-600">
                  User B UPI:{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {inv.joinedUserUpi || 'Not Linked'}
                  </span>
                </p>

                <div className="flex flex-wrap items-end justify-between gap-2 pt-1">
                  <p className="text-[11px] text-slate-500">
                    Registered: {inv.joinedAt} · Last Login:{' '}
                    <span className="font-semibold text-slate-700">
                      {inv.lastLoginAt || 'Never'}
                    </span>
                  </p>
                  <div className="text-right">
                    <p className="text-xs font-mono font-bold text-[#16A34A]">
                      +{inv.commissionEarned || 0} {siteSettings.tokenName}
                    </p>
                    <p className="text-[10px] text-slate-500">Registered</p>
                  </div>
                </div>
              </div>
            ))}

            {filteredInvites.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                No invite registrations tracked yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: USERS & BLOCK — Exact Screenshot Layout                    */}
      {/* ================================================================= */}
      {section === 'users' && (
        <div className="space-y-3">
          {filteredAgents.map((agent) => (
            <div
              key={`${agent.agentId}-${agent.phone}`}
              className={`bg-white border rounded-2xl p-4 shadow-2xs space-y-2.5 ${
                agent.blocked ? 'border-red-300 bg-red-50/20' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm sm:text-base font-mono font-bold text-slate-900">
                  {agent.phone}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-mono text-slate-600">
                  ID: {agent.agentId}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                    agent.blocked
                      ? 'bg-[#FEE2E2] text-[#DC2626]'
                      : 'bg-[#DCFCE7] text-[#15803D]'
                  }`}
                >
                  {agent.blocked ? 'BLOCKED' : 'ACTIVE'}
                </span>
              </div>

              <p className="text-xs text-slate-600">
                User UPI ID:{' '}
                <span className="font-mono font-bold text-[#0B74FF]">
                  {agent.upiId || 'Not Linked'}
                </span>
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-slate-600">
                  Total Buy:{' '}
                  <span className="font-mono font-bold text-[#16A34A]">
                    ₹{(agent.totalBuyAmount ?? agent.spentTotal).toLocaleString('en-IN')}{' '}
                    ({agent.totalBuyCount ?? 0} orders)
                  </span>
                </span>
                <span className="text-slate-600">
                  Total Sell:{' '}
                  <span className="font-mono font-bold text-[#7E22CE]">
                    ₹{(agent.totalSellAmount ?? 0).toLocaleString('en-IN')}
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="text-slate-600">
                  Balance:{' '}
                  <span className="font-mono font-bold text-[#0B74FF]">
                    {agent.balance.toFixed(2)} {siteSettings.tokenName}
                  </span>
                </span>
                <span className="text-slate-600">
                  Reward %:{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {agent.baseRewardPct.toFixed(1)}%
                  </span>
                </span>
              </div>

              <p className="text-xs text-slate-600">
                Invite Code:{' '}
                <span className="font-mono font-bold text-slate-900">
                  {agent.inviteCode}
                </span>
              </p>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Registered: {agent.createdAt || 'Active'} · Last Login:{' '}
                {agent.lastLoginAt || 'Current Session'}
                {agent.lastBuyAmount
                  ? ` · Last Buy: ₹${agent.lastBuyAmount.toLocaleString('en-IN')} (${
                      agent.lastBuyAt || '-'
                    })`
                  : ''}
              </p>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => openEditAgent(agent)}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-900 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Tokens &amp; User</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleBlockAgent(agent)}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors ${
                    agent.blocked
                      ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                      : 'bg-[#E11D48] hover:bg-[#BE123C] text-white'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{agent.blocked ? 'Unblock User' : 'Block User'}</span>
                </button>
              </div>
            </div>
          ))}
          {filteredAgents.length === 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              No matching users found.
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: BANKS / UPI — Exact Screenshot Layout                      */}
      {/* ================================================================= */}
      {section === 'banks' && (
        <div className="space-y-4">
          {/* Card 1: Add Receiving Bank Account */}
          <form
            onSubmit={(e) => void handleAddBank(e)}
            className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs"
          >
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0B74FF]" />
              <h2 className="text-sm font-bold text-slate-900">
                Add Receiving Bank Account (Live in Buy Checkout)
              </h2>
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                value={bankNameInput}
                onChange={(e) => setBankNameInput(e.target.value)}
                placeholder="Bank Name (e.g. HDFC Bank)"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <input
                type="text"
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
                placeholder="Account Holder Name"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <input
                type="text"
                value={bankAccNo}
                onChange={(e) => setBankAccNo(e.target.value)}
                placeholder="Account Number"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <input
                type="text"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                placeholder="IFSC CODE (E.G. HDFC0001234)"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <select
                value={bankTier}
                onChange={(e) =>
                  setBankTier(e.target.value as 'high' | 'standard')
                }
                aria-label="Bank Order Tier"
                className="w-full px-3.5 py-2.5 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0B74FF]"
              >
                <option value="high">Tier: ₹1,000 – ₹5,000 Orders</option>
                <option value="standard">Tier: Under ₹1,000 Orders</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={addingBank}
              className="w-full py-3 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{addingBank ? 'Adding...' : 'Add Bank Account'}</span>
            </button>
          </form>

          {/* Card 2: Block Any Custom UPI ID or Account Number */}
          <form
            onSubmit={(e) => void handleBlockCustomTarget(e)}
            className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#E11D48]" />
              <h2 className="text-sm font-bold text-slate-900">
                Block Any Custom UPI ID or Account Number
              </h2>
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                value={blockTargetInput}
                onChange={(e) => setBlockTargetInput(e.target.value)}
                placeholder="UPI ID or Account Number"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#E11D48]"
              />
              <input
                type="text"
                value={blockTargetLabel}
                onChange={(e) => setBlockTargetLabel(e.target.value)}
                placeholder="Label / Holder Name"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#E11D48]"
              />
            </div>

            <button
              type="submit"
              disabled={blockingTarget}
              className="w-full py-3 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-60 text-white text-sm font-bold transition-colors"
            >
              {blockingTarget ? 'Updating...' : 'Block / Unblock Account'}
            </button>

            {(overview?.blockedTargets || []).length > 0 && (
              <div className="pt-2 space-y-1.5">
                <p className="text-[11px] font-bold uppercase text-slate-500">
                  Blocked Custom Targets ({overview?.blockedTargets.length})
                </p>
                {(overview?.blockedTargets || []).map((bt: AdminBlockedTarget) => (
                  <div
                    key={bt.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-[#DC2626] truncate">
                        {bt.target}
                      </p>
                      <p className="text-[11px] text-slate-600">{bt.label}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void adminToggleBlockedTargetApi(bt.target, bt.label).then(
                          () => {
                            onConfigChanged?.();
                            void loadOverview();
                          }
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-[11px] font-bold text-[#16A34A]"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Card 3: RECEIVING BANK ACCOUNTS (N) */}
          <div className="space-y-2.5">
            <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500 px-1">
              RECEIVING BANK ACCOUNTS ({filteredBanks.length})
            </h2>

            {filteredBanks.map((bk) => (
              <div
                key={bk.id}
                className={`bg-white border rounded-2xl p-4 shadow-2xs flex items-center justify-between gap-3 ${
                  bk.blocked ? 'border-red-300 bg-red-50/30' : 'border-slate-200'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900">
                      {bk.bankName} · {bk.holderName.split(' ')[0]}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        bk.isCustom
                          ? 'bg-[#E0F2FE] text-[#0369A1]'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {bk.isCustom ? 'ADDED · ' : ''}
                      {bk.tier === 'high' ? '₹1K–5K' : '<₹1K'}
                    </span>
                    {bk.blocked && (
                      <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#DC2626] text-[10px] font-bold">
                        BLOCKED
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-slate-600">
                    {bk.accountNumber} ({bk.ifsc})
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleBankBlock(bk)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                      bk.blocked
                        ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                        : 'bg-[#E11D48] hover:bg-[#BE123C] text-white'
                    }`}
                  >
                    {bk.blocked ? 'Unblock' : 'Block'}
                  </button>
                  {bk.isCustom && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteBank(bk)}
                      className="p-2 rounded-xl border border-red-200 text-[#DC2626] hover:bg-red-50"
                      aria-label={`Delete ${bk.bankName}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Card 4: User Linked UPIs */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500">
              USER LINKED UPIS ({filteredUpis.length})
            </h2>
            <div className="divide-y divide-slate-100">
              {filteredUpis.map((u) => (
                <div
                  key={u.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-mono font-bold text-slate-900 truncate">
                      {u.upiId}
                    </p>
                    <p className="text-xs text-slate-500 font-mono">
                      {u.label} • {u.channelType.toUpperCase()} • ID {u.agentId}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleUpi(u)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        u.active
                          ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {u.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteUpi(u)}
                      className="p-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50"
                      aria-label={`Remove ${u.upiId}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {filteredUpis.length === 0 && (
                <p className="py-4 text-center text-xs text-slate-500">
                  No linked UPIs yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: WEBSITE ADD — Exact Screenshot Layout                      */}
      {/* ================================================================= */}
      {section === 'websites' && (
        <div className="space-y-4">
          {/* Card 1: App Download Link, Order Number Increase, Token & Website Settings */}
          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 shadow-2xs"
          >
            <div className="space-y-1">
              <div className="flex items-start gap-2">
                <Smartphone className="w-4 h-4 text-[#0B74FF] mt-1 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                  App Download Link, Order Number Increase, Token &amp; Website
                  Settings
                </h2>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Add your website&apos;s App download link, increase order
                numbers/count, or change Token &amp; website text live.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSection('banks')}
                className="px-3.5 py-2 rounded-xl bg-[#EEF2F6] hover:bg-slate-200 text-xs font-bold text-slate-800"
              >
                + Add Bank
              </button>
              <button
                type="button"
                onClick={() => setSection('users')}
                className="px-3.5 py-2 rounded-xl bg-[#EEF2F6] hover:bg-slate-200 text-xs font-bold text-slate-800"
              >
                + Edit User Tokens
              </button>
            </div>

            {/* Official Website App Link subcard */}
            <div className="rounded-2xl bg-[#F0F7FF] border border-[#BFDBFE] p-3.5 space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0B74FF]">
                OFFICIAL WEBSITE APP LINK (APK / PLAY STORE)
              </p>
              <input
                type="url"
                value={siteSettings.appLink}
                onChange={(e) =>
                  setSiteSettings((prev) => ({
                    ...prev,
                    appLink: e.target.value,
                  }))
                }
                placeholder="App Link (https://...apk or Play Store)"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <input
                type="text"
                value={siteSettings.appButtonLabel}
                onChange={(e) =>
                  setSiteSettings((prev) => ({
                    ...prev,
                    appButtonLabel: e.target.value,
                  }))
                }
                placeholder="Download Official App"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <input
                type="text"
                value={siteSettings.appVersion}
                onChange={(e) =>
                  setSiteSettings((prev) => ({
                    ...prev,
                    appVersion: e.target.value,
                  }))
                }
                placeholder="3.0.0"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
            </div>

            {/* Order Number Increase & Live Buy Orders Boost subcard */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                ORDER NUMBER INCREASE &amp; LIVE BUY ORDERS BOOST
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Starting Order Number
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={siteSettings.startingOrderNo}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({
                        ...prev,
                        startingOrderNo: e.target.value.replace(/\D/g, ''),
                      }))
                    }
                    className="flex-1 min-w-[160px] px-3 py-2 text-xs sm:text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                  {[1, 10, 100].map((inc) => (
                    <button
                      key={inc}
                      type="button"
                      onClick={() => bumpStartingOrderNo(inc)}
                      className="px-2.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-800 shrink-0"
                    >
                      +{inc}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  Extra Live Buy Orders on Website (0–50)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={siteSettings.extraLiveBuyOrders}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({
                        ...prev,
                        extraLiveBuyOrders: Math.max(
                          0,
                          Math.min(50, Number(e.target.value) || 0)
                        ),
                      }))
                    }
                    className="w-24 px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                  <button
                    type="button"
                    onClick={() => bumpExtraOrders(5)}
                    className="px-3 py-2 rounded-xl bg-[#DCFCE7] hover:bg-emerald-200 text-[#15803D] text-xs font-bold"
                  >
                    +5 Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => bumpExtraOrders(10)}
                    className="px-3 py-2 rounded-xl bg-[#DCFCE7] hover:bg-emerald-200 text-[#15803D] text-xs font-bold"
                  >
                    +10 Orders
                  </button>
                </div>
              </div>
            </div>

            {/* 2-col Token & Site text settings */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Token Name
                </label>
                <input
                  type="text"
                  value={siteSettings.tokenName}
                  onChange={(e) =>
                    setSiteSettings((prev) => ({
                      ...prev,
                      tokenName: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  USDT Rate (₹)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={siteSettings.usdtRate}
                  onChange={(e) =>
                    setSiteSettings((prev) => ({
                      ...prev,
                      usdtRate: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Default Reward (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={siteSettings.defaultRewardPct}
                  onChange={(e) =>
                    setSiteSettings((prev) => ({
                      ...prev,
                      defaultRewardPct: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Daily Target / Bonus
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    value={siteSettings.dailyTarget}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({
                        ...prev,
                        dailyTarget: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-2.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                  <input
                    type="number"
                    value={siteSettings.dailyBonus}
                    onChange={(e) =>
                      setSiteSettings((prev) => ({
                        ...prev,
                        dailyBonus: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-2.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Site Name
                </label>
                <input
                  type="text"
                  value={siteSettings.siteName}
                  onChange={(e) =>
                    setSiteSettings((prev) => ({
                      ...prev,
                      siteName: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Site Tagline
                </label>
                <input
                  type="text"
                  value={siteSettings.siteTagline}
                  onChange={(e) =>
                    setSiteSettings((prev) => ({
                      ...prev,
                      siteTagline: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-bold transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingSettings
                    ? 'Saving...'
                    : 'Save Website, Token & App Link'}
                </span>
              </button>
            </div>
          </form>

          {/* Card 2: Add New Content to Website */}
          <form
            onSubmit={(e) => void handleAddWebsiteContent(e)}
            className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5 shadow-2xs"
          >
            <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
              Add New Content to Website (Buy Orders, App Links, Banners,
              Guides, Support, Cards)
            </h2>

            <div className="flex flex-wrap gap-2">
              {WEBSITE_CATEGORIES.map((cat) => {
                const active = webCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setWebCategory(cat)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#0B74FF] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            {webCategory === 'Buy Order' ? (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={webPartnerName}
                  onChange={(e) => setWebPartnerName(e.target.value)}
                  placeholder="Partner Name (e.g. PhonePe, Paytm Business)"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <input
                  type="text"
                  value={webWalletTag}
                  onChange={(e) => setWebWalletTag(e.target.value)}
                  placeholder="Wallet Tag (e.g. UPI Plus)"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <select
                  value={webChannel}
                  onChange={(e) =>
                    setWebChannel(
                      e.target.value as 'UPI Plus' | 'UPI' | 'USDT'
                    )
                  }
                  aria-label="Buy order channel"
                  className="w-full px-3.5 py-2.5 text-sm font-medium rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#0B74FF]"
                >
                  <option value="UPI Plus">Channel: UPI Plus</option>
                  <option value="UPI">Channel: UPI</option>
                  <option value="USDT">Channel: USDT</option>
                </select>
                <input
                  type="number"
                  value={webOrderPrice}
                  onChange={(e) => setWebOrderPrice(e.target.value)}
                  placeholder="Order Price (e.g. 2500 or 10)"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <input
                  type="number"
                  step="0.1"
                  value={webRewardPct}
                  onChange={(e) => setWebRewardPct(e.target.value)}
                  placeholder="3.5"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <input
                  type="text"
                  value={webTagText}
                  onChange={(e) => setWebTagText(e.target.value)}
                  placeholder="Announcement"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
            ) : (
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={webTitle}
                  onChange={(e) => setWebTitle(e.target.value)}
                  placeholder={`Title for ${webCategory}`}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <input
                  type="url"
                  value={webUrl}
                  onChange={(e) => setWebUrl(e.target.value)}
                  placeholder="Link URL (https://...) — optional for notices"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <input
                  type="text"
                  value={webTagText}
                  onChange={(e) => setWebTagText(e.target.value)}
                  placeholder="Tag (e.g. Announcement, Official)"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={addingWeb}
              className="w-full py-3 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{addingWeb ? 'Adding...' : 'Add to Website'}</span>
            </button>
          </form>

          {/* Card 3: PUBLISHED WEBSITE ITEMS (N) */}
          <div className="space-y-2.5">
            <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500 px-1">
              PUBLISHED WEBSITE ITEMS ({filteredWebsites.length})
            </h2>

            {filteredWebsites.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs sm:text-sm text-slate-500 leading-relaxed">
                No custom website items added yet. Use the form above to add Buy
                Orders, App Links, Banners, Guides, Support links, or Custom
                Cards.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredWebsites.map((site) => (
                  <div
                    key={site.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">
                          {site.name}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-[#0B74FF] text-[10px] font-bold">
                          {site.category}
                        </span>
                        {site.channel && site.category === 'Buy Order' && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                            {site.channel}
                          </span>
                        )}
                      </div>
                      {site.orderPrice && (
                        <p className="text-xs font-mono text-[#16A34A] font-semibold">
                          ₹{site.orderPrice} • Reward {site.rewardPct ?? 3.5}%
                        </p>
                      )}
                      {site.url && isSafeHttpUrl(site.url) && (
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-mono text-[#0B74FF] hover:underline break-all"
                        >
                          <span>{site.url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                      <p className="text-[11px] text-slate-400">
                        Added {site.addedAt}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleWebsite(site)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          site.active
                            ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        {site.active ? 'Live' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWebsite(site)}
                        className="p-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50"
                        aria-label={`Delete ${site.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 7: SECURITY — PASSWORD CHANGE + FINGERPRINT PASSKEY           */}
      {/* ================================================================= */}
      {section === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="order-2 lg:order-1 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4.5 h-4.5 text-[#0B74FF]" />
                <h2 className="text-sm font-bold text-slate-900">
                  Change Admin Password
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSecPass((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                {showSecPass ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                <span>{showSecPass ? 'Hide' : 'Show'}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handlePasswordChange(e)}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="new-admin-pass"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  New Password
                </label>
                <input
                  id="new-admin-pass"
                  type={showSecPass ? 'text' : 'password'}
                  value={newAdminPass}
                  onChange={(e) => setNewAdminPass(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              <div>
                <label
                  htmlFor="confirm-admin-pass"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  Confirm New Password
                </label>
                <input
                  id="confirm-admin-pass"
                  type={showSecPass ? 'text' : 'password'}
                  value={confirmNewAdminPass}
                  onChange={(e) => setConfirmNewAdminPass(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>

              {passChangeMsg && (
                <p
                  className={`text-xs font-medium px-3 py-2 rounded-xl border ${
                    passChangeMsg.type === 'ok'
                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                      : 'bg-red-50 text-[#DC2626] border-red-200'
                  }`}
                >
                  {passChangeMsg.text}
                </p>
              )}

              <button
                type="submit"
                disabled={changingPass || passkeysList.length === 0}
                className="w-full py-2.5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors"
              >
                <Fingerprint className="w-4 h-4" />
                <span>
                  {changingPass
                    ? 'Verifying Fingerprint...'
                    : passkeysList.length === 0
                    ? 'Fingerprint Required (Set Above)'
                    : 'Verify Fingerprint & Change Password'}
                </span>
              </button>
            </form>
          </div>

          <div className="order-1 lg:order-2 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Fingerprint className="w-5 h-5 text-[#0B74FF]" />
                <h2 className="text-sm font-bold text-slate-900">
                  Fingerprint Security
                </h2>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                  passkeysList.length > 0
                    ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {passkeysList.length > 0
                  ? `${passkeysList.length} ACTIVE`
                  : 'NOT SET'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="Device name (e.g. My Phone)"
                className="flex-1 px-3.5 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <button
                type="button"
                onClick={() => void handleRegisterFingerprint()}
                disabled={registeringBio}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 text-white text-xs font-bold shrink-0"
              >
                <Fingerprint className="w-4 h-4" />
                <span>
                  {registeringBio ? 'Scanning...' : 'Set Fingerprint'}
                </span>
              </button>
            </div>

            {bioMsg && (
              <p
                className={`text-xs font-medium px-3 py-2 rounded-xl border ${
                  bioMsg.type === 'ok'
                    ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                    : 'bg-red-50 text-[#DC2626] border-red-200'
                }`}
              >
                {bioMsg.text}
              </p>
            )}

            <div className="divide-y divide-slate-100">
              {passkeysList.map((pk) => (
                <div
                  key={pk.id}
                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      {pk.label}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Added {pk.createdAt}
                      {pk.lastUsedAt ? ` • Last used ${pk.lastUsedAt}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeletePasskey(pk)}
                    className="p-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 shrink-0"
                    aria-label={`Remove ${pk.label}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {passkeysList.length === 0 && (
                <p className="py-3 text-xs text-slate-400 text-center">
                  No fingerprint passkeys registered yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Zero All Data Confirmation Modal */}
      {showZeroConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-[#DC2626]">
                Zero All Operational Data?
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                This clears live activity logs, custom banks/websites, blocked
                lists, and resets local balances/orders to 0. Your Supabase
                tables and registered accounts stay safe.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowZeroConfirm(false)}
                className="py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={zeroing}
                onClick={() => void handleZeroAllConfirm()}
                className="py-2.5 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] text-white text-xs font-bold disabled:opacity-60"
              >
                {zeroing ? 'Clearing...' : 'Yes, Zero Data'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Proof Screenshot Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-60 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-3 space-y-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <p className="text-xs font-mono font-bold text-slate-900">
                Proof Screenshot · #{lightboxImage.orderId}
              </p>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={lightboxImage.src}
              alt={`Full payment proof for ${lightboxImage.orderId}`}
              className="w-full max-h-[75vh] object-contain rounded-xl bg-slate-100"
            />
          </div>
        </div>
      )}

      {/* Edit Agent Modal */}
      {editingAgent && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Edit Tokens &amp; User
                </h2>
                <p className="text-xs font-mono text-slate-500">
                  {editingAgent.phone} • ID {editingAgent.agentId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAgent(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveAgent(e)}
              className="space-y-3.5"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-bal"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    {siteSettings.tokenName} Balance
                  </label>
                  <input
                    id="edit-bal"
                    type="number"
                    step="0.01"
                    value={editBalance}
                    onChange={(e) => setEditBalance(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rew"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    Base Reward %
                  </label>
                  <input
                    id="edit-rew"
                    type="number"
                    step="0.1"
                    value={editReward}
                    onChange={(e) => setEditReward(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-min"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    Min Order (₹)
                  </label>
                  <input
                    id="edit-min"
                    type="number"
                    value={editMinOrder}
                    onChange={(e) => setEditMinOrder(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-max"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    Max Order (₹)
                  </label>
                  <input
                    id="edit-max"
                    type="number"
                    value={editMaxOrder}
                    onChange={(e) => setEditMaxOrder(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-t border-slate-100">
                <span className="text-xs font-semibold text-slate-700">
                  Auto-Selling Active
                </span>
                <button
                  type="button"
                  onClick={() => setEditAutoSell((v) => !v)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    editAutoSell
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {editAutoSell ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center justify-between py-2 border-t border-slate-100">
                <span className="text-xs font-semibold text-slate-700">
                  Sell Faster Priority
                </span>
                <button
                  type="button"
                  onClick={() => setEditSellFaster((v) => !v)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    editSellFaster
                      ? 'bg-[#0B74FF] text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {editSellFaster ? 'ON' : 'OFF'}
                </button>
              </div>

              <button
                type="submit"
                disabled={savingAgent}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 rounded-xl"
              >
                {savingAgent ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
