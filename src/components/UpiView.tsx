import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { KYC_PARTNERS } from '../data/maxpayData';
import { KycPartner, LinkedUpi } from '../types/maxpay';

interface UpiViewProps {
  linkedUpis: LinkedUpi[];
  onAddUpi: (
    upiId: string,
    channelMode: 'buy' | 'sell' | 'both',
    label: string,
    partnerId?: string
  ) => void;
  onToggleUpi: (id: string) => void;
  onActivateAll: () => void;
  onRemoveUpi: (id: string) => void;
  onGoToBuy: () => void;
  onOpenSellModal: (upi?: LinkedUpi) => void;
}

export function UpiView({
  linkedUpis,
  onAddUpi,
  onToggleUpi,
  onActivateAll,
  onRemoveUpi,
  onGoToBuy,
  onOpenSellModal,
}: UpiViewProps) {
  const [channelTab, setChannelTab] = useState<'buy' | 'sell'>('buy');
  const [showLinkPage, setShowLinkPage] = useState(false);
  const [showPartnerSheet, setShowPartnerSheet] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<KycPartner | null>(null);
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [upiInput, setUpiInput] = useState('');
  const [holderInput, setHolderInput] = useState('');
  const [linkMode, setLinkMode] = useState<'both' | 'buy' | 'sell'>('both');
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeCount = useMemo(
    () => linkedUpis.filter((u) => u.active).length,
    [linkedUpis]
  );

  const filteredList = useMemo(
    () => linkedUpis.filter((u) => u.channelType === channelTab),
    [linkedUpis, channelTab]
  );

  const activeSellUpis = useMemo(
    () => linkedUpis.filter((u) => u.channelType === 'sell' && u.active),
    [linkedUpis]
  );

  const openLinkNewUpi = () => {
    setError('');
    setUpiInput('');
    setHolderInput('');
    setSelectedPartner(null);
    setLinkMode('both');
    setShowLinkPage(true);
    setShowPartnerSheet(true);
  };

  const handleSelectPartner = (partner: KycPartner) => {
    setSelectedPartner(partner);
    setShowPartnerSheet(false);
    setError('');
  };

  const handleLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!selectedPartner) {
      setError('Please select a KYC authorization partner first.');
      setShowPartnerSheet(true);
      return;
    }
    const clean = upiInput.trim();
    if (!clean.includes('@') || clean.length < 5) {
      setError(
        `Enter a valid UPI ID (e.g. 9811456720${selectedPartner.defaultHandle}).`
      );
      return;
    }

    const label = holderInput.trim()
      ? `${selectedPartner.name} (${holderInput.trim()})`
      : selectedPartner.name;

    onAddUpi(clean, linkMode, label, selectedPartner.id);
    setUpiInput('');
    setHolderInput('');
    setShowLinkPage(false);
    setShowPartnerSheet(false);
    if (linkMode !== 'both') {
      setChannelTab(linkMode);
    }
  };

  const resolvePartner = (u: LinkedUpi): KycPartner | undefined => {
    if (u.partnerId) {
      const byId = KYC_PARTNERS.find((p) => p.id === u.partnerId);
      if (byId) return byId;
    }
    const lowerLabel = u.label.toLowerCase();
    return KYC_PARTNERS.find((p) => lowerLabel.includes(p.name.toLowerCase()));
  };

  return (
    <div className="space-y-4">
      {/* Header matching Screenshot */}
      <div className="flex items-center justify-between px-1">
        <div className="w-20" />
        <h1 className="text-lg font-bold text-slate-900">UPI</h1>
        <button
          type="button"
          onClick={onActivateAll}
          className="text-sm font-semibold text-[#16A34A] hover:underline whitespace-nowrap shrink-0"
        >
          Activate All
        </button>
      </div>

      {/* Top Status Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900 tabular-nums">
            UPI Channels ({activeCount}/{linkedUpis.length} Active)
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-[#16A34A] text-[11px] font-bold tracking-wide">
            10 KYC PARTNERS READY
          </span>
        </div>

        <p className="text-xs text-[#DC2626] text-center font-medium">
          Changed your UPI ID? Please relink right away.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setShowTutorialModal(true)}
            className="py-3 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 transition-colors"
          >
            UPI Tutorial
          </button>
          <button
            type="button"
            onClick={openLinkNewUpi}
            className="py-3 px-4 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-sm font-semibold transition-colors"
          >
            Link New UPI
          </button>
        </div>
      </div>

      {/* Buy / Sell Segmented Switcher */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-white border border-slate-200 rounded-2xl">
        <button
          type="button"
          onClick={() => setChannelTab('buy')}
          className={`py-2.5 text-sm font-semibold rounded-xl transition-colors ${
            channelTab === 'buy'
              ? 'bg-[#0B74FF] text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Buy
        </button>
        <button
          type="button"
          onClick={() => setChannelTab('sell')}
          className={`py-2.5 text-sm font-semibold rounded-xl transition-colors ${
            channelTab === 'sell'
              ? 'bg-[#0B74FF] text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sell
        </button>
      </div>

      {/* Linked UPI List or Empty State matching Screenshot */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        {channelTab === 'sell' && activeSellUpis.length > 0 && (
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-blue-50/70 border border-blue-100">
            <div>
              <p className="text-xs font-bold text-slate-900">
                Sell IToken to Linked UPI
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Instant payout settlement via your active KYC Sell UPI
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSellModal(activeSellUpis[0])}
              className="px-4 py-2 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Sell Now
            </button>
          </div>
        )}

        {filteredList.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-slate-500">
              No {channelTab === 'buy' ? 'Buy' : 'Sell'} UPI IDs linked yet
            </p>
            <button
              type="button"
              onClick={openLinkNewUpi}
              className="text-sm font-semibold text-[#0B74FF] hover:underline"
            >
              Link New UPI
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredList.map((u) => {
              const partner = resolvePartner(u);
              return (
                <div
                  key={u.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {partner ? (
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-base shrink-0"
                        style={{
                          backgroundColor: partner.iconBg,
                          color: partner.iconText,
                        }}
                      >
                        {partner.shortGlyph}
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-sm shrink-0">
                        UPI
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono font-bold text-slate-900 truncate">
                          {u.upiId}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(u.upiId);
                            setCopiedId(u.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="text-slate-400 hover:text-[#0B74FF]"
                          aria-label="Copy UPI ID"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {copiedId === u.id && (
                          <span className="text-[11px] text-[#16A34A] font-semibold">
                            Copied
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {u.label} · {channelTab === 'buy' ? 'Buy' : 'Sell'} · Added{' '}
                        {u.addedAt}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (channelTab === 'buy') {
                          onGoToBuy();
                        } else {
                          onOpenSellModal(u);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold transition-colors"
                    >
                      <span>{channelTab === 'buy' ? 'Buy' : 'Sell'}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleUpi(u.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        u.active
                          ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {u.active ? 'Active' : 'Paused'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveUpi(u.id)}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                      aria-label="Remove UPI ID"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full-Screen Link New UPI Page + Partner Bottom Sheet matching Screenshots */}
      {showLinkPage && (
        <div className="fixed inset-0 z-50 bg-[#F8FAFC] flex flex-col items-center overflow-y-auto">
          <div className="w-full max-w-[480px] min-h-screen bg-[#F8FAFC] flex flex-col relative">
            {/* Top Bar: < Link New UPI */}
            <div className="flex items-center justify-between px-4 py-3.5 bg-[#F8FAFC]">
              <button
                type="button"
                onClick={() => {
                  setShowPartnerSheet(false);
                  setShowLinkPage(false);
                }}
                className="p-1 -ml-1 text-slate-900 hover:bg-slate-200/60 rounded-lg"
                aria-label="Back to UPI"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <h2 className="text-base font-medium text-slate-900">Link New UPI</h2>
              <div className="w-6" />
            </div>

            {/* Partner Selector Row matching Screenshot */}
            <div className="px-4 pt-2">
              <button
                type="button"
                onClick={() => setShowPartnerSheet(true)}
                className="w-full py-3.5 border-b border-slate-200 flex items-center justify-between gap-4 text-left"
              >
                <span className="text-sm text-slate-600 shrink-0 w-20">
                  Partner
                </span>
                <div className="flex-1 flex items-center gap-2.5 min-w-0">
                  {selectedPartner ? (
                    <>
                      <span
                        className="w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0"
                        style={{
                          backgroundColor: selectedPartner.iconBg,
                          color: selectedPartner.iconText,
                        }}
                      >
                        {selectedPartner.shortGlyph}
                      </span>
                      <span className="text-sm font-medium text-slate-900 truncate">
                        {selectedPartner.name}
                      </span>
                    </>
                  ) : (
                    <span className="text-sm text-slate-800">
                      select the kyc partner
                    </span>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
              </button>
            </div>

            {/* UPI Details Form (Buy & Sell Linking) */}
            <form onSubmit={handleLinkSubmit} className="p-4 pt-5 space-y-5">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
                <div>
                  <p className="text-xs font-semibold text-slate-600 mb-2">
                    Enable UPI For (Buy &amp; Sell)
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'both', label: 'Buy & Sell' },
                        { id: 'buy', label: 'Buy Only' },
                        { id: 'sell', label: 'Sell Only' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setLinkMode(mode.id)}
                        className={`py-2.5 px-2 rounded-xl border text-xs font-semibold transition-colors ${
                          linkMode === mode.id
                            ? 'border-[#0B74FF] bg-blue-50 text-[#0B74FF]'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="partner-upi-id"
                    className="block text-xs font-semibold text-slate-600 mb-1.5"
                  >
                    UPI ID
                  </label>
                  <input
                    id="partner-upi-id"
                    type="text"
                    value={upiInput}
                    onChange={(e) => {
                      setUpiInput(e.target.value);
                      setError('');
                    }}
                    placeholder={
                      selectedPartner
                        ? `e.g. 9811456720${selectedPartner.defaultHandle}`
                        : 'e.g. 9811456720@paytm'
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                  {selectedPartner && upiInput && !upiInput.includes('@') && (
                    <button
                      type="button"
                      onClick={() =>
                        setUpiInput(`${upiInput.trim()}${selectedPartner.defaultHandle}`)
                      }
                      className="mt-1.5 text-xs font-mono font-semibold text-[#0B74FF] hover:underline"
                    >
                      + Use {upiInput.trim()}
                      {selectedPartner.defaultHandle}
                    </button>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="partner-holder-name"
                    className="block text-xs font-semibold text-slate-600 mb-1.5"
                  >
                    Account Holder / Remark (Optional)
                  </label>
                  <input
                    id="partner-holder-name"
                    type="text"
                    value={holderInput}
                    onChange={(e) => setHolderInput(e.target.value)}
                    placeholder="e.g. Primary Account"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                  />
                </div>

                {error && (
                  <p className="text-xs text-red-600 font-medium">{error}</p>
                )}
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-3.5 text-sm font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] rounded-xl shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {linkMode === 'both'
                    ? 'Link UPI for Buy & Sell'
                    : linkMode === 'buy'
                    ? 'Link UPI for Buy'
                    : 'Link UPI for Sell'}
                </span>
              </button>
            </form>

            {/* Bottom Sheet Overlay: Choose a link authorization partner */}
            {showPartnerSheet && (
              <div
                className="fixed inset-0 z-60 bg-slate-900/50 flex items-end justify-center"
                onClick={() => setShowPartnerSheet(false)}
              >
                <div
                  className="w-full max-w-[480px] bg-white rounded-t-[28px] shadow-2xl flex flex-col max-h-[76vh]"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Drag Handle + Title */}
                  <div className="pt-3.5 pb-3.5 px-5 border-b border-slate-100">
                    <div className="w-12 h-1 rounded-full bg-slate-600 mx-auto mb-5" />
                    <h3 className="text-[15px] font-medium text-slate-900">
                      Choose a link authorization partner
                    </h3>
                  </div>

                  {/* Scrollable Partner List */}
                  <div className="overflow-y-auto divide-y divide-slate-100 px-4 pb-6">
                    {KYC_PARTNERS.map((partner) => {
                      const isSelected = selectedPartner?.id === partner.id;
                      return (
                        <div
                          key={partner.id}
                          onClick={() => handleSelectPartner(partner)}
                          className="py-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 -mx-2 px-2 rounded-xl transition-colors"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-lg shrink-0 mt-0.5"
                              style={{
                                backgroundColor: partner.iconBg,
                                color: partner.iconText,
                              }}
                            >
                              {partner.shortGlyph}
                            </div>

                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[15px] font-medium text-slate-900">
                                  {partner.name}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#10B981] text-[11px] font-medium">
                                  {partner.badgeText}
                                </span>
                              </div>

                              {partner.fastestStars ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs text-[#B45309]">
                                    Fastest Transactions
                                  </span>
                                  <div className="flex items-center gap-0.5">
                                    {Array.from({
                                      length: partner.fastestStars,
                                    }).map((_, idx) => (
                                      <Star
                                        key={idx}
                                        className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]"
                                      />
                                    ))}
                                  </div>
                                </div>
                              ) : (
                                <p className="text-xs text-[#B45309] leading-snug">
                                  {partner.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectPartner(partner);
                              }}
                              className="px-4 py-1.5 rounded-lg bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-medium transition-colors"
                            >
                              Select
                            </button>
                            <span
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                                isSelected
                                  ? 'border-[#0B74FF]'
                                  : 'border-slate-600'
                              }`}
                            >
                              {isSelected && (
                                <span className="w-2.5 h-2.5 rounded-full bg-[#0B74FF]" />
                              )}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* UPI Tutorial Modal */}
      {showTutorialModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                MaxPay UPI Linking Tutorial
              </h2>
              <button
                type="button"
                onClick={() => setShowTutorialModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-2.5 text-xs text-slate-600 list-decimal list-inside leading-relaxed">
              <li>
                Tap &quot;Link New UPI&quot; and choose your KYC partner (Paytm
                Business, Phonepe Business, Mobikwik, Paytm, Phonepe, etc.).
              </li>
              <li>
                Select &quot;Buy &amp; Sell&quot; so the same UPI ID works for
                both buying IToken and selling IToken payouts.
              </li>
              <li>
                Tap &quot;Activate All&quot; to enable instant matching across
                all 10 KYC partners.
              </li>
              <li>
                If your bank changes your UPI handle, remove the old ID and
                relink right away.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowTutorialModal(false)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Got It</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
