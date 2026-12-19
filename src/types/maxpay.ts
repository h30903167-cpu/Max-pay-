export type AppTab = 'home' | 'buy' | 'upi' | 'team' | 'mine' | 'support' | 'admin';

export type OrderType = 'buy' | 'sell' | 'transfer';
export type OrderStatus = 'Completed' | 'Pending' | 'Cancelled';

export interface MaxPayOrder {
  id: string;
  type: OrderType;
  channel: string; // e.g., 'UPI', 'USDT', 'Agent Transfer'
  amount: number;
  rewardPct: number;
  bonusEarned: number;
  status: OrderStatus;
  dateTime: string; // e.g. '2026-12-12 09:52:25'
  updatedAt?: string;
  upiId?: string;
  bankRef?: string;
  utr?: string;
  proofDataUrl?: string;
  soldAt?: string;
  soldOrderId?: string;
  targetAgentId?: string;
  note?: string;
}

export interface LinkedUpi {
  id: string;
  upiId: string;
  channelType: 'buy' | 'sell';
  label: string;
  partnerId?: string;
  active: boolean;
  addedAt: string;
}

export interface KycPartner {
  id: string;
  name: string;
  shortGlyph: string;
  iconBg: string;
  iconText: string;
  badgeText: string;
  fastestStars?: number;
  description?: string;
  defaultHandle: string;
}

export interface GuideArticle {
  id: string;
  title: string;
  dateTime: string;
  category: 'Guide' | 'Compliance' | 'Commission' | 'Announcement' | 'Platform';
  summary: string;
  body: string[];
}

export interface TeamMember {
  id: string;
  agentId: string;
  phoneMasked: string;
  phoneFull?: string;
  upiId?: string;
  joinedAt: string;
  lastLoginAt?: string;
  todayBuy: number;
  commissionEarned: number;
}

export interface CsrMessage {
  id: string;
  sender: 'user' | 'agent';
  text: string;
  time: string;
}

export interface MaxPayAccount {
  phone: string;
  password: string;
  agentId: string;
  upiId: string;
  inviteCode: string;
  invitedBy: string;
  balance: number;
  todayProfit: number;
  totalProfit: number;
  baseRewardPct: number;
  autoSelling: boolean;
  sellFasterEnabled: boolean;
  minOrderSize: number;
  maxOrderSize: number;
  spentTotal: number;
  bonusTotal: number;
  dailyBuyProgress: number;
  teamCount: number;
  totalTeamCommission: number;
  todayDirectBuy: number;
  todayDirectUsdt: number;
  yesterdayTeamCommission: number;
  todayTeamCommission: number;
}

export interface RegisteredAccount {
  phone: string;
  password: string;
  passwordHash?: string;
  agentId: string;
  upiId: string;
  inviteCode: string;
  invitedBy: string;
  registeredAt?: string;
  lastLoginAt?: string;
}

export interface ReceivingBankAccount {
  id: string;
  holderName: string;
  accountNumber: string;
  ifsc: string;
  bankName: string;
  tier: 'high' | 'standard'; // high = Fino/IndusInd/Kotak/NSDL (>= 1000), standard = < 1000
}

export interface AdminStatusInfo {
  hasEnvPassword: boolean;
  claimed: boolean;
  passwordOverridden?: boolean;
  authenticated: boolean;
  supabaseConnected: boolean;
  hasPasskey?: boolean;
  passkeyCount?: number;
}

export interface AdminPasskeyInfo {
  id: string;
  label: string;
  rpId?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export type AdminActivityKind =
  | 'register'
  | 'login'
  | 'buy_started'
  | 'buy'
  | 'sell'
  | 'failed';

export interface AdminActivityEvent {
  id: string;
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
  timestamp: string;
}

export interface AdminInviteRecord {
  id: string;
  referrerAgentId: string;
  referrerPhone?: string;
  referrerInviteCode?: string;
  agentId: string;
  phoneMasked: string;
  joinedUserPhone?: string;
  joinedUserUpi?: string;
  joinedAt: string;
  lastLoginAt?: string;
  todayBuy: number;
  commissionEarned: number;
}

export type WebsiteItemCategory =
  | 'Buy Order'
  | 'App Download Link'
  | 'Home Banner / Notice'
  | 'Update / Guide'
  | 'Support / Telegram Link'
  | 'Custom Website Card';

export interface AdminWebsiteRecord {
  id: string;
  name: string;
  url: string;
  category: string;
  partnerName?: string;
  walletTag?: string;
  channel?: 'UPI Plus' | 'UPI' | 'USDT';
  orderPrice?: number;
  rewardPct?: number;
  tagText?: string;
  active: boolean;
  addedAt: string;
}

export interface AdminSiteSettings {
  appLink: string;
  appButtonLabel: string;
  appVersion: string;
  startingOrderNo: string;
  extraLiveBuyOrders: number;
  tokenName: string;
  usdtRate: number;
  defaultRewardPct: number;
  dailyTarget: number;
  dailyBonus: number;
  siteName: string;
  siteTagline: string;
}

export interface AdminBlockedTarget {
  id: string;
  target: string;
  label: string;
  addedAt: string;
}

export interface AdminBankRecord {
  id: string;
  holderName: string;
  accountNumber: string;
  ifsc: string;
  bankName: string;
  tier: 'high' | 'standard';
  isCustom?: boolean;
  blocked?: boolean;
}

export interface PublicSiteConfig {
  settings: AdminSiteSettings;
  banks: AdminBankRecord[];
  blockedTargets: AdminBlockedTarget[];
  websites: AdminWebsiteRecord[];
}

export interface AdminAgentRecord {
  userId?: string;
  agentId: string;
  phone: string;
  upiId: string;
  inviteCode: string;
  invitedBy: string;
  balance: number;
  todayProfit: number;
  totalProfit: number;
  baseRewardPct: number;
  autoSelling: boolean;
  sellFasterEnabled: boolean;
  minOrderSize: number;
  maxOrderSize: number;
  spentTotal: number;
  bonusTotal: number;
  dailyBuyProgress: number;
  teamCount: number;
  totalBuyAmount?: number;
  totalBuyCount?: number;
  totalSellAmount?: number;
  lastLoginAt?: string;
  lastBuyAmount?: number;
  lastBuyAt?: string;
  blocked?: boolean;
  createdAt?: string;
}

export interface AdminOrderRecord extends MaxPayOrder {
  agentId: string;
  userId?: string;
  phone?: string;
  userUpi?: string;
}

export interface AdminUpiRecord extends LinkedUpi {
  agentId: string;
  userId?: string;
}

export interface AdminOverviewPayload {
  mode: 'supabase' | 'local';
  stats: {
    totalAgents: number;
    blockedUsers: number;
    totalBalance: number;
    totalBuy: number;
    totalSell: number;
    awaitingPay: number;
    failedCount: number;
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    completedVolume: number;
    totalUpis: number;
    activeUpis: number;
  };
  agents: AdminAgentRecord[];
  orders: AdminOrderRecord[];
  upis: AdminUpiRecord[];
  events: AdminActivityEvent[];
  invites: AdminInviteRecord[];
  websites: AdminWebsiteRecord[];
  banks: AdminBankRecord[];
  blockedTargets: AdminBlockedTarget[];
  siteSettings: AdminSiteSettings;
  passkeys: AdminPasskeyInfo[];
}
