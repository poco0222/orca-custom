import { Text, View } from 'react-native'
import {
  planDocumentChecklist,
  planStepLabelMarkdown
} from '../../../../../../src/shared/native-chat/input/task-lists/native-chat-plan-checklist'
import { useThemedStyles } from '../../../../theme/themed-styles'
import { MobileNativeChatChecklist } from '../../input/tasks/MobileNativeChatTaskList'
import { MobileNativeChatMarkdown } from '../message-content/MobileNativeChatMarkdown'
import { mobileNativeChatNoticeStylesSheet } from './mobile-native-chat-notice-styles'

export function MobileNativeChatPlanCard({
  title,
  text,
  fontScale,
  onLongPress
}: {
  title: string
  text: string
  fontScale: number
  onLongPress?: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(mobileNativeChatNoticeStylesSheet)
  const checklist = planDocumentChecklist(text)
  const planMarkdown = (content: string): React.JSX.Element => (
    <MobileNativeChatMarkdown
      content={content}
      rangeSelectable
      textScale={fontScale}
      onLongPress={onLongPress}
    />
  )
  return (
    <View style={styles.card}>
      <Text style={styles.planTitle}>{title}</Text>
      {checklist ? (
        <MobileNativeChatChecklist
          list={checklist}
          renderLabel={(label) => planMarkdown(planStepLabelMarkdown(label))}
          fontScale={fontScale}
        />
      ) : (
        planMarkdown(text)
      )}
    </View>
  )
}
