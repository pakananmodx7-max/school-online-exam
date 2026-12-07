import { beforeAll, describe, expect, it } from "vitest";
import { Browser, location, loggedIn } from "../helpers/http";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

let admin: TestUser, teacher: TestUser, student: TestUser;

beforeAll(async () => {
  [admin, teacher, student] = await Promise.all([
    createTestUser("academic_admin"),
    createTestUser("teacher"),
    createTestUser("student"),
  ]);
});

describe("login", () => {
  it("signs a student in with their student code and sets httpOnly cookies", async () => {
    const browser = new Browser();
    const response = await browser.login(student);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.data).toEqual({ role: "student", full_name: student.fullName, must_change_password: false });

    const sessionCookies = browser.setCookieHeaders.filter((h) => h.includes("auth-token"));
    expect(sessionCookies.length).toBeGreaterThan(0);
    for (const header of sessionCookies) {
      expect(header.toLowerCase()).toContain("httponly");
      expect(header.toLowerCase()).toContain("samesite=lax");
    }
    // No token in the response body.
    expect(JSON.stringify(body)).not.toMatch(/eyJ/);
  });

  it("signs staff in with their email", async () => {
    const response = await new Browser().login(teacher);
    expect(response.status).toBe(200);
    expect((await response.json()).data.role).toBe("teacher");
  });

  it("gives the same answer for a wrong password and an unknown account", async () => {
    const wrong = await new Browser().login({ identifier: student.identifier, password: "wrong-password" });
    const unknown = await new Browser().login({ identifier: `Z${unique()}`, password: "wrong-password" });
    const malformed = await new Browser().login({ identifier: "not a code!", password: "wrong-password" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(malformed.status).toBe(401);
    const a = await wrong.json();
    const b = await unknown.json();
    const c = await malformed.json();
    expect(a).toEqual(b);
    expect(a).toEqual(c);
    expect(a.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("locks an identifier after 10 failed attempts, even for the right password", async () => {
    const target = await createTestUser("student");
    for (let i = 0; i < 10; i++) {
      const r = await new Browser().login({ identifier: target.identifier, password: "wrong-password" });
      expect(r.status).toBe(401);
    }
    const blocked = await new Browser().login(target);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
  });

  it("records successful and failed sign-ins in the audit log", async () => {
    const target = await createTestUser("teacher");
    await new Browser().login({ identifier: target.identifier, password: "wrong-password" });
    await new Browser().login(target);
    const rows = await withPg((db) =>
      db.query(`select action from public.audit_logs where detail ->> 'identifier' = $1 order by id`, [target.email]),
    );
    expect(rows.rows.map((r) => r.action)).toEqual(["auth.login_failed", "auth.login"]);
  });

  it("rejects a deactivated account", async () => {
    const target = await createTestUser("student");
    await withPg((db) => db.query(`update public.profiles set is_active = false where id = $1`, [target.id]));
    expect((await new Browser().login(target)).status).toBe(401);
  });

  it("validates the body", async () => {
    const response = await new Browser().request("/api/auth/login", { json: { identifier: "" } });
    expect(response.status).toBe(400);
  });
});

describe("CSRF protection", () => {
  it("refuses a write without an Origin header", async () => {
    const response = await new Browser().request("/api/auth/login", {
      json: { identifier: student.identifier, password: student.password },
      origin: null,
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("BAD_ORIGIN");
  });

  it("refuses a write from another site, even with a valid session", async () => {
    const browser = await loggedIn(admin);
    const response = await browser.request("/api/admin/subjects", {
      json: { code: unique("X"), name: "csrf" },
      origin: "https://evil.example",
    });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("BAD_ORIGIN");
  });
});

describe("session", () => {
  it("/api/auth/me needs a session and returns only non-sensitive fields", async () => {
    expect((await new Browser().request("/api/auth/me")).status).toBe(401);
    const browser = await loggedIn(student);
    const body = await (await browser.request("/api/auth/me")).json();
    expect(Object.keys(body.data).sort()).toEqual(["full_name", "id", "must_change_password", "role", "student_code"]);
  });

  it("logout ends the session", async () => {
    const browser = await loggedIn(teacher);
    expect((await browser.request("/api/auth/me")).status).toBe(200);
    expect((await browser.request("/api/auth/logout", { method: "POST" })).status).toBe(200);
    expect((await browser.request("/api/auth/me")).status).toBe(401);
  });

  it("a deactivated user's existing session stops working at once", async () => {
    const target = await createTestUser("teacher");
    const browser = await loggedIn(target);
    expect((await browser.request("/api/auth/me")).status).toBe(200);
    await withPg((db) => db.query(`update public.profiles set is_active = false where id = $1`, [target.id]));
    expect((await browser.request("/api/auth/me")).status).toBe(401);
  });
});

describe("temporary password", () => {
  it("blocks the app until the password is changed", async () => {
    const target = await createTestUser("teacher", { mustChangePassword: true });
    const browser = new Browser();
    const login = await browser.login(target);
    expect((await login.json()).data.must_change_password).toBe(true);

    // Pages redirect to the change-password form; APIs refuse.
    expect(location(await browser.request("/teacher"))).toBe("/change-password");
    const me = await browser.request("/api/auth/me");
    expect(me.status).toBe(200); // allowed, so the form can show who is signed in

    const admin2 = await createTestUser("academic_admin", { mustChangePassword: true });
    const adminBrowser = await loggedIn(admin2);
    const blocked = await adminBrowser.request("/api/admin/users");
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    // Wrong current password is refused.
    const wrong = await browser.request("/api/auth/password", {
      json: { current_password: "nope-nope-nope", new_password: "New-password-123" },
    });
    expect(wrong.status).toBe(401);

    // Weak or unchanged password is refused.
    const weak = await browser.request("/api/auth/password", {
      json: { current_password: target.password, new_password: "short" },
    });
    expect(weak.status).toBe(400);
    const same = await browser.request("/api/auth/password", {
      json: { current_password: target.password, new_password: target.password },
    });
    expect(same.status).toBe(400);

    const changed = await browser.request("/api/auth/password", {
      json: { current_password: target.password, new_password: "New-password-123" },
    });
    expect(changed.status).toBe(200);

    // Same browser can now use the app without signing in again.
    expect((await browser.request("/teacher")).status).toBe(200);

    // Old password no longer works, new one does.
    expect((await new Browser().login(target)).status).toBe(401);
    const relogin = await new Browser().login({ identifier: target.identifier, password: "New-password-123" });
    expect((await relogin.json()).data.must_change_password).toBe(false);
  });

  it("changing a password requires a session", async () => {
    const response = await new Browser().request("/api/auth/password", {
      json: { current_password: "a", new_password: "New-password-123" },
    });
    expect(response.status).toBe(401);
  });
});
