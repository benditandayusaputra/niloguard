import React, { useEffect, useState } from 'react';

interface Robustness {
  rooms: number;
  cases: Array<{ name: string; f1: number; ac_correct: number; alarm: number }>;
  fault_detected: number;
}

const pct = (v: number) => `${v.toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`;

/** Ketahanan AI node fisik di luar kondisi data latih. */
export const RobustnessTable: React.FC = () => {
  const [data, setData] = useState<Robustness | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/ai/robustness', { signal: abort.signal })
      .then((res) => (res.ok ? (res.json() as Promise<Robustness>) : null))
      .then(setData)
      .catch(() => undefined); // tabel tambahan: halaman tetap berguna tanpa ini
    return () => abort.abort();
  }, []);

  if (!data) return null;
  return (
    <div className="panel-card p-5">
      <h3 className="text-sm font-bold m-0">Ketahanan AI alat real saat beban berubah</h3>
      <p className="text-sm mt-1 mb-3 m-0 max-w-3xl" style={{ color: 'var(--ink-secondary)' }}>
        Diuji pada {data.rooms} ruangan acak per kondisi, termasuk kondisi yang tidak ada di data latih. Beban masih simulasi, jadi
        angka di ruangan asli bisa berbeda.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse" style={{ fontVariantNumeric: 'tabular-nums' }}>
          <thead>
            <tr style={{ color: 'var(--ink-muted)' }}>
              <th className="text-left font-normal text-xs py-2 pr-3">Kondisi</th>
              <th className="text-right font-normal text-xs py-2 pl-3">F1 semua alat</th>
              <th className="text-right font-normal text-xs py-2 pl-3">Status AC benar</th>
              <th className="text-right font-normal text-xs py-2 pl-3">Peringatan palsu</th>
            </tr>
          </thead>
          <tbody>
            {data.cases.map((c) => (
              <tr key={c.name} style={{ borderTop: '1px solid var(--border-hairline)' }}>
                <th scope="row" className="text-left font-semibold py-2.5 pr-3">
                  {c.name}
                </th>
                <td className="text-right py-2.5 pl-3">{pct(c.f1)}</td>
                <td className="text-right py-2.5 pl-3">{pct(c.ac_correct)}</td>
                <td className="text-right py-2.5 pl-3">{pct(c.alarm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm mt-3 mb-0" style={{ color: 'var(--ink-secondary)' }}>
        AC yang tiba-tiba memakai daya 28% lebih besar terdeteksi pada {pct(data.fault_detected)} percobaan.
      </p>
    </div>
  );
};
