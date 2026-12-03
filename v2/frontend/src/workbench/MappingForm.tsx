import { useEffect, useRef, useState } from 'react'
import type { MappingSource, SourceFields } from './types'

export function MappingForm({
  source,
  submitting,
  onSubmit,
  onCancel,
}: {
  source: MappingSource
  submitting: boolean
  onSubmit: (fields: SourceFields) => Promise<void>
  onCancel: () => void
}) {
  const [product, setProduct] = useState('')
  const [vendor, setVendor] = useState('')
  const [dataSource, setDataSource] = useState('')
  const [error, setError] = useState('')
  const live = useRef(true)

  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])

  return (
    <form
      className="mapping-form"
      aria-label="标准字段映射参数"
      onSubmit={event => {
        event.preventDefault()
        if (!product.trim() || !vendor.trim() || submitting) return
        setError('')
        void onSubmit({
          product: product.trim(),
          log_vendor: vendor.trim(),
          ...(dataSource.trim() ? { data_source: dataSource.trim() } : {}),
        }).catch(caught => {
          if (live.current) setError(caught instanceof Error ? caught.message : '字段映射未能启动，请重试。')
        })
      }}
    >
      <p>标准字段映射：{source.label}</p>
      <div className="mapping-form-fields">
        <label>
          产品
          <input required maxLength={160} value={product} onChange={event => setProduct(event.target.value)} disabled={submitting} />
        </label>
        <label>
          厂商
          <input required maxLength={160} value={vendor} onChange={event => setVendor(event.target.value)} disabled={submitting} />
        </label>
        <label>
          数据源（可选）
          <input maxLength={160} placeholder="留空自动补全" value={dataSource} onChange={event => setDataSource(event.target.value)} disabled={submitting} />
        </label>
      </div>
      {error && <p role="alert" className="mapping-error">{error}</p>}
      <div className="mapping-actions">
        <button className="button-primary" type="submit" disabled={submitting || !product.trim() || !vendor.trim()}>
          {submitting ? '启动中…' : '开始映射'}
        </button>
        <button className="button-secondary" type="button" onClick={onCancel} disabled={submitting}>取消</button>
      </div>
    </form>
  )
}
