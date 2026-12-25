# 🌍 24Hr Global News

> Real-time international news aggregation from global RSS feeds

A 24-hour rolling news website similar to 24inf.cn, but with a focus on **international news sources**. Built with GitHub Pages and GitHub Actions - **100% free hosting**.

![GitHub Actions](https://img.shields.io/github/actions/workflow/status/fuoweineng/global-news-24h/update-news.yml)
![GitHub Pages](https://img.shields.io/badge/hosting-GitHub_Pages-blue)
![License](https://img.shields.io/badge/license-MIT-green)

## ✨ Features

- 🔄 **Auto-updates every 30 minutes** via GitHub Actions
- 🌐 **10+ international news sources** (Reuters, BBC, CNN, NHK, DW, France24, etc.)
- 📱 **Responsive design** - works on mobile, tablet, and desktop
- 🏷️ **Category filtering** - General, Business, Asia
- ⚡ **Fast & lightweight** - static site, no backend required
- 💰 **Completely free** - no server costs

## 🚀 Live Demo

Visit: **https://fuoweineng.github.io/global-news-24h/**

## 📁 Project Structure

```
global-news-24h/
├── .github/
│   └── workflows/
│       ├── update-news.yml      # 国际新闻，每 15/60 分钟自动更新
│       └── update-nanhai.yml    # 南海政务新闻，每小时自动更新
├── src/
│   ├── fetch_news.py            # 国际新闻抓取脚本
│   ├── sources.json             # RSS 源配置
│   ├── fetch_nanhai.py          # 南海政务新闻抓取（标准库，无需额外依赖）
│   └── nanhai_sources.json      # 南海栏目 / 搜索 / 标签规则配置
├── docs/
│   ├── index.html               # 国际新闻主页面
│   ├── nanhai.html              # 南海政务页面（含“租金”标签）
│   ├── css/
│   │   ├── style.css            # 主站样式
│   │   └── nanhai.css           # 南海政务页面样式
│   └── js/
│       ├── app.js               # 主站逻辑
│       └── nanhai.js            # 南海政务页面逻辑
├── data/
│   ├── news.json                # 国际新闻数据
│   └── nanhai.json              # 南海政务数据（供页面与 AI 分析）
├── requirements.txt             # Python 依赖
└── README.md                    # This file
```

## 🛠️ Setup Instructions

### 1. Clone the Repository

```bash
git clone https://github.com/fuoweineng/global-news-24h.git
cd global-news-24h
```

### 2. Enable GitHub Pages

1. Go to **Settings** → **Pages**
2. Under **Source**, select **GitHub Actions**
3. Save

### 3. Configure Actions Permissions

1. Go to **Settings** → **Actions** → **General**
2. Under **Workflow permissions**, select **Read and write permissions**
3. Check **Allow GitHub Actions to create and approve pull requests**
4. Save

### 4. Trigger First Update

1. Go to **Actions** → **Update News**
2. Click **Run workflow**
3. Wait for the workflow to complete (~1-2 minutes)

### 5. Access Your Site

Visit: `https://fuoweineng.github.io/global-news-24h/`

## 📰 News Sources

Current sources include:

| Source | Country | Category |
|--------|---------|----------|
| Reuters | US | General |
| BBC News | UK | General |
| CNN | US | General |
| NHK World | Japan | Asia |
| Deutsche Welle | Germany | General |
| France 24 | France | General |
| SCMP | Hong Kong | Asia |
| The Economist | UK | Business |
| Bloomberg | US | Business |
| Al Jazeera | Qatar | General |

Want to add more sources? Edit `src/sources.json`!

## 🏛 政务公开模块（佛山五区 + 广州）

抓取**佛山五区（南海、顺德、禅城、三水、高明）与广州市**政府网站栏目 + 广东省政务搜索，输出结构化条目；
每条附中性**体裁标签**（按标题关键词规则，命中词透明可查），不隐藏、不排序干预，由页面筛选或 API 消费方自行取舍。

- 页面：`https://news.unknow.one/nanhai`（标题「政务公开」）
- 数据：`data/gov.json`（全部地区，复制到 `docs/data/gov.json` 供页面读取）；`data/nanhai.json` 保留为南海子集（signals / analysis 等下游使用）
- 配置：`src/gov_sources.json`（站点、栏目、搜索站点 ID、体裁规则）；南海区配置仍为 `src/nanhai_sources.json`
- 抓取：`python src/fetch_nanhai.py`（仅用标准库）

### 覆盖地区

| 地区 | 栏目 | 搜索 site_id |
|------|------|--------------|
| 南海区 | 工作动态 / 部门动态 / 镇街要闻 / 通知公告 / 南海新闻 | 757006 |
| 顺德区 | 通知公告 / 部门动态 / 镇街动态 | 757008 |
| 禅城区 | 通知公告 / 政务动态 / 政策文件 | 757002 |
| 三水区 | 三水要闻 | 757007 |
| 高明区 | 政务动态 / 镇街公告 / 新闻发布会 | 757004 |
| 广州市 | 通知公告 / 广州要闻 | 200001 |

搜索 API 为 `search.gd.gov.cn` 的「房租 / 租金」关键词检索，作为栏目的补充。

### 体裁标签（genre）

`src/gov_sources.json` 的 `genres` 按标题关键词规则分类（优先级从前到后），每条记录保存 `genre` 与命中词 `genre_hits`：

| genre | 说明 |
|-------|------|
| 政策文件 | 办法 / 规定 / 条例 / 细则 / 规划 / 方案 / 意见 / 批复 / 标准 / 目录 / 清单 / 征求意见 等 |
| 通知公告 | 通知 / 公告 / 通告 / 公示 / 招标 / 采购 / 中标 / 招聘 / 征地 / 补偿 等 |
| 表彰荣誉 | 荣获 / 获评 / 入选 / 上榜 / 表彰 / 优秀 / 示范 / 试点 / 获奖 等 |
| 会议活动 | 会议 / 大会 / 座谈 / 研讨 / 宣讲 / 培训 / 签约 / 启动 / 活动 等 |
| 调研检查 | 调研 / 考察 / 督导 / 检查 / 巡查 / 走访 / 慰问 / 会见 等 |
| 业务动态 | 以上均未命中的默认类别 |

页面默认展示全部；可按地区 / 体裁 / 栏目 / 标签筛选，并提供「隐藏会议 / 调研 / 表彰类」开关（仅本地记住，不改数据）。

### 数据结构（gov.json）

```json
{
  "updated": "2026-12-25T01:29:51+00:00",
  "total": 1133,
  "regions": [{"id": "nanhai", "name": "佛山市南海区", "short_name": "南海区", "source_name": "佛山市南海区人民政府"}],
  "stats": { "by_region": {}, "by_genre": {}, "by_category": {}, "by_tag": {}, "rent": 146 },
  "articles": [
    {
      "id": "nh…", "title": "…", "link": "…", "published": "2026-12-24",
      "region_id": "shunde", "region_name": "佛山市顺德区",
      "category": "通知公告", "section": "tzgg", "source": "顺德区人民政府 · 通知公告",
      "genre": "通知公告", "genre_hits": ["公示"],
      "tags": ["租金"], "is_rent": true, "summary": "…"
    }
  ]
}
```

`data/nanhai.json` 为南海区子集，结构同上（顶层多 `region` / `source_name` / `rent_total`）。

### 手动运行

```bash
python src/fetch_nanhai.py             # 栏目 + 搜索 + 补正文详情
python src/fetch_nanhai.py --no-detail # 只抓列表，速度更快
python src/fetch_nanhai.py --dry-run   # 只打印统计
```

### 部署说明（重要）

`www.nanhai.gov.cn` 只对境内网络可访问，GitHub Actions 的海外 runner 会返回
`Network is unreachable`（栏目抓不到，但 `search.gd.gov.cn` 搜索接口可用）。
因此分两条腿跑：

| 执行环境 | 频率 | 覆盖范围 |
|----------|------|----------|
| GitHub Actions（`update-nanhai.yml`）| 每小时 | 搜索接口（房租/租金政策、历年指导价文档）|
| 境内服务器 cron（推荐）| 每小时 | 栏目新闻 + 搜索接口，完整数据 |

境内服务器的 cron 示例（`/root/nanhai/nanhai-cron.sh`）：

```bash
35 * * * * /root/nanhai/nanhai-cron.sh
```

脚本内容：`git pull --rebase` → `python3 src/fetch_nanhai.py` → 复制到 `docs/data/` →
有变化才 commit & push（数据无变化时保留原 `updated`，不产生空提交）。
遇到网络抖动会自动重试。

## 🔧 Customization

### Add New News Sources

Edit `src/sources.json`:

```json
{
  "id": "your-source",
  "name": "Your Source Name",
  "country": "XX",
  "language": "en",
  "category": "general",
  "rss": "https://example.com/rss"
}
```

### Change Update Frequency

Edit `.github/workflows/update-news.yml`:

```yaml
on:
  schedule:
    # Change from */30 to your preferred interval
    - cron: '*/30 * * * *'  # Every 30 minutes
```

### Customize Styling

Edit `docs/css/style.css` to change colors, fonts, and layout.

## 📊 How It Works

```
┌─────────────────────────────────────────┐
│         GitHub Actions (Every 30m)      │
│  ┌───────────────────────────────────┐  │
│  │  1. Checkout code                 │  │
│  │  2. Install Python dependencies   │  │
│  │  3. Run fetch_news.py             │  │
│  │  4. Commit & push news.json       │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
                    ↓
┌─────────────────────────────────────────┐
│            GitHub Pages                 │
│  ┌───────────────────────────────────┐  │
│  │  index.html loads news.json       │  │
│  │  JavaScript renders news cards    │  │
│  │  Auto-refresh every 5 minutes     │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

## 🛠️ Local Development

### Test News Fetching Locally

```bash
# Install dependencies
pip install -r requirements.txt

# Run the fetcher
python src/fetch_news.py

# Check output
cat data/news.json
```

### Preview Locally

```bash
# Simple HTTP server
cd docs
python -m http.server 8000

# Visit http://localhost:8000
```

## 📝 License

MIT License - feel free to use and modify!

## 🙏 Acknowledgments

- News data from various RSS feeds
- Inspired by [24inf.cn](http://24inf.cn/)
- Built with ❤️ using GitHub Pages

## 📬 Contact

- **GitHub**: [@fuoweineng](https://github.com/fuoweineng)
- **Issues**: [Report bugs or request features](https://github.com/fuoweineng/global-news-24h/issues)

---

**Enjoy staying informed with global news!** 🌍📰
