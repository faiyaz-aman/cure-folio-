import "server-only";

export interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
}

const GOOGLE_FIT_SCOPES = [
  "https://www.googleapis.com/auth/fitness.activity.read",
  "https://www.googleapis.com/auth/fitness.heart_rate.read",
  "https://www.googleapis.com/auth/fitness.sleep.read",
].join(" ");

export function isGoogleHealthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_HEALTH_CLIENT_ID && process.env.GOOGLE_HEALTH_CLIENT_SECRET,
  );
}

export function getGoogleHealthAuthUrl(origin: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_HEALTH_CLIENT_ID ?? "",
    redirect_uri: `${origin}/api/integrations/google/callback`,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_FIT_SCOPES,
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode(
  code: string,
  origin: string,
): Promise<GoogleTokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_HEALTH_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_HEALTH_CLIENT_SECRET ?? "",
      redirect_uri: `${origin}/api/integrations/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token exchange failed (${res.status})`);
  }
  return (await res.json()) as GoogleTokenResponse;
}

export async function refreshGoogleToken(
  refreshToken: string,
): Promise<GoogleTokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_HEALTH_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_HEALTH_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    throw new Error(`Google token refresh failed (${res.status})`);
  }
  return (await res.json()) as GoogleTokenResponse;
}

interface AggregateDataset {
  dataSourceId?: string;
  point?: Array<{
    startTimeNanos?: string;
    endTimeNanos?: string;
    value?: Array<{ intVal?: number; fpVal?: number }>;
  }>;
}

async function aggregateSingleMetric(
  accessToken: string,
  aggregateBy: { dataTypeName?: string; dataSourceId?: string },
  startTimeMillis: number,
  endTimeMillis: number,
): Promise<AggregateDataset[]> {
  const res = await fetch(
    "https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        aggregateBy: [aggregateBy],
        bucketByTime: { durationMillis: endTimeMillis - startTimeMillis },
        startTimeMillis,
        endTimeMillis,
      }),
      cache: "no-store",
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `${aggregateBy.dataSourceId ?? aggregateBy.dataTypeName}: ${res.status} ${errText.slice(0, 120)}`,
    );
  }

  const data = (await res.json()) as {
    bucket?: Array<{ dataset?: AggregateDataset[] }>;
  };

  return (data.bucket ?? []).flatMap((b) => b.dataset ?? []);
}

/**
 * Fetches today's Steps, Heart Rate, Calories, Active Minutes, Distance, and Sleep
 * independently so missing data sources (e.g. no sleep/HR wearable) never block Steps.
 */
export async function fetchGoogleHealthTodaySummary(
  accessToken: string,
  timeZone: string,
) {
  const now = new Date();
  const todayDate = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  const endTimeMillis = now.getTime();
  // Start at local midnight in the patient's timezone so Today's metrics reset at 00:00
  const localMidnightUtc = new Date(`${todayDate}T00:00:00`);
  let startTimeMillis = endTimeMillis - 24 * 60 * 60 * 1000;
  try {
    const tzDate = new Date(
      now.toLocaleString("en-US", { timeZone }),
    );
    const diffMs = now.getTime() - tzDate.getTime();
    startTimeMillis = localMidnightUtc.getTime() + diffMs;
    if (startTimeMillis >= endTimeMillis) {
      startTimeMillis = endTimeMillis - 60_000;
    }
  } catch {
    // keep 24h fallback
  }

  const metricSpecs = [
    {
      key: "steps",
      primary: {
        dataTypeName: "com.google.step_count.delta",
        dataSourceId:
          "derived:com.google.step_count.delta:com.google.android.gms:estimated_steps",
      },
      fallback: { dataTypeName: "com.google.step_count.delta" },
    },
    {
      key: "heart_rate",
      primary: {
        dataTypeName: "com.google.heart_rate.bpm",
        dataSourceId:
          "derived:com.google.heart_rate.bpm:com.google.android.gms:merge_heart_rate_bpm",
      },
      fallback: { dataTypeName: "com.google.heart_rate.bpm" },
    },
    {
      key: "calories",
      primary: {
        dataTypeName: "com.google.calories.expended",
        dataSourceId:
          "derived:com.google.calories.expended:com.google.android.gms:merge_calories_expended",
      },
      fallback: { dataTypeName: "com.google.calories.expended" },
    },
    {
      key: "active_minutes",
      primary: {
        dataTypeName: "com.google.active_minutes",
        dataSourceId:
          "derived:com.google.active_minutes:com.google.android.gms:merge_active_minutes",
      },
      fallback: { dataTypeName: "com.google.active_minutes" },
    },
    {
      key: "distance",
      primary: {
        dataTypeName: "com.google.distance.delta",
        dataSourceId:
          "derived:com.google.distance.delta:com.google.android.gms:merge_distance_delta",
      },
      fallback: { dataTypeName: "com.google.distance.delta" },
    },
    {
      key: "sleep",
      primary: { dataTypeName: "com.google.sleep.segment" },
      fallback: { dataTypeName: "com.google.sleep.segment" },
    },
  ] as const;

  const results = await Promise.allSettled(
    metricSpecs.map(async (spec) => {
      try {
        return await aggregateSingleMetric(
          accessToken,
          spec.primary,
          startTimeMillis,
          endTimeMillis,
        );
      } catch {
        return await aggregateSingleMetric(
          accessToken,
          spec.fallback,
          startTimeMillis,
          endTimeMillis,
        );
      }
    }),
  );

  let steps: number | null = null;
  let heartRateBpm: number | null = null;
  let caloriesKcal: number | null = null;
  let activeMinutes: number | null = null;
  let distanceMeters: number | null = null;
  let sleepMinutes: number | null = null;

  results.forEach((res, idx) => {
    if (res.status !== "fulfilled") return;
    const pts = res.value.flatMap((ds) => ds.point ?? []);
    const key = metricSpecs[idx]!.key;

    if (key === "steps") {
      steps = pts.reduce((s, p) => s + (p.value?.[0]?.intVal ?? 0), 0);
    } else if (key === "heart_rate") {
      const vals = pts
        .map((p) => p.value?.[0]?.fpVal)
        .filter((v): v is number => typeof v === "number" && v > 0);
      if (vals.length > 0) {
        heartRateBpm = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      }
    } else if (key === "calories") {
      caloriesKcal = Math.round(
        pts.reduce((s, p) => s + (p.value?.[0]?.fpVal ?? 0), 0),
      );
    } else if (key === "active_minutes") {
      activeMinutes = pts.reduce((s, p) => s + (p.value?.[0]?.intVal ?? 0), 0);
    } else if (key === "distance") {
      distanceMeters = Math.round(
        pts.reduce((s, p) => s + (p.value?.[0]?.fpVal ?? 0), 0),
      );
    } else if (key === "sleep") {
      let mins = 0;
      for (const p of pts) {
        const startNs = Number(p.startTimeNanos ?? 0);
        const endNs = Number(p.endTimeNanos ?? 0);
        if (endNs > startNs) {
          mins += Math.round((endNs - startNs) / 60_000_000_000);
        }
      }
      if (mins > 0) sleepMinutes = mins;
    }
  });

  // If every single metric failed with 401/403, surface the error
  if (results.every((r) => r.status === "rejected")) {
    const firstErr = (results[0] as PromiseRejectedResult).reason;
    throw new Error(
      firstErr instanceof Error ? firstErr.message : "Google Fit sync failed",
    );
  }

  return {
    metricDate: todayDate,
    steps,
    heartRateBpm,
    caloriesKcal,
    activeMinutes,
    distanceMeters,
    sleepMinutes,
    rawSummary: { syncedFrom: "google_fit" },
  };
}
