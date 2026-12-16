import { useCallback, useEffect, useState } from 'react';

export const TOPICS = [
  { id: 'ac_split', label: 'AC' },
  { id: 'led_lights', label: 'Lampu LED' },
  { id: 'fridge', label: 'Kulkas' },
  { id: 'workstation', label: 'Workstation' },
  { id: 'dispenser', label: 'Dispenser' },
  { id: 'exhaust_fan', label: 'Kipas exhaust' },
  { id: 'masalah', label: 'Masalah: alat terputus, boros, AC tidak mau mati' },
] as const;

export type TopicId = (typeof TOPICS)[number]['id'];

/** install = iPhone harus memasang web ke layar utama dulu. */
export type PushState = 'loading' | 'unsupported' | 'install' | 'denied' | 'off' | 'on';

const TOPICS_KEY = 'niloguard.topics';
const ALL = TOPICS.map((t) => t.id);

export function loadTopics(): TopicId[] {
  try {
    const saved = JSON.parse(localStorage.getItem(TOPICS_KEY) ?? 'null') as unknown;
    if (Array.isArray(saved)) return ALL.filter((id) => saved.includes(id));
  } catch {
    // belum pernah disimpan atau penyimpanan diblokir
  }
  return ALL;
}

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function decodeKey(base64: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status}`);
}

export function usePush() {
  const [state, setState] = useState<PushState>('loading');
  const [topics, setTopicsState] = useState<TopicId[]>(loadTopics);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supported()) {
      setState(isIos() ? 'install' : 'unsupported');
      return;
    }
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setState(Notification.permission === 'denied' ? 'denied' : sub ? 'on' : 'off'))
      .catch(() => setState('unsupported'));
  }, []);

  const run = useCallback(async (job: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await job();
    } catch {
      setError('Gagal menyimpan. Cek internet lalu coba lagi.');
    } finally {
      setBusy(false);
    }
  }, []);

  const enable = () =>
    run(async () => {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const res = await fetch('/api/push/key');
      const { key } = (await res.json()) as { key: string };
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(key) });
      await post('/api/push/subscribe?test=true', { subscription: sub.toJSON(), topics });
      setState('on');
    });

  const disable = () =>
    run(async () => {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) {
        await post('/api/push/unsubscribe', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState('off');
    });

  const setTopics = (next: TopicId[]) => {
    setTopicsState(next);
    try {
      localStorage.setItem(TOPICS_KEY, JSON.stringify(next));
    } catch {
      // pilihan tetap tersimpan di server
    }
    if (state !== 'on') return;
    void run(async () => {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) await post('/api/push/subscribe', { subscription: sub.toJSON(), topics: next });
    });
  };

  return { state, topics, setTopics, enable, disable, error, busy };
}
