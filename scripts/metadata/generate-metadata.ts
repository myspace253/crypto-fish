#!/usr/bin/env bun
/**
 * Generate per-token JSON + collection JSON locally (no IPFS).
 * Useful for previewing exactly what OpenSea will read.
 *
 * Outputs to scripts/metadata/out/local/
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CATALOG, COLLECTION, buildTokenMetadata, buildContractMetadata,
} from "./catalog";

const TREASURY = process.env.TREASURY_ADDRESS ?? "0x0000000000000000000000000000000000000000";
const OUT = path.resolve("scripts/metadata/out/local");

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const item of CATALOG) {
    const meta = buildTokenMetadata(item, `ipfs://PLACEHOLDER/${item.slug}.png`);
    await writeFile(path.join(OUT, `${item.id}.json`), JSON.stringify(meta, null, 2));
  }
  const contract = buildContractMetadata({
    imageUri: "ipfs://PLACEHOLDER/logo.png",
    bannerUri: "ipfs://PLACEHOLDER/banner.png",
    feeRecipient: TREASURY,
  });
  await writeFile(path.join(OUT, "contract.json"), JSON.stringify(contract, null, 2));
  console.log(`✓ Wrote ${CATALOG.length} token files + contract.json to ${OUT}`);
}
main();
