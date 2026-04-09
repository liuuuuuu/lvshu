/**
 * 律枢 LexHub - API 配置
 */

const CONFIG = {
  // 腾讯元器智能体 API
  API_BASE_URL: 'https://open.hunyuan.tencent.com/openapi/v1/agent/chat/completions',
  ASSISTANT_ID: '2039315012450780224',
  API_KEY: 'WpQ10piNJsgCaw1TRHCm1ZX8677bKQ7L',

  // CORS 代理（浏览器直接请求会被跨域拦截，需要代理）
  CORS_PROXY: 'https://corsproxy.io/?',

  // 是否使用 CORS 代理
  USE_CORS_PROXY: true,

  // 元器智能体公开链接（备用，用于 iframe 嵌入）
  AGENT_PUBLIC_URL: 'https://yuanqi.tencent.com/webim/#/chat/OSYgmK?appid=2039315012450780224&experience=true',

  // 功能配置
  ENABLE_STREAM: true,
  REQUEST_TIMEOUT: 120000,

  // 用户标识
  USER_ID: 'lexhub_web_' + Math.random().toString(36).substring(2, 10),
};
