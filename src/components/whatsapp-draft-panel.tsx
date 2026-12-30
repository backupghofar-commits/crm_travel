"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { openExternalUrlAndroidSafe } from "@/lib/android-app";
import {
  buildWhatsAppDraftMessage,
  buildWhatsAppShareUrl,
  getWhatsAppAudienceLabel,
  normalizeWhatsAppPhone,
  type WhatsAppDraftContext,
  type WhatsAppDraftTone,
} from "@/lib/whatsapp-draft";

export interface WhatsAppDraftPanelProps {
  context: WhatsAppDraftContext;
  onClose: () => void;
}

const TONE_OPTIONS: Array<{ id: WhatsAppDraftTone; label: string; hint: string }> = [
  { id: "formal", label: "Formal", hint: "Bahasa resmi & terstruktur" },
  { id: "ringkas", label: "Ringkas", hint: "Singkat, padat & langsung" },
  { id: "ramah", label: "Ramah", hint: "Hangat & komunikatif" },
];

export function WhatsAppDraftPanel({ context, onClose }: WhatsAppDraftPanelProps) {
  const [tone, setTone] = useState<WhatsAppDraftTone>("formal");
  const [phone, setPhone] = useState<string>(context.recipientPhone || "");
  const [draftText, setDraftText] = useState<string>(() =>
    buildWhatsAppDraftMessage(context, "formal")
  );
  const [copied, setCopied] = useState(false);

  const contextKey = useMemo(
    () =>
      JSON.stringify({
        docType: context.docType,
        docTitle: context.docTitle,
        docNumber: context.docNumber,
        bookingRef: context.bookingRef,
        recipientName: context.recipientName,
        audience: context.audience,
        summaryLines: context.summaryLines,
        notes: context.notes,
      }),
    [context]
  );

  useEffect(() => {
    setDraftText(buildWhatsAppDraftMessage(context, tone));
    setCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextKey, tone]);

  useEffect(() => {
    if (context.recipientPhone && !phone) {
      setPhone(context.recipientPhone);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context.recipientPhone]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const handleRegenerate = () => {
    setDraftText(buildWhatsAppDraftMessage(context, tone));
    setCopied(false);
  };

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(draftText);
      } else {
        throw new Error("Clipboard API unavailable");
      }
    } catch {
      const ta = document.createElement("textarea");
      ta.value = draftText;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  const handleOpenWhatsApp = () => {
    const url = buildWhatsAppShareUrl(draftText, phone);
    openExternalUrlAndroidSafe(url);
  };

  const normalizedPhone = normalizeWhatsAppPhone(phone);
  const audienceLabel = getWhatsAppAudienceLabel(context.audience);
  const isExternal = context.audience !== "INTERNAL";

  return (
    <div
      className="hhr-no-print fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Draft Kalimat Pengantar WhatsApp"
        className="flex w-full max-w-[600px] max-h-[90dvh] flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-emerald-100 bg-emerald-600 px-4 py-3.5 text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15">
              <MessageCircle size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold leading-tight truncate">
                Draft Kalimat Pengantar WhatsApp
              </h3>
              <p className="text-[11px] text-emerald-50 truncate mt-0.5">
                {context.docTitle}
                {context.docNumber ? ` · ${context.docNumber}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup draft WhatsApp"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/15 text-white hover:bg-white/25 transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body (scrollable) */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
          {/* Audience badge + info strip */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
              isExternal
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-indigo-200 bg-indigo-50 text-indigo-900"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
              <ShieldCheck size={14} className="shrink-0" />
              <span className="truncate">{audienceLabel}</span>
            </span>
            {isExternal && (
              <span className="text-[10.5px] font-medium opacity-90">
                Data rahasia (HPP/profit/loss) otomatis disaring
              </span>
            )}
          </div>

          {/* Tone selector + regenerate */}
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0 flex-1">
              <span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Gaya Bahasa
              </span>
              <div className="inline-flex w-full sm:w-auto rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                {TONE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.hint}
                    onClick={() => setTone(opt.id)}
                    className={`flex-1 sm:flex-initial rounded-md px-3 py-1.5 text-xs font-bold transition whitespace-nowrap ${
                      tone === opt.id
                        ? "bg-white text-emerald-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleRegenerate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition whitespace-nowrap"
              title="Buat ulang draft dari informasi dokumen terkini"
            >
              <RefreshCw size={13} />
              <span>Generate Ulang</span>
            </button>
          </div>

          {/* Optional recipient WhatsApp number */}
          <div>
            <label
              htmlFor="wa-draft-phone-input"
              className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 mb-1"
            >
              No. WhatsApp Tujuan (Opsional)
            </label>
            <input
              id="wa-draft-phone-input"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Contoh: 081234567890 atau +966501234567"
              className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-600"
            />
            {normalizedPhone && normalizedPhone.length >= 8 && (
              <span className="mt-1 block text-[10px] font-mono text-emerald-700">
                Link langsung: wa.me/{normalizedPhone}
              </span>
            )}
          </div>

          {/* Editable WhatsApp draft textarea */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="wa-draft-textarea"
                className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500"
              >
                Preview &amp; Edit Draft Pesan (Format WhatsApp)
              </label>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {draftText.length} karakter
              </span>
            </div>
            <textarea
              id="wa-draft-textarea"
              rows={12}
              value={draftText}
              onChange={(e) => {
                setDraftText(e.target.value);
                setCopied(false);
              }}
              className="w-full min-w-0 rounded-xl border border-emerald-200 bg-[#F0FDF4]/50 p-3 text-xs leading-relaxed text-slate-900 font-sans outline-none focus:border-emerald-600 focus:bg-white resize-y"
            />
            <p className="mt-1 text-[10.5px] text-slate-500">
              Format *tebal* dan _miring_ otomatis dirender rapi saat ditempel di WhatsApp.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
          >
            Tutup
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              disabled={!draftText.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 transition whitespace-nowrap"
            >
              <ExternalLink size={14} />
              <span>Buka WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={!draftText.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 transition whitespace-nowrap"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? "Draft Tersalin!" : "Copy Draft WA"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
