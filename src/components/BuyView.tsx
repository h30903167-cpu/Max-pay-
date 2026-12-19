import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Gift,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import { RECEIVING_BANK_ACCOUNTS } from '../data/maxpayData';
import {
  LinkedUpi,
  MaxPayAccount,
  MaxPayOrder,
  PublicSiteConfig,
  ReceivingBankAccount,
} from '../types/maxpay';
import { BuyDetailsView } from './BuyDetailsView';

interface BuyViewProps {
  account: MaxPayAccount;
  linkedUpis: LinkedUpi[];
  orders: MaxPayOrder[];
  publicConfig?: PublicSiteConfig | null;
  onCreateOrder: (payload: {
    type: 'buy' | 'sell';
    channel: string;
    amount: number;
    status: 'Completed' | 'Cancelled';
    upiId?: string;
    utr?: string;
    bankRef?: string;
    proofDataUrl?: string;
  }) => void;
  onGoToUpi: () => void;
  onBuyStarted?: (payload: {
    orderNo: string;
    channel: string;
    amount: number;
    bankName: string;
    holderName: string;
    accountNumber: string;
  }) => void;
}

interface TokenLot {
  id: string;
  orderNo: string;
  price: number;
  bonus: number;
  rewardPct: number;
  totalIToken: number;
  bankAccount: ReceivingBankAccount;
  tagText?: string;
  isPublished?: boolean;
}

const TOKEN_SLABS: { price: number; bonus: number }[] = [
  { price: 500, bonus: 17.5 },
  { price: 600, bonus: 21 },
  { price: 800, bonus: 28 },
  { price: 1000, bonus: 35 },
  { price: 1200, bonus: 42 },
  { price: 1500, bonus: 52.5 },
  { price: 1600, bonus: 56 },
  { price: 2000, bonus: 70 },
  { price: 2500, bonus: 87.5 },
  { price: 3000, bonus: 105 },
  { price: 5000, bonus: 175 },
];

type RangeFilter = 'all' | '0-999' | '1000-1999' | '2000-4999' | '5000+';
type ChannelTab = 'UPI Plus' | 'UPI' | 'USDT';

const HIGH_VALUE_ACCOUNTS = RECEIVING_BANK_ACCOUNTS.filter((b) => b.tier === 'high');
const STANDARD_ACCOUNTS = RECEIVING_BANK_ACCOUNTS.filter((b) => b.tier === 'standard');

function generateOrderNumber(baseOrderNo?: string, offset = 0): string {
  const clean = (baseOrderNo || '').replace(/\D/g, '');
  if (clean.length >= 6) {
    try {
      return (BigInt(clean) + BigInt(offset)).toString();
    } catch {
      // Fallback below
    }
  }
  let suffix = '';
  for (let i = 0; i < 10; i++) {
    suffix += Math.floor(Math.random() * 10);
  }
  return `628516${suffix}`;
}

function pickAccountForAmount(
  price: number,
  highPool: ReceivingBankAccount[],
  standardPool: ReceivingBankAccount[]
): ReceivingBankAccount {
  const preferred = price >= 1000 ? highPool : standardPool;
  const fallback = highPool.length > 0 ? highPool : standardPool.length > 0 ? standardPool : RECEIVING_BANK_ACCOUNTS;
  const pool = preferred.length > 0 ? preferred : fallback;
  return pool[Math.floor(Math.random() * pool.length)];
}

function buildShuffledLots(options: {
  highPool: ReceivingBankAccount[];
  standardPool: ReceivingBankAccount[];
  rewardPct: number;
  startingOrderNo?: string;
  extraLiveBuyOrders?: number;
  orderCounter?: number;
}): TokenLot[] {
  const {
    highPool,
    standardPool,
    rewardPct,
    startingOrderNo,
    extraLiveBuyOrders = 0,
    orderCounter = 0,
  } = options;
  const copy = [...TOKEN_SLABS];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  const boostCount = Math.max(0, Math.min(50, Math.floor(extraLiveBuyOrders)));
  for (let k = 0; k < boostCount; k++) {
    copy.push(TOKEN_SLABS[Math.floor(Math.random() * TOKEN_SLABS.length)]);
  }

  return copy.map((slab, idx) => {
    const bonus = Number(((slab.price * rewardPct) / 100).toFixed(2));
    return {
      id: `${slab.price}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      orderNo: generateOrderNumber(startingOrderNo, orderCounter + idx),
      price: slab.price,
      bonus,
      rewardPct,
      totalIToken: Number((slab.price + bonus).toFixed(2)),
      bankAccount: pickAccountForAmount(slab.price, highPool, standardPool),
    };
  });
}

function formatBonus(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

export function BuyView({
  account,
  linkedUpis,
  publicConfig,
  onCreateOrder,
  onBuyStarted,
}: BuyViewProps) {
  const settings = publicConfig?.settings;
  const tokenName = settings?.tokenName?.trim() || 'IToken';
  const dailyTarget = Math.max(100, Number(settings?.dailyTarget) || 5000);
  const dailyBonus = Math.max(0, Number(settings?.dailyBonus) || 210);
  const activeRewardPct =
    Number(settings?.defaultRewardPct) > 0
      ? Number(settings?.defaultRewardPct)
      : 3.5;
  const startingOrderNo = settings?.startingOrderNo?.trim() || '';
  const extraLiveBuyOrders = Math.max(
    0,
    Math.min(50, Math.floor(Number(settings?.extraLiveBuyOrders) || 0))
  );

  const { activeBanks, highValueBanks, standardBanks } = useMemo(() => {
    const blockedSet = new Set(
      (publicConfig?.blockedTargets || []).map((b) =>
        b.target.trim().toLowerCase()
      )
    );
    const source: ReceivingBankAccount[] =
      publicConfig?.banks && publicConfig.banks.length > 0
        ? publicConfig.banks.filter(
            (b) =>
              !b.blocked &&
              !blockedSet.has(b.accountNumber.trim().toLowerCase())
          )
        : RECEIVING_BANK_ACCOUNTS.filter(
            (b) => !blockedSet.has(b.accountNumber.trim().toLowerCase())
          );

    const safeAll = source.length > 0 ? source : RECEIVING_BANK_ACCOUNTS;
    const high = safeAll.filter((b) => b.tier === 'high');
    const std = safeAll.filter((b) => b.tier === 'standard');
    return {
      activeBanks: safeAll,
      highValueBanks: high.length > 0 ? high : safeAll,
      standardBanks: std.length > 0 ? std : safeAll,
    };
  }, [publicConfig?.banks, publicConfig?.blockedTargets]);

  const [channelTab, setChannelTab] = useState<ChannelTab>('UPI');
  const [showFilters, setShowFilters] = useState(true);
  const [minInput, setMinInput] = useState(String(account.minOrderSize || 100));
  const [maxInput, setMaxInput] = useState(String(account.maxOrderSize || 100000));
  const [appliedMin, setAppliedMin] = useState(account.minOrderSize || 100);
  const [appliedMax, setAppliedMax] = useState(account.maxOrderSize || 100000);
  const [rangeFilter, setRangeFilter] = useState<RangeFilter>('all');

  const [orderOffset, setOrderOffset] = useState(0);
  const [lots, setLots] = useState<TokenLot[]>(() =>
    buildShuffledLots({
      highPool: highValueBanks,
      standardPool: standardBanks,
      rewardPct: activeRewardPct,
      startingOrderNo,
      extraLiveBuyOrders,
      orderCounter: 0,
    })
  );
  const [isLive, setIsLive] = useState(true);
  const [selectedLot, setSelectedLot] = useState<TokenLot | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const rebuildLots = (nextOffset: number) => {
    setLots(
      buildShuffledLots({
        highPool: highValueBanks,
        standardPool: standardBanks,
        rewardPct: activeRewardPct,
        startingOrderNo,
        extraLiveBuyOrders,
        orderCounter: nextOffset,
      })
    );
  };

  // Refresh lots whenever admin updates banks/settings
  useEffect(() => {
    if (selectedLot) return;
    rebuildLots(orderOffset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    highValueBanks,
    standardBanks,
    activeRewardPct,
    startingOrderNo,
    extraLiveBuyOrders,
  ]);

  // Auto-shuffle token list every 2 seconds when not inside payment screen
  useEffect(() => {
    if (!isLive || selectedLot) return;
    const timer = setInterval(() => {
      setOrderOffset((prev) => {
        const next = prev + 1;
        rebuildLots(next);
        return next;
      });
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isLive,
    selectedLot,
    highValueBanks,
    standardBanks,
    activeRewardPct,
    startingOrderNo,
    extraLiveBuyOrders,
  ]);

  const publishedBuyLots = useMemo<TokenLot[]>(() => {
    const items = (publicConfig?.websites || []).filter(
      (w) =>
        w.active &&
        w.category === 'Buy Order' &&
        Number(w.orderPrice) > 0 &&
        (!w.channel || w.channel === channelTab)
    );
    return items.map((w, idx) => {
      const price = Math.max(1, Number(w.orderPrice));
      const pct = Number(w.rewardPct) > 0 ? Number(w.rewardPct) : activeRewardPct;
      const bonus = Number(((price * pct) / 100).toFixed(2));
      return {
        id: `pub-${w.id}`,
        orderNo: generateOrderNumber(startingOrderNo, 900 + idx),
        price,
        bonus,
        rewardPct: pct,
        totalIToken: Number((price + bonus).toFixed(2)),
        bankAccount: pickAccountForAmount(price, highValueBanks, standardBanks),
        tagText: w.tagText || w.name,
        isPublished: true,
      };
    });
  }, [
    publicConfig?.websites,
    channelTab,
    activeRewardPct,
    startingOrderNo,
    highValueBanks,
    standardBanks,
  ]);

  const filteredLots = useMemo(() => {
    const combined = [...publishedBuyLots, ...lots];
    return combined.filter((lot) => {
      if (lot.price < appliedMin || lot.price > appliedMax) return false;
      if (rangeFilter === '0-999') return lot.price <= 999;
      if (rangeFilter === '1000-1999') return lot.price >= 1000 && lot.price <= 1999;
      if (rangeFilter === '2000-4999') return lot.price >= 2000 && lot.price <= 4999;
      if (rangeFilter === '5000+') return lot.price >= 5000;
      return true;
    });
  }, [publishedBuyLots, lots, appliedMin, appliedMax, rangeFilter]);

  const eligibleBanksForSelected = useMemo(() => {
    if (!selectedLot) return [];
    const pool = selectedLot.price >= 1000 ? highValueBanks : standardBanks;
    return pool.length > 0 ? pool : activeBanks;
  }, [selectedLot, highValueBanks, standardBanks, activeBanks]);

  const milestonePct = Math.min(100, (account.dailyBuyProgress / dailyTarget) * 100);

  const handleApplySearch = () => {
    setAppliedMin(Math.max(0, Number(minInput) || 0));
    setAppliedMax(Math.max(100, Number(maxInput) || 100000));
  };

  return (
    <div className="space-y-3.5">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-1">
        <div className="w-20" />
        <h1 className="text-lg font-bold text-slate-900">Buy</h1>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsLive((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors ${
              isLive
                ? 'bg-[#E7F8EE] text-[#16A34A]'
                : 'bg-slate-200 text-slate-600'
            }`}
            title="Toggle 2s Live Refresh"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isLive ? 'bg-[#16A34A] animate-pulse' : 'bg-slate-500'
              }`}
            />
            <span>{isLive ? 'LIVE' : 'PAUSED'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = orderOffset + 1;
              setOrderOffset(next);
              rebuildLots(next);
            }}
            className="p-1.5 rounded-lg text-slate-700 hover:bg-white transition-colors"
            aria-label="Refresh orders"
          >
            <RotateCw className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 3-Tab Channel Switcher: UPI Plus | UPI | USDT */}
      <div className="grid grid-cols-3 p-1 bg-white border border-slate-200 rounded-2xl shadow-2xs">
        {(['UPI Plus', 'UPI', 'USDT'] as const).map((tab) => {
          const active = channelTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setChannelTab(tab)}
              className={`py-2.5 text-sm font-semibold rounded-xl transition-colors ${
                active
                  ? 'bg-[#0B74FF] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* Filter Row */}
      <div className="space-y-3 px-0.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="p-1 text-[#A855F7] hover:bg-white rounded-lg shrink-0"
            aria-label="Toggle filter inputs"
          >
            {showFilters ? (
              <ChevronUp className="w-5 h-5" />
            ) : (
              <ChevronDown className="w-5 h-5" />
            )}
          </button>

          {showFilters && (
            <>
              <span className="text-xs font-medium text-slate-500">Min</span>
              <input
                type="number"
                value={minInput}
                onChange={(e) => setMinInput(e.target.value)}
                className="w-24 sm:w-28 px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <span className="text-xs font-medium text-slate-500">Max</span>
              <input
                type="number"
                value={maxInput}
                onChange={(e) => setMaxInput(e.target.value)}
                className="flex-1 min-w-[88px] px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
              />
              <button
                type="button"
                onClick={handleApplySearch}
                className="p-2 text-[#EA580C] hover:bg-orange-50 rounded-xl shrink-0"
                aria-label="Search amount range"
              >
                <Search className="w-5 h-5" />
              </button>
            </>
          )}
        </div>

        {/* Quick Range Links */}
        <div className="flex items-center gap-2.5 overflow-x-auto pb-0.5 text-xs">
          {(
            [
              { id: 'all', label: 'All' },
              { id: '0-999', label: '0~999' },
              { id: '1000-1999', label: '1000~1999' },
              { id: '2000-4999', label: '2000~4999' },
              { id: '5000+', label: '5000+' },
            ] as const
          ).map((item, idx) => (
            <React.Fragment key={item.id}>
              {idx > 0 && <span className="text-slate-300">|</span>}
              <button
                type="button"
                onClick={() => setRangeFilter(item.id)}
                className={`whitespace-nowrap shrink-0 font-semibold transition-colors ${
                  rangeFilter === item.id
                    ? 'text-[#0B74FF]'
                    : 'text-slate-700 hover:text-[#0B74FF]'
                }`}
              >
                {item.label}
              </button>
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Amber Milestone Banner */}
      <div className="rounded-2xl border border-[#FDE68A] bg-gradient-to-r from-[#FFFBEB] to-[#FEF3C7]/70 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900">
            <Gift className="w-4 h-4 text-[#EA580C] shrink-0" />
            <span>
              Buy ₹{dailyTarget.toLocaleString('en-IN')} → +{dailyBonus} Bonus {tokenName}
            </span>
          </div>
          <span className="text-xs font-mono font-bold text-[#EA580C] tabular-nums">
            ₹{account.dailyBuyProgress.toLocaleString('en-IN')} / ₹{dailyTarget.toLocaleString('en-IN')}
          </span>
        </div>
        <div className="h-1.5 bg-amber-200/60 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#EA580C] rounded-full transition-all"
            style={{ width: `${Math.max(2, milestonePct)}%` }}
          />
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-medium border flex items-center justify-between gap-2 ${
            toast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-red-50 border-red-200 text-red-600'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Order Cards Feed */}
      <div className="space-y-3">
        {filteredLots.map((lot) => (
          <div
            key={lot.id}
            className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-mono text-slate-700 tracking-tight">
                No:{lot.orderNo}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-600">
                Reward {lot.rewardPct}%
              </span>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="flex items-end gap-2 sm:gap-3 flex-wrap">
                <div>
                  <p className="text-[11px] font-medium text-[#DC2626]">Price</p>
                  <p className="text-base sm:text-lg font-mono font-bold text-[#DC2626] tabular-nums mt-0.5">
                    ₹ {lot.price}
                  </p>
                </div>

                <span className="text-slate-500 font-semibold pb-0.5">+</span>

                <div>
                  <p className="text-[11px] font-medium text-slate-500">Bonus</p>
                  <p className="text-base sm:text-lg font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatBonus(lot.bonus)}
                  </p>
                </div>

                <span className="text-slate-500 font-semibold pb-0.5">=</span>

                <div>
                  <p className="text-[11px] font-medium text-[#0B74FF]">{tokenName}</p>
                  <p className="text-base sm:text-lg font-mono font-bold text-[#0B74FF] tabular-nums mt-0.5">
                    {lot.totalIToken.toFixed(2)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelectedLot(lot);
                  onBuyStarted?.({
                    orderNo: lot.orderNo,
                    channel: channelTab,
                    amount: lot.price,
                    bankName: lot.bankAccount.bankName,
                    holderName: lot.bankAccount.holderName,
                    accountNumber: lot.bankAccount.accountNumber,
                  });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-sm font-semibold transition-colors shrink-0 shadow-xs"
              >
                Buy
              </button>
            </div>
          </div>
        ))}

        {filteredLots.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-600">
              No live orders match this price filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setRangeFilter('all');
                setAppliedMin(100);
                setAppliedMax(100000);
                setMinInput('100');
                setMaxInput('100000');
              }}
              className="text-xs font-semibold text-[#0B74FF] hover:underline"
            >
              Reset Filter
            </button>
          </div>
        )}
      </div>

      {/* Exact Buy Itoken details Page (No QR Scanner) */}
      {selectedLot && (
        <BuyDetailsView
          orderNo={selectedLot.orderNo}
          price={selectedLot.price}
          bonus={selectedLot.bonus}
          totalIToken={selectedLot.totalIToken}
          channelTab={channelTab}
          eligibleBanks={eligibleBanksForSelected}
          initialBank={selectedLot.bankAccount}
          linkedUpis={linkedUpis}
          onBack={() => setSelectedLot(null)}
          onConfirmPaid={(bank, utr, proofDataUrl) => {
            onCreateOrder({
              type: 'buy',
              channel: channelTab,
              amount: selectedLot.price,
              status: 'Completed',
              upiId: `${bank.bankName} · ${bank.accountNumber} · UTR ${utr}`,
              utr,
              bankRef: `${bank.bankName} · ${bank.holderName} (${bank.accountNumber})`,
              proofDataUrl,
            });
            setToast({
              type: 'ok',
              text: `Order No:${selectedLot.orderNo} (₹${selectedLot.price}) Completed via ${bank.bankName}! +${selectedLot.totalIToken.toFixed(
                2
              )} ${tokenName} credited.`,
            });
            setSelectedLot(null);
          }}
          onCancelOrder={(bank) => {
            onCreateOrder({
              type: 'buy',
              channel: channelTab,
              amount: selectedLot.price,
              status: 'Cancelled',
              upiId: `${bank.bankName} · ${bank.accountNumber}`,
            });
            setToast({
              type: 'err',
              text: `Order No:${selectedLot.orderNo} (₹${selectedLot.price}) Cancelled.`,
            });
            setSelectedLot(null);
          }}
        />
      )}
    </div>
  );
}
