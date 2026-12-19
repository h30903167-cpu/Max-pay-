import React from 'react';

export function MaxPayIcon({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="10" fill="#0B66FF" />
      {/* Bold M with dynamic signal/wave arcs matching MaxPay icon */}
      <path
        d="M8.5 27.5L13 13.5L19.2 22.8L25.5 13.5L29.5 26.5"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M28.5 14.5C30.8 16.3 32 18.8 31.8 21.5"
        stroke="#BFDBFE"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M31.5 12.2C34.5 14.8 35.8 18.6 35.2 22.8"
        stroke="#DBEAFE"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IndiaFlagCircle({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="rounded-full shrink-0 border border-black/10"
      aria-label="INR"
    >
      <clipPath id="in-flag-clip">
        <circle cx="12" cy="12" r="12" />
      </clipPath>
      <g clipPath="url(#in-flag-clip)">
        <rect x="0" y="0" width="24" height="8" fill="#FF9933" />
        <rect x="0" y="8" width="24" height="8" fill="#FFFFFF" />
        <rect x="0" y="16" width="24" height="8" fill="#138808" />
        <circle cx="12" cy="12" r="2.7" fill="none" stroke="#000080" strokeWidth="1" />
        <circle cx="12" cy="12" r="0.7" fill="#000080" />
      </g>
    </svg>
  );
}

export function AgentAvatarSvg({ size = 54 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="rounded-full shrink-0 border-2 border-sky-200 bg-[#0A3D6B]"
      aria-hidden="true"
    >
      <circle cx="32" cy="32" r="32" fill="#083663" />
      <circle cx="32" cy="32" r="27" fill="none" stroke="#38BDF8" strokeWidth="1.5" strokeOpacity="0.45" />
      {/* Suit shoulders */}
      <path d="M14 58C16 46 23 41 32 41C41 41 48 46 50 58" fill="#1E293B" />
      <path d="M26 41L32 52L38 41" fill="#F8FAFC" />
      <path d="M31 44L32 54L33 44Z" fill="#EF4444" />
      {/* Stylized red-silhouette head & white hair matching Agent Hub avatar */}
      <path
        d="M23 27C23 20 27 16 33 16C39 16 42 20 42 27C42 33 38 38 32 38C26 38 23 33 23 27Z"
        fill="#E11D48"
      />
      <path
        d="M22 25C22 17 28 13 35 14C40 15 43 19 42 24C39 20 33 20 28 21C25 22 24 24 22 25Z"
        fill="#F1F5F9"
      />
    </svg>
  );
}

export function HomePromoIllustration() {
  return (
    <svg
      viewBox="0 0 420 150"
      className="w-full h-full object-cover"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="mp-promo-bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#051F52" />
          <stop offset="55%" stopColor="#0A45A6" />
          <stop offset="100%" stopColor="#0E74D0" />
        </linearGradient>
      </defs>
      <rect width="420" height="150" fill="url(#mp-promo-bg)" />
      {/* Subtle upward chart bars */}
      <rect x="245" y="95" width="10" height="45" rx="2" fill="#38BDF8" opacity="0.2" />
      <rect x="262" y="78" width="10" height="62" rx="2" fill="#38BDF8" opacity="0.25" />
      <rect x="279" y="58" width="10" height="82" rx="2" fill="#38BDF8" opacity="0.3" />
      <rect x="296" y="38" width="10" height="102" rx="2" fill="#38BDF8" opacity="0.35" />
      {/* Floating Rupee Coins */}
      <circle cx="242" cy="36" r="11" fill="#FBBF24" opacity="0.9" />
      <text x="242" y="40" textAnchor="middle" fontSize="11" fontWeight="800" fill="#78350F">₹</text>
      <circle cx="352" cy="24" r="10" fill="#FBBF24" opacity="0.9" />
      <text x="352" y="28" textAnchor="middle" fontSize="10" fontWeight="800" fill="#78350F">₹</text>
      {/* Indian flag wave ribbon on right */}
      <path d="M350 95C375 78 395 72 420 75V102C395 99 375 105 350 120Z" fill="#FF9933" opacity="0.95" />
      <path d="M350 110C375 93 395 87 420 90V116C395 113 375 119 350 134Z" fill="#FFFFFF" opacity="0.95" />
      <path d="M350 124C375 107 395 101 420 104V150H350Z" fill="#138808" opacity="0.95" />
      {/* Agent holding phone */}
      <circle cx="318" cy="46" r="14" fill="#FDBA74" />
      <path d="M304 44C304 34 312 28 320 29C327 30 332 36 332 45C328 40 315 38 304 44Z" fill="#1E293B" />
      <path d="M294 95C294 74 305 63 318 63C331 63 342 74 342 95V150H294Z" fill="#F59E0B" />
      {/* Smartphone */}
      <rect x="266" y="64" width="32" height="54" rx="5" fill="#0F172A" stroke="#93C5FD" strokeWidth="1.5" />
      <rect x="270" y="70" width="24" height="40" rx="2" fill="#E0F2FE" />
      <circle cx="282" cy="88" r="7" fill="#16A34A" />
      <path d="M279 88L281 90L286 85" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {/* Verified Shield */}
      <path d="M342 92L356 86L370 92V106C370 116 363 123 356 126C349 123 342 116 342 106V92Z" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1.8" />
      <path d="M351 106L355 110L362 101" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RegisterHeaderIllustration() {
  return (
    <svg
      viewBox="0 0 180 120"
      className="w-40 h-28 shrink-0"
      aria-hidden="true"
    >
      {/* Isometric phone */}
      <path d="M40 70L100 40L155 68L95 98Z" fill="#E0E7FF" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M40 70V77L95 105L155 75V68L95 98Z" fill="#93C5FD" />
      {/* Coin */}
      <circle cx="88" cy="40" r="22" fill="#F59E0B" stroke="#FDE68A" strokeWidth="2.5" />
      <circle cx="88" cy="40" r="16" fill="none" stroke="#FEF3C7" strokeWidth="1.5" />
      <text x="88" y="46" textAnchor="middle" fontSize="18" fontWeight="800" fill="#78350F">₹</text>
      {/* Verified badge */}
      <rect x="115" y="20" width="38" height="44" rx="8" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2" />
      <path d="M126 36L132 42L144 29" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="121" y="49" width="26" height="9" rx="3" fill="#FFFFFF" />
      <text x="134" y="56" textAnchor="middle" fontSize="6" fontWeight="800" fill="#1D4ED8">VERIFIED</text>
    </svg>
  );
}

export function UpiQrModalSvg({ inviteCode }: { inviteCode: string }) {
  const seed = `maxpay-${inviteCode}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const size = 15;
  const cells = Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) => {
      const tl = r < 5 && c < 5;
      const tr = r < 5 && c >= size - 5;
      const bl = r >= size - 5 && c < 5;
      if (tl || tr || bl) {
        const lr = r >= size - 5 ? r - (size - 5) : r;
        const lc = c >= size - 5 ? c - (size - 5) : c;
        return lr === 0 || lr === 4 || lc === 0 || lc === 4 || (lr === 2 && lc === 2);
      }
      return ((hash >>> ((r * 5 + c * 3) % 24)) + r + c) % 2 === 0;
    })
  );

  return (
    <svg viewBox="0 0 170 170" className="w-44 h-44 bg-white p-2 rounded-xl border border-slate-200">
      <rect width="170" height="170" fill="#FFFFFF" />
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? (
            <rect key={`${r}-${c}`} x={10 + c * 10} y={10 + r * 10} width="8.5" height="8.5" rx="1.5" fill="#0F172A" />
          ) : null
        )
      )}
    </svg>
  );
}
