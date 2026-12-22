// notices: why the reply can't wake an Orca bot it mentions.
export type ConnectorReply = { status: 'posted' | 'queued'; place?: string; notices?: string[] }

export type BotReplyResult = {
  reacted?: string
  reply?: ConnectorReply
}

export function formatReply(reply: ConnectorReply): string {
  const place = reply.place ?? 'the thread'
  return [
    reply.status === 'posted'
      ? `Posted to ${place}.`
      : `Sent; Orca Cloud will post it to ${place}.`,
    ...(reply.notices ?? [])
  ].join('\n')
}
