import React, { useState, useRef, useEffect } from "react";
import { Avatar } from "../components/ui/Avatar";
import { Input } from "../components/ui/Input";
import { Button } from "../components/ui/Button";
import { BsCamera, BsCheck } from "react-icons/bs";
import { IoArrowBack } from "react-icons/io5";
import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useNotification } from "../contexts/NotificationContext";
import { supabase } from "../supabase";
import { uploadProfilePhoto } from "../services/authService";
import { getLocationConsent, setLocationConsent } from "../utils/locationConsent";
import { toast } from "react-hot-toast";

const ProfilePage = () => {
    const { currentUser, updateProfileState, refreshUserProfile } = useAuth();
    const {
        pushSupported,
        permissionState,
        pushSubscribed,
        enablePushNotifications,
        disablePushNotifications,
    } = useNotification();
    const [pushMessage, setPushMessage] = useState("");
    const currentUserId = currentUser?.uid || currentUser?.id;
    const [name, setName] = useState(currentUser?.displayName || "");
    const [about, setAbout] = useState(currentUser?.aboutStatus || currentUser?.about || "Hey there! I am using NovaChat.");
    const [photoURL, setPhotoURL] = useState(currentUser?.photoURL || null);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [locationSharing, setLocationSharing] = useState(() => getLocationConsent(currentUserId));
    const fileInputRef = useRef(null);

    useEffect(() => {
        if (currentUser) {
            setName(currentUser.displayName || "");
            setAbout(currentUser.aboutStatus || currentUser.about || "Hey there! I am using NovaChat.");
            setPhotoURL(currentUser.photoURL || null);
            setLocationSharing(getLocationConsent(currentUser.uid || currentUser.id));
        }
    }, [currentUser]);

    const handleToggleLocationSharing = async () => {
        if (!currentUserId) return;
        const next = !locationSharing;
        setLocationSharing(next);
        await setLocationConsent(currentUserId, next);
        toast.success(next ? "Live location sharing enabled." : "Live location sharing disabled.");
    };

    const handleSave = async () => {
        if (!currentUserId) return;
        setSaving(true);
        try {
            await supabase.from('users').update({
                display_name: name,
                searchable_name: name.toLowerCase(),
                about_status: about
            }).eq('id', currentUserId);
            if (updateProfileState) {
                updateProfileState({ displayName: name, aboutStatus: about });
            }
            toast.success("Profile updated successfully!");
        } catch (error) {
            console.error("Error updating profile:", error);
            toast.error("Failed to update profile.");
        } finally {
            setSaving(false);
        }
    };

    const handlePhotoUpload = async (e) => {
        const file = e.target.files[0];
        if (!file || !currentUserId) return;

        setUploading(true);
        try {
            const publicUrl = await uploadProfilePhoto(currentUserId, file);
            const freshUrl = `${publicUrl}?t=${Date.now()}`;
            setPhotoURL(freshUrl);
            if (updateProfileState) {
                updateProfileState({ photoURL: freshUrl });
            }
            if (refreshUserProfile) {
                await refreshUserProfile();
            }
            toast.success("Avatar updated!");
        } catch (err) {
            console.error("Error uploading photo:", err);
            toast.error("Failed to upload photo: " + (err.message || "Unknown error"));
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    return (
        <div className="flex flex-col h-full bg-surface/50 overflow-y-auto custom-scrollbar pb-24 md:pb-8">
            {/* Header */}
            <div className="glass px-4 md:px-6 py-4 flex items-center gap-4 border-b border-border/40 sticky top-0 z-10">
                <Link to="/" className="md:hidden text-text-2 hover:text-text-1 p-2 rounded-xl hover:bg-surface-elevated transition-colors" aria-label="Back to chats">
                    <IoArrowBack className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-lg md:text-xl font-bold text-text-1 leading-tight">Profile & Settings</h1>
                    <p className="text-xs text-text-2">Account, notifications & privacy</p>
                </div>
            </div>

            <div className="max-w-2xl mx-auto w-full p-4 md:p-6 flex flex-col gap-6">
                {/* Avatar Section */}
                <div className="flex flex-col items-center justify-center gap-4">
                    <div className="relative group cursor-pointer" onClick={() => fileInputRef.current?.click()}>
                        <Avatar
                            src={photoURL || currentUser?.photoURL}
                            alt={name || currentUser?.displayName}
                            size="2xl"
                            className="ring-4 ring-primary/20 group-hover:opacity-80 transition-opacity w-32 h-32"
                        />
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 rounded-full opacity-0 group-hover:opacity-100 transition-opacity">
                            <BsCamera className="w-8 h-8 text-white mb-1" />
                            <span className="text-[10px] text-white font-bold">{uploading ? "UPLOADING..." : "CHANGE PHOTO"}</span>
                        </div>
                        {uploading && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/60 rounded-full">
                                <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                            </div>
                        )}
                    </div>
                    <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handlePhotoUpload}
                        accept="image/*"
                        className="hidden"
                    />
                    <div className="text-center">
                        <p className="text-xs text-text-2">Click to upload a new profile avatar</p>
                    </div>
                </div>

                {/* Form Fields */}
                <div className="flex flex-col gap-5 liquid-card p-5 md:p-6">
                    {/* Name */}
                    <div className="flex flex-col gap-2">
                        <label className="text-xs font-semibold text-primary uppercase tracking-wider">Your Name</label>
                        <Input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Enter your name"
                            className="bg-surface-elevated border-border"
                        />
                        <p className="text-xs text-text-2">
                            This is not your username or pin. This name will be visible to your Gossip contacts.
                        </p>
                    </div>

                    {/* About */}
                    <div className="flex flex-col gap-2">
                        <label className="text-xs font-semibold text-primary uppercase tracking-wider">About Status</label>
                        <Input
                            value={about}
                            onChange={(e) => setAbout(e.target.value)}
                            placeholder="Enter your status"
                            className="bg-surface-elevated border-border"
                        />
                    </div>

                    {/* Email Display */}
                    <div className="flex flex-col gap-2">
                        <label className="text-xs font-semibold text-text-2 uppercase tracking-wider">Email Address</label>
                        <Input
                            value={currentUser?.email || ""}
                            disabled
                            className="bg-muted text-muted-foreground border-transparent cursor-not-allowed"
                        />
                    </div>

                    {/* Save Button */}
                    <Button
                        onClick={handleSave}
                        disabled={saving}
                        className="bg-primary hover:bg-primary/90 text-white w-full py-3 rounded-xl flex items-center justify-center gap-2 mt-2"
                    >
                        {saving ? (
                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                            <>
                                <BsCheck className="w-5 h-5" />
                                <span>Save Changes</span>
                            </>
                        )}
                    </Button>
                </div>

                {/* Push & Browser Notifications Card */}
                <div className="liquid-card p-5 md:p-6 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-1">
                        <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Push Notifications</h2>
                        <p className="text-xs text-text-2">
                            {!pushSupported
                                ? "Push notifications are not supported in this browser."
                                : permissionState === "denied"
                                ? "Notifications are blocked in your browser settings. Re-enable them in site settings."
                                : pushSubscribed
                                ? "Push notifications are active for messages, calls, and friend requests."
                                : "Enable browser push alerts when Gossip is closed or in the background."}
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
                                    setPushMessage(
                                        res.ok
                                            ? "Push notifications enabled."
                                            : res.reason || "Could not enable push notifications."
                                    );
                                }
                            }}
                        >
                            {pushSubscribed ? "Disable" : "Enable"}
                        </Button>
                    )}
                </div>

                {/* Privacy & Location Consent Card */}
                <div className="liquid-card p-5 md:p-6 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-1">
                        <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">Privacy &amp; Location Sharing</h2>
                        <p className="text-xs text-text-2">
                            Share approximate live location only while opted in. Disabled by default to protect your privacy.
                        </p>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={locationSharing}
                        onClick={handleToggleLocationSharing}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${locationSharing ? 'bg-primary' : 'bg-muted'}`}
                    >
                        <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${locationSharing ? 'translate-x-5' : 'translate-x-0'}`}
                        />
                    </button>
                </div>

                {/* System Audit Card */}
                <div className="liquid-card p-5 md:p-6 flex flex-col gap-4">
                    <h2 className="text-sm font-bold text-text-1 uppercase tracking-wider">System & Storage Health</h2>
                    <SystemHealthAudit />
                </div>

                {/* Version info */}
                <div className="text-center text-xs text-text-2 pb-6">
                    <p>Gossip v2.0 • Real-Time Communication</p>
                    <p className="opacity-70 mt-1">HyperOS & ColorOS Inspired Liquid Design</p>
                </div>
            </div>
        </div>
    );
};

const SystemHealthAudit = () => {
    const [status, setStatus] = useState(null);
    const [loading, setLoading] = useState(false);

    const runAudit = async () => {
        setLoading(true);
        const checks = [];

        // 1. Browser Check
        checks.push({
            name: "Browser Connectivity",
            status: navigator.onLine ? "pass" : "fail",
            detail: navigator.onLine ? "Online" : "Offline"
        });

        // 2. Supabase Connection Check
        try {
            const { error } = await supabase.from('users').select('id').limit(1);
            if (!error) {
                checks.push({
                    name: "Supabase PostgreSQL Database",
                    status: "pass",
                    detail: "Healthy & Connected"
                });
            } else {
                checks.push({
                    name: "Supabase PostgreSQL Database",
                    status: "fail",
                    detail: error.message
                });
            }
        } catch (e) {
            checks.push({
                name: "Supabase PostgreSQL Database",
                status: "fail",
                detail: e.message
            });
        }

        // 3. Supabase Auth Session
        const { data: { session } } = await supabase.auth.getSession();
        checks.push({
            name: "Supabase Auth Session",
            status: session ? "pass" : "warn",
            detail: session ? "Active Token" : "No Session"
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
                {loading ? "Checking System..." : "Run Supabase Diagnostics"}
            </button>

            {status && (
                <div className="flex flex-col gap-2 mt-2">
                    {status.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-surface-elevated border border-border">
                            <span className="font-medium text-text-1">{item.name}</span>
                            <span className={item.status === 'pass' ? 'text-emerald-500 font-semibold' : item.status === 'warn' ? 'text-amber-500' : 'text-red-500'}>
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
