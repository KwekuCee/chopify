export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      customer_carts: {
        Row: {
          items: NonNullable<Json>;
          notes: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          items?: NonNullable<Json>;
          notes?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          items?: NonNullable<Json>;
          notes?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      menu_items: {
        Row: {
          available: boolean;
          category: string;
          description: string;
          id: string;
          image_key: string;
          name: string;
          price_pesewas: number;
          stock_limit?: number | null;
          vendor_id: string;
        };
        ComputedFields: never;
        Insert: {
          available?: boolean;
          category: string;
          description: string;
          id: string;
          image_key: string;
          name: string;
          price_pesewas: number;
          stock_limit?: number | null;
          vendor_id: string;
        };
        Update: {
          available?: boolean;
          category?: string;
          description?: string;
          id?: string;
          image_key?: string;
          name?: string;
          price_pesewas?: number;
          stock_limit?: number | null;
          vendor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_items_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      preview_orders: {
        Row: {
          assigned_courier_id?: string | null;
          assigned_courier_photo_url?: string | null;
          commission_bps_snapshot?: number;
          created_at: string;
          customer_rating?: number | null;
          delivery_contact_phone?: string;
          delivery_fee_pesewas: number;
          delivery_type?: string;
          delivery_window?: string;
          drop_point: string;
          failed_handover_attempts?: number;
          food_total_pesewas: number;
          handover_code: string;
          handover_point_id?: string | null;
          id: string;
          items: NonNullable<Json>;
          momo_confirmed?: boolean;
          notes: string;
          office_address?: string;
          order_number: string;
          payment_mode: string;
          rating_comment?: string;
          requested_delivery_time?: string;
          status: string;
          updated_at?: string;
          user_id: string;
          vendor_cash_settled?: boolean;
          vendor_id: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_courier_id?: string | null;
          assigned_courier_photo_url?: string | null;
          commission_bps_snapshot?: number;
          created_at?: string;
          customer_rating?: number | null;
          delivery_contact_phone?: string;
          delivery_fee_pesewas?: number;
          delivery_type?: string;
          delivery_window?: string;
          drop_point?: string;
          failed_handover_attempts?: number;
          food_total_pesewas: number;
          handover_code: string;
          handover_point_id?: string | null;
          id?: string;
          items: NonNullable<Json>;
          momo_confirmed?: boolean;
          notes?: string;
          office_address?: string;
          order_number: string;
          payment_mode: string;
          rating_comment?: string;
          requested_delivery_time?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
          vendor_cash_settled?: boolean;
          vendor_id: string;
        };
        Update: {
          assigned_courier_id?: string | null;
          assigned_courier_photo_url?: string | null;
          commission_bps_snapshot?: number;
          created_at?: string;
          customer_rating?: number | null;
          delivery_contact_phone?: string;
          delivery_fee_pesewas?: number;
          delivery_type?: string;
          delivery_window?: string;
          drop_point?: string;
          failed_handover_attempts?: number;
          food_total_pesewas?: number;
          handover_code?: string;
          handover_point_id?: string | null;
          id?: string;
          items?: NonNullable<Json>;
          momo_confirmed?: boolean;
          notes?: string;
          office_address?: string;
          order_number?: string;
          payment_mode?: string;
          rating_comment?: string;
          requested_delivery_time?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
          vendor_cash_settled?: boolean;
          vendor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "preview_orders_vendor_id_fkey";
            columns: ["vendor_id"];
            isOneToOne: false;
            referencedRelation: "vendors";
            referencedColumns: ["id"];
          },
        ];
      };
      vendors: {
        Row: {
          billing_status: string;
          commission_bps: number;
          cuisine: string;
          daily_capacity?: number;
          description: string;
          hygiene_cert_expiry?: string | null;
          hygiene_cert_number?: string;
          id: string;
          is_demo: boolean;
          is_open: boolean;
          menu_mode?: string;
          momo_account_name?: string;
          momo_number?: string;
          name: string;
          opening_hours?: string;
          owner_name?: string;
          owner_user_id?: string | null;
          phone?: string;
          rating: number;
          review_count: number;
          shop_address?: string;
          shop_lat?: number | null;
          shop_lng?: number | null;
          shop_place_id?: string;
          updated_at?: string;
        };
        ComputedFields: never;
        Insert: {
          billing_status?: string;
          commission_bps?: number;
          cuisine: string;
          daily_capacity?: number;
          description: string;
          hygiene_cert_expiry?: string | null;
          hygiene_cert_number?: string;
          id: string;
          is_demo?: boolean;
          is_open?: boolean;
          menu_mode?: string;
          momo_account_name?: string;
          momo_number?: string;
          name: string;
          opening_hours?: string;
          owner_name?: string;
          owner_user_id?: string | null;
          phone?: string;
          rating: number;
          review_count?: number;
          shop_address?: string;
          shop_lat?: number | null;
          shop_lng?: number | null;
          shop_place_id?: string;
          updated_at?: string;
        };
        Update: {
          billing_status?: string;
          commission_bps?: number;
          cuisine?: string;
          daily_capacity?: number;
          description?: string;
          hygiene_cert_expiry?: string | null;
          hygiene_cert_number?: string;
          id?: string;
          is_demo?: boolean;
          is_open?: boolean;
          menu_mode?: string;
          momo_account_name?: string;
          momo_number?: string;
          name?: string;
          opening_hours?: string;
          owner_name?: string;
          owner_user_id?: string | null;
          phone?: string;
          rating?: number;
          review_count?: number;
          shop_address?: string;
          shop_lat?: number | null;
          shop_lng?: number | null;
          shop_place_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      portal_accounts: {
        Row: {
          auth_user_id: string | null;
          courier_profile: Json | null;
          created_at: string;
          customer_preferences: NonNullable<Json>;
          default_drop_point: string;
          email: string;
          full_name: string;
          full_name_locked: boolean;
          id: string;
          onboarding_status: string;
          password_hash: string | null;
          password_set: boolean;
          phone: string;
          profile_completed: boolean;
          role: string;
          saved_office_address: string;
          updated_at: string;
          vendor_profile: Json | null;
          welcome_email_sent_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          auth_user_id?: string | null;
          courier_profile?: Json | null;
          created_at?: string;
          customer_preferences?: NonNullable<Json>;
          default_drop_point?: string;
          email?: string;
          full_name?: string;
          full_name_locked?: boolean;
          id?: string;
          onboarding_status?: string;
          password_hash?: string | null;
          password_set?: boolean;
          phone?: string;
          profile_completed?: boolean;
          role: string;
          saved_office_address?: string;
          updated_at?: string;
          vendor_profile?: Json | null;
          welcome_email_sent_at?: string | null;
        };
        Update: {
          auth_user_id?: string | null;
          courier_profile?: Json | null;
          customer_preferences?: NonNullable<Json>;
          default_drop_point?: string;
          email?: string;
          full_name?: string;
          full_name_locked?: boolean;
          onboarding_status?: string;
          password_hash?: string | null;
          password_set?: boolean;
          phone?: string;
          profile_completed?: boolean;
          role?: string;
          saved_office_address?: string;
          updated_at?: string;
          vendor_profile?: Json | null;
          welcome_email_sent_at?: string | null;
        };
        Relationships: [];
      };
      otp_challenges: {
        Row: {
          attempts: number;
          challenge_key: string;
          code_hash: string;
          expires_at: number;
          full_name: string;
          last_requested_at?: number | null;
          locked_until: number | null;
          phone: string;
          request_count?: number;
          role: string;
          salt: string;
          updated_at: string;
          window_start_at?: number | null;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          challenge_key: string;
          code_hash: string;
          expires_at: number;
          full_name?: string;
          last_requested_at?: number | null;
          locked_until?: number | null;
          phone: string;
          request_count?: number;
          role: string;
          salt: string;
          updated_at?: string;
          window_start_at?: number | null;
        };
        Update: {
          attempts?: number;
          challenge_key?: string;
          code_hash?: string;
          expires_at?: number;
          full_name?: string;
          last_requested_at?: number | null;
          locked_until?: number | null;
          phone?: string;
          request_count?: number;
          role?: string;
          salt?: string;
          updated_at?: string;
          window_start_at?: number | null;
        };
        Relationships: [];
      };
      admin_auth_settings: {
        Row: {
          enrolled: boolean;
          failed_attempts: number;
          id: string;
          last_used_step: number | null;
          locked_until: number | null;
          recovery_passcode_hash: string | null;
          totp_secret_base32: string;
          updated_at: string;
          username: string;
        };
        ComputedFields: never;
        Insert: {
          enrolled?: boolean;
          failed_attempts?: number;
          id?: string;
          last_used_step?: number | null;
          locked_until?: number | null;
          recovery_passcode_hash?: string | null;
          totp_secret_base32: string;
          updated_at?: string;
          username?: string;
        };
        Update: {
          enrolled?: boolean;
          failed_attempts?: number;
          last_used_step?: number | null;
          locked_until?: number | null;
          recovery_passcode_hash?: string | null;
          totp_secret_base32?: string;
          updated_at?: string;
          username?: string;
        };
        Relationships: [];
      };
      couriers: {
        Row: {
          account_id: string | null;
          assigned_gate_ids?: Json;
          assigned_institution_id?: string | null;
          courier_tier?: string;
          credit_balance_pesewas: number;
          email: string;
          full_name: string;
          ghana_card_id: string;
          guarantor_name: string;
          guarantor_phone: string;
          id: string;
          institution_access_note?: string;
          liveness_status: string;
          low_bond_alert_threshold_pesewas?: number;
          momo_number: string;
          operating_zones?: Json;
          phone: string;
          plate_number: string;
          probation_completed_drops: number;
          probation_graduated: boolean;
          probation_limit_drops: number;
          preferred_zone: string;
          security_bond_pesewas: number;
          security_bond_reference: string;
          security_bond_status: string;
          profile_photo_url: string;
          status: string;
          updated_at: string;
          user_id: string | null;
          vehicle_type: string;
        };
        ComputedFields: never;
        Insert: {
          account_id?: string | null;
          assigned_gate_ids?: Json;
          assigned_institution_id?: string | null;
          courier_tier?: string;
          credit_balance_pesewas?: number;
          email?: string;
          full_name: string;
          ghana_card_id?: string;
          guarantor_name?: string;
          guarantor_phone?: string;
          id?: string;
          institution_access_note?: string;
          liveness_status?: string;
          low_bond_alert_threshold_pesewas?: number;
          momo_number?: string;
          operating_zones?: Json;
          phone: string;
          plate_number?: string;
          probation_completed_drops?: number;
          probation_graduated?: boolean;
          probation_limit_drops?: number;
          preferred_zone?: string;
          security_bond_pesewas?: number;
          security_bond_reference?: string;
          security_bond_status?: string;
          profile_photo_url?: string;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          vehicle_type?: string;
        };
        Update: {
          account_id?: string | null;
          assigned_gate_ids?: Json;
          assigned_institution_id?: string | null;
          courier_tier?: string;
          credit_balance_pesewas?: number;
          email?: string;
          full_name?: string;
          ghana_card_id?: string;
          guarantor_name?: string;
          guarantor_phone?: string;
          institution_access_note?: string;
          liveness_status?: string;
          low_bond_alert_threshold_pesewas?: number;
          momo_number?: string;
          operating_zones?: Json;
          phone?: string;
          plate_number?: string;
          probation_completed_drops?: number;
          probation_graduated?: boolean;
          probation_limit_drops?: number;
          preferred_zone?: string;
          security_bond_pesewas?: number;
          security_bond_reference?: string;
          security_bond_status?: string;
          profile_photo_url?: string;
          status?: string;
          updated_at?: string;
          user_id?: string | null;
          vehicle_type?: string;
        };
        Relationships: [];
      };
      chopgate_live_orders: {
        Row: {
          assigned_courier_id: string | null;
          created_at: string;
          customer_account_id: string | null;
          customer_phone: string;
          emit_events: boolean;
          id: string;
          order_data: NonNullable<Json>;
          order_number: string;
          status: string;
          updated_at: string;
          vendor_id: string;
        };
        Insert: {
          assigned_courier_id?: string | null;
          created_at?: string;
          customer_account_id?: string | null;
          customer_phone?: string;
          emit_events?: boolean;
          id: string;
          order_data: NonNullable<Json>;
          order_number: string;
          status: string;
          updated_at?: string;
          vendor_id: string;
        };
        Update: {
          assigned_courier_id?: string | null;
          created_at?: string;
          customer_account_id?: string | null;
          customer_phone?: string;
          emit_events?: boolean;
          id?: string;
          order_data?: NonNullable<Json>;
          order_number?: string;
          status?: string;
          updated_at?: string;
          vendor_id?: string;
        };
        Relationships: [];
      };
      chopgate_order_events: {
        Row: {
          event_type: string;
          id: string;
          occurred_at: string;
          order_id: string;
          vendor_id: string;
        };
        Insert: {
          event_type: string;
          id?: string;
          occurred_at?: string;
          order_id: string;
          vendor_id: string;
        };
        Update: {
          event_type?: string;
          id?: string;
          occurred_at?: string;
          order_id?: string;
          vendor_id?: string;
        };
        Relationships: [];
      };
      lunch_slots: {
        Row: {
          created_at: string;
          cutoff_at: string;
          drop_point: string;
          handover_at: string;
          id: string;
          max_orders_per_run: number;
          max_orders_per_slot: number;
          slot_date: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          cutoff_at: string;
          drop_point?: string;
          handover_at: string;
          id?: string;
          max_orders_per_run?: number;
          max_orders_per_slot?: number;
          slot_date: string;
          status?: string;
        };
        Update: {
          cutoff_at?: string;
          drop_point?: string;
          handover_at?: string;
          max_orders_per_run?: number;
          max_orders_per_slot?: number;
          status?: string;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          assigned_courier_photo_url?: string | null;
          commission_bps_snapshot: number;
          created_at: string;
          delivered_at: string | null;
          delivery_fee_pesewas: number;
          delivery_window?: string;
          drop_point: string;
          failure_reason: string | null;
          food_total_pesewas: number;
          handover_code: string;
          handover_locked: boolean;
          id: string;
          items: NonNullable<Json>;
          momo_confirmed_at: string | null;
          notes: string;
          order_number: string;
          payment_mode: string;
          requested_delivery_time?: string;
          rider_id: string | null;
          run_id: string | null;
          slot_id: string;
          status: string;
          user_id: string;
          vendor_id: string;
          wrong_code_attempts: number;
        };
        ComputedFields: never;
        Insert: {
          assigned_courier_photo_url?: string | null;
          commission_bps_snapshot: number;
          delivery_fee_pesewas?: number;
          delivery_window?: string;
          drop_point?: string;
          food_total_pesewas: number;
          handover_code: string;
          items: NonNullable<Json>;
          notes?: string;
          order_number: string;
          payment_mode: string;
          requested_delivery_time?: string;
          slot_id: string;
          status?: string;
          user_id: string;
          vendor_id: string;
        };
        Update: {
          assigned_courier_photo_url?: string | null;
          delivery_fee_pesewas?: number;
          delivery_window?: string;
          momo_confirmed_at?: string | null;
          requested_delivery_time?: string;
          rider_id?: string | null;
          run_id?: string | null;
          status?: string;
        };
        Relationships: [];
      };
      riders: {
        Row: {
          available_credit_pesewas: number;
          cash_held_pesewas: number;
          created_at: string;
          full_name: string;
          guarantor_name: string;
          id: string;
          is_online: boolean;
          momo_number: string;
          national_id_ref: string;
          reserved_credit_pesewas: number;
          status: string;
          strikes_30d: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          full_name: string;
          momo_number: string;
          user_id: string;
        };
        Update: {
          is_online?: boolean;
          status?: string;
        };
        Relationships: [];
      };
      rider_ledger_entries: {
        Row: {
          amount_pesewas: number;
          balance_after_pesewas: number;
          created_at: string;
          created_by: string | null;
          entry_type: string;
          id: string;
          idempotency_key: string | null;
          reason: string;
          reference_id: string | null;
          rider_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_pesewas: number;
          balance_after_pesewas: number;
          entry_type: string;
          reason?: string;
          reference_id?: string | null;
          rider_id: string;
        };
        Update: never;
        Relationships: [];
      };
      vendor_statements: {
        Row: {
          adjustments_pesewas: number;
          commission_pesewas: number;
          due_at: string;
          food_subtotal_pesewas: number;
          grace_until: string;
          id: string;
          issued_at: string;
          order_count: number;
          paid_at: string | null;
          paid_pesewas: number;
          status: string;
          vendor_id: string;
          week_end: string;
          week_start: string;
        };
        ComputedFields: never;
        Insert: {
          due_at: string;
          grace_until: string;
          vendor_id: string;
          week_end: string;
          week_start: string;
        };
        Update: {
          paid_at?: string | null;
          paid_pesewas?: number;
          status?: string;
        };
        Relationships: [];
      };
      order_audit_log: {
        Row: {
          actor_label: string;
          actor_user_id: string | null;
          created_at: string;
          event: string;
          id: string;
          metadata: NonNullable<Json>;
          order_id: string | null;
          order_number: string;
          reason: string;
        };
        ComputedFields: never;
        Insert: {
          actor_label: string;
          event: string;
          order_number: string;
          reason?: string;
        };
        Update: never;
        Relationships: [];
      };
      rider_credit_refunds: {
        Row: {
          admin_fee_pesewas: number;
          approved_by: string | null;
          created_at: string;
          id: string;
          net_pesewas: number;
          provider_ref: string | null;
          requested_pesewas: number;
          rider_id: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          admin_fee_pesewas: number;
          approved_by?: string | null;
          created_at?: string;
          id?: string;
          net_pesewas: number;
          provider_ref?: string | null;
          requested_pesewas: number;
          rider_id: string;
          status?: string;
          updated_at?: string;
        };
        Update: {
          approved_by?: string | null;
          provider_ref?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      support_tickets: {
        Row: {
          account_id?: string | null;
          admin_notes?: string;
          category: string;
          created_at: string;
          description: string;
          id: string;
          message?: string;
          order_id: string | null;
          order_number?: string;
          photo_url: string | null;
          resend_message_id?: string | null;
          sender_email?: string;
          sender_name?: string;
          sender_phone?: string;
          sender_role?: string;
          status: string;
          subject?: string;
          target_inbox?: string;
          ticket_number?: string;
          updated_at?: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_id?: string | null;
          admin_notes?: string;
          category: string;
          created_at?: string;
          description: string;
          id?: string;
          message?: string;
          order_id?: string | null;
          order_number?: string;
          photo_url?: string | null;
          resend_message_id?: string | null;
          sender_email?: string;
          sender_name?: string;
          sender_phone?: string;
          sender_role?: string;
          status?: string;
          subject?: string;
          target_inbox?: string;
          ticket_number?: string;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          admin_notes?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      account_deletion_requests: {
        Row: {
          account_id: string;
          admin_notes: string;
          created_at: string;
          id: string;
          reason: string;
          registered_at: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          role: string;
          status: string;
          updated_at: string;
          user_email: string;
          user_full_name: string;
          user_id: string | null;
          user_phone: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          admin_notes?: string;
          created_at?: string;
          id?: string;
          reason: string;
          registered_at?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          role?: string;
          status?: string;
          updated_at?: string;
          user_email?: string;
          user_full_name?: string;
          user_id?: string | null;
          user_phone?: string;
        };
        Update: {
          admin_notes?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      courier_credit_ledger: {
        Row: {
          amount_pesewas: number;
          balance_after_pesewas: number;
          courier_id: string;
          created_at: string;
          entry_type: string;
          id: string;
          reason: string;
          reference_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_pesewas: number;
          balance_after_pesewas: number;
          courier_id: string;
          created_at?: string;
          entry_type: string;
          id?: string;
          reason?: string;
          reference_id?: string;
        };
        Update: never;
        Relationships: [];
      };
      web_push_subscriptions: {
        Row: {
          account_id: string;
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          last_sent_at: string | null;
          p256dh: string;
          role: string;
          updated_at: string;
          user_agent: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          last_sent_at?: string | null;
          p256dh: string;
          role: string;
          updated_at?: string;
          user_agent?: string | null;
        };
        Update: {
          account_id?: string;
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          last_sent_at?: string | null;
          p256dh?: string;
          role?: string;
          updated_at?: string;
          user_agent?: string | null;
        };
        Relationships: [];
      };
      notification_delivery_logs: {
        Row: {
          account_id: string | null;
          channel: string;
          created_at: string;
          event_type: string;
          id: string;
          order_id: string | null;
          order_number: string | null;
          provider_message: string | null;
          recipient_masked: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          account_id?: string | null;
          channel: string;
          created_at?: string;
          event_type: string;
          id?: string;
          order_id?: string | null;
          order_number?: string | null;
          provider_message?: string | null;
          recipient_masked: string;
          status: string;
        };
        Update: {
          account_id?: string | null;
          channel?: string;
          created_at?: string;
          event_type?: string;
          id?: string;
          order_id?: string | null;
          order_number?: string | null;
          provider_message?: string | null;
          recipient_masked?: string;
          status?: string;
        };
        Relationships: [];
      };
      ops_state_snapshots: {
        Row: {
          key: string;
          payload: Json;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          key: string;
          payload?: Json;
          updated_at?: string;
        };
        Update: {
          key?: string;
          payload?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_credit_courier_bond_to_wallet: {
        Args: { p_amount_pesewas?: number; p_courier_account_id: string };
        Returns: Json;
      };
      admin_hard_delete_order: {
        Args: { p_order_id?: string; p_order_number?: string };
        Returns: Json;
      };
      admin_review_account_deletion: {
        Args: { p_admin_notes?: string; p_decision: string; p_request_id: string };
        Returns: Json;
      };
      place_preview_order: {
        Args: { p_items: Json; p_notes: string; p_payment_mode: string };
        Returns: {
          created_at: string;
          delivery_fee_pesewas: number;
          drop_point: string;
          food_total_pesewas: number;
          handover_code: string;
          id: string;
          items: NonNullable<Json>;
          notes: string;
          order_number: string;
          payment_mode: string;
          status: string;
          user_id: string;
          vendor_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "preview_orders";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      verify_handover: {
        Args: { p_order_id: string; p_code: string };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
