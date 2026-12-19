import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ClipboardList,
  Clock,
  ImagePlus,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { verifyPaymentProofApi } from '../lib/api';
import { LinkedUpi, ReceivingBankAccount } from '../types/maxpay';

interface BuyDetailsViewProps {
  orderNo: string;
  price: number;
  bonus: number;
  totalIToken: number;
  channelTab: string;
  eligibleBanks: ReceivingBankAccount[];
  initialBank: ReceivingBankAccount;
  linkedUpis: LinkedUpi[];
  onBack: () => void;
  onConfirmPaid: (
    bank: ReceivingBankAccount,
    utr: string,
    proofDataUrl?: string
  ) => void;
  onCancelOrder: (bank: ReceivingBankAccount) => void;
}

export function BuyDetailsView({
  orderNo,
  price,
  bonus,
  totalIToken,
  channelTab,
  eligibleBanks,
  initialBank,
  linkedUpis,
  onBack,
  onConfirmPaid,
  onCancelOrder,
}: BuyDetailsViewProps) {
  const [bankIndex, setBankIndex] = useState(() => {
    const idx = eligibleBanks.findIndex((b) => b.id === initialBank.id);
    return idx >= 0 ? idx : 0;
  });
  const [secondsLeft, setSecondsLeft] = useState(1789); // 00:29:49 countdown
  const [step, setStep] = useState<'info' | 'prove' | 'audit'>('info');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Strict Go pay payment gate
  const [hasPaidViaGoPay, setHasPaidViaGoPay] = useState(false);
  const [selectedPayApp, setSelectedPayApp] = useState<string | null>(null);
  const [goPayNotice, setGoPayNotice] = useState('');
  const [showGoPayModal, setShowGoPayModal] = useState(false);

  // Upload Proof: strict payment screenshot + exact amount + matching UTR
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string>('');
  const [proofDataUrl, setProofDataUrl] = useState<string>('');
  const [ocrDataUrl, setOcrDataUrl] = useState<string>('');
  const [proofFileName, setProofFileName] = useState('');
  const [screenshotAmountInput, setScreenshotAmountInput] = useState('');
  const [utrInput, setUtrInput] = useState('');
  const [proveError, setProveError] = useState('');
  const [verifyingProof, setVerifyingProof] = useState(false);
  const [showOrderInfoModal, setShowOrderInfoModal] = useState(false);

  const activeBank = eligibleBanks[bankIndex] || initialBank;
  const activeBuyUpis = linkedUpis.filter(
    (u) => u.channelType === 'buy' && u.active
  );
  const [selectedBuyUpiId, setSelectedBuyUpiId] = useState<string>(
    () => activeBuyUpis[0]?.id || ''
  );
  const activeBuyUpi =
    activeBuyUpis.find((u) => u.id === selectedBuyUpiId) || activeBuyUpis[0];

  useEffect(() => {
    const id = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) {
        URL.revokeObjectURL(proofPreviewUrl);
      }
    };
  }, [proofPreviewUrl]);

  const formatCountdown = (totalSec: number) => {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(h)} : ${pad(m)} : ${pad(s)}`;
  };

  const handleCopy = (key: string, val: string) => {
    navigator.clipboard?.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleChangeBank = () => {
    if (eligibleBanks.length <= 1) return;
    setBankIndex((prev) => (prev + 1) % eligibleBanks.length);
  };

  const handleUploadProofClick = () => {
    if (!hasPaidViaGoPay) {
      setGoPayNotice(
        `Please complete ₹${price} payment through "Go pay" first before uploading proof.`
      );
      return;
    }
    setGoPayNotice('');
    setStep('prove');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setProveError('');
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setProveError('Only image screenshot (PNG/JPG/WEBP) of payment amount is allowed.');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth < 10 || img.naturalHeight < 10) {
        URL.revokeObjectURL(objectUrl);
        setProveError('Invalid screenshot image. Please upload a clear payment screenshot.');
        return;
      }
      try {
        // Compact thumbnail for Admin Panel / localStorage
        const thumbMaxW = 640;
        const thumbScale =
          img.naturalWidth > thumbMaxW ? thumbMaxW / img.naturalWidth : 1;
        const thumbW = Math.max(1, Math.round(img.naturalWidth * thumbScale));
        const thumbH = Math.max(1, Math.round(img.naturalHeight * thumbScale));
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = thumbW;
        thumbCanvas.height = thumbH;
        const thumbCtx = thumbCanvas.getContext('2d');
        if (thumbCtx) {
          thumbCtx.drawImage(img, 0, 0, thumbW, thumbH);
          setProofDataUrl(thumbCanvas.toDataURL('image/jpeg', 0.72));
        } else {
          setProofDataUrl('');
        }

        // High-res image for sharp UTR & amount verification
        const ocrMaxW = 1080;
        const ocrScale =
          img.naturalWidth > ocrMaxW ? ocrMaxW / img.naturalWidth : 1;
        const ocrW = Math.max(1, Math.round(img.naturalWidth * ocrScale));
        const ocrH = Math.max(1, Math.round(img.naturalHeight * ocrScale));
        const ocrCanvas = document.createElement('canvas');
        ocrCanvas.width = ocrW;
        ocrCanvas.height = ocrH;
        const ocrCtx = ocrCanvas.getContext('2d');
        if (ocrCtx) {
          ocrCtx.drawImage(img, 0, 0, ocrW, ocrH);
          setOcrDataUrl(ocrCanvas.toDataURL('image/jpeg', 0.88));
        } else {
          setOcrDataUrl('');
        }
      } catch {
        setProofDataUrl('');
        setOcrDataUrl('');
      }
      if (proofPreviewUrl) {
        URL.revokeObjectURL(proofPreviewUrl);
      }
      setProofPreviewUrl(objectUrl);
      setProofFileName(file.name);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setProveError('Could not read image file. Please select a valid payment screenshot.');
    };
    img.src = objectUrl;
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyingProof) return;
    setProveError('');

    if (!hasPaidViaGoPay) {
      setProveError('Please pay using "Go pay" first.');
      return;
    }

    if (!proofPreviewUrl || !ocrDataUrl) {
      setProveError(`Please upload the ₹${price} payment screenshot (SS) first.`);
      return;
    }

    const enteredAmt = Number(screenshotAmountInput);
    if (!enteredAmt || Math.abs(enteredAmt - price) > 0.01) {
      setProveError(
        `Amount mismatch! Order ₹${price} ka hai, isliye exact ₹${price} dalein aur wahi screenshot upload karein.`
      );
      return;
    }

    const cleanUtr = utrInput.replace(/[\s\-_]/g, '').toUpperCase();
    if (cleanUtr.length < 6 || !/^[A-Z0-9]+$/.test(cleanUtr)) {
      setProveError(
        'UTR number zaroori hai! Jo UTR / Ref number photo me likha hai, bilkul wahi yahan dalein.'
      );
      return;
    }

    setVerifyingProof(true);
    const verifyRes = await verifyPaymentProofApi({
      imageDataUrl: ocrDataUrl,
      expectedAmount: price,
      enteredAmount: enteredAmt,
      enteredUtr: cleanUtr,
    });
    setVerifyingProof(false);

    if (!verifyRes.ok) {
      setProveError(verifyRes.error);
      return;
    }

    if (!verifyRes.verified) {
      setProveError(verifyRes.message);
      return;
    }

    setStep('audit');
    setTimeout(() => {
      onConfirmPaid(activeBank, verifyRes.matchedUtr, proofDataUrl || undefined);
    }, 900);
  };

  const maskUpi = (upi: string) => {
    const [user, domain] = upi.split('@');
    if (!domain || user.length <= 5) return upi;
    return `${user.slice(0, 3)}****${user.slice(-3)}@${domain}`;
  };

  // Standard NPCI IFSC-based UPI deep link so tapping "Go pay" opens any installed UPI app directly
  const buildUpiQuery = () => {
    const pa = `${activeBank.accountNumber}@${activeBank.ifsc.toUpperCase()}.ifsc.npci`;
    const params = new URLSearchParams({
      pa,
      pn: activeBank.holderName,
      am: String(price),
      cu: 'INR',
      tn: `MaxPay ${orderNo}`,
      tr: orderNo,
    });
    return params.toString();
  };

  const upiQuery = buildUpiQuery();
  const genericUpiUrl = `upi://pay?${upiQuery}`;

  const getAppDeepLink = (appName: string): string | null => {
    const lower = appName.toLowerCase();
    if (lower.includes('phonepe')) return `phonepe://pay?${upiQuery}`;
    if (lower.includes('google') || lower.includes('gpay')) {
      return `tez://upi/pay?${upiQuery}`;
    }
    if (lower.includes('paytm')) return `paytmmp://pay?${upiQuery}`;
    if (lower.includes('bhim')) return `bhim://upi/pay?${upiQuery}`;
    if (lower.includes('imps')) return null;
    return genericUpiUrl;
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F8FAFC] flex flex-col items-center overflow-y-auto">
      <div className="w-full max-w-[460px] min-h-screen bg-white flex flex-col justify-between shadow-sm">
        {/* Top Content */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="p-1.5 -ml-1.5 rounded-xl text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label="Back to Buy"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <h1 className="text-base font-semibold text-slate-900">
              Buy Itoken details
            </h1>
            <button
              type="button"
              onClick={() => setShowOrderInfoModal(true)}
              className="w-8 h-8 rounded-lg bg-[#0B74FF] text-white flex items-center justify-center hover:bg-[#0560DB] transition-colors"
              aria-label="Order summary"
            >
              <ClipboardList className="w-4 h-4" />
            </button>
          </div>

          {/* Timer Row */}
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2 text-[#E11D48] text-xs sm:text-sm font-mono font-medium">
              <Clock className="w-4 h-4 shrink-0" />
              <span>{formatCountdown(secondsLeft)}</span>
              <span className="font-sans">Please pay in time</span>
            </div>
            <button
              type="button"
              onClick={() => setShowOrderInfoModal(true)}
              className="text-amber-500 hover:text-amber-600"
              aria-label="Payment rules"
            >
              <AlertCircle className="w-5 h-5" />
            </button>
          </div>

          {/* 3-Step Indicator: Payment info — Payment prove — Audit */}
          <div className="grid grid-cols-3 text-center pt-1 pb-2 border-b border-slate-100">
            <div className="flex flex-col items-center gap-1.5">
              <div className="w-5 h-5 rounded-full bg-[#0B74FF] text-white flex items-center justify-center">
                <Check className="w-3 h-3 stroke-[3]" />
              </div>
              <span className="text-xs font-medium text-[#0B74FF]">Payment info</span>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              {step === 'prove' || step === 'audit' ? (
                <div className="w-5 h-5 rounded-full bg-[#0B74FF] text-white flex items-center justify-center">
                  <Check className="w-3 h-3 stroke-[3]" />
                </div>
              ) : (
                <div className="w-5 h-5 flex items-center justify-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                </div>
              )}
              <span
                className={`text-xs font-medium ${
                  step === 'prove' || step === 'audit'
                    ? 'text-[#0B74FF]'
                    : 'text-slate-500'
                }`}
              >
                Payment prove
              </span>
            </div>

            <div className="flex flex-col items-center gap-1.5">
              {step === 'audit' ? (
                <div className="w-5 h-5 rounded-full bg-[#16A34A] text-white flex items-center justify-center">
                  <Check className="w-3 h-3 stroke-[3]" />
                </div>
              ) : (
                <div className="w-5 h-5 flex items-center justify-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                </div>
              )}
              <span
                className={`text-xs font-medium ${
                  step === 'audit' ? 'text-[#16A34A]' : 'text-slate-500'
                }`}
              >
                Audit
              </span>
            </div>
          </div>

          {step === 'info' && (
            <>
              {/* Instruction Notice */}
              <p className="text-sm text-[#B91C1C] leading-snug">
                {activeBuyUpi
                  ? `Please use the ${activeBuyUpi.label.toLowerCase()}(${maskUpi(
                      activeBuyUpi.upiId
                    )}) of your choice to pay`
                  : 'Please use the UPI or bank transfer app of your choice to pay'}
              </p>

              {/* Receiving Account Header + Change Bank */}
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-medium text-slate-600 tabular-nums">
                  Receiving Account ({bankIndex + 1}/{eligibleBanks.length})
                </span>
                <button
                  type="button"
                  onClick={handleChangeBank}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0B74FF] transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Change Bank</span>
                </button>
              </div>

              {/* 5 Clean Rows: Name, Account, IFSC, Bank, Amount */}
              <div className="space-y-3.5 pt-1">
                {[
                  { key: 'name', label: 'Name', value: activeBank.holderName, mono: false },
                  { key: 'account', label: 'Account', value: activeBank.accountNumber, mono: true },
                  { key: 'ifsc', label: 'IFSC', value: activeBank.ifsc, mono: true },
                  { key: 'bank', label: 'Bank', value: activeBank.bankName, mono: false },
                  { key: 'amount', label: 'Amount', value: String(price), mono: true },
                ].map((row) => (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-3 py-1"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-16 text-xs sm:text-sm text-slate-500 shrink-0">
                        {row.label}
                      </span>
                      <span
                        className={`text-sm sm:text-base font-medium text-slate-900 truncate ${
                          row.mono ? 'font-mono tabular-nums' : ''
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(row.key, row.value)}
                      className="px-4 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#0B74FF] transition-colors shrink-0"
                    >
                      {copiedKey === row.key ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                ))}
              </div>

              {/* Red Notice Lines */}
              <div className="space-y-1.5 pt-2 text-xs text-[#B91C1C] leading-relaxed">
                <p>
                  Notice: The remittance amount must be consistent, otherwise the transaction will not be completed.
                </p>
                <p>
                  Notice: If you have already paid, please wait patiently for the transaction review, please do not cancel the order
                </p>
              </div>

              {goPayNotice && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
                    hasPaidViaGoPay
                      ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                      : 'bg-red-50 border-red-200 text-[#DC2626]'
                  }`}
                >
                  <span>{goPayNotice}</span>
                  {hasPaidViaGoPay && (
                    <button
                      type="button"
                      onClick={() => setShowGoPayModal(true)}
                      className="text-[#0B74FF] underline font-semibold shrink-0"
                    >
                      Other UPI apps
                    </button>
                  )}
                </div>
              )}

              {/* Cancel My Order */}
              <div className="pt-2 text-center text-xs text-slate-500">
                <span>Unable to complete payment </span>
                <button
                  type="button"
                  onClick={() => onCancelOrder(activeBank)}
                  className="text-[#DC2626] underline font-medium"
                >
                  Cancel
                </button>
                <span> my order</span>
              </div>
            </>
          )}

          {step === 'prove' && (
            <form onSubmit={handleSubmitProof} className="space-y-4 pt-2">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Order Amount (Required SS)</span>
                  <span className="font-mono font-bold text-[#DC2626]">₹ {price}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Paid To</span>
                  <span className="font-semibold text-slate-900">
                    {activeBank.holderName} · {activeBank.bankName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Account No.</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {activeBank.accountNumber}
                  </span>
                </div>
              </div>

              {/* Upload Amount Screenshot ONLY */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Upload ₹{price} Payment Screenshot (SS Only){' '}
                  <span className="text-red-500">*</span>
                </label>

                <label className="flex flex-col items-center justify-center gap-2 py-5 px-4 rounded-2xl border-2 border-dashed border-[#0B74FF]/40 bg-blue-50/40 hover:bg-blue-50 cursor-pointer transition-colors">
                  {proofPreviewUrl ? (
                    <div className="space-y-2 text-center w-full">
                      <img
                        src={proofPreviewUrl}
                        alt={`Payment screenshot for ₹${price}`}
                        className="max-h-48 mx-auto rounded-xl border border-slate-200 object-contain"
                      />
                      <p className="text-[11px] font-medium text-[#0B74FF] truncate">
                        {proofFileName} · Tap to change screenshot
                      </p>
                    </div>
                  ) : (
                    <>
                      <ImagePlus className="w-7 h-7 text-[#0B74FF]" />
                      <span className="text-xs font-semibold text-slate-700 text-center">
                        Tap to upload ₹{price} payment screenshot (SS)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Only payment screenshot matching ₹{price} is accepted
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </label>
              </div>

              {/* Exact Paid Amount Verification from Screenshot */}
              <div>
                <label
                  htmlFor="ss-amount-confirm"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Confirm Amount Shown in Screenshot (₹){' '}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  id="ss-amount-confirm"
                  type="number"
                  value={screenshotAmountInput}
                  onChange={(e) => {
                    setScreenshotAmountInput(e.target.value);
                    setProveError('');
                  }}
                  placeholder={`Enter exact ${price}`}
                  className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
              </div>

              {/* Required UTR matching screenshot */}
              <div>
                <label
                  htmlFor="proof-utr"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  UTR / Reference Number <span className="text-red-500">*</span>
                </label>
                <input
                  id="proof-utr"
                  type="text"
                  maxLength={26}
                  required
                  value={utrInput}
                  onChange={(e) => {
                    setUtrInput(e.target.value.toUpperCase());
                    setProveError('');
                  }}
                  placeholder="Enter exact UTR shown in screenshot"
                  className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Photo me likha UTR number aur amount match hone par hi proof submit hoga.
                </p>
              </div>

              {proveError && (
                <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 leading-relaxed">
                  {proveError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={verifyingProof}
                  onClick={() => setStep('info')}
                  className="py-3 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={verifyingProof}
                  className="py-3 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-70 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  {verifyingProof && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {verifyingProof ? 'Verifying SS...' : 'Verify & Submit'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {step === 'audit' && (
            <div className="py-12 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-[#16A34A] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Audit Completed</h2>
              <p className="text-xs text-slate-600">
                ₹{price} screenshot verified · Crediting{' '}
                <span className="font-mono font-bold text-[#0B74FF]">
                  {totalIToken.toFixed(2)} IToken
                </span>
                ...
              </p>
            </div>
          )}
        </div>

        {/* Bottom 2 Action Buttons */}
        {step === 'info' && (
          <div className="p-4 sm:p-5 border-t border-slate-100 bg-white grid grid-cols-2 gap-3 sticky bottom-0">
            <a
              href={genericUpiUrl}
              onClick={() => {
                navigator.clipboard?.writeText(activeBank.accountNumber).catch(() => {});
                setHasPaidViaGoPay(true);
                setSelectedPayApp('UPI App');
                setGoPayNotice(
                  `UPI app opening for ₹${price}. Pay and then tap "Upload Proof".`
                );
              }}
              className="py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-[#0B74FF] flex items-center justify-center transition-colors"
            >
              {hasPaidViaGoPay ? 'Paid via Go pay ✓' : 'Go pay'}
            </a>
            <button
              type="button"
              onClick={handleUploadProofClick}
              className={`py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                hasPaidViaGoPay
                  ? 'bg-[#0B74FF] hover:bg-[#0560DB] text-white'
                  : 'bg-slate-200 text-slate-500'
              }`}
            >
              {!hasPaidViaGoPay && <Lock className="w-3.5 h-3.5" />}
              <span>Upload Proof</span>
            </button>
          </div>
        )}
      </div>

      {/* Order Summary Modal */}
      {showOrderInfoModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Order Details</h3>
              <button
                type="button"
                onClick={() => setShowOrderInfoModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Order No</span>
                <span className="font-mono font-semibold text-slate-900">{orderNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Channel</span>
                <span className="font-semibold text-slate-900">{channelTab}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Order Price</span>
                <span className="font-mono font-bold text-[#DC2626]">₹ {price}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Bonus (3.5%)</span>
                <span className="font-mono font-semibold text-[#16A34A]">+{bonus}</span>
              </div>
              <div className="flex justify-between border-t border-slate-100 pt-2 font-bold">
                <span>Total IToken</span>
                <span className="font-mono text-[#0B74FF]">{totalIToken.toFixed(2)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowOrderInfoModal(false)}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Go Pay App & Payment Confirmation Modal */}
      {showGoPayModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Go pay — Complete Transfer</h3>
              <button
                type="button"
                onClick={() => setShowGoPayModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Beneficiary</span>
                <span className="font-semibold text-slate-900">{activeBank.holderName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Account / IFSC</span>
                <span className="font-mono font-semibold text-slate-900">
                  {activeBank.accountNumber} · {activeBank.ifsc}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Exact Amount</span>
                <span className="font-mono font-bold text-[#DC2626]">₹ {price}</span>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                1. Select linked UPI or payment app to transfer ₹{price}:
              </p>
              <div className="grid grid-cols-2 gap-2">
                {activeBuyUpis.map((u) => {
                  const link = getAppDeepLink(u.label) || genericUpiUrl;
                  return (
                    <a
                      key={u.id}
                      href={link}
                      onClick={() => {
                        navigator.clipboard?.writeText(activeBank.accountNumber).catch(() => {});
                        setSelectedBuyUpiId(u.id);
                        setSelectedPayApp(u.label);
                      }}
                      className={`py-2 px-2.5 rounded-xl border text-left transition-colors block ${
                        selectedPayApp === u.label && selectedBuyUpiId === u.id
                          ? 'border-[#0B74FF] bg-blue-50 text-[#0B74FF]'
                          : 'border-slate-200 text-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <p className="text-xs font-semibold truncate">{u.label}</p>
                      <p className="text-[10px] font-mono text-slate-500 truncate">
                        {u.upiId}
                      </p>
                    </a>
                  );
                })}
                {['PhonePe', 'Google Pay', 'Paytm', 'Bank IMPS'].map((appName) => {
                  const appUrl = getAppDeepLink(appName);
                  const cls = `py-2.5 px-3 rounded-xl border text-xs font-semibold text-center transition-colors ${
                    selectedPayApp === appName
                      ? 'border-[#0B74FF] bg-blue-50 text-[#0B74FF]'
                      : 'border-slate-200 text-slate-800 hover:border-slate-300'
                  }`;
                  if (appUrl) {
                    return (
                      <a
                        key={appName}
                        href={appUrl}
                        onClick={() => {
                          navigator.clipboard?.writeText(activeBank.accountNumber).catch(() => {});
                          setSelectedPayApp(appName);
                        }}
                        className={cls}
                      >
                        {appName}
                      </a>
                    );
                  }
                  return (
                    <button
                      key={appName}
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeBank.accountNumber).catch(() => {});
                        setSelectedPayApp(appName);
                      }}
                      className={cls}
                    >
                      {appName}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={!selectedPayApp}
              onClick={() => {
                setHasPaidViaGoPay(true);
                setShowGoPayModal(false);
                setStep('prove');
              }}
              className={`w-full py-3 rounded-xl text-xs font-semibold transition-colors ${
                selectedPayApp
                  ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
            >
              {selectedPayApp
                ? `I Paid ₹${price} via ${selectedPayApp} → Upload Proof`
                : 'Select an app above after paying'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
