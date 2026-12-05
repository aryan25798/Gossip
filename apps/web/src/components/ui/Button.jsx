import { Slot } from "@radix-ui/react-slot";
import { cn } from "../../lib/utils";
import React from "react";

const Button = React.forwardRef(({ className, variant = "primary", size = "default", asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const variants = {
        primary: "gossip-brand-gradient text-white shadow-liquid hover:brightness-105 transition-all active:scale-[0.97]",
        default: "gossip-brand-gradient text-white shadow-liquid hover:brightness-105 transition-all active:scale-[0.97]",
        surface: "bg-surface text-text-1 hover:bg-surface-elevated border border-border/70 shadow-sm active:scale-[0.98]",
        ghost: "hover:bg-surface-elevated/90 text-text-2 hover:text-text-1 transition-all active:scale-[0.96]",
        destructive: "bg-gradient-to-br from-rose-500 to-red-600 text-white hover:brightness-105 shadow-md shadow-rose-500/25 active:scale-[0.97]",
        outline: "border border-border/80 bg-surface/60 backdrop-blur-md hover:bg-surface-elevated hover:text-text-1 active:scale-[0.98]",
        link: "text-primary underline-offset-4 hover:underline",
        glass: "glass hover:bg-surface-elevated/60 text-text-1 transition-all active:scale-[0.97]",
    };

    const sizes = {
        default: "h-11 px-5 py-2.5 rounded-2xl text-[14px]",
        sm: "h-9 rounded-xl px-4 text-[13px]",
        lg: "h-12 rounded-2xl px-8 text-[15px]",
        icon: "h-10 w-10 rounded-2xl",
    };

    return (
        <Comp
            className={cn(
                "inline-flex items-center justify-center font-semibold ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
                variants[variant] || variants.primary,
                sizes[size] || sizes.default,
                className
            )}
            ref={ref}
            {...props}
        />
    );
});

Button.displayName = "Button";

export { Button };
