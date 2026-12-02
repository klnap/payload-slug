import { postgresAdapter } from "@payloadcms/db-postgres";
import { buildConfig, createLocalReq, getPayload, slugField as nativeSlugField } from "payload";
import { generateSlug, slug, slugField } from "../dist/exports/index.js";
import { handleSlugifyServerFunction } from "../src/server/slugify-endpoint.js";

const databaseURL = process.env.PAYLOAD_TEST_POSTGRES_URL;
if (!databaseURL) throw new Error("PAYLOAD_TEST_POSTGRES_URL required");
const counts = { queries: 0, selects: 0, inserts: 0, updates: 0 };
const localeSlugify = ({
  valueToSlugify,
  req,
}: {
  valueToSlugify?: unknown;
  req: { locale?: string | null };
}) =>
  typeof valueToSlugify === "string"
    ? generateSlug(valueToSlugify, { locale: req.locale ?? undefined })
    : undefined;
const config = await buildConfig({
  secret: "benchmark-only-secret",
  plugins: [slug()],
  localization: { locales: ["en", "fr"], defaultLocale: "en", fallback: false },
  db: postgresAdapter({
    pool: { connectionString: databaseURL, max: 4 },
    push: true,
    logger: {
      logQuery(query) {
        counts.queries += 1;
        if (/^\s*select/i.test(query)) counts.selects += 1;
        if (/^\s*insert/i.test(query)) counts.inserts += 1;
        if (/^\s*update/i.test(query)) counts.updates += 1;
      },
    },
  }),
  typescript: { autoGenerate: false },
  collections: [
    {
      slug: "native-bench",
      versions: { drafts: true },
      fields: [
        { name: "title", type: "text", localized: true },
        { name: "summary", type: "text" },
        {
          name: "slugMode",
          type: "select",
          defaultValue: "auto",
          options: [
            { label: "Auto", value: "auto" },
            { label: "Manual", value: "manual" },
          ],
          localized: true,
          admin: { hidden: true },
        },
        nativeSlugField({ useAsSlug: "title", localized: true, slugify: localeSlugify }),
      ],
    },
    {
      slug: "plugin-bench",
      versions: { drafts: true },
      fields: [
        { name: "title", type: "text", localized: true },
        { name: "summary", type: "text" },
        slugField({ source: "title", localized: true, modeToggle: true, slugify: localeSlugify }),
      ],
    },
  ],
});
const payload = await getPayload({ config });
const runID = crypto.randomUUID();
const summary: Record<
  string,
  { samples: number[]; sql: { total: number; select: number; insert: number; update: number }[] }
> = {};
const rssCheckpoints: { batch: number; rss: number; heapUsed: number }[] = [];
const collections = { native: "native-bench", plugin: "plugin-bench" } as const;
const sqlCounts = () => ({
  total: counts.queries,
  select: counts.selects,
  insert: counts.inserts,
  update: counts.updates,
});
const resetSQL = () => {
  counts.queries = 0;
  counts.selects = 0;
  counts.inserts = 0;
  counts.updates = 0;
};
const measure = async (label: string, operation: () => Promise<unknown>) => {
  const start = performance.now();
  await operation();
  const elapsed = performance.now() - start;
  const sql = sqlCounts();
  let target = summary[label];
  if (!target) {
    target = { samples: [], sql: [] };
    summary[label] = target;
  }
  target.samples.push(elapsed);
  target.sql.push(sql);
};
const createBase = async (kind: "native" | "plugin", suffix: string, locale = "en") => {
  const collection = collections[kind];
  const data = { title: `stable ${suffix}`, _status: "published" as const };
  return payload.create({ collection, locale, draft: false, data } as never);
};
const cases: {
  name: string;
  kind: "native" | "plugin";
  prepare: (kind: "native" | "plugin", suffix: string) => Promise<() => Promise<unknown>>;
}[] = [];
for (const kind of ["native", "plugin"] as const) {
  cases.push(
    {
      name: `${kind}.create.auto`,
      kind,
      prepare: async (k, suffix) => () =>
        payload.create({
          collection: collections[k],
          locale: "en",
          draft: true,
          data: { title: `automatic ${suffix}` },
        } as never),
    },
    {
      name: `${kind}.create.manual`,
      kind,
      prepare: async (k, suffix) => () =>
        payload.create({
          collection: collections[k],
          locale: "en",
          draft: true,
          data: {
            title: `manual source ${suffix}`,
            slug: `manual-${suffix}`,
            slugMode: "manual",
          },
        } as never),
    },
  );
}
for (const kind of ["native", "plugin"] as const) {
  for (const op of ["update.metadata", "update.source", "update.regenerate"] as const) {
    cases.push({
      name: `${kind}.${op}`,
      kind,
      prepare: async (k, suffix) => {
        const doc = await createBase(k, suffix);
        if (op === "update.metadata")
          return () =>
            payload.update({
              collection: collections[k],
              id: doc.id,
              locale: "en",
              data: { summary: `metadata ${suffix}` },
            } as never);
        if (op === "update.source")
          return () =>
            payload.update({
              collection: collections[k],
              id: doc.id,
              locale: "en",
              data: { title: `changed ${suffix}` },
            } as never);
        return () =>
          payload.update({
            collection: collections[k],
            id: doc.id,
            locale: "en",
            data:
              k === "native" ? { generateSlug: true } : { slug: generateSlug(String(doc.title)) },
          } as never);
      },
    });
  }
  cases.push({
    name: `${kind}.create.localized-fr`,
    kind,
    prepare: async (k, suffix) => () =>
      payload.create({
        collection: collections[k],
        locale: "fr",
        draft: true,
        data: { title: `français ${suffix}` },
      } as never),
  });
}
const operationOrder = new Map(
  [
    "create.auto",
    "create.manual",
    "update.metadata",
    "update.source",
    "update.regenerate",
    "create.localized-fr",
  ].map((operation, index) => [operation, index]),
);
cases.sort((left, right) => {
  const leftOperation = left.name.replace(/^(native|plugin)\./, "");
  const rightOperation = right.name.replace(/^(native|plugin)\./, "");
  return (
    (operationOrder.get(leftOperation) ?? 0) - (operationOrder.get(rightOperation) ?? 0) ||
    (left.kind === "native" ? -1 : 1)
  );
});
try {
  // Representative populated tables and warm-up before measurement.
  for (const kind of ["native", "plugin"] as const) {
    for (let i = 0; i < 40; i++)
      await payload.create({
        collection: collections[kind],
        locale: "en",
        draft: false,
        data: { title: `population ${kind} ${runID} ${i}` },
      } as never);
  }
  for (let i = 0; i < 5; i++) {
    for (const c of cases) {
      const operation = await c.prepare(c.kind, `warm-${i}-${crypto.randomUUID()}`);
      resetSQL();
      await operation();
    }
  }
  resetSQL();
  // Interleave native and plugin work by round to reduce time/order bias.
  for (let i = 0; i < 40; i++) {
    const round = i % 2 ? [...cases].reverse() : cases;
    for (const c of round) {
      const operation = await c.prepare(c.kind, `sample-${i}-${crypto.randomUUID()}`);
      resetSQL();
      await measure(c.name, operation);
    }
    if ([9, 19, 29, 39].includes(i)) {
      const memory = process.memoryUsage();
      rssCheckpoints.push({ batch: i + 1, rss: memory.rss, heapUsed: memory.heapUsed });
    }
  }
  const percentile = (values: number[], p: number) => {
    const value = values.toSorted((a, b) => a - b)[Math.ceil(values.length * p) - 1];
    if (value === undefined) throw new Error("Cannot measure an empty sample set");
    return value;
  };
  const result = Object.fromEntries(
    Object.entries(summary).map(([name, v]) => [
      name,
      {
        n: v.samples.length,
        medianMs: Number(percentile(v.samples, 0.5).toFixed(2)),
        p95Ms: Number(percentile(v.samples, 0.95).toFixed(2)),
        sqlMedian: Object.fromEntries(
          ["total", "select", "insert", "update"].map((key) => [
            key,
            percentile(
              v.sql.map((x) => x[key as keyof typeof x]),
              0.5,
            ),
          ]),
        ),
      },
    ]),
  );
  const previewDoc = await payload.create({
    collection: "plugin-bench",
    locale: "fr",
    draft: true,
    data: { title: `preview ${runID}` },
  });
  const req = await createLocalReq(
    { user: { id: "benchmark-admin" } as never, locale: "fr" },
    payload,
  );
  const args = {
    collection: "plugin-bench",
    fieldPath: "slug",
    id: previewDoc.id,
    valueToSlugify: `preview ${runID}`,
    data: { title: `preview ${runID}` },
    locale: "fr",
  };
  const preview = [] as number[];
  for (let i = 0; i < 5; i++) {
    await handleSlugifyServerFunction(payload.config, args, req);
  }
  for (let i = 0; i < 40; i++) {
    const start = performance.now();
    await handleSlugifyServerFunction(payload.config, args, req);
    preview.push(performance.now() - start);
  }
  const previewResult = {
    n: preview.length,
    medianMs: Number(percentile(preview, 0.5).toFixed(2)),
    p95Ms: Number(percentile(preview, 0.95).toFixed(2)),
  };
  console.log(
    JSON.stringify(
      {
        runtime: { bun: Bun.version, node: process.version },
        database: "PostgreSQL 16, local disposable container",
        workload:
          "40 existing docs per collection; 5 warm-ups; 40 interleaved samples per case; update setup excluded from timing; preview 5 warm-ups + 40 samples",
        results: result,
        pluginPreviewServerFunction: previewResult,
        memory: rssCheckpoints,
      },
      null,
      2,
    ),
  );
} finally {
  await payload.destroy();
}
