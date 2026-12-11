// Hand-written mirror of supabase/migrations until `npm run db:types` can run
// against a real project. Keep it in sync with every migration.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type TrackColor = 'violet' | 'coral' | 'sky' | 'mint' | 'sun'
type TrackVisibility = 'private' | 'friends' | 'public'
type EvidenceKind = 'link' | 'note' | 'file' | 'certificate'
type FriendStatus = 'pending' | 'accepted'
type ActivityType = 'milestone_completed' | 'track_completed' | 'track_started' | 'track_followed'
type CollabStatus = 'pending' | 'accepted'
type SuggestionKind = 'add_milestone' | 'edit_milestone' | 'add_phase'
type SuggestionStatus = 'pending' | 'accepted' | 'rejected'

type Rel<Name extends string, Column extends string, Referenced extends string> = {
  foreignKeyName: Name
  columns: [Column]
  isOneToOne: false
  referencedRelation: Referenced
  referencedColumns: ['id']
}

type Table<Row, Required extends keyof Row, Relationships extends unknown[] = []> = {
  Row: Row
  Insert: Pick<Row, Required> & Partial<Omit<Row, Required>>
  Update: Partial<Row>
  Relationships: Relationships
}

export interface Database {
  public: {
    Tables: {
      ai_activity: Table<{
        id: string
        user_id: string
        client_id: string
        client_name: string | null
        tool: string
        track_id: string | null
        target_title: string | null
        created_at: string
      }, 'client_id' | 'tool'>
      heartbeat: Table<{
        id: number
        beat_at: string
      }, never>
      profiles: Table<{
        id: string
        handle: string
        display_name: string | null
        avatar_url: string | null
        // text column with a check constraint; toProfile narrows it.
        locale: string
        onboarded_at: string | null
        created_at: string
      }, 'id' | 'handle'>
      tracks: Table<{
        id: string
        owner_id: string
        title: string
        goal: string | null
        /** 1–200 characters; the RPCs store blank as null. */
        share_text: string | null
        emoji: string
        color: TrackColor
        target_date: string | null
        visibility: TrackVisibility
        source_track_id: string | null
        copies_count: number
        created_at: string
        updated_at: string
        archived_at: string | null
        /** Set by trigger from the title; a value sent by the client is ignored. */
        slug: string
      }, 'title'>
      // RLS on and no policy: only triggers and resolve_track use these two.
      track_slugs_old: Table<{
        owner_id: string
        slug: string
        track_id: string
        created_at: string
      }, 'owner_id' | 'slug' | 'track_id'>
      profile_handles_old: Table<{
        handle: string
        profile_id: string
        created_at: string
      }, 'handle' | 'profile_id'>
      phases: Table<{
        id: string
        track_id: string
        title: string
        position: number
      }, 'track_id' | 'title'>
      milestones: Table<{
        id: string
        track_id: string
        phase_id: string
        title: string
        tag: string | null
        position: number
        due_date: string | null
        completed_at: string | null
        time_spent_minutes: number | null
        created_at: string
        updated_at: string
        /** Markdown, 1–4000 characters; the RPCs store blank as null. */
        notes: string | null
        /** "How to practice", 1–500 characters. */
        practice: string | null
        /** "Done when", 1–500 characters. */
        done_when: string | null
        /** At most 10 `{ title, url, kind, cost }`, checked by milestone_resources_valid(). */
        resources: Json
      }, 'track_id' | 'phase_id' | 'title', [Rel<'milestones_track_id_fkey', 'track_id', 'tracks'>]>
      evidences: Table<{
        id: string
        milestone_id: string
        owner_id: string
        kind: EvidenceKind
        url: string | null
        body: string | null
        learned: string | null
        storage_path: string | null
        created_at: string
      }, 'milestone_id' | 'kind', [Rel<'evidences_milestone_id_fkey', 'milestone_id', 'milestones'>]>
      friendships: Table<{
        requester_id: string
        addressee_id: string
        status: FriendStatus
        created_at: string
        responded_at: string | null
      }, 'requester_id' | 'addressee_id'>
      track_follows: Table<{
        user_id: string
        track_id: string
        created_at: string
      }, 'user_id' | 'track_id'>
      activities: Table<{
        id: string
        actor_id: string
        type: ActivityType
        track_id: string
        milestone_id: string | null
        created_at: string
      }, 'actor_id' | 'type' | 'track_id'>
      kudos: Table<{
        activity_id: string
        user_id: string
        created_at: string
      }, 'activity_id' | 'user_id'>
      // Collaboration (20261210000900): read under RLS, written only by the RPCs below.
      track_collaborators: Table<{
        track_id: string
        user_id: string
        invited_by: string
        status: CollabStatus
        created_at: string
        responded_at: string | null
      }, 'track_id' | 'user_id' | 'invited_by'>
      track_suggestions: Table<{
        id: string
        track_id: string
        author_id: string
        kind: SuggestionKind
        phase_id: string | null
        milestone_id: string | null
        /** Stored as collab_payload_normalize returns it; checked by collab_payload_valid(kind, payload). */
        payload: Json
        message: string | null
        status: SuggestionStatus
        applied_payload: Json | null
        decided_by: string | null
        decided_at: string | null
        created_at: string
      }, 'track_id' | 'author_id' | 'kind' | 'payload'>
      collab_progress: Table<{
        milestone_id: string
        user_id: string
        track_id: string
        completed_at: string
        time_spent_minutes: number | null
        evidence_kind: 'link' | 'note' | null
        evidence_url: string | null
        evidence_body: string | null
        learned: string | null
        created_at: string
      }, 'milestone_id' | 'user_id' | 'track_id'>
      // The shared-link choice screen (20261211000300, docs/spec-join.md): the owner reads the open
      // requests on their trails, a person their own choices; written only by the RPCs below.
      join_requests: Table<{
        track_id: string
        user_id: string
        status: 'pending' | 'declined'
        asked_at: string
        decided_at: string | null
        withdrawn_at: string | null
      }, 'track_id' | 'user_id'>
      join_choices: Table<{
        user_id: string
        track_id: string
        choice: 'follow' | 'template' | 'collaborate' | 'look'
        chosen_at: string
      }, 'user_id' | 'track_id' | 'choice'>
      // Notification center (20261211000500, docs/spec-notifications.md): only the recipient
      // reads; written only by triggers and the RPCs below.
      notifications: Table<{
        id: string
        recipient_id: string
        kind: string
        actor_id: string | null
        actor_ids: string[]
        track_id: string | null
        milestone_id: string | null
        activity_id: string | null
        suggestion_id: string | null
        group_key: string
        payload: Json
        created_at: string
        updated_at: string
        read_at: string | null
        course_id: string | null
        idea_id: string | null
      }, never>
      // Ideas & bug reports (20261211000800, docs/spec-ideas.md). app_admins has no API access.
      app_admins: Table<{
        user_id: string
        created_at: string
      }, never>
      ideas: Table<{
        id: string
        author_id: string | null
        type: 'idea' | 'bug'
        title: string
        description: string
        area: string | null
        status: string
        admin_note: string | null
        votes_count: number
        comments_count: number
        merged_into: string | null
        hidden_at: string | null
        status_changed_at: string | null
        delivered_at: string | null
        created_at: string
        updated_at: string
      }, 'type' | 'title'>
      idea_votes: Table<{
        idea_id: string
        user_id: string
        created_at: string
      }, 'idea_id'>
      idea_comments: Table<{
        id: string
        idea_id: string
        author_id: string | null
        body: string
        is_official: boolean
        hidden_at: string | null
        created_at: string
      }, 'idea_id' | 'body'>
      idea_attachments: Table<{
        id: string
        idea_id: string
        uploader_id: string
        mime_type: string
        size_bytes: number
        /** Always {idea_id}/{id}, written by the database (the client sends neither, I24). */
        storage_path: string
        created_at: string
      }, 'idea_id' | 'mime_type' | 'size_bytes'>
      // The throttles' append-only log (I21); no API access. Trimmed by the tick's idea sweep.
      idea_rate_log: Table<{
        user_id: string
        kind: 'idea' | 'comment' | 'upload'
        at: string
      }, never>
      // Shares (20261211000600): the log for dedupe and the hourly limit; no API access. The
      // tick prunes it after 2 days (20261211000700).
      shares: Table<{
        id: string
        sender_id: string
        recipient_id: string
        kind: 'track' | 'course'
        item_id: string
        created_at: string
      }, never>
      // Undo and redo of a cheer, follow or copy within the window (20261211000700, N28); no
      // API access, pruned by the tick after a day.
      notification_retractions: Table<{
        recipient_id: string
        kind: string
        group_key: string
        actor_id: string
        notification_id: string
        row_created_at: string
        row_updated_at: string
        row_read_at: string | null
        retracted_at: string
      }, never>
      // "Build with AI", second round (20261211000100, docs/spec-ai-builds.md).
      profile_private: Table<{
        user_id: string
        about_me: string
        updated_at: string
      }, never>
      ai_builds: Table<{
        id: string
        user_id: string
        goal: string
        research: string
        /** Set only by link_ai_build; the API roles may write id, goal and research. */
        track_id: string | null
        linked_at: string | null
        created_at: string
        updated_at: string
      }, never>
      ai_build_files: Table<{
        id: string
        build_id: string
        user_id: string
        name: string
        mime_type: string
        size_bytes: number
        /** Always {user_id}/{build_id}/{id}. */
        storage_path: string
        created_at: string
      }, 'build_id' | 'name' | 'mime_type' | 'size_bytes' | 'storage_path'>
      // Courses (20261211000200, docs/spec-courses.md). Written through save_course; the API
      // roles may insert and update only title, goal, emoji, color and visibility.
      courses: Table<{
        id: string
        owner_id: string
        title: string
        goal: string | null
        emoji: string
        color: TrackColor
        visibility: TrackVisibility
        /** Set by trigger from the title (K8). */
        slug: string
        /** The course this one was copied from (copy_course, 20261211000900); never written by the API. */
        source_course_id: string | null
        created_at: string
        updated_at: string
      }, 'title'>
      // The course choice screen (20261211000900, docs/spec-join.md "Cursos"): written only by
      // the RPCs below; course_follow_trails is not readable at all.
      course_follows: Table<{
        user_id: string
        course_id: string
        created_at: string
      }, 'user_id' | 'course_id'>
      course_join_requests: Table<{
        course_id: string
        user_id: string
        status: 'pending' | 'declined' | 'accepting'
        asked_at: string
        decided_at: string | null
        withdrawn_at: string | null
      }, 'course_id' | 'user_id'>
      course_join_choices: Table<{
        user_id: string
        course_id: string
        choice: 'follow' | 'template' | 'collaborate' | 'look'
        chosen_at: string
      }, 'user_id' | 'course_id' | 'choice'>
      // The API reads only course_id and track_id; the order comes from course_trails() (K19).
      course_tracks: Table<{
        course_id: string
        track_id: string
        position: number
        created_at: string
      }, 'course_id' | 'track_id' | 'position'>
      // RLS on and no policy: only the slug trigger and resolve_course use it.
      course_slugs_old: Table<{
        owner_id: string
        slug: string
        course_id: string
        created_at: string
      }, 'owner_id' | 'slug' | 'course_id'>
    }
    Views: {
      track_progress: {
        Row: {
          track_id: string
          total: number
          done: number
          next_milestone_id: string | null
          next_milestone_title: string | null
          last_completed_at: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      copy_track: { Args: { source: string }, Returns: string }
      create_track: { Args: { payload: Json }, Returns: string }
      update_track: { Args: { p_id: string, payload: Json }, Returns: undefined }
      complete_milestone: { Args: { p_id: string, p_completed_at: string | null, p_minutes: number | null, p_evidence: Json | null }, Returns: boolean }
      reopen_milestone: { Args: { p_id: string }, Returns: string[] }
      are_friends: { Args: { a: string, b: string }, Returns: boolean }
      can_view_track: { Args: { p_track_id: string }, Returns: boolean }
      owns_track: { Args: { p_track_id: string }, Returns: boolean }
      can_view_activity: { Args: { p_activity_id: string }, Returns: boolean }
      record_track_completed: { Args: { p_track: string }, Returns: undefined }
      slugify: { Args: { p_title: string }, Returns: string }
      milestone_resources_valid: { Args: { p: Json }, Returns: boolean }
      resolve_track: { Args: { p_handle: string, p_slug: string }, Returns: { track_id: string, handle: string, slug: string }[] }
      collab_payload_valid: { Args: { p_kind: string, p: Json }, Returns: boolean }
      collab_payload_normalize: { Args: { p: Json }, Returns: Json }
      is_track_collaborator: { Args: { p_track_id: string }, Returns: boolean }
      are_track_members: { Args: { p_track_id: string, p_user: string }, Returns: boolean }
      invite_collaborator: { Args: { p_track: string, p_user: string }, Returns: undefined }
      respond_collab_invite: { Args: { p_track: string, p_accept: boolean }, Returns: undefined }
      remove_collaborator: { Args: { p_track: string, p_user: string }, Returns: undefined }
      end_collaboration: { Args: { p_track: string }, Returns: undefined }
      suggest_change: { Args: { p_track: string, p_kind: SuggestionKind, p_phase: string | null, p_milestone: string | null, p_payload: Json, p_message: string | null }, Returns: string }
      withdraw_suggestion: { Args: { p_id: string }, Returns: undefined }
      decide_suggestion: { Args: { p_id: string, p_accept: boolean, p_payload?: Json | null }, Returns: string | null }
      complete_shared_milestone: { Args: { p_milestone: string, p_completed_at: string | null, p_minutes: number | null, p_evidence: Json | null }, Returns: boolean }
      reopen_shared_milestone: { Args: { p_milestone: string }, Returns: undefined }
      my_collab_invites: { Args: Record<string, never>, Returns: { track_id: string, title: string, emoji: string, color: TrackColor, owner_id: string, owner_handle: string, owner_name: string | null, owner_avatar: string | null, invited_at: string }[] }
      track_members_progress: { Args: { p_track: string }, Returns: { user_id: string, role: 'owner' | 'collaborator', done: number, total: number }[] }
      collab_badges: { Args: Record<string, never>, Returns: { invites: number, suggestions: number, requests: number }[] }
      ask_to_join: { Args: { p_track: string }, Returns: undefined }
      withdraw_join_request: { Args: { p_track: string }, Returns: undefined }
      decide_join_request: { Args: { p_track: string, p_user: string, p_accept: boolean }, Returns: undefined }
      set_join_choice: { Args: { p_track: string, p_choice: 'follow' | 'template' | 'collaborate' | 'look' }, Returns: undefined }
      join_options: { Args: { p_track: string }, Returns: { choice: 'follow' | 'template' | 'collaborate' | 'look' | null, following: boolean, copy_id: string | null, requested: boolean, invited: boolean, collaborator: boolean, friends: boolean, full: boolean }[] }
      my_notifications: {
        Args: { p_unread_only?: boolean, p_before_at?: string | null, p_before_id?: string | null, p_limit?: number }
        Returns: {
          id: string, kind: string, actor_id: string | null, actor_handle: string | null, actor_name: string | null, actor_avatar: string | null, actor_count: number
          track_id: string | null, track_title: string | null, track_emoji: string | null, track_color: string | null, track_slug: string | null, track_visibility: string | null
          track_archived: boolean | null, track_owner_handle: string | null, hidden: boolean, subject: string | null, event_count: number, at: string, read_at: string | null
          course_id: string | null, course_title: string | null, course_emoji: string | null, course_color: string | null, course_slug: string | null
          course_visibility: string | null, course_owner_handle: string | null, message: string | null
          idea_id: string | null, idea_title: string | null, idea_type: string | null, idea_status: string | null
        }[]
      }
      share_targets: { Args: { p_kind: 'track' | 'course', p_id: string }, Returns: { user_id: string, handle: string, display_name: string | null, avatar_url: string | null, can_see: boolean, shared: boolean, member: boolean }[] }
      share_with_friends: { Args: { p_kind: 'track' | 'course', p_id: string, p_recipients: string[], p_message?: string | null }, Returns: number }
      notifications_unread: { Args: Record<string, never>, Returns: number }
      mark_notifications_read: { Args: { p_ids?: string[] | null }, Returns: number }
      /** service_role only (the keep-alive tick). */
      notifications_tick: { Args: { p_batch?: number }, Returns: { overdue: number, idle: number, removed: number }[] }
      /** p_track null unlinks (the person's app session only). */
      link_ai_build: { Args: { p_build: string, p_track: string | null }, Returns: undefined }
      /** service_role only (the dictation route, with the secret key). */
      take_transcribe_slot: { Args: { p_user: string }, Returns: boolean }
      refund_transcribe_slot: { Args: { p_user: string }, Returns: undefined }
      /** service_role only (the keep-alive tick's sweep). */
      ai_build_files_to_sweep: { Args: { p_limit?: number }, Returns: { name: string, file_id: string | null, reason: 'orphan' | 'size' }[] }
      is_app_admin: { Args: Record<string, never>, Returns: boolean }
      can_view_idea: { Args: { p_idea: string }, Returns: boolean }
      admin_set_idea_status: { Args: { p_idea: string, p_status: string, p_note?: string | null }, Returns: undefined }
      admin_merge_idea: { Args: { p_idea: string, p_into: string }, Returns: undefined }
      admin_set_idea_hidden: { Args: { p_idea: string, p_hidden: boolean }, Returns: undefined }
      admin_set_comment_hidden: { Args: { p_comment: string, p_hidden: boolean }, Returns: undefined }
      /** service_role only (the keep-alive tick's sweep). */
      idea_files_to_sweep: { Args: { p_limit?: number }, Returns: { name: string, file_id: string | null, reason: 'orphan' | 'size' }[] }
      /** service_role only: removes throttle log rows older than a day, returns how many. */
      idea_rate_log_trim: { Args: Record<string, never>, Returns: number }
      save_course: { Args: { p_course: string | null, payload: Json }, Returns: string }
      resolve_course: { Args: { p_handle: string, p_slug: string }, Returns: { course_id: string, handle: string, slug: string }[] }
      /** The trails of these courses the caller sees, numbered 1..n per course (K19). */
      course_trails: { Args: { p_courses: string[] }, Returns: { course_id: string, track_id: string, position: number }[] }
      course_slug_base: { Args: { p_title: string }, Returns: string }
      // The course choice screen (20261211000900).
      follow_course: { Args: { p_course: string }, Returns: undefined }
      unfollow_course: { Args: { p_course: string, p_trails?: boolean }, Returns: undefined }
      copy_course: { Args: { p_course: string }, Returns: { course_id: string, copied: number, skipped: number }[] }
      ask_to_join_course: { Args: { p_course: string }, Returns: undefined }
      withdraw_course_join_request: { Args: { p_course: string }, Returns: undefined }
      decide_course_join_request: { Args: { p_course: string, p_user: string, p_accept: boolean }, Returns: number }
      set_course_join_choice: { Args: { p_course: string, p_choice: 'follow' | 'template' | 'collaborate' | 'look' }, Returns: undefined }
      course_join_options: { Args: { p_course: string }, Returns: { choice: 'follow' | 'template' | 'collaborate' | 'look' | null, following: boolean, copy_id: string | null, requested: boolean, collaborator: boolean, friends: boolean, full: boolean, trails: number, hidden: number }[] }
    }
    Enums: {
      track_color: TrackColor
      track_visibility: TrackVisibility
      evidence_kind: EvidenceKind
      friend_status: FriendStatus
      activity_type: ActivityType
      collab_status: CollabStatus
    }
    CompositeTypes: Record<string, never>
  }
}
