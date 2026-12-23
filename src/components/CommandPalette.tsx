'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, BarChart3, Bluetooth, Cable, Camera, Cloud, CloudRain, CornerDownLeft,
  Database, Flame, Globe, Layers, MapPinned, Maximize, Mountain, Moon, Newspaper, Orbit, PenLine,
  Plane, Radar, RotateCcw, Route, Satellite, Search, Ship, SunMoon, Wind, type LucideIcon,
} from 'lucide-react';
import { searchPlaces } from '@/lib/geosearch';
import { loadRecent, rememberPlace } from '@/lib/recent-places';

/*
 * OSIRIS — Command palette (⌘K / Ctrl+K)
 * One spotlight for everything the app can do: open a panel, change the view,
 * toggle a layer, or fly to a place. Typing filters commands on the spot and
 * asks the same place search the map search uses.
 */

export interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Extra words the filter matches, so "sat" finds "Satellite map". */
  keywords?: string;
  /** Layer key this command toggles, used to show its on/off state. */
  layer?: string;
}

export const PALETTE_COMMANDS: PaletteCommand[] = [
  { id: 'recon', label: 'Open Recon', hint: 'OSINT tools: IP, DNS, scan', icon: Radar, keywords: 'osint intel osint panel' },
  { id: 'markets', label: 'Open Markets', hint: 'Indices, crypto, commodities', icon: BarChart3, keywords: 'stocks crypto finance' },
  { id: 'alerts', label: 'Open Live Alerts', hint: 'Earthquakes, conflicts, news', icon: AlertTriangle, keywords: 'warning emergency' },
  { id: 'oi', label: 'Ask OI', hint: 'Assist and forecast', icon: Orbit, keywords: 'ai assistant' },
  { id: 'search', label: 'Search places', hint: 'Places, addresses, coordinates', icon: Search, keywords: 'find locate' },
  { id: 'route', label: 'Plan a route', hint: 'Directions and navigation', icon: Route, keywords: 'directions navigate drive' },
  { id: 'space', label: 'Live from Space', hint: 'ISS video downlink', icon: Satellite, keywords: 'iss space station' },
  { id: 'remote', label: 'World Remote', hint: 'Nearby Bluetooth devices', icon: Bluetooth, keywords: 'bluetooth ble' },
  { id: 'draw', label: 'Draw on the map', hint: 'Measure areas, cut-outs', icon: PenLine, keywords: 'measure area polygon' },
  { id: 'arcgis', label: 'ArcGIS layers', hint: 'Import geospatial intel', icon: Database, keywords: 'gis import' },
  { id: 'terrain', label: 'Terrain tools', hint: 'Lidar relief, profiles, cut-outs', icon: Mountain, keywords: 'lidar elevation 3d' },
  { id: 'intel', label: 'Open Intel feed', hint: 'Live news and reports', icon: Newspaper, keywords: 'news feed' },
  { id: 'view-globe', label: 'Switch to 3D globe', hint: 'View', icon: Globe, keywords: 'three dimensional earth' },
  { id: 'view-2d', label: 'Switch to 2D map', hint: 'View', icon: MapPinned, keywords: 'flat mercator' },
  { id: 'map-dark', label: 'Use dark map', hint: 'View', icon: Moon, keywords: 'night style' },
  { id: 'map-sat', label: 'Use satellite map', hint: 'View', icon: Satellite, keywords: 'imagery aerial' },
  { id: 'reset-view', label: 'Reset view', hint: 'Back to the whole world', icon: RotateCcw, keywords: 'home zoom world' },
  { id: 'fullscreen', label: 'Toggle fullscreen', hint: 'View', icon: Maximize, keywords: 'screen' },
  { id: 'layer-flights', label: 'Toggle flights', hint: 'Layer', icon: Plane, layer: 'flights', keywords: 'aircraft adsb' },
  { id: 'layer-military', label: 'Toggle military aircraft', hint: 'Layer', icon: Plane, layer: 'military', keywords: 'army air force' },
  { id: 'layer-maritime', label: 'Toggle maritime traffic', hint: 'Layer', icon: Ship, layer: 'maritime', keywords: 'ships vessels ais' },
  { id: 'layer-satellites', label: 'Toggle satellites', hint: 'Layer', icon: Satellite, layer: 'satellites', keywords: 'orbit space' },
  { id: 'layer-cctv', label: 'Toggle cameras', hint: 'Layer', icon: Camera, layer: 'cctv', keywords: 'cctv webcam' },
  { id: 'layer-earthquakes', label: 'Toggle earthquakes', hint: 'Layer', icon: Activity, layer: 'earthquakes', keywords: 'quakes seismic' },
  { id: 'layer-fires', label: 'Toggle fires', hint: 'Layer', icon: Flame, layer: 'fires', keywords: 'wildfire thermal' },
  { id: 'layer-weather', label: 'Toggle weather warnings', hint: 'Layer', icon: Cloud, layer: 'weather', keywords: 'storm alerts' },
  { id: 'layer-live_clouds', label: 'Toggle cloud cover', hint: 'Layer', icon: Cloud, layer: 'live_clouds', keywords: 'clouds satellite' },
  { id: 'layer-wind', label: 'Toggle wind', hint: 'Layer', icon: Wind, layer: 'wind', keywords: 'gust streamlines' },
  { id: 'layer-rain', label: 'Toggle rain radar', hint: 'Layer', icon: CloudRain, layer: 'rain', keywords: 'precipitation radar' },
  { id: 'layer-day_night', label: 'Toggle day and night', hint: 'Layer', icon: SunMoon, layer: 'day_night', keywords: 'terminator solar' },
  { id: 'layer-cables', label: 'Toggle submarine cables', hint: 'Layer', icon: Cable, layer: 'cables', keywords: 'internet fiber' },
];

interface PlaceHit {
  label: string;
  context?: string;
  lat: number;
  lng: number;
  kind: string;
  zoom: number;
}

type Row =
  | { kind: 'command'; cmd: PaletteCommand }
  | { kind: 'place'; place: PlaceHit; recent?: boolean };

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onCommand: (id: string) => void;
  onLocate: (lat: number, lng: number, zoom?: number) => void;
  center?: { lat: number; lng: number } | null;
  layers?: Record<string, boolean>;
}

const ZOOM_BY_KIND: Record<string, number> = {
  address: 18, street: 16, poi: 16, city: 12, region: 8, country: 5, place: 13, coordinate: 15,
};

function parseCoords(s: string): { lat: number; lng: number } | null {
  const m = s.trim().match(/^([+-]?\d+\.?\d*)[,\s]+([+-]?\d+\.?\d*)$/);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 ? { lat, lng } : null;
}

function matches(cmd: PaletteCommand, q: string): boolean {
  if (!q) return true;
  const hay = `${cmd.label} ${cmd.hint} ${cmd.keywords ?? ''}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every(word => hay.includes(word));
}

export default function CommandPalette({ open, onClose, onCommand, onLocate, center = null, layers = {} }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(0);
  const [recent, setRecent] = useState<PlaceHit[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();

  // Reset to a clean spotlight each time it opens, with the caret in the box.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setPlaces([]);
    setSearching(false);
    setSelected(0);
    setRecent(loadRecent().slice(0, 3).map(r => ({
      label: r.label, context: r.context, lat: r.lat, lng: r.lng, kind: r.kind ?? 'place',
      zoom: ZOOM_BY_KIND[r.kind ?? ''] ?? 13,
    })));
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);

  // Abandon a search or timer when the palette closes or unmounts.
  useEffect(() => {
    if (open) return;
    abortRef.current?.abort();
    if (timerRef.current) clearTimeout(timerRef.current);
  }, [open]);

  const runSearch = useCallback((q: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    abortRef.current?.abort();
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setPlaces([]);
      setSearching(false);
      return;
    }
    const coords = parseCoords(trimmed);
    if (coords) {
      setPlaces([{ label: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`, context: 'Coordinates', ...coords, kind: 'coordinate', zoom: 15 }]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timerRef.current = setTimeout(async () => {
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const show = (found: { name: string; context: string; lat: number; lng: number; kind: string }[]) =>
        setPlaces(found.slice(0, 7).map(r => ({
          label: r.name, context: r.context, lat: r.lat, lng: r.lng, kind: r.kind || 'place',
          zoom: ZOOM_BY_KIND[r.kind] ?? 13,
        })));
      try {
        const found = await searchPlaces(trimmed, center, ctrl.signal, show);
        if (ctrl.signal.aborted) return;
        show(found);
      } catch {
        if (ctrl.signal.aborted) return;
        setPlaces([]);
      }
      setSearching(false);
    }, 200);
  }, [center]);

  const updateQuery = (q: string) => {
    setQuery(q);
    setSelected(0);
    runSearch(q);
  };

  const rows = useMemo<Row[]>(() => {
    const q = query.trim();
    const cmds = PALETTE_COMMANDS.filter(c => matches(c, q)).slice(0, q ? 7 : 12);
    const commandRows: Row[] = cmds.map(cmd => ({ kind: 'command', cmd }));
    const placeRows: Row[] = q
      ? places.map(place => ({ kind: 'place', place }))
      : recent.map(place => ({ kind: 'place', place, recent: true }));
    return [...commandRows, ...placeRows];
  }, [query, places, recent]);

  const active = Math.min(selected, Math.max(0, rows.length - 1));

  // Keep the highlighted row in view while arrowing through a long list.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, rows.length]);

  const pick = useCallback((row: Row | undefined) => {
    if (!row) return;
    if (row.kind === 'command') {
      onCommand(row.cmd.id);
      onClose();
      return;
    }
    const p = row.place;
    rememberPlace({ label: p.label, context: p.context, lat: p.lat, lng: p.lng, kind: p.kind });
    onLocate(p.lat, p.lng, p.zoom);
    onClose();
  }, [onCommand, onClose, onLocate]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (query) { updateQuery(''); } else onClose();
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(i => Math.min(i + 1, rows.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(i => Math.max(i - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); pick(rows[active]); }
  };

  if (!open) return null;

  const q = query.trim();
  const commandCount = rows.filter(r => r.kind === 'command').length;

  return (
    <div
      className="fixed inset-0 z-[700] flex items-start justify-center bg-black/60 p-3 pt-[12vh] panel-clean"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="flex w-[min(100%,580px)] max-h-[70vh] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-primary)] bg-[var(--bg-panel)] shadow-[0_32px_80px_rgba(0,0,0,0.65)]"
        onMouseDown={e => e.stopPropagation()}
      >
        <div className="flex h-14 flex-shrink-0 items-center gap-3 border-b border-[var(--border-secondary)] px-4">
          <Search className="h-[18px] w-[18px] flex-shrink-0 text-[var(--gold-primary)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => updateQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search places or run a command"
            aria-label="Search places or run a command"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={rows.length ? `${listId}-${active}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-heading)] outline-none placeholder:text-[var(--text-muted)]"
            autoComplete="off"
            spellCheck={false}
          />
          {searching && <span className="h-4 w-4 flex-shrink-0 animate-spin rounded-full border-2 border-[var(--gold-primary)] border-t-transparent" aria-label="Searching" />}
          {query ? (
            <button
              type="button"
              onClick={() => { updateQuery(''); inputRef.current?.focus(); }}
              aria-label="Clear"
              className="rounded-full px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-white/[0.06] hover:text-[var(--text-heading)]"
            >
              Clear
            </button>
          ) : (
            <kbd className="hidden flex-shrink-0 rounded-[6px] border border-[var(--border-secondary)] bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] sm:block">Esc</kbd>
          )}
        </div>

        <div ref={listRef} id={listId} role="listbox" aria-label="Commands and places" className="min-h-0 flex-1 overflow-y-auto styled-scrollbar p-2">
          {commandCount > 0 && (
            <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              {q ? 'Commands' : 'Quick actions'}
            </div>
          )}
          {rows.map((row, i) => {
            if (row.kind === 'command') {
              const Icon = row.cmd.icon;
              const on = row.cmd.layer ? Boolean(layers[row.cmd.layer]) : null;
              return (
                <button
                  key={row.cmd.id}
                  id={`${listId}-${i}`}
                  data-row={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setSelected(i)}
                  onClick={() => pick(row)}
                  className={`flex w-full items-center gap-3 rounded-[var(--radius-md)] px-2.5 py-2 text-left transition-colors ${i === active ? 'bg-[rgba(var(--gold-rgb),0.16)]' : 'hover:bg-white/[0.05]'}`}
                >
                  <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] border ${i === active ? 'border-[rgba(var(--gold-rgb),0.4)] text-[var(--gold-light)]' : 'border-[var(--border-secondary)] text-[var(--text-secondary)]'}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--text-primary)]">{row.cmd.label}</span>
                    <span className="block truncate text-[11px] text-[var(--text-muted)]">{row.cmd.hint}</span>
                  </span>
                  {on !== null && (
                    <span className={`flex-shrink-0 text-[11px] ${on ? 'text-[var(--alert-green)]' : 'text-[var(--text-muted)]'}`}>{on ? 'On' : 'Off'}</span>
                  )}
                  {i === active && <CornerDownLeft className="h-3.5 w-3.5 flex-shrink-0 text-[var(--text-muted)]" aria-hidden />}
                </button>
              );
            }
            const p = row.place;
            return (
              <button
                key={`${row.recent ? 'recent' : 'place'}-${p.label}-${p.lat}-${p.lng}`}
                id={`${listId}-${i}`}
                data-row={i}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setSelected(i)}
                onClick={() => pick(row)}
                className={`flex w-full items-center gap-3 rounded-[var(--radius-md)] px-2.5 py-2 text-left transition-colors ${i === active ? 'bg-[rgba(var(--gold-rgb),0.16)]' : 'hover:bg-white/[0.05]'}`}
              >
                <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] border ${i === active ? 'border-[rgba(var(--gold-rgb),0.4)] text-[var(--gold-light)]' : 'border-[var(--border-secondary)] text-[var(--text-secondary)]'}`}>
                  <MapPinned className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-[var(--text-primary)]">{p.label}</span>
                  <span className="block truncate text-[11px] text-[var(--text-muted)]">{p.context || (row.recent ? 'Recent place' : '')}</span>
                </span>
                {i === active && <CornerDownLeft className="h-3.5 w-3.5 flex-shrink-0 text-[var(--text-muted)]" aria-hidden />}
              </button>
            );
          })}

          {q.length >= 2 && !searching && places.length === 0 && commandCount === 0 && (
            <div className="px-3 py-8 text-center">
              <p className="text-[13px] text-[var(--text-heading)]">Nothing matches “{q}”</p>
              <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">Try a city, an address, or coordinates such as 48.8584, 2.2945.</p>
            </div>
          )}
        </div>

        <div className="flex h-10 flex-shrink-0 items-center gap-4 border-t border-[var(--border-secondary)] px-4 text-[11px] text-[var(--text-muted)]">
          <span className="hidden items-center gap-1.5 sm:flex"><kbd className="rounded-[5px] border border-[var(--border-secondary)] bg-white/[0.04] px-1.5 py-0.5 text-[10px]">↑</kbd><kbd className="rounded-[5px] border border-[var(--border-secondary)] bg-white/[0.04] px-1.5 py-0.5 text-[10px]">↓</kbd> move</span>
          <span className="hidden items-center gap-1.5 sm:flex"><kbd className="rounded-[5px] border border-[var(--border-secondary)] bg-white/[0.04] px-1.5 py-0.5 text-[10px]">↵</kbd> choose</span>
          <span className="ml-auto">Places © OpenStreetMap, Wikipedia, GeoNames</span>
        </div>
      </div>
    </div>
  );
}
