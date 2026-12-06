import { supabase } from '../lib/supabase.ts'
import { APX_APP_VERSION } from '../lib/version.ts'

export type ProductFeedbackKind = 'bug' | 'idea'
export type FeedbackCategory = 'Authentication' | 'Profiles' | 'Friends' | 'Direct Messages' | 'Group Chats' | 'Voice' | 'Communities' | 'Teams' | 'Notifications' | 'APX Desktop' | 'Game Integrations' | 'Other'
export type BugSeverity = 'Low' | 'Normal' | 'High' | 'Critical'
export type FeedbackVote = -1 | 1

export type ProductFeedbackInput = {
  kind: ProductFeedbackKind
  title: string
  category: FeedbackCategory
  severity: BugSeverity | null
  description: string
  reproductionSteps?: string
  expectedBehavior?: string
  actualBehavior?: string
  pagePath: string
  attachments?: File[]
  onAttachmentProgress?: (current: number, total: number) => void
}

export type FeedbackSubmission = {
  id: string
  ticket_id: string
  kind: ProductFeedbackKind
  title: string
  category: FeedbackCategory
  severity: BugSeverity | null
  description: string
  reproduction_steps: string | null
  expected_behavior: string | null
  actual_behavior: string | null
  status: string
  created_at: string
  updated_at: string
  release_version: string | null
  resolution_explanation: string | null
  merged_into: string | null
}

export type FeedbackSuggestion = FeedbackSubmission & {
  upvotes: number
  downvotes: number
  my_vote: FeedbackVote | null
}

export type AdminFeedback = FeedbackSubmission & {
  reporter_id: string
  reporter_username: string | null
  reporter_display_name: string | null
  page_path: string
  app_version: string
  diagnostics: Record<string, string>
  assigned_to: string | null
}

export type FeedbackStaffMember = { id: string; username: string; display_name: string; role: 'admin' | 'developer' }
export type FeedbackComment = { id: string; feedback_id: string; author_id: string; visibility: 'user' | 'public' | 'internal'; body: string; created_at: string }
export type FeedbackStatusHistory = { id: string; feedback_id: string; actor_id: string | null; old_status: string | null; new_status: string; public_explanation: string | null; created_at: string }
export type FeedbackAttachment = { id: string; feedback_id: string; uploader_id: string; object_path: string; original_name: string; mime_type: string; size_bytes: number; created_at: string }
export type FeedbackMetrics = { total_bugs: number; open_reports: number; critical_reports: number; investigating_reports: number; in_progress_reports: number; resolved_reports: number; total_suggestions: number }
export type FeedbackAudit = { id: string; feedback_id: string; actor_id: string | null; action: string; changes: Record<string, unknown>; created_at: string }

function client() {
  if (!supabase) throw new Error('APX is not connected. Please try again after the app connection is restored.')
  return supabase
}

function safeDiagnostics() {
  const agent = navigator.userAgent
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Other'
  const operatingSystem = /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'macOS' : /Android/.test(agent) ? 'Android' : /iPhone|iPad|iOS/.test(agent) ? 'iOS' : /Linux/.test(agent) ? 'Linux' : 'Other'
  return {
    browser,
    operating_system: operatingSystem,
  }
}

function getRpcRow<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null
  return value && typeof value === 'object' ? value as T : null
}

export async function submitProductFeedback(input: ProductFeedbackInput): Promise<{ ticketId: string; attachmentWarning: string | null }> {
  const db = client()
  const { data, error } = await db.rpc('submit_apx_feedback', {
    p_kind: input.kind,
    p_title: input.title.trim(),
    p_category: input.category,
    p_severity: input.severity,
    p_description: input.description.trim(),
    p_reproduction_steps: input.reproductionSteps?.trim() || null,
    p_expected_behavior: input.expectedBehavior?.trim() || null,
    p_actual_behavior: input.actualBehavior?.trim() || null,
    p_page_path: input.pagePath.slice(0, 200),
    p_app_version: APX_APP_VERSION,
    p_diagnostics: safeDiagnostics(),
  })
  if (error) throw mapFeedbackError(error)
  const submission = getRpcRow<{ id: string; ticket_id: string }>(data)
  if (!submission?.id || !submission.ticket_id) throw new Error('APX saved the report but could not confirm its ticket number.')

  const currentUser = (await db.auth.getUser()).data.user
  if (!currentUser) throw new Error('Your report was accepted, but APX could not confirm the attachment owner. Check My Submissions before trying again.')

  let attachmentWarning: string | null = null
  const files = input.attachments ?? []
  for (const [index, file] of files.entries()) {
    input.onAttachmentProgress?.(index + 1, files.length)
    const extension = file.name.split('.').pop()?.toLowerCase() || 'dat'
    const objectPath = `${currentUser.id}/${submission.id}/${crypto.randomUUID()}.${extension}`
    const upload = await db.storage.from('apx-feedback-attachments').upload(objectPath, file, { contentType: file.type, upsert: false })
    if (upload.error) {
      attachmentWarning = 'Your report was saved, but an attachment could not be uploaded. You can add details in My Submissions.'
      break
    }
    const { error: metadataError } = await db.from('apx_feedback_attachments').insert({
      feedback_id: submission.id,
      uploader_id: currentUser?.id,
      object_path: objectPath,
      original_name: file.name.slice(0, 255),
      mime_type: file.type,
      size_bytes: file.size,
    })
    if (metadataError) {
      await db.storage.from('apx-feedback-attachments').remove([objectPath])
      attachmentWarning = 'Your report was saved, but an attachment could not be registered. You can add details in My Submissions.'
      break
    }
  }
  return { ticketId: submission.ticket_id, attachmentWarning }
}

export async function loadMyFeedback(): Promise<FeedbackSubmission[]> {
  const { data, error } = await client().rpc('get_my_apx_feedback')
  if (error) throw mapFeedbackError(error)
  return (data ?? []) as FeedbackSubmission[]
}

export async function loadFeedbackThread(feedbackId: string): Promise<{ comments: FeedbackComment[]; history: FeedbackStatusHistory[]; attachments: FeedbackAttachment[] }> {
  const db = client()
  const [comments, history, attachments] = await Promise.all([
    db.from('apx_feedback_comments').select('id,feedback_id,author_id,visibility,body,created_at').eq('feedback_id', feedbackId).order('created_at'),
    db.from('apx_feedback_status_history').select('id,feedback_id,actor_id,old_status,new_status,public_explanation,created_at').eq('feedback_id', feedbackId).order('created_at'),
    db.from('apx_feedback_attachments').select('id,feedback_id,uploader_id,object_path,original_name,mime_type,size_bytes,created_at').eq('feedback_id', feedbackId).order('created_at'),
  ])
  if (comments.error) throw mapFeedbackError(comments.error)
  if (history.error) throw mapFeedbackError(history.error)
  if (attachments.error) throw mapFeedbackError(attachments.error)
  return { comments: comments.data as FeedbackComment[], history: history.data as FeedbackStatusHistory[], attachments: attachments.data as FeedbackAttachment[] }
}

export async function addFeedbackFollowUp(feedbackId: string, body: string): Promise<void> {
  const db = client()
  const user = (await db.auth.getUser()).data.user
  if (!user) throw new Error('Sign in to add information to your submission.')
  const { error } = await db.from('apx_feedback_comments').insert({ feedback_id: feedbackId, author_id: user.id, visibility: 'user', body: body.trim() })
  if (error) throw mapFeedbackError(error)
}

export async function loadPublicSuggestions(): Promise<FeedbackSuggestion[]> {
  const db = client()
  const { data, error } = await db.from('apx_user_feedback')
    .select('id,ticket_id,kind,title,category,severity,description,reproduction_steps,expected_behavior,actual_behavior,status,created_at,updated_at,release_version,resolution_explanation,merged_into')
    .eq('kind', 'idea').is('merged_into', null).order('created_at', { ascending: false }).limit(200)
  if (error) throw mapFeedbackError(error)
  const suggestions = (data ?? []) as FeedbackSubmission[]
  if (suggestions.length === 0) return []
  const { data: totals, error: totalsError } = await db.rpc('get_apx_feedback_vote_totals', { p_feedback_ids: suggestions.map((item) => item.id) })
  if (totalsError) throw mapFeedbackError(totalsError)
  const byId = new Map<string, { upvotes: number; downvotes: number; my_vote: FeedbackVote | null }>(
    (totals ?? []).map((item: { feedback_id: string; upvotes: number; downvotes: number; my_vote: FeedbackVote | null }) => [
      item.feedback_id,
      { upvotes: item.upvotes, downvotes: item.downvotes, my_vote: item.my_vote },
    ]),
  )
  return suggestions.map((suggestion) => ({
    ...suggestion,
    ...(byId.get(suggestion.id) ?? { upvotes: 0, downvotes: 0, my_vote: null }),
  }))
}

export async function castFeedbackVote(feedbackId: string, vote: FeedbackVote | null): Promise<void> {
  const { error } = await client().rpc('cast_apx_feedback_vote', { p_feedback_id: feedbackId, p_vote: vote })
  if (error) throw mapFeedbackError(error)
}

export async function signedFeedbackAttachment(path: string): Promise<string> {
  const { data, error } = await client().storage.from('apx-feedback-attachments').createSignedUrl(path, 60)
  if (error || !data?.signedUrl) throw new Error('You do not have access to that private attachment.')
  return data.signedUrl
}

export async function isFeedbackAdmin(): Promise<boolean> {
  const { data, error } = await client().rpc('is_apx_feedback_admin_session')
  if (error) throw mapFeedbackError(error)
  return data === true
}

export async function loadAdminFeedback(filters: { kind?: string; status?: string; category?: string; severity?: string; search?: string; sort?: 'newest' | 'oldest' } = {}): Promise<AdminFeedback[]> {
  const { data, error } = await client().rpc('admin_list_apx_feedback', {
    p_kind: filters.kind || null,
    p_status: filters.status || null,
    p_category: filters.category || null,
    p_severity: filters.severity || null,
    p_search: filters.search?.trim() || null,
    p_sort: filters.sort ?? 'newest',
  })
  if (error) throw mapFeedbackError(error)
  return (data ?? []) as AdminFeedback[]
}

export async function loadFeedbackStaff(): Promise<FeedbackStaffMember[]> {
  const { data, error } = await client().rpc('list_apx_feedback_staff')
  if (error) throw mapFeedbackError(error)
  return (data ?? []) as FeedbackStaffMember[]
}

export async function loadFeedbackMetrics(): Promise<FeedbackMetrics> {
  const { data, error } = await client().rpc('apx_feedback_admin_metrics')
  if (error) throw mapFeedbackError(error)
  return (getRpcRow<FeedbackMetrics>(data) ?? { total_bugs: 0, open_reports: 0, critical_reports: 0, investigating_reports: 0, in_progress_reports: 0, resolved_reports: 0, total_suggestions: 0 })
}

export async function loadFeedbackAudit(feedbackId: string): Promise<FeedbackAudit[]> {
  const { data, error } = await client().from('apx_feedback_audit').select('id,feedback_id,actor_id,action,changes,created_at').eq('feedback_id', feedbackId).order('created_at', { ascending: false }).limit(50)
  if (error) throw mapFeedbackError(error)
  return (data ?? []) as FeedbackAudit[]
}

export async function updateFeedbackAsAdmin(feedbackId: string, changes: Partial<Pick<AdminFeedback, 'status' | 'category' | 'severity' | 'assigned_to' | 'release_version' | 'resolution_explanation'>>): Promise<void> {
  const { error } = await client().from('apx_user_feedback').update(changes).eq('id', feedbackId)
  if (error) throw mapFeedbackError(error)
}

export async function addFeedbackAdminComment(feedbackId: string, body: string, internal: boolean): Promise<void> {
  const db = client()
  const user = (await db.auth.getUser()).data.user
  if (!user) throw new Error('Sign in to respond to this report.')
  const { error } = await db.from('apx_feedback_comments').insert({ feedback_id: feedbackId, author_id: user.id, visibility: internal ? 'internal' : 'public', body: body.trim() })
  if (error) throw mapFeedbackError(error)
}

export async function mergeFeedbackSuggestions(sourceId: string, targetId: string): Promise<void> {
  const { error } = await client().rpc('merge_apx_feedback_suggestions', { p_source: sourceId, p_target: targetId })
  if (error) throw mapFeedbackError(error)
}

function mapFeedbackError(error: { code?: string; message: string; details?: string | null; hint?: string | null }): Error {
  if (import.meta.env.DEV) console.error('[APX feedback] Backend request failed', { code: error.code, message: error.message, details: error.details, hint: error.hint })
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883' || error.code === 'PGRST202' || error.code === 'PGRST203') {
    return new Error('APX Feedback Center is not configured yet. Review and apply the local APX feedback migrations.')
  }
  if (error.code === '42501') return new Error('APX could not authorize this action. Check your sign-in and account permissions.')
  if (error.code === 'P0001') return new Error(error.message)
  if (error.code === '23514' || error.code === '23502' || error.code === '22P02') return new Error('Some feedback details are missing or invalid. Review the form and try again.')
  if (/failed to fetch|networkerror|load failed|timeout/i.test(error.message)) return new Error('APX could not reach the feedback service. Check your connection and try again.')
  if (error.code?.startsWith('PGRST')) return new Error('The feedback service schema is out of date. Refresh APX or apply the latest Supabase migrations.')
  return new Error('The feedback action could not be completed. Please try again.')
}
