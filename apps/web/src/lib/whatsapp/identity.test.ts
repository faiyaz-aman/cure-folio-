// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  admin: null as unknown as ReturnType<typeof createFakeAdmin> | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => mocks.admin,
}));
vi.mock("@/lib/whatsapp/audit", () => ({
  logWhatsAppAudit: vi.fn().mockResolvedValue(undefined),
}));

import {
  consumeLinkCode,
  generateLinkCode,
  hashLinkCode,
  normalizeWaId,
  toE164,
} from "./identity";

type Operation = {
  table: string;
  op: "select" | "insert" | "update" | "delete";
  payload: unknown;
  filters: Array<[string, unknown]>;
};

type Result = { data: unknown; error: { code?: string; message?: string } | null };

function createFakeAdmin(
  resolver: (operation: Operation, terminal: "await" | "maybeSingle" | "single") => Result | undefined,
) {
  const calls: Operation[] = [];
  const from = (table: string) => {
    let op: Operation["op"] = "select";
    let payload: unknown = null;
    let filters: Array<[string, unknown]> = [];

    const record = () => {
      const entry: Operation = { table, op, payload, filters };
      calls.push(entry);
      return entry;
    };

    const execute = async (terminal: "await" | "maybeSingle" | "single") => {
      const entry = calls[calls.length - 1]?.table === table ? calls[calls.length - 1]! : record();
      const result = resolver(entry, terminal) ?? { data: null, error: null };
      return result;
    };

    const builder = {
      select: () => builder,
      update: (patch: unknown) => {
        op = "update";
        payload = patch;
        record();
        return builder;
      },
      insert: (values: unknown) => {
        op = "insert";
        payload = values;
        record();
        return builder;
      },
      delete: () => {
        op = "delete";
        record();
        return builder;
      },
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return builder;
      },
      is: (column: string, value: unknown) => {
        filters.push([column, value]);
        return builder;
      },
      gt: (column: string, value: unknown) => {
        filters.push([column, value]);
        return builder;
      },
      lt: (column: string, value: unknown) => {
        filters.push([column, value]);
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => execute("maybeSingle"),
      single: async () => execute("single"),
      then: (
        resolve: (value: Result) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => execute("await").then(resolve, reject),
    };
    // Reset state for a fresh builder each time `.from()` is called.
    filters = [];
    return builder;
  };
  return { from, calls };
}

describe("WhatsApp identity helpers", () => {
  beforeEach(() => {
    mocks.admin = null;
  });

  it("normalizes wa ids and E.164 numbers", () => {
    expect(normalizeWaId("+91 99999 99999")).toBe("919999999999");
    expect(normalizeWaId("00919999999999")).toBe("919999999999");
    expect(toE164("919999999999")).toBe("+919999999999");
  });

  it("hashes link codes deterministically with the configured secret", () => {
    const a = hashLinkCode("123456", "pepper");
    const b = hashLinkCode("123456", "pepper");
    const c = hashLinkCode("654321", "pepper");
    expect(a).toHaveLength(64);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(hashLinkCode("123456", "other")).not.toBe(a);
  });

  it("generates a single-use 6-digit code with a 10 minute expiry", async () => {
    const now = new Date("2027-01-02T10:00:00.000Z");
    const admin = createFakeAdmin(() => ({ data: null, error: null }));
    mocks.admin = admin;

    const result = await generateLinkCode("user-1", now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.code).toMatch(/^\d{6}$/);
    expect(result.expiresAt).toBe("2027-01-02T10:10:00.000Z");

    const invalidate = admin.calls.find(
      (c) => c.table === "whatsapp_link_codes" && c.op === "update",
    );
    expect(invalidate).toBeTruthy();
    expect(invalidate?.payload).toEqual({ used_at: now.toISOString() });
    expect(invalidate?.filters).toContainEqual(["user_id", "user-1"]);
    expect(invalidate?.filters).toContainEqual(["used_at", null]);

    const insert = admin.calls.find(
      (c) => c.table === "whatsapp_link_codes" && c.op === "insert",
    );
    expect(insert?.payload).toMatchObject({
      user_id: "user-1",
      code_hash: hashLinkCode(result.code),
      expires_at: "2027-01-02T10:10:00.000Z",
    });
  });

  it("rejects malformed codes without querying the database", async () => {
    const admin = createFakeAdmin(() => ({ data: null, error: null }));
    mocks.admin = admin;
    expect(await consumeLinkCode({ code: "abc", waId: "919999999999" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(admin.calls).toHaveLength(0);
  });

  it("rejects expired or already-used codes", async () => {
    const admin = createFakeAdmin((op) => {
      if (op.table === "whatsapp_link_codes" && op.op === "select") {
        return { data: null, error: null };
      }
      return { data: null, error: null };
    });
    mocks.admin = admin;

    const result = await consumeLinkCode({
      code: "123456",
      waId: "919999999999",
      now: new Date("2027-01-02T10:26:00.000Z"),
    });
    expect(result).toEqual({ ok: false, reason: "expired" });

    const lookup = admin.calls.find(
      (c) => c.table === "whatsapp_link_codes" && c.op === "select",
    );
    expect(lookup?.filters).toContainEqual(["code_hash", hashLinkCode("123456")]);
    expect(lookup?.filters).toContainEqual(["used_at", null]);
    // Expiry is enforced in SQL (> now) so no stale code can be consumed.
    expect(lookup?.filters).toContainEqual([
      "expires_at",
      "2027-01-02T10:26:00.000Z",
    ]);
  });

  it("returns expired when the single-use consume update loses a race", async () => {
    const admin = createFakeAdmin((op, terminal) => {
      if (op.table === "whatsapp_link_codes" && op.op === "select") {
        return { data: { id: "code-1", user_id: "user-1" }, error: null };
      }
      if (
        op.table === "whatsapp_link_codes" &&
        op.op === "update" &&
        terminal === "maybeSingle"
      ) {
        return { data: null, error: null };
      }
      return { data: null, error: null };
    });
    mocks.admin = admin;

    const result = await consumeLinkCode({
      code: "123456",
      waId: "919999999999",
      now: new Date("2027-01-02T10:05:00.000Z"),
    });
    expect(result).toEqual({ ok: false, reason: "expired" });
    expect(admin.calls.some((c) => c.table === "whatsapp_identities" && c.op === "insert")).toBe(false);
  });

  it("consumes a valid code, revokes prior links, and activates the identity", async () => {
    const admin = createFakeAdmin((op, terminal) => {
      if (op.table === "whatsapp_link_codes" && op.op === "select") {
        return { data: { id: "code-1", user_id: "user-1" }, error: null };
      }
      if (
        op.table === "whatsapp_link_codes" &&
        op.op === "update" &&
        terminal === "maybeSingle"
      ) {
        return { data: { id: "code-1", user_id: "user-1" }, error: null };
      }
      if (op.table === "profiles" && op.op === "select") {
        return { data: { full_name: "Rahul Sharma" }, error: null };
      }
      if (op.table === "whatsapp_identities" && op.op === "insert") {
        return {
          data: {
            id: "identity-1",
            user_id: "user-1",
            phone_e164: "+919999999999",
            wa_id: "919999999999",
            status: "active",
            opted_in_at: "2027-01-02T10:05:00.000Z",
            opted_out_at: null,
            created_at: "2027-01-02T10:05:00.000Z",
            updated_at: "2027-01-02T10:05:00.000Z",
          },
          error: null,
        };
      }
      if (op.table === "patient_profiles" && op.op === "select") {
        return { data: { home_org_id: "org-1" }, error: null };
      }
      return { data: null, error: null };
    });
    mocks.admin = admin;

    const result = await consumeLinkCode({
      code: "123456",
      waId: "+91 99999 99999",
      now: new Date("2027-01-02T10:05:00.000Z"),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fullName).toBe("Rahul Sharma");
    expect(result.identity.id).toBe("identity-1");

    const revokes = admin.calls.filter(
      (c) => c.table === "whatsapp_identities" && c.op === "update",
    );
    expect(revokes).toHaveLength(2);
    for (const revoke of revokes) {
      expect(revoke.payload).toMatchObject({ status: "revoked" });
    }

    const insert = admin.calls.find(
      (c) => c.table === "whatsapp_identities" && c.op === "insert",
    );
    expect(insert?.payload).toMatchObject({
      user_id: "user-1",
      wa_id: "919999999999",
      phone_e164: "+919999999999",
      status: "active",
    });
  });
});
