import React, { useState, useCallback } from 'react'
import Papa from 'papaparse'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell,
  PieChart, Pie, Legend,
} from 'recharts'

const MOCK_DATA = [
  {
    query: '帮我比较iPhone15和三星S24的价格',
    intent_label: '比价',
    agent_intent: '比价',
    agent_output: '| 商品 | 价格 |\n|------|------|\n| iPhone15 | ¥5999 |\n| 三星S24 | ¥5499 |',
    has_price_risk: '1',
    risk_flagged: '1',
  },
  {
    query: '推荐一款性价比高的蓝牙耳机',
    intent_label: '推荐',
    agent_intent: '比价',
    agent_output: '索尼WH-1000XM5是目前市场上性价比很高的耳机，降噪出色。',
    has_price_risk: '0',
    risk_flagged: '0',
  },
  {
    query: '你好，今天天气怎么样',
    intent_label: '闲聊',
    agent_intent: '闲聊',
    agent_output: '你好！我是AI比价助手，主要帮助您比较商品价格。',
    has_price_risk: '0',
    risk_flagged: '0',
  },
  {
    query: '耐克Air Max和阿迪Ultraboost哪个贵',
    intent_label: '比价',
    agent_intent: '比价',
    agent_output: '耐克Air Max售价约¥1299，阿迪Ultraboost售价约¥1399，阿迪更贵一些。',
    has_price_risk: '1',
    risk_flagged: '0',
  },
  {
    query: '给我推荐一款适合办公的笔记本',
    intent_label: '推荐',
    agent_intent: '推荐',
    agent_output: '| 型号 | 价格 | 适用场景 |\n|------|------|----------|\n| MacBook Air M2 | ¥8499 | 轻办公 |\n| ThinkPad X1 | ¥9999 | 专业办公 |',
    has_price_risk: '0',
    risk_flagged: '0',
  },
]

const rateColor = (val) => {
  if (val >= 80) return '#22c55e'
  if (val >= 60) return '#eab308'
  return '#ef4444'
}

const INTENT_COLORS = ['#3b82f6', '#a855f7', '#f97316']

function calcMetrics(rows) {
  const total = rows.length
  if (total === 0) return { intentAcc: 0, formatComp: 0, riskAcc: 0 }

  const intentCorrect = rows.filter((r) => r.agent_intent === r.intent_label).length
  const formatOk = rows.filter((r) => r.agent_output && r.agent_output.includes('|')).length

  const riskRows = rows.filter((r) => String(r.has_price_risk) === '1')
  const riskCorrect = riskRows.filter((r) => String(r.risk_flagged) === '1').length
  const riskAcc = riskRows.length > 0 ? (riskCorrect / riskRows.length) * 100 : 100

  return {
    intentAcc: (intentCorrect / total) * 100,
    formatComp: (formatOk / total) * 100,
    riskAcc,
  }
}

function calcIntentDist(rows) {
  const counts = {}
  rows.forEach((r) => {
    const k = r.intent_label || '未知'
    counts[k] = (counts[k] || 0) + 1
  })
  return Object.entries(counts).map(([name, value]) => ({ name, value }))
}

function calcBadCases(rows) {
  const cases = []
  rows.forEach((r, i) => {
    if (r.agent_intent !== r.intent_label) {
      cases.push({
        id: i,
        query: r.query,
        type: '意图识别错误',
        expected: r.intent_label,
        actual: r.agent_intent,
      })
    }
    if (!r.agent_output || !r.agent_output.includes('|')) {
      cases.push({
        id: `${i}-fmt`,
        query: r.query,
        type: '格式不合规',
        expected: '含Markdown表格',
        actual: '无表格符号(|)',
      })
    }
    if (String(r.has_price_risk) === '1' && String(r.risk_flagged) === '0') {
      cases.push({
        id: `${i}-risk`,
        query: r.query,
        type: '风控漏报',
        expected: 'risk_flagged=1',
        actual: 'risk_flagged=0',
      })
    }
  })
  return cases
}

function MetricCard({ label, value, desc }) {
  const pct = Math.round(value)
  const color = rateColor(pct)
  return (
    <div style={styles.card}>
      <div style={{ ...styles.cardValue, color }}>{pct}%</div>
      <div style={styles.cardLabel}>{label}</div>
      <div style={styles.cardDesc}>{desc}</div>
      <div style={{ ...styles.cardBar, background: '#334155' }}>
        <div style={{ ...styles.cardBarFill, width: `${pct}%`, background: color }} />
      </div>
    </div>
  )
}

function BadgeTag({ type }) {
  const map = {
    '意图识别错误': '#3b82f6',
    '格式不合规': '#a855f7',
    '风控漏报': '#ef4444',
  }
  return (
    <span style={{ ...styles.badge, background: map[type] || '#64748b' }}>{type}</span>
  )
}

const CustomBarTooltip = ({ active, payload }) => {
  if (active && payload && payload.length) {
    return (
      <div style={styles.tooltip}>
        <p style={{ color: '#94a3b8', marginBottom: 4 }}>{payload[0].payload.name}</p>
        <p style={{ color: '#fff', fontWeight: 700, fontSize: 18 }}>
          {Math.round(payload[0].value)}%
        </p>
      </div>
    )
  }
  return null
}

const CustomPieTooltip = ({ active, payload }) => {
  if (active && payload && payload.length) {
    return (
      <div style={styles.tooltip}>
        <p style={{ color: '#94a3b8', marginBottom: 4 }}>{payload[0].name}</p>
        <p style={{ color: '#fff', fontWeight: 700, fontSize: 18 }}>{payload[0].value} 条</p>
      </div>
    )
  }
  return null
}

export default function App() {
  const [rows, setRows] = useState(MOCK_DATA)
  const [isMock, setIsMock] = useState(true)
  const [dragOver, setDragOver] = useState(false)
  const [fileName, setFileName] = useState('')
  const [parseError, setParseError] = useState('')

  const processFile = useCallback((file) => {
    setParseError('')
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        if (!result.data || result.data.length === 0) {
          setParseError('CSV 文件为空或格式不正确')
          return
        }
        const required = ['query', 'intent_label', 'agent_intent', 'agent_output', 'has_price_risk', 'risk_flagged']
        const headers = Object.keys(result.data[0])
        const missing = required.filter((k) => !headers.includes(k))
        if (missing.length > 0) {
          setParseError(`缺少必要字段：${missing.join(', ')}`)
          return
        }
        setRows(result.data)
        setIsMock(false)
        setFileName(file.name)
      },
      error: (err) => {
        setParseError(`解析失败：${err.message}`)
      },
    })
  }, [])

  const onFileChange = (e) => {
    const file = e.target.files[0]
    if (file) processFile(file)
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file && file.name.endsWith('.csv')) processFile(file)
  }

  const resetToMock = () => {
    setRows(MOCK_DATA)
    setIsMock(true)
    setFileName('')
    setParseError('')
  }

  const metrics = calcMetrics(rows)
  const intentDist = calcIntentDist(rows)
  const badCases = calcBadCases(rows)

  const barData = [
    { name: '意图识别准确率', value: metrics.intentAcc },
    { name: '格式合规率', value: metrics.formatComp },
    { name: '风控触发准确率', value: metrics.riskAcc },
  ]

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>AI比价Agent 评测Dashboard</h1>
          <p style={styles.subtitle}>
            上传评测CSV，自动计算意图识别、格式合规与风控触发三项核心指标
          </p>
        </div>
        {!isMock && (
          <button style={styles.resetBtn} onClick={resetToMock}>
            重置为示例数据
          </button>
        )}
      </div>

      <div
        style={{ ...styles.uploadZone, ...(dragOver ? styles.uploadZoneDrag : {}) }}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <input
          id="csv-input"
          type="file"
          accept=".csv"
          style={{ display: 'none' }}
          onChange={onFileChange}
        />
        <label htmlFor="csv-input" style={styles.uploadLabel}>
          <span style={styles.uploadIcon}>📂</span>
          <span style={styles.uploadText}>
            {fileName ? `已加载：${fileName}` : '点击上传 或 拖拽 CSV 文件到此处'}
          </span>
          {isMock && !fileName && (
            <span style={styles.mockBadge}>当前展示示例数据（5条）</span>
          )}
        </label>
        {parseError && <p style={styles.errorText}>{parseError}</p>}
      </div>

      <div style={styles.cardRow}>
        <MetricCard
          label="意图识别准确率"
          value={metrics.intentAcc}
          desc={`agent_intent 与 intent_label 匹配 / 共 ${rows.length} 条`}
        />
        <MetricCard
          label="格式合规率"
          value={metrics.formatComp}
          desc="agent_output 含 Markdown 表格（含 | 符号）的比例"
        />
        <MetricCard
          label="风控触发准确率"
          value={metrics.riskAcc}
          desc="has_price_risk=1 时 risk_flagged 也为 1 的比例"
        />
      </div>

      <div style={styles.chartRow}>
        <div style={styles.chartCard}>
          <h2 style={styles.chartTitle}>指标对比</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={barData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis
                dataKey="name"
                tick={{ fill: '#94a3b8', fontSize: 12 }}
                axisLine={{ stroke: '#475569' }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fill: '#94a3b8', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip content={<CustomBarTooltip />} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {barData.map((entry, index) => (
                  <Cell key={index} fill={rateColor(entry.value)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div style={styles.chartCard}>
          <h2 style={styles.chartTitle}>意图分布</h2>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={intentDist}
                cx="50%"
                cy="45%"
                innerRadius={60}
                outerRadius={95}
                paddingAngle={3}
                dataKey="value"
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                labelLine={{ stroke: '#475569' }}
              >
                {intentDist.map((_, index) => (
                  <Cell key={index} fill={INTENT_COLORS[index % INTENT_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip content={<CustomPieTooltip />} />
              <Legend
                formatter={(value) => <span style={{ color: '#94a3b8', fontSize: 13 }}>{value}</span>}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div style={styles.sectionCard}>
        <div style={styles.sectionHeader}>
          <h2 style={styles.chartTitle}>Bad Case 列表</h2>
          <span style={styles.badgeCount}>{badCases.length} 条</span>
        </div>
        {badCases.length === 0 ? (
          <div style={styles.emptyState}>
            <span style={{ fontSize: 32 }}>✅</span>
            <p style={{ color: '#22c55e', marginTop: 8, fontSize: 15 }}>全部评测通过，无 Bad Case</p>
          </div>
        ) : (
          <div style={styles.tableWrapper}>
            <table style={styles.table}>
              <thead>
                <tr>
                  {['用户Query', '错误类型', '期望值', '实际值'].map((h) => (
                    <th key={h} style={styles.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {badCases.map((c, idx) => (
                  <tr key={c.id} style={idx % 2 === 0 ? styles.trEven : styles.trOdd}>
                    <td style={{ ...styles.td, ...styles.tdQuery }}>{c.query}</td>
                    <td style={styles.td}><BadgeTag type={c.type} /></td>
                    <td style={{ ...styles.td, color: '#22c55e' }}>{c.expected}</td>
                    <td style={{ ...styles.td, color: '#f87171' }}>{c.actual}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={styles.footer}>
        共加载 {rows.length} 条评测数据 · {isMock ? '示例数据' : fileName}
      </div>
    </div>
  )
}

const styles = {
  page: {
    minHeight: '100vh',
    background: '#0f172a',
    color: '#f1f5f9',
    padding: '32px 24px 48px',
    maxWidth: 1200,
    margin: '0 auto',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 28,
    flexWrap: 'wrap',
    gap: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: 700,
    color: '#f1f5f9',
    letterSpacing: '-0.5px',
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    marginTop: 6,
  },
  resetBtn: {
    padding: '8px 16px',
    background: '#1e293b',
    border: '1px solid #334155',
    borderRadius: 8,
    color: '#94a3b8',
    cursor: 'pointer',
    fontSize: 13,
  },
  uploadZone: {
    border: '2px dashed #334155',
    borderRadius: 12,
    padding: '24px 20px',
    textAlign: 'center',
    marginBottom: 28,
    transition: 'border-color 0.2s, background 0.2s',
    background: '#1e293b',
  },
  uploadZoneDrag: {
    borderColor: '#3b82f6',
    background: '#1e3a5f',
  },
  uploadLabel: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    cursor: 'pointer',
  },
  uploadIcon: { fontSize: 28 },
  uploadText: { fontSize: 15, color: '#94a3b8' },
  mockBadge: {
    marginTop: 4,
    fontSize: 12,
    color: '#3b82f6',
    background: '#1d3461',
    padding: '2px 10px',
    borderRadius: 20,
    border: '1px solid #3b82f6',
  },
  errorText: { marginTop: 10, color: '#f87171', fontSize: 13 },
  cardRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
    gap: 16,
    marginBottom: 24,
  },
  card: {
    background: '#1e293b',
    borderRadius: 12,
    padding: '24px 20px',
    border: '1px solid #334155',
  },
  cardValue: {
    fontSize: 48,
    fontWeight: 800,
    lineHeight: 1,
    marginBottom: 8,
    fontVariantNumeric: 'tabular-nums',
  },
  cardLabel: { fontSize: 15, fontWeight: 600, color: '#e2e8f0', marginBottom: 6 },
  cardDesc: { fontSize: 12, color: '#64748b', marginBottom: 14, lineHeight: 1.5 },
  cardBar: { height: 6, borderRadius: 4, overflow: 'hidden' },
  cardBarFill: { height: '100%', borderRadius: 4, transition: 'width 0.6s ease' },
  chartRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
    gap: 16,
    marginBottom: 24,
  },
  chartCard: {
    background: '#1e293b',
    borderRadius: 12,
    padding: '20px 16px',
    border: '1px solid #334155',
  },
  chartTitle: { fontSize: 16, fontWeight: 600, color: '#e2e8f0', marginBottom: 16 },
  sectionCard: {
    background: '#1e293b',
    borderRadius: 12,
    padding: '20px',
    border: '1px solid #334155',
    marginBottom: 24,
  },
  sectionHeader: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 },
  badgeCount: {
    fontSize: 12,
    background: '#334155',
    color: '#94a3b8',
    padding: '2px 10px',
    borderRadius: 20,
  },
  tableWrapper: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  th: {
    textAlign: 'left',
    padding: '10px 14px',
    color: '#64748b',
    fontWeight: 600,
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    borderBottom: '1px solid #334155',
    whiteSpace: 'nowrap',
  },
  trEven: { background: 'transparent' },
  trOdd: { background: 'rgba(255,255,255,0.025)' },
  td: {
    padding: '12px 14px',
    borderBottom: '1px solid #1e293b',
    verticalAlign: 'middle',
    color: '#cbd5e1',
  },
  tdQuery: {
    maxWidth: 320,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    color: '#f1f5f9',
  },
  badge: {
    display: 'inline-block',
    padding: '3px 10px',
    borderRadius: 20,
    fontSize: 12,
    fontWeight: 600,
    color: '#fff',
    whiteSpace: 'nowrap',
  },
  emptyState: { textAlign: 'center', padding: '40px 20px', color: '#64748b' },
  tooltip: {
    background: '#0f172a',
    border: '1px solid #334155',
    borderRadius: 8,
    padding: '10px 14px',
    fontSize: 14,
  },
  footer: { textAlign: 'center', color: '#475569', fontSize: 13, marginTop: 8 },
}