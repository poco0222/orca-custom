import type { z } from 'zod'
import type { RPC_PARAMS_BY_METHOD } from '../../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import type { RpcSendInput } from '../../../../src/shared/rpc-contract/rpc-send-params'
import type {
  SharedBotsPhoneAnswerParams,
  SharedBotsPhoneProvisionParams
} from '../../../../src/shared/bots/bot-share-phone'
import type {
  ComposioApp,
  ComposioApps,
  ComposioBot,
  ComposioConnect,
  ComposioDisconnect,
  ComposioEventsByHand,
  ComposioEventsSetUp,
  ComposioEventsStatus,
  ComposioKeyDeclined,
  ComposioSetKey
} from '../../../../src/shared/rpc-contract/bots-composio-params'
import type {
  BotLinearDefaultBot,
  BotLinearMembers,
  BotLinearWorkspace,
  BotSlackBot,
  BotSlackGrant,
  BotSlackMembers,
  BotSlackPostAs,
  BotSlackSetUp
} from '../../../../src/shared/rpc-contract/bots-connector-setup-params'
import type {
  BotAccessDecide,
  BotAccessRedeem
} from '../../../../src/shared/rpc-contract/bots-lifecycle-params'
import type {
  BotSharePartView,
  BotSharePrepare,
  BotSharePublish,
  BotShareReviewParams
} from '../../../../src/shared/rpc-contract/bots-share-params'
import type {
  ConnectorSlackMirrorPost,
  ConnectorSlackMirrorSet,
  ConnectorSlackMirrorStatus
} from '../../../../src/shared/rpc-contract/connectors/connector-params'
import type {
  GoogleBotAccessSetParams,
  GoogleClientExportParams,
  GoogleClientImportParams,
  GoogleDefaultSetParams,
  GoogleDisconnectParams,
  GoogleFinishSignInParams,
  GoogleSignInFlowParams,
  GoogleSignInStartParams,
  GoogleSignInWaitParams,
  GoogleStatusParams
} from '../../../../src/shared/rpc-contract/google-params'
import type {
  GoogleSetupAnswer,
  GoogleSetupRead,
  GoogleSetupStart
} from '../../../../src/shared/rpc-contract/google-setup-params'
import type {
  Connect,
  IssueKey,
  ListIssues,
  SearchIssues
} from '../../../../src/shared/rpc-contract/jira/jira-params'
import type { ListIssues as ListIssuesOfLinearIssueListParams } from '../../../../src/shared/rpc-contract/linear/linear-issue-list-params'
import type {
  Connect as ConnectOfLinearParams,
  CreateIssue as CreateIssueOfLinearParams,
  IssueComment as IssueCommentOfLinearParams,
  IssueId,
  IssueUpdate as IssueUpdateOfLinearParams,
  LinearIssueCommentsParams,
  SearchIssues as SearchIssuesOfLinearParams,
  SelectWorkspace,
  TeamId,
  WorkspaceSelection
} from '../../../../src/shared/rpc-contract/linear/linear-params'
import type {
  AddIssueComment,
  AddMRComment,
  CreateIssue as CreateIssueOfGitlabParams,
  JobTrace,
  MergeMr,
  RepoSelector as RepoSelectorOfGitlabParams,
  ResolveMRDiscussion,
  RetryJob,
  UpdateIssue as UpdateIssueOfGitlabParams,
  UpdateMr,
  UpdateMrReviewers,
  UpdateMrState,
  WorkItemByPath,
  WorkItemDetails as WorkItemDetailsOfGitlabParams,
  WorkItemsList as WorkItemsListOfGitlabParams
} from '../../../../src/shared/rpc-contract/source-control/gitlab-params'

// Keep the archived client's wire types without registering its retired methods on desktop.
type MobileRpcSchemas = typeof RPC_PARAMS_BY_METHOD & {
  'bots.access.decide': typeof BotAccessDecide
  'bots.access.list': null
  'bots.access.redeem': typeof BotAccessRedeem
  'bots.composio.add': typeof ComposioBot
  'bots.composio.app': typeof ComposioApp
  'bots.composio.apps': typeof ComposioApps
  'bots.composio.cancelConnect': typeof ComposioApp
  'bots.composio.connect': typeof ComposioConnect
  'bots.composio.connections': typeof ComposioBot
  'bots.composio.declineKey': typeof ComposioKeyDeclined
  'bots.composio.disconnect': typeof ComposioDisconnect
  'bots.composio.eventsByHand': typeof ComposioEventsByHand
  'bots.composio.eventsStatus': typeof ComposioEventsStatus
  'bots.composio.setKey': typeof ComposioSetKey
  'bots.composio.setUpEvents': typeof ComposioEventsSetUp
  'bots.composio.status': typeof ComposioBot
  'bots.googleSetup.answer': typeof GoogleSetupAnswer
  'bots.googleSetup.read': typeof GoogleSetupRead
  'bots.googleSetup.start': typeof GoogleSetupStart
  'bots.linear.members': typeof BotLinearMembers
  'bots.linear.setDefaultBot': typeof BotLinearDefaultBot
  'bots.linear.state': null
  'bots.linear.unlink': typeof BotLinearWorkspace
  'bots.share.prepare': typeof BotSharePrepare
  'bots.share.publish': typeof BotSharePublish
  'bots.share.review': typeof BotShareReviewParams
  'bots.share.view': typeof BotSharePartView
  'bots.slack.members': typeof BotSlackMembers
  'bots.slack.remove': typeof BotSlackBot
  'bots.slack.saveGrant': typeof BotSlackGrant
  'bots.slack.setPostAs': typeof BotSlackPostAs
  'bots.slack.setUpApp': typeof BotSlackSetUp
  'bots.slack.state': typeof BotSlackBot
  'connector.slackMirror.post': typeof ConnectorSlackMirrorPost
  'connector.slackMirror.set': typeof ConnectorSlackMirrorSet
  'connector.slackMirror.status': typeof ConnectorSlackMirrorStatus
  'gitlab.addIssueComment': typeof AddIssueComment
  'gitlab.addMRComment': typeof AddMRComment
  'gitlab.createIssue': typeof CreateIssueOfGitlabParams
  'gitlab.jobTrace': typeof JobTrace
  'gitlab.listAssignableUsers': typeof RepoSelectorOfGitlabParams
  'gitlab.listWorkItems': typeof WorkItemsListOfGitlabParams
  'gitlab.mergeMR': typeof MergeMr
  'gitlab.resolveMRDiscussion': typeof ResolveMRDiscussion
  'gitlab.retryJob': typeof RetryJob
  'gitlab.todos': typeof RepoSelectorOfGitlabParams
  'gitlab.updateIssue': typeof UpdateIssueOfGitlabParams
  'gitlab.updateMR': typeof UpdateMr
  'gitlab.updateMRReviewers': typeof UpdateMrReviewers
  'gitlab.updateMRState': typeof UpdateMrState
  'gitlab.workItemByPath': typeof WorkItemByPath
  'gitlab.workItemDetails': typeof WorkItemDetailsOfGitlabParams
  'google.bot.set': typeof GoogleBotAccessSetParams
  'google.client.export': typeof GoogleClientExportParams
  'google.client.import': typeof GoogleClientImportParams
  'google.default.set': typeof GoogleDefaultSetParams
  'google.disconnect': typeof GoogleDisconnectParams
  'google.finishSignIn': typeof GoogleFinishSignInParams
  'google.signIn.cancel': typeof GoogleSignInFlowParams
  'google.signIn.start': typeof GoogleSignInStartParams
  'google.signIn.wait': typeof GoogleSignInWaitParams
  'google.status': typeof GoogleStatusParams
  'jira.connect': typeof Connect
  'jira.getIssue': typeof IssueKey
  'jira.issueComments': typeof IssueKey
  'jira.listIssues': typeof ListIssues
  'jira.searchIssues': typeof SearchIssues
  'jira.status': null
  'linear.addIssueComment': typeof IssueCommentOfLinearParams
  'linear.connect': typeof ConnectOfLinearParams
  'linear.createIssue': typeof CreateIssueOfLinearParams
  'linear.getIssue': typeof IssueId
  'linear.issueComments': typeof LinearIssueCommentsParams
  'linear.listIssues': typeof ListIssuesOfLinearIssueListParams
  'linear.listTeams': typeof WorkspaceSelection
  'linear.searchIssues': typeof SearchIssuesOfLinearParams
  'linear.selectWorkspace': typeof SelectWorkspace
  'linear.status': null
  'linear.teamStates': typeof TeamId
  'linear.updateIssue': typeof IssueUpdateOfLinearParams
  'sharedBots.phone.accept': typeof SharedBotsPhoneAnswerParams
  'sharedBots.phone.list': null
  'sharedBots.phone.provision': typeof SharedBotsPhoneProvisionParams
}

export type RpcMethodName = keyof MobileRpcSchemas

export type RpcParams<Method extends RpcMethodName> = MobileRpcSchemas[Method] extends z.ZodType
  ? z.output<MobileRpcSchemas[Method]>
  : void

export type RpcSendParams<Method extends RpcMethodName> = MobileRpcSchemas[Method] extends z.ZodType
  ? RpcSendInput<MobileRpcSchemas[Method]>
  : void
