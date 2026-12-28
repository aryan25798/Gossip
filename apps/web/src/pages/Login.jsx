import React, { useState, useEffect } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import { FaLock, FaEnvelope, FaShieldAlt, FaUserPlus, FaSignInAlt, FaGoogle } from "react-icons/fa";
import { GossipLogo, LiquidIcon } from "../components/ui/LiquidIcon";
import { supabase } from "../supabase";
import { Sparkles, Video, Shield, Eye, EyeOff } from "lucide-react";

export default function Login() {
    const { currentUser, connectionError, loginWithEmail, signupWithEmail, loginWithGoogle } = useAuth();
    const navigate = useNavigate();

    const searchParams = new URLSearchParams(window.location.search);
    const initialMode =
        searchParams.get("mode") === "admin"
            ? "admin"
            : searchParams.get("mode") === "register"
            ? "register"
            : "login";

    const [mode, setMode] = useState(initialMode); // 'login' | 'register' | 'admin' | 'forgot' | 'recovery'
    const [displayName, setDisplayName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState({ error: "", success: "" });

    useEffect(() => {
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
            if (event === 'PASSWORD_RECOVERY') {
                setMode('recovery');
                setStatus({ error: '', success: 'Enter a new password for your account.' });
            }
        });
        return () => subscription?.unsubscribe();
    }, []);

    useEffect(() => {
        if (mode === 'recovery') return;
        if (currentUser && currentUser.claimsSettled) {
            const isAdmin =
                !!currentUser.isAdmin ||
                !!currentUser.superAdmin ||
                currentUser.role === "admin" ||
                currentUser.role === "superAdmin";
            navigate(isAdmin ? "/admin" : "/", { replace: true });
        }
    }, [currentUser, navigate, mode]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setStatus({ error: "", success: "" });

        try {
            if (mode === "recovery") {
                if (password.length < 6) {
                    throw new Error("Password must be at least 6 characters.");
                }
                if (password !== confirmPassword) {
                    throw new Error("Passwords do not match.");
                }
                const { error } = await supabase.auth.updateUser({ password });
                if (error) throw error;
                setStatus({ error: "", success: "Password updated! Redirecting..." });
                setMode("login");
                setPassword("");
                setConfirmPassword("");
                setTimeout(() => navigate("/", { replace: true }), 800);
            } else if (mode === "forgot") {
                const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                    redirectTo: `${window.location.origin}/login`,
                });
                if (error) throw error;
                setStatus({
                    error: "",
                    success: "Password reset link sent. Check your inbox to reset your password.",
                });
            } else if (mode === "register") {
                if (password.length < 6) {
                    throw new Error("Password must be at least 6 characters.");
                }
                if (password !== confirmPassword) {
                    throw new Error("Passwords do not match.");
                }
                await signupWithEmail(email, password, displayName);
                setStatus({
                    error: "",
                    success: "Account created! If email confirmation is enabled, check your email, or sign in now.",
                });
            } else {
                const user = await loginWithEmail(email, password);
                if (mode === "admin" || user?.role === "admin" || user?.role === "superAdmin") {
                    navigate("/admin", { replace: true });
                } else {
                    navigate("/", { replace: true });
                }
            }
        } catch (error) {
            setStatus({ error: error.message || "Authentication failed. Please check your credentials.", success: "" });
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleAuth = async () => {
        setLoading(true);
        setStatus({ error: "", success: "" });
        try {
            await loginWithGoogle();
        } catch (err) {
            setStatus({ error: err.message || "Google Sign-In failed.", success: "" });
            setLoading(false);
        }
    };

    return (
        <div className="h-[100dvh] w-full overflow-y-auto bg-background text-foreground font-sans selection:bg-primary/20 relative">
            <div className="pointer-events-none fixed inset-0 overflow-hidden -z-10">
                <div className="absolute -top-32 -left-24 h-96 w-96 rounded-full bg-teal-400/20 blur-3xl" />
                <div className="absolute -bottom-32 -right-24 h-[440px] w-[440px] rounded-full bg-blue-500/20 blur-3xl" />
            </div>

            <div className="min-h-full w-full flex flex-col lg:flex-row">
                {/* Left Hero Panel (Desktop) */}
                <div className="hidden lg:flex w-1/2 relative items-center justify-center p-12">
                    <div className="liquid-card max-w-lg w-full p-10 space-y-8">
                        <GossipLogo size={76} />
                        <div className="space-y-4">
                            <h1 className="text-4xl xl:text-5xl font-extrabold tracking-tight text-foreground leading-tight">
                                Connect with{" "}
                                <span className="gossip-gradient-text">fluid speed.</span>
                            </h1>
                            <p className="text-base xl:text-lg text-text-2 leading-relaxed">
                                Real-time messaging, Full HD video calls, Web Push alerts, and liquid design crafted for every screen.
                            </p>
                        </div>
                        <div className="grid grid-cols-3 gap-3 pt-2">
                            <div className="p-3 rounded-2xl bg-surface-elevated/80 border border-border/50 flex flex-col gap-2">
                                <LiquidIcon tone="ocean" size="sm" interactive={false}><Video className="w-4 h-4" /></LiquidIcon>
                                <span className="text-xs font-semibold">1080p Calls</span>
                            </div>
                            <div className="p-3 rounded-2xl bg-surface-elevated/80 border border-border/50 flex flex-col gap-2">
                                <LiquidIcon tone="violet" size="sm" interactive={false}><Sparkles className="w-4 h-4" /></LiquidIcon>
                                <span className="text-xs font-semibold">Gossip AI</span>
                            </div>
                            <div className="p-3 rounded-2xl bg-surface-elevated/80 border border-border/50 flex flex-col gap-2">
                                <LiquidIcon tone="emerald" size="sm" interactive={false}><Shield className="w-4 h-4" /></LiquidIcon>
                                <span className="text-xs font-semibold">RLS Protected</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Auth Form */}
                <div className="w-full lg:w-1/2 flex items-center justify-center p-4 sm:p-8 lg:p-12 my-auto">
                    <div className="liquid-card w-full max-w-md p-6 sm:p-8 space-y-6">
                        <div className="flex flex-col items-center lg:items-start text-center lg:text-left gap-3">
                            <div className="lg:hidden">
                                <GossipLogo size={54} />
                            </div>
                            <div className="space-y-1">
                                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                                    {mode === "admin"
                                        ? "Admin Access"
                                        : mode === "register"
                                        ? "Create Account"
                                        : mode === "forgot"
                                        ? "Reset Password"
                                        : mode === "recovery"
                                        ? "Set New Password"
                                        : "Welcome back"}
                                </h2>
                                <p className="text-sm text-text-2">
                                    {mode === "admin"
                                        ? "Sign in with your administrator credentials."
                                        : mode === "register"
                                        ? "Join Gossip today with email or Google."
                                        : mode === "forgot"
                                        ? "Enter your email to receive a password reset link."
                                        : mode === "recovery"
                                        ? "Choose a strong new password for your account."
                                        : "Sign in to continue to Gossip."}
                                </p>
                            </div>
                        </div>

                        {connectionError && (
                            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs sm:text-sm font-medium">
                                {connectionError}
                            </div>
                        )}

                        {status.error && (
                            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs sm:text-sm font-medium">
                                {status.error}
                            </div>
                        )}

                        {status.success && (
                            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-medium">
                                {status.success}
                            </div>
                        )}

                        {mode !== "admin" && mode !== "forgot" && mode !== "recovery" && (
                            <div className="space-y-4">
                                <button
                                    type="button"
                                    onClick={handleGoogleAuth}
                                    disabled={loading}
                                    className="w-full flex items-center justify-center gap-3 px-4 py-3 border border-border/80 rounded-2xl bg-surface-elevated/80 hover:bg-surface-elevated text-foreground font-semibold transition-all shadow-sm active:scale-[0.98] disabled:opacity-50"
                                >
                                    <FaGoogle className="text-rose-500 text-base" />
                                    <span>{mode === "register" ? "Sign up with Google" : "Continue with Google"}</span>
                                </button>

                                <div className="relative">
                                    <div className="absolute inset-0 flex items-center">
                                        <span className="w-full border-t border-border/70" />
                                    </div>
                                    <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                                        <span className="bg-surface px-3 text-text-2">or with email</span>
                                    </div>
                                </div>
                            </div>
                        )}

                        <form onSubmit={handleSubmit} className="space-y-4">
                            {mode === "register" && (
                                <div className="space-y-1.5">
                                    <label className="text-xs font-semibold uppercase tracking-wider text-text-2">Full Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={displayName}
                                        onChange={(e) => setDisplayName(e.target.value)}
                                        className="block w-full px-3.5 py-3 border border-border/80 rounded-2xl bg-surface-elevated/60 focus:ring-2 focus:ring-primary/25 focus:border-primary outline-none text-sm"
                                        placeholder="Aryan Sharma"
                                    />
                                </div>
                            )}

                            {mode !== "recovery" && (
                                <div className="space-y-1.5">
                                    <label className="text-xs font-semibold uppercase tracking-wider text-text-2">Email Address</label>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-2">
                                            <FaEnvelope className="w-4 h-4" />
                                        </div>
                                        <input
                                            type="email"
                                            required
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            className="block w-full pl-10 pr-3.5 py-3 border border-border/80 rounded-2xl bg-surface-elevated/60 focus:ring-2 focus:ring-primary/25 focus:border-primary outline-none text-sm"
                                            placeholder="name@example.com"
                                        />
                                    </div>
                                </div>
                            )}

                            {mode !== "forgot" && (
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-semibold uppercase tracking-wider text-text-2">
                                            {mode === "recovery" ? "New Password" : "Password"}
                                        </label>
                                        {mode === "login" && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setMode("forgot");
                                                    setStatus({ error: "", success: "" });
                                                }}
                                                className="text-xs text-primary font-semibold hover:underline"
                                            >
                                                Forgot password?
                                            </button>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-text-2">
                                            <FaLock className="w-4 h-4" />
                                        </div>
                                        <input
                                            type={showPassword ? "text" : "password"}
                                            required
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            className="block w-full pl-10 pr-10 py-3 border border-border/80 rounded-2xl bg-surface-elevated/60 focus:ring-2 focus:ring-primary/25 focus:border-primary outline-none text-sm"
                                            placeholder="••••••••"
                                        />
                                        <button
                                            type="button"
                                            aria-label={showPassword ? "Hide password" : "Show password"}
                                            onClick={() => setShowPassword((s) => !s)}
                                            className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-text-2 hover:text-text-1"
                                        >
                                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {(mode === "register" || mode === "recovery") && (
                                <div className="space-y-1.5">
                                    <label className="text-xs font-semibold uppercase tracking-wider text-text-2">Confirm Password</label>
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        required
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                        className="block w-full px-3.5 py-3 border border-border/80 rounded-2xl bg-surface-elevated/60 focus:ring-2 focus:ring-primary/25 focus:border-primary outline-none text-sm"
                                        placeholder="••••••••"
                                    />
                                </div>
                            )}

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full flex items-center justify-center gap-2 px-6 py-3.5 gossip-brand-gradient text-white font-semibold rounded-2xl transition-all shadow-liquid hover:brightness-105 active:scale-[0.98] disabled:opacity-50"
                            >
                                {loading ? (
                                    <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                ) : mode === "admin" ? (
                                    <>
                                        <FaShieldAlt />
                                        <span>Access Admin Dashboard</span>
                                    </>
                                ) : mode === "register" ? (
                                    <>
                                        <FaUserPlus />
                                        <span>Create Account</span>
                                    </>
                                ) : mode === "forgot" ? (
                                    <span>Send Reset Link</span>
                                ) : mode === "recovery" ? (
                                    <span>Update Password</span>
                                ) : (
                                    <>
                                        <FaSignInAlt />
                                        <span>Sign In</span>
                                    </>
                                )}
                            </button>
                        </form>

                        <div className="flex flex-col gap-2 pt-1 text-center text-sm">
                            {mode === "login" ? (
                                <>
                                    <p className="text-text-2">
                                        Don&apos;t have an account?{" "}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setMode("register");
                                                setStatus({ error: "", success: "" });
                                            }}
                                            className="text-primary font-semibold hover:underline"
                                        >
                                            Sign up
                                        </button>
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMode("admin");
                                            setEmail("");
                                            setStatus({ error: "", success: "" });
                                        }}
                                        className="text-xs text-text-2 hover:text-primary transition-colors"
                                    >
                                        Administrator Login
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMode("login");
                                        setStatus({ error: "", success: "" });
                                    }}
                                    className="text-xs text-primary font-semibold hover:underline"
                                >
                                    Back to Sign In
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
