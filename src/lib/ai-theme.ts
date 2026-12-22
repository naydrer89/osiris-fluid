/**
 * AI style engine — turns a plain-language prompt into a Style Studio theme.
 *
 * Pure helpers only. The API route asks Gemini first (when a key is set);
 * this module supplies the prompt, the response parser and a deterministic
 * local generator so the feature works without any API key.
 */

import { DEFAULTS, sanitize, shade, type StyleSettings } from './style-tokens';

export const AI_PROMPTS = [
  'Apple glass, neutral and calm',
  'Warm sunset over desert',
  'Cold ocean night',
  'Neon cyberpunk city',
  'Matrix terminal green',
  'Nordic minimal light',
  'Crimson alert ops',
  'Royal violet phantom',
] as const;

export type ThemeSource = 'gemini' | 'local';

export interface ThemeDraft {
  name: string;
  explanation: string;
  patch: Partial<StyleSettings>;
  generatedBy: ThemeSource;
}

/** Keys the model may set. Map layers and fonts stay where they are. */
const PATCHABLE = [
  'accent', 'accent2',
  'alertRed', 'alertOrange', 'alertGreen', 'alertBlue',
  'bg', 'bgPrimary', 'bgSecondary', 'bgTertiary',
  'textPrimary', 'textSecondary', 'textMuted', 'textHeading',
  'glow', 'scanlines', 'panelAlpha', 'borderAlpha', 'radius', 'motion',
  'buttonShape',
] as const;

const HEX_RE = /#([0-9a-f]{3}|[0-9a-f]{6})\b/i;

function hexToRgb(hex: string) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  return Number.isNaN(n) ? { r: 0, g: 0, b: 0 } : { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function toHex(r: number, g: number, b: number) {
  const p = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${p(r)}${p(g)}${p(b)}`;
}

function luminance(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: string, b: string) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Nudge a foreground colour until it clears `min` contrast on `bg`. */
export function ensureContrast(fg: string, bg: string, min: number) {
  if (contrastRatio(fg, bg) >= min) return fg;
  const target = luminance(bg) > 0.4 ? '#000000' : '#ffffff';
  let out = fg;
  for (let i = 1; i <= 10; i++) {
    out = shade(fg, (luminance(bg) > 0.4 ? -1 : 1) * (i / 10));
    if (contrastRatio(out, bg) >= min) return out;
  }
  return target;
}

/** Raise every text token to a readable level against the background. */
export function improveContrast(s: StyleSettings): Partial<StyleSettings> {
  return {
    textHeading: ensureContrast(s.textHeading, s.bg, 7),
    textPrimary: ensureContrast(s.textPrimary, s.bg, 7),
    textSecondary: ensureContrast(s.textSecondary, s.bg, 4.5),
    textMuted: ensureContrast(s.textMuted, s.bg, 3.5),
  };
}

interface PaletteRule {
  re: RegExp;
  name: string;
  bg: string;
  accent: string;
  accent2: string;
  glow: number;
  light?: boolean;
  scanlines?: number;
  radius?: number;
  motion?: number;
}

const PALETTES: PaletteRule[] = [
  { re: /apple|ios|mac|minimal|clean|neutral|glass|klar|schlicht|ruhig/i, name: 'Apple Glass', bg: '#0b0b0d', accent: '#e8e8ed', accent2: '#8e8e93', glow: 0.12, radius: 1.15, motion: 0.85 },
  { re: /ocean|sea|water|meer|blau|blue|cold|kalt|cool|arctic|ice|eis/i, name: 'Ocean Night', bg: '#04101a', accent: '#7fb4d6', accent2: '#5fd4c4', glow: 0.22 },
  { re: /sunset|sun|sonne|warm|orange|amber|desert|sand|gold|gelb/i, name: 'Warm Sunset', bg: '#120b0a', accent: '#e89a6b', accent2: '#c98ba8', glow: 0.24 },
  { re: /matrix|terminal|hacker|green|gruen|grün|emerald|toxic/i, name: 'Terminal Green', bg: '#00100a', accent: '#54e39a', accent2: '#2f9e72', glow: 0.3, scanlines: 0.04, radius: 0.7 },
  { re: /cyber|neon|synth|vapor|pink|magenta|purple|lila|violet|phantom/i, name: 'Neon Phantom', bg: '#0a0414', accent: '#b58cd6', accent2: '#5fd0ff', glow: 0.38 },
  { re: /crimson|red|rot|blood|alert|war|fire|feuer|danger/i, name: 'Crimson Ops', bg: '#120607', accent: '#e0604f', accent2: '#d99a4e', glow: 0.26 },
  { re: /nord|nordic|snow|schnee|white|weiss|weiß|paper|light|hell|tag|day/i, name: 'Nordic Light', bg: '#eef1f4', accent: '#3f7ea8', accent2: '#5c8f7a', glow: 0.08, light: true },
];

const LIGHT_RE = /light|hell|white|weiss|weiß|paper|day|tag/i;

function hslToHex(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255);
  };
  return toHex(f(0), f(8), f(4));
}

function fallbackPalette(prompt: string): PaletteRule {
  let hash = 0;
  for (let i = 0; i < prompt.length; i++) hash = (hash * 31 + prompt.charCodeAt(i)) % 360;
  return {
    re: /$^/,
    name: 'Custom Blend',
    bg: hslToHex(hash, 0.28, 0.055),
    accent: hslToHex(hash, 0.42, 0.7),
    accent2: hslToHex((hash + 45) % 360, 0.34, 0.62),
    glow: 0.2,
  };
}

/** Expand a rule and an optional explicit hex into a full theme patch. */
function buildDraft(rule: PaletteRule, accentOverride: string | null, light: boolean, prompt: string): ThemeDraft {
  const accent = accentOverride ?? rule.accent;
  const accent2 = rule.accent2;
  const bg = rule.bg;
  const dark = !light;

  const bgPrimary = dark ? shade(bg, 0.03) : shade(bg, -0.02);
  const bgSecondary = dark ? shade(bg, 0.07) : shade(bg, -0.05);
  const bgTertiary = dark ? shade(bg, 0.12) : shade(bg, -0.09);

  const textBase = dark
    ? { primary: '#e9e6df', secondary: '#a5a197', muted: '#6e6b63', heading: '#f4f1ea' }
    : { primary: '#1c1c1e', secondary: '#48484a', muted: '#7c7c80', heading: '#0a0a0b' };

  const patch: Partial<StyleSettings> = {
    accent,
    accent2,
    alertRed: dark ? '#e0604f' : '#c0392b',
    alertOrange: dark ? '#d99a4e' : '#b26a1f',
    alertGreen: dark ? '#7fa873' : '#3f7d4e',
    alertBlue: dark ? '#7c9cc4' : '#356f9e',
    bg, bgPrimary, bgSecondary, bgTertiary,
    textPrimary: textBase.primary,
    textSecondary: textBase.secondary,
    textMuted: textBase.muted,
    textHeading: textBase.heading,
    glow: rule.glow,
    scanlines: rule.scanlines ?? 0,
    panelAlpha: dark ? 0.52 : 0.72,
    borderAlpha: dark ? 0.1 : 0.16,
    radius: rule.radius ?? 1,
    motion: rule.motion ?? 1,
    buttonShape: /sharp|square|angular|eckig/i.test(prompt) ? 'rounded' : 'capsule',
  };

  const readable = {
    textHeading: ensureContrast(patch.textHeading!, bg, 7),
    textPrimary: ensureContrast(patch.textPrimary!, bg, 7),
    textSecondary: ensureContrast(patch.textSecondary!, bg, 4.5),
    textMuted: ensureContrast(patch.textMuted!, bg, 3.5),
  };

  return {
    name: rule.name,
    explanation: `${rule.name}: ${accent} on ${bg}.`,
    patch: { ...patch, ...readable },
    generatedBy: 'local',
  };
}

/** Deterministic theme from a prompt — always available, no key needed. */
export function generateLocalTheme(prompt: string, _base: StyleSettings = DEFAULTS): ThemeDraft {
  const clean = prompt.trim();
  const rule = PALETTES.find(p => p.re.test(clean)) ?? fallbackPalette(clean);
  const explicit = clean.match(HEX_RE)?.[0] ?? null;
  const accentOverride = explicit
    ? sanitize({ accent: explicit }, DEFAULTS).accent
    : null;
  return buildDraft(rule, accentOverride, LIGHT_RE.test(clean), clean);
}

/** Prompt sent to Gemini; asks for one flat JSON object in our token names. */
export function buildThemePrompt(prompt: string, base: StyleSettings): string {
  return [
    'Design a dark-ops map application theme as a flat JSON object.',
    'Return ONLY JSON, no markdown fences, no commentary.',
    'Use 6-digit hex colours. Keep text readable on the background (contrast 4.5+).',
    'Allowed keys:',
    'accent, accent2, alertRed, alertOrange, alertGreen, alertBlue,',
    'bg, bgPrimary, bgSecondary, bgTertiary,',
    'textPrimary, textSecondary, textMuted, textHeading,',
    'glow (0-1), scanlines (0-0.2), panelAlpha (0.2-1), borderAlpha (0-0.6),',
    'radius (0-2.5), motion (0-2), buttonShape ("capsule" or "rounded"),',
    'name (short title), explanation (one sentence).',
    `Current theme: accent ${base.accent}, secondary ${base.accent2}, background ${base.bg}.`,
    `User request: ${prompt}`,
  ].join('\n');
}

/** Parse a model reply into a validated patch. Null means "use local fallback". */
export function draftFromModelText(text: string, base: StyleSettings): ThemeDraft | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw: Record<string, unknown>;
  try {
    const parsed = JSON.parse(match[0]);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    raw = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const full = sanitize(raw, base);
  const patch: Partial<StyleSettings> = {};
  let count = 0;
  for (const key of PATCHABLE) {
    if (key in raw) {
      (patch as Record<string, unknown>)[key] = full[key];
      count++;
    }
  }
  if (count === 0) return null;

  return {
    name: typeof raw.name === 'string' ? raw.name.slice(0, 48) : 'AI Theme',
    explanation: typeof raw.explanation === 'string' ? raw.explanation.slice(0, 180) : '',
    patch,
    generatedBy: 'gemini',
  };
}
