import { get, put } from "@vercel/blob";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { CostcoReceipt, Deal, Report, TargetPurchase } from "./types";

/**
 * Tiny JSON document store. On Vercel it uses a private Blob store
 * (BLOB_READ_WRITE_TOKEN is injected when the store is connected).
 * Locally, without a token, it falls back to ./.data/*.json.
 */
interface Collections {
  "costco-receipts": CostcoReceipt[];
  "target-purchases": TargetPurchase[];
  deals: Deal[];
  "latest-report": Report | null;
}

type Key = keyof Collections;

const defaults: { [K in Key]: Collections[K] } = {
  "costco-receipts": [],
  "target-purchases": [],
  deals: [],
  "latest-report": null,
};

const useBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const localDir = path.join(process.cwd(), ".data");
const blobPath = (key: Key) => `pricewatch/${key}.json`;

export async function load<K extends Key>(key: K): Promise<Collections[K]> {
  if (useBlob()) {
    const res = await get(blobPath(key), { access: "private", useCache: false });
    if (!res || !res.stream) return structuredClone(defaults[key]);
    const text = await new Response(res.stream).text();
    return JSON.parse(text) as Collections[K];
  }
  try {
    const text = await fs.readFile(path.join(localDir, `${key}.json`), "utf8");
    return JSON.parse(text) as Collections[K];
  } catch {
    return structuredClone(defaults[key]);
  }
}

export async function save<K extends Key>(key: K, value: Collections[K]): Promise<void> {
  const body = JSON.stringify(value);
  if (useBlob()) {
    await put(blobPath(key), body, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
    return;
  }
  await fs.mkdir(localDir, { recursive: true });
  await fs.writeFile(path.join(localDir, `${key}.json`), body);
}
