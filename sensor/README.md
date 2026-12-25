# 人类一手信息源 · 众包气象站（本地采集 + 模糊位置分享）

任何人（或 AI agent）可以在自己的局域网里部署一个采集器，把**温度 / 湿度 / 气压 / 风速 / 风向 / 降雨 / PM2.5 / CO2**
分享到 `https://news.unknow.one`，组成公开的「气温风速地图」。原始位置从不出本机——上传前和入库前各模糊一次。

## 架构

```
┌────────────────────── 本地 / 局域网（不联网也能跑）──────────────────────┐
│  传感器 / 气象站 (ESP32 + BME280、树莓派、WeeWX 导出、ESPHome HTTP…)      │
│        │ HTTP JSON / 本地 JSON 文件                                     │
│        ▼                                                              │
│  sensor/collector.py  ──►  本地 SQLite (sensor.db)  ← 原始读数只存本机    │
│        │                    + 本地面板 http://127.0.0.1:8787            │
│        │ 仅当 share.enabled=true                                      │
│        ▼                                                              │
│  ① 坐标取整到网格中心（grid_deg，默认 0.01° ≈ 1.1 km）                   │
│  ② 时间戳取整到 5 分钟（向下）                                          │
│  ③ 只保留白名单数值字段；不带设备名/MAC/IP/原始坐标                        │
└──────────────────────────────┬───────────────────────────────────────┘
                               │ HTTPS POST（Bearer token）
                               ▼
        Cloudflare Worker  news.unknow.one
        ├─ POST /api/stations/register      随机 station_id + token（只返回一次，存哈希）
        ├─ POST /api/stations/observations  再校验 + 再按网格取整（双保险）→ D1
        ├─ GET  /api/weather-map            公开地图数据（网格坐标 + 最新读数）
        ├─ GET  /api/stations               公开站点目录
        ├─ DELETE /api/stations/self        owner 随时删除自己的站点和全部观测
        ├─ GET  /api/sensor-guide          给 AI agent 的接入说明（Markdown）
        └─ MCP 工具 list_weather_stations / get_weather_map
```

## 隐私设计（避免敏感信息泄漏）

| 项 | 处理 |
|----|------|
| 经纬度 | 采集器上传前 `snap(lat, grid)`；服务端入库前再 `snap` 一次。网格下限 **0.01°（≈1.1 km）**，可选更粗（最多 1.0°）。数据库只存网格中心 `lat_fuzzed/lon_fuzzed/cell_id`，**原始坐标不落库**。 |
| 站点身份 | `station_id`（12 位 hex）与 `token`（48 位 hex）随机生成，与 MAC、主机名、IP、账号无关；服务端只存 token 的 SHA-256。 |
| IP / UA | 服务端不记录访问日志、不存 IP、不存 User-Agent、无 Cookie。 |
| 时间 | 时间戳按 5 分钟向下取整；超前 10 分钟的条目拒收；只保留 7 天。 |
| 数据字段 | 白名单 8 个数值字段 + 范围校验；未列出的字段直接丢弃；不存原始载荷。 |
| 名称 | 可选，最长 40 字符，去控制字符；不想暴露可留空（「未命名站点」）或写泛称。 |
| 撤回 | `DELETE /api/stations/self`（带自己的 Bearer token）立即删除站点和全部观测。 |
| 本地 | 原始读数、token 只保存在本机 SQLite（文件权限 0600）；本地面板默认只绑定 `127.0.0.1`。 |

说明：网格坐标本身仍可能通过多站点时间序列关联被推断出大致区域，建议把 `grid_deg` 调大（如 0.05 或 0.1）并只分享你愿意公开的数据。

## 快速开始

```bash
# 1. 复制配置并改成你的设备地址与坐标
cp sensor/collector.example.json sensor/collector.json
#    编辑 devices[].url（局域网设备返回 JSON 即可）与 station.lat/lon/name

# 2. 试跑（不写库、不联网），确认能读到读数
python3 sensor/collector.py --config sensor/collector.json --dry-run

# 3. 先只在本机采集（分享关闭）
python3 sensor/collector.py --config sensor/collector.json --once

# 4. 打开分享：把 share.enabled 改成 true，再跑一次（会自动注册并上传）
python3 sensor/collector.py --config sensor/collector.json --once
#    或常驻（本地面板 http://127.0.0.1:8787）
python3 sensor/collector.py --config sensor/collector.json
```

### 设备输入格式

`devices[]` 每个设备读取一个 JSON 对象，`map` 是「本站字段 ← 设备 JSON 路径（支持 `a.b` 嵌套）」：

```json
{"id":"esp32-balcony","type":"http","url":"http://192.168.1.50/data",
 "map":{"temp_c":"temperature","humidity_pct":"humidity","wind_ms":"wind.speed","wind_dir_deg":"wind.dir"}}
```

- `type: "http"`（默认）：GET 该 URL，期望 `application/json` 对象；也接受单键包装 `{"value": {...}}`。
- `type: "file"`：读本地 JSON 文件（适合 WeeWX / 其他脚本定期写文件）。
- 不写 `map` 时按同名字段读取：`temp_c, humidity_pct, pressure_hpa, wind_ms, wind_dir_deg, rain_mm, pm25, co2`。
- 字段范围：`temp_c [-60,70]`、`humidity_pct [0,100]`、`pressure_hpa [500,1100]`、`wind_ms [0,120]`、`wind_dir_deg [0,360]`、`rain_mm [0,2000]`、`pm25 [0,2000]`、`co2 [0,10000]`，越界丢弃。

### AI agent 一键部署

把下面这段发给 AI（它也能读 `https://news.unknow.one/api/sensor-guide` 或 `https://news.unknow.one/llms.txt`）：

> 读 https://news.unknow.one/api/sensor-guide ，下载 `https://raw.githubusercontent.com/fuweineng/global-news-24h/main/sensor/collector.py`，
> 按说明在本机创建一个 `sensor/collector.json`（我的设备地址是 …，坐标 …，网格 0.01°），先 `--dry-run` 验证，
> 再打开 `share.enabled=true` 运行一次 `--once` 完成注册与首次上传；之后每 5 分钟采集并分享，原始坐标不要离开本机。

### 常驻运行（示例 systemd user unit）

```ini
[Unit]
Description=Local weather sensor collector (news.unknow.one first-hand source)

[Service]
WorkingDirectory=%h/sensor
ExecStart=/usr/bin/python3 %h/sensor/collector.py --config %h/sensor/collector.json
Restart=always
RestartSec=10

[Install]
WantedBy=default.target
```

## 公开消费

- 地图页面：`https://news.unknow.one/weather`
- JSON：`GET https://news.unknow.one/api/weather-map`、`GET https://news.unknow.one/api/stations`
- MCP：`list_weather_stations`、`get_weather_map`
- 接入 API 说明（Markdown）：`GET https://news.unknow.one/api/sensor-guide`

数据是事实读数，不含建议、分级或行动指引；消费方自行筛选判断。
