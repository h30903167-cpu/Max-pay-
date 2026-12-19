import React, { useState } from 'react';
import {
  ArrowDown,
  ChevronRight,
  Copy,
  QrCode,
  Share2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { MaxPayAccount, TeamMember } from '../types/maxpay';
import { AgentAvatarSvg, UpiQrModalSvg } from './MaxPayLogo';

interface TeamViewProps {
  account: MaxPayAccount;
  teamMembers: TeamMember[];
}

export function TeamView({
  account,
  teamMembers,
}: TeamViewProps) {
  const [hideCode, setHideCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);

  const websiteOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const inviteUrl = `${websiteOrigin}/#/rs/${account.inviteCode}`;
  const taskPct = Math.min(100, Math.round((account.todayTeamCommission / 500) * 100));

  const handleCopyInvite = () => {
    navigator.clipboard?.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleShareInvite = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Join MaxPay Pro',
          text: `Register on MaxPay Pro using my Invite Code: ${account.inviteCode}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy if share cancelled or blocked
      }
    }
    handleCopyInvite();
  };

  return (
    <div className="space-y-4">
      <div className="text-center">
        <h1 className="text-lg font-bold text-slate-900">Team</h1>
      </div>

      {/* Top Code Card */}
      <div className="bg-white border border-slate-200 rounded-2xl px-5 py-3.5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <AgentAvatarSvg size={40} />
          <span className="text-sm font-mono font-semibold text-slate-900">
            {hideCode ? '••••••••' : account.inviteCode}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowTeamModal(true)}
          className="text-xs font-semibold text-[#0B74FF] hover:underline"
        >
          View Members ({account.teamCount})
        </button>
      </div>

      {/* Team Metrics List matching Screenshot */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTeamModal(true)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors"
        >
          <span className="text-sm text-slate-900">Team Count</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            <span>{account.teamCount}</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>

        <div className="px-5 py-4 flex items-center justify-between">
          <span className="text-sm text-slate-900">Total Commission</span>
          <span className="text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            {account.totalTeamCommission.toFixed(2)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowTeamModal(true)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors"
        >
          <span className="text-sm text-slate-900">My Total Profit</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            <span>{account.totalProfit.toFixed(2)}</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>

        <div className="px-5 py-4 flex items-center justify-between">
          <span className="text-sm text-slate-900">Today Direct Buy</span>
          <span className="text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            {account.todayDirectBuy.toFixed(2)}
          </span>
        </div>

        <div className="px-5 py-4 flex items-center justify-between">
          <span className="text-sm text-slate-900">Today Direct USDT</span>
          <span className="text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            {account.todayDirectUsdt.toFixed(2)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowTeamModal(true)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors"
        >
          <span className="text-sm text-slate-900">Invite Friends Reward</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            <span>+300 IToken</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShowTeamModal(true)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors"
        >
          <span className="text-sm text-slate-900">Yesterday Team Commission</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-[#0B74FF] tabular-nums">
            <span>{account.yesterdayTeamCommission.toFixed(2)}</span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </span>
        </button>

        <div className="px-5 py-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-slate-900">Today Team Commission</span>
            <span className="text-sm font-mono font-semibold text-[#EA580C] tabular-nums">
              {account.todayTeamCommission.toFixed(2)}
            </span>
          </div>
          <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0B74FF] rounded-full transition-all"
              style={{ width: `${Math.max(2, taskPct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-700 font-mono tabular-nums">
            <span>{account.todayTeamCommission.toFixed(0)}</span>
            <span className="font-sans text-slate-600">
              Daily Commission Tasks {taskPct}%
            </span>
            <span>500</span>
          </div>
        </div>
      </div>

      {/* Bottom Invite Box matching Screenshot */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-stretch gap-3.5">
        {/* Left Blue Step Pillar */}
        <div className="w-10 rounded-xl bg-sky-50 border border-sky-100 py-3 flex flex-col items-center justify-between text-[#0B74FF] shrink-0">
          <UserPlus className="w-4 h-4" />
          <ArrowDown className="w-3.5 h-3.5 text-sky-400" />
          <Users className="w-4 h-4" />
          <ArrowDown className="w-3.5 h-3.5 text-sky-400" />
        </div>

        {/* Right Invite Info */}
        <div className="flex-1 min-w-0 space-y-3 py-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-mono font-medium text-slate-900 truncate">
                Invite Code: {hideCode ? '••••••••' : account.inviteCode}
              </span>
              <button
                type="button"
                onClick={() => setHideCode((v) => !v)}
                className="text-xs font-semibold text-[#0B74FF] hover:underline shrink-0"
              >
                {hideCode ? 'Show' : 'Hide'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="p-1.5 rounded-lg text-[#DC2626] hover:bg-red-50 transition-colors shrink-0"
              aria-label="Show invite QR code"
            >
              <QrCode className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-600 truncate">{inviteUrl}</span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1 p-1.5 rounded-lg text-[#0B74FF] hover:bg-blue-50 transition-colors"
                aria-label="Copy invite link"
              >
                <Copy className="w-4 h-4" />
                {copiedLink && <span className="text-[11px] font-sans font-semibold">Copied</span>}
              </button>
              <button
                type="button"
                onClick={handleShareInvite}
                className="inline-flex items-center gap-1 p-1.5 rounded-lg text-[#0B74FF] hover:bg-blue-50 transition-colors"
                aria-label="Share invite link"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <p className="text-xs font-medium text-[#EA580C]">
            Invite Reward: +300 IToken • Level 1 = Buy * 0.3%
          </p>
        </div>
      </div>

      {/* Invite QR Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 text-center shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Invite QR Code</h2>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex justify-center">
              <UpiQrModalSvg inviteCode={account.inviteCode} />
            </div>
            <p className="text-xs font-mono text-slate-600 break-all">{inviteUrl}</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
              >
                {copiedLink ? 'Link Copied!' : 'Copy Link'}
              </button>
              <button
                type="button"
                onClick={handleShareInvite}
                className="w-full py-2.5 text-xs font-semibold text-[#0B74FF] bg-blue-50 hover:bg-blue-100 rounded-xl"
              >
                Share Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Team Members Modal */}
      {showTeamModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Team Members ({teamMembers.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowTeamModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {teamMembers.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-slate-500">
                  No direct team agents have joined using code{' '}
                  <span className="font-mono font-bold text-slate-800">{account.inviteCode}</span> yet.
                </p>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="px-4 py-2 text-xs font-semibold text-[#0B74FF] bg-blue-50 hover:bg-blue-100 rounded-xl"
                >
                  {copiedLink ? 'Invite Link Copied!' : 'Copy Invite Link'}
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {teamMembers.map((m) => (
                  <div key={m.id} className="py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        Agent {m.agentId} ({m.phoneMasked})
                      </p>
                      <p className="text-slate-500 mt-0.5">Joined {m.joinedAt}</p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-semibold text-slate-900">Buy ₹{m.todayBuy}</p>
                      <p className="text-[#16A34A]">+{m.commissionEarned.toFixed(2)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
