import React from 'react';
import {
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Gift,
  Globe,
  History,
  Info,
  Link2,
  ReceiptText,
  SlidersHorizontal,
  Volume2,
  Zap,
} from 'lucide-react';
import { UPDATES_AND_GUIDES } from '../data/maxpayData';
import {
  AppTab,
  GuideArticle,
  MaxPayAccount,
  MaxPayOrder,
  PublicSiteConfig,
} from '../types/maxpay';
import {
  HomePromoIllustration,
  IndiaFlagCircle,
  MaxPayIcon,
} from './MaxPayLogo';

interface HomeViewProps {
  account: MaxPayAccount;
  orders: MaxPayOrder[];
  publicConfig?: PublicSiteConfig | null;
  onNavigate: (tab: AppTab) => void;
  onToggleAutoSell: () => void;
  onToggleSellFaster: () => void;
  onOpenSellSet: () => void;
  onOpenHistoryFilter: (filter: 'all' | 'buy' | 'sell') => void;
  onOpenGuide: (article: GuideArticle) => void;
  onOpenAllGuides: () => void;
  onOpenNoticeModal: () => void;
  onOpenSellModal: () => void;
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

export function HomeView({
  account,
  orders,
  publicConfig,
  onNavigate,
  onToggleAutoSell,
  onToggleSellFaster,
  onOpenSellSet,
  onOpenHistoryFilter,
  onOpenGuide,
  onOpenAllGuides,
  onOpenNoticeModal,
  onOpenSellModal,
}: HomeViewProps) {
  const settings = publicConfig?.settings;
  const siteName = settings?.siteName?.trim() || 'MaxPay';
  const siteTagline = settings?.siteTagline?.trim() || 'NEXT-GEN UPI AGENT HUB';
  const tokenName = settings?.tokenName?.trim() || 'IToken';
  const usdtRate =
    settings?.usdtRate && settings.usdtRate > 0 ? settings.usdtRate : 108.2;
  const defaultRewardPct =
    settings?.defaultRewardPct && settings.defaultRewardPct > 0
      ? settings.defaultRewardPct
      : 3.5;
  const dailyTarget =
    settings?.dailyTarget && settings.dailyTarget > 0 ? settings.dailyTarget : 5000;
  const dailyBonus =
    settings?.dailyBonus && settings.dailyBonus >= 0 ? settings.dailyBonus : 210;
  const appLink = isSafeHttpUrl(settings?.appLink) ? settings!.appLink.trim() : '';
  const appButtonLabel =
    settings?.appButtonLabel?.trim() || 'Download Official App';
  const appVersion = settings?.appVersion?.trim() || '3.0.0';

  const activeWebsites = (publicConfig?.websites || []).filter((w) => w.active);
  const homeNotices = activeWebsites.filter(
    (w) => w.category === 'Home Banner / Notice'
  );
  const publishedAppLinks = activeWebsites.filter(
    (w) => w.category === 'App Download Link' && isSafeHttpUrl(w.url)
  );
  const publishedGuides = activeWebsites.filter(
    (w) => w.category === 'Update / Guide'
  );
  const customCards = activeWebsites.filter(
    (w) => w.category === 'Custom Website Card'
  );

  const dailyTargetLabel =
    dailyTarget >= 1000
      ? `₹${(dailyTarget / 1000).toFixed(dailyTarget % 1000 === 0 ? 0 : 1)}K`
      : `₹${dailyTarget}`;
  const milestonePct = Math.min(100, (account.dailyBuyProgress / dailyTarget) * 100);

  return (
    <div className="space-y-4">
      {/* Mobile / Top Identity Header matching Screenshot */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-3">
          <MaxPayIcon size={38} />
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold text-[#0F172A] tracking-tight">{siteName}</span>
              <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#E0F2FE] text-[#0284C7] rounded">
                PRO
              </span>
            </div>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              Agent ID {account.agentId}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-emerald-200 text-[#059669] text-[11px] font-bold shadow-2xs">
          <span className="w-2 h-2 rounded-full bg-[#10B981]" />
          <span>LIVE READY</span>
        </div>
      </div>

      {/* Top Desktop Grid: Promo Banner + Gold Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-6 space-y-4">
          {/* Promo Banner */}
          <div className="relative rounded-2xl overflow-hidden shadow-sm h-36 sm:h-40 bg-[#072B73]">
            <HomePromoIllustration />
            <div className="absolute inset-0 bg-gradient-to-r from-[#041944]/95 via-[#072B73]/80 to-transparent p-4 sm:p-5 flex flex-col justify-between">
              <div className="inline-flex items-center px-2.5 py-1 rounded-full bg-white/10 border border-white/20 text-[10px] font-bold tracking-wider text-sky-200 w-fit uppercase">
                {siteTagline}
              </div>
              <div className="max-w-[70%] space-y-1">
                <h2 className="text-base sm:text-lg font-bold text-white leading-snug">
                  {siteName} UPI Native Engine • Live Orders
                </h2>
                <p className="text-xs text-sky-100/90">
                  Buy Orders ₹500 to ₹{dailyTarget.toLocaleString('en-IN')} • {defaultRewardPct.toFixed(1)}% Base Reward
                </p>
              </div>
            </div>
          </div>

          {/* Gold Satin My IToken Card */}
          <div
            className="relative rounded-[22px] p-5 border border-[#DFC79A] shadow-sm overflow-hidden"
            style={{
              background:
                'linear-gradient(135deg, #F6E9CD 0%, #E7CE9C 42%, #F3E2BD 72%, #DFBE82 100%)',
            }}
          >
            {/* Subtle embossed coin watermark circles */}
            <div
              className="absolute right-10 top-14 w-24 h-24 rounded-full border-2 border-[#B38E4F]/20 flex items-center justify-center text-4xl font-bold text-[#9A7538]/15 pointer-events-none select-none"
              aria-hidden="true"
            >
              C
            </div>
            <div
              className="absolute left-20 bottom-14 w-16 h-16 rounded-full border-2 border-[#B38E4F]/20 flex items-center justify-center text-2xl font-bold text-[#9A7538]/15 pointer-events-none select-none"
              aria-hidden="true"
            >
              G
            </div>

            <div className="relative z-10 space-y-4">
              {/* Row 1: India Flag + My IToken + Rate Badge */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IndiaFlagCircle size={24} />
                  <span className="text-base font-bold text-[#3B2606]">My {tokenName}</span>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#9E7B43]/18 text-[11px] font-semibold text-[#4A320C] tabular-nums">
                  1 Rs = 1 {tokenName} • USDT ≈ {usdtRate}
                </span>
              </div>

              {/* Row 2: Available Balance + Buy Now Button */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#6B4E1B] font-medium">Available Balance</p>
                  <p className="text-3xl sm:text-4xl font-bold font-mono text-[#231704] tabular-nums tracking-tight mt-0.5">
                    {account.balance.toFixed(2)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('buy')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B2241] hover:bg-[#13325C] text-white text-sm font-bold shadow-sm transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="text-sky-400 font-bold">₹</span>
                  <span>Buy Now</span>
                </button>
              </div>

              {/* Row 3: Today Profit + Base Reward + Buy History */}
              <div className="flex items-end justify-between gap-2 pt-1">
                <div className="flex items-center gap-6">
                  <div>
                    <p className="text-[11px] text-[#6B4E1B]">Today Profit</p>
                    <p className="text-lg font-mono font-semibold text-[#231704] tabular-nums">
                      +{account.todayProfit.toFixed(2)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#6B4E1B]">Base Reward</p>
                    <p className="text-lg font-mono font-semibold text-[#231704] tabular-nums">
                      {account.baseRewardPct.toFixed(1)}%
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenHistoryFilter('buy')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FDF7EA]/90 border border-[#7C5A22]/50 text-xs font-semibold text-[#2E1E05] hover:bg-white transition-colors whitespace-nowrap shrink-0"
                >
                  <ReceiptText className="w-3.5 h-3.5" />
                  <span>Buy History</span>
                </button>
              </div>

              {/* Row 4: Sell Faster | Link UPI | Sell Set */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={onToggleSellFaster}
                  className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors ${
                    account.sellFasterEnabled
                      ? 'bg-[#0B2241] text-white'
                      : 'bg-[#B29157]/25 hover:bg-[#B29157]/35 text-[#2E1E05]'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span className="truncate">
                    {account.sellFasterEnabled ? 'Faster: ON' : 'Sell Faster'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('upi')}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-[#B29157]/25 hover:bg-[#B29157]/35 text-[#2E1E05] text-xs font-semibold transition-colors"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span className="truncate">Link UPI</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSellSet}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl bg-[#B29157]/25 hover:bg-[#B29157]/35 text-[#2E1E05] text-xs font-semibold transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="truncate">Sell Set</span>
                </button>
              </div>

              {/* Row 5: Auto Selling toggle + Sell Now + Sell History */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onToggleAutoSell}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    account.autoSelling
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-[#B29157]/25 hover:bg-[#B29157]/35 text-[#2E1E05]'
                  }`}
                >
                  Auto Selling: {account.autoSelling ? 'ON' : 'OFF'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenSellModal}
                    className="px-3.5 py-2 rounded-xl bg-[#0B2241] hover:bg-[#13325C] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    Sell Now
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenHistoryFilter('sell')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FDF7EA]/90 border border-[#7C5A22]/50 text-xs font-semibold text-[#2E1E05] hover:bg-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Sell History</span>
                  </button>
                </div>
              </div>

              {/* Row 6: Auto Sell Notice */}
              <button
                type="button"
                onClick={onOpenNoticeModal}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-[#B29157]/20 hover:bg-[#B29157]/30 text-[11px] text-[#3B2606] text-left transition-colors"
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Auto Sell Notice: Orders automatically sell within 12 hours when enabled.
                </span>
              </button>
            </div>
          </div>

          {/* Bonus Progress Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-900">
                <Gift className="w-4 h-4 text-[#EA580C] shrink-0" />
                <span>
                  ₹{dailyTarget.toLocaleString('en-IN')} Buy → +{dailyBonus} Bonus {tokenName}
                </span>
              </div>
              <span className="text-xs font-mono font-bold text-[#EA580C] tabular-nums">
                ₹{account.dailyBuyProgress.toLocaleString('en-IN')} / {dailyTargetLabel}
              </span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#EA580C] rounded-full transition-all"
                style={{ width: `${milestonePct}%` }}
              />
            </div>
          </div>

          {/* Ticker Notice */}
          <button
            type="button"
            onClick={onOpenNoticeModal}
            className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-slate-300 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Volume2 className="w-4 h-4 text-[#0284C7] shrink-0" />
              <span className="text-xs text-slate-800 truncate">
                Orders ₹500–₹{dailyTarget.toLocaleString('en-IN')} at {defaultRewardPct.toFixed(1)}%+ Reward • +{dailyBonus} Bonus {tokenName}
              </span>
            </div>
            <Info className="w-4 h-4 text-slate-500 shrink-0" />
          </button>

          {/* Admin-published App Download Link */}
          {(appLink || publishedAppLinks.length > 0) && (
            <div className="space-y-2">
              {appLink && (
                <a
                  href={appLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-[#0B2241] hover:bg-[#13325C] text-white rounded-2xl px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Download className="w-4 h-4 text-sky-300 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{appButtonLabel}</p>
                      <p className="text-[11px] text-sky-200 truncate">
                        {siteName} v{appVersion}
                      </p>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 text-sky-300 shrink-0" />
                </a>
              )}
              {publishedAppLinks.map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-white border border-slate-200 hover:border-[#0B74FF]/50 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Download className="w-4 h-4 text-[#0B74FF] shrink-0" />
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {item.name}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-[#0B74FF] shrink-0 inline-flex items-center gap-1">
                    <span>{item.tagText || 'Download'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </span>
                </a>
              ))}
            </div>
          )}

          {/* Admin-published Home Banner / Notice items */}
          {homeNotices.map((notice) => {
            const hasSafeUrl = isSafeHttpUrl(notice.url);
            const content = (
              <div className="w-full bg-sky-50 border border-sky-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-left">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Volume2 className="w-4 h-4 text-[#0284C7] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0C4A6E] truncate">
                      {notice.name}
                    </p>
                    {notice.tagText && (
                      <p className="text-[10px] font-bold text-[#0284C7] uppercase mt-0.5">
                        {notice.tagText}
                      </p>
                    )}
                  </div>
                </div>
                {hasSafeUrl && (
                  <ExternalLink className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                )}
              </div>
            );
            return hasSafeUrl ? (
              <a
                key={notice.id}
                href={notice.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block"
              >
                {content}
              </a>
            ) : (
              <div key={notice.id}>{content}</div>
            );
          })}
        </div>

        {/* Right Column on Desktop (Stacked cleanly on Mobile): Transaction History + Updates & Guides */}
        <div className="lg:col-span-6 space-y-4">
          {/* Transaction History */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">Transaction History</h2>
                <p className="text-xs font-mono text-[#D97706] tabular-nums mt-0.5">
                  Spent ₹{account.spentTotal.toLocaleString('en-IN')} • Bonus +{account.bonusTotal.toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenHistoryFilter('all')}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#0284C7] hover:underline whitespace-nowrap shrink-0"
              >
                <span>View All</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {orders.slice(0, 4).map((ord) => (
                <div
                  key={ord.id}
                  className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {ord.channel} • {ord.status}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Reward {ord.rewardPct}% • {ord.dateTime}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                      ₹ {ord.amount.toLocaleString('en-IN')}
                    </p>
                    <p
                      className={`text-xs font-semibold mt-0.5 ${
                        ord.status === 'Completed'
                          ? 'text-[#16A34A]'
                          : ord.status === 'Pending'
                          ? 'text-amber-600'
                          : 'text-[#DC2626]'
                      }`}
                    >
                      {ord.status}
                    </p>
                  </div>
                </div>
              ))}
              {orders.length === 0 && (
                <p className="py-4 text-xs text-slate-500 text-center">
                  No orders placed yet. Click Buy Now to create your first order.
                </p>
              )}
            </div>
          </div>

          {/* Updates & Guides */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Updates &amp; Guides</h2>
              <button
                type="button"
                onClick={onOpenAllGuides}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#0284C7] hover:underline"
              >
                <span>All</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {publishedGuides.map((pg) => {
                const hasSafeUrl = isSafeHttpUrl(pg.url);
                const row = (
                  <div className="w-full py-3 first:pt-1 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 rounded-lg px-1 -mx-1 transition-colors">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {pg.name}
                      </p>
                      <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                        {pg.addedAt}
                      </p>
                    </div>
                    <span className="px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-xs font-semibold text-[#0284C7] shrink-0 inline-flex items-center gap-1">
                      <span>{pg.tagText || 'Guide'}</span>
                      {hasSafeUrl && <ExternalLink className="w-3 h-3" />}
                    </span>
                  </div>
                );
                return hasSafeUrl ? (
                  <a
                    key={pg.id}
                    href={pg.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block"
                  >
                    {row}
                  </a>
                ) : (
                  <div key={pg.id}>{row}</div>
                );
              })}
              {UPDATES_AND_GUIDES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onOpenGuide(g)}
                  className="w-full py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 rounded-lg px-1 -mx-1 transition-colors"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-900">{g.title}</p>
                    <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                      {g.dateTime}
                    </p>
                  </div>
                  <span className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-[#0284C7] shrink-0">
                    {g.category}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Admin-published Custom Website Cards */}
          {customCards.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#0B74FF]" />
                <h2 className="text-base font-bold text-slate-900">Featured Links</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {customCards.map((card) => {
                  const hasSafeUrl = isSafeHttpUrl(card.url);
                  const body = (
                    <div className="p-3.5 rounded-xl border border-slate-200 hover:border-[#0B74FF]/50 hover:bg-slate-50/60 transition-colors flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {card.name}
                        </p>
                        {card.tagText && (
                          <p className="text-[11px] text-[#0284C7] font-medium mt-0.5 truncate">
                            {card.tagText}
                          </p>
                        )}
                      </div>
                      {hasSafeUrl && (
                        <ExternalLink className="w-3.5 h-3.5 text-[#0B74FF] shrink-0" />
                      )}
                    </div>
                  );
                  return hasSafeUrl ? (
                    <a
                      key={card.id}
                      href={card.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {body}
                    </a>
                  ) : (
                    <div key={card.id}>{body}</div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
