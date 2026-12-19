import React, { useState } from 'react';
import {
  BadgeCheck,
  ChevronRight,
  Download,
  ExternalLink,
  Gift,
  Headphones,
  History,
  ListChecks,
  LogOut,
  Pencil,
  Play,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Ticket,
  Wallet,
  X,
} from 'lucide-react';
import { MaxPayAccount, PublicSiteConfig } from '../types/maxpay';
import { AgentAvatarSvg, IndiaFlagCircle } from './MaxPayLogo';

interface MineViewProps {
  account: MaxPayAccount;
  publicConfig?: PublicSiteConfig | null;
  onOpenTransferModal: () => void;
  onOpenProfitSummary: () => void;
  onOpenOrderSizeModal: () => void;
  onOpenHistory: (filter: 'all' | 'buy' | 'sell' | 'transfer') => void;
  onOpenEvents: () => void;
  onOpenTutorial: () => void;
  onOpenSupport: () => void;
  onOpenAdmin: () => void;
  onResetZero: () => void;
  onLogout: () => void;
}

function isSafeHttpUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function MineView({
  account,
  publicConfig,
  onOpenTransferModal,
  onOpenProfitSummary,
  onOpenOrderSizeModal,
  onOpenHistory,
  onOpenEvents,
  onOpenTutorial,
  onOpenSupport,
  onOpenAdmin,
  onResetZero,
  onLogout,
}: MineViewProps) {
  const [showBuildModal, setShowBuildModal] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const settings = publicConfig?.settings;
  const siteName = settings?.siteName?.trim() || 'MaxPay';
  const tokenName = settings?.tokenName?.trim() || 'IToken';
  const appVersion = settings?.appVersion?.trim() || '3.0.0';
  const appLink = isSafeHttpUrl(settings?.appLink) ? settings!.appLink.trim() : '';
  const appButtonLabel =
    settings?.appButtonLabel?.trim() || 'Download Official App';

  return (
    <div className="space-y-4">
      <div className="text-center">
        <h1 className="text-lg font-bold text-slate-900">Agent Hub</h1>
      </div>

      {/* Top Profile Card matching Screenshot */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-2xs">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <AgentAvatarSvg size={54} />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold text-slate-900">{siteName} Pro Agent</span>
                <BadgeCheck className="w-4 h-4 text-[#0B74FF] fill-[#0B74FF]/15" />
              </div>
              <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                ID: {account.agentId}
              </p>
            </div>
          </div>

          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 text-[#16A34A] text-[11px] font-bold tracking-wide shrink-0">
            OPEN ACCESS
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/70">
            <p className="text-[11px] text-slate-500">Balance</p>
            <p className="text-base font-mono font-semibold text-[#D97706] tabular-nums mt-1">
              {account.balance.toFixed(2)}
            </p>
          </div>
          <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/70">
            <p className="text-[11px] text-slate-500">Today Profit</p>
            <p className="text-base font-mono font-semibold text-[#16A34A] tabular-nums mt-1">
              +{account.todayProfit.toFixed(2)}
            </p>
          </div>
          <div className="p-3 rounded-xl border border-slate-100 bg-slate-50/70">
            <p className="text-[11px] text-slate-500">Reward</p>
            <p className="text-base font-mono font-semibold text-[#0B74FF] tabular-nums mt-1">
              {account.baseRewardPct.toFixed(1)}%
            </p>
          </div>
        </div>
      </div>

      {/* Menu Group 1 */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={onOpenTransferModal}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <IndiaFlagCircle size={26} />
            <span className="text-sm font-medium text-slate-900">Transfer {tokenName}</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#D97706] tabular-nums">
            <span>{account.balance.toFixed(2)}</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenProfitSummary}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-amber-50 text-[#D97706] flex items-center justify-center">
              <Gift className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Today Profit Summary</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#D97706] tabular-nums">
            <span>{account.todayProfit.toFixed(2)}</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenOrderSizeModal}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0B74FF] flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Set Order Size</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#EA580C] tabular-nums">
            <span>
              {account.minOrderSize}~{account.maxOrderSize}
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>
      </div>

      {/* Menu Group 2: Histories */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={() => onOpenHistory('all')}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-sky-50 text-[#0284C7] flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Transaction History</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => onOpenHistory('sell')}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0B74FF] flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">UPI Sell History</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => onOpenHistory('buy')}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0B74FF] flex items-center justify-center">
              <ReceiptText className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Buy History</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => onOpenHistory('transfer')}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0B74FF] flex items-center justify-center">
              <ListChecks className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Transfer {tokenName} History</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      {/* Menu Group 3: Event Center, Tutorial, Official Service */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={onOpenEvents}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-amber-50 text-[#D97706] flex items-center justify-center">
              <Ticket className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Event Center</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={onOpenTutorial}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center">
              <Play className="w-4 h-4 fill-current" />
            </div>
            <span className="text-sm font-medium text-slate-900">Tutorial</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={onOpenSupport}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0B74FF] flex items-center justify-center">
              <Headphones className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Official Service</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={onOpenAdmin}
          className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-slate-100 text-[#0B2241] flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-slate-900">Admin Panel</span>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        {appLink && (
          <a
            href={appLink}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/70 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-7 h-7 rounded-lg bg-emerald-50 text-[#16A34A] flex items-center justify-center">
                <Download className="w-4 h-4" />
              </div>
              <span className="text-sm font-medium text-slate-900">{appButtonLabel}</span>
            </div>
            <ExternalLink className="w-4 h-4 text-slate-400" />
          </a>
        )}
      </div>

      {/* Version Info & Logout matching Screenshot */}
      <div className="pt-2 space-y-3 text-center">
        <p className="text-xs text-slate-500">{siteName} Pro • Version {appVersion}</p>
        <button
          type="button"
          onClick={() => setShowBuildModal(true)}
          className="text-xs font-medium text-[#0284C7] hover:underline"
        >
          Verified Agent Session • Tap for Build Info
        </button>

        <button
          type="button"
          onClick={() => {
            onResetZero();
            setResetDone(true);
            setTimeout(() => setResetDone(false), 2000);
          }}
          className="w-full py-3 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-2 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{resetDone ? 'All Balance & Orders Reset to 0 ✓' : 'Reset Balance & Orders to 0'}</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full py-3.5 rounded-2xl border border-red-200 bg-white hover:bg-red-50 text-sm font-semibold text-[#DC2626] inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Logout</span>
        </button>
      </div>

      {showBuildModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Build Information</h2>
              <button
                type="button"
                onClick={() => setShowBuildModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs text-slate-600 font-mono">
              <p>App: {siteName} Pro Web Gateway</p>
              <p>Version: {appVersion}</p>
              <p>Agent ID: {account.agentId}</p>
              <p>Phone: {account.phone}</p>
              <p>Session: Verified Open Access</p>
            </div>
            <button
              type="button"
              onClick={() => setShowBuildModal(false)}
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
