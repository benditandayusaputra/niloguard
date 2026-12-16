"""Riwayat pemakaian listrik per alat, log kejadian, dan langganan notifikasi, disimpan di SQLite."""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

FINE_S = 10  # rincian 10 detik untuk rentang pendek
COARSE_S = 60  # rincian 1 menit, disimpan terus
FINE_KEEP_S = 6 * 3600
WIB_OFFSET_S = 7 * 3600  # batas hari mengikuti WIB
DAY_S = 86400
MAX_SPAN_S = 366 * DAY_S
LOG_KEEP_S = 90 * DAY_S
LOG_MAX_ROWS = 50_000

TOTAL_ID = "total"
OTHER_ID = "other"  # daya siaga dan beban yang tidak dikenali
SAVED_ID = "saved"

# (rentang maksimal, lebar batang) dalam detik
BUCKETS = ((20 * 60, 30), (2 * 3600, 120), (6 * 3600, 600), (26 * 3600, 1800), (3 * DAY_S, 7200))


def bucket_for(span_s: float) -> int:
    return next((size for limit, size in BUCKETS if span_s <= limit), DAY_S)


class History:
    def __init__(self, data_dir: Optional[str] = None) -> None:
        if data_dir:
            Path(data_dir).mkdir(parents=True, exist_ok=True)
        path = str(Path(data_dir) / "niloguard.db") if data_dir else ":memory:"
        self._lock = threading.Lock()
        self._db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("PRAGMA synchronous=NORMAL")
        self._db.executescript(
            """
            CREATE TABLE IF NOT EXISTS usage(
                res INTEGER, ts INTEGER, id TEXT, wh REAL, on_s REAL,
                PRIMARY KEY(res, ts, id)) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS log(
                id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, kind TEXT, level TEXT, text TEXT, detail TEXT);
            CREATE INDEX IF NOT EXISTS log_kind ON log(kind, id);
            CREATE TABLE IF NOT EXISTS subs(
                endpoint TEXT PRIMARY KEY, sub TEXT, topics TEXT, created REAL);
            CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
            """
        )
        self._pruned_at = 0.0

    # ---------- Pemakaian ----------
    def record(self, seconds: float, watts: Dict[str, float], now: Optional[float] = None) -> None:
        """Tambahkan energi selama `seconds` terakhir. watts: daya tiap alat yang menyala."""
        now = time.time() if now is None else now
        rows = [(res, int(now // res) * res, key, w * seconds / 3600.0, seconds)
                for res in (FINE_S, COARSE_S) for key, w in watts.items()]
        with self._lock:
            self._db.execute("BEGIN")
            self._db.executemany(
                """INSERT INTO usage VALUES(?,?,?,?,?) ON CONFLICT(res, ts, id)
                   DO UPDATE SET wh = wh + excluded.wh, on_s = on_s + excluded.on_s""",
                rows,
            )
            if now - self._pruned_at > 3600:
                self._pruned_at = now
                self._db.execute("DELETE FROM usage WHERE res = ? AND ts < ?", (FINE_S, now - FINE_KEEP_S))
            self._db.execute("COMMIT")

    def query(self, start: float, end: float, ids: Sequence[str]) -> Dict[str, Any]:
        size = bucket_for(end - start)
        fine = size < 600 and start >= time.time() - FINE_KEEP_S
        res = FINE_S if fine else COARSE_S
        size = max(size, res)
        first = int((start + WIB_OFFSET_S) // size) * size - WIB_OFFSET_S
        starts = list(range(first, int(end) + 1, size))
        with self._lock:
            rows = self._db.execute(
                """SELECT ((ts + ?) / ?) * ? - ? AS b, id, SUM(wh), SUM(on_s) FROM usage
                   WHERE res = ? AND ts >= ? AND ts <= ? GROUP BY b, id""",
                (WIB_OFFSET_S, size, size, WIB_OFFSET_S, res, int(start // res) * res, end),
            ).fetchall()
            oldest = self._db.execute("SELECT MIN(ts) FROM usage WHERE res = ?", (COARSE_S,)).fetchone()[0]
        index = {b: i for i, b in enumerate(starts)}
        wanted = [*ids, TOTAL_ID, OTHER_ID, SAVED_ID]
        series: Dict[str, List[float]] = {k: [0.0] * len(starts) for k in wanted}
        totals = {k: {"wh": 0.0, "on_s": 0.0} for k in wanted}
        for b, key, wh, on_s in rows:
            if key in series and b in index:
                series[key][index[b]] = round(wh, 4)
                totals[key]["wh"] += wh
                totals[key]["on_s"] += on_s
        return {
            "start": start,
            "end": end,
            "bucket_s": size,
            "buckets": starts,
            "series": series,
            "totals": {k: {"wh": round(v["wh"], 3), "on_s": round(v["on_s"])} for k, v in totals.items()},
            "oldest": oldest,
        }

    # ---------- Log kejadian ----------
    def add_log(self, kind: str, level: str, text: str, detail: str = "", now: Optional[float] = None) -> None:
        now = time.time() if now is None else now
        with self._lock:
            row = self._db.execute(
                "INSERT INTO log(ts, kind, level, text, detail) VALUES(?,?,?,?,?)", (now, kind, level, text, detail)
            ).lastrowid
            if row and row % 200 == 0:
                self._db.execute("DELETE FROM log WHERE ts < ? OR id <= ?", (now - LOG_KEEP_S, row - LOG_MAX_ROWS))

    def logs(
        self,
        kinds: Sequence[str] = (),
        start: float = 0,
        end: Optional[float] = None,
        before: Optional[int] = None,
        limit: int = 50,
    ) -> Dict[str, Any]:
        """Kejadian terbaru lebih dulu. `before` adalah id terakhir di halaman sebelumnya."""
        where, args = ["ts >= ?"], [start]
        if end is not None:
            where.append("ts < ?")
            args.append(end)
        if before is not None:
            where.append("id < ?")
            args.append(before)
        if kinds:
            where.append(f"kind IN ({','.join('?' * len(kinds))})")
            args.extend(kinds)  # type: ignore[arg-type]
        with self._lock:
            rows = self._db.execute(
                f"SELECT id, ts, kind, level, text, detail FROM log WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT ?",
                (*args, limit + 1),
            ).fetchall()
        keys = ("id", "ts", "kind", "level", "text", "detail")
        return {"items": [dict(zip(keys, r)) for r in rows[:limit]], "more": len(rows) > limit}

    # ---------- Langganan notifikasi ----------
    def save_sub(self, sub: Dict[str, Any], topics: Sequence[str], limit: int) -> bool:
        with self._lock:
            known = self._db.execute("SELECT 1 FROM subs WHERE endpoint = ?", (sub["endpoint"],)).fetchone()
            if not known and self._db.execute("SELECT COUNT(*) FROM subs").fetchone()[0] >= limit:
                return False
            self._db.execute(
                """INSERT INTO subs VALUES(?,?,?,?) ON CONFLICT(endpoint)
                   DO UPDATE SET sub = excluded.sub, topics = excluded.topics""",
                (sub["endpoint"], json.dumps(sub), json.dumps(list(topics)), time.time()),
            )
            return True

    def delete_sub(self, endpoint: str) -> None:
        with self._lock:
            self._db.execute("DELETE FROM subs WHERE endpoint = ?", (endpoint,))

    def subs(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._db.execute("SELECT sub, topics FROM subs").fetchall()
        return [{"sub": json.loads(s), "topics": set(json.loads(t))} for s, t in rows]

    # ---------- Nilai yang dibuat sekali ----------
    def setting(self, key: str, create: Any) -> str:
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            row = self._db.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
            value = row[0] if row else create()
            if not row:
                self._db.execute("INSERT INTO settings VALUES(?,?)", (key, value))
            self._db.execute("COMMIT")
        return str(value)
