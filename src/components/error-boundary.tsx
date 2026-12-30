import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "Terjadi kesalahan tak terduga saat memuat tampilan.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Application ErrorBoundary caught an error:", error, info.componentStack);
    const msg = String(error?.message || "");
    const isStaleBundleMismatch =
      msg.includes("Invalid hook call") ||
      msg.includes("reading 'useState'") ||
      msg.includes("reading 'useRef'") ||
      msg.includes("reading 'useEffect'") ||
      msg.includes("reading 'useContext'") ||
      msg.includes("reading 'useMemo'") ||
      msg.includes("Failed to fetch dynamically imported module");
    if (isStaleBundleMismatch && typeof window !== "undefined") {
      try {
        const key = "tamima_chunk_recovery_ts";
        const lastTs = Number(window.sessionStorage.getItem(key) || "0");
        const now = Date.now();
        if (!Number.isFinite(lastTs) || now - lastTs > 15_000) {
          window.sessionStorage.setItem(key, String(now));
          window.location.reload();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-6 shadow-sm text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-orange-50 text-[#FF5A00] font-black text-xl">
              !
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-extrabold text-[#002B8F]">
                {this.props.fallbackTitle || "Terjadi Gangguan Tampilan"}
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Sistem menangkap error runtime agar aplikasi tidak berhenti total. Data Anda tetap aman di server.
              </p>
              {this.state.errorMessage && (
                <p className="mt-2 rounded-md bg-slate-100 px-3 py-2 font-mono text-[11px] text-rose-700 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-[#002B8F] hover:bg-slate-50 transition"
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="rounded-lg bg-[#FF5A00] px-4 py-2 text-xs font-bold text-white hover:bg-[#E04E00] transition"
              >
                Muat Ulang Halaman
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
