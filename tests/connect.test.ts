import { describe, expect, it } from "vitest";
import { connect, isLocalHost, serverFor } from "../lib/db/connect";

describe("database connection", () => {
  it("is encrypted whenever it leaves this machine", () => {
    expect(connect("postgres://u@db.example.com:6543/postgres", 1).options.ssl).toBe("require");
    expect(connect("postgres://u@localhost.example.com/postgres", 1).options.ssl).toBe("require");
    expect(connect("postgres://u@127.0.0.1:5432/postgres", 1).options.ssl).toBe(false);
  });
  it("does not support prepared statements through the pooler, so it never sends them", () => {
    expect(connect("postgres://u@db.example.com:6543/postgres", 1).options.prepare).toBe(false);
  });
  it("never lets demonstration mode write to a remote database", () => {
    const remote = "postgres://u@db.example.com:6543/postgres", local = "postgres://u@127.0.0.1:5432/postgres";
    expect(serverFor({ DATABASE_URL: remote, MOCK_MODE: true })).toBeNull();
    expect(serverFor({ DATABASE_URL: remote, MOCK_MODE: false })).toBe(remote);
    expect(serverFor({ DATABASE_URL: local, MOCK_MODE: true })).toBe(local);
    expect(serverFor({ MOCK_MODE: true })).toBeNull();
  });
  it("recognises only this machine as local", () => {
    expect(["postgres://u@localhost/x", "postgres://u@127.0.0.1/x"].every(isLocalHost)).toBe(true);
    expect(isLocalHost("postgres://u@aws-0-us-east-1.pooler.supabase.com:6543/postgres")).toBe(false);
  });
});
