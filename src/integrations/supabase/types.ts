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
        ComputedFields: never;
        Insert: {
          created_at?: string;
          delivery_fee_pesewas?: number;
          drop_point?: string;
          food_total_pesewas: number;
          handover_code: string;
          id?: string;
          items: NonNullable<Json>;
          notes?: string;
          order_number: string;
          payment_mode: string;
          status?: string;
          user_id: string;
          vendor_id: string;
        };
        Update: {
          created_at?: string;
          delivery_fee_pesewas?: number;
          drop_point?: string;
          food_total_pesewas?: number;
          handover_code?: string;
          id?: string;
          items?: NonNullable<Json>;
          notes?: string;
          order_number?: string;
          payment_mode?: string;
          status?: string;
          user_id?: string;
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
          description: string;
          id: string;
          is_demo: boolean;
          is_open: boolean;
          name: string;
          rating: number;
          review_count: number;
        };
        ComputedFields: never;
        Insert: {
          billing_status?: string;
          commission_bps?: number;
          cuisine: string;
          description: string;
          id: string;
          is_demo?: boolean;
          is_open?: boolean;
          name: string;
          rating: number;
          review_count?: number;
        };
        Update: {
          billing_status?: string;
          commission_bps?: number;
          cuisine?: string;
          description?: string;
          id?: string;
          is_demo?: boolean;
          is_open?: boolean;
          name?: string;
          rating?: number;
          review_count?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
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
