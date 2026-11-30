import type { Profile } from '../types/auth.ts'
import { supabase } from '../lib/supabase.ts'

export type DirectMessageReaction = { emoji: string; count: number; mine: boolean }

export type DirectMessage = {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  created_at: string
  edited_at: string | null
  deleted_at: string | null
  reply_to_id: string | null
  reply_to_body: string | null
  attachment_path: string | null
  attachment_mime: string | null
  attachment_name: string | null
  attachment_size: number | null
  sender: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>
  reactions: DirectMessageReaction[]
}

export type DirectConversation = {
  id: string
  updated_at: string
  is_group: boolean
  title: string | null
  participants: Array<Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>>
  player: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url' | 'banner_url' | 'bio' | 'created_at'>
  friend_since: string | null
  nickname: string | null
  muted_until: string | null
  last_message: DirectMessage | null
}

export type DirectMessageSearchHit = {
  id: string
  conversation_id: string
  body: string
  created_at: string
}

export type DirectMessageNotificationPreview = {
  conversationId: string
  body: string
  attachment: boolean
  deleted: boolean
}

type ConversationRow = { id: string; user_one_id: string; user_two_id: string; updated_at: string; conversation_type?: 'direct' | 'group'; title?: string | null }
type MessageRow = Omit<DirectMessage, 'sender' | 'reactions' | 'reply_to_body'> & {
  sender: DirectMessage['sender'] | DirectMessage['sender'][]
}

const BUCKET = 'apx-message-attachments'
const IMAGE_MAX_BYTES = 10 * 1024 * 1024
const VIDEO_MAX_BYTES = 100 * 1024 * 1024
const FILE_MAX_BYTES = 25 * 1024 * 1024
function client() {
  if (!supabase) throw new Error('APX is not connected to Supabase. Check the local environment configuration.')
  return supabase
}

function handleError(error: { code?: string; message: string }, context: string): never {
  if ((error.code === 'PGRST202' || error.code === 'PGRST204' || error.code === 'PGRST205' || error.code === '42703' || error.code === '42P01')
    && /group|conversation_type|conversation_members|create_apx_group/i.test(error.message)) {
    throw new Error('Group chats are not configured yet. Review and apply the APX group conversations migration.')
  }
  if ((error.code === '42P01' || error.code === 'PGRST205') && /apx_direct_(conversation_preferences|message_pins)/i.test(error.message)) {
    throw new Error('Chat settings are not configured yet. Review and apply the APX chat preferences migration.')
  }
  if (error.code === '42P01' || error.code === 'PGRST205') {
    throw new Error('Direct messaging is not configured yet. Review and apply the APX Direct Messaging migration.')
  }
  if (error.code === '42501') throw new Error(error.message || 'Messaging is unavailable for this player.')
  throw new Error(`${context}: ${error.message}`)
}

function normalizePlayer(player: DirectMessage['sender'] | DirectMessage['sender'][] | null) {
  return Array.isArray(player) ? player[0] : player
}

export async function loadDirectConversations(userId: string): Promise<DirectConversation[]> {
  const db = client()
  let [left, right, memberships] = await Promise.all([
    db.from('apx_direct_conversations').select('id,user_one_id,user_two_id,updated_at,conversation_type,title').eq('user_one_id', userId),
    db.from('apx_direct_conversations').select('id,user_one_id,user_two_id,updated_at,conversation_type,title').eq('user_two_id', userId),
    db.from('apx_direct_conversation_members').select('conversation_id,user_id').eq('user_id', userId),
  ])
  const missingGroupSchema = [left.error, right.error, memberships.error].some((error) =>
    error && ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code ?? '')
    && /apx_direct_conversation_members|conversation_type|title/i.test(error.message),
  )
  if (missingGroupSchema) {
    const [legacyLeft, legacyRight] = await Promise.all([
      db.from('apx_direct_conversations').select('id,user_one_id,user_two_id,updated_at').eq('user_one_id', userId),
      db.from('apx_direct_conversations').select('id,user_one_id,user_two_id,updated_at').eq('user_two_id', userId),
    ])
    left = legacyLeft as typeof left
    right = legacyRight as typeof right
    memberships = { data: [], error: null } as unknown as typeof memberships
  }
  if (left.error) handleError(left.error, 'Could not load conversations')
  if (right.error) handleError(right.error, 'Could not load conversations')
  const groupIds = (memberships.data ?? []).map((row) => row.conversation_id)
  if (memberships.error && memberships.error.code !== '42P01' && memberships.error.code !== 'PGRST205') handleError(memberships.error, 'Could not load group conversations')
  const groupsResult = groupIds.length
    ? await db.from('apx_direct_conversations').select('id,user_one_id,user_two_id,updated_at,conversation_type,title').in('id', groupIds).eq('conversation_type', 'group')
    : { data: [], error: null }
  if (groupsResult.error) handleError(groupsResult.error, 'Could not load group conversations')
  const rows = [...(left.data ?? []), ...(right.data ?? []), ...(groupsResult.data ?? [])] as ConversationRow[]
  const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()]
  uniqueRows.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  if (!uniqueRows.length) return []

  const directRows = uniqueRows.filter((row) => row.conversation_type !== 'group')
  const otherIds = directRows.map((row) => row.user_one_id === userId ? row.user_two_id : row.user_one_id)
  const conversationIds = uniqueRows.map((row) => row.id)
  const groupParticipantRows = groupIds.length
    ? await db.from('apx_direct_conversation_members').select('conversation_id,user_id').in('conversation_id', groupIds)
    : { data: [], error: null }
  if (groupParticipantRows.error) handleError(groupParticipantRows.error, 'Could not load group members')
  const groupOtherIds = [...new Set((groupParticipantRows.data ?? []).map((row) => row.user_id).filter((id) => id !== userId))]
  const [extendedPlayers, messages, friendshipsAsFirst, friendshipsAsSecond] = await Promise.all([
    db.from('profiles').select('id,username,display_name,avatar_url,banner_url,bio,created_at').in('id', [...new Set([...otherIds, ...groupOtherIds])]),
    db.from('apx_direct_messages')
      .select('id,conversation_id,sender_id,body,created_at,edited_at,deleted_at,reply_to_id,attachment_path,attachment_mime,attachment_name,attachment_size,sender:profiles!apx_direct_messages_sender_id_fkey(id,username,display_name,avatar_url)')
      .in('conversation_id', conversationIds).order('created_at', { ascending: false }),
    otherIds.length ? db.from('friendships').select('user_one_id,user_two_id,created_at').eq('user_one_id', userId).in('user_two_id', otherIds) : Promise.resolve({ data: [], error: null }),
    otherIds.length ? db.from('friendships').select('user_one_id,user_two_id,created_at').eq('user_two_id', userId).in('user_one_id', otherIds) : Promise.resolve({ data: [], error: null }),
  ])
  let playerRows: Array<Record<string, unknown>> = (extendedPlayers.data ?? []) as unknown as Array<Record<string, unknown>>
  let playerError = extendedPlayers.error
  if (playerError && /banner_url|bio/i.test(playerError.message)) {
    const fallbackPlayers = await db.from('profiles').select('id,username,display_name,avatar_url,created_at').in('id', otherIds)
    playerRows = (fallbackPlayers.data ?? []) as unknown as Array<Record<string, unknown>>
    playerError = fallbackPlayers.error
  }
  if (playerError) handleError(playerError, 'Could not load conversation players')
  if (messages.error) handleError(messages.error, 'Could not load recent messages')
  if (friendshipsAsFirst.error) handleError(friendshipsAsFirst.error, 'Could not load friendship details')
  if (friendshipsAsSecond.error) handleError(friendshipsAsSecond.error, 'Could not load friendship details')
  const preferencesResult = await db.from('apx_direct_conversation_preferences')
    .select('conversation_id,nickname,muted_until,hidden_at').eq('user_id', userId).in('conversation_id', conversationIds)
  let preferenceRows: { conversation_id: string; nickname: string | null; muted_until: string | null; hidden_at: string | null }[] = []
  if (preferencesResult.error) {
    if (preferencesResult.error.code !== '42P01' && preferencesResult.error.code !== 'PGRST205') {
      handleError(preferencesResult.error, 'Could not load conversation preferences')
    }
  } else {
    preferenceRows = (preferencesResult.data ?? []) as typeof preferenceRows
  }
  const playersById = new Map(playerRows.map((player) => [player.id as string, {
    ...player,
    banner_url: 'banner_url' in player ? player.banner_url : null,
    bio: 'bio' in player ? player.bio : null,
  } as DirectConversation['player']]))
  const friendSinceByPlayerId = new Map<string, string>()
  for (const friendship of [...(friendshipsAsFirst.data ?? []), ...(friendshipsAsSecond.data ?? [])]) {
    const otherUserId = friendship.user_one_id === userId ? friendship.user_two_id : friendship.user_one_id
    friendSinceByPlayerId.set(otherUserId, friendship.created_at)
  }
  const preferencesByConversationId = new Map(preferenceRows.map((preference) => [preference.conversation_id, preference]))
  const latestByConversation = new Map<string, DirectMessage>()
  for (const row of (messages.data ?? []) as unknown as MessageRow[]) {
    if (latestByConversation.has(row.conversation_id)) continue
    const sender = normalizePlayer(row.sender)
    if (!sender) continue
    latestByConversation.set(row.conversation_id, {
      ...row,
      sender,
      reply_to_body: null,
      reactions: [],
    })
  }
  return uniqueRows.flatMap<DirectConversation>((row) => {
    if (row.conversation_type === 'group') {
      const participants = (groupParticipantRows.data ?? [])
        .filter((member) => member.conversation_id === row.id)
        .map((member) => playersById.get(member.user_id))
        .filter((player): player is NonNullable<typeof player> => Boolean(player))
      const preference = preferencesByConversationId.get(row.id)
      if (preference?.hidden_at || !participants.length) return []
      return [{
        id: row.id,
        updated_at: row.updated_at,
        is_group: true,
        title: row.title ?? null,
        participants,
        player: { ...participants[0], banner_url: null, bio: null, created_at: new Date().toISOString() },
        friend_since: null,
        nickname: null,
        muted_until: preference?.muted_until ?? null,
        last_message: latestByConversation.get(row.id) ?? null,
      }]
    }
    const playerId = row.user_one_id === userId ? row.user_two_id : row.user_one_id
    const player = playersById.get(playerId)
    const preference = preferencesByConversationId.get(row.id)
    return player && !preference?.hidden_at ? [{
      id: row.id,
      updated_at: row.updated_at,
      is_group: false,
      title: null,
      participants: player ? [player] : [],
      player,
      friend_since: friendSinceByPlayerId.get(playerId) ?? null,
      nickname: preference?.nickname ?? null,
      muted_until: preference?.muted_until ?? null,
      last_message: latestByConversation.get(row.id) ?? null,
    }] : []
  })
}

/** Nicknames are read only from the signed-in user's own conversation settings. */
export async function loadDirectConversationNicknames(userId: string): Promise<Record<string, string>> {
  const db = client()
  const [left, right] = await Promise.all([
    db.from('apx_direct_conversations').select('id,user_one_id,user_two_id').eq('user_one_id', userId),
    db.from('apx_direct_conversations').select('id,user_one_id,user_two_id').eq('user_two_id', userId),
  ])
  if (left.error) handleError(left.error, 'Could not load conversation names')
  if (right.error) handleError(right.error, 'Could not load conversation names')
  const conversations = [...(left.data ?? []), ...(right.data ?? [])]
  if (!conversations.length) return {}

  const { data, error } = await db.from('apx_direct_conversation_preferences')
    .select('conversation_id,nickname')
    .eq('user_id', userId)
    .in('conversation_id', conversations.map((conversation) => conversation.id))
    .not('nickname', 'is', null)
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return {}
    handleError(error, 'Could not load conversation names')
  }
  const namesByConversationId = new Map((data ?? []).map((preference) => [preference.conversation_id, preference.nickname]))
  return Object.fromEntries(conversations.flatMap((conversation) => {
    const playerId = conversation.user_one_id === userId ? conversation.user_two_id : conversation.user_one_id
    const nickname = namesByConversationId.get(conversation.id)?.trim()
    return nickname ? [[playerId, nickname]] : []
  }))
}

export async function saveDirectConversationPreferences(input: {
  conversationId: string
  userId: string
  nickname: string | null
  mutedUntil: string | null
}) {
  const nickname = input.nickname?.trim() || null
  if (nickname && nickname.length > 32) throw new Error('Nicknames can be up to 32 characters.')
  await updateOrInsertOwnConversationPreference(input.userId, input.conversationId, {
    nickname,
    muted_until: input.mutedUntil,
  }, 'Could not save conversation settings')
}

type ConversationPreferenceFields = {
  nickname?: string | null
  muted_until?: string | null
  hidden_at?: string | null
}

async function updateOrInsertOwnConversationPreference(
  userId: string,
  conversationId: string,
  fields: ConversationPreferenceFields,
  context: string,
): Promise<void> {
  const db = client()
  const updateExisting = () => db.from('apx_direct_conversation_preferences')
    .update(fields)
    .eq('user_id', userId)
    .eq('conversation_id', conversationId)
    .select('conversation_id')
    .maybeSingle()

  const { data, error } = await updateExisting()
  if (error) handleError(error, context)
  if (data) return

  const { error: insertError } = await db.from('apx_direct_conversation_preferences').insert({
    user_id: userId,
    conversation_id: conversationId,
    ...fields,
  })
  if (!insertError) return
  if (insertError.code === '23505') {
    const retry = await updateExisting()
    if (!retry.error && retry.data) return
    if (retry.error) handleError(retry.error, context)
  }
  handleError(insertError, context)
}

export async function hideDirectConversationsForUser(userId: string, conversationIds: string[]): Promise<void> {
  if (!conversationIds.length) return
  const db = client()
  const now = new Date().toISOString()
  const { data: existing, error: selectError } = await db.from('apx_direct_conversation_preferences')
    .select('conversation_id').eq('user_id', userId).in('conversation_id', conversationIds)
  if (selectError) handleError(selectError, 'Could not remove conversations from your inbox')
  const existingIds = (existing ?? []).map((row) => row.conversation_id)
  const existingSet = new Set(existingIds)
  const missingIds = conversationIds.filter((id) => !existingSet.has(id))

  if (existingIds.length) {
    const { error } = await db.from('apx_direct_conversation_preferences')
      .update({ hidden_at: now }).eq('user_id', userId).in('conversation_id', existingIds)
    if (error) handleError(error, 'Could not remove conversations from your inbox')
  }
  if (missingIds.length) {
    const { error } = await db.from('apx_direct_conversation_preferences').insert(
      missingIds.map((conversationId) => ({ user_id: userId, conversation_id: conversationId, hidden_at: now })),
    )
    if (error?.code === '23505') {
      const { error: retryError } = await db.from('apx_direct_conversation_preferences')
        .update({ hidden_at: now }).eq('user_id', userId).in('conversation_id', missingIds)
      if (retryError) handleError(retryError, 'Could not remove conversations from your inbox')
    } else if (error) {
      handleError(error, 'Could not remove conversations from your inbox')
    }
  }
}

export async function loadUnreadDirectConversationIds(userId: string): Promise<string[]> {
  const db = client()
  const { data: notifications, error } = await db.from('apx_notifications')
    .select('event_id').eq('recipient_id', userId).eq('kind', 'message').is('read_at', null).is('dismissed_at', null)
  if (error) handleError(error, 'Could not load unread messages')
  const messageIds = [...new Set((notifications ?? []).map((row) => row.event_id))]
  if (!messageIds.length) return []
  const { data: messages, error: messagesError } = await db.from('apx_direct_messages')
    .select('id,conversation_id,sender_id').in('id', messageIds).neq('sender_id', userId)
  if (messagesError) handleError(messagesError, 'Could not load unread conversations')
  return [...new Set((messages ?? []).map((row) => row.conversation_id))]
}

/** Load a message for an in-app notification preview. Supabase RLS limits
 * this query to a participant in the conversation. */
export async function loadDirectMessageNotificationPreview(messageId: string): Promise<DirectMessageNotificationPreview | null> {
  const { data, error } = await client().from('apx_direct_messages')
    .select('conversation_id,body,attachment_path,deleted_at')
    .eq('id', messageId)
    .maybeSingle()
  if (error) handleError(error, 'Could not load message preview')
  if (!data) return null
  return {
    conversationId: data.conversation_id,
    body: data.body,
    attachment: Boolean(data.attachment_path),
    deleted: Boolean(data.deleted_at),
  }
}

export async function markDirectConversationRead(userId: string, conversationId: string): Promise<void> {
  const db = client()
  const { data: messages, error: messagesError } = await db.from('apx_direct_messages')
    .select('id').eq('conversation_id', conversationId).neq('sender_id', userId)
  if (messagesError) handleError(messagesError, 'Could not mark conversation as read')
  const messageIds = (messages ?? []).map((row) => row.id)
  if (!messageIds.length) return
  const { error } = await db.from('apx_notifications').update({ read_at: new Date().toISOString() })
    .eq('recipient_id', userId).eq('kind', 'message').in('event_id', messageIds).is('read_at', null)
  if (error) handleError(error, 'Could not mark conversation as read')
}

export async function loadPinnedDirectMessageIds(userId: string, conversationId: string): Promise<string[]> {
  const { data, error } = await client().from('apx_direct_message_pins')
    .select('message_id').eq('user_id', userId).eq('conversation_id', conversationId).order('created_at', { ascending: false })
  if (error) handleError(error, 'Could not load pinned messages')
  return (data ?? []).map((row) => row.message_id)
}

export async function setDirectMessagePinned(input: { userId: string; conversationId: string; messageId: string; pinned: boolean }) {
  const db = client()
  const result = input.pinned
    ? await db.from('apx_direct_message_pins').insert({ user_id: input.userId, conversation_id: input.conversationId, message_id: input.messageId })
    : await db.from('apx_direct_message_pins').delete().eq('user_id', input.userId).eq('conversation_id', input.conversationId).eq('message_id', input.messageId)
  if (result.error) handleError(result.error, input.pinned ? 'Could not pin message' : 'Could not unpin message')
}

export async function loadDirectMessages(conversationId: string, currentUserId: string): Promise<DirectMessage[]> {
  const db = client()
  const { data, error } = await db.from('apx_direct_messages')
    .select('id,conversation_id,sender_id,body,created_at,edited_at,deleted_at,reply_to_id,attachment_path,attachment_mime,attachment_name,attachment_size,sender:profiles!apx_direct_messages_sender_id_fkey(id,username,display_name,avatar_url)')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(500)
  if (error) handleError(error, 'Could not load messages')
  const rows = (data ?? []).reverse() as unknown as MessageRow[]
  const replyIds = [...new Set(rows.map((row) => row.reply_to_id).filter((id): id is string => Boolean(id)))]
  const [reactions, replies] = await Promise.all([
    rows.length
      ? db.from('apx_direct_message_reactions').select('message_id,user_id,emoji').in('message_id', rows.map((row) => row.id))
      : Promise.resolve({ data: [], error: null }),
    replyIds.length
      ? db.from('apx_direct_messages').select('id,body,deleted_at').in('id', replyIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (reactions.error) handleError(reactions.error, 'Could not load reactions')
  if (replies.error) handleError(replies.error, 'Could not load replies')
  const reactionMap = new Map<string, Map<string, string[]>>()
  for (const reaction of reactions.data ?? []) {
    const byEmoji = reactionMap.get(reaction.message_id) ?? new Map<string, string[]>()
    byEmoji.set(reaction.emoji, [...(byEmoji.get(reaction.emoji) ?? []), reaction.user_id])
    reactionMap.set(reaction.message_id, byEmoji)
  }
  const replyMap = new Map((replies.data ?? []).map((row) => [row.id, row.deleted_at ? 'Message removed' : row.body]))

  return rows.flatMap((row) => {
    const sender = normalizePlayer(row.sender)
    if (!sender) return []
    const grouped = reactionMap.get(row.id)
    return [{
      ...row,
      sender,
      reply_to_body: row.reply_to_id ? replyMap.get(row.reply_to_id) ?? 'Message removed' : null,
      reactions: [...(grouped ?? new Map())].map(([emoji, userIds]) => ({
        emoji,
        count: userIds.length,
        mine: userIds.includes(currentUserId),
      })),
    }]
  })
}

export async function searchDirectMessages(query: string): Promise<DirectMessageSearchHit[]> {
  const term = query.trim()
  if (term.length < 2) return []
  const escaped = term.replaceAll('\\', '\\\\').replace(/[%_]/g, '\\$&')
  const { data, error } = await client().from('apx_direct_messages')
    .select('id,conversation_id,body,created_at')
    .is('deleted_at', null)
    .ilike('body', `%${escaped}%`)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) handleError(error, 'Message search failed')
  return (data ?? []) as DirectMessageSearchHit[]
}

export async function startDirectConversation(otherUserId: string): Promise<string> {
  const { data, error } = await client().rpc('get_or_create_apx_direct_conversation', { p_other_user_id: otherUserId })
  if (error) handleError(error, 'Could not start conversation')
  return data as string
}

export async function startGroupConversation(memberIds: string[], title?: string | null): Promise<string> {
  const { data, error } = await client().rpc('create_apx_group_conversation', {
    p_member_ids: memberIds,
    p_title: title?.trim() || null,
  })
  if (error) handleError(error, 'Could not start group chat')
  return data as string
}

function safeExtension(file: File): string {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const allowed: Record<string, string[]> = {
    'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'],
    'video/mp4': ['mp4'], 'video/webm': ['webm'],
    'application/pdf': ['pdf'], 'text/plain': ['txt'], 'application/zip': ['zip'],
  }
  const supported = allowed[file.type]
  if (!supported || !supported.includes(extension)) throw new Error('Choose a JPG, PNG, WebP, MP4, WebM, PDF, TXT, or ZIP file.')
  const limit = file.type.startsWith('image/') ? IMAGE_MAX_BYTES : file.type.startsWith('video/') ? VIDEO_MAX_BYTES : FILE_MAX_BYTES
  if (file.size > limit) {
    const limitLabel = limit === VIDEO_MAX_BYTES ? '100 MiB' : limit === IMAGE_MAX_BYTES ? '10 MiB' : '25 MiB'
    throw new Error(`This file is too large. The limit for this file type is ${limitLabel}.`)
  }
  return extension
}

export async function sendDirectMessage(input: {
  conversationId: string
  userId: string
  body: string
  replyToId?: string | null
  file?: File | null
}): Promise<void> {
  const db = client()
  const body = input.body.trim()
  let uploadedPath: string | null = null
  let mime: string | null = null
  let name: string | null = null
  let size: number | null = null
  if (input.file) {
    const extension = safeExtension(input.file)
    mime = input.file.type
    name = input.file.name.slice(0, 180)
    size = input.file.size
    uploadedPath = `${input.conversationId}/${input.userId}/${crypto.randomUUID()}.${extension}`
    const { error } = await db.storage.from(BUCKET).upload(uploadedPath, input.file, { contentType: mime, upsert: false })
    if (error) handleError(error, 'Attachment upload failed')
  }
  const { error } = await db.rpc('send_apx_direct_message', {
    p_conversation_id: input.conversationId,
    p_body: body,
    p_reply_to_id: input.replyToId ?? null,
    p_attachment_path: uploadedPath,
    p_attachment_mime: mime,
    p_attachment_name: name,
    p_attachment_size: size,
  })
  if (error) {
    if (uploadedPath) await db.storage.from(BUCKET).remove([uploadedPath])
    handleError(error, 'Message could not be sent')
  }
}

export async function editDirectMessage(messageId: string, body: string): Promise<void> {
  const { error } = await client().rpc('edit_apx_direct_message', { p_message_id: messageId, p_body: body })
  if (error) handleError(error, 'Message could not be edited')
}

export async function deleteDirectMessage(messageId: string, userId: string): Promise<void> {
  const db = client()
  const message = await db.from('apx_direct_messages').select('sender_id,attachment_path').eq('id', messageId).maybeSingle()
  if (message.error) handleError(message.error, 'Message could not be deleted')
  if (!message.data || message.data.sender_id !== userId) throw new Error('You can delete only your own messages.')
  const { error } = await db.rpc('delete_apx_direct_message', { p_message_id: messageId })
  if (error) handleError(error, 'Message could not be deleted')
  if (message.data.attachment_path) {
    const { error: storageError } = await db.storage.from(BUCKET).remove([message.data.attachment_path])
    if (storageError) throw new Error('Message removed, but its private attachment could not be deleted. Please contact APX support.')
  }
}

export async function toggleDirectMessageReaction(messageId: string, userId: string, emoji: string): Promise<void> {
  const db = client()
  const existing = await db.from('apx_direct_message_reactions').select('message_id')
    .eq('message_id', messageId).eq('user_id', userId).eq('emoji', emoji).maybeSingle()
  if (existing.error) handleError(existing.error, 'Reaction could not be updated')
  const result = existing.data
    ? await db.from('apx_direct_message_reactions').delete().eq('message_id', messageId).eq('user_id', userId).eq('emoji', emoji)
    : await db.from('apx_direct_message_reactions').insert({ message_id: messageId, user_id: userId, emoji })
  if (result.error && result.error.code !== '23505') handleError(result.error, 'Reaction could not be updated')
}

export async function createAttachmentUrl(path: string): Promise<string> {
  const { data, error } = await client().storage.from(BUCKET).createSignedUrl(path, 60 * 10)
  if (error) handleError(error, 'Attachment could not be opened')
  return data.signedUrl
}

export const directMessageFileLimits = { image: IMAGE_MAX_BYTES, video: VIDEO_MAX_BYTES, file: FILE_MAX_BYTES }
