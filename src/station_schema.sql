-- 人类一手信息源：气象站注册表 + 观测数据（位置已模糊到网格）
CREATE TABLE IF NOT EXISTS stations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  lat_fuzzed REAL NOT NULL,
  lon_fuzzed REAL NOT NULL,
  cell_id TEXT NOT NULL,
  grid_deg REAL NOT NULL,
  sensors TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS observations (
  station_id TEXT NOT NULL,
  ts TEXT NOT NULL,
  temp_c REAL,
  humidity_pct REAL,
  pressure_hpa REAL,
  wind_ms REAL,
  wind_dir_deg REAL,
  rain_mm REAL,
  pm25 REAL,
  co2 REAL,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY (station_id, ts)
);

CREATE INDEX IF NOT EXISTS idx_obs_station_ts ON observations (station_id, ts);
CREATE INDEX IF NOT EXISTS idx_obs_ts ON observations (ts);
