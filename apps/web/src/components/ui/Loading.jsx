import React from "react";
import { GossipLogo } from "./LiquidIcon";

export default function Loading({ message = "Connecting to Gossip..." }) {
    return (
        <div className="relative flex flex-col items-center justify-center h-[100dvh] w-full bg-background text-foreground overflow-hidden select-none px-6">
            <div className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-teal-400/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl" />

            <div className="relative z-10 flex flex-col items-center gap-5">
                <div className="animate-pulse">
                    <GossipLogo size={72} />
                </div>
                <div className="flex flex-col items-center gap-2 text-center">
                    <h2 className="text-xl font-bold tracking-tight gossip-gradient-text">Gossip</h2>
                    <p className="text-xs font-medium text-text-2">{message}</p>
                </div>
                <div className="w-36 h-1.5 rounded-full bg-muted overflow-hidden">
                    <div className="h-full w-1/2 rounded-full gossip-brand-gradient animate-pulse" />
                </div>
            </div>
        </div>
    );
}
