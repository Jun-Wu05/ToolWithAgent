import { useEffect, useRef, useState } from 'react'
import { api, type EnumPreview } from './api'
import { StatusText } from './VisualPrimitives'

/** 结果工作区的「枚举附件」视图（#473 W4）：完整规则表（工作表页签/搜索/排序/分页）从对话流迁入，
 *  对话流只留摘要卡；填充入口仍走 onStartFill 契约，填充表单在工作区内承载。
 *  generation 是会话内最新可用枚举附件标识：其变化（新附件转正）触发重取，避免过期附件仍显示可填充。 */
export function EnumAttachmentView({ fileId, canOperate, generation = '', fillForm, onFill, onBack }: {
  fileId: string
  canOperate: boolean
  generation?: string
  fillForm?: React.ReactNode
  onFill?: (fileId: string) => void
  onBack: () => void
}) {
  const [result, setResult] = useState<EnumPreview | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [sheet, setSheet] = useState('')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('')
  const sequence = useRef(0)
  useEffect(() => { const timer = setTimeout(() => setSearch(query), 300); return () => clearTimeout(timer) }, [query])
  // 请求序号护栏：仅采纳最后一次请求的结果。
  useEffect(() => {
    const request = ++sequence.current
    api.enumPreview(fileId, { sheet: sheet || undefined, q: search || '', page, size: 50, sort: sort || undefined })
      .then(value => { if (request === sequence.current) { setResult(value); setError('') } })
      .catch(() => { if (request === sequence.current) setError('结果读取失败') })
  }, [fileId, sheet, search, page, sort, retry, generation])
  if (error) return <section className="enum-attachment-view enum-result" aria-label="枚举附件规则"><p role="alert">{error} <button className="button-text" onClick={() => setRetry(retry + 1)}>重试</button></p></section>
  if (!result) return <section className="enum-attachment-view enum-result" aria-label="枚举附件规则"><p role="status">正在读取枚举映射预览…</p></section>
  if (!result.sheets.length) return <section className="enum-attachment-view enum-result" aria-label="枚举附件规则"><p>未读取到有效映射规则</p></section>
  const view = result.sheet
  const lastPage = Math.max(1, Math.ceil(view.total / view.size))
  const columns = ['目标字段', '原始值', '映射值', '匹配方式']
  const toggleSort = (column: string) => { setSort(sort === column ? '-' + column : sort === '-' + column ? '' : column); setPage(1) }
  const resetSelection = (name: string) => { setSheet(name); setPage(1); setQuery(''); setSort('') }
  return <section className="enum-attachment-view enum-result" aria-label="枚举附件规则">
    <header className="enum-view-heading">
      <div>
        <h2>枚举附件规则</h2>
        <p className="enum-result-meta">附件：{result.name} · 本次上传 {result.sheets.length} 个工作表 · 共 {result.sheets.reduce((total, item) => total + item.count, 0)} 条规则</p>
      </div>
      <div className="enum-view-heading-actions">
        {result.current && canOperate && onFill && <button className="button-primary" onClick={() => onFill(fileId)}>开始填充</button>}
        {/* 填充进行中禁用返回：卸载表单会跳过 onDone，重复提交会产生重复操作；退出填充走表单「收起」。 */}
        <button className="button-secondary" onClick={onBack} disabled={!!fillForm}>返回结果列表</button>
      </div>
    </header>
    <p className="enum-view-state">{result.current ? <StatusText status="completed" label="待填充" className="enum-result-state" /> : <span>历史预览</span>}</p>
    <div role="tablist" aria-label="工作表">{result.sheets.map(item => <button type="button" role="tab" aria-selected={view.name === item.name} key={item.name} className="button-text" onClick={() => resetSelection(item.name)}>{item.name} {item.count}</button>)}</div>
    <input aria-label="搜索全部映射" placeholder="搜索全部映射" value={query} onChange={event => { setQuery(event.target.value); setPage(1) }} />
    <div className="enum-result-scroll"><table><thead><tr>{columns.map(name => <th key={name} scope="col" aria-sort={sort === name ? 'ascending' : sort === '-' + name ? 'descending' : 'none'}><button type="button" onClick={() => toggleSort(name)} aria-label={'按' + name + '排序'}>{name}{sort === name ? ' ↑' : sort === '-' + name ? ' ↓' : ''}</button></th>)}</tr></thead><tbody>{view.rows.map((row, index) => <tr key={(view.page - 1) * view.size + index}><td>{row['目标字段']}</td><td>{row['原始值']}</td><td>{row['映射值']}</td><td>{row.mappingType === 'REGULAR' ? '正则' : '相等'}</td></tr>)}</tbody></table></div>
    <div className="enum-result-footer"><span>共 {view.total} 条</span><div>{lastPage > 1 && <><button className="button-text" disabled={view.page <= 1} onClick={() => setPage(page - 1)}>上一页</button><span>{view.page} / {lastPage}</span><button className="button-text" disabled={view.page >= lastPage} onClick={() => setPage(page + 1)}>下一页</button></>}</div></div>
    {fillForm}
  </section>
}
