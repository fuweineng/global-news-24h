// 全球24h — 三语 i18n（zh / yue / en），纯原生 JS，无依赖
(function () {
  'use strict';

  var LANGS = ['zh', 'yue', 'en'];
  var STORAGE_KEY = 'news.lang';
  var HTML_LANG = { zh: 'zh-CN', yue: 'zh-HK', en: 'en' };

  var STRINGS = {
    zh: {
      'site.name': '全球24h',
      'site.subtitle': '国际新闻 · 三语',

      'nav.home': '要闻',
      'nav.daily': '早报',
      'nav.rank': '排行',
      'nav.gz': '广州24h',
      'nav.gov': '政务',
      'nav.weather': '气象',
      'nav.signal': '情报',
      'nav.audit': '审计',

      'cat.world': '国际',
      'cat.politics': '政治',
      'cat.business': '商业',
      'cat.finance': '财经',
      'cat.technology': '科技',
      'cat.science': '科学',
      'cat.health': '健康',
      'cat.sports': '体育',
      'cat.entertainment': '娱乐',
      'cat.asia': '亚洲',
      'cat.china': '中国',
      'cat.europe': '欧洲',
      'cat.startups': '创业',
      'cat.culture': '文化',
      'cat.society': '社会',
      'cat.life': '生活',

      'time.just': '刚刚',
      'time.sec': '{n}秒前',
      'time.min': '{n}分钟前',
      'time.hour': '{n}小时前',
      'time.day': '{n}天前',
      'time.updated': '{time} 更新',

      'ui.loading': '加载中…',
      'ui.empty': '暂无资讯',
      'ui.load_more': '加载更多',
      'ui.load_failed': '加载失败，请刷新页面',
      'ui.back_top': '回到顶部',
      'ui.all': '全部',
      'ui.search_placeholder': '搜索标题 / 摘要 / 来源',
      'ui.search_empty': '没有匹配的结果',
      'ui.sources': '数据来源：{list}',
      'ui.sources_more': '等 {n} 家',
      'ui.no_translation': '暂无译文',
      'ui.count': '{n} 条',
      'ui.related': '相关报道',
      'ui.topic': '话题',
      'ui.topics': '热门话题',
      'ui.view_topic': '查看话题',
      'ui.sources_count': '{n} 个来源',
      'ui.updated_at': '更新于 {time}',

      'daily.title': '每日早报',
      'daily.sub': '每日重点 · 中立摘要',
      'daily.today': '今日',
      'daily.archive': '往期',
      'daily.empty': '今日早报未生成',

      'rank.title': '热门排行',
      'rank.sub': '多源热度 · 公开规则',
      'rank.rule': '计分：报道源数 ×2 + 报道条数 + 时间衰减',
      'rank.rule_en': 'Scoring: sources ×2 + articles + recency decay',

      'gz.title': '广州24h',
      'gz.sub': '政务 · 湾区 · 气象 时间线',

      'channel.title': '频道',

      'topic.title': '话题详情',
      'topic.timeline': '时间线',
      'topic.sources': '来源',
      'topic.no_articles': '暂无相关报道',

      'gov.title': '政务公开',
      'gov.subtitle': '佛山五区 · 广州',
      'gov.search_placeholder': '搜索标题 / 摘要 / 标签 / 地区',
      'gov.hide_promo': '隐藏会议 / 调研 / 表彰类',
      'gov.stat_total': '条目',
      'gov.stat_latest': '最新一条',
      'gov.empty': '暂无数据',
      'gov.no_match': '没有符合条件的条目',
      'gov.date_unknown': '日期未知',
      'gov.all_regions': '全部地区',
      'gov.all_genres': '全部体裁',
      'gov.all_categories': '全部栏目',
      'gov.all_tags': '全部标签',
      'gov.attachments': '附件',
      'gov.region_other': '其他',
      'gov.sources_label': '数据来源',
      'gov.genre.policy': '政策文件',
      'gov.genre.notice': '通知公告',
      'gov.genre.honor': '表彰荣誉',
      'gov.genre.meeting': '会议活动',
      'gov.genre.inspection': '调研检查',
      'gov.genre.business': '业务动态',

      'signal.title': '情报',
      'signal.subtitle': '原始信息 · 来源链接',
      'signal.cat.macro': '宏观与政策',
      'signal.cat.crypto': '加密货币',
      'signal.cat.security': '安全漏洞',
      'signal.cat.weather': '天气与预警',
      'signal.cat.health': '疫情与公共卫生',
      'signal.cat.tech': '科技',
      'signal.in_the_wild': '在野利用',
      'signal.source_count': '{n} 家来源',
      'signal.section_empty': '这一栏暂时没有条目',
      'signal.empty': '暂无条目',
      'signal.no_data': '数据没加载到，稍后刷新一次',
      'signal.items_label': '条目',
      'signal.sources_title': '信息源状态',
      'signal.no_data_short': '无数据',
      'signal.footer': '原始事实 {facts} 条 · 合并 {clusters} 个事件 · 展示 {items} 条',
      'signal.load_failed': '加载失败：{msg}',

      'weather.title': '众包气象',
      'weather.subtitle': '人类一手信息源 · 位置已模糊',
      'weather.online_only': '仅在线（45 分钟内）',
      'weather.refresh': '刷新',
      'weather.map_aria': '众包气象站点地图',
      'weather.map_fallback': '地图组件未加载（离线或被拦截），以下为站点列表。',
      'weather.list_title': '站点与最新读数',
      'weather.about_title': '关于这些数据',
      'weather.about_p': '数据来自用户在自己局域网内运行的传感器采集器，经 <code>/api/weather-map</code> 公开。每个站点只公开<b>网格中心坐标</b>（默认 0.01° ≈ 1.1 km，可更粗）、5 分钟取整的时间戳和白名单数值字段；不保存原始坐标、IP 或设备标识。读数未经校准审核，不含建议或分级，请自行判断。',
      'weather.deploy_title': '部署你的传感器（人类或 AI 都可以）',
      'weather.deploy_p': '把局域网设备（ESP32 + BME280、树莓派、WeeWX 导出等）接到采集器，开启分享即可成为本站的信息源：',
      'weather.deploy_pre': '# 1. 下载采集器（Python 标准库，无第三方依赖）\ncurl -O https://raw.githubusercontent.com/fuweineng/global-news-24h/main/sensor/collector.py\n\n# 2. 写入 collector.json（station.lat/lon、devices[].url、share.enabled=true）\n# 3. 先 dry-run 验证，再运行一次完成注册与首次上传\npython3 collector.py --config collector.json --dry-run\npython3 collector.py --config collector.json --once',
      'weather.sensor_links_html': '完整接入说明（给 AI agent 的 Markdown）：<a href="/api/sensor-guide">/api/sensor-guide</a> · <a href="https://github.com/fuweineng/global-news-24h/tree/main/sensor" target="_blank" rel="noopener">sensor/README.md</a> · MCP 工具 <code>list_weather_stations</code> / <code>get_weather_map</code>（端点 <code>/mcp</code>）。',
      'weather.revoke_html': '撤回自己的数据：<code>DELETE /api/stations/self</code>（携带注册时返回的 Bearer token）。',
      'weather.stats': '{count} 个站点 · {online} 个在线 · 更新于 {time}',
      'weather.footer': '{privacy} · 数据来自用户本地传感器，不含建议。',
      'weather.humidity': '湿度',
      'weather.pressure': '气压',
      'weather.wind_speed': '风速',
      'weather.rain': '降雨',
      'weather.temp': '气温',
      'weather.dir.0': '北风',
      'weather.dir.1': '东北风',
      'weather.dir.2': '东风',
      'weather.dir.3': '东南风',
      'weather.dir.4': '南风',
      'weather.dir.5': '西南风',
      'weather.dir.6': '西风',
      'weather.dir.7': '西北风',
      'weather.empty_stations': '暂无站点数据。',
      'weather.no_readings': '暂无读数',
      'weather.unnamed_station': '未命名站点',
      'weather.online': '在线',
      'weather.offline': '离线',
      'weather.grid_meta': '网格 {cell}（{deg}°）· 更新 {time}',
      'weather.grid_meta_short': '网格 {cell} · 更新 {time}',
      'weather.load_failed': '加载失败',
      'weather.read_failed': '读取失败：{msg}',

      'audit.title': 'news 审计',
      'audit.subtitle': '内容中立化质量',
      'audit.updated_label': '数据更新：',
      'audit.section_checks': '审计项',
      'audit.section_by_source': '按源覆盖率',
      'audit.section_neutrality': '中立度命中',
      'audit.section_honesty': '诚实性',
      'audit.footer_sources': '数据来源:',
      'audit.disclaimer': '本页为自动审计结果，仅反映当前数据快照，不代表内容已达标。',
      'audit.status.pass': '通过',
      'audit.status.warn': '警告',
      'audit.status.fail': '不通过',
      'audit.rule.emotion': '情绪',
      'audit.rule.irony': '反讽',
      'audit.unknown': '未知',
      'audit.summary_count': '{passed}/{total} 项通过',
      'audit.empty_checks': '暂无审计项',
      'audit.unnamed_check': '未命名审计项',
      'audit.threshold': '阈值 {v}',
      'audit.raw_value': '原始值 {v}',
      'audit.metric_processed': '已加工 {processed}/{total}',
      'audit.metric_hits': '命中 {n}',
      'audit.metric_zero_sources': '零加工源 {n}',
      'audit.metric_sources_total': '源总数 {n}',
      'audit.empty_by_source': '暂无分源数据',
      'audit.unknown_source': '未知来源',
      'audit.table_source': '源',
      'audit.table_total': '总数',
      'audit.table_processed': '已加工',
      'audit.table_rate': '比率',
      'audit.neutrality_empty': '未发现残留',
      'audit.hit_word': '命中：{word}',
      'audit.unknown_rule': '未知',
      'audit.honesty_claimed': '声明覆盖（claimed）',
      'audit.honesty_producing': '实际产出（actually_producing）',
      'audit.honesty_false': '虚假声明（false_claims）',
      'audit.honesty_dead': '失联源（dead_sources）',
      'audit.none': '无',
      'audit.load_retry': '数据加载中，请重试'
    },

    yue: {
      'site.name': '全球24h',
      'site.subtitle': '國際新聞 · 三語',

      'nav.home': '要聞',
      'nav.daily': '早報',
      'nav.rank': '排行',
      'nav.gz': '廣州24h',
      'nav.gov': '政務',
      'nav.weather': '氣象',
      'nav.signal': '情報',
      'nav.audit': '審計',

      'cat.world': '國際',
      'cat.politics': '政治',
      'cat.business': '商業',
      'cat.finance': '財經',
      'cat.technology': '科技',
      'cat.science': '科學',
      'cat.health': '健康',
      'cat.sports': '體育',
      'cat.entertainment': '娛樂',
      'cat.asia': '亞洲',
      'cat.china': '中國',
      'cat.europe': '歐洲',
      'cat.startups': '創業',
      'cat.culture': '文化',
      'cat.society': '社會',
      'cat.life': '生活',

      'time.just': '啱啱',
      'time.sec': '{n}秒前',
      'time.min': '{n}分鐘前',
      'time.hour': '{n}個鐘前',
      'time.day': '{n}日前',
      'time.updated': '{time} 更新',

      'ui.loading': '載入中…',
      'ui.empty': '暫時冇資訊',
      'ui.load_more': '載入更多',
      'ui.load_failed': '載入失敗，請重新整理頁面',
      'ui.back_top': '返去頂部',
      'ui.all': '全部',
      'ui.search_placeholder': '搜尋標題 / 摘要 / 來源',
      'ui.search_empty': '冇搵到相關結果',
      'ui.sources': '資料來源：{list}',
      'ui.sources_more': '等 {n} 家',
      'ui.no_translation': '暫時未有譯文',
      'ui.count': '{n} 條',
      'ui.related': '相關報道',
      'ui.topic': '話題',
      'ui.topics': '熱門話題',
      'ui.view_topic': '睇話題',
      'ui.sources_count': '{n} 個來源',
      'ui.updated_at': '更新於 {time}',

      'daily.title': '每日早報',
      'daily.sub': '每日重點 · 中立摘要',
      'daily.today': '今日',
      'daily.archive': '往期',
      'daily.empty': '今日早報未生成',

      'rank.title': '熱門排行',
      'rank.sub': '多源熱度 · 公開規則',
      'rank.rule': '計分：報道源數 ×2 + 報道條數 + 時間衰減',
      'rank.rule_en': 'Scoring: sources ×2 + articles + recency decay',

      'gz.title': '廣州24h',
      'gz.sub': '政務 · 灣區 · 氣象 時間線',

      'channel.title': '頻道',

      'topic.title': '話題詳情',
      'topic.timeline': '時間線',
      'topic.sources': '來源',
      'topic.no_articles': '暫時冇相關報道',

      'gov.title': '政務公開',
      'gov.subtitle': '佛山五區 · 廣州',
      'gov.search_placeholder': '搜尋標題 / 摘要 / 標籤 / 地區',
      'gov.hide_promo': '隱藏會議 / 調研 / 表彰類',
      'gov.stat_total': '條目',
      'gov.stat_latest': '最新一條',
      'gov.empty': '暫時冇資料',
      'gov.no_match': '冇符合條件嘅條目',
      'gov.date_unknown': '日期不詳',
      'gov.all_regions': '全部地區',
      'gov.all_genres': '全部體裁',
      'gov.all_categories': '全部欄目',
      'gov.all_tags': '全部標籤',
      'gov.attachments': '附件',
      'gov.region_other': '其他',
      'gov.sources_label': '資料來源',
      'gov.genre.policy': '政策文件',
      'gov.genre.notice': '通知公告',
      'gov.genre.honor': '表彰榮譽',
      'gov.genre.meeting': '會議活動',
      'gov.genre.inspection': '調研檢查',
      'gov.genre.business': '業務動態',

      'signal.title': '情報',
      'signal.subtitle': '原始資訊 · 來源連結',
      'signal.cat.macro': '宏觀與政策',
      'signal.cat.crypto': '加密貨幣',
      'signal.cat.security': '安全漏洞',
      'signal.cat.weather': '天氣與預警',
      'signal.cat.health': '疫情與公共衛生',
      'signal.cat.tech': '科技',
      'signal.in_the_wild': '在野利用',
      'signal.source_count': '{n} 家來源',
      'signal.section_empty': '呢欄暫時冇條目',
      'signal.empty': '暫時冇條目',
      'signal.no_data': '資料未載入到，稍後再整理一次',
      'signal.items_label': '條目',
      'signal.sources_title': '資訊源狀態',
      'signal.no_data_short': '冇資料',
      'signal.footer': '原始事實 {facts} 條 · 合併 {clusters} 個事件 · 展示 {items} 條',
      'signal.load_failed': '載入失敗：{msg}',

      'weather.title': '眾包氣象',
      'weather.subtitle': '人類一手資訊源 · 位置已模糊',
      'weather.online_only': '只睇在線（45 分鐘內）',
      'weather.refresh': '重新整理',
      'weather.map_aria': '眾包氣象站點地圖',
      'weather.map_fallback': '地圖組件未載入（離線或被攔截），以下為站點列表。',
      'weather.list_title': '站點與最新讀數',
      'weather.about_title': '關於呢啲資料',
      'weather.about_p': '資料來自用戶喺自己局域網內運行嘅感應器採集器，經 <code>/api/weather-map</code> 公開。每個站點只公開<b>網格中心坐標</b>（預設 0.01° ≈ 1.1 km，可以更粗）、5 分鐘取整嘅時間戳同白名單數值欄位；唔會保存原始坐標、IP 或裝置標識。讀數未經校準審核，不含建議或分級，請自行判斷。',
      'weather.deploy_title': '部署你嘅感應器（人類或 AI 都得）',
      'weather.deploy_p': '將局域網裝置（ESP32 + BME280、樹莓派、WeeWX 匯出等）接到採集器，開啟分享就可以成為本站嘅資訊源：',
      'weather.deploy_pre': '# 1. 下載採集器（Python 標準庫，無第三方依賴）\ncurl -O https://raw.githubusercontent.com/fuweineng/global-news-24h/main/sensor/collector.py\n\n# 2. 寫入 collector.json（station.lat/lon、devices[].url、share.enabled=true）\n# 3. 先 dry-run 驗證，再運行一次完成註冊與首次上傳\npython3 collector.py --config collector.json --dry-run\npython3 collector.py --config collector.json --once',
      'weather.sensor_links_html': '完整接入說明（畀 AI agent 嘅 Markdown）：<a href="/api/sensor-guide">/api/sensor-guide</a> · <a href="https://github.com/fuweineng/global-news-24h/tree/main/sensor" target="_blank" rel="noopener">sensor/README.md</a> · MCP 工具 <code>list_weather_stations</code> / <code>get_weather_map</code>（端點 <code>/mcp</code>）。',
      'weather.revoke_html': '撤回自己嘅資料：<code>DELETE /api/stations/self</code>（攜帶註冊時返回嘅 Bearer token）。',
      'weather.stats': '{count} 個站點 · {online} 個在線 · 更新於 {time}',
      'weather.footer': '{privacy} · 資料來自用戶本地感應器，不含建議。',
      'weather.humidity': '濕度',
      'weather.pressure': '氣壓',
      'weather.wind_speed': '風速',
      'weather.rain': '降雨',
      'weather.temp': '氣溫',
      'weather.dir.0': '北風',
      'weather.dir.1': '東北風',
      'weather.dir.2': '東風',
      'weather.dir.3': '東南風',
      'weather.dir.4': '南風',
      'weather.dir.5': '西南風',
      'weather.dir.6': '西風',
      'weather.dir.7': '西北風',
      'weather.empty_stations': '暫時冇站點資料。',
      'weather.no_readings': '暫時冇讀數',
      'weather.unnamed_station': '未命名站點',
      'weather.online': '在線',
      'weather.offline': '離線',
      'weather.grid_meta': '網格 {cell}（{deg}°）· 更新 {time}',
      'weather.grid_meta_short': '網格 {cell} · 更新 {time}',
      'weather.load_failed': '載入失敗',
      'weather.read_failed': '讀取失敗：{msg}',

      'audit.title': 'news 審計',
      'audit.subtitle': '內容中立化質量',
      'audit.updated_label': '資料更新：',
      'audit.section_checks': '審計項',
      'audit.section_by_source': '按來源覆蓋率',
      'audit.section_neutrality': '中立度命中',
      'audit.section_honesty': '誠實性',
      'audit.footer_sources': '資料來源:',
      'audit.disclaimer': '本頁為自動審計結果，只反映目前資料快照，唔代表內容已達標。',
      'audit.status.pass': '通過',
      'audit.status.warn': '警告',
      'audit.status.fail': '唔通過',
      'audit.rule.emotion': '情緒',
      'audit.rule.irony': '反諷',
      'audit.unknown': '未知',
      'audit.summary_count': '{passed}/{total} 項通過',
      'audit.empty_checks': '暫時冇審計項',
      'audit.unnamed_check': '未命名審計項',
      'audit.threshold': '閾值 {v}',
      'audit.raw_value': '原始值 {v}',
      'audit.metric_processed': '已加工 {processed}/{total}',
      'audit.metric_hits': '命中 {n}',
      'audit.metric_zero_sources': '零加工源 {n}',
      'audit.metric_sources_total': '來源總數 {n}',
      'audit.empty_by_source': '暫時冇分源資料',
      'audit.unknown_source': '未知來源',
      'audit.table_source': '來源',
      'audit.table_total': '總數',
      'audit.table_processed': '已加工',
      'audit.table_rate': '比率',
      'audit.neutrality_empty': '未發現殘留',
      'audit.hit_word': '命中：{word}',
      'audit.unknown_rule': '未知',
      'audit.honesty_claimed': '聲明覆蓋（claimed）',
      'audit.honesty_producing': '實際產出（actually_producing）',
      'audit.honesty_false': '虛假聲明（false_claims）',
      'audit.honesty_dead': '失聯源（dead_sources）',
      'audit.none': '冇',
      'audit.load_retry': '資料載入中，請重試'
    },

    en: {
      'site.name': 'Global 24h',
      'site.subtitle': 'International news, three languages',

      'nav.home': 'Top',
      'nav.daily': 'Daily',
      'nav.rank': 'Rank',
      'nav.gz': 'GZ 24h',
      'nav.gov': 'Gov',
      'nav.weather': 'Weather',
      'nav.signal': 'Signals',
      'nav.audit': 'Audit',

      'cat.world': 'World',
      'cat.politics': 'Politics',
      'cat.business': 'Business',
      'cat.finance': 'Finance',
      'cat.technology': 'Tech',
      'cat.science': 'Science',
      'cat.health': 'Health',
      'cat.sports': 'Sports',
      'cat.entertainment': 'Entertainment',
      'cat.asia': 'Asia',
      'cat.china': 'China',
      'cat.europe': 'Europe',
      'cat.startups': 'Startups',
      'cat.culture': 'Culture',
      'cat.society': 'Society',
      'cat.life': 'Life',

      'time.just': 'just now',
      'time.sec': '{n}s ago',
      'time.min': '{n}m ago',
      'time.hour': '{n}h ago',
      'time.day': '{n}d ago',
      'time.updated': 'Updated {time}',

      'ui.loading': 'Loading…',
      'ui.empty': 'No stories yet',
      'ui.load_more': 'Load more',
      'ui.load_failed': 'Failed to load. Please refresh.',
      'ui.back_top': 'Back to top',
      'ui.all': 'All',
      'ui.search_placeholder': 'Search titles, summaries, sources',
      'ui.search_empty': 'No matching results',
      'ui.sources': 'Sources: {list}',
      'ui.sources_more': 'and {n} others',
      'ui.no_translation': 'translation unavailable',
      'ui.count': '{n} items',
      'ui.related': 'Related coverage',
      'ui.topic': 'Topic',
      'ui.topics': 'Trending topics',
      'ui.view_topic': 'View topic',
      'ui.sources_count': '{n} sources',
      'ui.updated_at': 'Updated {time}',

      'daily.title': 'Daily brief',
      'daily.sub': "Today's highlights, neutral summaries",
      'daily.today': 'Today',
      'daily.archive': 'Archive',
      'daily.empty': 'No brief yet today',

      'rank.title': 'Ranking',
      'rank.sub': 'Multi-source heat, transparent rules',
      'rank.rule': 'Scoring: sources ×2 + articles + recency decay',
      'rank.rule_en': 'Scoring: sources ×2 + articles + recency decay',

      'gz.title': 'Guangzhou 24h',
      'gz.sub': 'Government, GBA, weather timeline',

      'channel.title': 'Channel',

      'topic.title': 'Topic',
      'topic.timeline': 'Timeline',
      'topic.sources': 'Sources',
      'topic.no_articles': 'No coverage yet',

      'gov.title': 'Government transparency',
      'gov.subtitle': 'Foshan districts · Guangzhou',
      'gov.search_placeholder': 'Search titles, summaries, tags, regions',
      'gov.hide_promo': 'Hide meetings, inspections, awards',
      'gov.stat_total': 'Items',
      'gov.stat_latest': 'Latest',
      'gov.empty': 'No data yet',
      'gov.no_match': 'No matching items',
      'gov.date_unknown': 'Date unknown',
      'gov.all_regions': 'All regions',
      'gov.all_genres': 'All types',
      'gov.all_categories': 'All categories',
      'gov.all_tags': 'All tags',
      'gov.attachments': 'Attachments',
      'gov.region_other': 'Other',
      'gov.sources_label': 'Sources',
      'gov.genre.policy': 'Policy documents',
      'gov.genre.notice': 'Notices',
      'gov.genre.honor': 'Awards',
      'gov.genre.meeting': 'Meetings',
      'gov.genre.inspection': 'Inspections',
      'gov.genre.business': 'Updates',

      'signal.title': 'Signals',
      'signal.subtitle': 'Primary facts · source links',
      'signal.cat.macro': 'Macro & policy',
      'signal.cat.crypto': 'Crypto',
      'signal.cat.security': 'Vulnerabilities',
      'signal.cat.weather': 'Weather & alerts',
      'signal.cat.health': 'Health & outbreaks',
      'signal.cat.tech': 'Tech',
      'signal.in_the_wild': 'Exploited in the wild',
      'signal.source_count': '{n} sources',
      'signal.section_empty': 'No items in this section yet',
      'signal.empty': 'No items yet',
      'signal.no_data': 'Data failed to load, try refreshing later',
      'signal.items_label': 'Items',
      'signal.sources_title': 'Source status',
      'signal.no_data_short': 'No data',
      'signal.footer': '{facts} raw facts · {clusters} merged events · {items} shown',
      'signal.load_failed': 'Failed to load: {msg}',

      'weather.title': 'Crowdsourced weather',
      'weather.subtitle': 'Human-sourced sensors · locations blurred',
      'weather.online_only': 'Online only (within 45 min)',
      'weather.refresh': 'Refresh',
      'weather.map_aria': 'Crowdsourced weather station map',
      'weather.map_fallback': 'Map failed to load (offline or blocked); showing the station list below.',
      'weather.list_title': 'Stations and latest readings',
      'weather.about_title': 'About these data',
      'weather.about_p': 'Data comes from sensors run by users on their local networks and published via <code>/api/weather-map</code>. Each station exposes only a <b>grid-cell center</b> (default 0.01° ≈ 1.1 km, configurable), a timestamp rounded to 5 minutes, and whitelisted numeric fields; raw coordinates, IPs and device identifiers are not stored. Readings are uncalibrated and unaudited, with no advice or grading; judge for yourself.',
      'weather.deploy_title': 'Deploy your sensor (humans or AI)',
      'weather.deploy_p': 'Connect a local device (ESP32 + BME280, Raspberry Pi, WeeWX export, etc.) to the collector and enable sharing to become a source on this site:',
      'weather.deploy_pre': '# 1. Download the collector (Python standard library, no third-party deps)\ncurl -O https://raw.githubusercontent.com/fuweineng/global-news-24h/main/sensor/collector.py\n\n# 2. Write collector.json (station.lat/lon, devices[].url, share.enabled=true)\n# 3. Dry-run first, then run once to register and upload\npython3 collector.py --config collector.json --dry-run\npython3 collector.py --config collector.json --once',
      'weather.sensor_links_html': 'Full integration guide (Markdown for AI agents): <a href="/api/sensor-guide">/api/sensor-guide</a> · <a href="https://github.com/fuweineng/global-news-24h/tree/main/sensor" target="_blank" rel="noopener">sensor/README.md</a> · MCP tools <code>list_weather_stations</code> / <code>get_weather_map</code> (endpoint <code>/mcp</code>).',
      'weather.revoke_html': 'Withdraw your data: <code>DELETE /api/stations/self</code> (with the Bearer token returned at registration).',
      'weather.stats': '{count} stations · {online} online · Updated {time}',
      'weather.footer': '{privacy} · Data from user-local sensors, no advice.',
      'weather.humidity': 'Humidity',
      'weather.pressure': 'Pressure',
      'weather.wind_speed': 'Wind',
      'weather.rain': 'Rain',
      'weather.temp': 'Temp',
      'weather.dir.0': 'N wind',
      'weather.dir.1': 'NE wind',
      'weather.dir.2': 'E wind',
      'weather.dir.3': 'SE wind',
      'weather.dir.4': 'S wind',
      'weather.dir.5': 'SW wind',
      'weather.dir.6': 'W wind',
      'weather.dir.7': 'NW wind',
      'weather.empty_stations': 'No station data yet.',
      'weather.no_readings': 'No readings',
      'weather.unnamed_station': 'Unnamed station',
      'weather.online': 'Online',
      'weather.offline': 'Offline',
      'weather.grid_meta': 'Grid {cell} ({deg}°) · Updated {time}',
      'weather.grid_meta_short': 'Grid {cell} · Updated {time}',
      'weather.load_failed': 'Failed to load',
      'weather.read_failed': 'Load failed: {msg}',

      'audit.title': 'News audit',
      'audit.subtitle': 'Content neutrality quality',
      'audit.updated_label': 'Data updated:',
      'audit.section_checks': 'Checks',
      'audit.section_by_source': 'Coverage by source',
      'audit.section_neutrality': 'Neutrality hits',
      'audit.section_honesty': 'Honesty',
      'audit.footer_sources': 'Sources:',
      'audit.disclaimer': 'Automated audit of the current data snapshot; not a claim that content meets the standard.',
      'audit.status.pass': 'Pass',
      'audit.status.warn': 'Warn',
      'audit.status.fail': 'Fail',
      'audit.rule.emotion': 'Emotion',
      'audit.rule.irony': 'Irony',
      'audit.unknown': 'Unknown',
      'audit.summary_count': '{passed}/{total} passed',
      'audit.empty_checks': 'No checks yet',
      'audit.unnamed_check': 'Unnamed check',
      'audit.threshold': 'Threshold {v}',
      'audit.raw_value': 'Raw value {v}',
      'audit.metric_processed': 'Processed {processed}/{total}',
      'audit.metric_hits': 'Hits {n}',
      'audit.metric_zero_sources': 'Zero-output sources {n}',
      'audit.metric_sources_total': 'Total sources {n}',
      'audit.empty_by_source': 'No per-source data yet',
      'audit.unknown_source': 'Unknown source',
      'audit.table_source': 'Source',
      'audit.table_total': 'Total',
      'audit.table_processed': 'Processed',
      'audit.table_rate': 'Rate',
      'audit.neutrality_empty': 'No residual hits',
      'audit.hit_word': 'Hit: {word}',
      'audit.unknown_rule': 'Unknown',
      'audit.honesty_claimed': 'Claimed coverage (claimed)',
      'audit.honesty_producing': 'Actually producing (actually_producing)',
      'audit.honesty_false': 'False claims (false_claims)',
      'audit.honesty_dead': 'Dead sources (dead_sources)',
      'audit.none': 'None',
      'audit.load_retry': 'Data is loading, please retry'
    }
  };


  var EXTRA_STRINGS = {
    zh: {
      'nav.more': '更多',
      'nav.search': '搜索',
      'more.title': '更多内容',
      'more.sub': '排行、频道、来源说明与方法',
      'more.rank': '排行',
      'more.rank_desc': '按多源报道数与时间排序，无编辑评分',
      'more.channels': '频道',
      'more.signal': '情报',
      'more.signal_desc': '规则化信号列表（面向进阶用户与 AI 调用）',
      'more.audit': '审计',
      'more.audit_desc': '自动中立化质量审计结果',
      'more.sources': '来源与抓取状态',
      'more.sources_desc': '每个 RSS 源最近一轮成功/失败与公开原因',
      'more.search': '全站搜索',
      'more.search_desc': '跨国际新闻、湾区、政务、话题统一搜索',
      'more.method_title': '数据说明',
      'more.method_desc': '本站只聚合公开来源、保留原文链接、不做编辑评分或投资建议。新闻每小时更新；国际新闻 82 个配置源，其中部分海外源可能因网络不可达而失败，全部记录在「来源」页。',
      'search.title': '全站搜索',
      'search.sub': '国际新闻 · 湾区 · 政务 · 话题',
      'search.placeholder': '输入关键词，例如：公租房、国标、Trump、停车',
      'search.all': '全部',
      'search.kind.news': '要闻',
      'search.kind.gba': '湾区',
      'search.kind.gov': '政务',
      'search.kind.topic': '话题',
      'search.empty': '没有匹配结果，换个词试试',
      'search.hint': '输入关键词开始搜索',
      'search.count': '找到 {n} 条结果',
      'search.loading': '搜索中…',
      'search.more_btn': '显示更多',
      'search.deadline': '截止 {d}',
      'search.doc_no': '文号 {v}',
      'search.error': '索引加载失败，请稍后再试',
      'sources.title': '来源与抓取状态',
      'sources.sub': '每个配置来源最近一轮结果；失败原因公开记录',
      'sources.total': '配置来源',
      'sources.ok': '最近成功',
      'sources.failed': '最近失败',
      'sources.articles': '当前要闻',
      'sources.updated': '新闻更新',
      'sources.filter.all': '全部',
      'sources.filter.ok': '正常',
      'sources.filter.failed': '失败',
      'sources.filter.zh': '中文源',
      'sources.filter.en': '英文源',
      'sources.col.name': '来源',
      'sources.col.status': '状态',
      'sources.col.count': '收录',
      'sources.col.latest': '最新',
      'sources.col.lang': '语言',
      'sources.col.cats': '分类',
      'sources.status.ok': '正常',
      'sources.status.failed': '失败',
      'sources.error': '错误',
      'sources.empty': '没有符合筛选的来源',
      'sources.note': '抓取失败不会隐藏已收录内容；失败原因来自最近一轮抓取日志。',
      'home.local5': '今日广佛',
      'home.local5_more': '广州 24h →',
      'gov.effective': '{d} 起施行'
    },
    yue: {
      'nav.more': '更多',
      'nav.search': '搜尋',
      'more.title': '更多內容',
      'more.sub': '排行、頻道、來源說明與方法',
      'more.rank': '排行',
      'more.rank_desc': '按多源報道數與時間排序，無編輯評分',
      'more.channels': '頻道',
      'more.signal': '情報',
      'more.signal_desc': '規則化訊號列表（面向進階用戶與 AI 調用）',
      'more.audit': '審計',
      'more.audit_desc': '自動中立化質量審計結果',
      'more.sources': '來源與抓取狀態',
      'more.sources_desc': '每個 RSS 來源最近一輪成功/失敗與公開原因',
      'more.search': '全站搜尋',
      'more.search_desc': '跨國際新聞、灣區、政務、話題統一搜尋',
      'more.method_title': '資料說明',
      'more.method_desc': '本站只聚合公開來源、保留原文連結、唔做編輯評分或投資建議。新聞每小時更新；國際新聞 82 個配置來源，部分海外來源可能因網絡不可達而失敗，全部記錄喺「來源」頁。',
      'search.title': '全站搜尋',
      'search.sub': '國際新聞 · 灣區 · 政務 · 話題',
      'search.placeholder': '輸入關鍵詞，例如：公租房、國標、Trump、泊車',
      'search.all': '全部',
      'search.kind.news': '要聞',
      'search.kind.gba': '灣區',
      'search.kind.gov': '政務',
      'search.kind.topic': '話題',
      'search.empty': '冇匹配結果，換個詞試下',
      'search.hint': '輸入關鍵詞開始搜尋',
      'search.count': '找到 {n} 條結果',
      'search.loading': '搜尋中…',
      'search.more_btn': '顯示更多',
      'search.deadline': '截止 {d}',
      'search.doc_no': '文號 {v}',
      'search.error': '索引載入失敗，請稍後再試',
      'sources.title': '來源與抓取狀態',
      'sources.sub': '每個配置來源最近一輪結果；失敗原因公開記錄',
      'sources.total': '配置來源',
      'sources.ok': '最近成功',
      'sources.failed': '最近失敗',
      'sources.articles': '當前要聞',
      'sources.updated': '新聞更新',
      'sources.filter.all': '全部',
      'sources.filter.ok': '正常',
      'sources.filter.failed': '失敗',
      'sources.filter.zh': '中文源',
      'sources.filter.en': '英文源',
      'sources.col.name': '來源',
      'sources.col.status': '狀態',
      'sources.col.count': '收錄',
      'sources.col.latest': '最新',
      'sources.col.lang': '語言',
      'sources.col.cats': '分類',
      'sources.status.ok': '正常',
      'sources.status.failed': '失敗',
      'sources.error': '錯誤',
      'sources.empty': '冇符合篩選嘅來源',
      'sources.note': '抓取失敗唔會隱藏已收錄內容；失敗原因來自最近一輪抓取日誌。',
      'home.local5': '今日廣佛',
      'home.local5_more': '廣州 24h →',
      'gov.effective': '{d} 起施行'
    },
    en: {
      'nav.more': 'More',
      'nav.search': 'Search',
      'more.title': 'More',
      'more.sub': 'Rankings, channels, sources and method',
      'more.rank': 'Ranking',
      'more.rank_desc': 'Ordered by multi-source coverage and recency, no editorial score',
      'more.channels': 'Channels',
      'more.signal': 'Signals',
      'more.signal_desc': 'Rule-based signal list for advanced users and AI tools',
      'more.audit': 'Audit',
      'more.audit_desc': 'Automated neutrality/quality audit results',
      'more.sources': 'Sources & fetch status',
      'more.sources_desc': 'Last-round success/failure and public error for every RSS source',
      'more.search': 'Site search',
      'more.search_desc': 'Search world news, GBA, government and topics together',
      'more.method_title': 'Method',
      'more.method_desc': 'This site only aggregates public sources, keeps original links, and gives no editorial scores or investment advice. News updates hourly; 82 RSS sources are configured and some overseas sources may fail due to network unreachability — all failures are listed on the Sources page.',
      'search.title': 'Site search',
      'search.sub': 'World news · GBA · Government · Topics',
      'search.placeholder': 'Enter keywords, e.g. housing, Trump, parking',
      'search.all': 'All',
      'search.kind.news': 'World',
      'search.kind.gba': 'GBA',
      'search.kind.gov': 'Government',
      'search.kind.topic': 'Topics',
      'search.empty': 'No matches — try another keyword',
      'search.hint': 'Type a keyword to search',
      'search.count': '{n} results',
      'search.loading': 'Searching…',
      'search.more_btn': 'Show more',
      'search.deadline': 'Deadline {d}',
      'search.doc_no': 'Doc {v}',
      'search.error': 'Failed to load the index, please retry',
      'sources.title': 'Sources & fetch status',
      'sources.sub': 'Last-round result per configured source; failures are logged publicly',
      'sources.total': 'Configured',
      'sources.ok': 'OK last run',
      'sources.failed': 'Failed last run',
      'sources.articles': 'Current news',
      'sources.updated': 'News updated',
      'sources.filter.all': 'All',
      'sources.filter.ok': 'OK',
      'sources.filter.failed': 'Failed',
      'sources.filter.zh': 'Chinese',
      'sources.filter.en': 'English',
      'sources.col.name': 'Source',
      'sources.col.status': 'Status',
      'sources.col.count': 'Items',
      'sources.col.latest': 'Latest',
      'sources.col.lang': 'Lang',
      'sources.col.cats': 'Categories',
      'sources.status.ok': 'OK',
      'sources.status.failed': 'Failed',
      'sources.error': 'Error',
      'sources.empty': 'No sources match this filter',
      'sources.note': 'Failures do not hide already-collected items; errors come from the last fetch round.',
      'home.local5': 'Today in GZ–Foshan',
      'home.local5_more': 'Guangzhou 24h →',
      'gov.effective': 'Effective {d}'
    }
  };
  Object.keys(EXTRA_STRINGS).forEach(function (lang) {
    Object.keys(EXTRA_STRINGS[lang]).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(STRINGS[lang], k)) STRINGS[lang][k] = EXTRA_STRINGS[lang][k];
    });
  });


  var EXTRA2_STRINGS = {
    zh: {
      'nav.map': '地图',
      'ui.site_search': '全站搜索 →',
      'map.title': '资讯地图',
      'map.sub': '资讯与地点绑定：点地图上的圆点看该地新闻',
      'map.view_gz': '广佛',
      'map.view_gba': '大湾区',
      'map.view_world': '世界',
      'map.fallback': '地图组件未加载（离线或被拦截），以下为按地点分组的资讯列表。',
      'map.count': '{n} 条',
      'map.selected': '当前地点：{name}（{n} 条）',
      'map.clear': '清除地点筛选',
      'map.coverage': '已定位 {located}/{total} 条 · {places} 个地点',
      'map.note': '地点按规则匹配（政务/湾区按地区码，新闻/话题按标题摘要关键词），每条只绑定一个主地点；未匹配的不显示在地图。',
      'map.no_items': '暂无符合条件的地图资讯',
      'map.popup_more': '查看该地全部 {n} 条'
    },
    yue: {
      'nav.map': '地圖',
      'ui.site_search': '全站搜尋 →',
      'map.title': '資訊地圖',
      'map.sub': '資訊同地點綁定：點地圖上嘅圓點睇該地新聞',
      'map.view_gz': '廣佛',
      'map.view_gba': '大灣區',
      'map.view_world': '世界',
      'map.fallback': '地圖組件未載入（離線或被攔截），以下為按地點分組嘅資訊列表。',
      'map.count': '{n} 條',
      'map.selected': '目前地點：{name}（{n} 條）',
      'map.clear': '清除地點篩選',
      'map.coverage': '已定位 {located}/{total} 條 · {places} 個地點',
      'map.note': '地點按規則匹配（政務/灣區按地區碼，新聞/話題按標題摘要關鍵詞），每條只綁定一個主地點；未匹配嘅唔顯示在地圖。',
      'map.no_items': '暫時冇符合條件嘅地圖資訊',
      'map.popup_more': '睇該地全部 {n} 條'
    },
    en: {
      'nav.map': 'Map',
      'ui.site_search': 'Search all →',
      'map.title': 'News map',
      'map.sub': 'News tied to places: tap a dot to see local stories',
      'map.view_gz': 'GZ–Foshan',
      'map.view_gba': 'Greater Bay',
      'map.view_world': 'World',
      'map.fallback': 'Map component failed to load (offline or blocked); showing the place-grouped list below.',
      'map.count': '{n} items',
      'map.selected': 'Place: {name} ({n})',
      'map.clear': 'Clear place filter',
      'map.coverage': 'Located {located}/{total} items · {places} places',
      'map.note': 'Places are rule-matched (government/GBA by region code; news/topics by title/summary keywords); each item binds one primary place. Unmatched items are not shown on the map.',
      'map.no_items': 'No mapped items match',
      'map.popup_more': 'See all {n} items'
    }
  };
  Object.keys(EXTRA2_STRINGS).forEach(function (lang) {
    Object.keys(EXTRA2_STRINGS[lang]).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(STRINGS[lang], k)) STRINGS[lang][k] = EXTRA2_STRINGS[lang][k];
    });
  });


  var EXTRA3_STRINGS = {
    zh: {
      'more.music': '音乐',
      'more.music_desc': '世界电台地图直播 + 30 秒歌曲试听',
      'music.title': '音乐',
      'music.sub': '世界电台直播 + 30 秒歌曲试听（公开目录，无登录）',
      'music.tab_radio': '世界电台',
      'music.tab_song': '歌曲试听',
      'music.all': '全部',
      'music.zh': '中文电台',
      'music.yue': '粤语电台',
      'music.other': '其他',
      'music.search_station': '搜索电台 / 城市 / 标签',
      'music.random': '随机播放',
      'music.count': '共 {n} 个电台（{m} 个带坐标）',
      'music.play': '播放',
      'music.pause': '暂停',
      'music.stop': '停止',
      'music.play_error': '无法播放该音频流，可能已下线或被网络拦截',
      'music.song_placeholder': '搜索歌曲 / 歌手 / 专辑',
      'music.search_btn': '搜索',
      'music.country': '地区',
      'music.song_empty': '输入关键词，搜索 Apple 的 30 秒试听',
      'music.song_none': '没有找到歌曲',
      'music.song_error': '搜索失败，请稍后再试',
      'music.song_searching': '搜索中…',
      'music.preview': '试听 30 秒',
      'music.no_preview': '无试听',
      'music.apple': 'Apple Music',
      'music.map_fallback': '地图组件未加载（离线或被拦截），以下为电台列表。',
      'music.note': '电台为公开网络广播流，播放直接来自各电台服务器；歌曲试听为 Apple 提供的 30 秒预览。本站不存储音频。',
      'music.station_list': '电台列表',
      'music.region_tw': '台湾',
      'music.region_hk': '香港',
      'music.region_us': '美国',
      'music.region_jp': '日本',
      'music.region_gb': '英国',
      'music.region_cn': '中国'
    },
    yue: {
      'more.music': '音樂',
      'more.music_desc': '世界電台地圖直播 + 30 秒歌曲試聽',
      'music.title': '音樂',
      'music.sub': '世界電台直播 + 30 秒歌曲試聽（公開目錄，免登入）',
      'music.tab_radio': '世界電台',
      'music.tab_song': '歌曲試聽',
      'music.all': '全部',
      'music.zh': '中文電台',
      'music.yue': '粵語電台',
      'music.other': '其他',
      'music.search_station': '搜尋電台 / 城市 / 標籤',
      'music.random': '隨機播放',
      'music.count': '共 {n} 個電台（{m} 個有座標）',
      'music.play': '播放',
      'music.pause': '暫停',
      'music.stop': '停止',
      'music.play_error': '播唔到呢個音頻流，可能已下線或被網絡攔截',
      'music.song_placeholder': '搜尋歌曲 / 歌手 / 專輯',
      'music.search_btn': '搜尋',
      'music.country': '地區',
      'music.song_empty': '輸入關鍵詞，搜尋 Apple 嘅 30 秒試聽',
      'music.song_none': '搵唔到歌曲',
      'music.song_error': '搜尋失敗，請遲啲再試',
      'music.song_searching': '搜尋中…',
      'music.preview': '試聽 30 秒',
      'music.no_preview': '冇試聽',
      'music.apple': 'Apple Music',
      'music.map_fallback': '地圖組件未載入（離線或被攔截），以下為電台列表。',
      'music.note': '電台係公開網絡廣播流，播放直接嚟自各電台伺服器；歌曲試聽係 Apple 提供嘅 30 秒預覽。本站唔儲存音頻。',
      'music.station_list': '電台列表',
      'music.region_tw': '台灣',
      'music.region_hk': '香港',
      'music.region_us': '美國',
      'music.region_jp': '日本',
      'music.region_gb': '英國',
      'music.region_cn': '中國'
    },
    en: {
      'more.music': 'Music',
      'more.music_desc': 'World radio map + 30-second song previews',
      'music.title': 'Music',
      'music.sub': 'World radio map + 30-second song previews (public directories, no login)',
      'music.tab_radio': 'World radio',
      'music.tab_song': 'Song previews',
      'music.all': 'All',
      'music.zh': 'Chinese radio',
      'music.yue': 'Cantonese radio',
      'music.other': 'Other',
      'music.search_station': 'Search station / city / tag',
      'music.random': 'Shuffle',
      'music.count': '{n} stations ({m} geolocated)',
      'music.play': 'Play',
      'music.pause': 'Pause',
      'music.stop': 'Stop',
      'music.play_error': 'Cannot play this stream — it may be offline or blocked',
      'music.song_placeholder': 'Search song / artist / album',
      'music.search_btn': 'Search',
      'music.country': 'Region',
      'music.song_empty': 'Type keywords to search 30-second previews on Apple',
      'music.song_none': 'No songs found',
      'music.song_error': 'Search failed, please try again',
      'music.song_searching': 'Searching…',
      'music.preview': 'Play 30s',
      'music.no_preview': 'No preview',
      'music.apple': 'Apple Music',
      'music.map_fallback': 'Map component failed to load (offline or blocked); showing the radio list below.',
      'music.note': 'Stations are public internet radio streams played directly from station servers; song previews are 30-second clips provided by Apple. This site stores no audio.',
      'music.station_list': 'Stations',
      'music.region_tw': 'Taiwan',
      'music.region_hk': 'Hong Kong',
      'music.region_us': 'United States',
      'music.region_jp': 'Japan',
      'music.region_gb': 'United Kingdom',
      'music.region_cn': 'China'
    }
  };
  Object.keys(EXTRA3_STRINGS).forEach(function (lang) {
    Object.keys(EXTRA3_STRINGS[lang]).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(STRINGS[lang], k)) STRINGS[lang][k] = EXTRA3_STRINGS[lang][k];
    });
  });

  function hasText(s) {
    return typeof s === 'string' && s.trim() !== '';
  }

  function normalizeLang(v) {
    if (typeof v !== 'string') return 'zh';
    var s = v.trim().toLowerCase();
    if (s === 'zh' || s === 'zh-cn' || s === 'zh-hans') return 'zh';
    if (s === 'yue' || s === 'zh-hk' || s === 'zh-hant' || s === 'yue-hk') return 'yue';
    if (s === 'en' || s === 'en-us' || s === 'en-gb') return 'en';
    return 'zh';
  }

  function readStored() {
    try {
      if (window.localStorage) return window.localStorage.getItem(STORAGE_KEY);
    } catch (e) { /* 隐私模式等场景忽略 */ }
    return null;
  }

  function writeStored(lang) {
    try {
      if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, lang);
    } catch (e) { /* 忽略 */ }
  }

  function readUrlLang() {
    try {
      var search = (window.location && window.location.search) || '';
      if (!search) return null;
      var params = new URLSearchParams(search);
      var raw = params.get('lang');
      return raw ? raw : null;
    } catch (e) {
      return null;
    }
  }

  // 运行时覆盖：用户在页面上点了语言按钮后，URL 里旧的 ?lang= 不应再压过选择
  var runtimeLang = null;

  function currentLang() {
    if (runtimeLang) return runtimeLang;
    var rawUrl = readUrlLang();
    if (rawUrl) {
      var l = normalizeLang(rawUrl);
      // 仅在 URL 参数是合法语言代码时写入 localStorage
      var low = rawUrl.trim().toLowerCase();
      if (LANGS.indexOf(low) !== -1 || low === 'zh-cn' || low === 'zh-hk') {
        writeStored(l);
      }
      runtimeLang = l;
      return l;
    }
    var saved = readStored();
    if (saved) return normalizeLang(saved);
    return 'zh';
  }

  function applyHtmlLang(lang) {
    try {
      if (document && document.documentElement) {
        document.documentElement.lang = HTML_LANG[lang] || 'zh-CN';
      }
    } catch (e) { /* 忽略 */ }
  }

  function setLang(v) {
    var lang = normalizeLang(v);
    runtimeLang = lang;
    writeStored(lang);
    applyHtmlLang(lang);
    try {
      if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('gn-lang-change', { detail: lang }));
      }
    } catch (e) { /* 忽略 */ }
    return lang;
  }

  function t(key, vars) {
    var lang = currentLang();
    var dict = STRINGS[lang] || STRINGS.zh;
    var s;
    if (Object.prototype.hasOwnProperty.call(dict, key)) s = dict[key];
    else if (Object.prototype.hasOwnProperty.call(STRINGS.zh, key)) s = STRINGS.zh[key];
    else s = key;
    if (vars && typeof s === 'string') {
      s = s.replace(/\{(\w+)\}/g, function (m, name) {
        return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m;
      });
    }
    return s;
  }

  function langLabel(code) {
    var lang = normalizeLang(code);
    if (lang === 'yue') return '粵';
    if (lang === 'en') return 'EN';
    return '中文';
  }

  function pickTitle(article) {
    var a = article || {};
    var lang = currentLang();
    if (lang === 'yue') {
      if (hasText(a.yue_title)) return a.yue_title;
      if (hasText(a.zh_title)) return a.zh_title;
      return a.title || '';
    }
    if (lang === 'en') {
      if (hasText(a.title)) return a.title;
      if (hasText(a.zh_title)) return a.zh_title;
      return a.yue_title || '';
    }
    if (hasText(a.zh_title)) return a.zh_title;
    if (hasText(a.title)) return a.title;
    return a.yue_title || '';
  }

  function pickSummary(article, preview) {
    var a = article || {};
    var lang = currentLang();
    var s = '';
    if (lang === 'yue') {
      s = hasText(a.yue_summary) ? a.yue_summary : (hasText(a.zh_summary) ? a.zh_summary : (a.summary || ''));
    } else if (lang === 'en') {
      s = hasText(a.summary) ? a.summary : (hasText(a.zh_summary) ? a.zh_summary : (a.yue_summary || ''));
    } else {
      s = hasText(a.zh_summary) ? a.zh_summary : (hasText(a.summary) ? a.summary : (a.yue_summary || ''));
    }
    s = s || '';
    if (preview && s.length > preview) s = s.slice(0, preview) + '…';
    return s;
  }

  function isMissingYue(article) {
    return !article || !hasText(article.yue_title);
  }

  function timeAgo(iso) {
    if (!iso) return '--';
    var dt = new Date(iso);
    if (isNaN(dt.getTime())) return '--';
    var diff = Math.floor((Date.now() - dt.getTime()) / 1000);
    if (diff < 0) return t('time.just');
    if (diff < 60) return diff < 5 ? t('time.just') : t('time.sec', { n: diff });
    if (diff < 3600) return t('time.min', { n: Math.floor(diff / 60) });
    if (diff < 86400) return t('time.hour', { n: Math.floor(diff / 3600) });
    return t('time.day', { n: Math.floor(diff / 86400) });
  }

  function formatTime(iso) {
    if (!iso) return '--';
    var dt = new Date(iso);
    if (isNaN(dt.getTime())) return '--';
    var lang = currentLang();
    var locale = lang === 'en' ? 'en-US' : (lang === 'yue' ? 'zh-HK' : 'zh-CN');
    try {
      return dt.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      var hh = String(dt.getHours()).padStart(2, '0');
      var mm = String(dt.getMinutes()).padStart(2, '0');
      return hh + ':' + mm;
    }
  }

  function formatUpdated(iso) {
    if (!iso) return '--';
    var dt = new Date(iso);
    if (isNaN(dt.getTime())) return '--';
    return t('time.updated', { time: formatTime(iso) });
  }

  applyHtmlLang(currentLang());

  window.GN_I18N = {
    LANGS: LANGS,
    normalizeLang: normalizeLang,
    currentLang: currentLang,
    setLang: setLang,
    t: t,
    langLabel: langLabel,
    pickTitle: pickTitle,
    pickSummary: pickSummary,
    timeAgo: timeAgo,
    formatTime: formatTime,
    formatUpdated: formatUpdated,
    isMissingYue: isMissingYue,
    STRINGS: STRINGS
  };
})();
