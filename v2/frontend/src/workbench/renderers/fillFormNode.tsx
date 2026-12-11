import type { useConversationSession } from '../useConversationSession'
import type { useResourceWorkspace } from '../useResourceWorkspace'
import type { Conversation } from '../../api'
import { BusinessOperations } from '../../BusinessWorkspace'

type SessionApi = ReturnType<typeof useConversationSession>
type ResourceApi = ReturnType<typeof useResourceWorkspace>

// O15 #524：自 App.tsx 原样外移（JSX 与文案不变），依赖改为显式入参，不再隐式捕获闭包。
export function fillFormNode(
  deps: {
    conversation: Conversation | null
    activeId: SessionApi['activeId']
    selectConversation: SessionApi['selectConversation']
    resource: Pick<ResourceApi, 'fillFrom' | 'setFillFrom'>
  },
) {
  const { conversation, activeId, selectConversation, resource } = deps
  return conversation && resource.fillFrom ? (
    <div className="params-form-card" role="group" aria-label="填充值映射参数">
      <span className="params-form-tag">选择目标配置与字段后开始填充</span>
      <BusinessOperations
        conversation={conversation}
        preset="fill"
        onDone={async () => {
          resource.setFillFrom(null)
          if (activeId) await selectConversation(activeId)
        }}
        onCancel={() => resource.setFillFrom(null)}
      />
    </div>
  ) : null
}
