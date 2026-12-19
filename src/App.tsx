import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Gift,
  Headphones,
  Home,
  Send,
  ShieldCheck,
  Ticket,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AuthScreen } from './components/AuthScreen';
import { BuyView } from './components/BuyView';
import { CustomerServiceView } from './components/CustomerServiceView';
import { HomeView } from './components/HomeView';
import { MaxPayIcon } from './components/MaxPayLogo';
import { MineView } from './components/MineView';
import { TeamView } from './components/TeamView';
import { UpiView } from './components/UpiView';
import {
  INITIAL_ACCOUNT,
  INITIAL_CSR_MESSAGES,
  INITIAL_ORDERS,
  INITIAL_TEAM_MEMBERS,
  UPDATES_AND_GUIDES,
} from './data/maxpayData';
import {
  AccountBundle,
  activateAllUpisApi,
  addUpiApi,
  clearBearerSession,
  createOrderApi,
  deleteUpiApi,
  fetchPublicSiteConfigApi,
  hasActiveBearerSession,
  logoutViaApi,
  patchAccountSettingsApi,
  recordActivityEventApi,
  resetAccountApi,
  restoreSessionApi,
  toggleUpiApi,
} from './lib/api';
import {
  applyOrderToAccount,
  computeBuyOrderMetrics,
  validateSellOrderRequest,
  validateTransferRequest,
} from './lib/maxpayEngine';
import {
  AdminActivityEvent,
  AdminActivityKind,
  AppTab,
  CsrMessage,
  GuideArticle,
  LinkedUpi,
  MaxPayAccount,
  MaxPayOrder,
  PublicSiteConfig,
  RegisteredAccount,
  TeamMember,
} from './types/maxpay';

const STORAGE_KEY = 'maxpay_pro_gateway_v6';

interface PersistedData {
  isLoggedIn: boolean;
  registeredAccounts: RegisteredAccount[];
  account: MaxPayAccount;
  orders: MaxPayOrder[];
  linkedUpis: LinkedUpi[];
  teamMembers: TeamMember[];
  csrMessages: CsrMessage[];
}

function loadState(): PersistedData {
  try {
    localStorage.removeItem('maxpay_pro_gateway_v4');
    localStorage.removeItem('maxpay_pro_gateway_v3');

    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      if (parsed.account && Array.isArray(parsed.orders)) {
        const regList = Array.isArray(parsed.registeredAccounts)
          ? parsed.registeredAccounts
          : [];
        const hasValidSession =
          Boolean(parsed.isLoggedIn) &&
          regList.some((acc) => acc.phone === parsed.account?.phone);
        return {
          isLoggedIn: hasValidSession,
          registeredAccounts: regList,
          account: parsed.account,
          orders: parsed.orders,
          linkedUpis: Array.isArray(parsed.linkedUpis) ? parsed.linkedUpis : [],
          teamMembers: Array.isArray(parsed.teamMembers)
            ? parsed.teamMembers
            : INITIAL_TEAM_MEMBERS,
          csrMessages: Array.isArray(parsed.csrMessages)
            ? parsed.csrMessages
            : INITIAL_CSR_MESSAGES,
        };
      }
    }

    // Migrate registered accounts & login session from v5 while resetting all money & orders to 0
    const v5Raw = localStorage.getItem('maxpay_pro_gateway_v5');
    if (v5Raw) {
      const v5Parsed = JSON.parse(v5Raw) as Partial<PersistedData>;
      localStorage.removeItem('maxpay_pro_gateway_v5');
      const regList = Array.isArray(v5Parsed.registeredAccounts)
        ? v5Parsed.registeredAccounts
        : [];
      const hasValidSession =
        Boolean(v5Parsed.isLoggedIn) &&
        regList.some((acc) => acc.phone === v5Parsed.account?.phone);
      return {
        isLoggedIn: hasValidSession,
        registeredAccounts: regList,
        account: {
          ...INITIAL_ACCOUNT,
          phone: v5Parsed.account?.phone || INITIAL_ACCOUNT.phone,
          password: v5Parsed.account?.password || INITIAL_ACCOUNT.password,
          agentId: v5Parsed.account?.agentId || INITIAL_ACCOUNT.agentId,
          upiId: v5Parsed.account?.upiId || INITIAL_ACCOUNT.upiId,
          inviteCode: v5Parsed.account?.inviteCode || INITIAL_ACCOUNT.inviteCode,
          invitedBy: v5Parsed.account?.invitedBy || INITIAL_ACCOUNT.invitedBy,
        },
        orders: [],
        linkedUpis: Array.isArray(v5Parsed.linkedUpis) ? v5Parsed.linkedUpis : [],
        teamMembers: [],
        csrMessages: INITIAL_CSR_MESSAGES,
      };
    }
  } catch {
    // Fallback to initial MaxPay Pro seed
  }
  return {
    isLoggedIn: false,
    registeredAccounts: [],
    account: INITIAL_ACCOUNT,
    orders: [],
    linkedUpis: [],
    teamMembers: [],
    csrMessages: INITIAL_CSR_MESSAGES,
  };
}

function formatNowDateTime(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export default function App() {
  const initial = useMemo(() => loadState(), []);

  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(initial.isLoggedIn);
  const [showStandaloneAdmin, setShowStandaloneAdmin] = useState(false);
  const [registeredAccounts, setRegisteredAccounts] = useState<RegisteredAccount[]>(
    initial.registeredAccounts
  );
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [prevTab, setPrevTab] = useState<AppTab>('home');
  const [account, setAccount] = useState<MaxPayAccount>(initial.account);
  const [orders, setOrders] = useState<MaxPayOrder[]>(initial.orders);
  const [linkedUpis, setLinkedUpis] = useState<LinkedUpi[]>(initial.linkedUpis);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(initial.teamMembers);
  const [csrMessages, setCsrMessages] = useState<CsrMessage[]>(initial.csrMessages);
  const [activityEvents, setActivityEvents] = useState<AdminActivityEvent[]>([]);
  const [publicConfig, setPublicConfig] = useState<PublicSiteConfig | null>(null);
  const [blockBanner, setBlockBanner] = useState('');

  const showBlockBanner = (msg: string) => {
    setBlockBanner(msg);
    window.setTimeout(() => {
      setBlockBanner((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const isBlockedByAdmin = (...candidates: (string | undefined)[]): boolean => {
    const blocked = publicConfig?.blockedTargets || [];
    if (blocked.length === 0) return false;
    const blockedSet = new Set(
      blocked.map((b) => b.target.trim().toLowerCase()).filter(Boolean)
    );
    return candidates.some((c) => {
      const clean = c?.trim().toLowerCase();
      return Boolean(clean && blockedSet.has(clean));
    });
  };

  const refreshPublicConfig = () => {
    void fetchPublicSiteConfigApi().then((cfg) => {
      if (cfg) setPublicConfig(cfg);
    });
  };

  const pushActivityEvent = (input: {
    kind: AdminActivityKind;
    badge?: string;
    phone: string;
    agentId: string;
    userUpi: string;
    description: string;
    accountInfo: string;
    orderId?: string;
    amount?: number;
    utr?: string;
    proofDataUrl?: string;
  }) => {
    const badgeMap: Record<AdminActivityKind, string> = {
      register: 'REGISTER',
      login: 'LOGIN',
      buy_started: 'BUY STARTED',
      buy: 'BUY COMPLETED',
      sell: 'SELL ORDER',
      failed: 'FAILED / CANCELLED',
    };
    const safeProof =
      input.proofDataUrl && input.proofDataUrl.startsWith('data:image/')
        ? input.proofDataUrl
        : undefined;
    const now = new Date();
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    let hours = now.getHours();
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12 || 12;
    const timestamp = `${String(now.getDate()).padStart(2, '0')} ${
      months[now.getMonth()]
    } ${now.getFullYear()}, ${String(hours).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} ${ampm}`;

    const ev: AdminActivityEvent = {
      id: `EVT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: input.kind,
      badge: input.badge || badgeMap[input.kind],
      phone: input.phone || 'Unknown',
      agentId: input.agentId || 'N/A',
      userUpi: input.userUpi || 'Not Linked',
      description: input.description,
      accountInfo: input.accountInfo,
      orderId: input.orderId,
      amount: input.amount,
      utr: input.utr,
      proofDataUrl: safeProof,
      timestamp,
    };
    setActivityEvents((prev) => [ev, ...prev].slice(0, 200));
    recordActivityEventApi({
      kind: input.kind,
      phone: input.phone,
      agentId: input.agentId,
      userUpi: input.userUpi,
      description: input.description,
      accountInfo: input.accountInfo,
      orderId: input.orderId,
      amount: input.amount,
      utr: input.utr,
      proofDataUrl: safeProof,
    });
  };

  // Modals
  const [historyModalFilter, setHistoryModalFilter] = useState<
    'all' | 'buy' | 'sell' | 'transfer' | null
  >(null);
  const [activeGuide, setActiveGuide] = useState<GuideArticle | null>(null);
  const [showAllGuidesModal, setShowAllGuidesModal] = useState(false);
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const [showSellSetModal, setShowSellSetModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showProfitModal, setShowProfitModal] = useState(false);
  const [showEventsModal, setShowEventsModal] = useState(false);
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [showSellModal, setShowSellModal] = useState(false);

  // Order Size inputs
  const [minSizeInput, setMinSizeInput] = useState(String(account.minOrderSize));
  const [maxSizeInput, setMaxSizeInput] = useState(String(account.maxOrderSize));

  // Sell IToken inputs
  const [sellAmountStr, setSellAmountStr] = useState('');
  const [selectedSellUpiId, setSelectedSellUpiId] = useState('');
  const [sellFeedback, setSellFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Transfer IToken inputs
  const [transferAgentId, setTransferAgentId] = useState('');
  const [transferAmountStr, setTransferAmountStr] = useState('');
  const [transferFeedback, setTransferFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    refreshPublicConfig();
    fetch('/api/status', { credentials: 'include' })
      .then((r) => r.json())
      .then(async (data: { supabaseConfigured?: boolean; serverAuthReady?: boolean }) => {
        if (!data.supabaseConfigured && !data.serverAuthReady) return;
        const sessionRes = await restoreSessionApi();
        if (sessionRes.configured && sessionRes.ok) {
          setAccount(sessionRes.bundle.account);
          setOrders(sessionRes.bundle.orders);
          setLinkedUpis(sessionRes.bundle.linkedUpis);
          setTeamMembers(sessionRes.bundle.teamMembers);
          setIsLoggedIn(true);
        } else if (data.supabaseConfigured && !hasActiveBearerSession()) {
          setIsLoggedIn(false);
        }
      })
      .catch(() => {
        // Ignore status check failures in offline mode
      });
  }, []);

  useEffect(() => {
    const basePayload: PersistedData = {
      isLoggedIn: hasActiveBearerSession() ? false : isLoggedIn,
      registeredAccounts,
      account: { ...account, password: '' },
      orders,
      linkedUpis,
      teamMembers,
      csrMessages,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(basePayload));
    } catch {
      try {
        const compactPayload: PersistedData = {
          ...basePayload,
          orders: orders.map((o) =>
            o.proofDataUrl ? { ...o, proofDataUrl: undefined } : o
          ),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(compactPayload));
      } catch {
        // Ignore storage errors
      }
    }
  }, [isLoggedIn, registeredAccounts, account, orders, linkedUpis, teamMembers, csrMessages]);

  const navigateTo = (tab: AppTab) => {
    if (activeTab === 'admin' && tab !== 'admin') {
      refreshPublicConfig();
    }
    if (tab !== 'support' && tab !== 'admin') {
      setPrevTab(tab);
    }
    setActiveTab(tab);
  };

  const handleLoginSuccess = (
    phone: string,
    password: string,
    savePass: boolean,
    remoteBundle?: AccountBundle
  ) => {
    if (remoteBundle) {
      setAccount(remoteBundle.account);
      setOrders(remoteBundle.orders);
      setLinkedUpis(remoteBundle.linkedUpis);
      setTeamMembers(remoteBundle.teamMembers);
      setIsLoggedIn(true);
      setActiveTab('home');
      return;
    }

    const matched = registeredAccounts.find((acc) => acc.phone === phone);
    if (!matched) return;
    if (isBlockedByAdmin(matched.phone, matched.agentId, matched.upiId)) {
      showBlockBanner(
        'Yeh account Admin dwara block hai. Customer Service se sampark karein.'
      );
      return;
    }
    refreshPublicConfig();
    setAccount((prev) => ({
      ...prev,
      phone: matched.phone,
      password: savePass ? password : '',
      agentId: matched.agentId,
      upiId: matched.upiId,
      inviteCode: matched.inviteCode,
      invitedBy: matched.invitedBy,
    }));
    pushActivityEvent({
      kind: 'login',
      phone: matched.phone,
      agentId: matched.agentId,
      userUpi: matched.upiId || 'Not Linked',
      description: 'Agent logged in to MaxPay Pro.',
      accountInfo: `Agent ID: ${matched.agentId}`,
    });
    setIsLoggedIn(true);
    setActiveTab('home');
  };

  const handleRegisterSuccess = ({
    phone,
    passwordHash,
    agentId,
    inviteCode,
    invitedBy,
    upiId,
    initialUpis,
    account: newAccount,
  }: {
    phone: string;
    passwordHash: string;
    agentId: string;
    inviteCode: string;
    invitedBy: string;
    upiId: string;
    initialUpis: LinkedUpi[];
    account: MaxPayAccount;
  }) => {
    if (!hasActiveBearerSession()) {
      const regRecord: RegisteredAccount = {
        phone,
        password: '',
        passwordHash,
        agentId,
        upiId,
        inviteCode,
        invitedBy,
      };
      setRegisteredAccounts((prev) => [
        ...prev.filter((a) => a.phone !== phone),
        regRecord,
      ]);
    }
    setAccount(newAccount);
    setLinkedUpis(initialUpis);
    setOrders(INITIAL_ORDERS);
    setTeamMembers([]);
    if (!hasActiveBearerSession()) {
      pushActivityEvent({
        kind: 'register',
        phone,
        agentId,
        userUpi: upiId || 'Not Linked',
        description: 'New agent account registered successfully.',
        accountInfo: upiId ? `UPI: ${upiId}` : 'No UPI linked',
      });
    }
    setIsLoggedIn(true);
    setActiveTab('home');
  };

  const handleCreateOrder = ({
    type,
    channel,
    amount,
    status,
    upiId,
    utr,
    bankRef,
    proofDataUrl,
  }: {
    type: 'buy' | 'sell';
    channel: string;
    amount: number;
    status: 'Completed' | 'Cancelled';
    upiId?: string;
    utr?: string;
    bankRef?: string;
    proofDataUrl?: string;
  }) => {
    const safeProof =
      proofDataUrl && proofDataUrl.startsWith('data:image/')
        ? proofDataUrl
        : undefined;
    if (hasActiveBearerSession()) {
      void createOrderApi({
        type,
        channel,
        amount,
        status,
        upiId,
        utr,
        bankRef,
        proofDataUrl: safeProof,
      }).then((res) => {
        if (!res.ok) {
          if (res.error) showBlockBanner(res.error);
          return;
        }
        setOrders((prev) => [
          { ...res.order, utr, bankRef, proofDataUrl: safeProof },
          ...prev,
        ]);
        setAccount(res.account);
      });
      return;
    }

    if (!hasActiveBearerSession() && isBlockedByAdmin(account.phone, account.agentId, upiId)) {
      showBlockBanner(
        'Order blocked: Yeh account ya UPI Admin dwara block kiya gaya hai.'
      );
      return;
    }

    const now = formatNowDateTime();
    const rewardPct = account.baseRewardPct;
    const { totalBonus } =
      type === 'buy'
        ? computeBuyOrderMetrics(amount, rewardPct, account.dailyBuyProgress, status)
        : { totalBonus: 0 };

    const newOrder: MaxPayOrder = {
      id: `ORD-${Date.now().toString().slice(-6)}`,
      type,
      channel,
      amount,
      rewardPct,
      bonusEarned: totalBonus,
      status,
      dateTime: now,
      updatedAt: now,
      upiId,
      utr,
      bankRef,
      proofDataUrl: safeProof,
    };

    setOrders((prev) => [newOrder, ...prev]);
    pushActivityEvent({
      kind:
        status === 'Cancelled'
          ? 'failed'
          : type === 'sell'
          ? 'sell'
          : 'buy',
      badge:
        type === 'buy' && status === 'Completed' && safeProof
          ? 'BUY COMPLETED (PROOF VERIFIED)'
          : undefined,
      phone: account.phone || 'Unknown',
      agentId: account.agentId,
      userUpi: account.upiId || 'Not Linked',
      description:
        status === 'Cancelled'
          ? `Order cancelled / failed (${channel}).`
          : type === 'sell'
          ? `Sell order completed for ₹${amount.toLocaleString('en-IN')}.`
          : `Buy settled +${(amount + totalBonus).toFixed(1)} IToken for ₹${amount.toLocaleString('en-IN')}.`,
      accountInfo: upiId || channel,
      orderId: newOrder.id,
      amount,
      utr,
      proofDataUrl: safeProof,
    });

    if (status === 'Completed') {
      setAccount((prev) => applyOrderToAccount(prev, newOrder));
    }
  };

  const handleAddUpi = (
    upiId: string,
    channelMode: 'buy' | 'sell' | 'both',
    label: string,
    partnerId?: string
  ) => {
    if (hasActiveBearerSession()) {
      void addUpiApi({ upiId, channelMode, label, partnerId }).then((res) => {
        if (res.ok && res.additions.length > 0) {
          setLinkedUpis((prev) => [...res.additions, ...prev]);
        }
      });
      return;
    }

    if (!hasActiveBearerSession() && isBlockedByAdmin(account.phone, account.agentId, upiId)) {
      showBlockBanner(
        'UPI blocked: Yeh account ya UPI Admin dwara block kiya gaya hai.'
      );
      return;
    }

    const channels: ('buy' | 'sell')[] =
      channelMode === 'both' ? ['buy', 'sell'] : [channelMode];
    const nowDate = formatNowDateTime().slice(0, 10);
    const stamp = Date.now();

    setLinkedUpis((prev) => {
      const additions: LinkedUpi[] = channels
        .filter(
          (ch) =>
            !prev.some(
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
      return [...additions, ...prev];
    });
  };

  const openSellModal = (preferredUpi?: LinkedUpi) => {
    const activeSellList = linkedUpis.filter(
      (u) => u.channelType === 'sell' && u.active
    );
    setSelectedSellUpiId(preferredUpi?.id || activeSellList[0]?.id || '');
    setSellAmountStr('');
    setSellFeedback(null);
    setShowSellModal(true);
  };

  const handleSellSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSellFeedback(null);
    const activeSellList = linkedUpis.filter(
      (u) => u.channelType === 'sell' && u.active
    );
    const targetUpi =
      activeSellList.find((u) => u.id === selectedSellUpiId) || activeSellList[0];

    if (!targetUpi) {
      setSellFeedback({
        type: 'err',
        text: 'Please link & activate a Sell UPI ID first.',
      });
      return;
    }

    const amt = Number(sellAmountStr) || 0;
    const validation = validateSellOrderRequest({
      amount: amt,
      balance: account.balance,
      minOrderSize: account.minOrderSize,
      maxOrderSize: account.maxOrderSize,
      hasActiveSellUpi: Boolean(targetUpi),
    });
    if (!validation.ok) {
      setSellFeedback({ type: 'err', text: validation.error });
      return;
    }
    if (!targetUpi) return;

    if (hasActiveBearerSession()) {
      void createOrderApi({
        type: 'sell',
        channel: `${targetUpi.label} Sell`,
        amount: amt,
        status: 'Completed',
        upiId: targetUpi.upiId,
      }).then((res) => {
        if (!res.ok) {
          setSellFeedback({
            type: 'err',
            text: res.error || 'Sell order could not be completed.',
          });
          return;
        }
        setOrders((prev) => [res.order, ...prev]);
        setAccount(res.account);
        setSellAmountStr('');
        setSellFeedback({
          type: 'ok',
          text: `Sold ${amt.toFixed(2)} IToken! ₹${amt.toLocaleString(
            'en-IN'
          )} payout queued to ${targetUpi.upiId} (${targetUpi.label}).`,
        });
      });
      return;
    }

    handleCreateOrder({
      type: 'sell',
      channel: `${targetUpi.label} Sell`,
      amount: amt,
      status: 'Completed',
      upiId: targetUpi.upiId,
    });
    setSellAmountStr('');
    setSellFeedback({
      type: 'ok',
      text: `Sold ${amt.toFixed(2)} IToken! ₹${amt.toLocaleString(
        'en-IN'
      )} payout queued to ${targetUpi.upiId} (${targetUpi.label}).`,
    });
  };

  const handleToggleUpi = (id: string) => {
    const target = linkedUpis.find((u) => u.id === id);
    const nextActive = target ? !target.active : true;
    setLinkedUpis((prev) =>
      prev.map((u) => (u.id === id ? { ...u, active: nextActive } : u))
    );
    if (hasActiveBearerSession()) {
      void toggleUpiApi(id, nextActive);
    }
  };

  const handleActivateAllUpis = () => {
    setLinkedUpis((prev) => prev.map((u) => ({ ...u, active: true })));
    if (hasActiveBearerSession()) {
      void activateAllUpisApi();
    }
  };

  const handleRemoveUpi = (id: string) => {
    setLinkedUpis((prev) => prev.filter((u) => u.id !== id));
    if (hasActiveBearerSession()) {
      void deleteUpiApi(id);
    }
  };

  const handleSaveOrderSize = (e: React.FormEvent) => {
    e.preventDefault();
    const minVal = Math.max(100, Number(minSizeInput) || 100);
    const maxVal = Math.max(minVal, Math.min(500000, Number(maxSizeInput) || 100000));
    setAccount((prev) => ({
      ...prev,
      minOrderSize: minVal,
      maxOrderSize: maxVal,
    }));
    if (hasActiveBearerSession()) {
      void patchAccountSettingsApi({
        minOrderSize: minVal,
        maxOrderSize: maxVal,
      });
    }
    setMinSizeInput(String(minVal));
    setMaxSizeInput(String(maxVal));
    setShowSellSetModal(false);
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTransferFeedback(null);
    const amt = Number(transferAmountStr) || 0;
    const trfValidation = validateTransferRequest({
      targetAgentId: transferAgentId,
      amount: amt,
      balance: account.balance,
    });
    if (!trfValidation.ok) {
      setTransferFeedback({ type: 'err', text: trfValidation.error });
      return;
    }

    const cleanTarget = transferAgentId.trim();
    if (hasActiveBearerSession()) {
      void createOrderApi({
        type: 'transfer',
        channel: 'Agent Transfer',
        amount: amt,
        status: 'Completed',
        targetAgentId: cleanTarget,
      }).then((res) => {
        if (!res.ok) {
          setTransferFeedback({
            type: 'err',
            text: res.error || 'Transfer failed.',
          });
          return;
        }
        setOrders((prev) => [res.order, ...prev]);
        setAccount(res.account);
        setTransferAmountStr('');
        setTransferAgentId('');
        setTransferFeedback({
          type: 'ok',
          text: `${amt.toFixed(2)} IToken transferred to Agent ID ${cleanTarget}.`,
        });
      });
      return;
    }

    const now = formatNowDateTime();
    const txOrder: MaxPayOrder = {
      id: `TRF-${Date.now().toString().slice(-6)}`,
      type: 'transfer',
      channel: 'Agent Transfer',
      amount: amt,
      rewardPct: 0,
      bonusEarned: 0,
      status: 'Completed',
      dateTime: now,
      targetAgentId: cleanTarget,
    };
    setOrders((prev) => [txOrder, ...prev]);
    setAccount((prev) => applyOrderToAccount(prev, txOrder));
    setTransferAmountStr('');
    setTransferAgentId('');
    setTransferFeedback({
      type: 'ok',
      text: `${amt.toFixed(2)} IToken transferred to Agent ID ${txOrder.targetAgentId}.`,
    });
  };

  const handleSendCsrMessage = (text: string) => {
    const nowTime = formatNowDateTime().slice(11, 16);
    const userMsg: CsrMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text,
      time: nowTime,
    };
    setCsrMessages((prev) => [...prev, userMsg]);

    setTimeout(() => {
      const replyMsg: CsrMessage = {
        id: `a-${Date.now()}`,
        sender: 'agent',
        text: `Thank you Agent ${account.agentId}. Our MaxPay 24×7 Desk received your message ("${text}") and verified your active session. For urgent order UTR review, also ping @MaxPay_Help_24x7.`,
        time: formatNowDateTime().slice(11, 16),
      };
      setCsrMessages((prev) => [...prev, replyMsg]);
    }, 450);
  };

  const handleLocalZeroAll = () => {
    setOrders([]);
    setActivityEvents([]);
    setTeamMembers([]);
    setAccount((prev) => ({
      ...prev,
      balance: 0,
      todayProfit: 0,
      totalProfit: 0,
      spentTotal: 0,
      bonusTotal: 0,
      dailyBuyProgress: 0,
      teamCount: 0,
      totalTeamCommission: 0,
      todayDirectBuy: 0,
      todayDirectUsdt: 0,
      yesterdayTeamCommission: 0,
      todayTeamCommission: 0,
    }));
  };

  const handleLocalSellOrder = (
    ord: MaxPayOrder & { phone?: string; userUpi?: string },
    opts?: { skipEvent?: boolean; soldOrderId?: string; soldAt?: string }
  ) => {
    if (ord.type !== 'buy' || ord.status !== 'Completed' || ord.soldOrderId) {
      return;
    }
    const now = opts?.soldAt || formatNowDateTime();
    const sellId = opts?.soldOrderId || `SELL-${Date.now().toString().slice(-6)}`;
    const sellOrder: MaxPayOrder = {
      id: sellId,
      type: 'sell',
      channel: `${ord.channel} Sell`,
      amount: ord.amount,
      rewardPct: 0,
      bonusEarned: 0,
      status: 'Completed',
      dateTime: now,
      updatedAt: now,
      upiId: ord.userUpi || account.upiId || 'Not Linked',
      bankRef: ord.bankRef,
      utr: ord.utr,
      note: `Admin quick sell from #${ord.id}`,
    };

    setOrders((prev) => [
      sellOrder,
      ...prev.map((o) =>
        o.id === ord.id
          ? { ...o, soldAt: now, soldOrderId: sellOrder.id, updatedAt: now }
          : o
      ),
    ]);
    setAccount((prev) => ({
      ...prev,
      balance: Math.max(0, Number((prev.balance - ord.amount).toFixed(2))),
    }));
    if (!opts?.skipEvent) {
      pushActivityEvent({
        kind: 'sell',
        badge: 'SELL ORDER',
        phone: ord.phone || account.phone || 'Unknown',
        agentId: account.agentId,
        userUpi: ord.userUpi || account.upiId || 'Not Linked',
        description: `Quick sell executed from Buy #${ord.id} (${sellOrder.channel}).`,
        accountInfo: sellOrder.upiId || sellOrder.channel,
        orderId: sellOrder.id,
        amount: sellOrder.amount,
        utr: ord.utr,
        proofDataUrl: ord.proofDataUrl,
      });
    }
  };

  if (!isLoggedIn && showStandaloneAdmin) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] text-[#0F172A] px-4 sm:px-6 lg:px-8 py-4">
        <div className="max-w-[1040px] mx-auto">
          <AdminView
            onBack={() => {
              refreshPublicConfig();
              setShowStandaloneAdmin(false);
            }}
            localAccount={account}
            localRegisteredAccounts={registeredAccounts}
            localOrders={orders}
            localUpis={linkedUpis}
            localTeamMembers={teamMembers}
            localEvents={activityEvents}
            onLocalUpdateAccount={(patch) =>
              setAccount((prev) => ({ ...prev, ...patch }))
            }
            onLocalUpdateOrderStatus={(orderId, status) =>
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === orderId
                    ? { ...o, status, updatedAt: formatNowDateTime() }
                    : o
                )
              )
            }
            onLocalToggleUpi={handleToggleUpi}
            onLocalRemoveUpi={handleRemoveUpi}
            onLocalSellOrder={handleLocalSellOrder}
            onLocalZeroAll={handleLocalZeroAll}
            onConfigChanged={refreshPublicConfig}
          />
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <>
        {blockBanner && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-70 max-w-sm w-[92%] bg-red-600 text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-lg text-center">
            {blockBanner}
          </div>
        )}
        <AuthScreen
          savedPhone={account.phone}
          savedPassword={account.password}
          registeredAccounts={registeredAccounts}
          onLoginSuccess={handleLoginSuccess}
          onRegisterSuccess={handleRegisterSuccess}
          onOpenAdmin={() => setShowStandaloneAdmin(true)}
        />
      </>
    );
  }

  const bottomTabs: { id: AppTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'buy', label: 'Buy', icon: <Ticket className="w-5 h-5" /> },
    { id: 'upi', label: 'UPI', icon: <CheckCircle2 className="w-5 h-5" /> },
    { id: 'team', label: 'Team', icon: <Upload className="w-5 h-5" /> },
    { id: 'mine', label: 'Mine', icon: <User className="w-5 h-5" /> },
  ];

  const filteredModalOrders = orders.filter((o) => {
    if (!historyModalFilter || historyModalFilter === 'all') return true;
    return o.type === historyModalFilter;
  });

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#0F172A] flex">
      {/* Desktop Left Navigation Sidebar (clean responsive workspace without desert-island collapse) */}
      <aside className="hidden md:flex md:w-60 lg:w-64 flex-col bg-white border-r border-slate-200 sticky top-0 h-screen p-5 justify-between shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-1">
            <MaxPayIcon size={36} />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-lg font-bold text-[#0F172A]">
                  {publicConfig?.settings?.siteName?.trim() || 'MaxPay'}
                </span>
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#E0F2FE] text-[#0284C7] rounded">
                  PRO
                </span>
              </div>
              <p className="text-[11px] font-mono text-slate-500">ID: {account.agentId}</p>
            </div>
          </div>

          <nav className="space-y-1">
            {bottomTabs.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#E8F2FF] text-[#0B74FF]'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => navigateTo('support')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                activeTab === 'support'
                  ? 'bg-[#E8F2FF] text-[#0B74FF]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Headphones className="w-5 h-5" />
              <span>Customer Service</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('admin')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                activeTab === 'admin'
                  ? 'bg-[#E8F2FF] text-[#0B74FF]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
              <span>Admin Panel</span>
            </button>
          </nav>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
          <p className="text-slate-500">
            {publicConfig?.settings?.tokenName?.trim() || 'IToken'} Balance
          </p>
          <p className="text-lg font-mono font-bold text-[#0B2241] tabular-nums">
            {account.balance.toFixed(2)}
          </p>
          <p className="text-[11px] text-[#16A34A] font-semibold">
            Base Reward {account.baseRewardPct.toFixed(1)}%
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-4 pb-24 md:pb-8">
        <div className="max-w-[960px] mx-auto">
          {blockBanner && (
            <div className="mb-3 bg-red-50 border border-red-200 text-[#DC2626] text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center justify-between gap-2">
              <span>{blockBanner}</span>
              <button
                type="button"
                onClick={() => setBlockBanner('')}
                className="p-0.5 hover:bg-red-100 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {activeTab === 'home' && (
            <HomeView
              account={account}
              orders={orders}
              publicConfig={publicConfig}
              onNavigate={navigateTo}
              onToggleAutoSell={() => {
                const next = !account.autoSelling;
                setAccount((prev) => ({ ...prev, autoSelling: next }));
                if (hasActiveBearerSession()) {
                  void patchAccountSettingsApi({ autoSelling: next });
                }
              }}
              onToggleSellFaster={() => {
                const next = !account.sellFasterEnabled;
                setAccount((prev) => ({
                  ...prev,
                  sellFasterEnabled: next,
                }));
                if (hasActiveBearerSession()) {
                  void patchAccountSettingsApi({ sellFasterEnabled: next });
                }
              }}
              onOpenSellSet={() => {
                setMinSizeInput(String(account.minOrderSize));
                setMaxSizeInput(String(account.maxOrderSize));
                setShowSellSetModal(true);
              }}
              onOpenHistoryFilter={(f) => setHistoryModalFilter(f)}
              onOpenGuide={(g) => setActiveGuide(g)}
              onOpenAllGuides={() => setShowAllGuidesModal(true)}
              onOpenNoticeModal={() => setShowNoticeModal(true)}
              onOpenSellModal={() => openSellModal()}
            />
          )}

          {activeTab === 'buy' && (
            <BuyView
              account={account}
              linkedUpis={linkedUpis}
              orders={orders}
              publicConfig={publicConfig}
              onCreateOrder={handleCreateOrder}
              onGoToUpi={() => navigateTo('upi')}
              onBuyStarted={(info) => {
                pushActivityEvent({
                  kind: 'buy_started',
                  phone: account.phone || 'Unknown',
                  agentId: account.agentId,
                  userUpi: account.upiId || 'Not Linked',
                  description: `Go pay clicked for ${info.amount} INR (${info.channel}).`,
                  accountInfo: `${info.bankName} · ${info.holderName} (${info.accountNumber})`,
                  orderId: info.orderNo,
                  amount: info.amount,
                });
              }}
            />
          )}

          {activeTab === 'upi' && (
            <UpiView
              linkedUpis={linkedUpis}
              onAddUpi={handleAddUpi}
              onToggleUpi={handleToggleUpi}
              onActivateAll={handleActivateAllUpis}
              onRemoveUpi={handleRemoveUpi}
              onGoToBuy={() => navigateTo('buy')}
              onOpenSellModal={(u) => openSellModal(u)}
            />
          )}

          {activeTab === 'team' && (
            <TeamView
              account={account}
              teamMembers={teamMembers}
            />
          )}

          {activeTab === 'mine' && (
            <MineView
              account={account}
              publicConfig={publicConfig}
              onOpenTransferModal={() => {
                setTransferFeedback(null);
                setShowTransferModal(true);
              }}
              onOpenProfitSummary={() => setShowProfitModal(true)}
              onOpenOrderSizeModal={() => {
                setMinSizeInput(String(account.minOrderSize));
                setMaxSizeInput(String(account.maxOrderSize));
                setShowSellSetModal(true);
              }}
              onOpenHistory={(f) => setHistoryModalFilter(f)}
              onOpenEvents={() => setShowEventsModal(true)}
              onOpenTutorial={() => setShowTutorialModal(true)}
              onOpenSupport={() => navigateTo('support')}
              onOpenAdmin={() => navigateTo('admin')}
              onResetZero={() => {
                if (hasActiveBearerSession()) {
                  void resetAccountApi().then((resetAcc) => {
                    if (!resetAcc) return;
                    setAccount(resetAcc);
                    setOrders([]);
                    setTeamMembers([]);
                  });
                  return;
                }
                setAccount((prev) => ({
                  ...INITIAL_ACCOUNT,
                  phone: prev.phone,
                  password: prev.password,
                  agentId: prev.agentId,
                  upiId: prev.upiId,
                  inviteCode: prev.inviteCode,
                  invitedBy: prev.invitedBy,
                }));
                setOrders([]);
                setTeamMembers([]);
              }}
              onLogout={() => {
                const wasRemote = hasActiveBearerSession();
                void logoutViaApi();
                clearBearerSession();
                if (wasRemote) {
                  setAccount(INITIAL_ACCOUNT);
                  setOrders([]);
                  setLinkedUpis([]);
                  setTeamMembers([]);
                }
                setIsLoggedIn(false);
              }}
            />
          )}

          {activeTab === 'support' && (
            <CustomerServiceView
              messages={csrMessages}
              publicConfig={publicConfig}
              onBack={() => setActiveTab(prevTab)}
              onSendMessage={handleSendCsrMessage}
            />
          )}

          {activeTab === 'admin' && (
            <AdminView
              onBack={() => {
                refreshPublicConfig();
                setActiveTab(prevTab);
              }}
              localAccount={account}
              localRegisteredAccounts={registeredAccounts}
              localOrders={orders}
              localUpis={linkedUpis}
              localTeamMembers={teamMembers}
              localEvents={activityEvents}
              onLocalUpdateAccount={(patch) =>
                setAccount((prev) => ({ ...prev, ...patch }))
              }
              onLocalUpdateOrderStatus={(orderId, status) =>
                setOrders((prev) =>
                  prev.map((o) =>
                    o.id === orderId
                      ? { ...o, status, updatedAt: formatNowDateTime() }
                      : o
                  )
                )
              }
              onLocalToggleUpi={handleToggleUpi}
              onLocalRemoveUpi={handleRemoveUpi}
              onLocalSellOrder={handleLocalSellOrder}
              onLocalZeroAll={handleLocalZeroAll}
              onConfigChanged={refreshPublicConfig}
            />
          )}
        </div>
      </main>

      {/* Floating Blue Headset Button matching Screenshots */}
      {activeTab !== 'support' && activeTab !== 'admin' && (
        <button
          type="button"
          onClick={() => navigateTo('support')}
          className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 w-13 h-13 rounded-full bg-[#0B74FF] hover:bg-[#0560DB] text-white shadow-lg flex items-center justify-center transition-transform active:scale-95"
          aria-label="Open Customer Service"
        >
          <Headphones className="w-6 h-6" />
        </button>
      )}

      {/* Mobile Bottom 5-Tab Bar matching Screenshots */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-16 px-1"
        aria-label="Bottom Navigation"
      >
        {bottomTabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors"
            >
              <span
                className={`px-3.5 py-1 rounded-full transition-colors ${
                  active ? 'bg-[#E5F0FF] text-[#0B74FF]' : 'text-slate-600'
                }`}
              >
                {item.icon}
              </span>
              <span className={active ? 'text-[#0B74FF] font-semibold' : 'text-slate-600'}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Modal: History (All / Buy / Sell / Transfer) */}
      {historyModalFilter && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[82vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {historyModalFilter === 'all'
                  ? 'Transaction History'
                  : historyModalFilter === 'buy'
                  ? 'Buy History'
                  : historyModalFilter === 'sell'
                  ? 'UPI Sell History'
                  : 'Transfer IToken History'}
              </h2>
              <button
                type="button"
                onClick={() => setHistoryModalFilter(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pt-3 flex gap-1.5 overflow-x-auto">
              {(['all', 'buy', 'sell', 'transfer'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setHistoryModalFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                    historyModalFilter === tab
                      ? 'bg-[#0B74FF] text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="p-5 overflow-y-auto divide-y divide-slate-100 flex-1">
              {filteredModalOrders.map((ord) => (
                <div key={ord.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {ord.channel} • {ord.status}
                    </p>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      {ord.targetAgentId ? `To ID ${ord.targetAgentId} • ` : `Reward ${ord.rewardPct}% • `}
                      {ord.dateTime}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-mono font-bold text-slate-900">
                      ₹ {ord.amount.toLocaleString('en-IN')}
                    </p>
                    <p
                      className={`text-xs font-semibold ${
                        ord.status === 'Completed' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {ord.status}
                    </p>
                  </div>
                </div>
              ))}
              {filteredModalOrders.length === 0 && (
                <p className="py-10 text-center text-xs text-slate-500">
                  No records in this category yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Sell IToken via Linked UPI */}
      {showSellModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Sell IToken to Linked UPI
              </h2>
              <button
                type="button"
                onClick={() => setShowSellModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between text-xs bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
              <span className="text-slate-500">Available IToken</span>
              <span className="font-mono font-bold text-slate-900">
                {account.balance.toFixed(2)} IToken
              </span>
            </div>

            {linkedUpis.filter((u) => u.channelType === 'sell' && u.active).length ===
            0 ? (
              <div className="py-4 text-center space-y-3">
                <p className="text-xs text-slate-600">
                  No active Sell UPI ID linked yet. Link a KYC partner UPI (Paytm
                  Business, Phonepe, Mobikwik, etc.) first.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowSellModal(false);
                    navigateTo('upi');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#0B74FF] text-white text-xs font-semibold"
                >
                  Go to Link New UPI
                </button>
              </div>
            ) : (
              <form onSubmit={handleSellSubmit} className="space-y-3.5">
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-1.5">
                    Select Receiving Sell UPI
                  </p>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {linkedUpis
                      .filter((u) => u.channelType === 'sell' && u.active)
                      .map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => setSelectedSellUpiId(u.id)}
                          className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                            (selectedSellUpiId ||
                              linkedUpis.find(
                                (item) =>
                                  item.channelType === 'sell' && item.active
                              )?.id) === u.id
                              ? 'border-[#0B74FF] bg-blue-50/70'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-mono font-bold text-slate-900 truncate">
                              {u.upiId}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {u.label}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-[#16A34A] shrink-0">
                            Active
                          </span>
                        </button>
                      ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sell-amt"
                    className="block text-xs font-semibold text-slate-600 mb-1"
                  >
                    Sell Amount (₹ / IToken)
                  </label>
                  <input
                    id="sell-amt"
                    type="number"
                    value={sellAmountStr}
                    onChange={(e) => {
                      setSellAmountStr(e.target.value);
                      setSellFeedback(null);
                    }}
                    placeholder={`Min ₹${account.minOrderSize} – Max ₹${account.maxOrderSize}`}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                </div>

                {sellFeedback && (
                  <p
                    className={`text-xs font-medium px-3 py-2 rounded-xl ${
                      sellFeedback.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {sellFeedback.text}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full py-3 text-sm font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] rounded-xl transition-colors"
                >
                  Confirm Sell Order
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Transfer IToken */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Transfer IToken</h2>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Available Balance:{' '}
              <span className="font-mono font-bold text-slate-900">
                {account.balance.toFixed(2)} IToken
              </span>
            </p>
            <form onSubmit={handleTransferSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="trf-id" className="block text-xs font-semibold text-slate-600 mb-1">
                  Recipient Agent ID
                </label>
                <input
                  id="trf-id"
                  type="text"
                  value={transferAgentId}
                  onChange={(e) => setTransferAgentId(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 9-digit Agent ID"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              <div>
                <label htmlFor="trf-amt" className="block text-xs font-semibold text-slate-600 mb-1">
                  IToken Amount
                </label>
                <input
                  id="trf-amt"
                  type="number"
                  value={transferAmountStr}
                  onChange={(e) => setTransferAmountStr(e.target.value)}
                  placeholder="Enter amount"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>
              {transferFeedback && (
                <p
                  className={`text-xs font-medium px-3 py-2 rounded-xl ${
                    transferFeedback.type === 'ok'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-red-50 text-red-600'
                  }`}
                >
                  {transferFeedback.text}
                </p>
              )}
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-3 text-sm font-semibold text-white bg-[#0B74FF] rounded-xl"
              >
                <Send className="w-4 h-4" />
                <span>Confirm Transfer</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Set Order Size (Sell Set) */}
      {showSellSetModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Set Order Size</h2>
              <button
                type="button"
                onClick={() => setShowSellSetModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveOrderSize} className="space-y-3.5">
              <div>
                <label htmlFor="min-ord" className="block text-xs font-semibold text-slate-600 mb-1">
                  Minimum Order Size (₹)
                </label>
                <input
                  id="min-ord"
                  type="number"
                  value={minSizeInput}
                  onChange={(e) => setMinSizeInput(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label htmlFor="max-ord" className="block text-xs font-semibold text-slate-600 mb-1">
                  Maximum Order Size (₹)
                </label>
                <input
                  id="max-ord"
                  type="number"
                  value={maxSizeInput}
                  onChange={(e) => setMaxSizeInput(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B74FF] rounded-xl"
              >
                Save Order Range
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Today Profit Summary */}
      {showProfitModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Today Profit Summary</h2>
              <button
                type="button"
                onClick={() => setShowProfitModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Today Direct Profit</span>
                <span className="font-mono font-bold text-[#16A34A]">
                  +{account.todayProfit.toFixed(2)} IToken
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Base Reward Rate</span>
                <span className="font-mono font-semibold text-[#0B74FF]">
                  {account.baseRewardPct.toFixed(1)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Today Team Commission</span>
                <span className="font-mono font-semibold text-[#EA580C]">
                  {account.todayTeamCommission.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 font-bold">
                <span>Lifetime Profit</span>
                <span className="font-mono text-slate-900">{account.totalProfit.toFixed(2)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowProfitModal(false)}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Modal: Single Guide / All Guides */}
      {activeGuide && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-[#0284C7]">{activeGuide.category}</span>
                <h2 className="text-base font-bold text-slate-900">{activeGuide.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveGuide(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs font-mono text-slate-400">{activeGuide.dateTime}</p>
            <div className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
              {activeGuide.body.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActiveGuide(null)}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {showAllGuidesModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 shadow-xl max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">All Updates &amp; Guides</h2>
              <button
                type="button"
                onClick={() => setShowAllGuidesModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {UPDATES_AND_GUIDES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setShowAllGuidesModal(false);
                    setActiveGuide(g);
                  }}
                  className="w-full py-3 text-left flex items-center justify-between gap-2 hover:bg-slate-50 rounded-lg px-1"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{g.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{g.summary}</p>
                  </div>
                  <span className="text-xs font-semibold text-[#0284C7] shrink-0">
                    {g.category}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Notice / Event Center / Tutorial */}
      {(showNoticeModal || showEventsModal || showTutorialModal) && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gift className="w-5 h-5 text-[#EA580C]" />
                <h2 className="text-base font-bold text-slate-900">
                  {showEventsModal
                    ? 'MaxPay Event Center'
                    : showTutorialModal
                    ? 'MaxPay Agent Tutorial'
                    : 'Auto Sell & Reward Notice'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNoticeModal(false);
                  setShowEventsModal(false);
                  setShowTutorialModal(false);
                }}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {showTutorialModal ? (
              <ol className="space-y-2 text-xs text-slate-600 list-decimal list-inside leading-relaxed">
                <li>Go to UPI tab and link your verified Buy &amp; Sell UPI IDs.</li>
                <li>Tap &quot;Buy Now&quot; on Home or open the Buy tab to place ₹500–₹5,000 orders.</li>
                <li>Earn 3.5% Base Reward on every completed Buy order plus +210 Bonus at ₹5,000.</li>
                <li>Enable Auto Selling or Sell Faster to settle IToken back to your UPI within 12 hours.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                  <p className="font-bold text-amber-900">₹5,000 Buy → +210 Bonus IToken</p>
                  <p className="text-amber-800 mt-1">
                    Complete ₹5,000 cumulative daily buy volume to automatically unlock +210 Bonus IToken on top of your 3.5% Base Reward.
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
                  <p className="font-bold text-blue-900">Auto Sell 12-Hour Rule</p>
                  <p className="text-blue-800 mt-1">
                    When Auto Selling is ON, your available IToken orders automatically match and settle within 12 hours to your active Sell UPI ID.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowNoticeModal(false);
                setShowEventsModal(false);
                setShowTutorialModal(false);
              }}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
