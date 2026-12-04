import { withSupabase } from 'npm:@supabase/server@1.9.2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } })
}

async function readHeader(response: Response): Promise<Uint8Array> {
  if (!response.body) throw new Error('The uploaded clip could not be read.')
  const reader = response.body.getReader()
  const header = new Uint8Array(32)
  let length = 0
  try {
    while (length < header.length) {
      const next = await reader.read()
      if (next.done) break
      const count = Math.min(next.value.length, header.length - length)
      header.set(next.value.subarray(0, count), length)
      length += count
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return header.subarray(0, length)
}

function detectContainer(bytes: Uint8Array): 'video/mp4' | 'video/webm' | null {
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp') {
    const brand = String.fromCharCode(...bytes.subarray(8, 12))
    return brand === 'qt  ' ? null : 'video/mp4'
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm'
  }
  return null
}

const handler = withSupabase({ auth: 'user' }, async (request, context) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: 'Use POST to validate a clip.' }, 405)

  const userId = context.userClaims?.id
  if (typeof userId !== 'string') return json({ error: 'Sign in again before verifying this clip.' }, 401)

  let body: { clip_id?: unknown }
  try { body = await request.json() }
  catch { return json({ error: 'The clip validation request was not valid.' }, 400) }
  if (typeof body.clip_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.clip_id)) {
    return json({ error: 'The clip identifier was not valid.' }, 400)
  }

  const admin = context.supabaseAdmin
  const { data: clip, error: clipError } = await context.supabase.from('apx_clips')
    .select('id,owner_id,status,storage_path,mime_type')
    .eq('id', body.clip_id)
    .eq('owner_id', userId)
    .maybeSingle()
  if (clipError || !clip) return json({ error: 'This clip does not belong to your account.' }, 404)
  if (clip.status === 'ready') return json({ status: 'ready' })
  if (clip.status !== 'uploading') return json({ error: 'This clip is not awaiting validation.' }, 409)

  try {
    const { data: signed, error: signedError } = await admin.storage.from('apx-clips').createSignedUrl(clip.storage_path, 120)
    if (signedError || !signed?.signedUrl) return json({ error: 'The resumable upload has not finished yet.' }, 409)
    const response = await fetch(signed.signedUrl, { headers: { Range: 'bytes=0-31' } })
    if (!response.ok) throw new Error('The uploaded video is not available yet. Retry validation shortly.')
    const mimeType = detectContainer(await readHeader(response))
    if (!mimeType || mimeType !== clip.mime_type) {
      await admin.rpc('apx_fail_clip_upload', { p_clip_id: clip.id })
      return json({ error: 'The uploaded file content does not match a supported MP4 or WebM video.' }, 422)
    }
    const { error: finalizeError } = await admin.rpc('apx_finalize_clip_upload', {
      p_clip_id: clip.id,
      p_detected_mime: mimeType,
    })
    if (finalizeError) throw new Error('APX could not finish validating the upload. Retry validation shortly.')
    return json({ status: 'ready' })
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Clip validation failed. Retry shortly.' }, 503)
  }
})

export default handler
