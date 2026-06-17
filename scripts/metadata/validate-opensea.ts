/**
 * Validate that tokenURI(id) and contractURI() render correctly for OpenSea
 * across every token in CATALOG. Fails on any schema violation, missing
 * field, unreachable image, or fallback rendering an empty default.
 *
 * Usage:
 *   bun run scripts/metadata/validate-opensea.ts
 *
 * Required env:
 *   BASE_RPC_URL
 *   SHOP_CONTRACT_ADDRESS
 *   IPFS_GATEWAY (optional, default https://ipfs.io/ipfs/)
 */
import {
  createPublicClient,
  http,
  parseAbi,
  type Address,
} from "viem";
import { base } from "viem/chains";
import { CATALOG } from "./catalog";

const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const ADDR = process.env.SHOP_CONTRACT_ADDRESS as Address | undefined;
const GATEWAY = process.env.IPFS_GATEWAY ?? "https://ipfs.io/ipfs/";
if (!ADDR) throw new Error("SHOP_CONTRACT_ADDRESS required");

const ABI = parseAbi([
  "function uri(uint256) view returns (string)",
  "function contractURI() view returns (string)",
  "function defaultImage() view returns (string)",
]);

function ipfsToHttp(u: string): string {
  if (u.startsWith("ipfs://")) return GATEWAY + u.slice(7);
  return u;
}

async function fetchJsonURI(u: string): Promise<unknown> {
  if (u.startsWith("data:application/json;base64,")) {
    const b64 = u.slice("data:application/json;base64,".length);
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  }
  if (u.startsWith("data:application/json,")) {
    return JSON.parse(decodeURIComponent(u.slice("data:application/json,".length)));
  }
  const r = await fetch(ipfsToHttp(u));
  if (!r.ok) throw new Error(`fetch metadata ${u}: ${r.status}`);
  return r.json();
}

async function headOk(u: string): Promise<boolean> {
  try {
    const r = await fetch(ipfsToHttp(u), { method: "HEAD" });
    return r.ok;
  } catch {
    return false;
  }
}

const REQUIRED_TOKEN_FIELDS = ["name", "description", "image", "attributes"] as const;
const REQUIRED_CONTRACT_FIELDS = [
  "name", "description", "image", "external_link",
  "seller_fee_basis_points", "fee_recipient",
] as const;

function fail(msg: string): never {
  console.error("✗ " + msg);
  process.exit(1);
}

async function main() {
  const pub = createPublicClient({ chain: base, transport: http(RPC) });

  // ----- contractURI -----
  console.log("Validating contractURI()");
  const contractURI = await pub.readContract({
    address: ADDR!, abi: ABI, functionName: "contractURI",
  });
  if (!contractURI) fail("contractURI is empty");
  const contractJson = (await fetchJsonURI(contractURI)) as Record<string, unknown>;
  for (const k of REQUIRED_CONTRACT_FIELDS) {
    if (!(k in contractJson)) fail(`contractURI missing field "${k}"`);
  }
  if (typeof contractJson.seller_fee_basis_points !== "number")
    fail("seller_fee_basis_points must be a number");
  if (!(await headOk(contractJson.image as string)))
    fail(`contract image unreachable: ${contractJson.image}`);
  console.log(`  ✓ ${contractURI}`);

  // ----- defaultImage -----
  const defaultImage = await pub.readContract({
    address: ADDR!, abi: ABI, functionName: "defaultImage",
  });
  if (!defaultImage) fail("defaultImage is empty — set one via setDefaultImage()");
  if (!(await headOk(defaultImage))) fail(`defaultImage unreachable: ${defaultImage}`);
  console.log(`  ✓ defaultImage ${defaultImage}`);

  // ----- per-token uri -----
  let warnings = 0;
  for (const item of CATALOG) {
    const uri = await pub.readContract({
      address: ADDR!, abi: ABI, functionName: "uri", args: [BigInt(item.id)],
    });
    if (!uri) fail(`uri(${item.id}) is empty`);
    const json = (await fetchJsonURI(uri)) as Record<string, unknown>;
    for (const k of REQUIRED_TOKEN_FIELDS) {
      if (!(k in json)) fail(`token #${item.id} missing field "${k}"`);
    }
    if (!Array.isArray(json.attributes)) fail(`token #${item.id} attributes must be array`);
    if (json.name !== item.name) {
      fail(`token #${item.id} name mismatch — on-chain "${json.name}" vs catalog "${item.name}"`);
    }

    const img = json.image as string;
    if (img === defaultImage) {
      console.warn(`  ⚠ token #${item.id} ${item.slug} is using defaultImage fallback`);
      warnings++;
    }
    if (!(await headOk(img))) fail(`token #${item.id} image unreachable: ${img}`);
    console.log(`  ✓ #${item.id} ${item.name}`);
  }

  console.log(
    `\n✓ All ${CATALOG.length} tokens + contractURI valid for OpenSea` +
      (warnings ? ` (${warnings} fallback warning${warnings > 1 ? "s" : ""})` : ""),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
