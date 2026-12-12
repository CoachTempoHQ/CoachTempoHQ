import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-bridge-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const METERS_PER_MILE = 1609.344;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function randomHex(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function formatSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "—";
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  if (secs === 60) return `${mins + 1}:00`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function mapVdotZoneToPaceZoneId(zone: string | undefined): string {
  switch (zone) {
    case "Marathon":
      return "marathon";
    case "Half_Marathon":
    case "Tempo_Low":
    case "Tempo_25":
    case "Tempo_30":
    case "Tempo_45":
    case "Tempo_High":
      return "threshold";
    case "5K_Mile":
    case "5K_1K":
    case "vVO2_Mile":
    case "vVO2_1K":
    case "3200m":
    case "1600m":
      return "interval";
    case "800m":
      return "repetition";
    default:
      return "easy";
  }
}

const VDOT_ZONE_LABELS: Record<string, string> = {
  Easy: "Easy",
  Tempo_Low: "Tempo Low",
  Tempo_25: "Tempo 25",
  Tempo_30: "Tempo 30",
  Tempo_45: "Tempo 45",
  Tempo_High: "Tempo High",
  "5K_Mile": "5K",
  "5K_1K": "5K",
  vVO2_Mile: "vVO2",
  vVO2_1K: "vVO2",
  "3200m": "3200m",
  "1600m": "1600m",
  "800m": "800m",
  Half_Marathon: "Half Marathon",
  Marathon: "Marathon",
};

interface VdotRow {
  vdot: number;
  easy_low_sec: number;
  easy_high_sec: number;
  tempo_low_sec: number;
  tempo_25_sec: number;
  tempo_30_sec: number;
  tempo_45_sec: number;
  tempo_high_sec: number;
  pace_5k_mile_sec: number;
  vvo2_mile_sec: number;
  pace_3200m_sec: number;
  pace_1600m_sec: number;
  pace_800m_sec: number;
  race_5k_sec: number;
  half_marathon_mile_sec?: number;
  marathon_mile_sec?: number;
}

function applyAthletePaceOverridesToVdotRow(
  base: VdotRow,
  rawOverrides: unknown
): VdotRow {
  if (!rawOverrides || typeof rawOverrides !== "object" || Array.isArray(rawOverrides)) {
    return base;
  }
  const obj = rawOverrides as Record<string, unknown>;
  const validSec = (k: string): number | null => {
    const v = obj[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    const rounded = Math.round(v);
    return rounded >= 180 && rounded <= 1500 ? rounded : null;
  };

  const next: VdotRow = { ...base };
  const eLow = validSec("easyLowSec");
  const eHigh = validSec("easyHighSec");
  if (eLow != null && eHigh != null) {
    next.easy_low_sec = Math.min(eLow, eHigh);
    next.easy_high_sec = Math.max(eLow, eHigh);
  } else if (eLow != null) {
    next.easy_low_sec = eLow;
    next.easy_high_sec = Math.max(base.easy_high_sec, eLow);
  } else if (eHigh != null) {
    next.easy_high_sec = eHigh;
    next.easy_low_sec = Math.min(base.easy_low_sec, eHigh);
  }

  const tLow = validSec("tempoLowSec");
  if (tLow != null) next.tempo_low_sec = tLow;
  const t25 = validSec("tempo25Sec");
  if (t25 != null) next.tempo_25_sec = t25;
  const t30 = validSec("tempo30Sec");
  if (t30 != null) next.tempo_30_sec = t30;
  const t45 = validSec("tempo45Sec");
  if (t45 != null) next.tempo_45_sec = t45;
  const tHigh = validSec("tempoHighSec");
  if (tHigh != null) next.tempo_high_sec = tHigh;

  const p5k = validSec("pace5kMileSec");
  if (p5k != null) next.pace_5k_mile_sec = p5k;
  const pvvo2 = validSec("vvo2MileSec");
  if (pvvo2 != null) next.vvo2_mile_sec = pvvo2;
  const p3200 = validSec("pace3200mSec");
  if (p3200 != null) next.pace_3200m_sec = p3200;
  const p1600 = validSec("pace1600mSec");
  if (p1600 != null) next.pace_1600m_sec = p1600;
  const p800 = validSec("pace800mSec");
  if (p800 != null) next.pace_800m_sec = p800;

  const pHalf = validSec("halfMarathonMileSec");
  if (pHalf != null) next.half_marathon_mile_sec = pHalf;
  const pMara = validSec("marathonMileSec");
  if (pMara != null) next.marathon_mile_sec = pMara;

  return next;
}

function resolvePaceBounds(zone: string, row: VdotRow): {
  fastSecPerKm: number;
  slowSecPerKm: number;
  displayRange: string;
} {
  const toSecPerKm = (secPerMile: number) => secPerMile / 1.609344;
  const pointWindow = (secPerMile: number, marginSec = 5) => ({
    fastSecPerKm: Math.max(120, toSecPerKm(secPerMile - marginSec)),
    slowSecPerKm: toSecPerKm(secPerMile + marginSec),
    displayRange: `${formatSeconds(secPerMile - marginSec)}-${formatSeconds(secPerMile + marginSec)}/mi`,
  });

  switch (zone) {
    case "Tempo_Low":
      return pointWindow(row.tempo_low_sec, 5);
    case "Tempo_25":
      return pointWindow(row.tempo_25_sec, 5);
    case "Tempo_30":
      return pointWindow(row.tempo_30_sec, 5);
    case "Tempo_45":
      return pointWindow(row.tempo_45_sec, 5);
    case "Tempo_High":
      return pointWindow(row.tempo_high_sec, 5);
    case "5K_Mile":
    case "5K_1K":
      return pointWindow(row.pace_5k_mile_sec, 5);
    case "vVO2_Mile":
    case "vVO2_1K":
      return pointWindow(row.vvo2_mile_sec, 5);
    case "3200m":
      return pointWindow(row.pace_3200m_sec, 4);
    case "1600m":
      return pointWindow(row.pace_1600m_sec, 4);
    case "800m":
      return pointWindow(row.pace_800m_sec, 4);
    case "Half_Marathon": {
      if (row.half_marathon_mile_sec != null && row.half_marathon_mile_sec > 0) {
        return pointWindow(row.half_marathon_mile_sec, 5);
      }
      const base5k = row.race_5k_sec > 0 ? row.race_5k_sec : row.pace_5k_mile_sec * 3.10686;
      const halfPace = Math.round((base5k * Math.pow(21.0975 / 5, 1.06)) / 13.109375);
      return pointWindow(halfPace, 5);
    }
    case "Marathon": {
      if (row.marathon_mile_sec != null && row.marathon_mile_sec > 0) {
        return pointWindow(row.marathon_mile_sec, 5);
      }
      const base5k = row.race_5k_sec > 0 ? row.race_5k_sec : row.pace_5k_mile_sec * 3.10686;
      const maraPace = Math.round((base5k * Math.pow(42.195 / 5, 1.06)) / 26.21875);
      return pointWindow(maraPace, 5);
    }
    case "Easy":
    default:
      return {
        fastSecPerKm: toSecPerKm(row.easy_low_sec),
        slowSecPerKm: toSecPerKm(row.easy_high_sec),
        displayRange: `${formatSeconds(row.easy_low_sec)}-${formatSeconds(row.easy_high_sec)}/mi`,
      };
  }
}

function makePaceLeaf(
  baseLabel: string,
  intensity: "warmup" | "active" | "recovery" | "rest" | "cooldown",
  durationType: "time" | "distance" | "open",
  durationValue: number | undefined,
  durationUnit: "m" | "mi" | "km" | undefined,
  zone: string,
  vdotRow: VdotRow
) {
  if (intensity === "recovery" || intensity === "rest") {
    return {
      kind: "step",
      id: crypto.randomUUID(),
      label: baseLabel,
      intensity,
      durationType,
      ...(durationType !== "open" && durationValue != null ? { durationValue } : {}),
      ...(durationType === "distance" ? { durationUnit: durationUnit ?? "m" } : {}),
      target: { type: "open" },
    };
  }
  const bounds = resolvePaceBounds(zone, vdotRow);
  const zoneName = VDOT_ZONE_LABELS[zone] ?? zone;
  const cleanBase = baseLabel.trim() || "Run";
  const label = cleanBase.toLowerCase().includes(zoneName.toLowerCase())
    ? `${cleanBase} · ${bounds.displayRange}`
    : `${cleanBase} · ${zoneName} ${bounds.displayRange}`;

  return {
    kind: "step",
    id: crypto.randomUUID(),
    label,
    intensity,
    durationType,
    ...(durationType !== "open" && durationValue != null ? { durationValue } : {}),
    ...(durationType === "distance" ? { durationUnit: durationUnit ?? "m" } : {}),
    target: {
      type: "pace_range",
      paceZone: mapVdotZoneToPaceZoneId(zone),
      vdotZone: zone,
      fastSecPerKm: Number(bounds.fastSecPerKm.toFixed(2)),
      slowSecPerKm: Number(bounds.slowSecPerKm.toFixed(2)),
    },
  };
}

function normalizeAndBakeSteps(
  rawSteps: unknown[],
  fallbackZone: string,
  vdotRow: VdotRow
): unknown[] {
  const bakeLeaf = (raw: Record<string, unknown>) => {
    const isCanonical = "intensity" in raw || "target" in raw;
    if (!isCanonical) {
      const phaseStr = String(raw.phase ?? "Run");
      const intensity = (phaseStr.toLowerCase() as
        | "warmup"
        | "active"
        | "recovery"
        | "rest"
        | "cooldown");
      const dType =
        raw.durationType === "distance" || raw.durationType === "time" || raw.durationType === "open"
          ? raw.durationType
          : "open";
      const dVal = typeof raw.durationValue === "number" ? raw.durationValue : undefined;
      const zone = typeof raw.paceZone === "string" ? raw.paceZone : fallbackZone;
      return makePaceLeaf(
        phaseStr,
        intensity,
        dType,
        dVal,
        dType === "distance" ? "m" : undefined,
        zone,
        vdotRow
      );
    }

    const intensity = String(raw.intensity ?? "active") as
      | "warmup"
      | "active"
      | "recovery"
      | "rest"
      | "cooldown";
    const dType =
      raw.durationType === "distance" || raw.durationType === "time" || raw.durationType === "open"
        ? raw.durationType
        : "open";
    const target = (raw.target && typeof raw.target === "object"
      ? raw.target
      : { type: "open" }) as Record<string, unknown>;

    if (
      intensity !== "recovery" &&
      intensity !== "rest" &&
      target.type === "pace_zone"
    ) {
      const zone =
        typeof target.vdotZone === "string" ? target.vdotZone : fallbackZone;
      return makePaceLeaf(
        String(raw.label ?? "Run"),
        intensity,
        dType,
        typeof raw.durationValue === "number" ? raw.durationValue : undefined,
        (raw.durationUnit as "m" | "mi" | "km" | undefined) ?? "m",
        zone,
        vdotRow
      );
    }

    return {
      ...raw,
      kind: "step",
      id: typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID(),
    };
  };

  return rawSteps
    .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object"))
    .map((node) => {
      if (node.kind === "repeat") {
        const ch = Array.isArray(node.steps)
          ? node.steps
          : Array.isArray(node.children)
            ? node.children
            : [];
        return {
          kind: "repeat",
          id: typeof node.id === "string" && node.id ? node.id : crypto.randomUUID(),
          repeatCount: Math.max(2, Number(node.repeatCount ?? 2)),
          steps: ch
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
            .map(bakeLeaf),
        };
      }
      return bakeLeaf(node);
    });
}

function defaultPaceZoneForCategory(cat: string): string {
  switch (cat) {
    case "Race / Meet":
    case "PPM":
    case "Fartlek":
      return "5K_1K";
    case "Tempo":
    case "Progression":
      return "Tempo_30";
    case "Intervals":
      return "vVO2_1K";
    default:
      return "Easy";
  }
}

function mapCategoryToFoundry(cat: string): {
  runCategory: "easy" | "workout" | "tempo" | "long_run" | "race" | "recovery";
  priority: "easy" | "key" | "long_run" | "race";
} {
  if (cat === "Long Run") return { runCategory: "long_run", priority: "long_run" };
  if (cat === "Race / Meet") return { runCategory: "race", priority: "race" };
  if (cat === "Tempo" || cat === "Progression" || cat === "PPM") {
    return { runCategory: "tempo", priority: "key" };
  }
  if (
    cat === "Intervals" ||
    cat === "Fartlek" ||
    cat === "Speed Endurance" ||
    cat === "Lactate Tolerance" ||
    cat === "Extensive Tempo"
  ) {
    return { runCategory: "workout", priority: "key" };
  }
  if (cat === "Recovery / XT" || cat === "Premeet") {
    return { runCategory: "recovery", priority: "easy" };
  }
  return { runCategory: "easy", priority: "easy" };
}

function parseMinutes(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:min|minutes|m\b)/i);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? Math.round(val * 60) : null;
}

function parseRepeatSpec(text: string): { count: number; meters: number } | null {
  const m = text.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(km|k|meters|meter|m|miles|mile|mi)\b/i);
  if (!m) return null;
  const count = Math.max(2, Math.min(30, Number(m[1])));
  const val = Number(m[2]);
  const unit = m[3].toLowerCase();
  let meters = val;
  if (unit.startsWith("k")) meters = val * 1000;
  else if (unit.startsWith("mi")) meters = val * METERS_PER_MILE;
  return { count, meters: Math.round(meters) };
}

function resolveGroupRxForAthlete(
  groupPrescriptions: Record<string, Record<string, unknown>>,
  trainingGroup: string,
  postseasonGroup: string | null,
  trainingBands: Array<{ id: string }>
): Record<string, unknown> {
  const hasContent = (rx: Record<string, unknown> | undefined) =>
    Boolean(rx && (rx.title || rx.details || rx.structured));

  if (hasContent(groupPrescriptions.Individual)) {
    return groupPrescriptions.Individual;
  }
  if (postseasonGroup && hasContent(groupPrescriptions[postseasonGroup])) {
    return groupPrescriptions[postseasonGroup];
  }
  if (hasContent(groupPrescriptions[trainingGroup])) {
    return groupPrescriptions[trainingGroup];
  }

  // Fallback to first band or Blue (leader)
  const orderedIds = trainingBands.map((b) => b.id);
  for (const id of [orderedIds[0], "Blue", ...orderedIds]) {
    if (id && hasContent(groupPrescriptions[id])) {
      return groupPrescriptions[id];
    }
  }
  return {};
}

function estimateTotals(nodes: unknown[]): {
  estimatedDistanceMeters: number | null;
  estimatedDurationSec: number | null;
} {
  let meters = 0;
  let seconds = 0;
  let hasDist = false;
  let hasTime = false;

  const walkLeaf = (leaf: Record<string, unknown>, mult: number) => {
    const dType = leaf.durationType;
    const dVal = typeof leaf.durationValue === "number" ? leaf.durationValue : 0;
    const dUnit = String(leaf.durationUnit ?? "m");
    const tgt = (leaf.target && typeof leaf.target === "object" ? leaf.target : {}) as Record<
      string,
      unknown
    >;
    const fast = typeof tgt.fastSecPerKm === "number" ? tgt.fastSecPerKm : 0;
    const slow = typeof tgt.slowSecPerKm === "number" ? tgt.slowSecPerKm : 0;
    const avgPace = fast > 0 && slow > 0 ? (fast + slow) / 2 : 330;

    if (dType === "distance" && dVal > 0) {
      const m = dUnit === "mi" ? dVal * METERS_PER_MILE : dUnit === "km" ? dVal * 1000 : dVal;
      meters += m * mult;
      seconds += (m / 1000) * avgPace * mult;
      hasDist = true;
      hasTime = true;
    } else if (dType === "time" && dVal > 0) {
      seconds += dVal * mult;
      hasTime = true;
      if (fast > 0 && slow > 0) {
        meters += ((dVal / avgPace) * 1000) * mult;
        hasDist = true;
      }
    }
  };

  for (const raw of nodes) {
    if (!raw || typeof raw !== "object") continue;
    const node = raw as Record<string, unknown>;
    if (node.kind === "repeat" && Array.isArray(node.steps)) {
      const reps = Math.max(2, Number(node.repeatCount ?? 2));
      for (const ch of node.steps) {
        if (ch && typeof ch === "object") walkLeaf(ch as Record<string, unknown>, reps);
      }
    } else {
      walkLeaf(node, 1);
    }
  }

  return {
    estimatedDistanceMeters: hasDist ? Math.round(meters) : null,
    estimatedDurationSec: hasTime ? Math.round(seconds) : null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const bridgeSecret = Deno.env.get("TEMPOHQ_FOUNDRY_BRIDGE_SECRET") ?? "";
    const foundryOrigin = (
      Deno.env.get("FOUNDRY_APP_ORIGIN") ?? "https://app.foundrylift.com"
    ).replace(/\/+$/, "");

    if (!supabaseUrl || !serviceKey) {
      return jsonResponse({ error: "Supabase service environment is incomplete." }, 500);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action ?? "");

    // Server-to-server bridge endpoints called by Foundry's tempohq-bridge
    if (
      action === "redeem_handoff" ||
      action === "fetch_schedule" ||
      action === "revoke_from_foundry"
    ) {
      if (!bridgeSecret) {
        return jsonResponse(
          { error: "TEMPOHQ_FOUNDRY_BRIDGE_SECRET is not configured on TempoHQ." },
          503
        );
      }
      const incomingSecret = req.headers.get("x-bridge-secret") ?? "";
      if (!timingSafeEqual(incomingSecret, bridgeSecret)) {
        return jsonResponse({ error: "Invalid bridge secret" }, 401);
      }

      if (action === "redeem_handoff") {
        const handoffCode = String(payload?.handoffCode ?? "").trim();
        const foundryUserId = String(payload?.foundryUserId ?? "").trim();
        if (!handoffCode || !foundryUserId) {
          return jsonResponse({ error: "handoffCode and foundryUserId are required" }, 400);
        }

        const handoffHash = await sha256Hex(handoffCode);
        const { data: linkRow, error: findErr } = await admin
          .from("foundry_links")
          .select("*")
          .eq("pending_handoff_hash", handoffHash)
          .neq("status", "revoked")
          .maybeSingle();

        if (findErr || !linkRow) {
          return jsonResponse({ error: "Connect token not found or already used." }, 404);
        }

        if (
          !linkRow.pending_handoff_expires_at ||
          new Date(linkRow.pending_handoff_expires_at).getTime() < Date.now()
        ) {
          return jsonResponse(
            { error: "Connect token expired. Click Connect to Foundry in TempoHQ again." },
            410
          );
        }

        const syncToken = randomHex(32);
        const syncTokenHash = await sha256Hex(syncToken);
        const nowIso = new Date().toISOString();

        const { error: updErr } = await admin
          .from("foundry_links")
          .update({
            sync_token_hash: syncTokenHash,
            pending_handoff_hash: null,
            pending_handoff_expires_at: null,
            foundry_user_id: foundryUserId,
            status: "active",
            connected_at: nowIso,
          })
          .eq("id", linkRow.id);

        if (updErr) {
          return jsonResponse({ error: updErr.message }, 500);
        }

        const [{ data: teamRow }, { data: profileRow }, { data: athleteRow }] = await Promise.all([
          admin
            .from("team_settings")
            .select("team_name")
            .eq("program_id", linkRow.program_id)
            .maybeSingle(),
          admin
            .from("user_profiles")
            .select("display_name")
            .eq("user_id", linkRow.user_id)
            .maybeSingle(),
          linkRow.athlete_id
            ? admin
                .from("athletes")
                .select("display_name, training_group")
                .eq("id", linkRow.athlete_id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        return jsonResponse({
          linkId: linkRow.id,
          syncToken,
          programId: linkRow.program_id,
          teamName: String(teamRow?.team_name ?? "TempoHQ"),
          athleteName: String(
            athleteRow?.display_name ?? profileRow?.display_name ?? "TempoHQ Runner"
          ),
          trainingGroup: String(athleteRow?.training_group ?? "Blue"),
        });
      }

      if (action === "revoke_from_foundry") {
        const syncToken = String(payload?.syncToken ?? "").trim();
        if (!syncToken) return jsonResponse({ revoked: false });
        const syncHash = await sha256Hex(syncToken);
        await admin
          .from("foundry_links")
          .update({
            status: "revoked",
            sync_token_hash: null,
            pending_handoff_hash: null,
          })
          .eq("sync_token_hash", syncHash);
        return jsonResponse({ revoked: true });
      }

      // action === "fetch_schedule"
      const syncToken = String(payload?.syncToken ?? "").trim();
      if (!syncToken) {
        return jsonResponse({ error: "syncToken is required" }, 400);
      }
      const syncHash = await sha256Hex(syncToken);

      const { data: linkRow, error: linkErr } = await admin
        .from("foundry_links")
        .select("*")
        .eq("sync_token_hash", syncHash)
        .eq("status", "active")
        .maybeSingle();

      if (linkErr || !linkRow) {
        return jsonResponse({ error: "TempoHQ link is disconnected or invalid." }, 401);
      }

      const today = new Date().toISOString().slice(0, 10);
      const startDate = String(payload?.startDate ?? today).slice(0, 10);
      const defaultEnd = new Date(Date.now() + 28 * 86400_000).toISOString().slice(0, 10);
      const endDate = String(payload?.endDate ?? defaultEnd).slice(0, 10);

      const [
        { data: teamRow },
        { data: profileRow },
        { data: athleteRow },
        { data: seasonsRows },
        { data: vdotRows },
        { data: workoutsRows },
      ] = await Promise.all([
        admin
          .from("team_settings")
          .select("team_name, training_bands, coaching_mode")
          .eq("program_id", linkRow.program_id)
          .maybeSingle(),
        admin
          .from("user_profiles")
          .select("display_name, preferred_vdot_mode, custom_vdot")
          .eq("user_id", linkRow.user_id)
          .maybeSingle(),
        linkRow.athlete_id
          ? admin
              .from("athletes")
              .select(
                "id, display_name, training_group, postseason_group, manual_vdot, custom_pace_overrides"
              )
              .eq("id", linkRow.athlete_id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        admin
          .from("seasons")
          .select("id, is_active")
          .eq("program_id", linkRow.program_id),
        admin
          .from("vdot_table")
          .select("*")
          .order("vdot", { ascending: false }),
        admin
          .from("workouts")
          .select("*")
          .eq("program_id", linkRow.program_id)
          .gte("workout_date", startDate)
          .lte("workout_date", endDate)
          .order("workout_date", { ascending: true }),
      ]);

      const activeSeason = (seasonsRows ?? []).find((s) => s.is_active) ?? null;

      // Resolve live VDOT
      let resolvedVdot = 45;
      if (athleteRow?.manual_vdot != null) {
        resolvedVdot = Number(athleteRow.manual_vdot);
      } else if (
        profileRow?.preferred_vdot_mode === "custom" &&
        profileRow?.custom_vdot != null
      ) {
        resolvedVdot = Number(profileRow.custom_vdot);
      } else if (linkRow.athlete_id) {
        const { data: resRows } = await admin
          .from("results")
          .select("calculated_vdot, race_date, season_id, count_for_vdot")
          .eq("athlete_id", linkRow.athlete_id)
          .eq("count_for_vdot", true)
          .not("calculated_vdot", "is", null)
          .order("race_date", { ascending: false })
          .limit(20);
        const valid = (resRows ?? []).filter((r) => r.calculated_vdot != null);
        if (valid.length > 0) {
          if (profileRow?.preferred_vdot_mode === "season_best" && activeSeason) {
            const seasonRes = valid.filter((r) => r.season_id === activeSeason.id);
            const pool = seasonRes.length > 0 ? seasonRes : valid;
            resolvedVdot = Math.max(...pool.map((r) => Number(r.calculated_vdot)));
          } else {
            resolvedVdot = Number(valid[0].calculated_vdot);
          }
        }
      }

      const vdotList = (vdotRows ?? []) as VdotRow[];
      const clampedVdot = Math.max(30, Math.min(70, Math.round(resolvedVdot)));
      const baseVdotEntry =
        vdotList.find((r) => r.vdot === clampedVdot) ??
        vdotList.find((r) => r.vdot === 45) ??
        vdotList[0];
      const vdotEntry = baseVdotEntry
        ? applyAthletePaceOverridesToVdotRow(
            baseVdotEntry,
            (athleteRow as { custom_pace_overrides?: unknown } | null)?.custom_pace_overrides
          )
        : undefined;

      const trainingBands = Array.isArray(teamRow?.training_bands)
        ? (teamRow.training_bands as Array<{ id: string }>)
        : [{ id: "Blue" }];
      const athleteGroup = String(athleteRow?.training_group ?? trainingBands[0]?.id ?? "Blue");
      const athletePostGroup = athleteRow?.postseason_group
        ? String(athleteRow.postseason_group)
        : null;

      const byDate = new Map<string, Record<string, unknown>>();
      for (const rawW of workoutsRows ?? []) {
        const w = rawW as Record<string, unknown>;
        if (w.athlete_id) {
          if (!linkRow.athlete_id || w.athlete_id !== linkRow.athlete_id) continue;
          byDate.set(String(w.workout_date).slice(0, 10), w);
        } else if (!byDate.has(String(w.workout_date).slice(0, 10))) {
          byDate.set(String(w.workout_date).slice(0, 10), w);
        }
      }

      const compiledWorkouts = [];
      for (const w of byDate.values()) {
        const dayCategory = String(w.workout_category ?? "Easy / Base Run");
        const groupRxMap = (w.group_prescriptions ?? {}) as Record<
          string,
          Record<string, unknown>
        >;
        const rx = resolveGroupRxForAthlete(
          groupRxMap,
          athleteGroup,
          athletePostGroup,
          trainingBands
        );
        const category = String(rx.workoutCategory ?? dayCategory);
        const isOverriddenCategory = Boolean(
          rx.workoutCategory && String(rx.workoutCategory) !== dayCategory
        );
        const rxTitle = String(rx.title ?? "").trim();
        const rxDetails = String(rx.details ?? "").trim();
        const combined = `${rxTitle} ${rxDetails}`.trim();
        const s = (rx.structured && typeof rx.structured === "object"
          ? rx.structured
          : null) as Record<string, unknown> | null;
        const activityText = String(s?.mainWorkout ?? rxTitle).trim().toLowerCase();
        const isNonRunningXt =
          category === "Recovery / XT" &&
          Boolean(activityText) &&
          !/\brecovery\s+run\b|\beasy\s+run\b|\bshakeout\b/.test(activityText);

        if (category === "Off" || isNonRunningXt) continue;

        const primaryZone = String(
          rx.primaryPaceZone ??
            (isOverriddenCategory
              ? defaultPaceZoneForCategory(category)
              : w.primary_pace_zone ?? "Easy")
        );

        let steps: unknown[] = [];
        const rawStoredSteps = Array.isArray(w.structured_steps) ? w.structured_steps : [];
        if (!isOverriddenCategory && rawStoredSteps.length > 0 && vdotEntry) {
          steps = normalizeAndBakeSteps(rawStoredSteps, primaryZone, vdotEntry);
        } else if (vdotEntry) {
          const isQualityOrRace =
            category === "Intervals" ||
            category === "Fartlek" ||
            category === "Tempo" ||
            category === "Progression" ||
            category === "PPM" ||
            category === "Race / Meet";

          if (isQualityOrRace) {
            const wuMatch =
              combined.match(/\bWU\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
              combined.match(/(\d+)\s*min\s*WU/i);
            const wuMin =
              s?.warmupMin != null && Number(s.warmupMin) > 0
                ? Number(s.warmupMin)
                : wuMatch
                  ? Number(wuMatch[1])
                  : 10;
            if (wuMin > 0) {
              steps.push(
                makePaceLeaf("Warmup", "warmup", "time", Math.round(wuMin * 60), undefined, "Easy", vdotEntry)
              );
            }

            if (
              category === "Fartlek" &&
              Number(s?.reps ?? 0) >= 1 &&
              Number(s?.workAmount ?? 0) > 0
            ) {
              const workSec =
                s?.workUnit === "sec"
                  ? Math.round(Number(s.workAmount))
                  : Math.round(Number(s?.workAmount) * 60);
              const recSec =
                Number(s?.recoveryAmount ?? 0) > 0
                  ? s?.recoveryUnit === "sec"
                    ? Math.round(Number(s.recoveryAmount))
                    : Math.round(Number(s?.recoveryAmount) * 60)
                  : 60;
              steps.push({
                kind: "repeat",
                id: crypto.randomUUID(),
                repeatCount: Math.max(2, Math.round(Number(s?.reps))),
                steps: [
                  makePaceLeaf("Surge", "active", "time", workSec, undefined, primaryZone, vdotEntry),
                  makePaceLeaf("Recovery Jog", "recovery", "time", recSec, undefined, "Easy", vdotEntry),
                ],
              });
            } else if (
              category === "Intervals" &&
              Number(s?.reps ?? 0) >= 1 &&
              Number(s?.workAmount ?? 0) > 0
            ) {
              const meters =
                s?.workUnit === "mi"
                  ? Math.round(Number(s.workAmount) * METERS_PER_MILE)
                  : Math.round(Number(s?.workAmount));
              const recType = s?.recoveryUnit === "m" ? "distance" : "time";
              const recVal =
                Number(s?.recoveryAmount ?? 0) > 0
                  ? s?.recoveryUnit === "sec" || s?.recoveryUnit === "m"
                    ? Math.round(Number(s.recoveryAmount))
                    : Math.round(Number(s?.recoveryAmount) * 60)
                  : 120;
              steps.push({
                kind: "repeat",
                id: crypto.randomUUID(),
                repeatCount: Math.max(2, Math.round(Number(s?.reps))),
                steps: [
                  makePaceLeaf(`${meters}m Rep`, "active", "distance", meters, "m", primaryZone, vdotEntry),
                  makePaceLeaf(
                    "Recovery Jog",
                    "recovery",
                    recType,
                    recVal,
                    recType === "distance" ? "m" : undefined,
                    "Easy",
                    vdotEntry
                  ),
                ],
              });
            } else if (s?.mainValue != null && Number(s.mainValue) > 0) {
              if (s.mainUnit === "mi") {
                steps.push(
                  makePaceLeaf(
                    rxTitle || category,
                    "active",
                    "distance",
                    Number(s.mainValue),
                    "mi",
                    primaryZone,
                    vdotEntry
                  )
                );
              } else {
                steps.push(
                  makePaceLeaf(
                    rxTitle || category,
                    "active",
                    "time",
                    Math.round(Number(s.mainValue) * 60),
                    undefined,
                    primaryZone,
                    vdotEntry
                  )
                );
              }
            } else {
              const repeatSpec = parseRepeatSpec(combined);
              if (repeatSpec) {
                steps.push({
                  kind: "repeat",
                  id: crypto.randomUUID(),
                  repeatCount: repeatSpec.count,
                  steps: [
                    makePaceLeaf(
                      `${repeatSpec.meters}m Rep`,
                      "active",
                      "distance",
                      repeatSpec.meters,
                      "m",
                      primaryZone,
                      vdotEntry
                    ),
                    makePaceLeaf("Recovery Jog", "recovery", "time", 120, undefined, "Easy", vdotEntry),
                  ],
                });
              } else {
                const tempoMatch = combined.match(/(\d+)\s*min\s*(?:Cruise\s*)?(?:Tempo|Threshold|PPM)/i);
                const mainSec = tempoMatch
                  ? Number(tempoMatch[1]) * 60
                  : parseMinutes(rxTitle) ?? 20 * 60;
                steps.push(
                  makePaceLeaf(rxTitle || category, "active", "time", mainSec, undefined, primaryZone, vdotEntry)
                );
              }
            }

            const cdMatch =
              combined.match(/\bCD\b[:\s]*(\d+)\s*(?:min|minutes|m)\b/i) ??
              combined.match(/(\d+)\s*min\s*CD/i);
            const cdMin =
              s?.cooldownMin != null && Number(s.cooldownMin) > 0
                ? Number(s.cooldownMin)
                : cdMatch
                  ? Number(cdMatch[1])
                  : 10;
            if (cdMin > 0) {
              steps.push(
                makePaceLeaf("Cooldown", "cooldown", "time", Math.round(cdMin * 60), undefined, "Easy", vdotEntry)
              );
            }
          } else {
            if (s?.miles != null && Number(s.miles) > 0) {
              steps.push(
                makePaceLeaf(
                  rxTitle || category,
                  "active",
                  "distance",
                  Number(s.miles),
                  "mi",
                  primaryZone || "Easy",
                  vdotEntry
                )
              );
            } else {
              const mainSec =
                s?.minutes != null && Number(s.minutes) > 0
                  ? Math.round(Number(s.minutes) * 60)
                  : parseMinutes(rxTitle) ?? 35 * 60;
              steps.push(
                makePaceLeaf(
                  rxTitle || category,
                  "active",
                  "time",
                  mainSec,
                  undefined,
                  primaryZone || "Easy",
                  vdotEntry
                )
              );
            }

            const strides = String(w.strides_rx ?? "").trim();
            const strideSpec = strides.match(/(\d+)\s*x\s*(\d+)\s*(?:s|sec|seconds)/i);
            if (strideSpec) {
              steps.push({
                kind: "repeat",
                id: crypto.randomUUID(),
                repeatCount: Math.max(2, Number(strideSpec[1])),
                steps: [
                  makePaceLeaf(
                    "Stride",
                    "active",
                    "time",
                    Number(strideSpec[2]),
                    undefined,
                    "1600m",
                    vdotEntry
                  ),
                  makePaceLeaf("Walk/Jog Back", "recovery", "time", 45, undefined, "Easy", vdotEntry),
                ],
              });
            }
          }
        }

        const noteParts: string[] = [];
        if (rxDetails) noteParts.push(rxDetails);
        const metaLine = [
          w.practice_time ? String(w.practice_time) : "",
          w.location ? String(w.location) : "",
          w.is_oyo ? "OYO" : "",
        ]
          .filter(Boolean)
          .join(" · ");
        if (metaLine) noteParts.push(metaLine);
        if (Array.isArray(w.routines) && w.routines.length > 0) {
          noteParts.push(`Routines: ${w.routines.join(", ")}`);
        }
        if (w.strides_rx) noteParts.push(`Strides: ${String(w.strides_rx)}`);
        if (w.coach_notes) noteParts.push(String(w.coach_notes));

        const { runCategory, priority } = mapCategoryToFoundry(category);
        const totals = estimateTotals(steps);

        compiledWorkouts.push({
          externalWorkoutId: String(w.id),
          scheduledDate: String(w.workout_date).slice(0, 10),
          title: rxTitle || category,
          notes: noteParts.join("\n"),
          runCategory,
          priority,
          estimatedDistanceMeters: totals.estimatedDistanceMeters,
          estimatedDurationSec: totals.estimatedDurationSec,
          steps,
        });
      }

      await admin
        .from("foundry_links")
        .update({ last_synced_at: new Date().toISOString() })
        .eq("id", linkRow.id);

      return jsonResponse({
        linkId: linkRow.id,
        teamName: String(teamRow?.team_name ?? "TempoHQ"),
        athleteName: String(
          athleteRow?.display_name ?? profileRow?.display_name ?? "TempoHQ Runner"
        ),
        vdot: clampedVdot,
        workouts: compiledWorkouts,
      });
    }

    // Browser actions require a valid TempoHQ user JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Missing Authorization header" }, 401);
    }
    const token = authHeader.replace("Bearer ", "").trim();
    const userClient = createClient(supabaseUrl, anonKey || serviceKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authErr,
    } = await userClient.auth.getUser(token);
    if (authErr || !user) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const { data: profile } = await admin
      .from("user_profiles")
      .select("program_id, athlete_id, role")
      .eq("user_id", user.id)
      .maybeSingle();

    const programId = String(profile?.program_id ?? "cathedral");

    if (action === "get_status") {
      const { data: link } = await admin
        .from("foundry_links")
        .select("status, connected_at, last_synced_at, foundry_user_id")
        .eq("user_id", user.id)
        .eq("program_id", programId)
        .neq("status", "revoked")
        .maybeSingle();

      return jsonResponse({
        configured: Boolean(bridgeSecret),
        connected: link?.status === "active",
        status: link?.status ?? "none",
        connectedAt: link?.connected_at ?? null,
        lastSyncedAt: link?.last_synced_at ?? null,
      });
    }

    if (action === "disconnect") {
      await admin
        .from("foundry_links")
        .update({
          status: "revoked",
          sync_token_hash: null,
          pending_handoff_hash: null,
          pending_handoff_expires_at: null,
        })
        .eq("user_id", user.id)
        .eq("program_id", programId)
        .neq("status", "revoked");

      return jsonResponse({ connected: false, status: "none" });
    }

    if (action === "mint_connect_token") {
      if (!bridgeSecret) {
        return jsonResponse(
          { error: "Foundry bridge secret is not configured on TempoHQ yet." },
          503
        );
      }

      const { data: teamRow } = await admin
        .from("team_settings")
        .select("show_foundry_link")
        .eq("program_id", programId)
        .maybeSingle();

      const isCoach = profile?.role === "coach" || profile?.role === "admin";
      if (!isCoach && teamRow?.show_foundry_link === false) {
        return jsonResponse(
          { error: "Your coach has hidden the Foundry connection link for this team." },
          403
        );
      }

      const handoffCode = randomHex(24);
      const handoffHash = await sha256Hex(handoffCode);
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

      const { data: existing } = await admin
        .from("foundry_links")
        .select("id, status")
        .eq("user_id", user.id)
        .eq("program_id", programId)
        .neq("status", "revoked")
        .maybeSingle();

      if (existing) {
        const { error: updErr } = await admin
          .from("foundry_links")
          .update({
            athlete_id: profile?.athlete_id ?? null,
            pending_handoff_hash: handoffHash,
            pending_handoff_expires_at: expiresAt,
          })
          .eq("id", existing.id);
        if (updErr) return jsonResponse({ error: updErr.message }, 500);
      } else {
        const { error: insErr } = await admin.from("foundry_links").insert({
          user_id: user.id,
          program_id: programId,
          athlete_id: profile?.athlete_id ?? null,
          pending_handoff_hash: handoffHash,
          pending_handoff_expires_at: expiresAt,
          status: "pending",
        });
        if (insErr) return jsonResponse({ error: insErr.message }, 500);
      }

      return jsonResponse({
        connectUrl: `${foundryOrigin}/?tempohq_connect=${encodeURIComponent(handoffCode)}`,
        expiresAt,
      });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Foundry bridge error" },
      500
    );
  }
});
