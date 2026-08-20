// 平台与模型目录（2026-08 核实的免费政策；各家政策会变动，改动本文件即可生效）
// free: 'always' = 长期免费；'trial' = 注册赠额/体验金

export type Tier = 'frontier' | 'large' | 'medium' | 'small'
export type FreeKind = 'always' | 'trial'

export interface ModelDef {
  id: string
  name: string
  tier: Tier
  ctx: number
  free: FreeKind
  rpm?: number
  note?: string
}

export interface PlatformDef {
  id: string
  name: string
  baseUrl: string
  keyUrl: string
  free: FreeKind
  keyHint?: string
  dailyBudget?: number
  streamUsage?: boolean
  models: ModelDef[]
}

export const TIER_WEIGHT: Record<Tier, number> = { frontier: 1.0, large: 0.75, medium: 0.5, small: 0.3 }
export const TIER_LABEL: Record<Tier, string> = { frontier: '旗舰', large: '大杯', medium: '中杯', small: '小杯' }

export const PLATFORMS: PlatformDef[] = [
  {
    id: 'zhipu',
    name: '智谱 AI',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    free: 'always',
    keyHint: '开放平台控制台 → API Keys，注册即得',
    streamUsage: true,
    models: [
      { id: 'glm-4.7-flash', name: 'GLM-4.7-Flash', tier: 'large', ctx: 200_000, free: 'always', note: '完全免费，编程强，长上下文' },
      { id: 'glm-4-flash', name: 'GLM-4-Flash', tier: 'medium', ctx: 128_000, free: 'always', note: '完全免费，30 并发' },
    ],
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    free: 'always',
    keyHint: '9B 以下模型永久免费；新用户另赠 2000 万 token',
    streamUsage: true,
    models: [
      { id: 'Qwen/Qwen2.5-Coder-7B-Instruct', name: 'Qwen2.5 Coder 7B', tier: 'medium', ctx: 32_768, free: 'always', note: '代码' },
      { id: 'Qwen/Qwen2.5-7B-Instruct', name: 'Qwen2.5 7B', tier: 'medium', ctx: 32_768, free: 'always', note: '中文均衡' },
      { id: 'THUDM/glm-4-9b-chat', name: 'GLM-4 9B', tier: 'medium', ctx: 32_768, free: 'always' },
      { id: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B', name: 'DeepSeek R1 蒸馏 7B', tier: 'medium', ctx: 32_768, free: 'always', note: '推理' },
      { id: 'deepseek-ai/DeepSeek-R1-Distill-Llama-8B', name: 'DeepSeek R1 蒸馏 Llama 8B', tier: 'medium', ctx: 32_768, free: 'always', note: '推理' },
      { id: '01-ai/Yi-1.5-9B-Chat-16K', name: 'Yi-1.5 9B', tier: 'small', ctx: 16_384, free: 'always' },
      { id: 'meta-llama/Meta-Llama-3.1-8B-Instruct', name: 'Llama-3.1 8B', tier: 'small', ctx: 131_072, free: 'always' },
      { id: 'google/gemma-2-9b-it', name: 'Gemma-2 9B', tier: 'small', ctx: 8_192, free: 'always' },
    ],
  },
  {
    id: 'modelscope',
    name: '魔搭 ModelScope',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    keyUrl: 'https://modelscope.cn/my/myaccesstoken',
    free: 'always',
    keyHint: '需绑定阿里云账号并实名；每个账号每日 2000 次免费调用（全平台共享额度）',
    dailyBudget: 2000,
    streamUsage: true,
    models: [
      { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek R1', tier: 'frontier', ctx: 65_536, free: 'always', note: '推理旗舰' },
      { id: 'deepseek-ai/DeepSeek-V3', name: 'DeepSeek V3', tier: 'frontier', ctx: 65_536, free: 'always' },
      { id: 'Qwen/Qwen3-235B-A22B-Instruct-2507', name: 'Qwen3 235B', tier: 'frontier', ctx: 32_768, free: 'always' },
      { id: 'Qwen/Qwen2.5-72B-Instruct', name: 'Qwen2.5 72B', tier: 'large', ctx: 32_768, free: 'always' },
      { id: 'ZhipuAI/GLM-4.5', name: 'GLM-4.5', tier: 'large', ctx: 131_072, free: 'always' },
    ],
  },
  {
    id: 'qianfan',
    name: '百度千帆',
    baseUrl: 'https://qianfan.baidubce.com/v2',
    keyUrl: 'https://console.bce.baidu.com/qianfan/ais/console/applicationConsole/application',
    free: 'always',
    keyHint: '千帆控制台创建应用后获取 API Key',
    models: [
      { id: 'ernie-3.5-8k', name: '文心 ERNIE 3.5', tier: 'medium', ctx: 8_192, free: 'always', note: '永久免费' },
      { id: 'ernie-speed-128k', name: '文心 Speed 128K', tier: 'small', ctx: 128_000, free: 'always', note: '永久免费' },
    ],
  },
  {
    id: 'iflytek',
    name: '讯飞星火',
    baseUrl: 'https://spark-api-open.xf-yun.com/v1',
    keyUrl: 'https://console.xfyun.cn/services/bm4',
    free: 'always',
    keyHint: '星火控制台 → 认知大模型，取 APIPassword；Lite 免费',
    models: [
      { id: 'lite', name: '讯飞星火 Lite', tier: 'small', ctx: 8_192, free: 'always', rpm: 120, note: '免费不限量，QPS 2' },
    ],
  },
  {
    id: 'hunyuan',
    name: '腾讯混元',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    keyUrl: 'https://console.cloud.tencent.com/hunyuan/api-key',
    free: 'trial',
    keyHint: '腾讯云控制台生成 API Key；含免费资源包额度',
    streamUsage: true,
    models: [
      { id: 'hunyuan-lite', name: '混元 Lite', tier: 'small', ctx: 32_768, free: 'trial', note: '有免费资源包' },
    ],
  },
  {
    id: 'dashscope',
    name: '阿里云百炼',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://bailian.console.aliyun.com/',
    free: 'trial',
    keyHint: '注册赠 1000 万 token（永久）+ 每模型 100 万 token/3 个月',
    streamUsage: true,
    models: [
      { id: 'qwen-max', name: '通义千问 Max', tier: 'frontier', ctx: 32_768, free: 'trial' },
      { id: 'qwen-plus', name: '通义千问 Plus', tier: 'large', ctx: 131_072, free: 'trial' },
      { id: 'qwen-turbo', name: '通义千问 Turbo', tier: 'medium', ctx: 128_000, free: 'trial' },
      { id: 'deepseek-v3', name: 'DeepSeek V3（百炼）', tier: 'frontier', ctx: 65_536, free: 'trial' },
    ],
  },
  {
    id: 'volcengine',
    name: '火山方舟（豆包）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    keyUrl: 'https://console.volcengine.com/ark',
    free: 'trial',
    keyHint: '新用户每模型 50 万 token；协作奖励计划每日 200 万 token',
    streamUsage: true,
    models: [
      { id: 'doubao-seed-1.6', name: '豆包 Seed 1.6', tier: 'frontier', ctx: 256_000, free: 'trial' },
      { id: 'doubao-seed-1.6-flash', name: '豆包 Seed 1.6 Flash', tier: 'large', ctx: 256_000, free: 'trial' },
      { id: 'deepseek-v3.1', name: 'DeepSeek V3.1（方舟）', tier: 'frontier', ctx: 65_536, free: 'trial' },
    ],
  },
  {
    id: 'moonshot',
    name: '月之暗面 Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    free: 'trial',
    keyHint: '新用户赠代金券额度',
    streamUsage: true,
    models: [
      { id: 'kimi-k2.5', name: 'Kimi K2.5', tier: 'frontier', ctx: 256_000, free: 'trial', note: '长上下文' },
      { id: 'kimi-latest', name: 'Kimi Latest', tier: 'frontier', ctx: 256_000, free: 'trial' },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    free: 'trial',
    keyHint: '按量计费价格极低，新用户有赠额',
    streamUsage: true,
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat (V3)', tier: 'frontier', ctx: 65_536, free: 'trial' },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner (R1)', tier: 'frontier', ctx: 65_536, free: 'trial' },
    ],
  },
  {
    id: 'gitee',
    name: 'Gitee AI',
    baseUrl: 'https://ai.gitee.com/v1',
    keyUrl: 'https://ai.gitee.com/dashboard/settings/tokens',
    free: 'trial',
    keyHint: '免费额度政策变动较频繁，以官网为准',
    streamUsage: true,
    models: [
      { id: 'Qwen2.5-72B-Instruct', name: 'Qwen2.5 72B', tier: 'large', ctx: 32_768, free: 'trial' },
      { id: 'Qwen2.5-7B-Instruct', name: 'Qwen2.5 7B', tier: 'medium', ctx: 32_768, free: 'trial' },
    ],
  },
]

export function findPlatform(id: string): PlatformDef | undefined {
  return PLATFORMS.find(p => p.id === id)
}

export function modelId(platform: string, model: string): string {
  return `${platform}/${model}`
}

export interface CatalogEntry {
  platform: PlatformDef
  model: ModelDef
}

export function allEntries(): CatalogEntry[] {
  return PLATFORMS.flatMap(platform => platform.models.map(model => ({ platform, model })))
}
