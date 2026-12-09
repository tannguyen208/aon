// Seeded dataset generators for doc 15 §3. Output is JSON-compatible (binary values are base64url strings,
// flagged in meta). Generators must stay deterministic: use only the Rng passed in, never Math.random/Date.now.
import { createRng, fixed, iso, type Rng } from "../lib/rng.ts";

export interface DatasetMeta {
  name: string;
  /** shape hint used by benchmark scenario selection */
  shape: "uniform" | "relational" | "nested" | "irregular" | "series" | "text" | "adversarial" | "multiturn";
  /** JSON-pointer-ish column type declarations an integrator would supply (used by AON typed columns) */
  types?: Record<string, "uuid" | "datetime" | "date" | "decimal" | "binary">;
  notes?: string;
}
export interface Dataset {
  meta: DatasetMeta;
  data: unknown;
}
type Gen = (r: Rng, n: number) => Dataset;

const FIRST = [
  "An",
  "Binh",
  "Chi",
  "Dung",
  "Giang",
  "Hoa",
  "Khanh",
  "Linh",
  "Minh",
  "Nam",
  "Phuong",
  "Quan",
  "Tan",
  "Thao",
  "Trong",
  "Vy",
  "Yuki",
  "Haruto",
  "Sakura",
  "Emma",
  "Liam",
  "Olivia",
  "Noah",
];
const LAST = ["Nguyen", "Tran", "Le", "Pham", "Hoang", "Vu", "Dang", "Bui", "Sato", "Suzuki", "Tanaka", "Smith", "Johnson", "Brown"];
const DEPTS = ["Engineering", "QualityAssurance", "Management", "Sales", "Support"];
const ROLES = ["developer", "tester", "manager", "analyst", "designer"];
const T0 = Date.UTC(2026, 0, 1);
const name = (r: Rng) => `${r.pick(FIRST)} ${r.pick(LAST)}`;

const usersWith =
  (idGen: (r: Rng) => string): Gen =>
  (r, n) => ({
    meta: { name: "", shape: "uniform", types: { "/users/*/id": "uuid", "/users/*/joinedAt": "datetime" } },
    data: {
      users: Array.from({ length: n }, (_, i) => ({
        id: idGen(r),
        name: name(r),
        email: `user${i + 1}@example.com`,
        department: r.pick(DEPTS),
        role: r.pick(ROLES),
        active: true,
        score: r.int(0, 100),
        joinedAt: iso(T0 + r.int(0, 300) * 86_400_000 + r.int(0, 86_399) * 1000),
      })),
    },
  });

export const GENERATORS: Record<string, Gen> = {
  "users-uuidv4": usersWith((r) => r.uuid4()),
  "users-uuidv7": usersWith((r) => r.uuid7()),

  "relational-fk": (r, n) => {
    const nc = Math.max(2, Math.ceil(n / 5));
    const np = Math.max(2, Math.ceil(n / 10));
    const customers = Array.from({ length: nc }, () => ({ id: r.uuid4(), name: name(r), tier: r.pick(["free", "pro", "enterprise"]) }));
    const products = Array.from({ length: np }, (_, i) => ({ id: r.uuid4(), sku: `SKU-${1000 + i}`, price: fixed(r.int(100, 99_999), 2) }));
    const orders = Array.from({ length: n }, () => ({
      id: r.uuid4(),
      customerId: r.pick(customers).id,
      productId: r.pick(products).id,
      qty: r.int(1, 5),
      status: r.weighted(["done", "pending", "error"], [6, 3, 1]),
    }));
    return {
      meta: {
        name: "",
        shape: "relational",
        types: { "/*/*/id": "uuid", "/orders/*/customerId": "uuid", "/orders/*/productId": "uuid", "/products/*/price": "decimal" },
      },
      data: { customers, products, orders },
    };
  },

  ecommerce: (r, n) => ({
    meta: { name: "", shape: "uniform", types: { "/products/*/price": "decimal", "/products/*/updatedAt": "datetime" } },
    data: {
      products: Array.from({ length: n }, (_, i) => ({
        sku: `P${String(i + 1).padStart(6, "0")}`,
        title: `${r.pick(["Ergonomic", "Compact", "Pro", "Eco", "Smart"])} ${r.pick(["Chair", "Desk", "Lamp", "Monitor", "Keyboard", "Mouse"])}`,
        category: r.pick(["office", "electronics", "furniture"]),
        price: fixed(r.int(500, 500_000), 2),
        currency: "USD",
        inStock: r.bool(0.85),
        rating: Math.round(r.next() * 40 + 10) / 10,
        updatedAt: iso(T0 + r.int(0, 30_000_000) * 1000),
      })),
    },
  }),

  "nested-api": (r, n) => ({
    meta: { name: "", shape: "nested" },
    data: {
      repos: Array.from({ length: n }, (_, i) => ({
        id: 100000 + i,
        name: `repo-${i}`,
        owner: { login: `user${r.int(1, 50)}`, type: r.pick(["User", "Organization"]) },
        stats: { stars: r.int(0, 5000), forks: r.int(0, 800), openIssues: r.int(0, 120) },
        topics: Array.from({ length: r.int(0, 3) }, () => r.pick(["ai", "web", "cli", "data", "infra"])),
        license: r.bool(0.7) ? { key: r.pick(["mit", "apache-2.0", "gpl-3.0"]) } : null,
      })),
    },
  }),

  "irregular-objects": (r, n) => ({
    meta: { name: "", shape: "irregular" },
    data: {
      events: Array.from({ length: n }, (_, i) => {
        const o: Record<string, unknown> = { seq: i, kind: r.pick(["click", "view", "error", "purchase"]) };
        if (r.bool(0.5)) o.userAgent = r.pick(["firefox", "chrome", "safari"]);
        if (r.bool(0.3)) o.amount = r.int(1, 1000);
        if (r.bool(0.2)) o.tags = [r.pick(["a", "b", "c"])];
        if (r.bool(0.1)) o.meta = { retry: r.int(0, 3) };
        return o;
      }),
    },
  }),

  "uniform-arrays": (r, n) => ({
    meta: { name: "", shape: "uniform" },
    data: { rows: Array.from({ length: n }, (_, i) => ({ a: i, b: r.int(0, 9999), c: r.pick(["x", "y", "z"]), d: r.bool(0.5) })) },
  }),

  logs: (r, n) => {
    let t = T0;
    return {
      meta: { name: "", shape: "series", types: { "/logs/*/ts": "datetime" } },
      data: {
        logs: Array.from({ length: n }, () => {
          t += r.int(1, 2000);
          const level = r.weighted(["INFO", "WARN", "ERROR", "DEBUG"], [70, 15, 5, 10]);
          return {
            ts: iso(t, true),
            level,
            service: r.pick(["api", "worker", "auth"]),
            msg: `${level === "ERROR" ? "failed" : "handled"} request ${r.hex(6)}`,
            latencyMs: r.int(1, 900),
          };
        }),
      },
    };
  },

  timeseries: (r, n) => {
    let v = 1000;
    return {
      meta: { name: "", shape: "series", types: { "/points/*/t": "datetime" } },
      data: {
        metric: "cpu.load",
        points: Array.from({ length: n }, (_, i) => ({ t: iso(T0 + i * 60_000), v: (v = Math.max(0, v + r.int(-30, 30))) / 100 })),
      },
    };
  },

  "iot-sensors": (r, n) => ({
    meta: { name: "", shape: "series", types: { "/readings/*/ts": "datetime" } },
    data: {
      readings: Array.from({ length: n }, (_, i) => ({
        sensor: `S-${String((i % 10) + 1).padStart(2, "0")}`,
        ts: iso(T0 + Math.floor(i / 10) * 5000),
        tempC: fixed(2000 + r.int(-150, 150), 2),
        humidity: r.int(30, 70),
        battery: 100 - Math.floor(i / 500),
        status: r.bool(0.98) ? "ok" : "fault",
      })),
    },
  }),

  "cad-xyz": (r, n) => {
    let x = -33_373_334,
      y = 1_204_500,
      z = 15_000; // micrometres → 3dp metres
    return {
      meta: { name: "", shape: "series", types: { "/points/*/x": "decimal", "/points/*/y": "decimal", "/points/*/z": "decimal" } },
      data: {
        points: Array.from({ length: n }, (_, i) => ({
          id: i + 1,
          x: fixed((x += r.int(-3, 3)), 3),
          y: fixed((y += r.int(-3, 3)), 3),
          z: fixed((z += r.int(-1, 1)), 3),
        })),
      },
    };
  },

  "civil-structures": (r, n) => ({
    meta: { name: "", shape: "uniform", types: { "/stations/*/elevation": "decimal" } },
    data: {
      project: "Bridge B-12",
      stations: Array.from({ length: n }, (_, i) => ({
        station: i,
        distance: i * 20,
        type: "pier",
        elevation: fixed(10_000 + r.int(-500, 500), 2),
        material: "C40",
        inspected: true,
      })),
    },
  }),

  "financial-decimals": (r, n) => ({
    meta: { name: "", shape: "uniform", types: { "/ledger/*/amount": "decimal", "/ledger/*/rate": "decimal", "/ledger/*/date": "date" } },
    data: {
      ledger: Array.from({ length: n }, (_, i) => ({
        entry: i + 1,
        date: iso(T0 + Math.floor(i / 20) * 86_400_000).slice(0, 10),
        account: r.pick(["1100-Cash", "1200-AR", "2100-AP", "4000-Revenue"]),
        amount: fixed(r.int(-5_000_000, 5_000_000), 4),
        currency: "VND",
        rate: fixed(r.int(2_400_000, 2_600_000), 4),
      })),
    },
  }),

  "sparse-arrays": (r, n) => ({
    meta: { name: "", shape: "uniform" },
    data: { cells: Array.from({ length: n }, (_, i) => ({ idx: i, value: r.bool(0.05) ? r.int(1, 999) : 0, flag: r.bool(0.02) })) },
  }),

  "boolean-heavy": (r, n) => ({
    meta: { name: "", shape: "uniform" },
    data: {
      flags: Array.from({ length: n }, (_, i) => ({
        id: i,
        a: r.bool(0.5),
        b: r.bool(0.9),
        c: true,
        d: r.bool(0.1),
        e: false,
        f: r.bool(0.5),
      })),
    },
  }),

  "enum-heavy": (r, n) => ({
    meta: { name: "", shape: "uniform" },
    data: {
      tickets: Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        status: r.weighted(["Open", "InProgress", "Blocked", "Resolved", "Closed"], [3, 3, 1, 2, 4]),
        priority: r.pick(["Low", "Medium", "High", "Critical"]),
        category: r.pick(["InfrastructureProvisioning", "AccessManagement", "BillingDiscrepancy", "FeatureRequest"]),
        region: r.pick(["ap-southeast-1", "ap-northeast-1", "us-east-1"]),
      })),
    },
  }),

  multilingual: (r, n) => {
    const vi = ["Cầu vượt sông Hồng", "Kiểm tra định kỳ", "Bảo trì hệ thống thoát nước", "Đánh giá chất lượng bê tông"];
    const ja = ["定期点検", "橋梁の補修工事", "排水設備の保守", "コンクリート品質評価"];
    const en = ["Routine inspection", "Bridge repair work", "Drainage maintenance", "Concrete quality review"];
    return {
      meta: { name: "", shape: "uniform" },
      data: {
        tasks: Array.from({ length: n }, (_, i) => {
          const k = r.int(0, 3);
          return { id: i + 1, vi: vi[k], ja: ja[k], en: en[k], owner: name(r) };
        }),
      },
    };
  },

  "high-entropy-strings": (r, n) => ({
    meta: { name: "", shape: "uniform" },
    data: { tokens: Array.from({ length: n }, () => ({ key: r.hex(40), nonce: r.hex(16), sig: r.hex(64) })) },
  }),

  "long-text": (r, n) => {
    const words = [
      "the",
      "structure",
      "inspection",
      "report",
      "shows",
      "minor",
      "cracking",
      "near",
      "pier",
      "joint",
      "and",
      "recommends",
      "monitoring",
      "within",
      "six",
      "months",
    ];
    return {
      meta: { name: "", shape: "text" },
      data: {
        documents: Array.from({ length: Math.max(1, Math.ceil(n / 20)) }, (_, i) => ({
          id: i + 1,
          title: `Report ${i + 1}`,
          body: Array.from({ length: 200 }, () => r.pick(words)).join(" "),
        })),
      },
    };
  },

  binary: (r, n) => ({
    meta: { name: "", shape: "uniform", types: { "/blobs/*/data": "binary" }, notes: "data is base64url of random bytes" },
    data: {
      blobs: Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        mime: "application/octet-stream",
        data: Buffer.from(r.hex(48), "hex").toString("base64url"),
      })),
    },
  }),

  "large-dict": (r, n) => ({
    meta: { name: "", shape: "irregular", notes: "object with n dynamic keys (map-like)" },
    data: {
      inventory: Object.fromEntries(
        Array.from({ length: n }, (_, i) => [`item_${i}_${r.hex(4)}`, { qty: r.int(0, 100), loc: r.pick(["A1", "B2", "C3"]) }]),
      ),
    },
  }),

  "knowledge-graph": (r, n) => {
    const nodes = Array.from({ length: Math.max(2, Math.ceil(n / 3)) }, (_, i) => ({
      id: r.uuid4(),
      label: `Entity${i + 1}`,
      type: r.pick(["Person", "Org", "Project", "Place"]),
    }));
    const edges = Array.from({ length: n }, () => ({
      src: r.pick(nodes).id,
      rel: r.pick(["worksFor", "locatedIn", "manages", "partOf"]),
      dst: r.pick(nodes).id,
    }));
    return {
      meta: { name: "", shape: "relational", types: { "/nodes/*/id": "uuid", "/edges/*/src": "uuid", "/edges/*/dst": "uuid" } },
      data: { nodes, edges },
    };
  },

  adversarial: (r, n) => ({
    meta: { name: "", shape: "adversarial", notes: "values that try to break structure; must round-trip as strings" },
    data: {
      items: Array.from({ length: n }, (_, i) => ({
        id: i,
        v: r.pick([
          "@aon 0.1",
          "%dec(1.0)",
          "~",
          "#comment",
          "a,b",
          "x: y",
          "-5",
          "true",
          "null",
          "",
          " lead",
          "line\nbreak",
          'quote"s',
          "[1]",
          "{a}",
          "🙂 emoji",
          "‮rtl",
          "__proto__",
        ]),
      })),
    },
  }),

  "multi-turn-agent": (r, n) => {
    const projects = Array.from({ length: Math.max(2, Math.ceil(n / 10)) }, (_, i) => ({
      id: r.uuid4(),
      name: `Project ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? i : ""}`,
    }));
    const tasks = Array.from({ length: n }, (_, i) => ({
      id: r.uuid4(),
      projectId: r.pick(projects).id,
      title: `Task ${i + 1}`,
      assignee: name(r),
      status: r.pick(["todo", "doing", "done"]),
    }));
    return {
      meta: { name: "", shape: "multiturn", types: { "/*/*/id": "uuid", "/tasks/*/projectId": "uuid" } },
      data: { projects, tasks },
    };
  },

  // ── deeply nested documents (added for ADR-014/015 evidence; same shapes as the playground examples) ──
  "orders-nested": (r, n) => {
    const streets = ["Le Loi", "Nguyen Hue", "Hai Ba Trung", "Vo Van Kiet", "Dien Bien Phu"];
    const cities = ["Ho Chi Minh City", "Ha Noi", "Da Nang", "Can Tho"];
    const products = ["Steel anchor bolt", "Bearing pad", "Expansion joint", "Rebar coupler", "Drainage grate"];
    return {
      meta: { name: "", shape: "nested" },
      data: {
        orders: Array.from({ length: n }, (_, i) => ({
          id: `ORD-${10001 + i}`,
          placedAt: iso(T0 + i * 3600000 + r.int(0, 3599) * 1000),
          customer: { id: r.uuid4(), name: name(r), tier: r.pick(["retail", "contractor", "enterprise"]) },
          shipping: {
            method: r.pick(["standard", "express"]),
            address: { line1: `${r.int(1, 200)} ${r.pick(streets)}`, city: r.pick(cities), country: "VN" },
          },
          items: Array.from({ length: r.int(1, 3) }, () => ({
            sku: `SKU-${String(r.int(1, 60)).padStart(4, "0")}`,
            name: r.pick(products),
            qty: r.int(1, 5),
            unitPrice: fixed(r.int(5000, 250000), 2),
            attrs: { finish: r.pick(["galvanized", "stainless", "painted"]), grade: r.pick(["A", "B"]) },
          })),
          discounts: r.bool(0.3) ? [{ code: "TET2026", amount: fixed(r.int(1000, 20000), 2) }] : [],
          payment: { method: r.pick(["card", "bank", "cod"]), status: r.pick(["paid", "paid", "pending"]) },
          note: r.bool(0.15) ? "Deliver to site gate B" : null,
        })),
      },
    };
  },

  "org-chart": (r, n) => {
    const roles = ["engineer", "senior engineer", "inspector", "drafter", "surveyor"];
    const skills = ["AutoCAD", "Revit", "SAP2000", "MIDAS", "Python", "GIS", "BIM"];
    let left = n;
    const departments = [];
    for (let d = 0; left > 0; d++) {
      const teams = [];
      for (let t = 0; t < 2 && left > 0; t++) {
        const size = Math.min(left, r.int(3, 6));
        left -= size;
        teams.push({
          name: `${["Design", "Inspection", "Survey", "Maintenance"][(d + t) % 4]} ${d + 1}.${t + 1}`,
          lead: name(r),
          members: Array.from({ length: size }, () => ({
            name: name(r),
            role: r.pick(roles),
            skills: Array.from({ length: r.int(1, 3) }, () => r.pick(skills)),
            ...(r.bool(0.4) ? { certifications: [{ name: "PE License", expires: `202${r.int(7, 9)}-0${r.int(1, 9)}-01` }] } : {}),
          })),
          projects: Array.from({ length: r.int(1, 2) }, (_, p) => ({
            code: `BR-${100 + d * 10 + t * 2 + p}`,
            status: r.pick(["active", "on-hold", "done"]),
            milestones: [
              { name: "Design review", due: "2026-03-15", done: r.bool(0.7) },
              { name: "Load test", due: "2026-06-30", done: r.bool(0.3) },
            ],
          })),
        });
      }
      departments.push({
        name: `Division ${d + 1}`,
        head: { name: name(r), office: r.pick(["HCM", "HN", "DN"]) },
        budget: fixed(r.int(50000000, 900000000), 2),
        teams,
      });
    }
    return { meta: { name: "", shape: "nested" }, data: { company: "Delta Bridges JSC", fiscalYear: 2026, departments } };
  },

  "k8s-manifests": (r, n) => {
    const apps = ["api", "worker", "scheduler", "gateway", "inspector-ui", "report", "auth", "billing"];
    const items = Array.from({ length: Math.max(2, Math.ceil(n / 4)) }, (_, i) => {
      const app = `${apps[i % apps.length]}${i >= apps.length ? `-${Math.floor(i / apps.length) + 1}` : ""}`;
      return {
        apiVersion: "apps/v1",
        kind: "Deployment",
        metadata: { name: app, namespace: "bridge-monitoring", labels: { app, tier: r.pick(["backend", "frontend"]) } },
        spec: {
          replicas: r.int(1, 4),
          selector: { matchLabels: { app } },
          template: {
            metadata: { labels: { app } },
            spec: {
              containers: [
                {
                  name: app,
                  image: `registry.example.com/${app}:1.${r.int(0, 9)}.${r.int(0, 20)}`,
                  ports: [{ containerPort: 8080 }],
                  env: [
                    { name: "LOG_LEVEL", value: r.pick(["info", "debug"]) },
                    { name: "REGION", value: "ap-southeast-1" },
                  ],
                  resources: { requests: { cpu: "250m", memory: "256Mi" }, limits: { cpu: "1", memory: `${r.pick([512, 1024])}Mi` } },
                },
              ],
            },
          },
        },
      };
    });
    return { meta: { name: "", shape: "nested" }, data: { items } };
  },

  geojson: (r, n) => {
    const coord = () => [Number((106.6 + r.int(0, 199999) / 1e6).toFixed(6)), Number((10.7 + r.int(0, 199999) / 1e6).toFixed(6))];
    return {
      meta: { name: "", shape: "nested" },
      data: {
        type: "FeatureCollection",
        name: "Bridge B-12 inventory",
        features: Array.from({ length: n }, (_, i) => {
          const line = r.bool(0.3);
          return {
            type: "Feature",
            id: `F-${String(i + 1).padStart(3, "0")}`,
            geometry: line
              ? { type: "LineString", coordinates: Array.from({ length: r.int(2, 4) }, coord) }
              : { type: "Point", coordinates: coord() },
            properties: {
              name: line ? `Girder line ${i + 1}` : `Pier ${i + 1}`,
              kind: line ? "girder" : r.pick(["pier", "abutment", "bearing"]),
              elevation: Number((10 + r.int(-200, 900) / 100).toFixed(2)),
              inspected: r.bool(0.8),
              tags: r.bool(0.5) ? ["load-rated"] : [],
            },
          };
        }),
      },
    };
  },
};

export const DATASET_NAMES = Object.keys(GENERATORS);

export function generate(name: string, n: number, seed: number): Dataset {
  const g = GENERATORS[name];
  if (!g) throw new Error(`unknown dataset ${name}`);
  // Derive a per-dataset seed so datasets with the same seed are still independent.
  let h = seed >>> 0;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  const ds = g(createRng(h), n);
  ds.meta.name = name;
  return ds;
}
