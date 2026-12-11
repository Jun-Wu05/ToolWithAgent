import type { useConversationSession } from '../useConversationSession'
import type { useResourceWorkspace } from '../useResourceWorkspace'
import type { useSendResolution } from '../useSendResolution'
import type { useEditingGuard } from '../useSendResolution'
import type { Conversation, FieldMappingArtifact } from '../../api'
import { MappingSummaryCard } from '../../ConversationMappingSummary'

type SessionApi = ReturnType<typeof useConversationSession>
type ResourceApi = ReturnType<typeof useResourceWorkspace>
type EditingGuardApi = ReturnType<typeof useEditingGuard>

// O15 #524：自 App.tsx 原样外移（JSX 与文案不变），依赖改为显式入参，不再隐式捕获闭包。
export function mappingSummary(
  deps: {
    conversation: Conversation | null
    identity: SessionApi['identity']
    activeId: SessionApi['activeId']
    draftChanged: SessionApi['draftChanged']
    pendingChanged: EditingGuardApi['pendingChanged']
    resource: Pick<
      ResourceApi,
      'setMappingId' | 'setMappingDraftId' | 'resourceTrigger' | 'openArtifact' | 'downloadMapping' | 'downloadId' | 'downloadError'
    >
  },
  artifact: FieldMappingArtifact,
) {
  const { conversation, identity, activeId, draftChanged, pendingChanged, resource } = deps
  const draft = conversation?.drafts?.find(item => item.base_artifact_id === artifact.id && ['active', 'applying'].includes(item.status))
  return (
    <MappingSummaryCard
      key={identity?.id + ':' + activeId + ':' + artifact.id}
      artifact={artifact}
      editable={identity?.role === 'user'}
      draftId={draft?.id}
      draftSummary={draft}
      onDraftChange={draftChanged}
      onPendingChange={pendingChanged}
      onOpenFull={() => {
        if (resource.setMappingId(artifact.id)) {
          resource.setMappingDraftId(undefined)
          resource.resourceTrigger.current = document.getElementById('mapping-' + artifact.id)?.querySelector('button') || null
        }
      }}
      onOpenDrawer={() => void resource.openArtifact(artifact)}
      onDownload={() => void resource.downloadMapping(artifact.id)}
      downloading={resource.downloadId === artifact.id}
      downloadError={resource.downloadError?.id === artifact.id ? resource.downloadError.message : ''}
    />
  )
}
