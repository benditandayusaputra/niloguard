import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeviceNotice, DeviceSnapshot } from './useDevice';
import { loadTopics } from './usePush';

const FRESH_S = 10;
const MAX_SHOWN = 3;

/**
 * Pemberitahuan di dalam web selama halaman dibuka. Sumbernya sama dengan notifikasi HP,
 * tetapi tidak perlu izin browser.
 */
export function useNotices(snapshot: DeviceSnapshot | null) {
  const [shown, setShown] = useState<DeviceNotice[]>([]);
  const lastId = useRef<number | null>(null);

  useEffect(() => {
    if (!snapshot) return;
    const all = snapshot.notices ?? [];
    const seen = lastId.current;
    lastId.current = Math.max(seen ?? 0, ...all.map((n) => n.id));
    // Kejadian sebelum halaman dibuka, atau saat tab tersembunyi, tidak dimunculkan terlambat.
    if (seen === null || document.hidden) return;
    const topics: string[] = loadTopics();
    const fresh = all.filter((n) => n.id > seen && n.age_s < FRESH_S && n.topics.some((t) => topics.includes(t)));
    if (!fresh.length) return;
    // Kejadian baru tentang alat yang sama menggantikan yang lama, seperti di notifikasi HP.
    const tags = new Set(fresh.map((n) => n.tag));
    setShown((prev) => [...prev.filter((n) => !tags.has(n.tag)), ...fresh].slice(-MAX_SHOWN));
  }, [snapshot]);

  const dismiss = useCallback((id: number) => setShown((prev) => prev.filter((n) => n.id !== id)), []);

  return { shown, dismiss };
}
