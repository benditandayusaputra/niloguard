"""SQLite log of power, events, commands, verifications and alerts (proposal 3.2)."""

from __future__ import annotations

import sqlite3
from typing import Optional

SCHEMA = """
CREATE TABLE IF NOT EXISTS telemetry (t REAL, ruang TEXT, seq INTEGER, p REAL, q REAL, v REAL, i REAL,
  pf REAL, radar_state INTEGER, relay1 INTEGER, relay2 INTEGER, mode TEXT);
CREATE TABLE IF NOT EXISTS events (t REAL, ruang TEXT, appliance TEXT, direction TEXT, dp REAL, dq REAL,
  dpf REAL, settle_s REAL, p_after REAL, confidence REAL, anomaly REAL);
CREATE TABLE IF NOT EXISTS commands (t REAL, ruang TEXT, id TEXT, try INTEGER, cmd TEXT, args TEXT,
  appliance TEXT, expect_w REAL);
CREATE TABLE IF NOT EXISTS acks (t REAL, ruang TEXT, id TEXT, try INTEGER, ok INTEGER, err TEXT);
CREATE TABLE IF NOT EXISTS verifications (t REAL, ruang TEXT, id TEXT, try INTEGER, expect_w REAL,
  drop_w REAL, ratio REAL, result TEXT, reason TEXT);
CREATE TABLE IF NOT EXISTS alerts (t REAL, ruang TEXT, kind TEXT, message TEXT);
CREATE TABLE IF NOT EXISTS savings (t_start REAL, t_end REAL, ruang TEXT, appliance TEXT, p_w REAL, wh REAL);
"""


class Store:
    def __init__(self, path: str = ":memory:") -> None:
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript(SCHEMA)

    def add(self, table: str, **row) -> None:
        cols = ",".join(row)
        self.db.execute(f"INSERT INTO {table} ({cols}) VALUES ({','.join('?' * len(row))})",
                        tuple(row.values()))
        self.db.commit()

    def rows(self, sql: str, args: tuple = ()) -> list[tuple]:
        return self.db.execute(sql, args).fetchall()

    def saved_wh(self, ruang: Optional[str] = None) -> float:
        sql = "SELECT COALESCE(SUM(wh),0) FROM savings" + (" WHERE ruang=?" if ruang else "")
        return float(self.rows(sql, (ruang,) if ruang else ())[0][0])
