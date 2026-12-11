import type { useConversationActions } from '../useConversationActions'
import type { useConversationSession } from '../useConversationSession'
import type { useResourceWorkspace } from '../useResourceWorkspace'
import type { useSendResolution } from '../useSendResolution'
import type { ClassificationArtifact } from '../../api'
import { LogClassificationCard } from '../../LogClassificationResult'
import { OverflowMenu, type OverflowItem } from '../../VisualPrimitives'
import { STATUS_NAME } from '../types'
import { mappingForm } from './mappingForm'

type ActionsApi = ReturnType<typeof useConversationActions>
type ResourceApi = ReturnType<typeof useResourceWorkspace>
type SendDomainApi = ReturnType<typeof useSendResolution>
type SessionApi = ReturnType<typeof useConversationSession>

// O15 #524：自 App.tsx 原样外移（JSX 与文案不变），依赖改为显式入参，不再隐式捕获闭包。
export function classificationCard(
  deps: {
    identity: SessionApi['identity']
    activeId: SessionApi['activeId']
    actions: Pick<ActionsApi, 'actionBusy' | 'exportEntryRules' | 'submitKnowledge' | 'startMapping'>
    resource: Pick<
      ResourceApi,
      'openArtifact' | 'downloadMapping' | 'downloadId' | 'downloadError' | 'exportError' | 'mappingSource' | 'setMappingSource'
    >
    updateDraft: SendDomainApi['updateDraft']
  },
  artifact: ClassificationArtifact,
) {
  const { identity, activeId, actions, resource, updateDraft } = deps
  const identityKey = identity?.id + ':' + activeId + ':' + artifact.id
  // #472 J3：分类卡收敛为恰一个主操作（默认下一步=标准字段映射），其余低频动作进「···」次级区；
  // chips 与卡片按钮不重复同一动作的不变式由 ConversationTimeline 的分类轮次抑制保持。
  const canMap = identity?.role === 'user' && artifact.mapping_eligible
  const canExport = identity?.role === 'user' && artifact.mapping_eligible
  const canSubmit = identity?.role === 'user' && artifact.submission_eligible && (!artifact.submission_status || artifact.submission_status === 'error')
  const overflow: OverflowItem[] = [
    ...(canMap ? [{ key: 'open', label: '查看产物', onSelect: () => void resource.openArtifact(artifact) }] : []),
    { key: 'download', label: '下载产物', disabled: !!resource.downloadId, onSelect: () => void resource.downloadMapping(artifact.id) },
    ...(canExport ? [{ key: 'export', label: actions.actionBusy === 'export:' + artifact.id ? '导出中…' : '导出入口规则', disabled: !!actions.actionBusy, onSelect: () => void actions.exportEntryRules(artifact) }] : []),
    ...(canSubmit ? [{ key: 'submit', label: actions.actionBusy === artifact.id ? '提交中…' : '申请加入知识库', disabled: !!actions.actionBusy, onSelect: () => void actions.submitKnowledge(artifact) }] : []),
    { key: 'enum', label: '提取字段枚举值', onSelect: () => updateDraft('提取 threat_type 的枚举值') },
  ]
  return (
    <LogClassificationCard
      key={identityKey}
      artifact={artifact}
      identityKey={identityKey}
      actions={
        <>
          {canMap ? (
            <button className="button-primary" onClick={() => resource.setMappingSource({ id: artifact.id, kind: 'classification', label: '日志分类结果' })} disabled={!!actions.actionBusy}>
              标准字段映射
            </button>
          ) : (
            <button className="button-primary" onClick={() => void resource.openArtifact(artifact)}>查看产物</button>
          )}
          <OverflowMenu label="更多操作" items={overflow} />
        </>
      }
      footnotes={
        <>
          {resource.downloadError?.id === artifact.id && <p className="mapping-error" role="alert">{resource.downloadError.message}</p>}
          {resource.exportError?.id === artifact.id && <p className="mapping-error" role="alert">{resource.exportError.message}</p>}
          {artifact.submission_status && (
            <p role="status">
              申请状态：
              {{ created: '待审核', pending_duplicate: '已有待审核申请', already_approved: '已批准', stale: '结果已过期', error: '提交失败' }[artifact.submission_status] ||
                STATUS_NAME[artifact.submission_status] ||
                artifact.submission_status}
              {artifact.application_id ? '（申请编号 ' + artifact.application_id + '）' : ''}
            </p>
          )}
          {identity?.role === 'user' && artifact.mapping_eligible && mappingForm({ actions, resource }, { id: artifact.id, kind: 'classification', label: '日志分类结果' })}
        </>
      }
    />
  )
}
