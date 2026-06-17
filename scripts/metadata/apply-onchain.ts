/**
 * Push the IPFS manifest to the deployed FishChainShop contract:
 *   - setContractURI(manifest.contractURI)
 *   - setDefaultImage(manifest.defaultImage)
 *   - setItemImage(id, image) for every token
 *
 * Idempotent: skips calls whose on-chain value already matches.
 *
 * Usage:
 *   bun run scripts/metadata/apply-onchain.ts
 *
 * Required env:
 *   BASE_RPC_URL           — e.g. https://mainnet.base.org
 *   DEPLOYER_PRIVATE_KEY   — owner of FishChainShop
 *   SHOP_CONTRACT_ADDRESS  — deployed FishChainShop address
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

const RPC = process.env.BASE_RPC_URL ?? "https://mainnet.base.org";
const PK = process.env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
const ADDR = process.env.SHOP_CONTRACT_ADDRESS as Address | undefined;
if (!PK) throw new Error("DEPLOYER_PRIVATE_KEY required");
if (!ADDR) throw new Error("SHOP_CONTRACT_ADDRESS required");

const ABI = parseAbi([
  "function items(uint256) view returns (string name,string description,string image,string category,string rarity,uint128 price,uint64 cap,uint32 amountPerBuy,bool enabled)",
  "function defaultImage() view returns (string)",
  "function contractURI() view returns (string)",
  "function setItemImage(uint256 id, string image)",
  "function setDefaultImage(string image)",
  "function setContractURI(string newURI)",
]);

type Manifest = {
  defaultImage: string;
  contractURI: string;
  tokens: { id: number; slug: string; image: string; tokenURI: string }[];
};

async function main() {
  const manifestPath = path.resolve("scripts/metadata/out/manifest.json");
  const manifest: Manifest = JSON.parse(await readFile(manifestPath, "utf8"));

  const account = privateKeyToAccount(PK!);
  const pub = createPublicClient({ chain: base, transport: http(RPC) });
  const wallet = createWalletClient({ account, chain: base, transport: http(RPC) });

  async function send(fn: "setContractURI" | "setDefaultImage", arg: string) {
    console.log(`  ${fn}("${arg.slice(0, 60)}…")`);
    const hash = await wallet.writeContract({
      address: ADDR!,
      abi: ABI,
      functionName: fn,
      args: [arg],
    });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`${fn} reverted: ${hash}`);
    console.log(`    ✓ ${hash}`);
  }

  // contractURI
  const currentContractURI = await pub.readContract({
    address: ADDR, abi: ABI, functionName: "contractURI",
  });
  if (currentContractURI !== manifest.contractURI) {
    await send("setContractURI", manifest.contractURI);
  } else {
    console.log("  contractURI already up to date");
  }

  // defaultImage
  const currentDefault = await pub.readContract({
    address: ADDR, abi: ABI, functionName: "defaultImage",
  });
  if (currentDefault !== manifest.defaultImage) {
    await send("setDefaultImage", manifest.defaultImage);
  } else {
    console.log("  defaultImage already up to date");
  }

  // per-token images
  for (const t of manifest.tokens) {
    const item = await pub.readContract({
      address: ADDR, abi: ABI, functionName: "items", args: [BigInt(t.id)],
    });
    const onchainImage = item[2]; // tuple index of `image`
    if (onchainImage === t.image) {
      console.log(`  #${t.id} ${t.slug} image already up to date`);
      continue;
    }
    console.log(`  setItemImage(${t.id}, ${t.image})`);
    const hash = await wallet.writeContract({
      address: ADDR, abi: ABI, functionName: "setItemImage",
      args: [BigInt(t.id), t.image],
    });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`setItemImage reverted: ${hash}`);
    console.log(`    ✓ ${hash}`);
  }

  console.log("\n✓ On-chain metadata synced. Run validate-opensea.ts next.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
