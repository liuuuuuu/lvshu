/**
 * 律枢 LexHub - SPA 应用主逻辑
 *
 * 视图切换、事件绑定、交互处理
 * 适配 v3 设计系统（顶部导航 + 移动端底部导航）
 */

const App = {
  currentView: 'home',
  _currentStreamScene: null,
  initialized: { home: false, contract: false, rights: false, qa: false },

  init() {
    // 导航事件 — 顶部 + 移动端底部
    document.querySelectorAll('[data-view]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        this.switchView(el.dataset.view);
      });
    });

    // 初始化各视图
    this.initHome();
    this.initContract();
    this.initRights();
    this.initQA();

    // 从 URL hash 恢复
    const hash = window.location.hash.replace('#', '');
    if (['home', 'contract', 'rights', 'qa'].includes(hash)) {
      this.switchView(hash);
    }
  },

  switchView(viewName) {
    this.currentView = viewName;

    // 切换视图容器
    document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');

    // 更新顶部导航
    document.querySelectorAll('.topbar-nav .nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.view === viewName);
    });

    // 更新移动端导航
    document.querySelectorAll('.mobile-nav .mob-nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.view === viewName);
    });

    window.location.hash = viewName;
    window.scrollTo(0, 0);
  },

  // ==========================================
  // 首页
  // ==========================================

  initHome() {
    if (this.initialized.home) return;
    this.initialized.home = true;

    // 功能卡片入口
    document.querySelectorAll('.feature-entry').forEach(el => {
      el.addEventListener('click', () => this.switchView(el.dataset.target));
    });

    // Hero 按钮入口
    document.querySelectorAll('.hero-actions [data-view]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        this.switchView(el.dataset.view);
      });
    });
  },

  // ==========================================
  // 合同审查
  // ==========================================

  initContract() {
    if (this.initialized.contract) return;
    this.initialized.contract = true;

    const scanBtn = document.getElementById('contract-scan-btn');
    const input = document.getElementById('contract-input');
    const resultArea = document.getElementById('contract-result');
    const clearBtn = document.getElementById('contract-clear-btn');

    if (scanBtn) {
      scanBtn.addEventListener('click', () => {
        const text = input?.value?.trim();
        if (!text) { this._showToast('请先粘贴合同文本'); return; }
        this._scanContract(text, resultArea);
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (input) input.value = '';
        if (resultArea) resultArea.innerHTML = this._getEmptyContract();
        api.clearHistory('contract');
      });
    }
  },

  async _scanContract(text, resultArea) {
    if (!resultArea) return;

    const message = `请帮我审查以下合同条款，识别其中的法律风险：\n\n${text}`;
    resultArea.innerHTML = this._getLoadingHTML();

    let fullText = '';
    let isReasoning = true;
    this._currentStreamScene = 'contract';

    await api.sendMessage('contract', message, {
      onReasoning: (reasoning) => {
        // 思考阶段 — 显示"AI 正在思考"
        if (isReasoning) {
          resultArea.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;padding:20px 0;">
              <div class="loading-dots"><span></span><span></span><span></span></div>
              <span style="font-size:0.85rem;color:var(--text-dim);">AI 正在分析合同条款...</span>
            </div>
          `;
        }
      },
      onChunk: (chunk, accumulated) => {
        isReasoning = false;
        fullText = accumulated;
        const result = Parsers.parseContract(accumulated);
        resultArea.innerHTML = this._renderContractResult(result, accumulated);
      },
      onComplete: (finalText) => {
        const text = finalText || fullText;
        const result = Parsers.parseContract(text);
        resultArea.innerHTML = this._renderContractResult(result, text);
        this._currentStreamScene = null;
        this._updateQuotaBadge();
      },
      onError: (error) => {
        resultArea.innerHTML = this._getErrorHTML(error);
        this._currentStreamScene = null;
      }
    });
  },

  _renderContractResult(result, rawText) {
    let html = '';

    // 风险统计
    if (result.hasStructuredData && result.stats) {
      const s = result.stats;
      html += `
        <div class="risk-stats">
          <div class="risk-stat-item">
            <div class="risk-stat-num" style="color:#f87171;">${s.high}</div>
            <div class="risk-stat-label">高风险</div>
          </div>
          <div class="risk-stat-item">
            <div class="risk-stat-num" style="color:#fbbf24;">${s.medium}</div>
            <div class="risk-stat-label">中风险</div>
          </div>
          <div class="risk-stat-item">
            <div class="risk-stat-num" style="color:#34d399;">${s.low}</div>
            <div class="risk-stat-label">低风险</div>
          </div>
          <div class="risk-stat-item">
            <div class="risk-stat-num" style="color:#60a5fa;">${s.compliant}</div>
            <div class="risk-stat-label">合规</div>
          </div>
        </div>
      `;
    }

    // 正文
    html += `<div class="prose">${Parsers.markdownToHtml(rawText)}</div>`;

    return html;
  },

  _getEmptyContract() {
    return `
      <div class="empty-hint">
        <i class="ri-file-search-line"></i>
        <p>粘贴合同文本后点击"开始风险扫描"</p>
        <span>AI 将自动识别风险条款并给出协商建议</span>
      </div>
    `;
  },

  // ==========================================
  // 维权咨询
  // ==========================================

  initRights() {
    if (this.initialized.rights) return;
    this.initialized.rights = true;

    const sendBtn = document.getElementById('rights-send-btn');
    const input = document.getElementById('rights-input');
    const chatArea = document.getElementById('rights-chat');
    const scenePills = document.querySelectorAll('.scene-bar .scene-pill');

    scenePills.forEach(pill => {
      pill.addEventListener('click', () => {
        scenePills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        if (input) {
          input.value = pill.dataset.template || `我在${pill.textContent}方面遇到了问题，请帮我分析维权路径`;
          input.focus();
        }
      });
    });

    if (sendBtn) {
      sendBtn.addEventListener('click', () => {
        const text = input?.value?.trim();
        if (!text) { this._showToast('请描述您的情况'); return; }
        this._sendRightsMessage(text, chatArea);
        if (input) input.value = '';
      });
    }

    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendBtn?.click();
        }
      });
    }
  },

  async _sendRightsMessage(message, chatArea) {
    if (!chatArea) return;

    this._appendMsg(chatArea, message, 'user');
    const aiMsgId = 'ai-' + Date.now();
    this._appendMsg(chatArea, '', 'ai', aiMsgId);

    let fullText = '';
    let isReasoning = true;
    this._currentStreamScene = 'rights';

    await api.sendMessage('rights', message, {
      onReasoning: () => {
        if (isReasoning) {
          const el = document.getElementById(aiMsgId);
          if (el) el.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;">
              <div class="loading-dots"><span></span><span></span><span></span></div>
              <span style="font-size:0.82rem;color:var(--text-dim);">AI 正在诊断案由...</span>
            </div>
          `;
        }
      },
      onChunk: (chunk, accumulated) => {
        isReasoning = false;
        fullText = accumulated;
        const el = document.getElementById(aiMsgId);
        if (el) {
          const result = Parsers.parseRights(accumulated);
          el.innerHTML = this._renderRightsResult(result, accumulated);
          chatArea.scrollTop = chatArea.scrollHeight;
        }
      },
      onComplete: (finalText) => {
        const el = document.getElementById(aiMsgId);
        const text = finalText || fullText;
        if (el) {
          const result = Parsers.parseRights(text);
          el.innerHTML = this._renderRightsResult(result, text);
          chatArea.scrollTop = chatArea.scrollHeight;
        }
        this._currentStreamScene = null;
        this._updateQuotaBadge();
      },
      onError: (error) => {
        const el = document.getElementById(aiMsgId);
        if (el) el.innerHTML = this._getErrorHTML(error);
        this._currentStreamScene = null;
      }
    });
  },

  _renderRightsResult(result, rawText) {
    let html = '';

    // 维权路径时间线
    if (result.steps.length > 0) {
      html += '<div style="margin-bottom:16px;">';
      html += '<div style="font-size:0.7rem;font-weight:700;color:var(--text-dim);letter-spacing:1px;text-transform:uppercase;margin-bottom:8px;">维权路径</div>';
      html += '<div class="timeline">';
      result.steps.forEach((step, idx) => {
        html += `
          <div class="timeline-step">
            <div class="timeline-dot ${idx === 0 ? 'active' : ''}">${idx + 1}</div>
            <span class="timeline-label ${idx === 0 ? 'active' : ''}">${step.name}</span>
            ${idx < result.steps.length - 1 ? '<span class="timeline-arrow">→</span>' : ''}
          </div>
        `;
      });
      html += '</div></div>';
    }

    // 胜诉率
    if (result.winRate) {
      html += `
        <div style="margin-bottom:16px;padding:12px 16px;border-radius:var(--radius-md);background:rgba(16,185,129,0.06);border:1px solid rgba(16,185,129,0.12);">
          <span style="color:var(--color-success);font-weight:600;font-size:0.85rem;">类案胜诉率：</span>
          <span style="color:#fff;font-weight:700;font-size:0.94rem;">${result.winRate}</span>
        </div>
      `;
    }

    // 正文
    html += `<div class="prose">${Parsers.markdownToHtml(rawText)}</div>`;

    return html;
  },

  // ==========================================
  // 法律问答
  // ==========================================

  initQA() {
    if (this.initialized.qa) return;
    this.initialized.qa = true;

    const sendBtn = document.getElementById('qa-send-btn');
    const input = document.getElementById('qa-input');
    const resultArea = document.getElementById('qa-result');
    const hotBtns = document.querySelectorAll('.qa-hot-btn');

    hotBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        if (input) input.value = btn.textContent.trim();
        sendBtn?.click();
      });
    });

    if (sendBtn) {
      sendBtn.addEventListener('click', () => {
        const text = input?.value?.trim();
        if (!text) { this._showToast('请输入您的法律问题'); return; }
        this._askQuestion(text, resultArea);
      });
    }

    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); sendBtn?.click(); }
      });
    }
  },

  async _askQuestion(question, resultArea) {
    if (!resultArea) return;

    resultArea.innerHTML = `
      <div style="margin-bottom:20px;">
        <div style="display:inline-flex;align-items:center;gap:8px;padding:8px 16px;border-radius:var(--radius-md);background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.15);font-size:0.9rem;color:var(--accent-blue);">
          <i class="ri-question-line"></i>
          ${this._escapeHtml(question)}
        </div>
      </div>
      <div style="display:flex;align-items:flex-start;gap:12px;">
        <div style="width:36px;height:36px;border-radius:var(--radius-sm);background:var(--accent-gradient);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
          <i class="ri-shield-check-fill" style="color:#fff;font-size:1rem;"></i>
        </div>
        <div style="flex:1;" id="qa-answer-content">
          ${this._getLoadingHTML()}
        </div>
      </div>
    `;

    const answerEl = document.getElementById('qa-answer-content');
    let fullText = '';
    let isReasoning = true;
    this._currentStreamScene = 'qa';

    await api.sendMessage('qa', question, {
      onReasoning: () => {
        if (isReasoning && answerEl) {
          answerEl.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;">
              <div class="loading-dots"><span></span><span></span><span></span></div>
              <span style="font-size:0.82rem;color:var(--text-dim);">AI 正在检索法规...</span>
            </div>
          `;
        }
      },
      onChunk: (chunk, accumulated) => {
        isReasoning = false;
        fullText = accumulated;
        if (answerEl) {
          const result = Parsers.parseQA(accumulated);
          answerEl.innerHTML = this._renderQAResult(result, accumulated);
        }
      },
      onComplete: (finalText) => {
        if (answerEl) {
          const text = finalText || fullText;
          const result = Parsers.parseQA(text);
          answerEl.innerHTML = this._renderQAResult(result, text);
        }
        this._currentStreamScene = null;
        this._updateQuotaBadge();
      },
      onError: (error) => {
        if (answerEl) answerEl.innerHTML = this._getErrorHTML(error);
        this._currentStreamScene = null;
      }
    });
  },

  _renderQAResult(result, rawText) {
    let html = '';

    // 法规引用标签
    if (result.lawRefs.length > 0) {
      html += `<div style="margin-bottom:16px;display:flex;flex-wrap:wrap;gap:6px;">`;
      const uniqueRefs = [];
      const seen = new Set();
      result.lawRefs.forEach(ref => {
        const key = ref.law + ref.article;
        if (!seen.has(key)) { seen.add(key); uniqueRefs.push(ref); }
      });
      uniqueRefs.slice(0, 5).forEach(ref => {
        html += `<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:6px;background:rgba(34,211,238,0.06);border:1px solid rgba(34,211,238,0.12);font-size:0.75rem;color:var(--accent-cyan);"><i class="ri-book-2-line" style="font-size:0.7rem;"></i>《${ref.law}》第${ref.article}</span>`;
      });
      html += '</div>';
    }

    // 正文
    html += `<div class="prose">${Parsers.markdownToHtml(rawText)}</div>`;

    return html;
  },

  // ==========================================
  // UI 工具
  // ==========================================

  _appendMsg(container, text, role, id) {
    const msg = document.createElement('div');
    msg.className = `msg msg--${role}`;
    if (id) msg.id = id;

    const avatar = document.createElement('div');
    avatar.className = `msg-avatar msg-avatar--${role}`;
    avatar.innerHTML = role === 'user'
      ? '<i class="ri-user-3-fill"></i>'
      : '<i class="ri-shield-check-fill"></i>';

    const bubble = document.createElement('div');
    bubble.className = `msg-bubble msg-bubble--${role}`;
    bubble.innerHTML = role === 'user' ? this._escapeHtml(text) : (text || this._getLoadingHTML());

    msg.appendChild(avatar);
    msg.appendChild(bubble);
    container.appendChild(msg);
    container.scrollTop = container.scrollHeight;
  },

  _getLoadingHTML() {
    return `
      <div style="display:flex;align-items:center;gap:10px;">
        <div class="loading-dots"><span></span><span></span><span></span></div>
        <span style="font-size:0.82rem;color:var(--text-dim);">AI 正在分析...</span>
      </div>
    `;
  },

  _getErrorHTML(error) {
    return `
      <div class="error-card">
        <div class="error-title">请求失败</div>
        <div class="error-msg">${error}</div>
        <div class="error-hint">请检查网络连接和 API 配置，或稍后重试</div>
      </div>
    `;
  },

  _showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 2000);
  },

  /** 更新额度徽章显示 */
  _updateQuotaBadge() {
    const badge = document.getElementById('quota-badge');
    if (!badge) return;
    const used = api._estimatedTokens;
    const quota = api._monthlyQuota;
    const pct = Math.min(100, Math.round(used / quota * 100));
    if (pct >= 90) {
      badge.textContent = `额度紧张 ${pct}%`;
      badge.style.background = 'rgba(248,113,113,0.1)';
      badge.style.color = '#f87171';
      badge.style.borderColor = 'rgba(248,113,113,0.2)';
    } else if (pct >= 60) {
      badge.textContent = `额度 ${pct}%`;
      badge.style.background = 'rgba(251,191,36,0.1)';
      badge.style.color = '#fbbf24';
      badge.style.borderColor = 'rgba(251,191,36,0.2)';
    } else {
      badge.textContent = `额度充足`;
    }
    badge.title = `本月 API 估算已用 ~${Math.round(used / 10000)}万 / 100万 token`;
  },

  _escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
