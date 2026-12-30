"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Smartphone, Trash2, WifiOff, X, CheckCircle2 } from "lucide-react";
import {
  isAndroidUserAgent,
  isAndroidWebView,
  isIOSUserAgent,
  isStandaloneDisplayMode,
} from "@/lib/android-app";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof navigator === "undefined") return true;
    return navigator.onLine !== false;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneDisplayMode());
  const [isAndroid, setIsAndroid] = useState<boolean>(false);
  const [isIOS, setIsIOS] = useState<boolean>(false);
  const [isWebView, setIsWebView] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    setIsAndroid(isAndroidUserAgent(ua));
    setIsIOS(isIOSUserAgent(ua));
    setIsWebView(isAndroidWebView(ua));
    setIsInstalled(isStandaloneDisplayMode());

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const mq = window.matchMedia("(display-mode: standalone)");
    const handleDisplayChange = () => {
      if (isStandaloneDisplayMode()) {
        setIsInstalled(true);
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    mq.addEventListener?.("change", handleDisplayChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
      mq.removeEventListener?.("change", handleDisplayChange);
    };
  }, []);

  const install = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) return "unavailable";
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (outcome === "accepted") {
        setIsInstalled(true);
      }
      return outcome;
    } catch {
      return "unavailable";
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
    isAndroid,
    isIOS,
    isWebView,
    install,
  };
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pwa-offline-banner"
    >
      <WifiOff size={15} />
      <span>Mode Offline — Data tersimpan tetap dapat dibaca; simpan data butuh koneksi.</span>
    </div>
  );
}

export function PWAInstallButton({
  variant = "compact",
  onToast,
}: {
  variant?: "compact" | "full";
  onToast?: (msg: string) => void;
}) {
  const { isInstallable, isInstalled, isAndroid, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  // Never show install prompt when already running inside Android app / standalone mode
  if (isInstalled) return null;

  // In compact topbar mode, show only when browser offers native prompt OR on mobile devices
  if (variant === "compact" && !isInstallable && !isAndroid && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === "accepted" && onToast) {
        onToast("Aplikasi TAMIMA sedang dipasang ke perangkat Android Anda.");
      }
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={variant === "compact" ? "pwa-install-btn-compact" : "btn btn-primary"}
        aria-label={isInstallable ? "Install Aplikasi Android" : "Pasang Aplikasi di Android"}
        title={isInstallable ? "Pasang TAMIMA sebagai Aplikasi Android" : "Panduan pasang aplikasi Android"}
      >
        <Smartphone size={14} />
        <span>
          {variant === "compact"
            ? isInstallable
              ? "Install App"
              : "App Android"
            : isInstallable
              ? "Pasang Aplikasi Android (1-Tap)"
              : "Cara Pasang di Android / iOS"}
        </span>
      </button>

      {guideOpen && (
        <div
          className="modal-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setGuideOpen(false);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: "460px" }}>
            <div className="modal-heading">
              <div>
                <h2>Pasang TAMIMA sebagai Aplikasi</h2>
                <p>Jalankan penuh layar di HP Android tanpa bilah browser</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setGuideOpen(false)}
                aria-label="Tutup panduan"
              >
                <X size={18} />
              </button>
            </div>
            <div className="payment-form" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {isIOS ? (
                <ol style={{ margin: 0, paddingLeft: "18px", fontSize: "12.5px", lineHeight: 1.65, color: "var(--navy)" }}>
                  <li>Buka halaman ini di browser <strong>Safari</strong>.</li>
                  <li>Ketuk tombol <strong>Bagikan (Share)</strong> di bagian bawah layar.</li>
                  <li>Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.</li>
                </ol>
              ) : (
                <ol style={{ margin: 0, paddingLeft: "18px", fontSize: "12.5px", lineHeight: 1.65, color: "var(--navy)" }}>
                  <li>Buka halaman ini di <strong>Google Chrome</strong> Android.</li>
                  <li>Ketuk ikon menu <strong>⋮</strong> di pojok kanan atas browser.</li>
                  <li>Pilih <strong>Tambahkan ke layar utama</strong> atau <strong>Instal aplikasi</strong>, lalu konfirmasi.</li>
                </ol>
              )}
              <div
                style={{
                  background: "var(--cream-soft)",
                  border: "1px solid var(--line)",
                  borderRadius: "8px",
                  padding: "10px 12px",
                  fontSize: "11.5px",
                  color: "var(--muted)",
                }}
              >
                Seluruh fitur (Booking, Payment Ledger, PDF A4, Scanner QR HHR, dan mode baca offline) aktif otomatis setelah dipasang.
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-primary" onClick={() => setGuideOpen(false)}>
                  Mengerti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function AndroidAppSettingsCard({
  snapshotSavedAt,
  onRefreshSync,
  onClearOfflineCache,
  onToast,
}: {
  snapshotSavedAt: string | null;
  onRefreshSync: () => void;
  onClearOfflineCache: () => void;
  onToast?: (msg: string) => void;
}) {
  const { isInstalled, isWebView, isAndroid } = usePWAInstall();
  const isOnline = useOnlineStatus();

  const formattedSavedAt = snapshotSavedAt
    ? new Date(snapshotSavedAt).toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Belum tersimpan";

  return (
    <section className="panel" style={{ marginTop: "18px" }}>
      <div className="panel-heading">
        <div>
          <div className="eyebrow">MOBILE &amp; ANDROID APP</div>
          <h2>Aplikasi Android &amp; Mode Offline</h2>
          <p>Pasang aplikasi ke layar utama Android dan kelola cache data untuk akses saat koneksi lemah.</p>
        </div>
        <span className={`badge ${isInstalled ? "badge-success" : "badge-neutral"}`}>
          {isWebView
            ? "Android App (WebView)"
            : isInstalled
              ? "Terpasang (Standalone)"
              : isAndroid
                ? "Browser Android"
                : "Browser Web"}
        </span>
      </div>

      <div className="visa-settings-body">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "12px",
          }}
        >
          <div
            style={{
              background: "var(--cream-soft)",
              border: "1px solid var(--line)",
              borderRadius: "8px",
              padding: "12px 14px",
            }}
          >
            <div style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
              Mode Tampilan Saat Ini
            </div>
            <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--navy)", marginTop: "4px", display: "flex", alignItems: "center", gap: "6px" }}>
              {isInstalled ? <CheckCircle2 size={15} color="#059669" /> : <Smartphone size={15} color="#FF5A00" />}
              <span>
                {isWebView
                  ? "Aktif di Container Android"
                  : isInstalled
                    ? "Aplikasi Standalone Aktif"
                    : "Siap Dipasang ke Android"}
              </span>
            </div>
          </div>

          <div
            style={{
              background: "var(--cream-soft)",
              border: "1px solid var(--line)",
              borderRadius: "8px",
              padding: "12px 14px",
            }}
          >
            <div style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>
              Snapshot Offline Workspace
            </div>
            <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--navy)", marginTop: "4px" }}>
              {formattedSavedAt}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          <PWAInstallButton variant="full" onToast={onToast} />
          <button
            type="button"
            className="btn btn-outline"
            disabled={!isOnline}
            onClick={onRefreshSync}
            title={isOnline ? "Unduh ulang data terbaru ke penyimpanan offline" : "Butuh koneksi internet"}
          >
            <RefreshCw size={14} />
            <span>Sinkronkan Cache Offline</span>
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onClearOfflineCache}
            title="Hapus snapshot offline lokal di perangkat ini"
          >
            <Trash2 size={14} />
            <span>Bersihkan Cache Lokal</span>
          </button>
        </div>

        <div style={{ fontSize: "11.5px", color: "var(--muted)", lineHeight: 1.5 }}>
          <Download size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: "5px" }} />
          Saat dibuka sebagai aplikasi Android, seluruh tombol ekspor PDF menghasilkan file langsung ke penyimpanan HP, kamera QR Scanner HHR aktif penuh, dan tautan WhatsApp/Email langsung membuka aplikasi terkait.
        </div>
      </div>
    </section>
  );
}
