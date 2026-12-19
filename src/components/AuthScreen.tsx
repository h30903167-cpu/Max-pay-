import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Lock,
  RotateCw,
  Smartphone,
  X,
} from 'lucide-react';
import { INITIAL_ACCOUNT, PRIVACY_AGREEMENT_TEXT } from '../data/maxpayData';
import { AccountBundle, loginViaApi, registerViaApi } from '../lib/api';
import { hashPasswordLocal } from '../lib/maxpayEngine';
import { LinkedUpi, MaxPayAccount, RegisteredAccount } from '../types/maxpay';
import { MaxPayIcon, RegisterHeaderIllustration } from './MaxPayLogo';

interface AuthScreenProps {
  savedPhone: string;
  savedPassword: string;
  registeredAccounts: RegisteredAccount[];
  onLoginSuccess: (
    phone: string,
    password: string,
    savePass: boolean,
    remoteBundle?: AccountBundle
  ) => void;
  onRegisterSuccess: (payload: {
    phone: string;
    passwordHash: string;
    agentId: string;
    inviteCode: string;
    invitedBy: string;
    upiId: string;
    initialUpis: LinkedUpi[];
    account: MaxPayAccount;
  }) => void;
  onOpenAdmin?: () => void;
}

function getInviteCodeFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const hashMatch = window.location.hash.match(/#\/rs\/([A-Za-z0-9_-]+)/);
  if (hashMatch?.[1]) return hashMatch[1];
  const params = new URLSearchParams(window.location.search);
  return params.get('invite') || params.get('code') || '';
}

export function AuthScreen({
  savedPhone,
  savedPassword,
  registeredAccounts,
  onLoginSuccess,
  onRegisterSuccess,
  onOpenAdmin,
}: AuthScreenProps) {
  const initialInviteCode = useMemo(() => getInviteCodeFromUrl(), []);
  const [mode, setMode] = useState<'login' | 'register'>(() =>
    initialInviteCode ? 'register' : 'login'
  );

  // Login state
  const [loginPhone, setLoginPhone] = useState(savedPhone || '');
  const [loginPass, setLoginPass] = useState(
    savedPassword && savedPassword !== '••••••' && savedPassword !== '123456'
      ? savedPassword
      : ''
  );
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [savePassword, setSavePassword] = useState(true);
  const [agreePrivacy, setAgreePrivacy] = useState(true);
  const [loginError, setLoginError] = useState('');
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotResetDone, setForgotResetDone] = useState(false);

  // Register state
  const [regPhone, setRegPhone] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regUpi, setRegUpi] = useState('');
  const [regInvite, setRegInvite] = useState(initialInviteCode);
  const [showRegPass, setShowRegPass] = useState(false);
  const [regError, setRegError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Interactive Puzzle Captcha state (0 to 100 percentage)
  const [captchaSeed, setCaptchaSeed] = useState(1);
  const [targetPct, setTargetPct] = useState(56);
  const [sliderPct, setSliderPct] = useState(4);
  const [captchaVerified, setCaptchaVerified] = useState(false);

  const captchaShapes = useMemo(() => {
    const colors = ['#93C5FD', '#86EFAC', '#FDE047', '#F9A8D4', '#A5F3FC'];
    const lines = ['#F87171', '#38BDF8', '#4ADE80', '#FBBF24', '#C084FC'];
    return {
      circles: Array.from({ length: 12 }, (_, i) => ({
        cx: ((i * 37 + captchaSeed * 19) % 92) + 4,
        cy: ((i * 29 + captchaSeed * 13) % 76) + 12,
        r: 8 + ((i + captchaSeed) % 12),
        fill: colors[(i + captchaSeed) % colors.length],
      })),
      lines: Array.from({ length: 8 }, (_, i) => ({
        x1: ((i * 17 + captchaSeed * 11) % 85) + 5,
        y1: ((i * 23 + captchaSeed * 7) % 85) + 5,
        x2: ((i * 41 + captchaSeed * 29) % 90) + 5,
        y2: ((i * 31 + captchaSeed * 17) % 85) + 10,
        stroke: lines[(i + captchaSeed) % lines.length],
      })),
    };
  }, [captchaSeed]);

  const normalizePhoneInput = (raw: string): string => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) {
      digits = digits.slice(2);
    } else if (digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }
    return digits.slice(0, 10);
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setLoginError('');
    setRegError('');
    setMode(nextMode);
  };

  const refreshCaptcha = () => {
    const nextSeed = captchaSeed + 1;
    setCaptchaSeed(nextSeed);
    setTargetPct(38 + ((nextSeed * 19) % 44)); // 38% to 81%
    setSliderPct(4);
    setCaptchaVerified(false);
  };

  const handleSliderChange = (val: number) => {
    if (captchaVerified) return;
    setSliderPct(val);
    if (Math.abs(val - targetPct) <= 8) {
      setCaptchaVerified(true);
      setSliderPct(targetPct);
      setRegError('');
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setLoginError('');
    const cleanPhone = loginPhone.trim();
    if (!/^\d{10}$/.test(cleanPhone)) {
      setLoginError('Please enter a valid 10-digit phone number.');
      return;
    }
    if (loginPass.trim().length < 4) {
      setLoginError('Please enter your password.');
      return;
    }
    if (!agreePrivacy) {
      setLoginError('Please agree to the User Privacy Agreement to continue.');
      return;
    }

    setIsSubmitting(true);
    try {
      const apiRes = await loginViaApi({
        phone: cleanPhone,
        password: loginPass,
      });
      if (apiRes.configured) {
        if (!apiRes.ok) {
          setLoginError(apiRes.error);
          return;
        }
        onLoginSuccess(cleanPhone, loginPass, savePassword, apiRes.bundle);
        return;
      }

      const existing = registeredAccounts.find((acc) => acc.phone === cleanPhone);
      if (!existing) {
        setLoginError('Account not found. Please register first.');
        return;
      }
      const hashed = await hashPasswordLocal(loginPass);
      const matchesHash = existing.passwordHash
        ? existing.passwordHash === hashed
        : existing.password === loginPass;
      if (!matchesHash) {
        setLoginError('Incorrect password. Please check and try again.');
        return;
      }
      onLoginSuccess(cleanPhone, loginPass, savePassword);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setRegError('');
    const cleanPhone = regPhone.trim();
    if (!/^\d{10}$/.test(cleanPhone)) {
      setRegError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (regPass.length < 6) {
      setRegError('Password must be at least 6 characters.');
      return;
    }
    if (regPass !== regConfirm) {
      setRegError('Password and Confirm Password do not match.');
      return;
    }
    if (!regUpi.includes('@') || regUpi.trim().length < 5) {
      setRegError('Enter a valid UPI ID (e.g. 98xxxx@ybl).');
      return;
    }
    if (!captchaVerified) {
      setRegError('Please drag the puzzle piece to fit the gap first.');
      return;
    }

    setIsSubmitting(true);
    try {
      const cleanUpi = regUpi.trim();
      const cleanInvite = regInvite.trim();
      const newAgentId = String(
        232000000 + Math.floor(10000 + Math.random() * 89999)
      );
      const personalInviteCode = Math.random().toString(36).slice(2, 10);
      const todayDate = new Date().toISOString().slice(0, 10);
      const baseTs = Date.now();

      const newAccount: MaxPayAccount = {
        ...INITIAL_ACCOUNT,
        phone: cleanPhone,
        password: '',
        agentId: newAgentId,
        upiId: cleanUpi,
        inviteCode: personalInviteCode,
        invitedBy: cleanInvite,
      };

      const initialUpis: LinkedUpi[] = cleanUpi
        ? [
            {
              id: `UPI-${baseTs}-buy`,
              upiId: cleanUpi,
              channelType: 'buy',
              label: 'Primary UPI',
              active: true,
              addedAt: todayDate,
            },
            {
              id: `UPI-${baseTs}-sell`,
              upiId: cleanUpi,
              channelType: 'sell',
              label: 'Primary UPI',
              active: true,
              addedAt: todayDate,
            },
          ]
        : [];

      const apiRes = await registerViaApi({
        phone: cleanPhone,
        password: regPass,
        upiId: cleanUpi,
        invitedBy: cleanInvite,
      });
      if (apiRes.configured) {
        if (!apiRes.ok) {
          setRegError(apiRes.error);
          return;
        }
        onRegisterSuccess({
          phone: cleanPhone,
          passwordHash: '',
          agentId: apiRes.bundle.account.agentId,
          inviteCode: apiRes.bundle.account.inviteCode,
          invitedBy: apiRes.bundle.account.invitedBy,
          upiId: apiRes.bundle.account.upiId,
          initialUpis: apiRes.bundle.linkedUpis,
          account: apiRes.bundle.account,
        });
        return;
      }

      if (registeredAccounts.some((acc) => acc.phone === cleanPhone)) {
        setRegError('This phone number is already registered. Please login.');
        return;
      }

      const passwordHash = await hashPasswordLocal(regPass);
      onRegisterSuccess({
        phone: cleanPhone,
        passwordHash,
        agentId: newAgentId,
        inviteCode: personalInviteCode,
        invitedBy: cleanInvite,
        upiId: cleanUpi,
        initialUpis,
        account: newAccount,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (mode === 'register') {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex flex-col items-center justify-start sm:justify-center sm:py-6">
        <div className="w-full max-w-[440px] bg-[#F5F7FA] sm:bg-white sm:rounded-3xl sm:shadow-xl sm:border sm:border-slate-200 overflow-hidden">
          {/* Gradient Header matching Screenshot */}
          <div className="bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] text-white px-5 pt-5 pb-6 relative">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="p-1.5 -ml-1.5 rounded-lg hover:bg-white/15 transition-colors mb-2 inline-flex items-center"
              aria-label="Back to login"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h1 className="text-3xl font-bold tracking-tight lowercase">welcome</h1>
                <p className="text-xs text-indigo-100 mt-1.5">
                  Create your MaxPay Agent account
                </p>
              </div>
              <RegisterHeaderIllustration />
            </div>
          </div>

          <form onSubmit={handleRegisterSubmit} className="p-5 space-y-4">
            {/* Grouped Form Fields matching Screenshot */}
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
              <div className="flex items-center px-4 py-3.5 gap-3">
                <label htmlFor="reg-phone" className="w-24 text-sm font-medium text-slate-800 shrink-0">
                  Phone
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  maxLength={13}
                  value={regPhone}
                  onChange={(e) => {
                    setRegPhone(normalizePhoneInput(e.target.value));
                    setRegError('');
                  }}
                  placeholder="Enter phone number"
                  className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none font-mono tabular-nums"
                />
              </div>

              <div className="flex items-center px-4 py-3.5 gap-3">
                <label htmlFor="reg-pass" className="w-24 text-sm font-medium text-slate-800 shrink-0">
                  Password
                </label>
                <input
                  id="reg-pass"
                  type={showRegPass ? 'text' : 'password'}
                  value={regPass}
                  onChange={(e) => setRegPass(e.target.value)}
                  placeholder="Enter password"
                  className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowRegPass((v) => !v)}
                  className="text-slate-400 hover:text-slate-600"
                  aria-label="Toggle password visibility"
                >
                  {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center px-4 py-3.5 gap-3">
                <label htmlFor="reg-confirm" className="w-24 text-sm font-medium text-slate-800 shrink-0">
                  Confirm
                </label>
                <input
                  id="reg-confirm"
                  type={showRegPass ? 'text' : 'password'}
                  value={regConfirm}
                  onChange={(e) => setRegConfirm(e.target.value)}
                  placeholder="Password, Again"
                  className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowRegPass((v) => !v)}
                  className="text-slate-400 hover:text-slate-600"
                  aria-label="Toggle confirm password visibility"
                >
                  {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center px-4 py-3.5 gap-3">
                <label htmlFor="reg-upi" className="w-24 text-sm font-medium text-slate-800 shrink-0">
                  UPI ID
                </label>
                <input
                  id="reg-upi"
                  type="text"
                  value={regUpi}
                  onChange={(e) => setRegUpi(e.target.value)}
                  placeholder="Enter UPI ID (e.g. 98xxxx@ybl)"
                  className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center px-4 py-3.5 gap-3">
                <label htmlFor="reg-invite" className="w-24 text-sm font-medium text-slate-800 shrink-0">
                  Invitercode
                </label>
                <input
                  id="reg-invite"
                  type="text"
                  value={regInvite}
                  onChange={(e) => setRegInvite(e.target.value)}
                  placeholder="Enter invite code (Optional)"
                  className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            </div>

            {/* Interactive Slider Verification */}
            <div className="space-y-2.5 pt-1">
              <p className="text-sm font-medium text-slate-800">
                Slider verification <span className="text-red-500">*</span>
              </p>

              <div className="relative h-32 rounded-2xl border border-slate-200 bg-white overflow-hidden select-none">
                <svg viewBox="0 0 360 120" className="w-full h-full" preserveAspectRatio="none">
                  <rect width="360" height="120" fill="#FAFCFF" />
                  {captchaShapes.circles.map((c, idx) => (
                    <circle
                      key={idx}
                      cx={`${c.cx}%`}
                      cy={`${c.cy}%`}
                      r={c.r}
                      fill={c.fill}
                      opacity="0.45"
                    />
                  ))}
                  {captchaShapes.lines.map((l, idx) => (
                    <line
                      key={idx}
                      x1={`${l.x1}%`}
                      y1={`${l.y1}%`}
                      x2={`${l.x2}%`}
                      y2={`${l.y2}%`}
                      stroke={l.stroke}
                      strokeWidth="2.5"
                      opacity="0.55"
                    />
                  ))}
                </svg>

                {/* Target recessed gap */}
                <div
                  className="absolute top-7 w-12 h-12 rounded-lg bg-slate-600/45 border-2 border-slate-500/70 shadow-inner"
                  style={{ left: `${targetPct}%`, transform: 'translateX(-50%)' }}
                />

                {/* Movable puzzle piece */}
                <div
                  className={`absolute top-6 w-14 h-14 rounded-xl bg-white border-2 shadow-md flex items-center justify-center transition-colors ${
                    captchaVerified ? 'border-[#16A34A]' : 'border-slate-300'
                  }`}
                  style={{ left: `${sliderPct}%`, transform: 'translateX(-50%)' }}
                >
                  <div
                    className={`w-8 h-8 rounded border-2 ${
                      captchaVerified ? 'border-[#16A34A]' : 'border-slate-500'
                    }`}
                  />
                </div>

                {/* Slide to fit caption */}
                <span
                  className={`absolute bottom-2 left-3 px-2.5 py-0.5 rounded text-[11px] font-semibold ${
                    captchaVerified
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-slate-800/80 text-white'
                  }`}
                >
                  {captchaVerified ? 'Verified ✓' : 'Slide to fit'}
                </span>

                {/* Refresh button */}
                <button
                  type="button"
                  onClick={refreshCaptcha}
                  className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 shadow-xs"
                  aria-label="Refresh verification puzzle"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              </div>

              {/* Slider control */}
              <div className="space-y-1">
                <input
                  type="range"
                  min={4}
                  max={92}
                  step={0.5}
                  value={sliderPct}
                  onChange={(e) => handleSliderChange(Number(e.target.value))}
                  aria-label="Drag puzzle piece horizontally to fit the gap"
                  className="w-full h-3 bg-slate-200 rounded-full appearance-none cursor-pointer accent-[#0B74FF]"
                />
                <p className="text-xs text-slate-500">
                  Drag the puzzle piece horizontally to fit the gap
                </p>
              </div>
            </div>

            {regError && (
              <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {regError}
              </p>
            )}

            <div className="text-right pt-1">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-sm font-medium text-[#0B74FF] hover:underline"
              >
                Already have an account, Go login
              </button>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 text-sm font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 rounded-xl transition-colors shadow-sm"
            >
              {isSubmitting ? 'Registering...' : 'Register'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // LOGIN SCREEN matching Screenshot
  return (
    <div className="min-h-screen bg-gradient-to-br from-[#64748B] via-[#475569] to-[#334155] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle atmospheric planet curve matching screenshot */}
      <div
        className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-white/10 blur-3xl pointer-events-none"
        aria-hidden="true"
      />
      <div
        className="absolute -bottom-48 -left-24 w-[460px] h-[460px] rounded-full bg-slate-200/10 blur-2xl pointer-events-none"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-[390px] bg-white rounded-[28px] shadow-2xl p-6 space-y-6">
        {/* Brand Header Card */}
        <div className="bg-white border border-slate-100 rounded-2xl shadow-sm px-5 py-4 flex items-center gap-3.5">
          <MaxPayIcon size={44} />
          <div>
            <h1 className="text-2xl font-bold text-[#0A57C2] leading-tight">MaxPay</h1>
            <p className="text-xs text-slate-500 mt-0.5">Agent Payment Gateway</p>
          </div>
        </div>

        <form onSubmit={handleLoginSubmit} className="space-y-4">
          {/* Phone Input */}
          <div className="flex items-center gap-3 px-3.5 py-3 rounded-xl border border-slate-200 bg-white focus-within:border-[#0B74FF] focus-within:ring-2 focus-within:ring-[#0B74FF]/15">
            <Smartphone className="w-4 h-4 text-[#0B74FF] shrink-0" />
            <input
              type="tel"
              maxLength={13}
              value={loginPhone}
              onChange={(e) => {
                setLoginPhone(normalizePhoneInput(e.target.value));
                setLoginError('');
              }}
              placeholder="Enter phone number"
              className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none font-mono tabular-nums"
            />
          </div>

          {/* Password Input */}
          <div className="flex items-center gap-3 px-3.5 py-3 rounded-xl border border-slate-200 bg-white focus-within:border-[#0B74FF] focus-within:ring-2 focus-within:ring-[#0B74FF]/15">
            <Lock className="w-4 h-4 text-[#0B74FF] shrink-0" />
            <input
              type={showLoginPass ? 'text' : 'password'}
              value={loginPass}
              onChange={(e) => {
                setLoginPass(e.target.value);
                setLoginError('');
              }}
              placeholder="Enter password"
              className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowLoginPass((v) => !v)}
              className="text-slate-400 hover:text-slate-600 shrink-0"
              aria-label="Toggle password visibility"
            >
              {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {/* Save Password + Forgot Password */}
          <div className="flex items-center justify-between text-xs pt-0.5">
            <button
              type="button"
              onClick={() => setSavePassword((v) => !v)}
              className="inline-flex items-center gap-2 text-[#0B74FF] font-medium"
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                  savePassword
                    ? 'bg-[#0B74FF] border-[#0B74FF] text-white'
                    : 'border-slate-300 bg-white'
                }`}
              >
                {savePassword && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </span>
              <span>Save Password</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setForgotPhone(loginPhone);
                setForgotError('');
                setForgotResetDone(false);
                setShowForgotModal(true);
              }}
              className="text-[#0B74FF] font-medium hover:underline"
            >
              Forgot password
            </button>
          </div>

          {loginError && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {loginError}
            </p>
          )}

          {/* Login CTA */}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 text-sm font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] disabled:opacity-60 rounded-xl transition-colors shadow-sm"
          >
            {isSubmitting ? 'Signing in...' : 'Login'}
          </button>

          {/* Privacy Agreement */}
          <div className="flex items-center justify-center gap-2 text-xs pt-1">
            <button
              type="button"
              onClick={() => setAgreePrivacy((v) => !v)}
              className="inline-flex items-center gap-2 text-slate-600"
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                  agreePrivacy
                    ? 'bg-[#0B74FF] border-[#0B74FF] text-white'
                    : 'border-slate-300 bg-white'
                }`}
              >
                {agreePrivacy && <Check className="w-2.5 h-2.5 stroke-[3]" />}
              </span>
              <span>Agree</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPrivacyModal(true)}
              className="text-[#0B74FF] underline font-medium"
            >
              &quot;User Privacy Agreement&quot;
            </button>
          </div>

          {/* Register Outline Button */}
          <button
            type="button"
            onClick={() => switchMode('register')}
            className="w-full py-3 text-xs font-semibold text-[#0B74FF] bg-white border border-slate-200 hover:border-[#0B74FF] rounded-xl transition-colors"
          >
            Don&apos;t have an account? Register
          </button>

          {onOpenAdmin && (
            <div className="text-center pt-0.5">
              <button
                type="button"
                onClick={onOpenAdmin}
                className="text-xs font-medium text-slate-500 hover:text-[#0B74FF] hover:underline transition-colors"
              >
                Admin Panel
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Privacy Agreement Modal */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">User Privacy Agreement</h3>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
              {PRIVACY_AGREEMENT_TEXT.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setAgreePrivacy(true);
                setShowPrivacyModal(false);
              }}
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
            >
              I Agree
            </button>
          </div>
        </div>
      )}

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Reset Agent Password</h3>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {forgotResetDone ? (
              <div className="space-y-3 text-xs text-slate-600">
                <p className="text-emerald-700 font-semibold">
                  Recovery request noted for +91 {forgotPhone}. Please message @MaxPay_Help_24x7 on Telegram with your registered phone number and Agent ID for password reset verification.
                </p>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
                >
                  Back to Login
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Enter your registered phone number to recover access.
                </p>
                <input
                  type="tel"
                  maxLength={13}
                  value={forgotPhone}
                  onChange={(e) => {
                    setForgotPhone(normalizePhoneInput(e.target.value));
                    setForgotError('');
                  }}
                  placeholder="10-digit phone number"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
                />
                {forgotError && (
                  <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                    {forgotError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!/^\d{10}$/.test(forgotPhone.trim())) {
                      setForgotError('Please enter a valid 10-digit registered phone number.');
                      return;
                    }
                    setForgotResetDone(true);
                  }}
                  className="w-full py-2.5 text-xs font-semibold text-white bg-[#0B74FF] rounded-xl"
                >
                  Submit Recovery Request
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
