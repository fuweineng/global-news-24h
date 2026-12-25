# Signals 层契约 (v2.0.0 · 中性)

本项目是一个中立的信息源：**只整理事实、来源与时间，不给出倾向、分级、建议或行动指令**。
本文件冻结 **signals 层** 的对外契约；消费、筛选与解读由下游自行决定。schema 见
[`src/contracts/signals-2.0.0.schema.json`](src/contracts/signals-2.0.0.schema.json)
（JSON Schema draft-07，纯标准库可校验）。

- 产物：`data/signals.json`（envelope），同步 `docs/data/signals.json`。
- 生成器：`src/build_signals.py`（纯规则，无 LLM）。
- 兼容性：v2.0.0 为 **major** 变更，移除了 `actions` / `impact` / `confidence` / `audience`
  等倾向与指导类字段；下游若依赖这些字段需自行计算。
- 只增不改：signals 层是**派生视图**，不改动 `nanhai.json`/`analysis.json` 及现有页面。

## 1. Envelope

```jsonc
{
  "schema_version": "2.0.0",
  "dataset_version": "nanhai-2026-10-17-149",  // 派生自上游数据版本，非 schema 版本
  "generated_at": "2026-10-17T10:59:10+00:00",
  "as_of": "2026-10-17T10:59:10+00:00",        // 时效评估基准「now」
  "region": "佛山市南海区",
  "count": 7,                                   // == len(signals)
  "signals": [ /* Signal[] */ ],
  "warnings": []                                // 非致命抽取/校验提示
}
```

`as_of` 是**时效语义里的「现在」**。规则生成器为可复现（幂等），用上游 `nanhai.json.updated` 作为 `as_of`/`generated_at`，而非墙钟时间。

## 2. Signal 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `signal_id` | ✅ | 稳定 id：`sig_{scope}_{geo}_{slug}_{date}`，同输入同输出 |
| `schema_version` | ✅ | 恒为 `2.0.0` |
| `status` | ✅ | `draft\|active\|stale\|expired\|superseded\|rejected` |
| `title` | ✅ | 人类可读标题（引用原文） |
| `scope` | ✅ | `rent_level\|rent_change\|rent_supply\|rent_policy\|rent_demand\|industry\|macro\|risk\|sentiment\|weather\|traffic\|crypto` |
| `region` | ✅ | `{district, towns[], match_level}`；`match_level ∈ district\|town\|street\|unknown` |
| `industries` | ✅ | 固定枚举，≥1；如 `housing_rental/public_housing/social_security/safety/...` |
| `indicator` | ✅ | `{code,name,value,unit,period,dimension}`；定性信号可 `value/unit/period=null` |
| `change` | ✅ | `{abs,pct,yoy,mom,method,direction,baseline}`；`direction ∈ up\|down\|flat\|unknown`，仅描述数值变化，不含好坏判断 |
| `evidence` | ✅ **非空** | `[{doc_id,title,url,published_at,quote}]`，`quote` 为脱敏原文摘录 |
| `valid_from` / `valid_until` | ✅ | RFC3339，`valid_until > valid_from` |
| `last_confirmed_at` | ✅ | 最新证据的观测时间 |
| `generated_at` | ✅ | 本条生成时间 |
| `generator` | ✅ | `{method:rule\|llm\|hybrid, name, version, model}`；纯规则 `model=null` |
| `review` | ✅ | `{status: auto\|pending\|approved\|rejected}` |

`evidence` **必填非空**：无证据不成信号。契约不再定义 `actions` / `impact` / `confidence` /
`audience`；生成器不输出这些字段，schema 以 `additionalProperties: false` 拒绝它们。

## 3. 变化方向语义

`change.direction` 只描述**指标/事实本身**的涨跌：`up / down / flat / unknown`。
例：租金 22 元 → 24 元 = `up`。它不表达对任何主体的利弊。

## 4. 时效（validity）规则

- `valid_from` = 证据发布日期（`published_at`）；`valid_until` 按 scope 给窗口：
  - `rent_level` / `rent_policy`：`valid_from + 365d`（价格/政策年度性）。
  - `rent_supply`：`valid_from + 180d`（采购/配租窗口）。
  - `risk`：`valid_from + 90d`（灾情/会议短时效；实时预警场景应缩短到 24–72h）。
  - `crypto`：`valid_from + 180d`（政策/资讯类短窗口）。
- `status` 判定（相对 `as_of`），**stale 优先于 expired**：
  1. 证据年龄 > scope 时效窗（`rent_level/rent_policy` 365d、`rent_supply` 180d、`risk` 90d、`crypto` 180d）→ `stale`；
  2. 否则若 `as_of > valid_until` → `expired`；
  3. 否则 `active`。
- 首批数据偏旧（如 2024-02 的 22 元/㎡·月，相对 as_of 已 >12 个月）会被标 `stale`，这是**有意为之**：宁标旧，不假装新鲜。

## 5. 关键词规则

- `rent_level`：从分析结果或原文摘录抽取带单位的租金数值，作为观测值。
- `rent_supply` / `rent_policy` / `risk`：按关键词匹配原文，产出定性信号。
- `crypto`：原文命中加密/区块链/数字货币等关键词（`加密|加密货币|区块链|数字货币|数字人民币|虚拟货币|稳定币|Web3|web3|交易所|挖矿|矿业|链上|NFT|央行数字|CBDC|币圈|加密资产|数字资产|代币`）时，产出 `scope=crypto` 信号，只记录这条原文与该关键词的关联，不做利好/利空判断。无命中则产出 0 条，不硬造。

## 6. 反模式（硬约束）

1. **不假精度**：单点数值不得推 `yoy/mom` 倍数；无依据不给小数位。
2. **不把 AI 当事实**：`generator.method=llm` 的信号必须带 `evidence`，且 `review.status≠auto` 才可 `active`；规则信号引用原文而非模型转述。
3. **PII 脱敏**：公报名单里的姓名等个人信息一律脱敏（`quote` 不得含姓名），只保留可追溯的文档引用与链接。
4. **不给指导**：不输出建议、分级、行动项、受众定位或好坏判断；下游自行筛选与消费。
5. **不改上游**：signals 是只读派生层，不得回写或篡改 raw/normalized 产物。

## 7. 校验

`src/build_signals.py` 在写盘前，用标准库按本 schema 做**结构校验**（必填/类型/枚举/`minItems`/数值区间/pattern，以及 `valid_until > valid_from` 的显式检查）。不通过则报错退出、**不写**任何文件。
