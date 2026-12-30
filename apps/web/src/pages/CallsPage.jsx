import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft as IoArrowBack, Phone as IoCall } from "lucide-react";
import CallHistory from "../components/CallHistory";
import { LiquidIcon } from "../components/ui/LiquidIcon";

const CallsPage = () => {
    return (
        <div className="flex flex-col h-full bg-surface/50 relative max-w-full overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-4 md:px-6 py-3.5 glass border-b border-border/40 shrink-0 z-20">
                <div className="flex items-center gap-3">
                    <Link to="/" className="md:hidden text-text-1 hover:bg-surface-elevated p-2 rounded-xl transition-colors" aria-label="Back to chats">
                        <IoArrowBack className="w-5 h-5" />
                    </Link>
                    <LiquidIcon tone="emerald" size="md">
                        <IoCall className="w-4 h-4" />
                    </LiquidIcon>
                    <div>
                        <h1 className="text-lg md:text-xl font-bold text-text-1 leading-tight">Calls</h1>
                        <p className="text-xs text-text-2">Voice & Full HD video history</p>
                    </div>
                </div>
                <Link
                    to="/contacts"
                    className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl gossip-brand-gradient text-white text-xs font-semibold shadow-liquid hover:brightness-110 transition-all"
                >
                    <IoCall className="w-3.5 h-3.5" /> New Call
                </Link>
            </div>

            {/* Call History List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar max-w-4xl w-full mx-auto">
                <CallHistory />
            </div>

            {/* Floating Action Button for New Call on Mobile */}
            <div className="sm:hidden fixed bottom-24 right-5 z-30">
                <Link to="/contacts" aria-label="Start new call">
                    <button className="gossip-brand-gradient text-white p-4 rounded-[20px] shadow-liquid-lg hover:brightness-110 active:scale-95 transition-all">
                        <IoCall className="w-6 h-6" />
                    </button>
                </Link>
            </div>
        </div>
    );
};

export default CallsPage;
