import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { adminService } from '../../services/adminService';
import { supabase } from '../../supabase';
import { useAuth } from '../../contexts/AuthContext';
import { format } from 'date-fns';
import {
    MapPin, Search, RefreshCw, Crosshair, ExternalLink,
    Layers, AlertCircle, CheckCircle2, ChevronLeft, X,
    Key, Settings, Globe, Shield, Radio, Check
} from 'lucide-react';

// Controller to smoothly pan & zoom to target coordinates
function MapController({ selectedCoords }) {
    const map = useMap();
    useEffect(() => {
        if (selectedCoords && selectedCoords.lat && selectedCoords.lng) {
            map.flyTo([selectedCoords.lat, selectedCoords.lng], 15, { duration: 1.5 });
        }
    }, [selectedCoords, map]);
    return null;
}

// Custom HTML Avatar Marker for Leaflet
const createAvatarIcon = (user) => {
    const isOnline = Boolean(user.isOnline);
    const borderColor = isOnline ? '#0ea091' : '#64748b';
    const avatarSrc = user.photoURL || `https://api.dicebear.com/9.x/avataaars/svg?seed=${user.userId || user.uid}`;

    return L.divIcon({
        className: 'location-pin-marker',
        html: `
            <div style="display: flex; flex-direction: column; align-items: center; cursor: pointer;">
                <div style="position: relative; width: 38px; height: 38px; border-radius: 50%; border: 2px solid ${borderColor}; box-shadow: 0 2px 8px rgba(15,23,42,0.28); background: #0f172a; overflow: hidden;">
                    <img src="${avatarSrc}" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.src='https://api.dicebear.com/9.x/avataaars/svg?seed=fallback'" />
                    <div style="position: absolute; bottom: 1px; right: 1px; width: 9px; height: 9px; border-radius: 50%; background: ${isOnline ? '#10b981' : '#64748b'}; border: 1.5px solid #0f172a;"></div>
                </div>
                <div style="margin-top: 3px; padding: 1px 7px; background: rgba(15,23,42,0.88); border: 1px solid rgba(148,163,184,0.35); border-radius: 6px; font-size: 10px; font-weight: 600; color: #f8fafc; white-space: nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.3);">
                    ${(user.displayName || 'User').split(' ')[0]}
                </div>
            </div>
        `,
        iconSize: [38, 54],
        iconAnchor: [19, 54],
        popupAnchor: [0, -54]
    });
};

export const GodMap = () => {
    const { currentUser } = useAuth();
    const [locations, setLocations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedUser, setSelectedUser] = useState(null);
    const [lastSync, setLastSync] = useState(new Date());

    const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1024);

    useEffect(() => {
        const handleResize = () => {
            if (window.innerWidth >= 1280) setSidebarOpen(true);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        if (!showKeyModal) return;
        const onKey = (e) => {
            if (e.key === 'Escape') setShowKeyModal(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    });

    // Active Map Engine: 'esri-dark', 'mappls', 'esri-sat', 'osm'
    const [mapEngine, setMapEngine] = useState('esri-dark');
    const [showLayerMenu, setShowLayerMenu] = useState(false);
    const [showKeyModal, setShowKeyModal] = useState(false);

    // MapmyIndia / Mappls Credentials state (env-driven or session-only; never persisted in localStorage)
    const [mmiKey, setMmiKey] = useState(() => (
        import.meta.env.VITE_MAPMYINDIA_API_KEY ||
        import.meta.env.VITE_MAPPLS_API_KEY ||
        ''
    ));
    const [inputKey, setInputKey] = useState(mmiKey);
    const [mmiTestStatus, setMmiTestStatus] = useState(null); // { testing, valid, error }

    const mapplsContainerRef = useRef(null);
    const mapplsMapRef = useRef(null);
    const mapplsMarkersRef = useRef([]);

    // 1. Fetch initial user GPS records (only audit-log on explicit view/refresh)
    const fetchLocations = useCallback(async (logAudit = false) => {
        setError(null);
        try {
            const data = await adminService.getUserLocations(currentUser, { logAudit: Boolean(logAudit) });
            const valid = (data || []).filter(u => u.lat && u.lng && !isNaN(u.lat) && !isNaN(u.lng));
            setLocations(valid);
            setLastSync(new Date());
        } catch (err) {
            setError(err.message || 'Failed to load location telemetry.');
        } finally {
            setLoading(false);
        }
    }, [currentUser]);

    useEffect(() => {
        fetchLocations(true);
    }, [fetchLocations]);

    // 2. Real-time GPS location streaming via Supabase Realtime Channel
    useEffect(() => {
        const channel = supabase
            .channel('admin_user_locations_feed')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'user_locations' },
                (payload) => {
                    const row = payload.new;
                    if (!row || !row.latitude || !row.longitude) return;

                    setLocations((prev) => {
                        const index = prev.findIndex(u => u.userId === row.user_id || u.uid === row.user_id);
                        if (index >= 0) {
                            const updated = [...prev];
                            updated[index] = {
                                ...updated[index],
                                lat: row.latitude,
                                lng: row.longitude,
                                isOnline: row.is_online,
                                platform: row.platform || updated[index].platform,
                                updatedAt: row.updated_at || new Date().toISOString()
                            };
                            return updated;
                        } else {
                            fetchLocations();
                            return prev;
                        }
                    });
                    setLastSync(new Date());
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [fetchLocations]);

    // 3. Test MapmyIndia / Mappls Key
    const testMapmyIndiaKey = async (keyToTest) => {
        const k = (keyToTest || mmiKey).trim();
        if (!k) {
            setMmiTestStatus({ testing: false, valid: false, error: 'Please enter a MapmyIndia / Mappls API key.' });
            return;
        }

        setMmiTestStatus({ testing: true, valid: false, error: null });
        try {
            const res = await fetch(`https://apis.mappls.com/advancedmaps/api/${k}/map_sdk?v=3.0`, { method: 'GET' });
            if (res.ok || res.status === 200) {
                setMmiTestStatus({ testing: false, valid: true, error: null });
            } else {
                const text = await res.text();
                let errMsg = `Server returned HTTP ${res.status}`;
                try {
                    const json = JSON.parse(text);
                    if (json.error_description || json.error) {
                        errMsg = json.error_description || json.error;
                    }
                } catch {
                    // text error
                }
                setMmiTestStatus({ testing: false, valid: false, error: errMsg });
            }
        } catch (err) {
            setMmiTestStatus({ testing: false, valid: false, error: err.message || 'Network error reaching MapmyIndia.' });
        }
    };

    // Apply MapmyIndia key for current session only (avoid persisting API keys in localStorage)
    const handleSaveKey = () => {
        const trimmed = inputKey.trim();
        setMmiKey(trimmed);
        testMapmyIndiaKey(trimmed);
    };

    const renderMapplsMarkers = useCallback(() => {
        if (!window.mappls || !mapplsMapRef.current) return;
        mapplsMarkersRef.current.forEach(m => m.remove && m.remove());
        mapplsMarkersRef.current = [];

        locations.forEach(user => {
            try {
                const marker = new window.mappls.Marker({
                    map: mapplsMapRef.current,
                    position: { lat: user.lat, lng: user.lng },
                    popupHtml: `
                        <div style="font-family: sans-serif; font-size: 11px; padding: 6px; color: #0f172a;">
                            <strong>${user.displayName || 'User'}</strong><br/>
                            <span>${user.email || ''}</span><br/>
                            <span>Status: ${user.isOnline ? 'Online' : 'Offline'}</span>
                        </div>
                    `
                });
                mapplsMarkersRef.current.push(marker);
            } catch (e) {
                console.debug('[GodMap] Mappls marker error:', e);
            }
        });
    }, [locations]);

    const initMapplsMap = useCallback(() => {
        if (!window.mappls || !mapplsContainerRef.current) return;
        try {
            if (mapplsMapRef.current) return;
            const center = locations.length > 0
                ? [locations[0].lat, locations[0].lng]
                : [20.5937, 78.9629];

            mapplsMapRef.current = new window.mappls.Map(mapplsContainerRef.current, {
                center,
                zoom: 5
            });

            renderMapplsMarkers();
        } catch (err) {
            console.warn('[GodMap] Mappls init notice:', err);
        }
    }, [locations, renderMapplsMarkers]);

    // 4. Mappls SDK loader when 'mappls' engine is active
    useEffect(() => {
        if (mapEngine !== 'mappls' || !mmiKey) return;

        let script = document.getElementById('mappls-sdk-script');
        if (!script) {
            script = document.createElement('script');
            script.id = 'mappls-sdk-script';
            script.src = `https://apis.mappls.com/advancedmaps/api/${mmiKey}/map_sdk?v=3.0`;
            script.async = true;

            script.onload = () => {
                if (window.mappls || window.MapmyIndia) {
                    initMapplsMap();
                } else {
                    setMapEngine('esri-dark');
                }
            };

            script.onerror = () => {
                setMapEngine('esri-dark');
            };

            document.head.appendChild(script);
        } else if (window.mappls) {
            initMapplsMap();
        }
    }, [mapEngine, mmiKey, initMapplsMap]);

    useEffect(() => {
        if (mapEngine === 'mappls' && mapplsMapRef.current) {
            renderMapplsMarkers();
        }
    }, [mapEngine, renderMapplsMarkers]);

    const filteredUsers = useMemo(() => {
        if (!searchQuery.trim()) return locations;
        const q = searchQuery.toLowerCase();
        return locations.filter(u =>
            u.displayName?.toLowerCase().includes(q) ||
            u.email?.toLowerCase().includes(q)
        );
    }, [locations, searchQuery]);

    const onlineCount = useMemo(() => {
        return locations.filter(u => u.isOnline).length;
    }, [locations]);

    const defaultCenter = useMemo(() => {
        if (locations.length > 0) {
            return [locations[0].lat, locations[0].lng];
        }
        return [20.5937, 78.9629]; // India / Global
    }, [locations]);

    const handleSelectNode = (user) => {
        setSelectedUser(user);
        if (mapEngine === 'mappls' && mapplsMapRef.current) {
            try {
                mapplsMapRef.current.setCenter([user.lat, user.lng]);
                mapplsMapRef.current.setZoom(14);
            } catch (e) {
                console.debug(e);
            }
        }
        // Auto-minimize drawer on mobile and tablet to view the map
        if (window.innerWidth < 1280) {
            setSidebarOpen(false);
        }
    };

    return (
        <div className="relative h-full w-full bg-slate-950 overflow-hidden font-sans select-none">
            {/* Top Right Tactical Ribbon */}
            <div className="absolute top-3 right-3 z-[1000] flex items-center gap-1.5 sm:gap-2">
                {/* Active Provider Badge */}
                <div className="hidden xs:flex px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-800 text-xs font-semibold text-slate-200 shadow-xl items-center gap-1.5 sm:gap-2">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
                    <span className="hidden md:inline text-slate-400">Provider:</span>
                    <span className="text-cyan-400 font-bold uppercase tracking-wider text-[10px] sm:text-[11px] truncate max-w-[90px] sm:max-w-[150px] md:max-w-none">
                        {mapEngine === 'mappls'
                            ? 'Mappls'
                            : mapEngine === 'esri-sat'
                            ? 'Satellite'
                            : mapEngine === 'osm'
                            ? 'OpenStreetMap'
                            : 'Esri Dark Gray'}
                    </span>
                </div>

                {/* Layer Switcher Button */}
                <div className="relative">
                    <button
                        onClick={() => setShowLayerMenu(!showLayerMenu)}
                        className="p-2 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-800 text-cyan-400 hover:text-white hover:bg-slate-800 transition-all shadow-xl"
                        title="Change Radar Layer"
                    >
                        <Layers size={16} />
                    </button>

                    {showLayerMenu && (
                        <div className="absolute right-0 top-11 w-64 bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-2 z-[1001] space-y-1 animate-in fade-in zoom-in-95 duration-150">
                            <div className="px-3 py-1.5 text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                                Select Radar Engine
                            </div>

                            <button
                                onClick={() => {
                                    setMapEngine('esri-dark');
                                    setShowLayerMenu(false);
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-between ${
                                    mapEngine === 'esri-dark'
                                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-500/40'
                                        : 'text-slate-300 hover:bg-slate-800'
                                }`}
                            >
                                <div>
                                    <span>Esri Dark Gray (Default Radar)</span>
                                    <span className="block text-[10px] text-slate-400 font-normal">ArcGIS Dark Canvas · Zero Watermarks</span>
                                </div>
                                {mapEngine === 'esri-dark' && <CheckCircle2 size={13} className="text-cyan-400 shrink-0" />}
                            </button>

                            <button
                                onClick={() => {
                                    setMapEngine('mappls');
                                    setShowLayerMenu(false);
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-between ${
                                    mapEngine === 'mappls'
                                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-500/40'
                                        : 'text-slate-300 hover:bg-slate-800'
                                }`}
                            >
                                <div>
                                    <span>MapmyIndia Mappls</span>
                                    <span className="block text-[10px] text-slate-400 font-normal">Vector Maps SDK</span>
                                </div>
                                {mapEngine === 'mappls' && <CheckCircle2 size={13} className="text-cyan-400 shrink-0" />}
                            </button>

                            <button
                                onClick={() => {
                                    setMapEngine('esri-sat');
                                    setShowLayerMenu(false);
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-between ${
                                    mapEngine === 'esri-sat'
                                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-500/40'
                                        : 'text-slate-300 hover:bg-slate-800'
                                }`}
                            >
                                <div>
                                    <span>Satellite Imagery</span>
                                    <span className="block text-[10px] text-slate-400 font-normal">Esri High-Resolution World Photo</span>
                                </div>
                                {mapEngine === 'esri-sat' && <CheckCircle2 size={13} className="text-cyan-400 shrink-0" />}
                            </button>

                            <button
                                onClick={() => {
                                    setMapEngine('osm');
                                    setShowLayerMenu(false);
                                }}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-between ${
                                    mapEngine === 'osm'
                                        ? 'bg-cyan-950 text-cyan-300 border border-cyan-500/40'
                                        : 'text-slate-300 hover:bg-slate-800'
                                }`}
                            >
                                <div>
                                    <span>OpenStreetMap Standard</span>
                                    <span className="block text-[10px] text-slate-400 font-normal">Global Street & Landmark Grid</span>
                                </div>
                                {mapEngine === 'osm' && <CheckCircle2 size={13} className="text-cyan-400 shrink-0" />}
                            </button>
                        </div>
                    )}
                </div>

                {/* Map & License Settings Button */}
                <button
                    onClick={() => {
                        setShowKeyModal(true);
                        testMapmyIndiaKey();
                    }}
                    className="p-2 rounded-xl bg-slate-900/90 backdrop-blur-md border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-all shadow-xl"
                    title="MapmyIndia License & Key Settings"
                >
                    <Settings size={16} />
                </button>
            </div>

            {/* Map Rendering Container */}
            {mapEngine === 'mappls' ? (
                <div
                    ref={mapplsContainerRef}
                    id="mappls-map-canvas"
                    className="h-full w-full bg-slate-900"
                />
            ) : (
                <MapContainer
                    center={defaultCenter}
                    zoom={4}
                    maxZoom={19}
                    style={{ height: '100%', width: '100%', background: '#0a0e17' }}
                    zoomControl={false}
                >
                    {/* Zero-Watermark Dynamic Tile Layers */}
                    {mapEngine === 'esri-sat' ? (
                        <TileLayer
                            url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                            attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                            maxZoom={19}
                        />
                    ) : mapEngine === 'osm' ? (
                        <TileLayer
                            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                            maxZoom={19}
                        />
                    ) : (
                        <>
                            {/* Esri World Dark Gray Base (Clean dark vector background, NO watermarks!) */}
                            <TileLayer
                                url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
                                attribution='&copy; <a href="https://www.esri.com/">Esri</a> &mdash; Dark Gray Canvas'
                                maxZoom={19}
                                maxNativeZoom={16}
                            />
                            {/* Reference Labels Layer */}
                            <TileLayer
                                url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                                maxZoom={19}
                                maxNativeZoom={16}
                            />
                        </>
                    )}

                    <MapController selectedCoords={selectedUser} />

                    {/* Interactive Tactical Markers */}
                    {filteredUsers.map((user) => (
                        <Marker
                            key={user.userId || user.uid}
                            position={[user.lat, user.lng]}
                            icon={createAvatarIcon(user)}
                            eventHandlers={{
                                click: () => setSelectedUser(user)
                            }}
                        >
                            <Popup className="tactical-popup">
                                <div className="p-3 bg-slate-900 text-white rounded-xl font-sans min-w-[220px]">
                                    <div className="flex items-center gap-3 mb-2.5 pb-2.5 border-b border-slate-800">
                                        <div className="w-10 h-10 rounded-full overflow-hidden border border-cyan-400 shrink-0">
                                            <img
                                                src={user.photoURL || `https://api.dicebear.com/9.x/avataaars/svg?seed=${user.userId}`}
                                                alt=""
                                                className="w-full h-full object-cover"
                                            />
                                        </div>
                                        <div className="min-w-0">
                                            <h4 className="font-bold text-xs text-cyan-400 truncate uppercase">
                                                {user.displayName || 'Anonymous'}
                                            </h4>
                                            <p className="text-[10px] text-slate-400 truncate">{user.email}</p>
                                        </div>
                                    </div>

                                    <div className="space-y-1.5 text-[10px] text-slate-300">
                                        <div className="flex justify-between">
                                            <span className="text-slate-500 font-semibold uppercase">Status:</span>
                                            <span className={user.isOnline ? 'text-emerald-400 font-bold' : 'text-slate-500'}>
                                                {user.isOnline ? '● Online' : '○ Offline'}
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500 font-semibold uppercase">Coordinates:</span>
                                            <span className="font-mono text-cyan-300">
                                                {user.lat.toFixed(4)}, {user.lng.toFixed(4)}
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500 font-semibold uppercase">Terminal:</span>
                                            <span className="truncate max-w-[120px]">{user.platform || 'Web Browser'}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500 font-semibold uppercase">Live Telemetry:</span>
                                            <span>{user.updatedAt ? format(new Date(user.updatedAt), 'HH:mm:ss') : 'Just now'}</span>
                                        </div>
                                    </div>

                                    <a
                                        href={`https://www.google.com/maps?q=${user.lat},${user.lng}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-3 w-full py-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400 rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors border border-cyan-500/40"
                                    >
                                        <ExternalLink size={12} />
                                        <span>Satellite View</span>
                                    </a>
                                </div>
                            </Popup>
                        </Marker>
                    ))}
                </MapContainer>
            )}

            {/* Smart Responsive Tactical Drawer */}
            <div
                className={`absolute top-3 left-3 bottom-3 z-[1000] w-72 sm:w-80 max-w-[calc(100vw-24px)] bg-surface/95 backdrop-blur-md border border-border rounded-2xl shadow-xl flex flex-col transition-transform duration-200 overflow-hidden ${
                    sidebarOpen ? 'translate-x-0' : '-translate-x-[calc(100%+24px)] pointer-events-none'
                }`}
            >
                {/* Drawer Header */}
                <div className="p-3.5 border-b border-border flex items-center justify-between shrink-0">
                    <div>
                        <h3 className="font-semibold text-xs text-text-1 flex items-center gap-2">
                            <MapPin size={14} className="text-primary shrink-0" />
                            Location Telemetry
                        </h3>
                        <p className="text-[10px] text-text-2 mt-0.5">
                            {onlineCount} online · {locations.length} tracked · audit logged
                        </p>
                    </div>

                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => fetchLocations(true)}
                            aria-label="Refresh locations"
                            className="p-1.5 rounded-lg bg-surface-elevated text-text-2 hover:text-text-1 transition-colors"
                            title="Refresh locations"
                        >
                            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setSidebarOpen(false)}
                            aria-label="Close drawer"
                            className="p-1.5 rounded-lg bg-surface-elevated text-text-2 hover:text-text-1 transition-colors"
                            title="Close drawer"
                        >
                            <X size={14} />
                        </button>
                    </div>
                </div>

                {error && (
                    <div className="mx-3 mt-2.5 p-2.5 rounded-xl bg-destructive/10 text-destructive text-[11px] flex items-center justify-between gap-2">
                        <span className="truncate">{error}</span>
                        <button type="button" onClick={() => fetchLocations(true)} className="font-semibold underline shrink-0">
                            Retry
                        </button>
                    </div>
                )}

                {/* Search Bar */}
                <div className="p-3 border-b border-border shrink-0">
                    <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-2 shrink-0 pointer-events-none" />
                        <input
                            type="text"
                            aria-label="Filter tracked users"
                            placeholder="Filter tracked users..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-3 py-1.5 bg-background border border-border rounded-xl text-xs text-text-1 placeholder:text-text-2/70 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                    </div>
                </div>

                {/* Nodes List */}
                <div className="flex-1 overflow-y-auto divide-y divide-border/60 custom-scrollbar p-2 space-y-1">
                    {filteredUsers.length === 0 ? (
                        <div className="text-center py-12 text-text-2 text-xs px-4">
                            {locations.length === 0
                                ? 'No opt-in user locations recorded yet.'
                                : 'No matching users found.'}
                        </div>
                    ) : (
                        filteredUsers.map((user) => (
                            <div
                                key={user.userId || user.uid}
                                onClick={() => handleSelectNode(user)}
                                className={`p-2.5 rounded-xl cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                                    selectedUser?.userId === user.userId
                                        ? 'bg-primary/10 border border-primary/25 text-text-1'
                                        : 'hover:bg-surface-elevated text-text-1'
                                }`}
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="relative w-8 h-8 rounded-full overflow-hidden border border-border shrink-0">
                                        <img
                                            src={user.photoURL || `https://api.dicebear.com/9.x/avataaars/svg?seed=${user.userId}`}
                                            alt=""
                                            className="w-full h-full object-cover"
                                        />
                                        <div
                                            className={`absolute bottom-0 right-0 w-2 h-2 rounded-full border border-surface ${
                                                user.isOnline ? 'bg-emerald-500' : 'bg-slate-500'
                                            }`}
                                        />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold truncate text-text-1">
                                            {user.displayName || 'User'}
                                        </p>
                                        <p className="text-[10px] text-text-2 font-mono truncate">
                                            {user.lat.toFixed(2)}, {user.lng.toFixed(2)}
                                        </p>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    aria-label={`Center map on ${user.displayName || 'user'}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleSelectNode(user);
                                    }}
                                    className="p-1.5 rounded-lg bg-surface-elevated hover:bg-primary/15 text-text-2 hover:text-primary transition-colors shrink-0"
                                    title="Focus on coordinates"
                                >
                                    <Crosshair size={14} />
                                </button>
                            </div>
                        ))
                    )}
                </div>

                {/* Footer Sync Time */}
                <div className="p-3 border-t border-border text-[10px] text-text-2 flex justify-between items-center shrink-0">
                    <span className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Realtime Feed
                    </span>
                    <span className="font-mono">{format(lastSync, 'HH:mm:ss')}</span>
                </div>
            </div>

            {/* Floating Open Drawer Button */}
            {!sidebarOpen && (
                <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    className="absolute top-3 left-3 z-[1000] px-3 py-1.5 bg-surface/95 hover:bg-surface-elevated backdrop-blur-md text-text-1 border border-border rounded-xl transition-colors shadow-lg flex items-center gap-2 text-xs font-medium"
                    title="Open tracked users list"
                >
                    <MapPin size={14} className="text-primary" />
                    <span>Locations ({locations.length})</span>
                </button>
            )}

            {/* MapmyIndia Key & License Settings Modal */}
            {showKeyModal && (
                <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div
                        className="relative w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden p-5 space-y-4 animate-in zoom-in-95 duration-200"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2 rounded-xl bg-cyan-950 border border-cyan-500/40 text-cyan-400">
                                    <Globe size={18} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-sm text-slate-100">MapmyIndia License & Key</h3>
                                    <p className="text-[11px] text-slate-400">Manage geospatial radar provider credentials</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowKeyModal(false)}
                                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Status Analysis Box */}
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                            <div className="flex justify-between text-xs">
                                <span className="text-slate-400 font-medium">Configured Key:</span>
                                <span className="font-mono text-cyan-300 text-[11px] truncate max-w-[200px]">{mmiKey || 'None'}</span>
                            </div>
                            <div className="flex justify-between text-xs">
                                <span className="text-slate-400 font-medium">Server API Status:</span>
                                <span className={`font-semibold ${
                                    mmiTestStatus?.testing ? 'text-amber-400' :
                                    mmiTestStatus?.valid ? 'text-emerald-400' : 'text-rose-400'
                                }`}>
                                    {mmiTestStatus?.testing ? 'Verifying...' :
                                     mmiTestStatus?.valid ? '● Active & Valid' :
                                     mmiTestStatus?.error ? `● ${mmiTestStatus.error}` : '● Expired / Unauthorized'}
                                </span>
                            </div>
                            <div className="flex justify-between text-xs">
                                <span className="text-slate-400 font-medium">Active Radar Fallback:</span>
                                <span className="text-emerald-400 font-semibold">● Esri Dark Recon (Watermark-Free)</span>
                            </div>
                        </div>

                        {/* Key Input */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                                <span>Update MapmyIndia / Mappls Key</span>
                                <a
                                    href="https://platform.mappls.com/"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[10px] text-cyan-400 hover:underline flex items-center gap-1"
                                >
                                    <span>Get Key</span>
                                    <ExternalLink size={10} />
                                </a>
                            </label>
                            <input
                                type="text"
                                value={inputKey}
                                onChange={(e) => setInputKey(e.target.value)}
                                placeholder="Paste Mappls API key..."
                                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                            />
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-2 pt-2">
                            <button
                                onClick={() => testMapmyIndiaKey(inputKey)}
                                disabled={mmiTestStatus?.testing}
                                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5"
                            >
                                <RefreshCw size={13} className={mmiTestStatus?.testing ? 'animate-spin' : ''} />
                                <span>Test Key</span>
                            </button>
                            <button
                                onClick={() => {
                                    handleSaveKey();
                                    setShowKeyModal(false);
                                }}
                                className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
                            >
                                <Check size={14} />
                                <span>Save & Activate</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default GodMap;
