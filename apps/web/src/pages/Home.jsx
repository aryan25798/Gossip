import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, Video, ShieldCheck, MessageSquare } from 'lucide-react';
import { GossipLogo } from '../components/ui/LiquidIcon';
import { Button } from '../components/ui/Button';

export default function Home() {
    const highlights = [
        { icon: MessageSquare, label: 'Realtime Messaging' },
        { icon: Video, label: 'HD Voice & Video' },
        { icon: ShieldCheck, label: 'Protected by RLS' },
    ];

    return (
        <div className="flex flex-col items-center justify-center h-full w-full text-center p-6 md:p-10 bg-background">
            <div className="max-w-md w-full flex flex-col items-center gap-6">
                <GossipLogo size={64} />

                <div className="space-y-2">
                    <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-text-1">
                        Gossip
                    </h1>
                    <p className="text-text-2 text-sm leading-relaxed">
                        Select a conversation to start messaging, or connect with a contact for voice and video calls.
                    </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-text-2 pt-1">
                    {highlights.map((item) => {
                        const IconComp = item.icon;
                        return (
                            <div key={item.label} className="inline-flex items-center gap-1.5">
                                <IconComp size={15} strokeWidth={1.8} className="text-primary" />
                                <span>{item.label}</span>
                            </div>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <Link to="/contacts">
                        <Button size="sm">New Conversation</Button>
                    </Link>
                    <Link to="/status">
                        <Button variant="outline" size="sm">Status Updates</Button>
                    </Link>
                </div>
            </div>

            <div className="mt-10 flex items-center gap-1.5 text-xs text-text-2">
                <Lock size={13} strokeWidth={1.8} />
                <span>Authenticated with Supabase &amp; Row-Level Security</span>
            </div>
        </div>
    );
}
