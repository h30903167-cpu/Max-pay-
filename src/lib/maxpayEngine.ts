import type { MaxPayAccount, MaxPayOrder } from '../types/maxpay';

export function phoneToAuthEmail(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `agent.${digits}@maxpay.app`;
}

export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return phone;
  return `${digits.slice(0, 2)}****${digits.slice(-4)}`;
}

export async function hashPasswordLocal(password: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`maxpay_salt_v1:${password}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return password;
}

export function computeBuyOrderMetrics(
  amount: number,
  baseRewardPct: number,
  currentDailyBuyProgress: number,
  status: 'Completed' | 'Cancelled'
): {
  rewardBonus: number;
  milestoneBonus: number;
  totalBonus: number;
  nextDailyProgress: number;
} {
  if (status !== 'Completed') {
    return {
      rewardBonus: 0,
      milestoneBonus: 0,
      totalBonus: 0,
      nextDailyProgress: currentDailyBuyProgress,
    };
  }
  const rewardBonus = Number(((amount * baseRewardPct) / 100).toFixed(2));
  const milestoneBonus =
    currentDailyBuyProgress < 5000 && currentDailyBuyProgress + amount >= 5000
      ? 210
      : 0;
  const totalBonus = Number((rewardBonus + milestoneBonus).toFixed(2));
  return {
    rewardBonus,
    milestoneBonus,
    totalBonus,
    nextDailyProgress: Math.min(5000, currentDailyBuyProgress + amount),
  };
}

export function applyOrderToAccount(
  account: MaxPayAccount,
  order: Pick<MaxPayOrder, 'type' | 'channel' | 'amount' | 'bonusEarned' | 'status'>
): MaxPayAccount {
  if (order.status !== 'Completed') return account;

  if (order.type === 'buy') {
    return {
      ...account,
      balance: Number(
        (account.balance + order.amount + order.bonusEarned).toFixed(2)
      ),
      todayProfit: Number((account.todayProfit + order.bonusEarned).toFixed(2)),
      totalProfit: Number((account.totalProfit + order.bonusEarned).toFixed(2)),
      spentTotal: account.spentTotal + order.amount,
      bonusTotal: Number((account.bonusTotal + order.bonusEarned).toFixed(2)),
      dailyBuyProgress: Math.min(5000, account.dailyBuyProgress + order.amount),
      todayDirectBuy: Number((account.todayDirectBuy + order.amount).toFixed(2)),
      todayDirectUsdt:
        order.channel === 'USDT'
          ? Number(
              (account.todayDirectUsdt + order.amount / 108.2).toFixed(2)
            )
          : account.todayDirectUsdt,
    };
  }

  return {
    ...account,
    balance: Math.max(0, Number((account.balance - order.amount).toFixed(2))),
  };
}

export function validateSellOrderRequest(params: {
  amount: number;
  balance: number;
  minOrderSize: number;
  maxOrderSize: number;
  hasActiveSellUpi: boolean;
}): { ok: true } | { ok: false; error: string } {
  if (!params.hasActiveSellUpi) {
    return { ok: false, error: 'Please link & activate a Sell UPI ID first.' };
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return { ok: false, error: 'Enter a valid IToken sell amount.' };
  }
  if (
    params.amount < params.minOrderSize ||
    params.amount > params.maxOrderSize
  ) {
    return {
      ok: false,
      error: `Sell amount must be between ₹${params.minOrderSize} and ₹${params.maxOrderSize} (Sell Set range).`,
    };
  }
  if (params.amount > params.balance) {
    return {
      ok: false,
      error: `Insufficient IToken balance (${params.balance.toFixed(2)} available).`,
    };
  }
  return { ok: true };
}

export function validateTransferRequest(params: {
  targetAgentId: string;
  amount: number;
  balance: number;
}): { ok: true } | { ok: false; error: string } {
  if (params.targetAgentId.trim().length < 6) {
    return { ok: false, error: 'Enter a valid recipient Agent ID.' };
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return { ok: false, error: 'Enter a valid IToken amount.' };
  }
  if (params.amount > params.balance) {
    return {
      ok: false,
      error: `Insufficient IToken balance (${params.balance.toFixed(2)} available).`,
    };
  }
  return { ok: true };
}
