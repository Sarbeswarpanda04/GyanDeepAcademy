import { supabase } from "./supabase";

export type ChatRole = "admin" | "teacher" | "student";

export type InstituteMemberOption = {
  user_id: string;
  role: string;
  full_name: string;
  phone?: string | null;
};

export async function getOrCreateDirectRoom(
  instituteId: string,
  currentUserId: string,
  otherUserId: string,
): Promise<string> {
  const { data: myRooms, error: myErr } = await supabase
    .from("chat_participants")
    .select("room_id, chat_rooms!inner(id, type, institute_id)")
    .eq("user_id", currentUserId)
    .eq("chat_rooms.type", "direct")
    .eq("chat_rooms.institute_id", instituteId);

  if (myErr) throw myErr;

  const candidateIds = (myRooms ?? []).map((r: any) => r.room_id);

  if (candidateIds.length > 0) {
    const { data: shared } = await supabase
      .from("chat_participants")
      .select("room_id")
      .eq("user_id", otherUserId)
      .in("room_id", candidateIds)
      .limit(1)
      .maybeSingle();

    if (shared?.room_id) {
      return shared.room_id;
    }
  }

  const { data: newRoom, error: roomErr } = await supabase
    .from("chat_rooms")
    .insert({
      institute_id: instituteId,
      type: "direct",
      created_by: currentUserId,
    })
    .select("id")
    .single();

  if (roomErr || !newRoom) {
    throw roomErr || new Error("Could not create direct chat room.");
  }

  const { error: partErr } = await supabase.from("chat_participants").insert([
    { room_id: newRoom.id, user_id: currentUserId },
    { room_id: newRoom.id, user_id: otherUserId },
  ]);

  if (partErr) throw partErr;

  return newRoom.id;
}

export async function createGroupChatRoom(
  instituteId: string,
  creatorUserId: string,
  title: string,
  memberUserIds: string[],
): Promise<string> {
  const uniqueMembers = Array.from(new Set([creatorUserId, ...memberUserIds]));

  const { data: room, error: roomErr } = await supabase
    .from("chat_rooms")
    .insert({
      institute_id: instituteId,
      type: "group",
      title: title.trim(),
      created_by: creatorUserId,
    })
    .select("id")
    .single();

  if (roomErr || !room) {
    throw roomErr || new Error("Could not create group chat.");
  }

  const rows = uniqueMembers.map((uid) => ({
    room_id: room.id,
    user_id: uid,
  }));

  const { error: partErr } = await supabase
    .from("chat_participants")
    .insert(rows);

  if (partErr) throw partErr;

  return room.id;
}

export async function fetchInstituteDirectory(
  instituteId: string,
  currentUserId: string,
): Promise<InstituteMemberOption[]> {
  const [teamRes, ownersRes] = await Promise.all([
    supabase
      .from("institute_team_members")
      .select("user_id, full_name, phone, role")
      .eq("institute_id", instituteId)
      .eq("is_active", true)
      .not("user_id", "is", null),
    supabase
      .from("institute_members")
      .select("user_id, role")
      .eq("institute_id", instituteId),
  ]);

  if (teamRes.error) {
    console.warn("[chatService] team members fetch error:", teamRes.error.message);
  }
  if (ownersRes.error) {
    console.warn("[chatService] institute_members fetch error:", ownersRes.error.message);
  }

  const map = new Map<string, InstituteMemberOption>();

  // 1. Add teachers / team members (has full_name & phone)
  for (const row of teamRes.data ?? []) {
    if (!row.user_id || row.user_id === currentUserId) continue;
    map.set(row.user_id, {
      user_id: row.user_id,
      role: row.role || "teacher",
      full_name: row.full_name?.trim() || "Teacher",
      phone: row.phone ?? null,
    });
  }

  // 2. Add owners/managers from institute_members if not already in map
  for (const row of ownersRes.data ?? []) {
    if (!row.user_id || row.user_id === currentUserId || map.has(row.user_id)) {
      continue;
    }
    map.set(row.user_id, {
      user_id: row.user_id,
      role: row.role || "admin",
      full_name:
        row.role === "owner"
          ? "Institute Owner"
          : `Admin (${String(row.user_id).slice(0, 6)})`,
      phone: null,
    });
  }

  return Array.from(map.values()).sort((a, b) =>
    a.full_name.localeCompare(b.full_name),
  );
}