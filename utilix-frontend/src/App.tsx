import { useEffect, useMemo, useState } from "react";

type InventoryAsset = {
  id: string;
  provider: string;
  resourceType: string;
  status: "listed" | "sold" | "reserved" | string;
  availability: {
    units?: number;
    availableUnits?: number;
    quantity?: number;
    capacity?: number;
    region?: string;
    location?: string;
    zone?: string;
    unitType?: string;
  };
  pricing: {
    list?: number;
    retail?: number;
    suggestedPrice?: number;
    basePrice?: number;
    price?: number;
    markdown?: number;
    currency?: string;
  };
};

type SearchResult = {
  id: string;
  provider: string;
  resourceType: string;
  status: string;
  pricing: Record<string, unknown>;
  availability: Record<string, unknown>;
  score: number;
  reason: string;
};

const API_BASE = "http://localhost:4000/api";

const TEMPLATE_AWS = `AWS Reserved Instance Commitment:
  - Instance Type: m5.2xlarge
  - Region: us-east-1a
  - Quantity: 8 units
  - Term: 3-year upfront
  - Price Committed: $52,800 USD
  - Current Utilization: 64%`;

const TEMPLATE_AZURE = `Azure Committed Use Discount:
  - SKU: Standard_D4s_v3
  - Region: eastus
  - Capacity: 12 compute units
  - Commitment: 1-year
  - Total Cost: $28,440 USD
  - Overprovisioned: 31%`;

const TEMPLATE_GCP = `Google Cloud Committed Use License:
  - Machine Type: n2-standard-8
  - Location: us-central1
  - Quantity: 6 instances
  - Period: 3-year contract
  - Discount Rate: 25% below on-demand
  - Excess Capacity: 18 units`;

function App() {
  const [rawLogText, setRawLogText] = useState("");
  const [category, setCategory] = useState("compute");
  const [expiresAt, setExpiresAt] = useState("30");
  const [targetAssetId, setTargetAssetId] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [sellerEmail, setSellerEmail] = useState("");
  const [marketplaceAssets, setMarketplaceAssets] = useState<InventoryAsset[]>([]);
  const [isOnline, setIsOnline] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [jwtToken, setJwtToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [forgotPasswordMode, setForgotPasswordMode] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authRole, setAuthRole] = useState<"Buyer" | "Seller">("Buyer");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const inventoryTelemetry = useMemo(() => {
    if (marketplaceAssets.length === 0) return "IDLE CLUSTER";
    return `${marketplaceAssets.length} ASSETS ACTIVE`;
  }, [marketplaceAssets]);

  const displayAssets = marketplaceAssets.length > 0 ? marketplaceAssets : [];

  const analyticsBadge = useMemo(() => {
    if (!marketplaceAssets.length) return "—";
    const available = marketplaceAssets.filter((asset) => asset.status === "listed").length;
    return `${available}/${marketplaceAssets.length} available`;
  }, [marketplaceAssets]);

  const fetchMarketplace = async (authToken?: string) => {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json"
      };
      const token = authToken ?? jwtToken;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE}/search?q=cloud&limit=12`, {
        headers
      });
      
      // Defensive response handling: check content-type before parsing JSON
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        const textContent = await response.text();
        console.error(`[API Error] Non-JSON response from /search. Status: ${response.status}`, textContent.substring(0, 200));
        setMarketplaceAssets([]);
        return;
      }
      
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          localStorage.removeItem("utilix_token");
          setJwtToken(null);
          setIsAuthenticated(false);
        }
        throw new Error("Inventory fetch failed");
      }
      const payload = await response.json();
      setMarketplaceAssets((payload.results ?? []) as InventoryAsset[]);
    } catch (err) {
      console.error("[Marketplace Fetch Error]", err);
      setMarketplaceAssets([]);
    }
  };

  const persistToken = (token: string) => {
    localStorage.setItem("utilix_token", token);
    setJwtToken(token);
    setIsAuthenticated(true);
  };

  const handleSignup = async () => {
    setAuthError(null);
    setAuthMessage(null);
    setAuthLoading(true);

    try {
      const response = await fetch(`${API_BASE}/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authEmail.trim(),
          password: authPassword,
          role: authRole.toLowerCase()
        })
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || payload?.message || "Unable to sign up.");
      }

      persistToken(payload.token);
      setAuthMessage("Account created successfully.");
      setAuthError(null);
      await fetchMarketplace(payload.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Signup failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async () => {
    setAuthError(null);
    setAuthMessage(null);
    setAuthLoading(true);

    try {
      const response = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authEmail.trim(),
          password: authPassword
        })
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || payload?.message || "Unable to log in.");
      }

      persistToken(payload.token);
      setAuthMessage("Welcome back.");
      setAuthError(null);
      await fetchMarketplace(payload.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Login failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("utilix_token");
    setJwtToken(null);
    setIsAuthenticated(false);
    setMarketplaceAssets([]);
  };

  const handleForgotPassword = () => {
    setForgotPasswordMode(true);
    setAuthError(null);
    setAuthMessage(null);
    setAuthPassword("");
  };

  const handleSendResetLink = async () => {
    setAuthError(null);
    setAuthMessage(null);
    setAuthLoading(true);

    try {
      if (!authEmail.trim()) {
        throw new Error("Enter your email to reset your password.");
      }

      const response = await fetch(`${API_BASE}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: authEmail.trim() })
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || payload?.message || "Unable to request password reset.");
      }

      setAuthMessage("Password reset link sent to your email. Check your inbox.");
      setTimeout(() => {
        setForgotPasswordMode(false);
        setAuthEmail("");
      }, 2500);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Reset request failed.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleQuickFill = (template: string, selectedCategory: string) => {
    setRawLogText(template);
    setCategory(selectedCategory);
  };

  useEffect(() => {
    async function loadDashboard() {
      try {
        const healthResponse = await fetch(`${API_BASE}/health`);
        setIsOnline(healthResponse.ok);
      } catch {
        setIsOnline(false);
      }

      const storedToken = localStorage.getItem("utilix_token");
      if (storedToken) {
        setJwtToken(storedToken);
        setIsAuthenticated(true);
        await fetchMarketplace(storedToken);
      }
    }

    loadDashboard();
  }, []);

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopyStatus("Copied");
      window.setTimeout(() => setCopyStatus(null), 2000);
    } catch {
      setCopyStatus("Copy failed");
      window.setTimeout(() => setCopyStatus(null), 2000);
    }
  };

  const handleVerifyAndList = async () => {
    setError(null);
    setMessage(null);
    setIsProcessing(true);

    try {
      const response = await fetch(`${API_BASE}/verify-and-list`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: rawLogText,
          expiryDays: Number(expiresAt),
          sellerContact: { email: sellerEmail }
        })
      });

      // Defensive response handling: check content-type and status
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        const textContent = await response.text();
        console.error(`[API Error] Non-JSON response received. Status: ${response.status}`, textContent.substring(0, 200));
        throw new Error(`Backend error (${response.status}): Expected JSON, received ${contentType || "unknown"}. Check server logs.`);
      }

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || "Unable to list asset.");
      }

      const created = payload.asset as InventoryAsset;
      setMarketplaceAssets((assets) => [created, ...assets]);
      setTargetAssetId(created.id);
      setMessage("Utilix intake accepted. Asset is now listed in the exchange.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error occurred.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePurchase = async () => {
    setError(null);
    setMessage(null);
    setIsProcessing(true);

    try {
      if (!targetAssetId.trim()) {
        throw new Error("Target Asset ID is required.");
      }

      const response = await fetch(`${API_BASE}/purchase/${encodeURIComponent(targetAssetId.trim())}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ buyerContact: { email: buyerEmail } })
      });

      // Defensive response handling: check content-type and status
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        const textContent = await response.text();
        console.error(`[API Error] Non-JSON response received. Status: ${response.status}`, textContent.substring(0, 200));
        throw new Error(`Backend error (${response.status}): Expected JSON, received ${contentType || "unknown"}. Check server logs.`);
      }

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || "Unable to complete atomic checkout.");
      }

      setMessage(`Atomic purchase locked. Checkout token: ${payload.checkoutToken}`);
      setMarketplaceAssets((assets) =>
        assets.map((asset) =>
          asset.id === targetAssetId ? { ...asset, status: "sold" } : asset
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error occurred.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSearch = async () => {
    setError(null);
    setMessage(null);
    setSearchLoading(true);
    setSearchResults([]);

    try {
      if (!searchQuery.trim()) {
        throw new Error("Enter a buyer search query.");
      }

      const response = await fetch(`${API_BASE}/search?q=${encodeURIComponent(searchQuery)}&limit=10`);
      
      // Defensive response handling: check content-type and status
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        const textContent = await response.text();
        console.error(`[API Error] Non-JSON response received. Status: ${response.status}`, textContent.substring(0, 200));
        throw new Error(`Backend error (${response.status}): Expected JSON, received ${contentType || "unknown"}. Check server logs.`);
      }

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || "Unable to search marketplace.");
      }

      setSearchResults(payload.results ?? []);
      setMessage(`Found ${payload.results?.length ?? 0} matching assets.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error occurred.");
    } finally {
      setSearchLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#030303] text-slate-300">
      {/* Ambient gradient background */}
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute top-0 left-1/4 -translate-x-1/2 w-96 h-96 bg-emerald-500/5 rounded-full blur-3xl"></div>
        <div className="absolute bottom-1/4 right-1/3 w-80 h-80 bg-cyan-500/4 rounded-full blur-3xl"></div>
      </div>

      <div className="relative mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 z-10">
        {!isAuthenticated && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/95 px-4 py-6 backdrop-blur-sm">
            <div className="w-full max-w-2xl rounded-[2rem] border border-white/10 bg-slate-950/95 p-8 shadow-2xl shadow-black/40">
              <div className="mb-6 space-y-4 text-center">
                <p className="text-xs uppercase tracking-[0.3em] text-cyan-400/80 font-semibold">
                  {forgotPasswordMode ? "Account Recovery" : "Secure Access"}
                </p>
                <h1 className="text-3xl font-black tracking-tight text-white">
                  {forgotPasswordMode ? "Reset Password" : "UTILIX Authentication Portal"}
                </h1>
                <p className="text-sm text-slate-400">
                  {forgotPasswordMode
                    ? "Enter your email and we'll send you a link to reset your password."
                    : "Sign in or create an account to access the marketplace and transactional tooling."}
                </p>
              </div>

              {!forgotPasswordMode && (
                <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-center">
                  <button
                    type="button"
                    onClick={() => setAuthMode("login")}
                    className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                      authMode === "login"
                        ? "bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/20"
                        : "bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    Log In
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("signup")}
                    className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                      authMode === "signup"
                        ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
                        : "bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    Sign Up
                  </button>
                </div>
              )}

              <div className="space-y-4 rounded-[1.5rem] border border-white/10 bg-slate-900/90 p-6">
                {forgotPasswordMode ? (
                  <>
                    <label className="space-y-2 text-sm text-slate-300">
                      <span>Email Address</span>
                      <input
                        value={authEmail}
                        onChange={(event) => setAuthEmail(event.target.value)}
                        type="email"
                        placeholder="you@company.com"
                        className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/10"
                      />
                    </label>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-3">
                      <button
                        type="button"
                        onClick={handleSendResetLink}
                        disabled={authLoading || !authEmail.trim()}
                        className="flex-1 inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-3 text-sm font-bold uppercase tracking-[0.16em] text-slate-950 transition hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {authLoading ? "Sending…" : "Send Reset Link"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setForgotPasswordMode(false);
                          setAuthError(null);
                          setAuthMessage(null);
                        }}
                        className="flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:bg-white/10"
                      >
                        Back
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="space-y-2 text-sm text-slate-300">
                        <span>Email</span>
                        <input
                          value={authEmail}
                          onChange={(event) => setAuthEmail(event.target.value)}
                          type="email"
                          placeholder="you@company.com"
                          className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/10"
                        />
                      </label>
                      <label className="space-y-2 text-sm text-slate-300">
                        <span>Password</span>
                        <input
                          value={authPassword}
                          onChange={(event) => setAuthPassword(event.target.value)}
                          type="password"
                          placeholder="••••••••"
                          className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/10"
                        />
                      </label>
                    </div>

                    {authMode === "signup" && (
                      <label className="space-y-2 text-sm text-slate-300">
                        <span>Role</span>
                        <select
                          value={authRole}
                          onChange={(event) => setAuthRole(event.target.value as "Buyer" | "Seller")}
                          className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/10"
                        >
                          <option value="Buyer">Buyer</option>
                          <option value="Seller">Seller</option>
                        </select>
                      </label>
                    )}

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <button
                        type="button"
                        onClick={authMode === "signup" ? handleSignup : handleLogin}
                        disabled={authLoading || !authEmail.trim() || !authPassword.trim()}
                        className="inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-3 text-sm font-bold uppercase tracking-[0.16em] text-slate-950 transition hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {authLoading ? "Working…" : authMode === "signup" ? "Create Account" : "Continue"}
                      </button>
                      {authMode === "login" && (
                        <button
                          type="button"
                          onClick={handleForgotPassword}
                          className="text-xs font-semibold text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                  </>
                )}

                {(authError || authMessage) && (
                  <div className="rounded-2xl border border-white/10 bg-slate-950/90 p-4 text-sm">
                    {authError && <p className="text-rose-300">{authError}</p>}
                    {authMessage && <p className="text-emerald-300">{authMessage}</p>}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Premium Header with UTILIX Brand */}
        <div className="sticky top-0 z-40 mb-8 overflow-hidden rounded-2xl border border-white/8 bg-[#030303]/95 backdrop-blur-2xl shadow-2xl">
          <div className="px-6 py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              {/* Brand Section */}
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <div className="flex-shrink-0 w-10 h-10 rounded-lg bg-gradient-to-br from-cyan-500 to-emerald-500 p-2 shadow-lg shadow-cyan-500/20">
                    <div className="w-full h-full rounded-md bg-[#030303] flex items-center justify-center">
                      <span className="text-xs font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-emerald-400">⚡</span>
                    </div>
                  </div>
                  <div>
                    <h1 className="text-3xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-white via-zinc-200 to-zinc-400">UTILIX</h1>
                    <p className="text-xs uppercase tracking-[0.32em] text-cyan-400/80 -mt-1">Secondary Cloud Capacity Infrastructure</p>
                  </div>
                </div>
              </div>

              {/* Status & Controls */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
                {/* Health Badge */}
                <div className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold uppercase tracking-[0.2em] ring-1 ring-inset transition ${
                  isOnline
                    ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20"
                    : "bg-rose-500/10 text-rose-300 ring-rose-500/20"
                }`}>
                  <span className={`h-2 w-2 rounded-full animate-pulse ${isOnline ? "bg-emerald-400" : "bg-rose-400"}`} />
                  {isOnline ? "● ONLINE" : "○ OFFLINE"}
                </div>

                {/* Info Cards */}
                <div className="flex gap-3">
                  <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/5 px-3 py-2 text-center text-xs">
                    <p className="uppercase tracking-[0.2em] text-cyan-400/70 font-semibold">Market Pulse</p>
                    <p className="mt-1 font-mono font-bold text-white text-sm">{inventoryTelemetry}</p>
                  </div>
                  <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-center text-xs">
                    <p className="uppercase tracking-[0.2em] text-emerald-400/70 font-semibold">Availability</p>
                    <p className="mt-1 font-mono font-bold text-white text-sm">{analyticsBadge}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Main Grid Layout */}
        <main className="grid gap-6 xl:grid-cols-[1.4fr_0.95fr]">
          {/* Intake Ingestor Section */}
          <section className="rounded-2xl border border-white/8 bg-zinc-950/60 p-6 shadow-xl shadow-black/40">
            <div className="mb-6 flex items-start justify-between gap-4 border-b border-white/8 pb-5">
              <div className="flex-1">
                <p className="text-xs uppercase tracking-[0.32em] text-cyan-400/80 font-semibold">⚙ Intake Ingestor</p>
                <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">Multicloud Log Capture</h2>
                <p className="mt-1 text-xs text-slate-500">Parse and normalize raw cloud resource commits</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-cyan-500/15 via-emerald-400/10 to-slate-700/30 px-3 py-2 text-right text-xs font-semibold text-slate-300 whitespace-nowrap">
                {category.toUpperCase()}
              </div>
            </div>

            <div className="space-y-5">
              {/* Quick-Fill Template Buttons */}
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleQuickFill(TEMPLATE_AWS, "compute")}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300 transition hover:bg-white/10 hover:border-cyan-400/30"
                >
                  + AWS
                </button>
                <button
                  onClick={() => handleQuickFill(TEMPLATE_AZURE, "database")}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300 transition hover:bg-white/10 hover:border-cyan-400/30"
                >
                  + Azure
                </button>
                <button
                  onClick={() => handleQuickFill(TEMPLATE_GCP, "compute")}
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300 transition hover:bg-white/10 hover:border-cyan-400/30"
                >
                  + GCP
                </button>
              </div>

              {/* Terminal-Style Input */}
              <div className="rounded-xl border border-white/8 bg-[#0a0a0a]/80 overflow-hidden shadow-inner">
                <div className="flex items-center justify-between bg-slate-900/50 px-4 py-2 border-b border-white/5">
                  <p className="text-[10px] uppercase tracking-[0.24em] text-slate-500 font-mono">terminal_input.log</p>
                  <div className="flex gap-1">
                    <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/40"></div>
                    <div className="w-2.5 h-2.5 rounded-full bg-orange-500/40"></div>
                    <div className="w-2.5 h-2.5 rounded-full bg-red-500/40"></div>
                  </div>
                </div>
                <textarea
                  value={rawLogText}
                  onChange={(event) => setRawLogText(event.target.value)}
                  rows={9}
                  className="w-full bg-[#0a0a0a] px-4 py-4 font-mono text-sm leading-6 text-emerald-400/90 outline-none transition placeholder:text-slate-700"
                  placeholder="$ paste cloud resource metadata..."
                />
              </div>

              {/* Category & Expiry */}
              <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
                <div>
                  <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Classification</label>
                  <select
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2.5 text-sm text-slate-200 outline-none transition focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/10"
                  >
                    <option value="compute">Compute</option>
                    <option value="storage">Storage</option>
                    <option value="network">Network</option>
                    <option value="database">Database</option>
                    <option value="saas">SaaS</option>
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Expires (days)</label>
                  <input
                    type="number"
                    min={1}
                    value={expiresAt}
                    onChange={(event) => setExpiresAt(event.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2.5 text-sm text-slate-200 outline-none transition focus:border-emerald-400/50 focus:ring-2 focus:ring-emerald-400/10"
                    placeholder="30"
                  />
                </div>
              </div>

              {/* Seller Email */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Seller Contact</label>
                <input
                  type="email"
                  value={sellerEmail}
                  onChange={(event) => setSellerEmail(event.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2.5 text-sm text-slate-200 outline-none transition focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/10"
                  placeholder="seller@enterprise.com"
                />
              </div>

              {/* Ingest Button */}
              <button
                type="button"
                onClick={handleVerifyAndList}
                disabled={!rawLogText.trim() || isProcessing}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-3 text-sm font-bold uppercase tracking-[0.16em] text-slate-950 transition hover:shadow-[0_20px_60px_rgba(6,182,212,0.2)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? (
                  <span className="inline-flex h-4 w-4 animate-spin rounded-full border-2 border-slate-950 border-t-transparent" />
                ) : null}
                <span>{isProcessing ? "Processing..." : "Ingest Asset"}</span>
              </button>
            </div>
          </section>

          {/* Checkout Terminal Section */}
          <section className="rounded-2xl border border-white/8 bg-slate-950/60 p-6 shadow-xl shadow-black/40">
            <div className="mb-6 space-y-2 border-b border-white/8 pb-5">
              <p className="text-xs uppercase tracking-[0.32em] text-emerald-400/80 font-semibold">🔒 Checkout Terminal</p>
              <h2 className="text-2xl font-bold tracking-tight text-white">Atomic Asset Lock</h2>
              <p className="text-xs text-slate-500">Redis-backed transactional settlement</p>
            </div>

            <div className="space-y-4">
              {/* Target Asset ID */}
              <div className="rounded-lg border border-white/10 bg-slate-950/40 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400 mb-3">Mount Asset</p>
                <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#0a0a0a] px-3 py-2.5 text-sm">
                  <input
                    value={targetAssetId}
                    onChange={(event) => setTargetAssetId(event.target.value)}
                    placeholder="asset_id_here"
                    className="min-w-0 flex-1 bg-transparent text-slate-200 outline-none font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyId(targetAssetId)}
                    className="rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-300 transition hover:bg-white/10 hover:border-cyan-400/40"
                  >
                    Copy
                  </button>
                </div>
                {copyStatus && <p className="mt-2 text-xs text-cyan-400 font-mono">{copyStatus}</p>}
              </div>

              {/* Buyer Email */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Buyer Email</label>
                <input
                  type="email"
                  value={buyerEmail}
                  onChange={(event) => setBuyerEmail(event.target.value)}
                  placeholder="buyer@corp.com"
                  className="w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2.5 text-sm text-slate-200 outline-none transition focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/10"
                />
              </div>

              {/* Info Box */}
              <div className="rounded-lg border border-cyan-500/15 bg-cyan-500/5 p-4 text-xs text-slate-400 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-300">Lock Window</span>
                  <span className="rounded-md bg-slate-900/80 px-2 py-1 font-mono text-cyan-400 font-bold">8s</span>
                </div>
                <p className="leading-5">Utilix acquires a distributed Redis lock and provisions a settlement token.</p>
              </div>

              {/* Checkout Button */}
              <button
                type="button"
                onClick={handlePurchase}
                disabled={!targetAssetId.trim() || !buyerEmail.trim() || isProcessing}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500 px-4 py-3 text-sm font-bold uppercase tracking-[0.16em] text-slate-950 transition hover:shadow-[0_20px_60px_rgba(34,197,94,0.2)] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? <span className="inline-flex h-4 w-4 animate-spin rounded-full border-2 border-slate-950 border-t-transparent" /> : null}
                <span>{isProcessing ? "Securing..." : "Run Checkout"}</span>
              </button>
            </div>
          </section>
        </main>

        {/* Inventory Registry */}
        <section className="mt-8 rounded-2xl border border-white/8 bg-slate-950/40 p-6 shadow-xl shadow-black/40">
          <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.32em] text-slate-500 font-semibold">📦 Inventory Registry</p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-white">Live Marketplace</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs uppercase tracking-[0.2em] text-slate-300 font-semibold">
                {displayAssets.length} indexed
              </div>
              <button
                onClick={() => fetchMarketplace()}
                className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs uppercase tracking-[0.2em] text-emerald-300 font-semibold transition hover:bg-emerald-500/20"
              >
                🔄 Live Sync
              </button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_auto]">
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search provider, type, capacity..."
              className="rounded-lg border border-white/10 bg-slate-950/50 px-4 py-2.5 text-sm text-slate-200 outline-none transition focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/10"
            />
            <button
              type="button"
              onClick={handleSearch}
              disabled={!searchQuery.trim() || searchLoading}
              className="rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2.5 text-sm font-bold uppercase tracking-[0.16em] text-slate-950 transition hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {searchLoading ? "..." : "Search"}
            </button>
          </div>

          {/* Asset Cards Grid */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {displayAssets.map((asset) => {
              const units =
                asset.availability?.units ??
                asset.availability?.availableUnits ??
                asset.availability?.quantity ??
                asset.availability?.capacity ??
                0;
              const listPrice = Number(
                asset.pricing?.list ??
                asset.pricing?.basePrice ??
                asset.pricing?.suggestedPrice ??
                asset.pricing?.price ??
                0
              );
              const retailPrice = Number(
                asset.pricing?.retail ??
                asset.pricing?.suggestedPrice ??
                asset.pricing?.price ??
                listPrice
              );
              const markdown =
                asset.pricing?.markdown ??
                (listPrice > 0 ? Math.max(0, Math.round((1 - retailPrice / listPrice) * 100)) : 0);
              const badgeLabel = asset.status === "sold" ? "SOLD" : asset.status === "reserved" ? "RESERVED" : "AVAILABLE";
              const badgeClass =
                asset.status === "sold"
                  ? "bg-rose-500/15 text-rose-300"
                  : asset.status === "reserved"
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-emerald-500/15 text-emerald-300";

              return (
                <article
                  key={asset.id}
                  className="group overflow-hidden rounded-xl border border-white/10 bg-slate-950/60 p-4 shadow-lg shadow-black/20 transition hover:-translate-y-0.5 hover:border-cyan-400/30 hover:shadow-[0_0_30px_-10px_rgba(16,185,129,0.08)]"
                >
                  {/* Header */}
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex-1">
                      <p className="text-[10px] uppercase tracking-[0.24em] text-slate-500 font-semibold">{asset.provider}</p>
                      <h3 className="mt-2 text-sm font-bold text-white">{asset.resourceType}</h3>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em] flex-shrink-0 ${badgeClass}`}>
                      {badgeLabel}
                    </span>
                  </div>

                  {/* Asset ID Block */}
                  <div className="rounded-lg border border-white/5 bg-white/3 p-3 mb-3">
                    <p className="text-[9px] uppercase tracking-[0.24em] text-slate-600 font-semibold mb-2">ID</p>
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 break-all text-[11px] leading-4 text-slate-300 font-mono">{asset.id}</code>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyId(asset.id);
                          setTargetAssetId(asset.id);
                        }}
                        className="flex-shrink-0 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400 transition hover:bg-cyan-500/10 hover:border-cyan-400/40 hover:text-cyan-300"
                      >
                        Mount
                      </button>
                    </div>
                  </div>

                  {/* Specs */}
                  <div className="grid gap-2 text-xs">
                    <div className="rounded-lg border border-white/5 bg-white/3 p-3">
                      <p className="text-[9px] uppercase tracking-[0.24em] text-slate-600 font-semibold">Capacity</p>
                      <p className="mt-1 font-bold text-white">{units > 0 ? `${units}u` : "N/A"}</p>
                      <p className="text-[10px] text-slate-500">{asset.availability.region || asset.availability.location || "global"}</p>
                    </div>
                    <div className="rounded-lg border border-white/5 bg-white/3 p-3">
                      <p className="text-[9px] uppercase tracking-[0.24em] text-slate-600 font-semibold">Price</p>
                      <p className="mt-1 font-bold text-white">${retailPrice.toLocaleString()}</p>
                      <p className="text-[10px] text-slate-500">List ${listPrice.toLocaleString()}</p>
                    </div>
                  </div>

                  {/* Markdown Badge */}
                  <div className="mt-3 rounded-lg border border-emerald-500/15 bg-emerald-500/5 px-3 py-2 text-xs">
                    <span className="font-bold text-emerald-300">-{markdown}%</span>
                    <span className="text-emerald-200/60 ml-1">markdown</span>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Search Results */}
          {searchResults.length > 0 && (
            <div className="mt-7 rounded-xl border border-white/8 bg-slate-950/50 p-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-slate-500 font-semibold">Search Results</p>
                  <h3 className="mt-1 text-lg font-bold text-white">Semantic Ranking</h3>
                </div>
                <span className="rounded-md bg-cyan-500/10 px-2 py-1 text-xs uppercase tracking-[0.16em] text-cyan-300 font-bold">
                  {searchResults.length}
                </span>
              </div>
              <div className="grid gap-3">
                {searchResults.map((result) => (
                  <div key={result.id} className="rounded-lg border border-white/8 bg-slate-950/40 p-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.24em] text-slate-500 font-semibold">{result.provider}</p>
                        <p className="mt-1 font-bold text-white text-sm">{result.resourceType}</p>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-cyan-300 flex-shrink-0">
                        {result.score.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">{result.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Status Messages */}
        {(message || error) && (
          <div className="mt-8 rounded-xl border border-white/8 bg-slate-950/60 p-5 shadow-xl shadow-black/40">
            {message && <p className="text-sm text-emerald-300 font-semibold">{message}</p>}
            {error && <p className="text-sm text-rose-400 font-semibold">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
