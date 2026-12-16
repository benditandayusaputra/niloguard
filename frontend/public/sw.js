// Menerima notifikasi dari server walau halaman sedang ditutup.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Isi tidak terbaca: tetap tampilkan notifikasi umum di bawah.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'NiloGuard', {
      body: data.body || 'Ada perubahan pada alat.',
      tag: data.tag || 'niloguard',
      renotify: true,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: '/#device' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      if (!windows.length) return self.clients.openWindow(url);
      const win = await windows[0].focus();
      return win.navigate(url);
    }),
  );
});
