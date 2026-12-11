import type { useConversationActions } from '../useConversationActions'
import type { Message, Run } from '../../api'
import type { MappingSource } from '../types'
import { MappingForm } from '../MappingForm'

type ActionsApi = ReturnType<typeof useConversationActions>

// 数据源字段补充提示（paramPrompt）：由 App.tsx 装配后传入，渲染保持原样。
export interface ParamPrompt {
  message: Message
  run: Run
  source: MappingSource
}

// O15 #524：自 App.tsx 原样外移（JSX 与文案不变），依赖改为显式入参，不再隐式捕获闭包。
export function paramsForm(
  deps: {
    paramPrompt: ParamPrompt | null
    actions: Pick<ActionsApi, 'actionBusy' | 'submitInlineMapping' | 'setDismissedParamRuns'>
  },
  message: Message,
) {
  const { paramPrompt, actions } = deps
  if (!paramPrompt || paramPrompt.message.id !== message.id) return null
  return (
    <div className="params-form-card" role="group" aria-label="补充标准字段映射参数">
      <span className="params-form-tag">需要你补充</span>
      <MappingForm
        source={paramPrompt.source}
        submitting={actions.actionBusy === paramPrompt.source.id}
        onSubmit={fields => actions.submitInlineMapping(paramPrompt.source, fields)}
        onCancel={() => actions.setDismissedParamRuns(current => [...current, paramPrompt.run.id])}
      />
    </div>
  )
}
