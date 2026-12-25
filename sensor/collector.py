#!/usr/bin/env python3
"""局域网传感器采集器 —— 人类一手信息源（news.unknow.one）

只依赖 Python 标准库。功能：
  1. 从局域网内的设备（HTTP JSON 接口或本地 JSON 文件）轮询温度 / 湿度 / 气压 / 风速 / 风向 / 降雨 / PM2.5 / CO2；
  2. 原始观测保存在本地 SQLite（只在本机）；
  3. 可选「分享」到 https://news.unknow.one：上传前先把坐标按网格取整（默认 0.01° ≈ 1.1 km），
     只上传数值与 5 分钟取整后的时间戳；站点 token 保存在本地 SQLite；
  4. 本地 HTTP 面板（默认 127.0.0.1:8787）查看最新读数。

用法：
  python3 sensor/collector.py --config sensor/collector.json --once      # 采集一次（并按配置分享）
  python3 sensor/collector.py --config sensor/collector.json             # 常驻循环 + 本地面板
  python3 sensor/collector.py --config sensor/collector.json --dry-run   # 只打印，不写库不联网
  python3 sensor/collector.py --config sensor/collector.json --register-only
"""
from __future__ import annotations

import argparse
import html as html_mod
import json
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# 字段白名单与合法范围（与服务端一致）
FIELDS = {
    "temp_c": (-60.0, 70.0),
    "humidity_pct": (0.0, 100.0),
    "pressure_hpa": (500.0, 1100.0),
    "wind_ms": (0.0, 120.0),
    "wind_dir_deg": (0.0, 360.0),
    "rain_mm": (0.0, 2000.0),
    "pm25": (0.0, 2000.0),
    "co2": (0.0, 10000.0),
}
SENSOR_KINDS = {
    "temp_c": "temperature",
    "humidity_pct": "humidity",
    "pressure_hpa": "pressure",
    "wind_ms": "wind",
    "wind_dir_deg": "wind_direction",
    "rain_mm": "rain",
    "pm25": "pm25",
    "co2": "co2",
}
GRID_MIN = 0.01   # ~1.1 km；不允许比这更细
GRID_MAX = 1.0
TS_STEP = 300     # 5 分钟
DEFAULT_CENTRAL = "https://news.unknow.one"


# ── 小工具 ───────────────────────────────────────────────
def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_now() -> str:
    return utc_now().strftime("%Y-%m-%dT%H:%M:%SZ")


def round5(ts_epoch: float) -> str:
    rounded = int(ts_epoch // TS_STEP) * TS_STEP
    return datetime.fromtimestamp(rounded, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clamp_grid(v) -> float:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return GRID_MIN
    if n != n:  # NaN
        return GRID_MIN
    return min(GRID_MAX, max(GRID_MIN, round(n, 2)))


def snap(value: float, grid: float) -> float:
    return round(round(value / grid) * grid, 4)


def fuzz_location(lat: float, lon: float, grid_deg) -> dict:
    """把原始坐标取整到网格中心；原坐标不离开本机。"""
    grid = clamp_grid(grid_deg)
    flat = snap(float(lat), grid)
    flon = snap(float(lon), grid)
    return {"lat": flat, "lon": flon, "grid_deg": grid, "cell_id": f"{flat:.4f},{flon:.4f}"}


def extract(obj, path: str):
    """读取 `a.b.c` 形式的嵌套键。"""
    cur = obj
    for part in str(path).split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def normalize(raw: dict, field_map: dict | None = None) -> dict:
    """按白名单提取数值并做范围校验；无效字段直接丢弃。"""
    field_map = field_map or {}
    out = {}
    for key, (lo, hi) in FIELDS.items():
        src = field_map.get(key, key)
        val = extract(raw, src) if field_map else raw.get(key)
        if val is None or isinstance(val, bool):
            continue
        try:
            num = float(val)
        except (TypeError, ValueError):
            continue
        if num != num or num < lo or num > hi:
            continue
        out[key] = round(num, 2)
    return out


# ── 存储 ─────────────────────────────────────────────────
SCHEMA = """
CREATE TABLE IF NOT EXISTS observations (
  device TEXT NOT NULL,
  ts TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (device, ts)
);
CREATE TABLE IF NOT EXISTS shared (
  ts TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
"""


class Store:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        with self._conn() as con:
            con.executescript(SCHEMA)
        try:
            self.path.chmod(0o600)
        except OSError:
            pass

    def _conn(self) -> sqlite3.Connection:
        con = sqlite3.connect(str(self.path), timeout=15)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA journal_mode=WAL")
        return con

    def meta_get(self, key: str, default=None):
        with self.lock, self._conn() as con:
            row = con.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return row["value"] if row else default

    def meta_set(self, key: str, value) -> None:
        with self.lock, self._conn() as con:
            con.execute(
                "INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (key, str(value)),
            )

    def save_observation(self, device: str, ts: str, payload: dict, share: bool) -> None:
        body = json.dumps(payload, ensure_ascii=False, sort_keys=True)
        with self.lock, self._conn() as con:
            con.execute(
                "INSERT OR REPLACE INTO observations(device, ts, payload) VALUES(?,?,?)",
                (device, ts, body),
            )
            if share:
                # 同一 5 分钟窗口内多设备合并字段；只保留白名单数值
                row = con.execute("SELECT payload FROM shared WHERE ts=?", (ts,)).fetchone()
                merged = json.loads(row["payload"]) if row else {}
                merged.update(payload)
                con.execute(
                    "INSERT INTO shared(ts, payload, sent) VALUES(?,?,0) "
                    "ON CONFLICT(ts) DO UPDATE SET payload=excluded.payload, sent=0",
                    (ts, json.dumps(merged, ensure_ascii=False, sort_keys=True)),
                )

    def pending_shared(self, limit: int = 200) -> list[dict]:
        with self.lock, self._conn() as con:
            rows = con.execute(
                "SELECT ts, payload FROM shared WHERE sent=0 ORDER BY ts ASC LIMIT ?",
                (limit,),
            ).fetchall()
        out = []
        for r in rows:
            item = json.loads(r["payload"])
            item["ts"] = r["ts"]
            out.append(item)
        return out

    def mark_shared(self, timestamps: list[str]) -> None:
        if not timestamps:
            return
        with self.lock, self._conn() as con:
            con.executemany("UPDATE shared SET sent=1 WHERE ts=?", [(t,) for t in timestamps])

    def latest_per_device(self) -> list[dict]:
        with self.lock, self._conn() as con:
            rows = con.execute(
                "SELECT o.device, o.ts, o.payload FROM observations o "
                "JOIN (SELECT device, MAX(ts) AS ts FROM observations GROUP BY device) m "
                "ON o.device=m.device AND o.ts=m.ts ORDER BY o.device"
            ).fetchall()
        out = []
        for r in rows:
            item = {"device": r["device"], "ts": r["ts"], "payload": json.loads(r["payload"])}
            out.append(item)
        return out

    def recent(self, limit: int = 100) -> list[dict]:
        with self.lock, self._conn() as con:
            rows = con.execute(
                "SELECT device, ts, payload FROM observations ORDER BY ts DESC LIMIT ?",
                (max(1, min(1000, int(limit))),),
            ).fetchall()
        return [
            {"device": r["device"], "ts": r["ts"], "payload": json.loads(r["payload"])}
            for r in rows
        ]

    def pending_count(self) -> int:
        with self.lock, self._conn() as con:
            row = con.execute("SELECT COUNT(*) AS n FROM shared WHERE sent=0").fetchone()
        return int(row["n"]) if row else 0

    def prune(self, days: int = 30) -> None:
        cutoff = datetime.fromtimestamp(time.time() - days * 86400, tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        with self.lock, self._conn() as con:
            con.execute("DELETE FROM observations WHERE ts < ?", (cutoff,))
            con.execute("DELETE FROM shared WHERE ts < ?", (cutoff,))


# ── HTTP 客户端 ──────────────────────────────────────────
def http_json(url: str, method: str = "GET", body=None, headers: dict | None = None, timeout: float = 10):
    data = None
    hdrs = {"accept": "application/json", "user-agent": "news-unknow-sensor/1.0"}
    if headers:
        hdrs.update(headers)
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        hdrs["content-type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        text = resp.read().decode("utf-8", "replace")
        return resp.status, (json.loads(text) if text.strip() else None)


def read_device(device: dict, timeout: float = 8) -> dict:
    kind = device.get("type", "http")
    if kind == "file":
        path = Path(device["path"])
        raw = json.loads(path.read_text(encoding="utf-8"))
    else:
        status, raw = http_json(device["url"], timeout=timeout)
        if status != 200:
            raise RuntimeError(f"HTTP {status}")
    if not isinstance(raw, dict):
        raise RuntimeError("设备返回不是 JSON 对象")
    if "value" in raw and len(raw) == 1 and isinstance(raw["value"], dict):
        raw = raw["value"]
    return normalize(raw, device.get("map") or {})


# ── 采集器 ───────────────────────────────────────────────
class Collector:
    def __init__(self, config: dict, config_path: Path, dry_run: bool = False):
        self.cfg = config
        self.config_path = Path(config_path)
        self.dry_run = dry_run
        base = self.config_path.parent

        st = config.get("station") or {}
        self.station_name = str(st.get("name") or "未命名站点").strip()[:40]
        if "lat" not in st or "lon" not in st:
            raise SystemExit("配置缺少 station.lat / station.lon")
        self.raw_lat = float(st["lat"])
        self.raw_lon = float(st["lon"])
        if not (-90 <= self.raw_lat <= 90 and -180 <= self.raw_lon <= 180):
            raise SystemExit("station.lat / station.lon 超出范围")

        share = config.get("share") or {}
        self.share_enabled = bool(share.get("enabled", False))
        self.central = str(share.get("central") or DEFAULT_CENTRAL).rstrip("/")
        self.share_interval = max(60, int(float(share.get("interval_minutes", 5)) * 60))
        grid = share.get("grid_deg", st.get("grid_deg", GRID_MIN))
        self.fuzz = fuzz_location(self.raw_lat, self.raw_lon, grid)

        self.devices = list(config.get("devices") or [])
        if not self.devices:
            raise SystemExit("配置缺少 devices（至少一个设备）")
        self.poll_seconds = max(5, int(config.get("poll_seconds", 60)))
        self.http_timeout = float(config.get("device_timeout_seconds", 8))

        storage = config.get("storage") or {}
        db = Path(storage.get("db", "sensor.db"))
        if not db.is_absolute():
            db = base / db
        self.store = None if dry_run else Store(db)

        self.sensors = sorted({SENSOR_KINDS[k] for d in self.devices for k in FIELDS if k in (d.get("map") or {})})
        if not self.sensors:
            self.sensors = sorted(set(SENSOR_KINDS.values()))

    # -- 采集 --
    def poll_once(self) -> int:
        ts = round5(time.time())
        got = 0
        for dev in self.devices:
            dev_id = str(dev.get("id") or dev.get("url") or "device")
            try:
                payload = read_device(dev, timeout=self.http_timeout)
            except Exception as exc:  # noqa: BLE001
                print(f"⚠️  {dev_id}: 读取失败 — {exc}")
                continue
            if not payload:
                print(f"⚠️  {dev_id}: 没有有效字段")
                continue
            got += 1
            summary = " ".join(f"{k}={v}" for k, v in payload.items())
            print(f"🛰  [{dev_id}] {summary}  (ts={ts})")
            if not self.dry_run:
                self.store.save_observation(dev_id, ts, payload, share=self.share_enabled)
        return got

    # -- 分享 --
    def ensure_registered(self) -> bool:
        sid = self.store.meta_get("station_id")
        token = self.store.meta_get("token")
        if sid and token:
            return True
        body = {
            "name": self.station_name,
            "lat": self.fuzz["lat"],
            "lon": self.fuzz["lon"],
            "grid_deg": self.fuzz["grid_deg"],
            "sensors": self.sensors,
        }
        if self.dry_run:
            print("🧪 dry-run 注册体（坐标已模糊）:", json.dumps(body, ensure_ascii=False))
            return False
        try:
            status, resp = http_json(f"{self.central}/api/stations/register", method="POST", body=body, timeout=20)
        except Exception as exc:  # noqa: BLE001
            print(f"⚠️  注册失败（稍后重试）— {exc}")
            return False
        if status not in (200, 201) or not resp or not resp.get("token"):
            print(f"⚠️  注册失败: HTTP {status} {resp}")
            return False
        self.store.meta_set("station_id", resp["station_id"])
        self.store.meta_set("token", resp["token"])
        self.store.meta_set("registered_at", resp.get("created_at") or iso_now())
        self.store.meta_set("cell_id", resp.get("cell_id") or self.fuzz["cell_id"])
        print(f"✅ 已注册站点 {resp['station_id']}，模糊坐标 {resp.get('cell_id')}（grid {resp.get('grid_deg')}°）")
        return True

    def push_pending(self) -> int:
        if not self.share_enabled:
            return 0
        pending = self.store.pending_shared(200) if not self.dry_run else []
        if self.dry_run:
            print(f"🧪 dry-run：share 已开启，中央 {self.central}；坐标将发送为 {self.fuzz}")
            return 0
        if not pending:
            return 0
        if not self.ensure_registered():
            return 0
        token = self.store.meta_get("token")
        try:
            status, resp = http_json(
                f"{self.central}/api/stations/observations",
                method="POST",
                body={"observations": pending},
                headers={"authorization": f"Bearer {token}"},
                timeout=20,
            )
        except Exception as exc:  # noqa: BLE001
            print(f"⚠️  上传失败（保留待重试）— {exc}")
            return 0
        if status == 401:
            print("⚠️  token 失效，已清除；下次运行会重新注册")
            self.store.meta_set("token", "")
            return 0
        if status != 200:
            print(f"⚠️  上传失败 HTTP {status}: {resp}")
            return 0
        accepted = int((resp or {}).get("accepted", 0))
        self.store.mark_shared([item["ts"] for item in pending])
        print(f"📤 已分享 {accepted} 条观测（站点 {resp.get('station_id')}）")
        return accepted

    # -- 本地状态 --
    def latest_view(self) -> dict:
        return {
            "station": {
                "name": self.station_name,
                "station_id": self.store.meta_get("station_id"),
                "cell_id": self.store.meta_get("cell_id") or self.fuzz["cell_id"],
                "grid_deg": self.fuzz["grid_deg"],
                "share_enabled": self.share_enabled,
                "central": self.central,
                "sensors": self.sensors,
            },
            "devices": self.store.latest_per_device(),
            "pending_share": self.store.pending_count(),
        }


# ── 本地 HTTP 面板 ───────────────────────────────────────
def render_dashboard(collector: Collector) -> bytes:
    view = collector.latest_view()
    st = view["station"]
    rows = []
    for item in view["devices"]:
        vals = " ".join(f"{k}={v}" for k, v in sorted(item["payload"].items()))
        rows.append(
            f"<tr><td>{html_mod.escape(item['device'])}</td><td>{html_mod.escape(item['ts'])}</td>"
            f"<td>{html_mod.escape(vals)}</td></tr>"
        )
    if not rows:
        rows.append('<tr><td colspan="3">暂无数据</td></tr>')
    page = f"""<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>本地传感器 · {html_mod.escape(st['name'])}</title>
<style>
body{{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#222}}
h1{{font-size:1.3rem}} table{{border-collapse:collapse;width:100%}}
td,th{{border-bottom:1px solid #ddd;padding:.5rem;text-align:left;font-size:.92rem}}
.meta{{color:#666;font-size:.9rem;line-height:1.7}} code{{background:#f2f2f2;padding:.1rem .3rem;border-radius:4px}}
</style></head><body>
<h1>🛰 本地传感器 · {html_mod.escape(st['name'])}</h1>
<p class="meta">
站点 ID: <code>{html_mod.escape(str(st['station_id'] or '未注册'))}</code> ·
模糊位置: <code>{html_mod.escape(str(st['cell_id']))}</code>（grid {st['grid_deg']}°）·
分享: <b>{'开启' if st['share_enabled'] else '关闭'}</b> ·
待上传: {view['pending_share']} 条 · 中央: <code>{html_mod.escape(st['central'])}</code>
</p>
<p class="meta">本页仅本机可见（默认绑定 127.0.0.1）。原始读数只保存在本地 SQLite；分享时只上传网格坐标与白名单数值。</p>
<table><thead><tr><th>设备</th><th>时间 (UTC)</th><th>读数</th></tr></thead><tbody>
{''.join(rows)}
</tbody></table>
<p class="meta"><a href="/api/latest">/api/latest</a> · <a href="/api/observations">/api/observations</a> · 30 秒自动刷新</p>
<script>setTimeout(function(){{location.reload()}},30000)</script>
</body></html>"""
    return page.encode("utf-8")


class LocalHandler(BaseHTTPRequestHandler):
    collector: Collector = None  # type: ignore

    def log_message(self, fmt, *args):  # 安静一点
        pass

    def _send(self, status: int, body: bytes, ctype: str):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ("/", "/index.html"):
            self._send(200, render_dashboard(self.collector), "text/html; charset=utf-8")
            return
        if path == "/api/latest":
            body = json.dumps(self.collector.latest_view(), ensure_ascii=False).encode("utf-8")
            self._send(200, body, "application/json; charset=utf-8")
            return
        if path == "/api/observations":
            qs = urllib.parse.parse_qs(parsed.query)
            try:
                limit = int((qs.get("limit") or ["100"])[0])
            except ValueError:
                limit = 100
            body = json.dumps({"items": self.collector.store.recent(limit)}, ensure_ascii=False).encode("utf-8")
            self._send(200, body, "application/json; charset=utf-8")
            return
        self._send(404, b'{"error":"not found"}', "application/json")


def start_local_http(collector: Collector, host: str, port: int):
    handler = type("BoundHandler", (LocalHandler,), {"collector": collector})
    server = ThreadingHTTPServer((host, port), handler)
    thread = threading.Thread(target=server.serve_forever, name="local-http", daemon=True)
    thread.start()
    return server


# ── 入口 ─────────────────────────────────────────────────
def load_config(path: Path) -> dict:
    if not path.exists():
        raise SystemExit(f"找不到配置文件: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="局域网传感器采集器（人类一手信息源）")
    ap.add_argument("--config", default="sensor/collector.json", help="配置文件路径")
    ap.add_argument("--once", action="store_true", help="采集一次后退出")
    ap.add_argument("--dry-run", action="store_true", help="只读取并打印，不写库、不联网")
    ap.add_argument("--register-only", action="store_true", help="只注册站点（需要 share.enabled=true）")
    ap.add_argument("--no-http", action="store_true", help="不启动本地 HTTP 面板")
    ap.add_argument("--port", type=int, default=None, help="本地面板端口（覆盖配置）")
    args = ap.parse_args(argv)

    config_path = Path(args.config).expanduser().resolve()
    cfg = load_config(config_path)
    collector = Collector(cfg, config_path, dry_run=args.dry_run)

    if args.register_only:
        if args.dry_run:
            collector.ensure_registered()
            return 0
        return 0 if collector.ensure_registered() else 1

    # 本地面板
    local_cfg = cfg.get("local_http") or {}
    if not args.no_http and not args.dry_run:
        host = str(local_cfg.get("host") or "127.0.0.1")
        port = int(args.port or local_cfg.get("port") or 8787)
        if host not in ("127.0.0.1", "localhost", "::1"):
            print(f"⚠️  本地面板绑定在 {host}（局域网可访问），请确认这是你想要的")
        try:
            start_local_http(collector, host, port)
            print(f"🌐 本地面板: http://{host}:{port}/")
        except OSError as exc:
            print(f"⚠️  本地面板启动失败（端口 {port}）— {exc}")

    if not args.dry_run:
        collector.store.prune(30)

    if args.once or args.dry_run:
        collector.poll_once()
        collector.push_pending()
        return 0

    print(f"▶️  采集循环启动：{len(collector.devices)} 个设备，每 {collector.poll_seconds}s 轮询；"
          f"分享 {'开启' if collector.share_enabled else '关闭'}（中央 {collector.central}）")
    last_share = 0.0
    while True:
        try:
            collector.poll_once()
            now = time.time()
            if collector.share_enabled and now - last_share >= collector.share_interval:
                collector.push_pending()
                last_share = now
        except KeyboardInterrupt:
            print("\n👋 已停止")
            return 0
        except Exception as exc:  # noqa: BLE001
            print(f"⚠️  循环异常: {exc}")
        time.sleep(collector.poll_seconds)


if __name__ == "__main__":
    sys.exit(main())
