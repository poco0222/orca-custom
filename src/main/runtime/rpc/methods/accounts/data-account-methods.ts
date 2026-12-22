import type { ManagedDataAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { rejectRetiredProvider } from '../../../../providers/accounts/retired-provider'
import {
  AddDataAccountParams,
  RemoveDataAccountParams,
  SelectDataAccountParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { defineMethod, notShared } from '../../core'

// OpenCode and Devin saved profiles.
export const DATA_ACCOUNT_METHODS = [
  defineMethod({
    name: 'accounts.listData',
    ...notShared('workspace'),
    params: null,
    handler: async (_, { runtime }) => runtime.getDataAccountsSnapshot()
  }),
  defineMethod({
    name: 'accounts.addDataFromHome',
    ...notShared('accounts-admin'),
    params: AddDataAccountParams,
    handler: async (): Promise<ManagedDataAccountsState> => rejectRetiredProvider()
  }),
  defineMethod({
    name: 'accounts.selectData',
    ...notShared('accounts-admin'),
    params: SelectDataAccountParams,
    handler: async (): Promise<ManagedDataAccountsState> => rejectRetiredProvider()
  }),
  defineMethod({
    name: 'accounts.removeData',
    ...notShared('accounts-admin'),
    params: RemoveDataAccountParams,
    handler: async (params, { runtime }) =>
      runtime.removeDataAccount(params.provider, params.accountId)
  })
]
