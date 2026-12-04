import { withSupabase } from 'npm:@supabase/server@1.9.2'
import { AccessToken, TrackSource } from 'npm:livekit-server-sdk@2.20.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
  })
}

const authenticatedHandler = withSupabase({ auth: 'user' }, async (request, context) => {
  if (request.method !== 'POST') return jsonResponse({ error: 'Use POST to request voice access.' }, 405)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'The voice request was not valid JSON.' }, 400)
  }

  const requestBody = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {}
  const conversationId = requestBody.conversationId
  const communityChannelId = requestBody.communityChannelId
  const hasConversation = typeof conversationId === 'string'
  const hasCommunityChannel = typeof communityChannelId === 'string'
  const validUuid = (value: unknown) => typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  if (hasConversation === hasCommunityChannel
    || (hasConversation && !validUuid(conversationId))
    || (hasCommunityChannel && !validUuid(communityChannelId))) {
    return jsonResponse({ error: 'Choose a valid APX voice conversation or community channel.' }, 400)
  }

  const callerId = context.userClaims?.id
  if (typeof callerId !== 'string') return jsonResponse({ error: 'Sign in again to start voice.' }, 401)

  try {
    let roomName: string
    if (hasCommunityChannel) {
      // The user-scoped query applies community/channel RLS, so private or
      // non-member callers cannot learn the room identity or obtain a token.
      const { data: channel, error: channelError } = await context.supabase
        .from('apx_community_channels')
        .select('id,community_id,channel_type')
        .eq('id', communityChannelId as string)
        .eq('channel_type', 'voice')
        .is('archived_at', null)
        .maybeSingle()

      if (channelError || !channel) {
        return jsonResponse({ error: 'This community voice channel is unavailable.' }, 403)
      }

      const { data: membership, error: membershipError } = await context.supabase
        .from('apx_community_members')
        .select('user_id')
        .eq('community_id', channel.community_id)
        .eq('user_id', callerId)
        .maybeSingle()

      if (membershipError || !membership) {
        return jsonResponse({ error: 'Only current community members can join voice.' }, 403)
      }
      roomName = `apx-community-${channel.community_id}-${channel.id}`
    } else {
      // This user-scoped client applies the existing conversation RLS policies.
      const { data: conversation, error: conversationError } = await context.supabase
        .from('apx_direct_conversations')
        .select('id,user_one_id,user_two_id,conversation_type')
        .eq('id', conversationId as string)
        .maybeSingle()

      if (conversationError || !conversation
        || !['direct', 'group'].includes(conversation.conversation_type)) {
        return jsonResponse({ error: 'This conversation is unavailable for voice.' }, 403)
      }

      if (conversation.conversation_type === 'direct') {
        if (conversation.user_one_id !== callerId && conversation.user_two_id !== callerId) {
          return jsonResponse({ error: 'This conversation is unavailable for voice.' }, 403)
        }

        const { data: friendship, error: friendshipError } = await context.supabase
          .from('friendships')
          .select('user_one_id')
          .eq('user_one_id', conversation.user_one_id)
          .eq('user_two_id', conversation.user_two_id)
          .maybeSingle()

        // Direct conversation RLS also denies blocked pairs. Requiring the current
        // friendship prevents an old conversation from granting new voice access.
        if (friendshipError || !friendship) {
          return jsonResponse({ error: 'Voice is available to current APX friends only.' }, 403)
        }
      } else {
        // Conversation RLS and the member-table policy enforce current membership
        // and existing block restrictions for this caller-scoped query.
        const { data: membership, error: membershipError } = await context.supabase
          .from('apx_direct_conversation_members')
          .select('user_id')
          .eq('conversation_id', conversation.id)
          .eq('user_id', callerId)
          .maybeSingle()

        if (membershipError || !membership) {
          return jsonResponse({ error: 'Only current group members can join voice.' }, 403)
        }
      }
      roomName = `apx-dm-${conversation.id}`
    }

    const apiKey = Deno.env.get('LIVEKIT_API_KEY')
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')
    const livekitUrl = Deno.env.get('LIVEKIT_URL')
    if (!apiKey || !apiSecret || !livekitUrl) {
      return jsonResponse({ error: 'APX voice is not configured on the server yet.' }, 503)
    }

    // Room names come only from authorized database records. The client cannot
    // select another room, identity, or token permissions.
    const accessToken = new AccessToken(apiKey, apiSecret, {
      identity: callerId,
      ttl: '10m',
    })
    accessToken.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canPublishData: false,
      // Community voice is audio-only in this phase. DM and group calls also
      // allow explicitly user-started screen video; share audio stays disabled.
      canPublishSources: hasCommunityChannel
        ? [TrackSource.MICROPHONE]
        : [TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE],
      canSubscribe: true,
      canUpdateOwnMetadata: true,
    })

    const token = await accessToken.toJwt()
    return jsonResponse({ token, url: livekitUrl })
  } catch {
    // Do not log or echo credentials, authorization headers, or access tokens.
    return jsonResponse({ error: 'Voice access could not be prepared. Please try again.' }, 500)
  }
})

export default {
  fetch(request: Request) {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    return authenticatedHandler(request)
  },
}
