
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ======================================================
// CONFIGURATION
// ======================================================

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BUCKET_SIZE = 100;
const CLAIM_TIMEOUT_MINUTES = 10;

type Slot = "morning" | "afternoon";

type TeamMember = {
  id: string;
  institute_id: string;
  staff_id: string | null;
  full_name: string | null;
};

type TimetableEntry = {
  id: string;
  institute_id: string;
  class_id: string;
  day_of_week: string;
  batch_id: string;
  period_id: string;
  subject_id: string;
  teacher_id: string;
};

type NotificationTemplate = {
  institute_id: string;
  slot: Slot;
  greeting_template: string;
  title_template: string;
  message_template: string;
  is_enabled: boolean;
};

type PushToken = {
  institute_id: string;
  team_member_id: string;
  expo_push_token: string;
};

type ExpoTicket = {
  status?: string;
  id?: string;
  message?: string;
  details?: {
    error?: string;
  };
};

type ExpoTicketResult = {
  token: string;
  ticket: ExpoTicket;
};

const DEFAULT_TEMPLATES: Record<
  Slot,
  Omit<NotificationTemplate, "institute_id">
> = {
  morning: {
    slot: "morning",
    greeting_template: "Good morning, {firstName}.",
    title_template: "Your Teaching Timetable",
    message_template:
      "You have {classCount} classes scheduled today: {classes}.",
    is_enabled: true,
  },

  afternoon: {
    slot: "afternoon",
    greeting_template: "Good afternoon, {firstName}.",
    title_template: "Your Teaching Timetable",
    message_template:
      "You have {classCount} classes scheduled today: {classes}.",
    is_enabled: true,
  },
};

// ======================================================
// RESPONSE
// ======================================================

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

// ======================================================
// DATE HELPERS
// ======================================================

function localDateAndDay() {
  const now = new Date();

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const part = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const date =
    `${part("year")}-${part("month")}-${part("day")}`;

  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
  }).format(now);

  return { date, day };
}

function formatDisplayDate(value: string) {
  const date = new Date(`${value}T00:00:00+05:30`);

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

// ======================================================
// STRING HELPERS
// ======================================================

function getFirstName(fullName: string | null) {
  const cleaned = (fullName ?? "")
    .trim()
    .replace(/\s+/g, " ");

  return cleaned.split(" ")[0] || "Teacher";
}

function formatTime(value: string) {
  if (!value) return "";

  const [hours, minutes] = value.split(":").map(Number);

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes)
  ) {
    return value;
  }

  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;

  return `${displayHour}:${String(minutes).padStart(2, "0")} ${period}`;
}

function applyTemplate(
  template: string,
  values: Record<string, string>,
) {
  return template.replace(
    /\{(firstName|academyName|date|classCount|classes|slot)\}/g,
    (_match, key: string) => values[key] ?? `{${key}}`,
  );
}

// ======================================================
// EXPO PUSH NOTIFICATIONS
// ======================================================

async function sendExpoMessages(
  messages: Array<Record<string, unknown>>,
): Promise<{
  accepted: number;
  failed: number;
  results: ExpoTicketResult[];
  errors: string[];
}> {
  let accepted = 0;
  let failed = 0;

  const results: ExpoTicketResult[] = [];
  const errors: string[] = [];

  if (messages.length === 0) {
    return {
      accepted: 0,
      failed: 0,
      results: [],
      errors: [],
    };
  }

  const expoAccessToken = Deno.env.get("EXPO_ACCESS_TOKEN");

  for (let i = 0; i < messages.length; i += BUCKET_SIZE) {
    const batch = messages.slice(i, i + BUCKET_SIZE);

    const headers: Record<string, string> = {
      Accept: "application/json",
      "Accept-encoding": "gzip, deflate",
      "Content-Type": "application/json",
    };

    if (expoAccessToken) {
      headers.Authorization = `Bearer ${expoAccessToken}`;
    }

    const response = await fetch(
      "https://exp.host/--/api/v2/push/send",
      {
        method: "POST",
        headers,
        body: JSON.stringify(batch),
      },
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        `Expo API HTTP ${response.status}: ${
          JSON.stringify(result).slice(0, 700)
        }`,
      );
    }

    const tickets: ExpoTicket[] = Array.isArray(result?.data)
      ? result.data
      : [];

    for (let index = 0; index < batch.length; index++) {
      const token = String(batch[index].to ?? "");

      const ticket: ExpoTicket = tickets[index] ?? {
        status: "error",
        message: "Expo returned no ticket for this device.",
      };

      results.push({ token, ticket });

      if (ticket.status === "ok") {
        accepted++;
      } else {
        failed++;

        errors.push(
          `${ticket.details?.error ?? "ExpoError"}: ${
            ticket.message ?? "Push rejected"
          }`,
        );
      }
    }
  }

  return {
    accepted,
    failed,
    results,
    errors,
  };
}

// ======================================================
// LOG UPDATE
// ======================================================

async function updateNotificationLog(
  admin: ReturnType<typeof createClient>,
  member: TeamMember,
  date: string,
  slot: Slot,
  values: {
    status: "accepted" | "failed";
    push_count: number;
    expo_ticket_ids: (string | null)[];
    error_message: string | null;
  },
) {
  const { error } = await admin
    .from("teacher_daily_schedule_notification_logs")
    .update({
      ...values,
      sent_at: new Date().toISOString(),
    })
    .eq("institute_id", member.institute_id)
    .eq("team_member_id", member.id)
    .eq("schedule_date", date)
    .eq("notification_slot", slot);

  if (error) {
    throw new Error(`Notification log update failed: ${error.message}`);
  }
}

// ======================================================
// MAIN EDGE FUNCTION
// ======================================================

Deno.serve(async (req: Request) => {
  // CORS
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return reply(
      { success: false, error: "Method not allowed." },
      405,
    );
  }

  // ----------------------------------------------------
  // AUTHENTICATION
  // ----------------------------------------------------

  const expectedSecret = Deno.env.get(
    "DAILY_SCHEDULE_CRON_SECRET",
  );

  const receivedSecret = req.headers.get("x-cron-secret");

  if (
    !expectedSecret ||
    !receivedSecret ||
    receivedSecret !== expectedSecret
  ) {
    return reply(
      {
        success: false,
        error: "Unauthorized scheduler request.",
      },
      401,
    );
  }

  try {
    // --------------------------------------------------
    // ENVIRONMENT
    // --------------------------------------------------

    const supabaseUrl = Deno.env.get("SUPABASE_URL");

    const serviceRoleKey = Deno.env.get(
      "SUPABASE_SERVICE_ROLE_KEY",
    );

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error(
        "Supabase Edge Function environment is incomplete.",
      );
    }

    const admin = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    // --------------------------------------------------
    // REQUEST BODY
    // --------------------------------------------------

    const body = await req.json().catch(() => ({}));

    const slot = body?.slot as Slot;

    if (slot !== "morning" && slot !== "afternoon") {
      return reply(
        {
          success: false,
          error: "slot must be morning or afternoon.",
        },
        400,
      );
    }

    // --------------------------------------------------
    // CURRENT INDIA DATE
    // --------------------------------------------------

    const { date, day } = localDateAndDay();

    console.log(
      `[daily-schedule] Starting ${slot} notification for ${date} (${day})`,
    );

    // --------------------------------------------------
    // GET ACTIVE TEACHERS
    // --------------------------------------------------

    const { data: members, error: memberError } = await admin
      .from("institute_team_members")
      .select("id,institute_id,staff_id,full_name")
      .eq("role", "teacher")
      .eq("is_active", true)
      .not("staff_id", "is", null);

    if (memberError) {
      throw new Error(
        `Teacher lookup failed: ${memberError.message}`,
      );
    }

    if (!members?.length) {
      return reply({
        success: true,
        date,
        day,
        slot,
        teachers: 0,
        sent: 0,
        skipped: 0,
        failed: 0,
        outcomes: [],
      });
    }

    const teacherMembers = members as TeamMember[];

    const instituteIds = [
      ...new Set(
        teacherMembers.map((member) => member.institute_id),
      ),
    ];

    // --------------------------------------------------
    // GET TODAY'S TIMETABLE
    // --------------------------------------------------

    const { data: entries, error: entryError } = await admin
      .from("institute_timetable_entries")
      .select(
        "id,institute_id,class_id,day_of_week,batch_id,period_id,subject_id,teacher_id",
      )
      .in("institute_id", instituteIds)
      .ilike("day_of_week", day);

    if (entryError) {
      throw new Error(
        `Timetable lookup failed: ${entryError.message}`,
      );
    }

    const timetable = (entries ?? []) as TimetableEntry[];

    if (!timetable.length) {
      return reply({
        success: true,
        date,
        day,
        slot,
        teachers: teacherMembers.length,
        sent: 0,
        skipped: teacherMembers.length,
        failed: 0,
        outcomes: teacherMembers.map((member) => ({
          teacher: member.full_name,
          result: "no_timetable_today",
        })),
      });
    }

    // --------------------------------------------------
    // COLLECT IDs
    // --------------------------------------------------

    const classIds = [
      ...new Set(timetable.map((entry) => entry.class_id)),
    ];

    const batchIds = [
      ...new Set(timetable.map((entry) => entry.batch_id)),
    ];

    const periodIds = [
      ...new Set(timetable.map((entry) => entry.period_id)),
    ];

    const subjectIds = [
      ...new Set(timetable.map((entry) => entry.subject_id)),
    ];

    // --------------------------------------------------
    // FETCH RELATED DATA
    // --------------------------------------------------

    const [
      classRes,
      batchRes,
      periodRes,
      subjectRes,
      tokenRes,
      instituteRes,
      templateRes,
    ] = await Promise.all([
      admin
        .from("institute_classes")
        .select("id,name,institute_id")
        .in("id", classIds),

      admin
        .from("institute_batches")
        .select("id,name,is_active")
        .in("id", batchIds),

      admin
        .from("institute_batch_periods")
        .select("id,period_number,start_time,end_time")
        .in("id", periodIds),

      admin
        .from("institute_subjects")
        .select("id,name")
        .in("id", subjectIds),

      admin
        .from("teacher_push_tokens")
        .select("institute_id,team_member_id,expo_push_token")
        .in("institute_id", instituteIds),

      admin
        .from("institutes")
        .select("id,name")
        .in("id", instituteIds),

      admin
        .from("institute_notification_templates")
        .select(
          "institute_id,slot,greeting_template,title_template,message_template,is_enabled",
        )
        .in("institute_id", instituteIds),
    ]);

    const queryResults = [
      classRes,
      batchRes,
      periodRes,
      subjectRes,
      tokenRes,
      instituteRes,
      templateRes,
    ];

    for (const result of queryResults) {
      if (result.error) {
        throw new Error(result.error.message);
      }
    }

    // --------------------------------------------------
    // CREATE LOOKUP MAPS
    // --------------------------------------------------

    const classes = new Map(
      (classRes.data ?? []).map((row: any) => [row.id, row]),
    );

    const batches = new Map(
      (batchRes.data ?? []).map((row: any) => [row.id, row]),
    );

    const periods = new Map(
      (periodRes.data ?? []).map((row: any) => [row.id, row]),
    );

    const subjects = new Map(
      (subjectRes.data ?? []).map((row: any) => [row.id, row]),
    );

    const institutes = new Map(
      (instituteRes.data ?? []).map((row: any) => [row.id, row]),
    );

    // --------------------------------------------------
    // TEMPLATES
    // --------------------------------------------------

    const templatesByInstitute = new Map<
      string,
      Partial<Record<Slot, NotificationTemplate>>
    >();

    for (const row of (templateRes.data ?? []) as NotificationTemplate[]) {
      if (row.slot !== "morning" && row.slot !== "afternoon") {
        continue;
      }

      const existing =
        templatesByInstitute.get(row.institute_id) ?? {};

      existing[row.slot] = row;

      templatesByInstitute.set(row.institute_id, existing);
    }

    // --------------------------------------------------
    // GROUP TIMETABLE BY INSTITUTE + STAFF
    // --------------------------------------------------

    const entriesByStaff = new Map<string, TimetableEntry[]>();

    for (const entry of timetable) {
      const key =
        `${entry.institute_id}:${entry.teacher_id}`;

      const current = entriesByStaff.get(key) ?? [];

      current.push(entry);

      entriesByStaff.set(key, current);
    }

    // --------------------------------------------------
    // GROUP TOKENS BY INSTITUTE + TEAM MEMBER
    // --------------------------------------------------

    const tokensByMember = new Map<string, string[]>();

    for (const row of (tokenRes.data ?? []) as PushToken[]) {
      if (!row.expo_push_token || !row.team_member_id) {
        continue;
      }

      const key =
        `${row.institute_id}:${row.team_member_id}`;

      const current = tokensByMember.get(key) ?? [];

      if (!current.includes(row.expo_push_token)) {
        current.push(row.expo_push_token);
      }

      tokensByMember.set(key, current);
    }

    // --------------------------------------------------
    // COUNTERS
    // --------------------------------------------------

    let sentTeachers = 0;
    let skippedTeachers = 0;
    let failedTeachers = 0;

    let acceptedDevices = 0;
    let failedDevices = 0;

    const outcomes: Array<Record<string, unknown>> = [];

    // ==================================================
    // PROCESS EACH TEACHER
    // ==================================================

    for (const member of teacherMembers) {
      try {
        if (!member.staff_id) {
          skippedTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result: "missing_staff_id",
          });

          continue;
        }

        // ----------------------------------------------
        // GET TEACHER TIMETABLE
        // ----------------------------------------------

        const timetableKey =
          `${member.institute_id}:${member.staff_id}`;

        const assignedEntries =
          entriesByStaff.get(timetableKey) ?? [];

        const assigned = assignedEntries
          .filter((entry) => {
            const batch = batches.get(entry.batch_id) as
              | { is_active: boolean | null }
              | undefined;

            return batch?.is_active !== false;
          })
          .map((entry) => {
            const cls = classes.get(entry.class_id) as
              | { id: string; name: string; institute_id: string }
              | undefined;

            const subject = subjects.get(entry.subject_id) as
              | { id: string; name: string }
              | undefined;

            const period = periods.get(entry.period_id) as
              | {
                  id: string;
                  period_number: number | null;
                  start_time: string | null;
                  end_time: string | null;
                }
              | undefined;

            if (!cls || !subject || !period) {
              return null;
            }

            // Protect against cross-institute class references.
            if (cls.institute_id !== member.institute_id) {
              return null;
            }

            return {
              className: String(cls.name),
              subjectName: String(subject.name),
              periodNumber: Number(period.period_number ?? 0),
              startTime: String(period.start_time ?? ""),
              endTime: String(period.end_time ?? ""),
            };
          })
          .filter(
            (item): item is NonNullable<typeof item> =>
              item !== null,
          )
          .sort(
            (a, b) =>
              a.startTime.localeCompare(b.startTime) ||
              a.periodNumber - b.periodNumber,
          );

        if (!assigned.length) {
          skippedTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result: "no_valid_timetable_entries",
          });

          continue;
        }

        // ----------------------------------------------
        // GET TEACHER TOKENS
        // ----------------------------------------------

        const tokenKey =
          `${member.institute_id}:${member.id}`;

        const tokens = tokensByMember.get(tokenKey) ?? [];

        if (!tokens.length) {
          skippedTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result: "no_registered_push_token",
          });

          continue;
        }

        // ----------------------------------------------
        // CHECK INSTITUTE TEMPLATE
        // ----------------------------------------------

        const savedTemplate =
          templatesByInstitute.get(member.institute_id)?.[slot];

        if (savedTemplate?.is_enabled === false) {
          skippedTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result: "notification_slot_disabled_by_institute",
          });

          continue;
        }

        // ----------------------------------------------
        // CLAIM NOTIFICATION
        // ----------------------------------------------

        const { data: claimed, error: claimError } =
          await admin.rpc(
            "claim_teacher_daily_schedule_notification",
            {
              p_institute_id: member.institute_id,
              p_team_member_id: member.id,
              p_schedule_date: date,
              p_notification_slot: slot,
            },
          );

        if (claimError) {
          throw new Error(
            `Notification claim failed: ${claimError.message}`,
          );
        }

        if (claimed !== true) {
          skippedTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result: "already_processed_or_in_progress",
          });

          continue;
        }

        // ----------------------------------------------
        // BUILD NOTIFICATION CONTENT
        // ----------------------------------------------

        const institute = institutes.get(member.institute_id) as
          | { id: string; name: string }
          | undefined;

        const instituteName =
          institute?.name?.trim() || "Your Academy";

        const firstName = getFirstName(member.full_name);

        const displayDate = formatDisplayDate(date);

        const classLines = assigned.map((item, index) => {
          const time = formatTime(item.startTime);

          return `${index + 1}. ${item.className} • ${item.subjectName}${
            time ? ` • ${time}` : ""
          }`;
        });

        const visibleClasses = classLines.slice(0, 4);

        const remainingClasses = Math.max(
          0,
          assigned.length - 4,
        );

        const scheduleSummary = [
          ...visibleClasses,
          ...(remainingClasses > 0
            ? [`+ ${remainingClasses} more classes`]
            : []),
        ].join("\n");

        const defaults = DEFAULT_TEMPLATES[slot];

        const greetingTemplate =
          savedTemplate?.greeting_template?.trim() ||
          defaults.greeting_template;

        const titleTemplate =
          savedTemplate?.title_template?.trim() ||
          defaults.title_template;

        const messageTemplate =
          savedTemplate?.message_template?.trim() ||
          defaults.message_template;

        const templateValues = {
          firstName,
          academyName: instituteName,
          date: displayDate,
          classCount: String(assigned.length),
          classes: scheduleSummary,
          slot: slot === "morning" ? "Morning" : "Afternoon",
        };

        const greeting = applyTemplate(
          greetingTemplate,
          templateValues,
        );

        const notificationTitle = applyTemplate(
          titleTemplate,
          templateValues,
        );

        const messageText = applyTemplate(
          messageTemplate,
          templateValues,
        );

        const notificationBody = [
          greeting,
          `${instituteName} • ${displayDate}`,
          "",
          messageText,
          "",
          "Tap to open your timetable.",
        ]
          .filter(Boolean)
          .join("\n");

        // ----------------------------------------------
        // BUILD SMALL PUSH PAYLOAD
        // ----------------------------------------------

        const messages = tokens.map((token) => ({
          to: token,
          title: notificationTitle.slice(0, 100),
          body: notificationBody.slice(0, 1500),
          sound: "default",
          channelId: "default",
          priority: "high",
          data: {
            type: "teacher_daily_timetable",
            action: "CHECK_TIMETABLE",
            instituteId: member.institute_id,
            instituteName,
            scheduleDate: date,
            slot,
            screen: "/teacher/timetable",
          },
        }));

        // ----------------------------------------------
        // SEND NOTIFICATIONS
        // ----------------------------------------------

        const pushResult = await sendExpoMessages(messages);

        acceptedDevices += pushResult.accepted;
        failedDevices += pushResult.failed;

        // ----------------------------------------------
        // INVALID TOKEN CLEANUP
        // ----------------------------------------------

        const invalidTokens = pushResult.results
          .filter(
            (item) =>
              item.ticket.details?.error === "DeviceNotRegistered",
          )
          .map((item) => item.token);

        if (invalidTokens.length > 0) {
          const { error: deleteError } = await admin
            .from("teacher_push_tokens")
            .delete()
            .eq("institute_id", member.institute_id)
            .eq("team_member_id", member.id)
            .in("expo_push_token", invalidTokens);

          if (deleteError) {
            console.error(
              "[daily-schedule] Invalid token cleanup failed:",
              deleteError.message,
            );
          }
        }

        // ----------------------------------------------
        // SAVE RESULT
        // ----------------------------------------------

        const allTickets = pushResult.results.map(
          (item) => item.ticket,
        );

        const ticketIds = allTickets.map(
          (ticket) => ticket.id ?? null,
        );

        const status =
          pushResult.accepted > 0 ? "accepted" : "failed";

        const uniqueErrors = [
          ...new Set(pushResult.errors),
        ].slice(0, 5);

        await updateNotificationLog(
          admin,
          member,
          date,
          slot,
          {
            status,
            push_count: pushResult.accepted,
            expo_ticket_ids: ticketIds,
            error_message: uniqueErrors.length
              ? uniqueErrors.join("; ").slice(0, 1000)
              : null,
          },
        );

        // ----------------------------------------------
        // OUTCOME
        // ----------------------------------------------

        if (pushResult.accepted > 0) {
          sentTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result:
              pushResult.failed > 0
                ? "partially_accepted_by_expo"
                : "accepted_by_expo",
            acceptedDevices: pushResult.accepted,
            failedDevices: pushResult.failed,
            ticketIds,
            errors: uniqueErrors,
          });
        } else {
          failedTeachers++;

          outcomes.push({
            teacher: member.full_name,
            result: "expo_rejected",
            acceptedDevices: 0,
            failedDevices: pushResult.failed,
            errors: uniqueErrors,
          });
        }
      } catch (teacherError) {
        failedTeachers++;

        const errorMessage =
          teacherError instanceof Error
            ? teacherError.message
            : String(teacherError);

        console.error(
          `[daily-schedule] Teacher processing failed: ${member.full_name}`,
          errorMessage,
        );

        // Mark a claimed notification as failed so the next
        // scheduler execution can retry it.
        const { error: updateError } = await admin
          .from("teacher_daily_schedule_notification_logs")
          .update({
            status: "failed",
            error_message: errorMessage.slice(0, 1000),
            sent_at: new Date().toISOString(),
          })
          .eq("institute_id", member.institute_id)
          .eq("team_member_id", member.id)
          .eq("schedule_date", date)
          .eq("notification_slot", slot)
          .eq("status", "pending");

        if (updateError) {
          console.error(
            "[daily-schedule] Failed to save error log:",
            updateError.message,
          );
        }

        outcomes.push({
          teacher: member.full_name,
          result: "failed",
          error: errorMessage,
        });
      }
    }

    // ==================================================
    // FINAL RESPONSE
    // ==================================================

    const responseData = {
      success: true,
      date,
      day,
      slot,

      teachers: teacherMembers.length,

      sent: sentTeachers,
      skipped: skippedTeachers,
      failed: failedTeachers,

      acceptedDevices,
      failedDevices,

      outcomes,

      note:
        "accepted_by_expo means Expo accepted the push request. It does not confirm device delivery.",
    };

    console.log(
      "[daily-schedule] Completed:",
      JSON.stringify(responseData),
    );

    return reply(responseData);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    console.error(
      "[send-teacher-daily-schedule]",
      message,
    );

    return reply(
      {
        success: false,
        error: message,
      },
      500,
    );
  }
});
