import React, { useState, useRef, useEffect } from "react";
import { Avatar } from "../components/ui/Avatar";
import { Input } from "../components/ui/Input";
import { Button } from "../components/ui/Button";
import { Switch } from "../components/ui/Switch";
import { Tabs } from "../components/ui/Tabs";
import { ConfirmModal } from "../components/ui/ConfirmModal";
import {
    Camera,
    Check,
    ArrowLeft,
    LogOut,
    Sun,
    Moon,
    Monitor,
    Bell,
    Shield,
    Sparkles,
    Database,
    Download,
    Trash2,
    User,
    Palette,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useNotification } from "../contexts/NotificationContext";
import { supabase } from "../supabase";
import { apiRequest, isApiConfigured } from "../lib/apiClient";
import { uploadProfilePhoto } from "../services/authService";
import { getLocationConsent, setLocationConsent } from "../utils/locationConsent";
import { purgeMemoryCache } from "../utils/mediaCache";
import { toast } from "react-hot-toast";

const DEFAULT_PREFS = {
    notifyMessages: true,
    notifyCalls: true,
    notifyFriendRequests: true,
    notifyGroups: true,
    notifyStatuses: true,
    showOnlineStatus: true,
    showLastSeen: true,
    readReceipts: true,
    enterToSend: true,
    aiSmartReplies: true,
    aiDefaultTone: "friendly",
};

const ProfilePage = () => {
    const navigate = useNavigate();
    const { currentUser, updateProfileState, refreshUserProfile, logout } = useAuth();
    const { theme, setTheme } = useTheme();
    const {
        pushSupported,
        permissionState,
        pushSubscribed,
        enablePushNotifications,
        disablePushNotifications,
    } = useNotification();

    const currentUserId = currentUser?.uid || currentUser?.id;
    const [tab, setTab] = useState("profile");
    const [name, setName] = useState(currentUser?.displayName || "");
    const [about, setAbout] = useState(currentUser?.aboutStatus || currentUser?.about || "Hey there! I am using Gossip.");
    const [photoURL, setPhotoURL] = useState(currentUser?.photoURL || null);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [locationSharing, setLocationSharing] = useState(() => getLocationConsent(currentUserId));
    const [pushMessage, setPushMessage] = useState("");
    const [prefs, setPrefs] = useState(() => {
        try {
            const raw = localStorage.getItem("gossip_user_prefs");
            return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
        } catch {
            return DEFAULT_PREFS;
        }
    });
    const [blockedUsers, setBlockedUsers] = useState([]);
    const [loadingBlocked, setLoadingBlocked] = useState(false);
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [updatingPassword, setUpdatingPassword] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [requestingDelete, setRequestingDelete] = useState(false);
    const [exporting, setExporting] = useState(false);
    const fileInputRef = useRef(null);

    useEffect(() => {
        if (currentUser) {
            setName(currentUser.displayName || "");
            setAbout(currentUser.aboutStatus || currentUser.about || "Hey there! I am using Gossip.");
            setPhotoURL(currentUser.photoURL || null);
            setLocationSharing(getLocationConsent(currentUser.uid || currentUser.id));
        }
    }, [currentUser]);

    useEffect(() => {
        if (!currentUserId || !isApiConfigured) return;
        let active = true;
        apiRequest("/users/me/preferences")
            .then((res) => {
                if (!active || !res?.preferences) return;
                const merged = { ...DEFAULT_PREFS, ...res.preferences };
                setPrefs(merged);
                try { localStorage.setItem("gossip_user_prefs", JSON.stringify(merged)); } catch { /* ignore */ }
            })
            .catch(() => {});
        return () => { active = false; };
    }, [currentUserId]);

    useEffect(() => {
        if (tab !== "privacy" || !currentUserId || !isApiConfigured) return;
        let active = true;
        setLoadingBlocked(true);
        apiRequest("/users/me/blocked")
            .then((res) => {
                if (active) setBlockedUsers(Array.isArray(res?.blocked) ? res.blocked : []);
            })
            .catch(() => {
                if (active) setBlockedUsers([]);
            })
            .finally(() => {
                if (active) setLoadingBlocked(false);
            });
        return () => { active = false; };
    }, [tab, currentUserId]);

    const updatePref = async (key, value) => {
        const next = { ...prefs, [key]: value };
        setPrefs(next);
        try { localStorage.setItem("gossip_user_prefs", JSON.stringify(next)); } catch { /* ignore */ }
        if (isApiConfigured) {
            try {
                await apiRequest("/users/me/preferences", { method: "PATCH", body: { [key]: value } });
            } catch {
                // Keep local setting; server sync will succeed once migration 0003 is applied
            }
        }
    };

    const handleUnblock = async (targetUserId) => {
        if (!isApiConfigured) return;
        try {
            await apiRequest(`/users/me/blocked/${targetUserId}`, { method: "DELETE" });
            setBlockedUsers((prev) => prev.filter((u) => (u.id || u.user_id) !== targetUserId));
            toast.success("User unblocked");
        } catch {
            toast.error("Failed to unblock user");
        }
    };

    const handleToggleLocationSharing = async () => {
        if (!currentUserId) return;
        const next = !locationSharing;
        setLocationSharing(next);
        await setLocationConsent(currentUserId, next);
        toast.success(next ? "Live location sharing enabled." : "Live location sharing disabled.");
    };

    const handleSave = async () => {
        if (!currentUserId) return;
        const trimmedName = name.trim();
        if (!trimmedName) {
            toast.error("Display name cannot be empty.");
            return;
        }
        setSaving(true);
        try {
            const { error } = await supabase.from("users").update({
                display_name: trimmedName,
                searchable_name: trimmedName.toLowerCase(),
                about_status: about.trim(),
            }).eq("id", currentUserId);
            if (error) throw error;
            if (updateProfileState) {
                updateProfileState({ displayName: trimmedName, aboutStatus: about.trim() });
            }
            toast.success("Profile updated successfully!");
        } catch (error) {
            console.error("Error updating profile:", error);
            toast.error(error?.message || "Failed to update profile.");
        } finally {
            setSaving(false);
        }
    };

    const handlePhotoUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !currentUserId) return;

        setUploading(true);
        try {
            const publicUrl = await uploadProfilePhoto(currentUserId, file);
            const freshUrl = `${publicUrl}?t=${Date.now()}`;
            setPhotoURL(freshUrl);
            if (updateProfileState) updateProfileState({ photoURL: freshUrl });
            if (refreshUserProfile) await refreshUserProfile();
            toast.success("Avatar updated!");
        } catch (err) {
            console.error("Error uploading photo:", err);
            toast.error("Failed to upload photo: " + (err.message || "Unknown error"));
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    const handleChangePassword = async (e) => {
        e.preventDefault();
        if (newPassword.length < 6) {
            toast.error("Password must be at least 6 characters.");
            return;
        }
        if (newPassword !== confirmPassword) {
            toast.error("Passwords do not match.");
            return;
        }
        setUpdatingPassword(true);
        try {
            const { error } = await supabase.auth.updateUser({ password: newPassword });
            if (error) throw error;
            setNewPassword("");
            setConfirmPassword("");
            toast.success("Password updated successfully!");
        } catch (err) {
            toast.error(err?.message || "Failed to update password.");
        } finally {
            setUpdatingPassword(false);
        }
    };

    const handleExportData = async () => {
        if (!isApiConfigured) {
            toast.error("Data export requires the backend API.");
            return;
        }
        setExporting(true);
        try {
            const data = await apiRequest("/users/me/export");
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `gossip-export-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success("Data export downloaded.");
        } catch (err) {
            toast.error(err?.message || "Failed to export data.");
        } finally {
            setExporting(false);
        }
    };

    const handleDeletionRequest = async () => {
        if (!isApiConfigured) {
            toast.error("Deletion request requires the backend API.");
            return;
        }
        setRequestingDelete(true);
        try {
            await apiRequest("/users/me/deletion-request", { method: "POST", body: { reason: "User requested via Settings" } });
            toast.success("Account deletion request submitted.");
            setShowDeleteConfirm(false);
        } catch (err) {
            toast.error(err?.message || "Failed to submit deletion request.");
        } finally {
            setRequestingDelete(false);
        }
    };

    const handleSignOut = async () => {
        try {
            await logout();
            navigate("/login", { replace: true });
        } catch {
            toast.error("Failed to sign out.");
        }
    };

    return (
        <div className="flex flex-col h-full bg-surface/50 overflow-y-auto custom-scrollbar pb-24 md:pb-8">
            {/* Header */}
            <div className="glass px-4 md:px-6 py-4 flex items-center justify-between gap-4 border-b border-border/40 sticky top-0 z-10">
                <div className="flex items-center gap-3">
                    <Link to="/" className="md:hidden text-text-2 hover:text-text-1 p-2 rounded-xl hover:bg-surface-elevated transition-colors" aria-label="Back to chats">
                        <ArrowLeft className="w-5 h-5" />
                    </Link>
                    <div>
                        <h1 className="text-lg md:text-xl font-bold text-text-1 leading-tight">Settings</h1>
                        <p className="text-xs text-text-2">Account, appearance, notifications &amp; privacy</p>
                    </div>
                </div>
                <Button variant="ghost" size="sm" onClick={handleSignOut} className="text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 gap-1.5">
                    <LogOut className="w-4 h-4" />
                    <span className="hidden sm:inline">Sign Out</span>
                </Button>
            </div>

            <div className="max-w-3xl mx-auto w-full p-4 md:p-6 space-y-5">
                <Tabs
                    activeId={tab}
                    onChange={setTab}
                    items={[
                        { id: "profile", label: "Profile", icon: User },
                        { id: "appearance", label: "Appearance", icon: Palette },
                        { id: "notifications", label: "Notifications", icon: Bell },
                        { id: "privacy", label: "Privacy", icon: Shield },
                        { id: "chat_ai", label: "Chat & AI", icon: Sparkles },
                        { id: "account", label: "Account", icon: Database },
                    ]}
                />

                    {/* PROFILE */}
                    {tab === "profile" && (
                        <div className="space-y-6">
                        <div className="flex flex-col items-center justify-center gap-3">
                            <div className="relative group cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                                <Avatar
                                    src={photoURL || currentUser?.photoURL}
                                    alt={name || currentUser?.displayName}
                                    size="2xl"
                                    className="ring-4 ring-primary/20 group-hover:opacity-80 transition-opacity w-28 h-28 sm:w-32 sm:h-32"
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 rounded-full opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Camera className="w-7 h-7 text-white mb-1" />
                                    <span className="text-[10px] text-white font-bold">{uploading ? "UPLOADING..." : "CHANGE"}</span>
                                </div>
                                {uploading && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/60 rounded-full">
                                        <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                                    </div>
                                )}
                            </div>
                            <input type="file" ref={fileInputRef} onChange={handlePhotoUpload} accept="image/*" className="hidden" />
                        </div>

                        <div className="flex flex-col gap-5 liquid-card p-5 md:p-6">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-semibold text-primary uppercase tracking-wider">Your Name</label>
                                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your name" className="bg-surface-elevated border-border" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-semibold text-primary uppercase tracking-wider">About Status</label>
                                <Input value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Hey there! I am using Gossip." className="bg-surface-elevated border-border" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-semibold text-text-2 uppercase tracking-wider">Email Address</label>
                                <Input value={currentUser?.email || ""} disabled className="bg-muted text-muted-foreground border-transparent cursor-not-allowed" />
                            </div>
                            <Button onClick={handleSave} disabled={saving} className="gossip-brand-gradient text-white w-full py-3 rounded-xl gap-2">
                                {saving ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : (<><Check className="w-4 h-4" /> Save Changes</>)}
                            </Button>
                        </div>
                        </div>
                    )}

                    {/* APPEARANCE */}
                    {tab === "appearance" && (
                        <div className="space-y-4">
                        <div className="liquid-card p-5 md:p-6 space-y-4">
                            <div>
                                <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Theme</h2>
                                <p className="text-xs text-text-2 mt-1">Choose how Gossip looks across your devices.</p>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                {[
                                    { id: "light", label: "Light", icon: Sun },
                                    { id: "dark", label: "Dark", icon: Moon },
                                    { id: "system", label: "System", icon: Monitor },
                                ].map((opt) => {
                                    const Icon = opt.icon;
                                    const active = theme === opt.id;
                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => setTheme(opt.id)}
                                            className={`p-4 rounded-2xl border flex flex-col items-center gap-2 transition-all ${
                                                active
                                                    ? "border-primary bg-primary/10 text-primary shadow-sm"
                                                    : "border-border/60 bg-surface-elevated/60 text-text-2 hover:text-text-1"
                                            }`}
                                        >
                                            <Icon className="w-5 h-5" />
                                            <span className="text-xs font-semibold">{opt.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        </div>
                    )}

                    {/* NOTIFICATIONS */}
                    {tab === "notifications" && (
                        <div className="space-y-4">
                        <div className="liquid-card p-5 md:p-6 flex items-center justify-between gap-4">
                            <div className="flex flex-col gap-1">
                                <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Browser Push Notifications</h2>
                                <p className="text-xs text-text-2">
                                    {!pushSupported
                                        ? "Push notifications are not supported in this browser."
                                        : permissionState === "denied"
                                        ? "Notifications are blocked in your browser settings."
                                        : pushSubscribed
                                        ? "Active for messages, calls, and friend requests."
                                        : "Enable alerts when Gossip is in the background."}
                                </p>
                                {pushMessage && <p className="text-xs text-primary mt-1">{pushMessage}</p>}
                            </div>
                            {pushSupported && permissionState !== "denied" && (
                                <Button
                                    type="button"
                                    variant={pushSubscribed ? "outline" : "default"}
                                    onClick={async () => {
                                        setPushMessage("");
                                        if (pushSubscribed) {
                                            await disablePushNotifications();
                                            setPushMessage("Push notifications disabled.");
                                        } else {
                                            const res = await enablePushNotifications();
                                            setPushMessage(res.ok ? "Push notifications enabled." : res.reason || "Could not enable push notifications.");
                                        }
                                    }}
                                >
                                    {pushSubscribed ? "Disable" : "Enable"}
                                </Button>
                            )}
                        </div>

                        <div className="liquid-card p-5 md:p-6 divide-y divide-border/30">
                            {[
                                { key: "notifyMessages", label: "Direct Messages", desc: "Notify on new 1:1 messages" },
                                { key: "notifyGroups", label: "Group Messages", desc: "Notify on group chat activity" },
                                { key: "notifyCalls", label: "Calls", desc: "Incoming & missed voice/video calls" },
                                { key: "notifyFriendRequests", label: "Friend Requests", desc: "New requests and acceptances" },
                                { key: "notifyStatuses", label: "Status Updates", desc: "Updates from friends" },
                            ].map((item) => (
                                <div key={item.key} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                                    <div>
                                        <p className="text-sm font-medium text-text-1">{item.label}</p>
                                        <p className="text-xs text-text-2">{item.desc}</p>
                                    </div>
                                    <Switch checked={Boolean(prefs[item.key])} onChange={(v) => updatePref(item.key, v)} aria-label={item.label} />
                                </div>
                            ))}
                        </div>
                        </div>
                    )}

                    {/* PRIVACY & SECURITY */}
                    {tab === "privacy" && (
                        <div className="space-y-4">
                        <div className="liquid-card p-5 md:p-6 divide-y divide-border/30">
                            {[
                                { key: "showOnlineStatus", label: "Show Online Status", desc: "Let friends see when you are active" },
                                { key: "showLastSeen", label: "Show Last Seen", desc: "Share your last active timestamp" },
                                { key: "readReceipts", label: "Read Receipts", desc: "Show blue checkmarks when you read messages" },
                            ].map((item) => (
                                <div key={item.key} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                                    <div>
                                        <p className="text-sm font-medium text-text-1">{item.label}</p>
                                        <p className="text-xs text-text-2">{item.desc}</p>
                                    </div>
                                    <Switch checked={Boolean(prefs[item.key])} onChange={(v) => updatePref(item.key, v)} aria-label={item.label} />
                                </div>
                            ))}
                            <div className="pt-3.5 flex items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-medium text-text-1">Live Location Sharing</p>
                                    <p className="text-xs text-text-2">Disabled by default to protect your privacy.</p>
                                </div>
                                <Switch checked={locationSharing} onChange={handleToggleLocationSharing} aria-label="Live location sharing" />
                            </div>
                        </div>

                        <div className="liquid-card p-5 md:p-6 space-y-3">
                            <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Blocked Users</h2>
                            {loadingBlocked ? (
                                <p className="text-xs text-text-2">Loading...</p>
                            ) : blockedUsers.length === 0 ? (
                                <p className="text-xs text-text-2">You haven&apos;t blocked anyone.</p>
                            ) : (
                                <div className="space-y-2">
                                    {blockedUsers.map((u) => {
                                        const uid = u.id || u.user_id || u.contact_user_id;
                                        return (
                                            <div key={uid} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-surface-elevated">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <Avatar src={u.avatar_url || u.photoURL} alt={u.display_name || "User"} size="sm" />
                                                    <span className="text-sm font-medium text-text-1 truncate">{u.display_name || u.displayName || "User"}</span>
                                                </div>
                                                <Button size="sm" variant="outline" onClick={() => handleUnblock(uid)}>Unblock</Button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <form onSubmit={handleChangePassword} className="liquid-card p-5 md:p-6 space-y-3">
                            <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Change Password</h2>
                            <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password (min 6 chars)" className="bg-surface-elevated border-border" />
                            <Input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm new password" className="bg-surface-elevated border-border" />
                            <Button type="submit" disabled={updatingPassword || !newPassword}>
                                {updatingPassword ? "Updating..." : "Update Password"}
                            </Button>
                        </form>
                        </div>
                    )}

                    {/* CHAT & AI */}
                    {tab === "chat_ai" && (
                        <div className="space-y-4">
                        <div className="liquid-card p-5 md:p-6 divide-y divide-border/30">
                            <div className="pb-3.5 flex items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-medium text-text-1">Enter to Send</p>
                                    <p className="text-xs text-text-2">Press Enter to send, Shift+Enter for a new line.</p>
                                </div>
                                <Switch checked={Boolean(prefs.enterToSend)} onChange={(v) => updatePref("enterToSend", v)} aria-label="Enter to send" />
                            </div>
                            <div className="py-3.5 flex items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-medium text-text-1">AI Smart Replies</p>
                                    <p className="text-xs text-text-2">Show AI-suggested quick replies above the composer.</p>
                                </div>
                                <Switch checked={Boolean(prefs.aiSmartReplies)} onChange={(v) => updatePref("aiSmartReplies", v)} aria-label="AI smart replies" />
                            </div>
                            <div className="pt-3.5 flex items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-medium text-text-1">Default AI Rewrite Tone</p>
                                    <p className="text-xs text-text-2">Used when polishing messages with Gossip AI.</p>
                                </div>
                                <select
                                    value={prefs.aiDefaultTone || "friendly"}
                                    onChange={(e) => updatePref("aiDefaultTone", e.target.value)}
                                    className="bg-surface-elevated border border-border rounded-xl px-3 py-1.5 text-sm text-text-1 capitalize"
                                >
                                    {["friendly", "professional", "casual", "concise", "formal"].map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        </div>
                    )}

                    {/* ACCOUNT & STORAGE */}
                    {tab === "account" && (
                        <div className="space-y-4">
                        <div className="liquid-card p-5 md:p-6 flex flex-col gap-3">
                            <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Storage &amp; Data</h2>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        purgeMemoryCache();
                                        toast.success("Media memory cache cleared.");
                                    }}
                                >
                                    Clear Media Cache
                                </Button>
                                <Button type="button" variant="outline" onClick={handleExportData} disabled={exporting} className="gap-1.5">
                                    <Download className="w-4 h-4" />
                                    {exporting ? "Exporting..." : "Export My Data"}
                                </Button>
                            </div>
                        </div>

                        <div className="liquid-card p-5 md:p-6 flex flex-col gap-4">
                            <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">System &amp; Storage Health</h2>
                            <SystemHealthAudit />
                        </div>

                        <div className="liquid-card p-5 md:p-6 border border-rose-500/30 flex items-center justify-between gap-4">
                            <div>
                                <h2 className="text-sm font-bold text-rose-500 uppercase tracking-wider">Delete Account</h2>
                                <p className="text-xs text-text-2 mt-1">Submit a request to permanently delete your account and personal data.</p>
                            </div>
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setShowDeleteConfirm(true)}
                                className="text-rose-500 hover:bg-rose-500/10 gap-1.5 shrink-0"
                            >
                                <Trash2 className="w-4 h-4" /> Request Deletion
                            </Button>
                        </div>
                        </div>
                    )}

                <div className="text-center text-xs text-text-2 pt-8 pb-4">
                    <p>Gossip v3.0 • Production Real-Time Communication</p>
                </div>
            </div>

            <ConfirmModal
                isOpen={showDeleteConfirm}
                title="Request Account Deletion"
                message="Your account deletion request will be queued for processing. This action cannot be easily undone once completed."
                confirmText="Request Deletion"
                isDestructive
                loading={requestingDelete}
                onCancel={() => setShowDeleteConfirm(false)}
                onConfirm={handleDeletionRequest}
            />
        </div>
    );
};

const SystemHealthAudit = () => {
    const [status, setStatus] = useState(null);
    const [loading, setLoading] = useState(false);

    const runAudit = async () => {
        setLoading(true);
        const checks = [];
        checks.push({
            name: "Browser Connectivity",
            status: navigator.onLine ? "pass" : "fail",
            detail: navigator.onLine ? "Online" : "Offline",
        });
        try {
            const { error } = await supabase.from("users").select("id").limit(1);
            checks.push({
                name: "Supabase PostgreSQL Database",
                status: !error ? "pass" : "fail",
                detail: !error ? "Healthy & Connected" : error.message,
            });
        } catch (e) {
            checks.push({ name: "Supabase PostgreSQL Database", status: "fail", detail: e.message });
        }
        const { data: { session } } = await supabase.auth.getSession();
        checks.push({
            name: "Supabase Auth Session",
            status: session ? "pass" : "warn",
            detail: session ? "Active Token" : "No Session",
        });
        setStatus(checks);
        setLoading(false);
    };

    return (
        <div className="flex flex-col gap-3">
            <button
                onClick={runAudit}
                disabled={loading}
                className="w-full py-2.5 text-xs font-mono font-bold uppercase tracking-widest text-primary hover:bg-primary/10 transition-colors rounded-xl border border-dashed border-primary/40"
            >
                {loading ? "Checking System..." : "Run System Diagnostics"}
            </button>

            {status && (
                <div className="flex flex-col gap-2 mt-2">
                    {status.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-surface-elevated border border-border">
                            <span className="font-medium text-text-1">{item.name}</span>
                            <span className={item.status === "pass" ? "text-emerald-500 font-semibold" : item.status === "warn" ? "text-amber-500" : "text-red-500"}>
                                {item.detail}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ProfilePage;
