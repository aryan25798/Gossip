import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import('tailwindcss').Config} */
export default {
    darkMode: 'class',
    content: [
        path.join(__dirname, 'index.html'),
        path.join(__dirname, 'src/**/*.{js,ts,jsx,tsx}'),
    ],
    theme: {
        screens: {
            xs: '431px',
            sm: '601px',
            md: '768px',
            lg: '1025px',
            xl: '1441px',
            '2xl': '1921px',
        },
        extend: {
            colors: {
                background: 'hsl(var(--background))',
                foreground: 'hsl(var(--foreground))',
                surface: {
                    DEFAULT: 'hsl(var(--surface))',
                    elevated: 'hsl(var(--surface-elevated))',
                },
                primary: {
                    DEFAULT: 'hsl(var(--primary))',
                    foreground: 'hsl(var(--primary-foreground))',
                },
                secondary: {
                    DEFAULT: 'hsl(var(--secondary))',
                    foreground: 'hsl(var(--secondary-foreground))',
                },
                accent: {
                    DEFAULT: 'hsl(var(--accent))',
                    foreground: 'hsl(var(--accent-foreground))',
                },
                muted: {
                    DEFAULT: 'hsl(var(--muted))',
                    foreground: 'hsl(var(--muted-foreground))',
                },
                text: {
                    1: 'hsl(var(--text-1))',
                    2: 'hsl(var(--text-2))',
                },
                border: 'hsl(var(--border))',
                whatsapp: {
                    teal: '#0EA5A0',
                    light: '#14B8A6',
                    dark: '#0F766E',
                    background: '#EEF4F8',
                    backgroundDark: '#070B14',
                    chatBubbleOut: '#D1FAE5',
                    chatBubbleIn: '#FFFFFF',
                    chatBubbleOutDark: '#0D4A45',
                    chatBubbleInDark: '#131C2E',
                },
            },
            borderRadius: {
                bubble: '20px',
                'bubble-sm': '14px',
                squircle: '16px',
                lg: 'var(--radius)',
                md: 'calc(var(--radius) - 2px)',
                sm: 'calc(var(--radius) - 4px)',
            },
            fontFamily: {
                sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'ui-sans-serif', 'sans-serif'],
            },
            boxShadow: {
                premium: '0 2px 6px rgba(15, 23, 42, 0.05), 0 12px 28px -8px rgba(15, 23, 42, 0.09)',
                'premium-hover': '0 14px 30px -8px rgba(14, 165, 160, 0.18), 0 6px 14px -4px rgba(15, 23, 42, 0.08)',
                liquid: 'inset 0 1px 0 rgba(255,255,255,0.45), 0 10px 24px -8px rgba(14, 165, 160, 0.35)',
            },
            animation: {
                'fade-in': 'fade-in 0.25s ease-out',
                'slide-up': 'slide-up 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
            },
            keyframes: {
                'fade-in': {
                    '0%': { opacity: '0' },
                    '100%': { opacity: '1' },
                },
                'slide-up': {
                    '0%': { transform: 'translateY(10px)', opacity: '0' },
                    '100%': { transform: 'translateY(0)', opacity: '1' },
                },
            },
        },
    },
    plugins: [],
};
