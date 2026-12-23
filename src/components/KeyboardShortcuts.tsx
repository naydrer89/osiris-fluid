'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';

const SHORTCUTS = [
  { keys: ['⌘', 'K'], desc: 'Search places or run a command' },
  { keys: ['O'], desc: 'Ask OI' },
  { keys: ['S'], desc: 'Search places' },
  { keys: ['M'], desc: 'Toggle markets panel' },
  { keys: ['I'], desc: 'Toggle recon panel' },
  { keys: ['L'], desc: 'Toggle layer panel' },
  { keys: ['R'], desc: 'Reset to global view' },
  { keys: ['F'], desc: 'Toggle fullscreen' },
  { keys: ['?'], desc: 'Show this help' },
  { keys: ['Esc'], desc: 'Close panels and popups' },
];

export default function KeyboardShortcuts() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as Element)?.tagName)) return;
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) setIsOpen(p => !p);
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="panel-clean fixed inset-0 z-[650] flex items-center justify-center bg-black/60 p-3 pointer-events-auto"
          onClick={() => setIsOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            role="dialog"
            aria-modal="true"
            aria-label="Keyboard shortcuts"
            onClick={e => e.stopPropagation()}
            className="glass-panel w-[min(100%,380px)] p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-[var(--gold-primary)]" />
                <span className="text-[15px] font-semibold text-[var(--text-heading)]">Keyboard shortcuts</span>
              </div>
              <button onClick={() => setIsOpen(false)} aria-label="Close shortcuts" className="-m-1 p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-0.5">
              {SHORTCUTS.map(s => (
                <div key={s.desc} className="flex items-center justify-between gap-3 rounded-[10px] px-1.5 py-1.5">
                  <span className="text-[13px] text-[var(--text-secondary)]">{s.desc}</span>
                  <span className="flex flex-shrink-0 items-center gap-1">
                    {s.keys.map(k => (
                      <kbd key={k} className="min-w-[24px] rounded-[6px] border border-[var(--border-secondary)] bg-white/[0.05] px-1.5 py-0.5 text-center text-[11px] font-medium text-[var(--text-primary)]">
                        {k}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 text-center text-[11px] text-[var(--text-muted)]">
              Press <kbd className="rounded-[5px] border border-[var(--border-secondary)] bg-white/[0.05] px-1 py-0.5 text-[10px] text-[var(--text-secondary)]">?</kbd> or <kbd className="rounded-[5px] border border-[var(--border-secondary)] bg-white/[0.05] px-1 py-0.5 text-[10px] text-[var(--text-secondary)]">Esc</kbd> to close
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
