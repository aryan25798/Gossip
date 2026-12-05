import React from "react";
import { Link } from "react-router-dom";
import { Lock, Video, Sparkles, ShieldCheck } from "lucide-react";
import { GossipLogo, LiquidIcon } from "../components/ui/LiquidIcon";
import { Button } from "../components/ui/Button";

export default function Home() {
    const highlights = [
        { icon: Video, label: "Full HD Video Calls", tone: "ocean" },
        { icon: Sparkles, label: "AI Smart Replies", tone: "violet" },
        { icon: ShieldCheck, label: "Realtime & RLS Secured", tone: "emerald" },
    ];

    return (
        <div className="flex flex-col items-center justify-center h-full w-full text-center p-6 md:p-10 relative overflow-hidden">
            <div className="liquid-card max-w-lg w-full p-8 md:p-10 flex flex-col items-center gap-6">
                <div className="transition-transform duration-300 hover:scale-105">
                    <GossipLogo size={84} />
                </div>

                <div className="space-y-2.5">
                    <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight gossip-gradient-text">
                        Gossip
                    </h1>
                    <p className="text-text-2 text-sm md:text-base leading-relaxed">
                        Fluid, real-time messaging, crystal-clear HD video calls, and instant status updates across all your devices.
                    </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full pt-2">
                    {highlights.map((item) => {
                        const IconComp = item.icon;
                        return (
                            <div
                                key={item.label}
                                className="flex flex-col items-center gap-2 p-3 rounded-2xl bg-surface-elevated/70 border border-border/50 dark:border-white/5"
                            >
                                <LiquidIcon tone={item.tone} size="sm" interactive={false}>
                                    <IconComp className="w-4 h-4" />
                                </LiquidIcon>
                                <span className="text-xs font-semibold text-text-1">{item.label}</span>
                            </div>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <Link to="/contacts">
                        <Button size="sm">Start a Conversation</Button>
                    </Link>
                    <Link to="/status">
                        <Button variant="outline" size="sm">View Status Updates</Button>
                    </Link>
                </div>
            </div>

            <div className="mt-6 flex items-center gap-2 text-xs text-text-2 font-medium">
                <Lock className="w-3.5 h-3.5 text-primary" />
                <span>Protected by Supabase Auth &amp; Row-Level Security</span>
            </div>
        </div>
    );
}
