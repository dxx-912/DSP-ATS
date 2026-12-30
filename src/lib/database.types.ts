
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "application_files": {
                  Row: {
                    "application_id": string,"file_name": string,"id": string,"kind": Database["public"]['Enums']["application_file_kind"],"size_bytes": number,"storage_path": string,"uploaded_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"file_name": string,"id"?: string,"kind": Database["public"]['Enums']["application_file_kind"],"size_bytes": number,"storage_path": string,"uploaded_at"?: string
                  }
                  Update: {
                    "application_id"?: string,"file_name"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["application_file_kind"],"size_bytes"?: number,"storage_path"?: string,"uploaded_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "application_files_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "applications"
      referencedColumns: ["id"]
    }
                  ]
                },"application_questions": {
                  Row: {
                    "char_limit": number,"created_at": string,"cycle_id": string,"id": string,"prompt": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "char_limit"?: number,"created_at"?: string,"cycle_id": string,"id"?: string,"prompt": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "char_limit"?: number,"created_at"?: string,"cycle_id"?: string,"id"?: string,"prompt"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "application_questions_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    }
                  ]
                },"applications": {
                  Row: {
                    "answers": NonNullable<Json>,"created_at": string,"id": string,"rushee_id": string,"status": Database["public"]['Enums']["application_status"],"submitted_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"rushee_id": string,"status"?: Database["public"]['Enums']["application_status"],"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"rushee_id"?: string,"status"?: Database["public"]['Enums']["application_status"],"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "applications_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: true
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_user_id": string | null,"created_at": string,"details": NonNullable<Json>,"id": string,"target_id": string | null,"target_table": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_user_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"target_id"?: string | null,"target_table"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_user_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: string,"target_id"?: string | null,"target_table"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"check_ins": {
                  Row: {
                    "checked_in_by": string | null,"created_at": string,"event_id": string,"id": string,"method": Database["public"]['Enums']["checkin_method"],"photo_path": string | null,"rushee_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_in_by"?: string | null,"created_at"?: string,"event_id": string,"id"?: string,"method"?: Database["public"]['Enums']["checkin_method"],"photo_path"?: string | null,"rushee_id": string,"updated_at"?: string
                  }
                  Update: {
                    "checked_in_by"?: string | null,"created_at"?: string,"event_id"?: string,"id"?: string,"method"?: Database["public"]['Enums']["checkin_method"],"photo_path"?: string | null,"rushee_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "check_ins_checked_in_by_fkey"
      columns: ["checked_in_by"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_ins_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_ins_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: false
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "author_member_id": string,"body": string,"created_at": string,"deleted_at": string | null,"deleted_by_member_id": string | null,"edited_at": string | null,"event_id": string | null,"id": string,"rushee_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_member_id": string,"body": string,"created_at"?: string,"deleted_at"?: string | null,"deleted_by_member_id"?: string | null,"edited_at"?: string | null,"event_id"?: string | null,"id"?: string,"rushee_id": string
                  }
                  Update: {
                    "author_member_id"?: string,"body"?: string,"created_at"?: string,"deleted_at"?: string | null,"deleted_by_member_id"?: string | null,"edited_at"?: string | null,"event_id"?: string | null,"id"?: string,"rushee_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_author_member_id_fkey"
      columns: ["author_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_deleted_by_member_id_fkey"
      columns: ["deleted_by_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: false
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"cut_decisions": {
                  Row: {
                    "advance": boolean,"by_hand": boolean,"created_at": string,"cut_id": string,"rushee_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advance": boolean,"by_hand"?: boolean,"created_at"?: string,"cut_id": string,"rushee_id": string
                  }
                  Update: {
                    "advance"?: boolean,"by_hand"?: boolean,"created_at"?: string,"cut_id"?: string,"rushee_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cut_decisions_cut_id_fkey"
      columns: ["cut_id"]
isOneToOne: false
      referencedRelation: "cuts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cut_decisions_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: false
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"cuts": {
                  Row: {
                    "created_at": string,"cut_number": number,"cycle_id": string,"id": string,"made_at": string,"made_by": string | null,"released_at": string | null,"released_by": string | null,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"cut_number": number,"cycle_id": string,"id"?: string,"made_at"?: string,"made_by"?: string | null,"released_at"?: string | null,"released_by"?: string | null,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"cut_number"?: number,"cycle_id"?: string,"id"?: string,"made_at"?: string,"made_by"?: string | null,"released_at"?: string | null,"released_by"?: string | null,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cuts_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cuts_made_by_fkey"
      columns: ["made_by"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cuts_released_by_fkey"
      columns: ["released_by"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"cycles": {
                  Row: {
                    "activated_at": string | null,"application_deadline": string | null,"created_at": string,"id": string,"is_test": boolean,"name": string,"registration_open": boolean,"scoring_locked": boolean,"settings": NonNullable<Json>,"status": Database["public"]['Enums']["cycle_status"],"test_config": Json | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"application_deadline"?: string | null,"created_at"?: string,"id"?: string,"is_test"?: boolean,"name": string,"registration_open"?: boolean,"scoring_locked"?: boolean,"settings"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["cycle_status"],"test_config"?: Json | null,"updated_at"?: string
                  }
                  Update: {
                    "activated_at"?: string | null,"application_deadline"?: string | null,"created_at"?: string,"id"?: string,"is_test"?: boolean,"name"?: string,"registration_open"?: boolean,"scoring_locked"?: boolean,"settings"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["cycle_status"],"test_config"?: Json | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"door_actives": {
                  Row: {
                    "added_by": string | null,"created_at": string,"cycle_id": string,"member_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"cycle_id": string,"member_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"cycle_id"?: string,"member_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "door_actives_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "door_actives_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "door_actives_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"email_log": {
                  Row: {
                    "attempts": number,"claimed_at": string | null,"created_at": string,"cut_id": string,"cycle_id": string,"error": string | null,"id": string,"provider_id": string | null,"rushee_id": string,"send_key": string,"sent_at": string | null,"status": Database["public"]['Enums']["email_status"],"to_email": string,"unsure_since": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"claimed_at"?: string | null,"created_at"?: string,"cut_id": string,"cycle_id": string,"error"?: string | null,"id"?: string,"provider_id"?: string | null,"rushee_id": string,"send_key"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["email_status"],"to_email": string,"unsure_since"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"claimed_at"?: string | null,"created_at"?: string,"cut_id"?: string,"cycle_id"?: string,"error"?: string | null,"id"?: string,"provider_id"?: string | null,"rushee_id"?: string,"send_key"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["email_status"],"to_email"?: string,"unsure_since"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_log_cut_id_fkey"
      columns: ["cut_id"]
isOneToOne: false
      referencedRelation: "cuts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_log_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "email_log_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: false
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "checkin_code": string | null,"checkin_open": boolean,"created_at": string,"cycle_id": string,"ends_at": string | null,"id": string,"location": string | null,"name": string,"round_number": number,"starts_at": string | null,"updated_at": string,"vote_budget": number,"voting_enabled": boolean,"voting_state": Database["public"]['Enums']["voting_state"]
                  }
                  ComputedFields: never
                  Insert: {
                    "checkin_code"?: string | null,"checkin_open"?: boolean,"created_at"?: string,"cycle_id": string,"ends_at"?: string | null,"id"?: string,"location"?: string | null,"name": string,"round_number": number,"starts_at"?: string | null,"updated_at"?: string,"vote_budget"?: number,"voting_enabled"?: boolean,"voting_state"?: Database["public"]['Enums']["voting_state"]
                  }
                  Update: {
                    "checkin_code"?: string | null,"checkin_open"?: boolean,"created_at"?: string,"cycle_id"?: string,"ends_at"?: string | null,"id"?: string,"location"?: string | null,"name"?: string,"round_number"?: number,"starts_at"?: string | null,"updated_at"?: string,"vote_budget"?: number,"voting_enabled"?: boolean,"voting_state"?: Database["public"]['Enums']["voting_state"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    }
                  ]
                },"members": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"created_at": string,"id": string,"is_new_initiate": boolean,"role": Database["public"]['Enums']["member_role"],"status": Database["public"]['Enums']["member_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"id"?: string,"is_new_initiate"?: boolean,"role"?: Database["public"]['Enums']["member_role"],"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"id"?: string,"is_new_initiate"?: boolean,"role"?: Database["public"]['Enums']["member_role"],"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string | null,"is_test": boolean,"phone": string | null,"preferred_name": string | null,"pronouns": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name"?: string | null,"is_test"?: boolean,"phone"?: string | null,"preferred_name"?: string | null,"pronouns"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string | null,"is_test"?: boolean,"phone"?: string | null,"preferred_name"?: string | null,"pronouns"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rushee_pipeline": {
                  Row: {
                    "created_at": string,"current_round": number,"cut_after_round": number | null,"internal_status": Database["public"]['Enums']["rushee_internal_status"],"rushee_id": string,"updated_at": string,"votable_overrides": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"current_round"?: number,"cut_after_round"?: number | null,"internal_status"?: Database["public"]['Enums']["rushee_internal_status"],"rushee_id": string,"updated_at"?: string,"votable_overrides"?: (string)[]
                  }
                  Update: {
                    "created_at"?: string,"current_round"?: number,"cut_after_round"?: number | null,"internal_status"?: Database["public"]['Enums']["rushee_internal_status"],"rushee_id"?: string,"updated_at"?: string,"votable_overrides"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "rushee_pipeline_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: true
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"rushee_releases": {
                  Row: {
                    "created_at": string,"message": string,"released_at": string,"released_by": string | null,"released_round": number,"released_status": Database["public"]['Enums']["released_status"],"rushee_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"message": string,"released_at"?: string,"released_by"?: string | null,"released_round"?: number,"released_status"?: Database["public"]['Enums']["released_status"],"rushee_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"message"?: string,"released_at"?: string,"released_by"?: string | null,"released_round"?: number,"released_status"?: Database["public"]['Enums']["released_status"],"rushee_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rushee_releases_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: true
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    }
                  ]
                },"rushees": {
                  Row: {
                    "created_at": string,"cycle_id": string,"id": string,"major": string,"prior_rushee_ids": (string)[],"registration_photo_path": string | null,"updated_at": string,"user_id": string,"year": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"cycle_id": string,"id"?: string,"major": string,"prior_rushee_ids"?: (string)[],"registration_photo_path"?: string | null,"updated_at"?: string,"user_id": string,"year": string
                  }
                  Update: {
                    "created_at"?: string,"cycle_id"?: string,"id"?: string,"major"?: string,"prior_rushee_ids"?: (string)[],"registration_photo_path"?: string | null,"updated_at"?: string,"user_id"?: string,"year"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rushees_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "rushees_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"status_templates": {
                  Row: {
                    "body": string,"created_at": string,"cycle_id": string,"id": string,"status": Database["public"]['Enums']["released_status"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"cycle_id": string,"id"?: string,"status": Database["public"]['Enums']["released_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"cycle_id"?: string,"id"?: string,"status"?: Database["public"]['Enums']["released_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "status_templates_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    }
                  ]
                },"test_personas": {
                  Row: {
                    "created_at": string,"cycle_id": string,"email": string,"id": string,"kind": Database["public"]['Enums']["test_persona_kind"],"label": string | null,"persona_key": string | null,"sort": number,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"cycle_id": string,"email": string,"id"?: string,"kind": Database["public"]['Enums']["test_persona_kind"],"label"?: string | null,"persona_key"?: string | null,"sort"?: number,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"cycle_id"?: string,"email"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["test_persona_kind"],"label"?: string | null,"persona_key"?: string | null,"sort"?: number,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "test_personas_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: false
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "test_personas_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["user_id"]
    }
                  ]
                },"test_run_screens": {
                  Row: {
                    "body": string,"created_at": string,"id": number,"path": string,"run_id": string,"user_id": string,"view": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: never,"path": string,"run_id": string,"user_id": string,"view": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: never,"path"?: string,"run_id"?: string,"user_id"?: string,"view"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "test_run_screens_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "test_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"test_runs": {
                  Row: {
                    "actives": number,"bots_acted": number,"bots_total": number,"created_at": string,"cut_due": string | null,"cycle_id": string | null,"day_index": number,"day_label": string | null,"day_part": string | null,"day_seat": string | null,"day_state": string | null,"days": NonNullable<Json>,"days_total": number,"deadline": string | null,"empty_seat": boolean,"finished_at": string | null,"happening": string | null,"heartbeat_at": string | null,"id": string,"mode": string,"next_count": number,"next_day_count": number,"pace": string,"path": string,"paused": boolean,"requested_by": string | null,"result_summary": string | null,"run_today_count": number,"rushees": number,"seat": string,"seed": number,"stage": string | null,"status": string,"step": string | null,"stop_requested": boolean,"todo": string | null,"updated_at": string,"waiting_for_next": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "actives": number,"bots_acted"?: number,"bots_total"?: number,"created_at"?: string,"cut_due"?: string | null,"cycle_id"?: string | null,"day_index"?: number,"day_label"?: string | null,"day_part"?: string | null,"day_seat"?: string | null,"day_state"?: string | null,"days"?: NonNullable<Json>,"days_total"?: number,"deadline"?: string | null,"empty_seat"?: boolean,"finished_at"?: string | null,"happening"?: string | null,"heartbeat_at"?: string | null,"id"?: string,"mode"?: string,"next_count"?: number,"next_day_count"?: number,"pace": string,"path"?: string,"paused"?: boolean,"requested_by"?: string | null,"result_summary"?: string | null,"run_today_count"?: number,"rushees": number,"seat": string,"seed": number,"stage"?: string | null,"status"?: string,"step"?: string | null,"stop_requested"?: boolean,"todo"?: string | null,"updated_at"?: string,"waiting_for_next"?: boolean
                  }
                  Update: {
                    "actives"?: number,"bots_acted"?: number,"bots_total"?: number,"created_at"?: string,"cut_due"?: string | null,"cycle_id"?: string | null,"day_index"?: number,"day_label"?: string | null,"day_part"?: string | null,"day_seat"?: string | null,"day_state"?: string | null,"days"?: NonNullable<Json>,"days_total"?: number,"deadline"?: string | null,"empty_seat"?: boolean,"finished_at"?: string | null,"happening"?: string | null,"heartbeat_at"?: string | null,"id"?: string,"mode"?: string,"next_count"?: number,"next_day_count"?: number,"pace"?: string,"path"?: string,"paused"?: boolean,"requested_by"?: string | null,"result_summary"?: string | null,"run_today_count"?: number,"rushees"?: number,"seat"?: string,"seed"?: number,"stage"?: string | null,"status"?: string,"step"?: string | null,"stop_requested"?: boolean,"todo"?: string | null,"updated_at"?: string,"waiting_for_next"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "test_runs_cycle_id_fkey"
      columns: ["cycle_id"]
isOneToOne: true
      referencedRelation: "cycles"
      referencedColumns: ["id"]
    }
                  ]
                },"vote_ballots": {
                  Row: {
                    "created_at": string,"event_id": string,"revision": number,"save_id": string | null,"updated_at": string,"voted": boolean,"voter_member_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"revision"?: number,"save_id"?: string | null,"updated_at"?: string,"voted"?: boolean,"voter_member_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"revision"?: number,"save_id"?: string | null,"updated_at"?: string,"voted"?: boolean,"voter_member_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vote_ballots_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vote_ballots_voter_member_id_fkey"
      columns: ["voter_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"votes": {
                  Row: {
                    "count": number,"created_at": string,"event_id": string,"id": string,"rushee_id": string,"updated_at": string,"voter_member_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "count": number,"created_at"?: string,"event_id": string,"id"?: string,"rushee_id": string,"updated_at"?: string,"voter_member_id": string
                  }
                  Update: {
                    "count"?: number,"created_at"?: string,"event_id"?: string,"id"?: string,"rushee_id"?: string,"updated_at"?: string,"voter_member_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "votes_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "votes_rushee_id_fkey"
      columns: ["rushee_id"]
isOneToOne: false
      referencedRelation: "rushees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "votes_voter_member_id_fkey"
      columns: ["voter_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "activate_cycle":
{ Args: { "p_cycle_id": string }; Returns: {
              "activated_at": string | null,
"application_deadline": string | null,
"created_at": string,
"id": string,
"is_test": boolean,
"name": string,
"registration_open": boolean,
"scoring_locked": boolean,
"settings": NonNullable<Json>,
"status": Database["public"]['Enums']["cycle_status"],
"test_config": Json | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_comment":
{ Args: { "p_body": string,"p_rushee_id": string }; Returns: string
                           },
"approve_member":
{ Args: { "p_member_id": string }; Returns: {
              "approved_at": string | null,
"approved_by": string | null,
"created_at": string,
"id": string,
"is_new_initiate": boolean,
"role": Database["public"]['Enums']["member_role"],
"status": Database["public"]['Enums']["member_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "members"
        isOneToOne: true
        isSetofReturn: false
      } },
"attach_application_file":
{ Args: { "p_kind": Database["public"]['Enums']["application_file_kind"],"p_name": string,"p_path": string,"p_rushee_id": string,"p_size": number }; Returns: undefined
                           },
"bootstrap_admin":
{ Args: { "p_email": string }; Returns: {
              "approved_at": string | null,
"approved_by": string | null,
"created_at": string,
"id": string,
"is_new_initiate": boolean,
"role": Database["public"]['Enums']["member_role"],
"status": Database["public"]['Enums']["member_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "members"
        isOneToOne: true
        isSetofReturn: false
      } },
"can_run_door":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"cast_votes":
{ Args: { "p_event_id": string,"p_revision": number,"p_save_id": string,"p_voter": string,"p_votes": Json }; Returns: Json
                           },
"check_in":
{ Args: { "p_code": string,"p_photo_path"?: string }; Returns: boolean
                           },
"claim_release_emails":
{ Args: { "p_cut_id": string,"p_limit": number }; Returns: {
              "id": string,"is_test": boolean,"send_key": string,"to_email": string
            }[]
                           },
"close_cycle":
{ Args: { "p_cycle_id": string }; Returns: {
              "activated_at": string | null,
"application_deadline": string | null,
"created_at": string,
"id": string,
"is_test": boolean,
"name": string,
"registration_open": boolean,
"scoring_locked": boolean,
"settings": NonNullable<Json>,
"status": Database["public"]['Enums']["cycle_status"],
"test_config": Json | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"close_voting":
{ Args: { "p_event_id": string }; Returns: undefined
                           },
"comment_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "comments": number,"rushee_id": string
            }[]
                           },
"create_cycle":
{ Args: { "p_name": string }; Returns: {
              "activated_at": string | null,
"application_deadline": string | null,
"created_at": string,
"id": string,
"is_test": boolean,
"name": string,
"registration_open": boolean,
"scoring_locked": boolean,
"settings": NonNullable<Json>,
"status": Database["public"]['Enums']["cycle_status"],
"test_config": Json | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_test_cycle":
{ Args: { "p_config": Json,"p_name": string }; Returns: {
              "activated_at": string | null,
"application_deadline": string | null,
"created_at": string,
"id": string,
"is_test": boolean,
"name": string,
"registration_open": boolean,
"scoring_locked": boolean,
"settings": NonNullable<Json>,
"status": Database["public"]['Enums']["cycle_status"],
"test_config": Json | null,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "cycles"
        isOneToOne: true
        isSetofReturn: false
      } },
"cut_board":
{ Args: { "p_cut": number }; Returns: {
              "attended": (number)[],"rushee_id": string,"score": number,"votes": Json
            }[]
                           },
"cut_status":
{ Args: { "p_cut": number }; Returns: string
                           },
"delete_comment":
{ Args: { "p_comment_id": string }; Returns: undefined
                           },
"delete_test_cycle":
{ Args: { "p_cycle_id": string }; Returns: undefined
                           },
"door_search":
{ Args: { "p_event_id": string,"p_query": string }; Returns: {
              "checked_in": boolean,"full_name": string,"photo_path": string,"preferred_name": string,"rushee_id": string,"year": string
            }[]
                           },
"edit_comment":
{ Args: { "p_body": string,"p_comment_id": string }; Returns: undefined
                           },
"event_participation":
{ Args: { "p_event_id": string }; Returns: {
              "members": number,"voters": number
            }[]
                           },
"event_tallies":
{ Args: { "p_event_id": string }; Returns: {
              "rushee_id": string,"total": number
            }[]
                           },
"finish_release_email":
{ Args: { "p_error"?: string,"p_id": string,"p_outcome": string,"p_provider_id"?: string }; Returns: undefined
                           },
"get_check_in_code":
{ Args: { "p_event_id": string }; Returns: string
                           },
"is_allowed_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"log_test_act_as":
{ Args: { "p_persona_user_id": string }; Returns: string
                           },
"log_test_cycle_event":
{ Args: { "p_action": string,"p_cycle_id": string,"p_details": Json }; Returns: undefined
                           },
"make_cut":
{ Args: { "p_advance": (string)[],"p_by_hand": (string)[],"p_cut": number,"p_revision": number }; Returns: number
                           },
"manual_check_in":
{ Args: { "p_event_id": string,"p_rushee_id": string }; Returns: boolean
                           },
"my_application":
{ Args: Record<PropertyKey, never>; Returns: {
              "answers": Json,"deadline": string,"editable": boolean,"rushee_id": string,"status": Database["public"]['Enums']["application_status"],"submitted_at": string
            }[]
                           },
"my_cycle_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"my_test_context":
{ Args: Record<PropertyKey, never>; Returns: {
              "cycle_id": string,"cycle_name": string,"mode": string,"persona_kind": Database["public"]['Enums']["test_persona_kind"],"persona_label": string
            }[]
                           },
"my_test_run":
{ Args: Record<PropertyKey, never>; Returns: {
              "bots_acted": number,"bots_total": number,"cut_due": string,"cycle_id": string,"day_index": number,"day_label": string,"day_part": string,"day_seat": string,"day_state": string,"days_total": number,"deadline": string,"happening": string,"heartbeat_at": string,"id": string,"mode": string,"pace": string,"path": string,"paused": boolean,"result_summary": string,"seat": string,"stage": string,"status": string,"step": string,"todo": string,"waiting_for_next": boolean
            }[]
                           },
"open_application_file":
{ Args: { "p_file_id": string }; Returns: {
              "bucket": string,"path": string
            }[]
                           },
"open_voting":
{ Args: { "p_event_id": string }; Returns: undefined
                           },
"readable_photos":
{ Args: { "p_paths": (string)[] }; Returns: string[]
                           },
"record_test_screen":
{ Args: { "p_body": string,"p_path": string }; Returns: undefined
                           },
"register_rushee":
{ Args: { "p_full_name": string,"p_major": string,"p_phone": string,"p_preferred_name": string,"p_pronouns": string,"p_year": string }; Returns: {
              "created_at": string,
"cycle_id": string,
"id": string,
"major": string,
"prior_rushee_ids": (string)[],
"registration_photo_path": string | null,
"updated_at": string,
"user_id": string,
"year": string
            }
                          SetofOptions: {
        from: "*"
        to: "rushees"
        isOneToOne: true
        isSetofReturn: false
      } },
"registration_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "cycle_id": string,"cycle_name": string,"registration_open": boolean
            }[]
                           },
"release_cut":
{ Args: { "p_cut": number,"p_revision": number }; Returns: string
                           },
"reopen_application":
{ Args: { "p_rushee_id": string }; Returns: undefined
                           },
"request_active_access":
{ Args: { "p_full_name": string,"p_preferred_name"?: string }; Returns: {
              "approved_at": string | null,
"approved_by": string | null,
"created_at": string,
"id": string,
"is_new_initiate": boolean,
"role": Database["public"]['Enums']["member_role"],
"status": Database["public"]['Enums']["member_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "members"
        isOneToOne: true
        isSetofReturn: false
      } },
"request_test_run":
{ Args: { "p_actives": number,"p_empty_seat"?: boolean,"p_mode"?: string,"p_pace": string,"p_path": string,"p_rushees": number,"p_seat": string,"p_seed": number }; Returns: string
                           },
"retry_release_emails":
{ Args: { "p_cut_id": string }; Returns: number
                           },
"revoke_member":
{ Args: { "p_member_id": string }; Returns: {
              "approved_at": string | null,
"approved_by": string | null,
"created_at": string,
"id": string,
"is_new_initiate": boolean,
"role": Database["public"]['Enums']["member_role"],
"status": Database["public"]['Enums']["member_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "members"
        isOneToOne: true
        isSetofReturn: false
      } },
"rls_report":
{ Args: Record<PropertyKey, never>; Returns: {
              "policy_count": number,"rls_enabled": boolean,"table_name": string
            }[]
                           },
"rotate_check_in_code":
{ Args: { "p_event_id": string }; Returns: undefined
                           },
"rushee_comments":
{ Args: { "p_rushee_id": string }; Returns: {
              "author_name": string,"body": string,"created_at": string,"edited_at": string,"event_name": string,"id": string,"mine": boolean
            }[]
                           },
"save_application":
{ Args: { "p_answers": Json,"p_rushee_id": string }; Returns: undefined
                           },
"set_check_in_open":
{ Args: { "p_event_id": string,"p_open": boolean }; Returns: undefined
                           },
"set_door_active":
{ Args: { "p_member_id": string,"p_on": boolean }; Returns: undefined
                           },
"set_member_role":
{ Args: { "p_member_id": string,"p_role": Database["public"]['Enums']["member_role"] }; Returns: {
              "approved_at": string | null,
"approved_by": string | null,
"created_at": string,
"id": string,
"is_new_initiate": boolean,
"role": Database["public"]['Enums']["member_role"],
"status": Database["public"]['Enums']["member_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "members"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_my_registration_photo":
{ Args: { "p_path": string }; Returns: {
              "created_at": string,
"cycle_id": string,
"id": string,
"major": string,
"prior_rushee_ids": (string)[],
"registration_photo_path": string | null,
"updated_at": string,
"user_id": string,
"year": string
            }
                          SetofOptions: {
        from: "*"
        to: "rushees"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_new_initiate":
{ Args: { "p_member_id": string,"p_value": boolean }; Returns: {
              "approved_at": string | null,
"approved_by": string | null,
"created_at": string,
"id": string,
"is_new_initiate": boolean,
"role": Database["public"]['Enums']["member_role"],
"status": Database["public"]['Enums']["member_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "members"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_test_focus":
{ Args: { "p_cycle_id": string }; Returns: undefined
                           },
"set_vote_exception":
{ Args: { "p_event_id": string,"p_on": boolean,"p_rushee_id": string }; Returns: undefined
                           },
"submit_application":
{ Args: { "p_answers": Json,"p_rushee_id": string }; Returns: undefined
                           },
"test_cycle_cut":
{ Args: { "p_advance": (string)[],"p_by_hand": (string)[],"p_cut": number,"p_cycle_id": string }; Returns: number
                           },
"test_cycle_release":
{ Args: { "p_at": string,"p_cut": number,"p_cycle_id": string }; Returns: string
                           },
"test_cycle_scores":
{ Args: { "p_cut": number,"p_cycle_id": string }; Returns: {
              "rushee_id": string,"score": number
            }[]
                           },
"test_run_command":
{ Args: { "p_command": string,"p_run_id": string,"p_seat"?: string }; Returns: undefined
                           },
"test_rush_heartbeat":
{ Args: { "p_app_url": string }; Returns: undefined
                           },
"test_rush_runner":
{ Args: Record<PropertyKey, never>; Returns: {
              "app_url": string,"heartbeat_at": string,"listening": boolean
            }[]
                           },
"undo_check_in":
{ Args: { "p_event_id": string,"p_rushee_id": string }; Returns: string
                           },
"update_my_rushee_profile":
{ Args: { "p_full_name": string,"p_major": string,"p_phone": string,"p_preferred_name": string,"p_pronouns": string,"p_year": string }; Returns: {
              "created_at": string,
"cycle_id": string,
"id": string,
"major": string,
"prior_rushee_ids": (string)[],
"registration_photo_path": string | null,
"updated_at": string,
"user_id": string,
"year": string
            }
                          SetofOptions: {
        from: "*"
        to: "rushees"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            "application_file_kind": "resume"|"transcript","application_status": "draft"|"submitted"|"reopened","checkin_method": "self"|"manual","cycle_status": "draft"|"active"|"closed","email_status": "queued"|"sending"|"sent"|"failed"|"skipped","member_role": "active"|"admin","member_status": "pending"|"approved"|"revoked","released_status": "registered"|"invited_next_round"|"not_moving_forward"|"application_open"|"interview_booked"|"final_decision","rushee_internal_status": "active"|"cut"|"bid"|"no_bid","test_persona_kind": "rushee"|"active"|"pending"|"new_user","voting_state": "not_started"|"open"|"closed"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "application_file_kind": ["resume", "transcript"],"application_status": ["draft", "submitted", "reopened"],"checkin_method": ["self", "manual"],"cycle_status": ["draft", "active", "closed"],"email_status": ["queued", "sending", "sent", "failed", "skipped"],"member_role": ["active", "admin"],"member_status": ["pending", "approved", "revoked"],"released_status": ["registered", "invited_next_round", "not_moving_forward", "application_open", "interview_booked", "final_decision"],"rushee_internal_status": ["active", "cut", "bid", "no_bid"],"test_persona_kind": ["rushee", "active", "pending", "new_user"],"voting_state": ["not_started", "open", "closed"]
          }
        }
} as const
