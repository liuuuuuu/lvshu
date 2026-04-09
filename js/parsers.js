/**
 * 律枢 LexHub - AI 回复解析器
 *
 * 轻量解析器：只提取关键结构信息（风险等级、维权步骤等），
 * 大部分内容用 markdownToHtml 原样渲染，不做过度解析。
 */

const Parsers = {

  // ==========================================
  // 合同审查结果解析
  // ==========================================

  parseContract(text) {
    const stats = { high: 0, medium: 0, low: 0, compliant: 0 };
    const risks = [];

    // 统计风险等级
    const highMatches = text.match(/高风险|🔴/g);
    const mediumMatches = text.match(/中风险|🟡/g);
    const lowMatches = text.match(/低风险|🟢/g);
    const compliantMatches = text.match(/合规|✅/g);

    stats.high = highMatches ? highMatches.length : 0;
    stats.medium = mediumMatches ? mediumMatches.length : 0;
    stats.low = lowMatches ? lowMatches.length : 0;
    stats.compliant = compliantMatches ? compliantMatches.length : 0;

    const hasStructuredData = stats.high + stats.medium + stats.low + stats.compliant > 0;

    return {
      stats,
      totalRisks: stats.high + stats.medium + stats.low,
      complianceRate: hasStructuredData
        ? Math.round((stats.compliant / (stats.high + stats.medium + stats.low + stats.compliant)) * 100)
        : 0,
      hasStructuredData,
      rawText: text
    };
  },

  // ==========================================
  // 维权咨询结果解析
  // ==========================================

  parseRights(text) {
    const steps = [];
    const stepKeywords = ['收集证据', '协商', '投诉', '仲裁', '诉讼', '调解', '举报'];
    const foundSteps = new Set();

    for (const keyword of stepKeywords) {
      if (text.includes(keyword)) {
        foundSteps.add(keyword);
        steps.push({ name: keyword });
      }
    }

    if (steps.length === 0) {
      ['收集证据', '协商', '投诉', '仲裁', '诉讼'].forEach(name => steps.push({ name }));
    }

    // 提取胜诉率
    const winRateMatch = text.match(/(?:胜诉率|胜诉比例)[：:\s]*(\d+%?)/i);
    const winRate = winRateMatch ? winRateMatch[1] : '';

    const hasStructuredData = steps.length > 0 || !!winRate;

    return {
      steps,
      winRate,
      hasStructuredData,
      rawText: text
    };
  },

  // ==========================================
  // 法律问答结果解析
  // ==========================================

  parseQA(text) {
    const lawRefs = [];
    const lawPattern = /《([^》]+)》第?([一二三四五六七八九十百零\d]+条?)/g;
    let match;
    while ((match = lawPattern.exec(text)) !== null) {
      lawRefs.push({ law: match[1], article: match[2] });
    }

    return {
      lawRefs,
      hasStructuredData: lawRefs.length > 0,
      rawText: text
    };
  },

  // ==========================================
  // Markdown → HTML 渲染器
  // ==========================================

  markdownToHtml(text) {
    if (!text) return '';

    let html = text;

    // 标题
    html = html.replace(/^####\s*(.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^###\s*(.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^##\s*(.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^#\s*(.+)$/gm, '<h1>$1</h1>');

    // 粗体
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    // 行内代码
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // 引用块（> 开头）
    html = html.replace(/^>\s*(.+)$/gm, '<blockquote>$1</blockquote>');

    // 无序列表
    html = html.replace(/^[-*]\s+(.+)$/gm, '<li>$1</li>');

    // 有序列表
    html = html.replace(/^\d+[、.．]\s+(.+)$/gm, '<li>$1</li>');

    // 表格
    if (html.includes('|')) {
      const lines = html.split('\n');
      const tableLines = [];
      let inTable = false;
      let tableStartIdx = -1;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith('|') && line.endsWith('|')) {
          if (!inTable) { inTable = true; tableStartIdx = i; }
          tableLines.push(line);
        } else if (inTable) {
          break;
        }
      }

      if (tableLines.length >= 2) {
        let tableHtml = '<table class="prose-table">';
        tableLines.forEach((line, idx) => {
          if (idx === 1 && line.match(/^\|[\s\-:|]+\|$/)) return; // 跳过分隔行
          const cells = line.split('|').filter(c => c.trim());
          const tag = idx === 0 ? 'th' : 'td';
          tableHtml += '<tr>' + cells.map(c => `<${tag}>${c.trim()}</${tag}>`).join('') + '</tr>';
        });
        tableHtml += '</table>';

        // 替换表格部分
        const tableBlock = tableLines.join('\n');
        html = html.replace(tableBlock, tableHtml);
      }
    }

    // 换行
    html = html.replace(/\n\n/g, '</p><p>');
    html = html.replace(/\n/g, '<br>');

    // 包裹列表
    html = html.replace(/((<li>.*?<\/li>\s*)+)/g, '<ul>$1</ul>');

    return html;
  }
};
