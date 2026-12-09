// In-process CLI tests with a fake file system and captured output.
import { describe, expect, it } from "vitest";
import { decode } from "@aon-format/aon";
import { HELP, main, type CliIO } from "../src/index.ts";

function fakeIO(files: Record<string, string> = {}, stdin = "") {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    readStdin: async () => stdin,
    readFile: async (p) => {
      if (!(p in files)) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${p}'`), { code: "ENOENT" });
      return files[p]!;
    },
    writeFile: async (p, t) => void (files[p] = t),
    out: (t) => void out.push(t),
    err: (t) => void err.push(t),
  };
  return { io, files, out: () => out.join(""), err: () => err.join("") };
}

const data = { users: ["An", "Binh", "Chi"].map((name, i) => ({ id: i + 1, name, active: true })) };

describe("aon CLI", () => {
  it("encode reads stdin and writes AON to stdout", async () => {
    const f = fakeIO({}, JSON.stringify(data));
    expect(await main(["encode"], f.io)).toBe(0);
    expect(f.out()).toBe("users: @table(3) id=seq(1,1),name,active=true\nAn\nBinh\nChi\n");
  });

  it("encode → decode through files round-trips", async () => {
    const f = fakeIO({ "in.json": JSON.stringify(data) });
    expect(await main(["encode", "in.json", "-o", "x.aon", "--target", "machine"], f.io)).toBe(0);
    expect(await main(["decode", "x.aon", "-o", "out.json", "--indent", "0"], f.io)).toBe(0);
    expect(JSON.parse(f.files["out.json"]!)).toEqual(data);
    expect(decode(f.files["x.aon"]!)).toEqual(data);
  });

  it("encode flags turn features off", async () => {
    const f = fakeIO({ "in.json": JSON.stringify(data) });
    await main(["encode", "in.json", "--no-codecs"], f.io);
    expect(f.out()).not.toContain("seq(");
  });

  it("validate reports ok, or the error code with exit code 1", async () => {
    const good = fakeIO({ "a.aon": "a: 1" });
    expect(await main(["validate", "a.aon"], good.io)).toBe(0);
    expect(good.out()).toBe("ok\n");
    const bad = fakeIO({ "b.aon": "t: @table(2) a\n1" });
    expect(await main(["validate", "b.aon"], bad.io)).toBe(1);
    expect(bad.err()).toMatch(/^b\.aon: AON_E_/);
  });

  it("decode errors are AON error codes with exit code 1", async () => {
    const f = fakeIO({}, "x: @table(2) a\n1");
    expect(await main(["decode"], f.io)).toBe(1);
    expect(f.err()).toMatch(/AON_E_/);
  });

  it("invalid JSON input is exit code 1", async () => {
    const f = fakeIO({}, "{nope");
    expect(await main(["encode"], f.io)).toBe(1);
    expect(f.err()).toContain("invalid JSON");
  });

  it("stats accepts JSON or AON and labels sizes as non-token counts", async () => {
    for (const input of [JSON.stringify(data), "users: @table(3) id=seq(1,1),name,active=true\nAn\nBinh\nChi"]) {
      const f = fakeIO({}, input);
      expect(await main(["stats"], f.io)).toBe(0);
      expect(f.out()).toContain("AON (target llm)");
      expect(f.out()).toContain("not token counts");
    }
  });

  it("usage errors are exit code 2", async () => {
    for (const args of [
      ["frobnicate"],
      ["encode", "--target", "x"],
      ["decode", "--indent", "-1"],
      ["encode", "--bogus"],
      ["encode", "a", "b"],
      ["decode", "missing.aon"],
    ]) {
      const f = fakeIO();
      expect(await main(args, f.io)).toBe(2);
      expect(f.err()).toMatch(/^aon: /);
    }
  });

  it("help and version", async () => {
    const h = fakeIO();
    expect(await main(["--help"], h.io)).toBe(0);
    expect(h.out()).toBe(HELP);
    const none = fakeIO();
    expect(await main([], none.io)).toBe(2);
    const v = fakeIO();
    expect(await main(["--version"], v.io)).toBe(0);
    expect(v.out()).toMatch(/^\d+\.\d+\.\d+/);
  });
});
