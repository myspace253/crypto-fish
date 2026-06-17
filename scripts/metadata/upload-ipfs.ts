/**
 * Pin art + JSON metadata to IPFS via Pinata, then write out a
 * deployment manifest the on-chain apply step consumes.
 *
 * Usage:
 *   bun run scripts/metadata/upload-ipfs.ts
 *
 * Required env:
 *   PINATA_JWT             — Pinata API JWT
 *   TREASURY_ADDRESS       — used as `fee_recipient` in contract metadata
 *
 * Inputs:
 *   scripts/metadata/art/<slug>.png    (one per CATALOG entry)
 *   scripts/metadata/art/banner.png
 *   scripts/metadata/art/logo.png
 *   scripts/metadata/art/default.png   (fallback shown when image not set)
 *
 * Outputs:
 *   scripts/metadata/out/manifest.json
 *     {
 *       defaultImage: "ipfs://...",
 *       contractURI:  "ipfs://.../contract.json",
 *       tokens: [{ id, slug, image, tokenURI }]
 *     }
 */
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  CATALOG,
  COLLECTION,
  buildTokenMetadata,
  buildContractMetadata,
  type CatalogItem,
} from "./catalog";

const PINATA_JWT = process.env.PINATA_JWT;
const TREASURY = process.env.TREASURY_ADDRESS;
if (!PINATA_JWT) throw new Error("PINATA_JWT env var is required");
if (!TREASURY) throw new Error("TREASURY_ADDRESS env var is required");

const ART_DIR = path.resolve("scripts/metadata/art");
const OUT_DIR = path.resolve("scripts/metadata/out");

async function pinFile(filePath: string, name: string): Promise<string> {
  const exists = await stat(filePath).catch(() => null);
  if (!exists) throw new Error(`Missing art file: ${filePath}`);
  const buf = await readFile(filePath);
  const fd = new FormData();
  fd.append("file", new Blob([buf]), name);
  fd.append("pinataMetadata", JSON.stringify({ name }));
  const r = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: { Authorization: `Bearer ${PINATA_JWT}` },
    body: fd,
  });
  if (!r.ok) throw new Error(`Pinata file ${name}: ${r.status} ${await r.text()}`);
  const { IpfsHash } = (await r.json()) as { IpfsHash: string };
  return `ipfs://${IpfsHash}`;
}

async function pinJson(json: unknown, name: string): Promise<string> {
  const r = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${PINATA_JWT}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      pinataContent: json,
      pinataMetadata: { name },
    }),
  });
  if (!r.ok) throw new Error(`Pinata json ${name}: ${r.status} ${await r.text()}`);
  const { IpfsHash } = (await r.json()) as { IpfsHash: string };
  return `ipfs://${IpfsHash}`;
}

async function processItem(item: CatalogItem) {
  const art = path.join(ART_DIR, item.artFile);
  const imageUri = await pinFile(art, `fishchain-${item.slug}.png`);
  const json = buildTokenMetadata(item, imageUri);
  const tokenURI = await pinJson(json, `fishchain-${item.slug}.json`);
  console.log(`  #${item.id} ${item.name.padEnd(16)} → ${tokenURI}`);
  return { id: item.id, slug: item.slug, image: imageUri, tokenURI };
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  console.log("→ Pinning fallback art (defaultImage)");
  const defaultImage = await pinFile(
    path.join(ART_DIR, "default.png"),
    "fishchain-default.png",
  );

  console.log("→ Pinning collection art");
  const logoUri = await pinFile(
    path.join(ART_DIR, COLLECTION.logoArtFile),
    "fishchain-logo.png",
  );
  const bannerUri = await pinFile(
    path.join(ART_DIR, COLLECTION.bannerArtFile),
    "fishchain-banner.png",
  );

  console.log("→ Pinning per-token art + JSON");
  const tokens = [];
  for (const item of CATALOG) {
    tokens.push(await processItem(item));
  }

  console.log("→ Pinning contract-level metadata");
  const contractJson = buildContractMetadata({
    imageUri: logoUri,
    bannerUri,
    feeRecipient: TREASURY,
  });
  const contractURI = await pinJson(contractJson, "fishchain-contract.json");

  const manifest = { defaultImage, contractURI, logoUri, bannerUri, tokens };
  const outPath = path.join(OUT_DIR, "manifest.json");
  await writeFile(outPath, JSON.stringify(manifest, null, 2));
  console.log(`\n✓ Wrote ${outPath}`);
  console.log("Next: bun run scripts/metadata/apply-onchain.ts");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
