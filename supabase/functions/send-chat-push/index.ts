import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

Deno.serve(async (req) => {
  try {
    const payload = await req.json();
    const record = payload?.record;

    if (!record?.room_id || !record?.sender_id || record?.is_deleted) {
      return new Response(JSON.stringify({ skipped: true }), { status: 200 });
    }

    // 1. Get room info
    const { data: room } = await supabase
      .from("chat_rooms")
      .select("id, type, title, institute_id")
      .eq("id", record.room_id)
      .maybeSingle();

    if (!room) {
      return new Response(JSON.stringify({ skipped: "room not found" }), {
        status: 200,
      });
    }

    // 2. Get sender name from institute_team_members
    const { data: senderTeam } = await supabase
      .from("institute_team_members")
      .select("full_name")
      .eq("user_id", record.sender_id)
      .eq("institute_id", room.institute_id)
      .maybeSingle();

    const senderName = senderTeam?.full_name?.trim() || "New message";

    // 3. Get recipient user_ids from chat_participants
    const { data: participants } = await supabase
      .from("chat_participants")
      .select("user_id")
      .eq("room_id", record.room_id)
      .neq("user_id", record.sender_id);

    const recipientUserIds = (participants ?? []).map((p) => p.user_id);
    if (recipientUserIds.length === 0) {
      return new Response(JSON.stringify({ sent: 0 }), { status: 200 });
    }

    // 4. Map recipient auth user_ids -> institute_team_members.id (team_member_id)
    const { data: teamMembers } = await supabase
      .from("institute_team_members")
      .select("id, user_id")
      .eq("institute_id", room.institute_id)
      .in("user_id", recipientUserIds)
      .eq("is_active", true);

    const teamMemberIds = (teamMembers ?? []).map((tm) => tm.id);

    const collectedTokens: string[] = [];

    // Fetch from teacher/team push token table (replace table name if different)
    if (teamMemberIds.length > 0) {
      const { data: teamTokens } = await supabase
        .from("institute_team_push_tokens")
        .select("expo_push_token")
        .in("team_member_id", teamMemberIds);

      for (const row of teamTokens ?? []) {
        if (row?.expo_push_token) collectedTokens.push(row.expo_push_token);
      }
    }

    // Also check push_tokens by user_id (for admins/owners)
    const { data: userTokens } = await supabase
      .from("push_tokens")
      .select("expo_push_token")
      .in("user_id", recipientUserIds)
      .eq("is_active", true);

    for (const row of userTokens ?? []) {
      if (row?.expo_push_token) collectedTokens.push(row.expo_push_token);
    }

    const tokens = Array.from(
      new Set(
        collectedTokens.filter(
          (tok) =>
            typeof tok === "string" &&
            (tok.startsWith("ExponentPushToken[") ||
              tok.startsWith("ExpoPushToken[")),
        ),
      ),
    );

    if (tokens.length === 0) {
      return new Response(
        JSON.stringify({ sent: 0, reason: "no matching push tokens" }),
        { status: 200 },
      );
    }

    const roomTitle =
      room.type === "group" ? room.title || "Batch Group" : senderName;

    const notifications = tokens.map((to) => ({
      to,
      sound: "default",
      channelId: "chat",
      title:
        room.type === "group" ? `${roomTitle} • ${senderName}` : senderName,
      body: String(record.content || "").slice(0, 140),
      data: {
        type: "chat_message",
        roomId: room.id,
        roomTitle,
      },
    }));

    const expoRes = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(notifications),
    });

    const result = await expoRes.json();
    return new Response(JSON.stringify({ ok: true, sent: tokens.length, result }), {
      status: 200,
    });
  } catch (err) {
    console.error("send-chat-push error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
    });
  }
});