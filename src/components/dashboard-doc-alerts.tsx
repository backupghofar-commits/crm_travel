"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  FileWarning,
  LogIn,
  ShieldCheck,
  Upload,
} from "lucide-react";
import type { User } from "firebase/auth";
import type { BookingDocumentRef } from "@/lib/firebase";
import {
  summarizeDashboardDocAlerts,
  type BookingComplianceBookingLike,
  type BookingDocAlert,
  type PostgresDocumentSummary,
} from "@/lib/doc-alerts";
import { AnimatedAlertPanel, AnimatedPopover } from "@/components/motion-primitives";

interface DashboardDocAlertsProps {
  bookings: BookingComplianceBookingLike[];
  firebaseDocs: BookingDocumentRef[];
  pgDocs: PostgresDocumentSummary[];
  firebaseUser: User | null;
  partyName: (id: number | null) => string;
  onSignInFirebase: () => Promise<void> | void;
  onOpenBookingDocs: (bookingId: number) => void;
}

export function DashboardDocAlerts({
  bookings,
  firebaseDocs,
  pgDocs,
  firebaseUser,
  partyName,
  onSignInFirebase,
  onOpenBookingDocs,
}: DashboardDocAlertsProps) {
  const [filterMode, setFilterMode] = useState<"ALL" | "CRITICAL" | "IDENTITY">("ALL");
  const [isHidden, setIsHidden] = useState(false);

  const summary = useMemo(
    () =>
      summarizeDashboardDocAlerts({
        bookings,
        firebaseDocs,
        pgDocs,
      }),
    [bookings, firebaseDocs, pgDocs]
  );

  const visibleAlerts = useMemo(() => {
    const list = summary.alerts.filter((a) => {
      if (filterMode === "CRITICAL") return a.severity === "CRITICAL";
      if (filterMode === "IDENTITY") {
        return (
          a.missingCategories.includes("PASSPORT") ||
          a.missingCategories.includes("VISA")
        );
      }
      return true;
    });
    return list.slice(0, 6);
  }, [summary.alerts, filterMode]);

  const isFirebaseSignedIn = Boolean(firebaseUser && firebaseUser.emailVerified);

  return (
    <section
      className="panel"
      style={{ marginBottom: "18px" }}
      aria-label="Monitoring Kelengkapan Dokumen Kritis Booking"
    >
      <div className="panel-heading" style={{ alignItems: "flex-start", gap: "12px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <FileWarning
              size={17}
              style={{ color: summary.criticalCount > 0 ? "#DC2626" : summary.warningCount > 0 ? "#E04E00" : "#059669" }}
            />
            <h2>Peringatan Dokumen &amp; Tindak Lanjut</h2>
          </div>
          <p>
            {summary.actionRequiredCount > 0 ? (
              <>
                <span style={{ color: "#DC2626", fontWeight: 700 }}>
                  {summary.criticalCount} Kritis
                </span>
                {" · "}
                <span style={{ color: "#E04E00", fontWeight: 700 }}>
                  {summary.warningCount} Perhatian
                </span>
                {" · "}
                <span style={{ color: "#059669", fontWeight: 600 }}>
                  {summary.completeCount} Lengkap
                </span>
              </>
            ) : (
              "Seluruh booking aktif telah memenuhi kelengkapan dokumen utama."
            )}
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {!isFirebaseSignedIn && (
            <button
              type="button"
              className="btn btn-outline"
              style={{ height: "32px", fontSize: "11.5px", padding: "0 10px" }}
              onClick={() => void onSignInFirebase()}
            >
              <LogIn size={13} />
              <span>Sinkron Firebase</span>
            </button>
          )}
          <div className="segmented" role="group" aria-label="Filter peringatan dokumen">
            <button
              type="button"
              className={filterMode === "ALL" ? "selected" : ""}
              onClick={() => setFilterMode("ALL")}
            >
              Semua Perlu Aksi ({summary.actionRequiredCount})
            </button>
            <button
              type="button"
              className={filterMode === "CRITICAL" ? "selected" : ""}
              onClick={() => setFilterMode("CRITICAL")}
            >
              Kritis ({summary.criticalCount})
            </button>
            <button
              type="button"
              className={filterMode === "IDENTITY" ? "selected" : ""}
              onClick={() => setFilterMode("IDENTITY")}
            >
              Passport / Visa
            </button>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            style={{ height: "32px", fontSize: "11px", padding: "0 10px", display: "inline-flex", alignItems: "center", gap: "5px" }}
            onClick={() => setIsHidden((v) => !v)}
            aria-expanded={!isHidden}
            aria-label={isHidden ? "Tampilkan peringatan dokumen" : "Sembunyikan peringatan dokumen"}
          >
            {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{isHidden ? "Tampilkan" : "Hide"}</span>
          </button>
        </div>
      </div>

      <AnimatedAlertPanel show={!isHidden && visibleAlerts.length > 0}>
        <div style={{ display: "grid", gap: "8px", padding: "16px 20px" }}>
          {visibleAlerts.map((alert) => {
            const isCrit = alert.severity === "CRITICAL";
            return (
              <div
                key={alert.bookingId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  flexWrap: "wrap",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  border: `1px solid ${isCrit ? "#FECACA" : "var(--orange-line)"}`,
                  background: isCrit ? "#FEF2F2" : "var(--orange-soft)",
                }}
              >
                <div style={{ minWidth: "220px", flex: "1 1 320px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "12px" }}>
                    <span
                      style={{
                        width: "8px",
                        height: "8px",
                        borderRadius: "999px",
                        background: isCrit ? "#DC2626" : "var(--orange)",
                        display: "inline-block",
                      }}
                    />
                    <strong className="mono" style={{ color: "var(--navy)" }}>
                      {alert.bookingReference}
                    </strong>
                    <span style={{ color: "var(--navy2)", fontWeight: 600 }}>
                      {alert.service} · {partyName(alert.clientId)}
                    </span>
                  </div>
                  <div style={{ fontSize: "12px", color: isCrit ? "#991B1B" : "#9A3412", fontWeight: 600, marginTop: "3px" }}>
                    {alert.headline}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenBookingDocs(alert.bookingId)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "none",
                    background: isCrit ? "#DC2626" : "var(--orange)",
                    color: "#FFFFFF",
                    fontSize: "11.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  <Upload size={13} />
                  <span>{alert.nextActionLabel}</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </AnimatedAlertPanel>

      {!isHidden && visibleAlerts.length === 0 && (
        <div style={{ padding: "16px 20px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "12px 14px",
              borderRadius: "10px",
              border: "1px solid #BBF7D0",
              background: "#F0FDF4",
              color: "#166534",
              fontSize: "12.5px",
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={17} />
            <span>
              {summary.actionRequiredCount === 0
                ? "Semua booking aktif telah memenuhi persyaratan dokumen utama."
                : "Tidak ada booking pada kategori filter peringatan ini."}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

export function ActionNotificationsPopover({
  alerts,
  partyName,
  onSelectBookingDocs,
  pendingApprovalsCount = 0,
  leadFollowUpsCount = 0,
  onOpenApprovals,
  onOpenLeads,
}: {
  alerts: BookingDocAlert[];
  partyName: (id: number | null) => string;
  onSelectBookingDocs: (bookingId: number) => void;
  pendingApprovalsCount?: number;
  leadFollowUpsCount?: number;
  onOpenApprovals?: () => void;
  onOpenLeads?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const urgentCount = alerts.length + (pendingApprovalsCount > 0 ? 1 : 0) + (leadFollowUpsCount > 0 ? 1 : 0);
  const criticalCount = alerts.filter((a) => a.severity === "CRITICAL").length;

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications (${urgentCount})`}
        title="Action notifications: documents, approvals & leads"
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "36px",
          height: "36px",
          borderRadius: "8px",
          border: `1px solid ${criticalCount > 0 ? "#FECACA" : "var(--line-strong)"}`,
          background: criticalCount > 0 ? "#FEF2F2" : "var(--surface)",
          color: criticalCount > 0 ? "#DC2626" : "#0A1628",
          cursor: "pointer",
        }}
      >
        <Bell size={16} />
        {urgentCount > 0 && (
          <span
            style={{
              position: "absolute",
              top: "-5px",
              right: "-5px",
              minWidth: "17px",
              height: "17px",
              padding: "0 4px",
              borderRadius: "999px",
              background: criticalCount > 0 ? "#DC2626" : "var(--orange)",
              color: "#FFFFFF",
              fontSize: "10px",
              fontWeight: 800,
              lineHeight: "17px",
              textAlign: "center",
            }}
          >
            {urgentCount > 99 ? "99+" : urgentCount}
          </span>
        )}
      </button>

      <AnimatedPopover open={open}>
        <div
          style={{
            position: "absolute",
            right: 0,
            top: "42px",
            width: "min(360px, 90vw)",
            borderRadius: "12px",
            border: "1px solid var(--line-strong)",
            background: "var(--surface)",
            boxShadow: "0 18px 40px -12px rgba(10, 22, 40, 0.24)",
            zIndex: 60,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "11px 14px",
              borderBottom: "1px solid var(--line)",
              background: "#0A1628",
              fontSize: "12px",
              fontWeight: 700,
              color: "#FFFFFF",
            }}
          >
            <span>Notifications ({urgentCount})</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                border: "none",
                background: "transparent",
                color: "rgba(255, 255, 255, 0.85)",
                fontSize: "11px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Close
            </button>
          </div>

          <div style={{ maxHeight: "340px", overflowY: "auto" }}>
            {pendingApprovalsCount > 0 && onOpenApprovals && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenApprovals();
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "10px",
                  padding: "10px 14px",
                  border: "none",
                  borderBottom: "1px solid var(--line)",
                  background: "#FFFBF7",
                  cursor: "pointer",
                }}
              >
                <AlertTriangle size={15} style={{ marginTop: "2px", flexShrink: 0, color: "var(--orange)" }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: "11.5px", fontWeight: 700, color: "#0A1628" }}>
                    {pendingApprovalsCount} pending payment approval{pendingApprovalsCount === 1 ? "" : "s"}
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                    Review in Payment Assistant or Cash Desk
                  </div>
                </div>
              </button>
            )}

            {leadFollowUpsCount > 0 && onOpenLeads && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenLeads();
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "10px",
                  padding: "10px 14px",
                  border: "none",
                  borderBottom: "1px solid var(--line)",
                  background: "#F8FAFC",
                  cursor: "pointer",
                }}
              >
                <AlertTriangle size={15} style={{ marginTop: "2px", flexShrink: 0, color: "#002B8F" }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: "11.5px", fontWeight: 700, color: "#0A1628" }}>
                    {leadFollowUpsCount} CRM lead follow-up alert{leadFollowUpsCount === 1 ? "" : "s"}
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                    Open Lead Tracker to respond
                  </div>
                </div>
              </button>
            )}

            {alerts.length > 0 ? (
              alerts.slice(0, 8).map((item) => (
                <button
                  key={item.bookingId}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onSelectBookingDocs(item.bookingId);
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "10px 14px",
                    border: "none",
                    borderBottom: "1px solid var(--line)",
                    background: "var(--surface)",
                    cursor: "pointer",
                  }}
                >
                  <AlertTriangle
                    size={15}
                    style={{
                      marginTop: "2px",
                      flexShrink: 0,
                      color: item.severity === "CRITICAL" ? "#DC2626" : "var(--orange)",
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: "11.5px", fontWeight: 800, color: "var(--navy)" }}>
                      <span className="mono">{item.bookingReference}</span> · {partyName(item.clientId)}
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--muted)", marginTop: "2px" }}>
                      {item.headline}
                    </div>
                    <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--orange-hover)", marginTop: "3px" }}>
                      {item.nextActionLabel} →
                    </div>
                  </div>
                </button>
              ))
            ) : pendingApprovalsCount === 0 && leadFollowUpsCount === 0 ? (
              <div style={{ padding: "18px 14px", textAlign: "center", fontSize: "12px", color: "#166534" }}>
                <CheckCircle2 size={18} style={{ margin: "0 auto 6px" }} />
                All caught up. No pending actions.
              </div>
            ) : null}
          </div>
        </div>
      </AnimatedPopover>
    </div>
  );
}
