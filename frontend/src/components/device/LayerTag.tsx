import React from 'react';

export type Layer = 'IoT' | 'AI';

const COLOR: Record<Layer, string> = { IoT: 'var(--accent-cobalt)', AI: 'var(--accent-violet)' };

/** Penanda kecil: bagian ini dikerjakan alat (IoT) atau model di laptop (AI). */
export const LayerTag: React.FC<{ layer: Layer }> = ({ layer }) => (
  <span className="font-bold" style={{ color: COLOR[layer] }}>
    {layer}
  </span>
);

export const LayerHeader: React.FC<{ layer: Layer; title: string; detail: string }> = ({ layer, title, detail }) => (
  <div className="flex items-center gap-3 pb-0.5">
    <span
      className="w-12 h-10 rounded-lg flex items-center justify-center text-base font-bold shrink-0"
      style={{ backgroundColor: COLOR[layer], color: 'var(--bg-surface)' }}
    >
      {layer}
    </span>
    <div className="min-w-0">
      <h2 className="text-sm font-bold leading-tight m-0" style={{ color: 'var(--ink-primary)' }}>
        {title}
      </h2>
      <p className="text-xs leading-snug m-0 mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
        {detail}
      </p>
    </div>
  </div>
);
