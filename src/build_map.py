#!/usr/bin/env python3
"""构建资讯地图数据 docs/data/map.json
把 news / gba / gov / topics 条目按地点绑定到经纬度：
- 政务：按 region_id 映射到区中心
- 湾区：按 city 码映射到城市
- 国际新闻 / 话题：按标题+摘要中的地名关键词匹配（规则匹配，可能不完整）
每条只绑定一个主地点；无法匹配的不进地图（记录 unlocated 数量）。
"""
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data" / "map.json"

# (key, name, lat, lon, [aliases])
# 顺序：广佛/湾区在前，其后国内城市、国家/地区、常用大地名。
PLACES = [
    ("nanhai", "南海区", 23.031, 113.146, ["南海区"]),
    ("chancheng", "禅城区", 23.009, 113.122, ["禅城区"]),
    ("shunde", "顺德区", 22.805, 113.293, ["顺德区"]),
    ("gaoming", "高明区", 22.900, 112.892, ["高明区"]),
    ("sanshui", "三水区", 23.156, 112.896, ["三水区"]),
    ("guangzhou", "广州市", 23.129, 113.264, ["广州市", "广州", "Guangzhou", "Canton"]),
    ("shenzhen", "深圳市", 22.543, 114.058, ["深圳市", "深圳", "Shenzhen"]),
    ("zhuhai", "珠海市", 22.271, 113.577, ["珠海市", "珠海", "Zhuhai"]),
    ("foshan", "佛山市", 23.022, 113.122, ["佛山市", "佛山", "Foshan"]),
    ("dongguan", "东莞市", 23.021, 113.752, ["东莞市", "东莞", "Dongguan"]),
    ("zhongshan", "中山市", 22.517, 113.392, ["中山市", "中山", "Zhongshan"]),
    ("huizhou", "惠州市", 23.112, 114.416, ["惠州市", "惠州", "Huizhou"]),
    ("jiangmen", "江门市", 22.579, 113.081, ["江门市", "江门", "Jiangmen"]),
    ("zhaoqing", "肇庆市", 23.047, 112.465, ["肇庆市", "肇庆", "Zhaoqing"]),
    ("qingyuan", "清远市", 23.682, 113.056, ["清远市", "清远", "Qingyuan"]),
    ("guangdong", "广东省", 23.130, 113.260, ["广东省", "广东", "Guangdong"]),
    ("hongkong", "香港", 22.319, 114.169, ["香港", "Hong Kong"]),
    ("macau", "澳门", 22.199, 113.544, ["澳门", "Macau", "Macao"]),
    ("taiwan", "台湾", 25.033, 121.565, ["台湾", "台灣", "Taipei", "台北", "Taiwan", "台海"]),
    ("beijing", "北京", 39.904, 116.407, ["北京", "Beijing"]),
    ("shanghai", "上海", 31.230, 121.474, ["上海", "Shanghai"]),
    ("chongqing", "重庆", 29.563, 106.551, ["重庆", "重慶", "Chongqing"]),
    ("tianjin", "天津", 39.343, 117.361, ["天津", "Tianjin"]),
    ("wuhan", "武汉", 30.593, 114.305, ["武汉", "武漢", "Wuhan"]),
    ("chengdu", "成都", 30.572, 104.066, ["成都", "Chengdu"]),
    ("hangzhou", "杭州", 30.274, 120.155, ["杭州", "Hangzhou"]),
    ("nanjing", "南京", 32.060, 118.797, ["南京", "Nanjing"]),
    ("xian", "西安", 34.341, 108.940, ["西安", "Xi'an", "Xian"]),
    ("harbin", "哈尔滨", 45.803, 126.535, ["哈尔滨", "哈爾濱", "Harbin"]),
    ("sanya", "三亚", 18.253, 109.512, ["三亚", "三亞", "Sanya"]),
    ("xinjiang", "新疆", 43.793, 87.627, ["新疆", "Xinjiang"]),
    ("tibet", "西藏", 29.652, 91.172, ["西藏", "Tibet", "Xizang"]),
    ("sichuan", "四川", 30.572, 104.066, ["四川", "Sichuan"]),
    ("yunnan", "云南", 25.040, 102.712, ["云南", "雲南", "Yunnan"]),
    ("hainan", "海南", 20.044, 110.199, ["海南", "Hainan"]),
    ("fujian", "福建", 26.074, 119.296, ["福建", "Fujian"]),
    ("zhejiang", "浙江", 30.274, 120.155, ["浙江", "Zhejiang"]),
    ("jiangsu", "江苏", 32.060, 118.797, ["江苏", "江蘇", "Jiangsu"]),
    ("shandong", "山东", 36.651, 117.120, ["山东", "山東", "Shandong"]),
    ("henan", "河南", 34.746, 113.625, ["河南", "Henan"]),
    ("hubei", "湖北", 30.593, 114.305, ["湖北", "Hubei"]),
    ("hunan", "湖南", 28.228, 112.939, ["湖南", "Hunan"]),
    ("hebei", "河北", 38.043, 114.515, ["河北", "Hebei"]),
    ("shanxi", "山西", 37.857, 112.549, ["山西", "Shanxi"]),
    ("liaoning", "辽宁", 41.806, 123.432, ["辽宁", "遼寧", "Liaoning"]),
    ("jilin", "吉林", 43.817, 125.323, ["吉林", "Jilin"]),
    ("heilongjiang", "黑龙江", 45.803, 126.535, ["黑龙江", "黑龍江", "Heilongjiang"]),
    ("gansu", "甘肃", 36.061, 103.834, ["甘肃", "甘肅", "Gansu"]),
    ("guizhou", "贵州", 26.647, 106.630, ["贵州", "貴州", "Guizhou"]),
    ("guangxi", "广西", 22.817, 108.366, ["广西", "廣西", "Guangxi"]),
    ("jiangxi", "江西", 28.682, 115.858, ["江西", "Jiangxi"]),
    ("anhui", "安徽", 31.820, 117.227, ["安徽", "Anhui"]),
    ("us", "美国", 39.828, -98.579, ["美国", "美國", "United States", "U.S.", "USA", "America", "American", "美军", "五角大楼", "白宫"]),
    ("canada", "加拿大", 45.421, -75.697, ["加拿大", "Canada", "Canadian"]),
    ("mexico", "墨西哥", 19.433, -99.133, ["墨西哥", "Mexico", "Mexican"]),
    ("brazil", "巴西", -15.794, -47.882, ["巴西", "Brazil", "Brazilian"]),
    ("argentina", "阿根廷", -34.604, -58.382, ["阿根廷", "Argentina"]),
    ("chile", "智利", -33.449, -70.669, ["智利", "Chile"]),
    ("colombia", "哥伦比亚", 4.711, -74.072, ["哥伦比亚", "Colombia"]),
    ("venezuela", "委内瑞拉", 10.481, -66.904, ["委内瑞拉", "Venezuela"]),
    ("peru", "秘鲁", -12.046, -77.043, ["秘鲁", "Peru"]),
    ("cuba", "古巴", 23.113, -82.366, ["古巴", "Cuba"]),
    ("uk", "英国", 51.507, -0.128, ["英国", "英國", "UK", "Britain", "United Kingdom", "London", "伦敦", "倫敦", "British"]),
    ("france", "法国", 48.857, 2.352, ["法国", "法國", "France", "Paris", "巴黎", "French"]),
    ("germany", "德国", 52.520, 13.405, ["德国", "德國", "Germany", "Berlin", "柏林", "German"]),
    ("italy", "意大利", 41.903, 12.496, ["意大利", "Italy", "Rome", "罗马", "羅馬", "Italian"]),
    ("spain", "西班牙", 40.417, -3.703, ["西班牙", "Spain", "Madrid", "马德里", "馬德里", "Spanish"]),
    ("portugal", "葡萄牙", 38.722, -9.139, ["葡萄牙", "Portugal", "Lisbon"]),
    ("netherlands", "荷兰", 52.370, 4.895, ["荷兰", "荷蘭", "Netherlands", "Dutch", "Amsterdam", "阿姆斯特丹"]),
    ("belgium", "比利时", 50.850, 4.352, ["比利时", "比利時", "Belgium", "Brussels", "布鲁塞尔"]),
    ("switzerland", "瑞士", 46.948, 7.447, ["瑞士", "Switzerland", "Swiss", "Geneva", "日内瓦", "Zurich", "苏黎世"]),
    ("austria", "奥地利", 48.208, 16.373, ["奥地利", "奧地利", "Austria", "Vienna", "维也纳"]),
    ("sweden", "瑞典", 59.329, 18.069, ["瑞典", "Sweden", "Stockholm", "斯德哥尔摩"]),
    ("norway", "挪威", 59.914, 10.752, ["挪威", "Norway", "Oslo"]),
    ("denmark", "丹麦", 55.676, 12.568, ["丹麦", "丹麥", "Denmark", "Copenhagen", "哥本哈根"]),
    ("finland", "芬兰", 60.170, 24.938, ["芬兰", "芬蘭", "Finland", "Helsinki"]),
    ("iceland", "冰岛", 64.147, -21.943, ["冰岛", "冰島", "Iceland"]),
    ("ireland", "爱尔兰", 53.350, -6.260, ["爱尔兰", "愛爾蘭", "Ireland", "Irish", "Dublin"]),
    ("poland", "波兰", 52.230, 21.012, ["波兰", "波蘭", "Poland", "Warsaw"]),
    ("czech", "捷克", 50.076, 14.438, ["捷克", "Czech", "Prague"]),
    ("greece", "希腊", 37.984, 23.728, ["希腊", "希臘", "Greece", "Athens", "雅典"]),
    ("hungary", "匈牙利", 47.498, 19.040, ["匈牙利", "Hungary", "Budapest"]),
    ("romania", "罗马尼亚", 44.426, 26.103, ["罗马尼亚", "Romania", "Bucharest"]),
    ("ukraine", "乌克兰", 50.450, 30.523, ["乌克兰", "烏克蘭", "Ukraine", "Ukrainian", "Kyiv", "基辅", "基輔"]),
    ("russia", "俄罗斯", 55.756, 37.617, ["俄罗斯", "俄羅斯", "Russia", "Russian", "Moscow", "莫斯科"]),
    ("belarus", "白俄罗斯", 53.900, 27.566, ["白俄罗斯", "Belarus", "Minsk"]),
    ("turkey", "土耳其", 39.933, 32.860, ["土耳其", "Turkey", "Türkiye", "Ankara", "Istanbul", "伊斯坦布尔"]),
    ("israel", "以色列", 31.768, 35.214, ["以色列", "Israel", "Israeli", "Jerusalem", "耶路撒冷", "Tel Aviv", "特拉维夫"]),
    ("palestine", "巴勒斯坦", 31.903, 35.204, ["巴勒斯坦", "Palestine", "Palestinian", "Gaza", "加沙", "West Bank", "约旦河西岸"]),
    ("iran", "伊朗", 35.696, 51.423, ["伊朗", "Iran", "Iranian", "Tehran", "德黑兰", "德黑蘭"]),
    ("iraq", "伊拉克", 33.315, 44.366, ["伊拉克", "Iraq", "Iraqi", "Baghdad", "巴格达"]),
    ("syria", "叙利亚", 33.513, 36.292, ["叙利亚", "敘利亞", "Syria", "Syrian", "Damascus", "大马士革"]),
    ("lebanon", "黎巴嫩", 33.888, 35.495, ["黎巴嫩", "Lebanon", "Beirut", "贝鲁特"]),
    ("jordan", "约旦", 31.953, 35.910, ["约旦", "约旦", "Jordanian", "Amman"]),
    ("saudi", "沙特阿拉伯", 24.713, 46.675, ["沙特阿拉伯", "沙特", "Saudi", "Riyadh", "利雅得"]),
    ("uae", "阿联酋", 24.453, 54.377, ["阿联酋", "阿聯酋", "UAE", "Emirates", "Dubai", "迪拜", "阿布扎比"]),
    ("hormuz", "霍尔木兹海峡", 26.566, 56.250, ["霍尔木兹", "Hormuz"]),
    ("qatar", "卡塔尔", 25.285, 51.531, ["卡塔尔", "卡塔爾", "Qatar", "Doha"]),
    ("kuwait", "科威特", 29.376, 47.978, ["科威特", "Kuwait"]),
    ("bahrain", "巴林", 26.228, 50.586, ["巴林", "Bahrain"]),
    ("oman", "阿曼", 23.588, 58.382, ["阿曼", "Oman"]),
    ("yemen", "也门", 15.369, 44.191, ["也门", "也門", "Yemen", "Houthi", "胡塞"]),
    ("egypt", "埃及", 30.044, 31.236, ["埃及", "Egypt", "Cairo", "开罗"]),
    ("libya", "利比亚", 32.887, 13.191, ["利比亚", "利比亞", "Libya"]),
    ("sudan", "苏丹", 15.500, 32.560, ["苏丹", "蘇丹", "Sudan"]),
    ("ethiopia", "埃塞俄比亚", 9.030, 38.740, ["埃塞俄比亚", "Ethiopia"]),
    ("nigeria", "尼日利亚", 9.076, 7.491, ["尼日利亚", "Nigeria", "Nigerian"]),
    ("kenya", "肯尼亚", -1.286, 36.817, ["肯尼亚", "Kenya", "Nairobi", "内罗毕"]),
    ("southafrica", "南非", -25.746, 28.188, ["南非", "South Africa", "Johannesburg", "Cape Town"]),
    ("congo", "刚果（金）", -4.441, 15.266, ["刚果", "Congo", "DRC", "Kinshasa"]),
    ("gabon", "加蓬", 0.416, 9.467, ["加蓬", "Gabon"]),
    ("madagascar", "马达加斯加", -18.879, 47.508, ["马达加斯加", "Madagascar"]),
    ("india", "印度", 28.614, 77.209, ["印度", "India", "Indian", "New Delhi", "新德里", "Mumbai", "孟买"]),
    ("pakistan", "巴基斯坦", 33.684, 73.048, ["巴基斯坦", "Pakistan", "Pakistani", "Islamabad", "Karachi"]),
    ("afghanistan", "阿富汗", 34.529, 69.172, ["阿富汗", "Afghanistan", "Afghan", "Kabul", "喀布尔"]),
    ("bangladesh", "孟加拉国", 23.811, 90.413, ["孟加拉", "孟加拉国", "Bangladesh", "Dhaka"]),
    ("nepal", "尼泊尔", 27.717, 85.324, ["尼泊尔", "尼泊爾", "Nepal", "Kathmandu"]),
    ("srilanka", "斯里兰卡", 6.927, 79.861, ["斯里兰卡", "Sri Lanka", "Colombo"]),
    ("maldives", "马尔代夫", 4.175, 73.509, ["马尔代夫", "Maldives"]),
    ("kazakhstan", "哈萨克斯坦", 51.169, 71.449, ["哈萨克斯坦", "哈薩克", "Kazakhstan", "Astana", "Almaty"]),
    ("uzbekistan", "乌兹别克斯坦", 41.299, 69.240, ["乌兹别克斯坦", "Uzbekistan", "Tashkent"]),
    ("mongolia", "蒙古", 47.886, 106.906, ["蒙古", "Mongolia", "Ulaanbaatar"]),
    ("japan", "日本", 35.676, 139.650, ["日本", "Japan", "Japanese", "Tokyo", "东京", "東京", "Osaka", "大阪", "Okinawa", "冲绳"]),
    ("southkorea", "韩国", 37.567, 126.978, ["韩国", "南韩", "韓國", "South Korea", "Korea", "S. Korea", "Korean", "Seoul", "首尔", "首爾", "Busan", "釜山"]),
    ("northkorea", "朝鲜", 39.039, 125.762, ["朝鲜", "北韩", "朝鮮", "North Korea", "Pyongyang", "平壤"]),
    ("china", "中国", 39.904, 116.407, ["中国", "中國", "China", "Chinese", "PRC"]),
    ("singapore", "新加坡", 1.352, 103.820, ["新加坡", "Singapore"]),
    ("malaysia", "马来西亚", 3.139, 101.687, ["马来西亚", "馬來西亞", "Malaysia", "Kuala Lumpur", "吉隆坡"]),
    ("thailand", "泰国", 13.756, 100.502, ["泰国", "泰國", "Thailand", "Bangkok", "曼谷"]),
    ("vietnam", "越南", 21.028, 105.854, ["越南", "Vietnam", "Hanoi", "河内", "胡志明"]),
    ("indonesia", "印度尼西亚", -6.208, 106.846, ["印尼", "印度尼西亚", "Indonesia", "Jakarta", "雅加达"]),
    ("philippines", "菲律宾", 14.599, 120.984, ["菲律宾", "菲律賓", "Philippines", "Manila", "马尼拉"]),
    ("myanmar", "缅甸", 16.866, 96.195, ["缅甸", "緬甸", "Myanmar", "Burma", "Yangon"]),
    ("cambodia", "柬埔寨", 11.556, 104.928, ["柬埔寨", "Cambodia", "Phnom Penh"]),
    ("laos", "老挝", 17.975, 102.633, ["老挝", "老撾", "Laos", "Vientiane"]),
    ("brunei", "文莱", 4.903, 114.940, ["文莱", "汶萊", "Brunei"]),
    ("australia", "澳大利亚", -33.869, 151.209, ["澳大利亚", "澳洲", "Australia", "Australian", "Sydney", "悉尼", "Melbourne", "墨尔本", "Canberra"]),
    ("newzealand", "新西兰", -41.286, 174.776, ["新西兰", "紐西蘭", "New Zealand", "Auckland", "Wellington"]),
    ("antarctica", "南极洲", -75.000, 0.000, ["南极", "南極", "Antarctica", "Antarctic"]),
    ("arctic", "北极", 78.000, 15.000, ["北极", "北極", "Arctic"]),
    ("pacific", "太平洋", 0.000, -160.000, ["太平洋", "Pacific"]),
    ("atlantic", "大西洋", 25.000, -40.000, ["大西洋", "Atlantic"]),
    ("middleeast", "中东", 29.000, 45.000, ["中东", "中東", "Middle East"]),
    ("europe", "欧洲", 50.000, 10.000, ["欧洲", "歐洲", "Europe", "European"]),
    ("africa", "非洲", 1.000, 20.000, ["非洲", "Africa", "African"]),
    ("asia", "亚洲", 34.000, 100.000, ["亚洲", "亞洲", "Asia", "Asian"]),
    ("latinamerica", "拉丁美洲", -15.000, -60.000, ["拉丁美洲", "拉美", "Latin America"]),
    ("southeastasia", "东南亚", 10.000, 105.000, ["东南亚", "東南亞", "Southeast Asia"]),
    ("newyork", "纽约", 40.713, -74.006, ["纽约", "紐約", "New York"]),
    ("losangeles", "洛杉矶", 34.052, -118.244, ["洛杉矶", "洛杉磯", "Los Angeles"]),
    ("washington", "华盛顿", 38.907, -77.037, ["华盛顿", "華盛頓", "Washington"]),
    ("sanfrancisco", "旧金山", 37.775, -122.419, ["旧金山", "舊金山", "San Francisco", "Silicon Valley", "硅谷", "矽谷"]),
    ("california", "加利福尼亚", 36.778, -119.418, ["加州", "加利福尼亚", "California"]),
    ("texas", "得克萨斯", 31.000, -99.000, ["得州", "得克萨斯", "Texas"]),
    ("florida", "佛罗里达", 27.665, -81.516, ["佛罗里达", "佛州", "Florida"]),
    ("chicago", "芝加哥", 41.878, -87.630, ["芝加哥", "Chicago"]),
    ("boston", "波士顿", 42.360, -71.059, ["波士顿", "Boston"]),
    ("seattle", "西雅图", 47.606, -122.332, ["西雅图", "Seattle"]),
]

PLACE_BY_KEY = {p[0]: p for p in PLACES}
NAME_TO_KEY = {}
for k, name, lat, lon, aliases in PLACES:
    NAME_TO_KEY[name] = k

# 湾区城市码
CITY_CODE = {"gz": "guangzhou", "zh": "zhuhai", "zs": "zhongshan", "gd": "guangdong"}
# 政务地区
REGION_KEY = {
    "nanhai": "nanhai", "chancheng": "chancheng", "shunde": "shunde",
    "gaoming": "gaoming", "sanshui": "sanshui", "guangzhou": "guangzhou",
}

# 预编译别名规则
_RULES = []
for k, name, lat, lon, aliases in PLACES:
    for al in aliases:
        if al == "Jordan":  # 人名歧义，跳过英文 Jordan
            continue
        if re.search(r"[\u4e00-\u9fff]", al):
            _RULES.append((k, al, None, len(al) * 2))
        else:
            pat = re.compile(r"(?<![A-Za-z])" + re.escape(al) + r"(?![A-Za-z])", re.IGNORECASE)
            _RULES.append((k, al, pat, len(al)))
# 大写 "US" 单独处理（小写 us 是常见英文单词，不能忽略大小写匹配）
_RULES.append(("us", "US", re.compile(r"(?<![A-Za-z])US(?![A-Za-z])"), 2))


def match_place(text):
    """返回匹配到的最佳地点 key（最长/最具体别名优先），无匹配返回 None。"""
    if not text:
        return None
    best_key, best_score = None, 0
    for k, al, pat, score in _RULES:
        if pat is None:
            if al in text and score > best_score:
                best_key, best_score = k, score
        else:
            if score > best_score and pat.search(text):
                best_key, best_score = k, score
    return best_key


def load(rel, default=None):
    try:
        return json.loads((ROOT / rel).read_text(encoding="utf-8"))
    except Exception:
        return default


def clip(s, n):
    s = " ".join(str(s or "").split())
    return s[:n]


def main():
    places = {k: [] for k in PLACE_BY_KEY}
    total = 0
    located = 0

    # 1. news
    news = load("data/news.json", {}) or {}
    for a in news.get("articles", []):
        total += 1
        text = " ".join(str(a.get(f) or "") for f in ("title", "zh_title", "yue_title", "summary", "zh_summary", "yue_summary"))
        k = match_place(text)
        if not k:
            continue
        located += 1
        places[k].append({
            "id": str(a.get("id", "")), "k": "news",
            "t": a.get("zh_title") or a.get("title") or "",
            "ty": a.get("yue_title") or "",
            "te": a.get("title") or "",
            "s": a.get("source") or "",
            "d": str(a.get("published") or a.get("time") or "")[:16].replace("T", " "),
            "u": a.get("link") or a.get("url") or "",
        })

    # 2. gba
    # 注意：zhtb 频道会转载羊城晚报/央视/新华社等非珠海稿件，不能只按频道 city 码归到珠海。
    # 顺序：先按标题摘要地名匹配（最具体）→ 再按媒体来源所在城市 → 仍无法判断则不定位。
    gba = load("data/gba_news.json", {}) or {}
    for a in gba.get("articles", []):
        total += 1
        src = str(a.get("source") or "")
        sid = str(a.get("source_id") or "").lower()
        text = " ".join(str(a.get(f) or "") for f in ("title", "zh_title", "summary", "zh_summary"))
        k = match_place(text)
        if not k:
            if ("珠海" in src) or ("观海融媒" in src) or ("特区报" in src):
                k = "zhuhai"
            elif "中山" in src or sid == "zsnews":
                k = "zhongshan"
            elif ("广州" in src) or ("羊城晚报" in src) or ("南方" in src) or ("信息时报" in src) or ("新快报" in src) or (sid.startswith("dayoo_gz")):
                k = "guangzhou"
            elif ("广东" in src) or sid == "dayoo_gd":
                k = "guangdong"
        if not k:
            continue
        located += 1
        places[k].append({
            "id": str(a.get("id", "")), "k": "gba",
            "t": a.get("zh_title") or a.get("title") or "",
            "ty": a.get("yue_title") or "",
            "te": a.get("title") or "",
            "s": a.get("source") or "",
            "d": str(a.get("published") or a.get("published_at") or "")[:16].replace("T", " "),
            "u": a.get("url") or "",
        })

    # 3. gov
    gov = load("data/gov.json", {}) or {}
    for a in gov.get("articles", []):
        total += 1
        k = REGION_KEY.get(str(a.get("region_id") or "").lower())
        if not k:
            k = match_place(str(a.get("region_name") or "") + " " + str(a.get("title") or ""))
        if not k:
            continue
        located += 1
        places[k].append({
            "id": str(a.get("id", "")), "k": "gov",
            "t": a.get("title") or "",
            "ty": "", "te": "",
            "s": a.get("source") or a.get("region_name") or "",
            "d": str(a.get("published") or "")[:10],
            "u": a.get("link") or "",
        })

    # 4. topics
    topics = load("data/topics.json", {}) or {}
    for tp in topics.get("topics", []):
        total += 1
        text = " ".join(str(tp.get(f) or "") for f in ("title", "zh_title", "yue_title"))
        k = match_place(text)
        if not k:
            for art in tp.get("articles") or []:
                k = match_place(" ".join(str(art.get(f) or "") for f in ("title", "zh_title", "yue_title", "summary", "zh_summary")))
                if k:
                    break
        if not k:
            continue
        located += 1
        places[k].append({
            "id": str(tp.get("id", "")), "k": "topic",
            "t": tp.get("zh_title") or tp.get("title") or "",
            "ty": tp.get("yue_title") or "",
            "te": tp.get("title") or "",
            "s": f"{tp.get('source_count', 0)} 源 / {tp.get('article_count', 0)} 篇",
            "d": str(tp.get("last_seen") or "")[:16].replace("T", " "),
            "u": f"/topic/{tp.get('id', '')}",
        })

    out_places = []
    for k, name, lat, lon, _aliases in PLACES:
        items = places[k]
        if not items:
            continue
        items.sort(key=lambda x: x["d"], reverse=True)
        kinds = {}
        for it in items:
            kinds[it["k"]] = kinds.get(it["k"], 0) + 1
        out_places.append({
            "id": k, "name": name, "lat": lat, "lon": lon,
            "count": len(items), "kinds": kinds, "items": items,
        })
    out_places.sort(key=lambda p: (-p["count"], p["name"]))

    data = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_items": total,
        "located_items": located,
        "unlocated_items": total - located,
        "note": "地点由规则匹配（政务/湾区按地区码，新闻/话题按标题摘要地名），每条只绑定一个主地点；可能不完整。",
        "places": out_places,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"map: total={total} located={located} places={len(out_places)} -> {OUT.stat().st_size//1024} KB")
    top = ", ".join(f"{p['name']}:{p['count']}" for p in out_places[:12])
    print("top:", top)


if __name__ == "__main__":
    main()
