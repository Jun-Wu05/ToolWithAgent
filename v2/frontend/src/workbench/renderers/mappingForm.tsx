import type { useConversationActions } from '../useConversationActions'
import type { useResourceWorkspace } from '../useResourceWorkspace'
import type { MappingSource } from '../types'
import { MappingForm } from '../MappingForm'

type ActionsApi = ReturnType<typeof useConversationActions>
type ResourceApi = ReturnType<typeof useResourceWorkspace>

// O15 #524：自 App.tsx 原样外移（JSX 与文案不变），依赖改为显式入参，不再隐式捕获闭包。
export function mappingForm(
  deps: {
    actions: Pick<ActionsApi, 'actionBusy' | 'startMapping'>
    resource: Pick<ResourceApi, 'mappingSource' | 'setMappingSource'>
  },
  source: MappingSource,
) {
  const { actions, resource } = deps
  return (
    resource.mappingSource?.id === source.id &&
    resource.mappingSource.kind === source.kind && (
      <MappingForm key={source.id} source={source} submitting={!!actions.actionBusy} onSubmit={actions.startMapping} onCancel={() => resource.setMappingSource(null)} />
    )
  )
}
