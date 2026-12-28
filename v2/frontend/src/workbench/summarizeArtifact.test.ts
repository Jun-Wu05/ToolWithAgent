import { describe, expect, it } from 'vitest'
import { summarizeArtifact } from './summarizeArtifact'
import type { Artifact } from '../api'

// #544：结论句模板单测——全/部分/无覆盖率不出 0% 或 NaN；映射句按后端投影语义；缺字段回退 null。
const classification = (summary: Record<string, unknown>) =>
  ({ id: 'a1', run_id: 'r1', file_id: 'f1', kind: 'log_classification', status: 'published', submission_eligible: true, summary }) as never as Artifact
const mapping = (summary: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ id: 'a2', run_id: 'r1', file_id: 'f1', kind: 'field_mapping', status: 'published', current: true, summary, ...extra }) as never as Artifact
const business = (kind: 'enum_values' | 'threat_mapping' | 'config_export', summary?: Record<string, unknown>) =>
  ({ id: 'a3', run_id: 'r1', file_id: 'f1', kind, status: 'published', current: true, summary }) as never as Artifact

describe('summarizeArtifact — 日志分类', () => {
  it('全覆盖：识别出 6 类日志，覆盖全部 111 行', () => {
    const artifact = classification({
      log_types: Array.from({ length: 6 }, (_, index) => ({ name: `t${index}`, count: 1 })),
      coverage: { matched_lines: 111, total_lines: 111 },
    })
    expect(summarizeArtifact(artifact)).toBe('识别出 6 类日志，覆盖全部 111 行。')
  })

  it('部分覆盖：识别出 5 类日志，覆盖 106/111 行', () => {
    const artifact = classification({
      log_types: Array.from({ length: 5 }, (_, index) => ({ name: `t${index}`, count: 1 })),
      coverage: { matched_lines: 106, total_lines: 111 },
    })
    expect(summarizeArtifact(artifact)).toBe('识别出 5 类日志，覆盖 106/111 行。')
  })

  it('无覆盖率、覆盖率缺字段或总行数无效：只报类数，不出 0% / NaN', () => {
    const logTypes = Array.from({ length: 6 }, (_, index) => ({ name: `t${index}`, count: 1 }))
    expect(summarizeArtifact(classification({ log_types: logTypes }))).toBe('识别出 6 类日志。')
    expect(summarizeArtifact(classification({ log_types: logTypes, coverage: {} }))).toBe('识别出 6 类日志。')
    expect(summarizeArtifact(classification({ log_types: logTypes, coverage: { matched_lines: 106 } }))).toBe('识别出 6 类日志。')
    expect(summarizeArtifact(classification({ log_types: logTypes, coverage: { total_lines: 111 } }))).toBe('识别出 6 类日志。')
    expect(summarizeArtifact(classification({ log_types: logTypes, coverage: { matched_lines: 0, total_lines: 0 } }))).toBe('识别出 6 类日志。')
    expect(summarizeArtifact(classification({ log_types: logTypes, coverage: { matched_lines: Number.NaN, total_lines: Number.NaN } }))).toBe('识别出 6 类日志。')
  })

  it('匹配行多于总行数等异常数据按全覆盖防住', () => {
    const artifact = classification({
      log_types: [{ name: 'web', count: 1 }],
      coverage: { matched_lines: 112, total_lines: 111 },
    })
    expect(summarizeArtifact(artifact)).toBe('识别出 1 类日志，覆盖全部 111 行。')
  })

  it('log_types 为空或缺字段回退 null（回退后端原文）', () => {
    expect(summarizeArtifact(classification({}))).toBeNull()
    expect(summarizeArtifact(classification({ coverage: { matched_lines: 1, total_lines: 1 } }))).toBeNull()
    expect(summarizeArtifact(classification({ log_types: [], coverage: { matched_lines: 1, total_lines: 1 } }))).toBeNull()
  })
})

describe('summarizeArtifact — 字段映射', () => {
  it('有未匹配：已为 44 个字段生成映射，8 个未匹配', () => {
    const artifact = mapping({ rule_count: 4, field_count: 44, matched_count: 36, unmatched_count: 8, parse_error_count: 0 })
    expect(summarizeArtifact(artifact)).toBe('已为 44 个字段生成映射，8 个未匹配。')
  })

  it('解析异常追加在句尾：，2 个解析异常', () => {
    const artifact = mapping({ rule_count: 4, field_count: 44, matched_count: 34, unmatched_count: 8, parse_error_count: 2 })
    expect(summarizeArtifact(artifact)).toBe('已为 44 个字段生成映射，8 个未匹配，2 个解析异常。')
  })

  it('全部匹配时不报「0 个未匹配」', () => {
    const artifact = mapping({ rule_count: 4, field_count: 44, matched_count: 44, unmatched_count: 0, parse_error_count: 0 })
    expect(summarizeArtifact(artifact)).toBe('已为 44 个字段生成映射。')
  })

  it('field_count 缺失、0 或非有限数回退 null（回退后端原文）', () => {
    expect(summarizeArtifact(mapping({}))).toBeNull()
    expect(summarizeArtifact(mapping({ field_count: 0, matched_count: 0, unmatched_count: 0, parse_error_count: 0 }))).toBeNull()
    expect(summarizeArtifact(mapping({ field_count: Number.NaN }))).toBeNull()
  })

  it('填充操作发布的映射产物回退 null——结论句只服务映射生成（#545 复审）', () => {
    const summary = { rule_count: 4, field_count: 44, matched_count: 36, unmatched_count: 8, parse_error_count: 0 }
    expect(summarizeArtifact(mapping(summary, { operation: 'enum_fill', target_fields: ['事件结果'] }))).toBeNull()
    expect(summarizeArtifact(mapping(summary, { operation: 'threat_fill', target_fields: ['威胁类型'] }))).toBeNull()
    expect(summarizeArtifact(mapping(summary))).not.toBeNull()
  })
})

describe('summarizeArtifact — 其他产物', () => {
  it('枚举 / 威胁填充（item_count）与导出产物回退 null', () => {
    expect(summarizeArtifact(business('enum_values', { item_count: 6 }))).toBeNull()
    expect(summarizeArtifact(business('threat_mapping', { item_count: 6 }))).toBeNull()
    expect(summarizeArtifact(business('config_export'))).toBeNull()
  })
})
