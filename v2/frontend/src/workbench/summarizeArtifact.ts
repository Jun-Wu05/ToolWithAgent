/** U4 #544：按产物 summary 生成一句结论——有结果卡的助手回复只留结论，原文经「复制原文」可得。
 *  不可摘要（其他产物类型，或核心字段缺失/非法）返回 null，调用方回退后端原文。
 *  数字按有限数防御：覆盖率缺失或总行数无效时只报类数，不出 0% / NaN。
 *  映射句语义对齐后端投影（mapping_projection.py）：field_count 为全部字段行数、
 *  unmatched_count 为 unmatched 行数；修饰字段（未匹配/解析异常）非法时按 0 省略，
 *  核心字段（类数/字段数）非法时整句回退。 */
import type { Artifact } from '../api'

const finiteCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
const finitePositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

export function summarizeArtifact(artifact: Artifact): string | null {
  const summary = (artifact.summary ?? {}) as Record<string, unknown>
  if (artifact.kind === 'log_classification') {
    const types = Array.isArray(summary.log_types) ? (summary.log_types as unknown[]) : []
    if (!types.length) return null
    const coverage = (typeof summary.coverage === 'object' && summary.coverage ? summary.coverage : {}) as Record<string, unknown>
    const total = coverage.total_lines
    const matched = coverage.matched_lines
    if (!finitePositive(total) || !finiteCount(matched)) return `识别出 ${types.length} 类日志。`
    return matched >= total
      ? `识别出 ${types.length} 类日志，覆盖全部 ${total} 行。`
      : `识别出 ${types.length} 类日志，覆盖 ${matched}/${total} 行。`
  }
  if (artifact.kind === 'field_mapping') {
    // #545 复审：填充操作发布的映射产物（enum_fill / threat_fill 元数据）不是映射生成结论——回退原文。
    if (artifact.operation) return null
    if (!finitePositive(summary.field_count)) return null
    const unmatched = finiteCount(summary.unmatched_count) ? summary.unmatched_count : 0
    const parseErrors = finiteCount(summary.parse_error_count) ? summary.parse_error_count : 0
    const unmatchedTail = unmatched > 0 ? `，${unmatched} 个未匹配` : ''
    const parseTail = parseErrors > 0 ? `，${parseErrors} 个解析异常` : ''
    return `已为 ${summary.field_count} 个字段生成映射${unmatchedTail}${parseTail}。`
  }
  return null
}
