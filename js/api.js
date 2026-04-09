/**
 * 律枢 LexHub - 元器 API 调用模块
 *
 * 对接腾讯元器智能体对话 API
 * 支持流式 SSE 和非流式响应
 * 内置 CORS 代理 + 降级直连
 *
 * 关键：元器流式响应格式
 * - 思考阶段：delta.reasoning_content（字符串，不展示）
 * - 回答阶段：delta.content（字符串，不是数组！）
 */

class LexHubAPI {
  constructor() {
    this.assistantId = CONFIG.ASSISTANT_ID;
    this.apiKey = CONFIG.API_KEY;
    this.userId = CONFIG.USER_ID;
    this.timeout = CONFIG.REQUEST_TIMEOUT;

    // 对话历史（每个功能页面独立维护）
    this.histories = {
      contract: [],
      rights: [],
      qa: []
    };

    // 用于去重的最后一条 assistant message id
    this._lastMsgIds = {};

    // 防刷保护：请求锁 + 频率限制
    this._sending = false;             // 全局请求锁
    this._lastSendTime = 0;            // 上次请求时间戳
    this._minInterval = 5000;          // 最小请求间隔 5 秒
    this._monthlyQuota = 1000000;      // 每月 100 万 token
    this._estimatedTokens = 0;         // 本月已用 token 估算
  }

  isConfigured() {
    return this.assistantId && this.apiKey;
  }

  /**
   * 获取实际请求 URL（CORS 代理）
   */
  _getRequestUrl() {
    const baseUrl = CONFIG.API_BASE_URL;
    if (CONFIG.USE_CORS_PROXY && CONFIG.CORS_PROXY) {
      return CONFIG.CORS_PROXY + encodeURIComponent(baseUrl);
    }
    return baseUrl;
  }

  /**
   * 发送消息到元器智能体
   */
  async sendMessage(scene, message, { onChunk, onComplete, onError, onReasoning }) {
    if (!this.isConfigured()) {
      if (onError) onError('API 未配置');
      return;
    }

    // 防刷检查 1：请求锁
    if (this._sending) {
      if (onError) onError('AI 正在思考中，请等待当前回复完成');
      return;
    }

    // 防刷检查 2：频率限制
    const now = Date.now();
    const elapsed = now - this._lastSendTime;
    if (elapsed < this._minInterval) {
      const waitSec = Math.ceil((this._minInterval - elapsed) / 1000);
      if (onError) onError(`请求过于频繁，请 ${waitSec} 秒后再试`);
      return;
    }

    // 防刷检查 3：额度估算
    if (this._estimatedTokens >= this._monthlyQuota) {
      if (onError) onError('本月 API 调用额度已用尽，请通过元器智能体直链继续体验');
      return;
    }

    this._sending = true;
    this._lastSendTime = now;

    // 记录用户消息
    this.histories[scene].push({ role: 'user', content: message });

    // 构建请求体
    const body = {
      assistant_id: this.assistantId,
      user_id: this.userId,
      stream: CONFIG.ENABLE_STREAM,
      messages: this.histories[scene].map(msg => ({
        role: msg.role,
        content: [{ type: 'text', text: msg.content }]
      }))
    };

    const requestUrl = this._getRequestUrl();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(requestUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
          'X-Source': 'openapi'
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API 请求失败 (${response.status}): ${errorText}`);
      }

      if (CONFIG.ENABLE_STREAM) {
        await this._handleStreamResponse(response, { onChunk, onComplete, onReasoning, scene });
      } else {
        const data = await response.json();
        const reply = this._extractReply(data);
        this.histories[scene].push({ role: 'assistant', content: reply });
        if (onComplete) onComplete(reply);
      }
    } catch (error) {
      console.error('[LexHub API Error]', error);
      this._sending = false;

      // CORS 代理失败 → 降级直连
      if (CONFIG.USE_CORS_PROXY && (error.message.includes('Failed to fetch') || error.name === 'TypeError')) {
        console.log('[LexHub] CORS proxy failed, trying direct...');
        CONFIG.USE_CORS_PROXY = false;
        try {
          const directResponse = await fetch(CONFIG.API_BASE_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${this.apiKey}`,
              'X-Source': 'openapi'
            },
            body: JSON.stringify(body)
          });

          if (!directResponse.ok) {
            throw new Error(`直连也失败 (${directResponse.status})`);
          }

          if (CONFIG.ENABLE_STREAM) {
            await this._handleStreamResponse(directResponse, { onChunk, onComplete, onReasoning, scene });
          } else {
            const data = await directResponse.json();
            const reply = this._extractReply(data);
            this.histories[scene].push({ role: 'assistant', content: reply });
            if (onComplete) onComplete(reply);
            this._sending = false;
          }
          return;
        } catch (directError) {
          this._sending = false;
          if (onError) onError('网络请求失败。可能原因：\n1. 浏览器跨域限制\n2. API Key 无效\n3. 智能体未发布');
          return;
        }
      }

      if (error.name === 'AbortError') {
        if (onError) onError('请求超时（120s），请稍后重试');
      } else {
        if (onError) onError(error.message || '网络请求失败');
      }
    }
  }

  /**
   * 处理流式 SSE 响应
   *
   * 元器 SSE 格式：
   * - 思考阶段：data: {"choices":[{"delta":{"reasoning_content":"...","role":"assistant"}}]}
   * - 回答阶段：data: {"choices":[{"delta":{"content":"...","role":"assistant"}}]}
   * - 结束标记：data: [DONE]
   *
   * 注意：content 是纯字符串，不是数组！
   */
  async _handleStreamResponse(response, { onChunk, onComplete, onReasoning, scene }) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = '';
    let reasoningText = '';
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // 按行分割处理 SSE
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // 最后一行可能不完整，留到下次

        for (const line of lines) {
          const trimmed = line.trim();

          // 跳过空行和结束标记
          if (!trimmed) continue;
          if (trimmed === 'data: [DONE]') continue;

          // 只处理 data: 开头的行
          if (!trimmed.startsWith('data: ')) continue;

          try {
            const json = JSON.parse(trimmed.slice(6));
            const delta = json.choices?.[0]?.delta;

            if (!delta) continue;

            // 1. 处理思考过程（reasoning_content）— 不展示给用户，但可以显示"思考中"状态
            if (delta.reasoning_content) {
              reasoningText += delta.reasoning_content;
              if (onReasoning) onReasoning(reasoningText);
            }

            // 2. 处理正式回答内容（content）— 这是给用户看的
            // ⚠️ content 是纯字符串，不是数组！
            if (delta.content) {
              const text = typeof delta.content === 'string'
                ? delta.content
                : (Array.isArray(delta.content)
                  ? delta.content.map(c => c.text || '').join('')
                  : String(delta.content));

              if (text) {
                fullText += text;
                if (onChunk) onChunk(text, fullText);
              }
            }
          } catch (e) {
            // SSE 解析错误，静默忽略
            console.warn('[LexHub] SSE parse error:', e.message);
          }
        }
      }
    } catch (readError) {
      console.error('[LexHub] Stream read error:', readError);
      this._sending = false;
    }

    // 记录助手回复
    if (fullText && scene && this.histories[scene]) {
      this.histories[scene].push({ role: 'assistant', content: fullText });
    }

    // 估算 token 消耗（中文约 1.5 token/字，含输入+输出）
    if (fullText) {
      const lastUserMsg = this.histories[scene]?.slice(-2, -1)?.[0]?.content || '';
      const estimatedChars = lastUserMsg.length + fullText.length;
      this._estimatedTokens += Math.ceil(estimatedChars * 1.5);
      console.log(`[LexHub] Token 估算：本次 ~${Math.ceil(estimatedChars * 1.5)}，累计 ~${this._estimatedTokens} / ${this._monthlyQuota}`);
    }

    if (onComplete) onComplete(fullText);
    this._sending = false;

  /**
   * 从非流式响应中提取回复文本
   *
   * 非流式格式：{"choices":[{"message":{"role":"assistant","content":"..."}}]}
   * content 是纯字符串
   */
  _extractReply(data) {
    if (data.choices && data.choices.length > 0) {
      const content = data.choices[0].message?.content;

      if (typeof content === 'string') {
        return content;
      }

      if (Array.isArray(content)) {
        return content.map(c => c.text || '').join('');
      }

      return content ? String(content) : '抱歉，未能获取到有效回复。';
    }
    return '抱歉，未能获取到有效回复。';
  }

  /**
   * 清除某个场景的对话历史
   */
  clearHistory(scene) {
    if (scene) {
      this.histories[scene] = [];
    } else {
      this.histories = { contract: [], rights: [], qa: [] };
    }
  }

  getPublicUrl() {
    return CONFIG.AGENT_PUBLIC_URL;
  }
}

// 全局实例
const api = new LexHubAPI();
