import type { useConversationSession } from '../useConversationSession'
import type { useResourceWorkspace } from '../useResourceWorkspace'
import type { Artifact } from '../../api'
import { businessName } from '../../BusinessWorkspace'
import { EnumResultCard } from '../../EnumResultTable'
import { ResultCard } from '../../VisualPrimitives'

type SessionApi = ReturnType<typeof useConversationSession>
type ResourceApi = ReturnType<typeof useResourceWorkspace>

// O15 #524：自 App.tsx 原样外移（JSX 与文案不变），依赖改为显式入参，不再隐式捕获闭包。
export function businessCard(
  deps: {
    identity: SessionApi['identity']
    activeId: SessionApi['activeId']
    resource: Pick<ResourceApi, 'openArtifact' | 'downloadMapping' | 'downloadId' | 'downloadError'>
  },
  artifact: Artifact,
) {
  const { identity, activeId, resource } = deps
  return artifact.kind === 'enum_values' || artifact.kind === 'threat_mapping' ? (
    <EnumResultCard
      key={identity?.id + ':' + activeId + ':' + artifact.id}
      artifact={artifact}
      identityKey={identity?.id + ':' + activeId}
      onOpen={() => void resource.openArtifact(artifact)}
      onDownload={() => void resource.downloadMapping(artifact.id)}
      downloading={!!resource.downloadId}
      error={resource.downloadError?.id === artifact.id ? resource.downloadError.message : undefined}
    />
  ) : (
    <ResultCard
      className="ledger-row"
      key={artifact.id}
      label={businessName(artifact.kind) + '结果'}
      title={businessName(artifact.kind) + '结果'}
      actions={
        <>
          <button className="button-primary" onClick={() => void resource.openArtifact(artifact)}>查看产物</button>
          <button className="button-secondary" onClick={() => void resource.downloadMapping(artifact.id)} disabled={!!resource.downloadId}>下载产物</button>
        </>
      }
    >
      {artifact.kind === 'config_export' && (
        <p>{artifact.item_count ?? (typeof artifact.summary?.item_count === 'number' ? artifact.summary.item_count : 0)} 项</p>
      )}
      {'current' in artifact && !artifact.current && <p className="mapping-warning">历史结果，可查看和下载。</p>}
      {resource.downloadError?.id === artifact.id && <p className="mapping-error" role="alert">{resource.downloadError.message}</p>}
    </ResultCard>
  )
}
