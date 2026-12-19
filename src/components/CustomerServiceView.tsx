import React, { useState } from 'react';
import { ChevronLeft, Copy, ExternalLink, Send, X } from 'lucide-react';
import { CsrMessage, PublicSiteConfig } from '../types/maxpay';

interface CustomerServiceViewProps {
  messages: CsrMessage[];
  publicConfig?: PublicSiteConfig | null;
  onBack: () => void;
  onSendMessage: (text: string) => void;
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

interface TelegramTarget {
  title: string;
  username: string;
  tgUrl: string;
  tMeUrl: string;
  telegramMeUrl: string;
}

export function CustomerServiceView({
  messages,
  publicConfig,
  onBack,
  onSendMessage,
}: CustomerServiceViewProps) {
  const customSupportLinks = (publicConfig?.websites || []).filter(
    (w) =>
      w.active &&
      w.category === 'Support / Telegram Link' &&
      isSafeHttpUrl(w.url)
  );
  const [showLiveChat, setShowLiveChat] = useState(false);
  const [inputText, setInputText] = useState('');
  const [fallbackTarget, setFallbackTarget] = useState<TelegramTarget | null>(null);
  const [copiedText, setCopiedText] = useState('');

  const handleLaunchTelegram = (title: string, username: string) => {
    const cleanUser = username.replace(/^@/, '');
    const target: TelegramTarget = {
      title,
      username: `@${cleanUser}`,
      tgUrl: `tg://resolve?domain=${cleanUser}`,
      tMeUrl: `https://t.me/${cleanUser}`,
      telegramMeUrl: `https://telegram.me/${cleanUser}`,
    };

    try {
      navigator.clipboard?.writeText(target.tMeUrl);
    } catch {
      // Ignore clipboard errors in restricted frames
    }

    // Let native <a href="tg://..."> trigger directly; show fallback sheet if still visible
    setTimeout(() => {
      if (document.visibilityState === 'visible') {
        setFallbackTarget(target);
      }
    }, 550);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    onSendMessage(inputText.trim());
    setInputText('');
  };

  return (
    <div className="space-y-4">
      {/* Header matching Screenshot */}
      <div className="flex items-center justify-between px-1 py-1">
        <button
          type="button"
          onClick={onBack}
          className="p-2 -ml-2 rounded-xl text-slate-800 hover:bg-white transition-colors"
          aria-label="Go back"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-bold text-slate-900">Customer Service</h1>
        <div className="w-9" />
      </div>

      {/* 3 Support Channels matching Screenshot */}
      <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#0088CC] text-white flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 -ml-0.5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-medium text-slate-900">
                MaxPay Telegram Channel
              </p>
              <p className="text-xs text-[#0284C7] truncate mt-0.5">
                https://t.me/max_pay1
              </p>
            </div>
          </div>
          <a
            href="tg://resolve?domain=max_pay1"
            onClick={() => handleLaunchTelegram('MaxPay Telegram Channel', 'max_pay1')}
            className="px-5 py-2 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold transition-colors shrink-0 inline-flex items-center justify-center"
          >
            Go
          </a>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#0088CC] text-white flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 -ml-0.5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-medium text-slate-900">
                MaxPay 24×7 Help Desk
              </p>
              <p className="text-xs text-[#0284C7] truncate mt-0.5">
                @MaxPay_Help_24x7
              </p>
            </div>
          </div>
          <a
            href="tg://resolve?domain=MaxPay_Help_24x7"
            onClick={() =>
              handleLaunchTelegram('MaxPay 24×7 Help Desk', 'MaxPay_Help_24x7')
            }
            className="px-5 py-2 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold transition-colors shrink-0 inline-flex items-center justify-center"
          >
            Go
          </a>
        </div>

        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-[#0088CC] text-white flex items-center justify-center shrink-0">
              <Send className="w-5 h-5 -ml-0.5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-medium text-slate-900">
                MaxPay Online CSR
              </p>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                Official In-App Customer Service
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowLiveChat(true)}
            className="px-5 py-2 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold transition-colors shrink-0"
          >
            Go
          </button>
        </div>

        {customSupportLinks.map((link) => (
          <div
            key={link.id}
            className="px-5 py-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-full bg-[#0B74FF] text-white flex items-center justify-center shrink-0">
                <ExternalLink className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-medium text-slate-900 truncate">
                  {link.name}
                </p>
                <p className="text-xs text-[#0284C7] truncate mt-0.5">
                  {link.tagText || link.url}
                </p>
              </div>
            </div>
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 py-2 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold transition-colors shrink-0 inline-flex items-center justify-center"
            >
              Go
            </a>
          </div>
        ))}
      </div>

      {/* Working In-App Online CSR Chat Panel */}
      {showLiveChat && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-5 py-3.5 bg-[#0B74FF] text-white flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold">MaxPay Online CSR</h2>
              <p className="text-[11px] text-blue-100">Official In-App Customer Service</p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="tg://resolve?domain=MaxPay_Help_24x7"
                onClick={() =>
                  handleLaunchTelegram('MaxPay 24×7 Help Desk', 'MaxPay_Help_24x7')
                }
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold inline-flex items-center gap-1"
              >
                <span>Telegram</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() => setShowLiveChat(false)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-3 max-h-72 overflow-y-auto bg-slate-50">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-[#0B74FF] text-white rounded-br-sm'
                      : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                  }`}
                >
                  {msg.text}
                </div>
                <span className="text-[10px] text-slate-400 font-mono mt-1 px-1">
                  {msg.time}
                </span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="p-3 bg-white border-t border-slate-200 flex gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Write your query (e.g., Buy order, UPI link, Transfer)..."
              className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#0B74FF]"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0B74FF] hover:bg-[#0560DB] rounded-xl"
            >
              Send
            </button>
          </form>
        </div>
      )}

      {/* Direct Telegram Launch Options Sheet (if iframe blocks auto-redirect) */}
      {fallbackTarget && (
        <div className="fixed inset-0 z-60 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#0088CC] text-white flex items-center justify-center">
                  <Send className="w-4 h-4 -ml-0.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {fallbackTarget.title}
                  </h3>
                  <p className="text-xs text-[#0284C7] font-mono">
                    {fallbackTarget.username}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFallbackTarget(null);
                  setCopiedText('');
                }}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <a
                href={fallbackTarget.tgUrl}
                className="w-full py-3 px-4 rounded-xl bg-[#0088CC] hover:bg-[#0077B3] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>Open Telegram App</span>
              </a>

              <a
                href={fallbackTarget.telegramMeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 px-4 rounded-xl bg-[#0B74FF] hover:bg-[#0560DB] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open in Browser (telegram.me)</span>
              </a>

              <a
                href={fallbackTarget.tMeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{fallbackTarget.tMeUrl}</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(fallbackTarget.tMeUrl);
                  setCopiedText('Copied!');
                  setTimeout(() => setCopiedText(''), 1500);
                }}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedText || `Copy Link (${fallbackTarget.username})`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
