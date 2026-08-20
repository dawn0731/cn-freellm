# cn-freellm · 国内免费大模型聚合网关

把国内可直接访问的免费大模型 API 聚合成**一个 OpenAI 兼容端点**。参考 [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) 的思路：多平台密钥池化、自动路由、429/5xx 自动冷却与故障转移、密钥加密存储、按 key 统计用量——专注国内平台，无需科学上网。

- **长期免费打底**：智谱 GLM-4.7-Flash、硅基流动 9B 以下模型、魔搭每日 2000 次、百度 ERNIE、讯飞 Lite
- **体验金可选**：阿里百炼、火山方舟、Kimi、DeepSeek、腾讯混元、Gitee AI（标注为「体验额度」，路由时降权）
- **一个端点**：`http://127.0.0.1:3210/v1`，任何 OpenAI SDK 直接接入
- **自动故障转移**：某平台限流/挂掉时自动切到下一候选，响应头 `X-Routed-Via` 显示实际服务方

> 完整的部署流程、配置说明、客户端接入与常见问题，见 **[部署与使用指南](docs/cn-freellm-guide/cn-freellm-guide.html)**（浏览器打开即读）。

## 快速开始

前置要求：已安装 [Node.js 20+](https://nodejs.org/zh-cn)（本项目是本地服务而非桌面软件，无需 .exe，界面即浏览器中的控制台）。

### Windows：双击启动

双击项目根目录的 `启动网关.bat`：

- 首次运行自动安装依赖并构建，之后直接启动
- 启动后自动打开浏览器控制台 `http://127.0.0.1:3210`
- 关闭黑色控制台窗口即停止服务
- 提示端口占用（`EADDRINUSE`）说明服务已在运行，关闭旧窗口再启动即可

可右键该文件「发送到 → 桌面快捷方式」方便日常启动。

### 命令行方式（所有平台）

```bash
npm install
npm run build && npm start   # 生产模式（默认 http://127.0.0.1:3210）

# 开发模式（文件改动自动重启）
npm run dev

npm test                     # 单元测试
```

启动日志会打印**网关密钥**（`cn-sk-...`），打开控制台 `http://127.0.0.1:3210`（本机访问自动填入），在「密钥管理」里添加平台密钥即可。

### 测试一条请求

```bash
curl http://127.0.0.1:3210/v1/chat/completions \
  -H "Authorization: Bearer <网关密钥>" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"你好"}]}'
```

## 模型命名

| 写法 | 含义 |
|---|---|
| `auto` | 均衡路由：长期免费优先，兼顾档位与近期成功率 |
| `auto:smart` | 优先旗舰/大杯模型（消耗魔搭等大模型额度更快） |
| `auto:fast` | 优先小模型，低延迟 |
| `glm-4.7-flash` | 精确模型 ID，在所有已配置该模型的平台间路由 |
| `modelscope/deepseek-ai/DeepSeek-V3` | `平台/模型ID`，锁定平台 |

`GET /v1/models` 返回全部可用模型（含 `available` 标记）。

## 平台目录（2026-08 核实）

### 长期免费

| 平台 | 免费政策 | Base URL | 申请入口 |
|---|---|---|---|
| 智谱 AI | GLM-4-Flash / GLM-4.7-Flash 完全免费 | `open.bigmodel.cn/api/paas/v4` | [控制台](https://open.bigmodel.cn/usercenter/apikeys) |
| 硅基流动 | 9B 以下模型永久免费；新用户赠 2000 万 token | `api.siliconflow.cn/v1` | [控制台](https://cloud.siliconflow.cn/account/ak) |
| 魔搭 ModelScope | 每日 2000 次免费调用（需绑阿里云+实名），含 DeepSeek-R1/V3、Qwen3-235B | `api-inference.modelscope.cn/v1` | [访问令牌](https://modelscope.cn/my/myaccesstoken) |
| 百度千帆 | ERNIE-3.5-8K / ERNIE-Speed 永久免费 | `qianfan.baidubce.com/v2` | [控制台](https://console.bce.baidu.com/qianfan/ais/console/applicationConsole/application) |
| 讯飞星火 | Spark Lite 免费不限量（QPS 2） | `spark-api-open.xf-yun.com/v1` | [控制台](https://console.xfyun.cn/services/bm4) |

### 体验额度（注册赠额/资源包）

| 平台 | 政策 | Base URL |
|---|---|---|
| 阿里云百炼 | 注册赠 1000 万 token + 每模型 100 万/3 个月 | `dashscope.aliyuncs.com/compatible-mode/v1` |
| 火山方舟 | 每模型 50 万 token；协作奖励每日 200 万 token | `ark.cn-beijing.volces.com/api/v3` |
| Kimi（月之暗面） | 新用户代金券 | `api.moonshot.cn/v1` |
| DeepSeek 官方 | 新用户赠额；按量价格极低 | `api.deepseek.com/v1` |
| 腾讯混元 | 免费资源包 | `api.hunyuan.cloud.tencent.com/v1` |
| Gitee AI | 免费额度（政策变动频繁） | `ai.gitee.com/v1` |

> 各家政策随时可能调整，以官方页面为准。目录数据全部在 `src/catalog.ts`，改完即生效（无需改数据库）。

## 工作原理

```
客户端请求 (model=auto)
   │
   ▼
解析候选：已启用密钥 × 目录中匹配的模型
   │  评分 = 档位权重 × 近期成功率 × 额度余量（长期免费 ×1.15）
   ▼
按分数依次尝试（默认最多 8 个候选）
   │  429 → 冷却 60s（或 Retry-After）
   │  401/403 → 密钥标记无效，冷却 1h
   │  5xx/超时 → 冷却 15s，切下一个
   ▼
成功 → 透传响应（流式 SSE 原样转发），记 usage，X-Routed-Via 头
全部失败 → 503 routing_exhausted，附每次尝试明细
```

- **密钥加密**：AES-256-GCM，密钥来自 `ENCRYPTION_KEY`（或自动生成于 `data/.encryption-key`），不落明文
- **魔搭日额度**：平台级每日 2000 次计数持久化在 SQLite（按北京时间重置），用完自动跳过该平台
- **用量统计**：每次尝试（含失败）都记录到 `usage_logs`，控制台「用量统计」页可看成功率/tokens/延迟/失败明细

## 配置（.env）

| 变量 | 默认 | 说明 |
|---|---|---|
| `HOST` / `PORT` | `127.0.0.1` / `3210` | 监听地址；局域网访问改 `0.0.0.0`（仅网关密钥保护，谨慎） |
| `DATA_DIR` | `data` | 数据库与加密密钥目录 |
| `ENCRYPTION_KEY` | 自动生成 | 64 位 hex；换环境务必显式设置并备份 |
| `REQUEST_TIMEOUT_MS` | `120000` | 单次上游超时 |
| `STREAM_STALL_TIMEOUT_MS` | `60000` | 流式响应最长静默时间，超时判定上游挂起 |
| `MAX_ATTEMPTS` | `8` | 单请求最多尝试候选数 |

## 安全说明

- 网关仅靠网关密钥保护，默认只监听本机回环
- 提供商密钥加密存储；数据库、WAL 与密钥文件都在 `data/`，不要提交到 git
- `/api/gateway-key` 仅限回环地址访问，并拒绝非本机 Origin 的浏览器跨域读取，防止恶意网页窃取网关密钥

## 新增一个平台

全部平台数据都在 `src/catalog.ts`，加一段即可：

```ts
{
  id: 'newplatform',
  name: '新平台',
  baseUrl: 'https://api.example.com/v1',   // OpenAI 兼容 base
  keyUrl: 'https://example.com/keys',
  free: 'always',                           // 或 'trial'
  streamUsage: true,                        // 支持 stream_options.include_usage
  models: [
    { id: 'model-a', name: '模型A', tier: 'medium', ctx: 32768, free: 'always' },
  ],
}
```

前提：平台提供 OpenAI 兼容的 `/chat/completions` 与 Bearer 认证（国内主流平台基本都满足）。

## 技术栈

Node.js 20+ · TypeScript · Express 5 · better-sqlite3 · node:test · 零前端框架单页控制台

## 免责声明

- 免费政策数据核实于 2026-08，各平台可能随时调整；模型 ID 若在上游改名会自动冷却并故障转移到其他候选
- 本项目仅做个人聚合调用，请遵守各平台服务条款，勿用于高并发商业场景

## Roadmap

- [ ] Anthropic `/v1/messages` 兼容层（Claude Code 接入）
- [ ] embeddings / images 端点
- [ ] 编程工具一键配置（仿 `freellmapi setup-*`）
- [ ] 多账号密钥池自动轮换
