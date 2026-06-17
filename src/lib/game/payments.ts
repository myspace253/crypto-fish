import { encodeFunctionData, isAddress } from "viem";

// Real ETH payments on Base mainnet
//
// Config is read from Vite env vars (see .env.example) with safe fallbacks
// to the previously-hardcoded Base mainnet defaults, so the app keeps
// working even if a deployment doesn't set every variable.
const env = import.meta.env as Record<string, string | undefined>;

export const BASE_CHAIN_ID = Number(env.VITE_BASE_CHAIN_ID ?? 8453);
export const BASE_CHAIN_ID_HEX = "0x" + BASE_CHAIN_ID.toString(16); // 0x2105
export const BASE_RPC_URL = env.VITE_BASE_RPC_URL || "https://mainnet.base.org";
export const BASESCAN_URL = (env.VITE_BASESCAN_URL || "https://basescan.org").replace(/\/$/, "");
export const BASESCAN_TX = (h: string) => `${BASESCAN_URL}/tx/${h}`;

export const TREASURY_ADDRESS = (env.VITE_TREASURY_ADDRESS ||
  "0x2233F3951d267188a3765100cF1bA0A5CBb3BaB6") as `0x${string}`;

// FishChainShop ERC-1155 contract address. Empty/unset = not deployed yet —
// purchases fall back to a direct ETH transfer to the treasury (see
// getPaymentTarget below).
const rawShopAddress = env.VITE_FISHCHAIN_SHOP_ADDRESS?.trim();
export const SHOP_ADDRESS: `0x${string}` | null =
  rawShopAddress && isAddress(rawShopAddress) ? (rawShopAddress as `0x${string}`) : null;

export const isShopContractConfigured = SHOP_ADDRESS !== null;

// Minimal ABI for FishChainShop.purchase(uint256 id, uint256 nonce) — see
// contracts/FishChainShop.sol.
export const FISHCHAIN_SHOP_ABI = [
  {
    type: "function",
    name: "purchase",
    stateMutability: "payable",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "nonce", type: "uint256" },
    ],
    outputs: [],
  },
] as const;

type EthereumProvider = NonNullable<Window["ethereum"]>;

function getProvider(): EthereumProvider {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new Error("No Web3 wallet found. Install MetaMask or a Base-compatible wallet.");
  }
  return window.ethereum;
}

export async function ensureBaseMainnet() {
  const eth = getProvider();
  const current = (await eth.request({ method: "eth_chainId" })) as string;
  if (current?.toLowerCase() === BASE_CHAIN_ID_HEX) return;
  try {
    await eth.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: BASE_CHAIN_ID_HEX }],
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: BASE_CHAIN_ID_HEX,
            chainName: "Base",
            nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: [BASE_RPC_URL],
            blockExplorerUrls: [BASESCAN_URL],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

// Convert decimal ETH amount to wei hex
export function ethToWeiHex(amountEth: number): string {
  const [whole, frac = ""] = amountEth.toString().split(".");
  const fracPadded = (frac + "0".repeat(18)).slice(0, 18);
  const weiStr = (whole + fracPadded).replace(/^0+/, "") || "0";
  return "0x" + BigInt(weiStr).toString(16);
}

// Encode purchase metadata into tx calldata so the buy is traceable on-chain
// even without the FishChainShop contract deployed. Format:
//   0x4649534831 ("FISH1") + utf8(JSON({k,id,nonce}))
export function encodePurchaseData(kind: "rod" | "bait", id: string, nonce: string): string {
  const payload = JSON.stringify({ k: kind, id, n: nonce });
  let hex = "0x4649534831";
  for (let i = 0; i < payload.length; i++) {
    hex += payload.charCodeAt(i).toString(16).padStart(2, "0");
  }
  return hex;
}

// Turn the client-generated nonce string (e.g. "1718300000000-ab12cd") into
// a uint256 the FishChainShop contract can use for its replay-protection
// receipt (keccak256(buyer, id, nonce)). We hash it down to a uint256 via
// a simple deterministic numeric digest — collisions are astronomically
// unlikely and, even if one occurred, the contract would just revert with
// "replay" and the purchase would retry with a fresh nonce.
function nonceToUint256(nonce: string): bigint {
  let h = 0n;
  for (let i = 0; i < nonce.length; i++) {
    h = (h * 131n + BigInt(nonce.charCodeAt(i))) % (2n ** 256n);
  }
  return h;
}

export type PaymentTarget = {
  to: `0x${string}`;
  data?: `0x${string}`;
};

/**
 * Build the `{ to, data }` for a rod/bait purchase transaction.
 *
 * - If FishChainShop is deployed (VITE_FISHCHAIN_SHOP_ADDRESS set) AND this
 *   item has a token id in SHOP_TOKEN_IDS, calls `purchase(id, nonce)` on
 *   the contract — this mints the ERC-1155 item to the buyer on-chain and
 *   enforces price/cap/idempotency in the contract itself.
 * - Otherwise, falls back to a plain ETH transfer to the treasury wallet
 *   with FishChain's tagging calldata, exactly as before. Inventory is then
 *   credited client-side once the transaction reaches finality.
 */
export function getPaymentTarget(
  kind: "rod" | "bait",
  id: string,
  nonce: string,
  tokenId?: bigint
): PaymentTarget {
  if (SHOP_ADDRESS && tokenId !== undefined) {
    const data = encodeFunctionData({
      abi: FISHCHAIN_SHOP_ABI,
      functionName: "purchase",
      args: [tokenId, nonceToUint256(nonce)],
    });
    return { to: SHOP_ADDRESS, data };
  }
  return {
    to: TREASURY_ADDRESS,
    data: encodePurchaseData(kind, id, nonce) as `0x${string}`,
  };
}

export async function sendPayment(
  fromAddress: string,
  amountEth: number,
  target: PaymentTarget
): Promise<string> {
  const eth = getProvider();
  await ensureBaseMainnet();
  const value = ethToWeiHex(amountEth);
  const txHash = (await eth.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: fromAddress,
        to: target.to,
        value,
        ...(target.data ? { data: target.data } : {}),
      },
    ],
  })) as string;
  return txHash;
}

type Receipt = { status?: string; blockNumber?: string } | null;

async function getReceipt(txHash: string): Promise<Receipt> {
  const eth = getProvider();
  return (await eth.request({
    method: "eth_getTransactionReceipt",
    params: [txHash],
  })) as Receipt;
}

async function getBlockNumber(): Promise<number> {
  const eth = getProvider();
  const hex = (await eth.request({ method: "eth_blockNumber" })) as string;
  return parseInt(hex, 16);
}

export type FinalityProgress = {
  status: "pending" | "mined" | "confirmed" | "failed";
  confirmations: number;
  required: number;
  blockNumber?: number;
};

/**
 * Wait until the tx is mined AND has accumulated `confirmations` extra blocks
 * on top of it. Protects against short reorgs on Base before crediting items.
 */
export async function waitForFinality(
  txHash: string,
  confirmations: number,
  onProgress?: (p: FinalityProgress) => void,
  timeoutMs = 300_000
): Promise<boolean> {
  const start = Date.now();
  let minedBlock: number | null = null;

  while (Date.now() - start < timeoutMs) {
    try {
      if (minedBlock === null) {
        const receipt = await getReceipt(txHash);
        if (receipt && receipt.status) {
          if (receipt.status !== "0x1") {
            onProgress?.({ status: "failed", confirmations: 0, required: confirmations });
            return false;
          }
          minedBlock = parseInt(receipt.blockNumber!, 16);
          onProgress?.({
            status: "mined",
            confirmations: 1,
            required: confirmations,
            blockNumber: minedBlock,
          });
        } else {
          onProgress?.({ status: "pending", confirmations: 0, required: confirmations });
        }
      } else {
        const head = await getBlockNumber();
        const conf = head - minedBlock + 1;
        if (conf >= confirmations) {
          onProgress?.({
            status: "confirmed",
            confirmations: conf,
            required: confirmations,
            blockNumber: minedBlock,
          });
          return true;
        }
        onProgress?.({
          status: "mined",
          confirmations: Math.max(1, conf),
          required: confirmations,
          blockNumber: minedBlock,
        });
      }
    } catch {
      // ignore transient RPC errors and keep polling
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error("Finality timeout for tx " + txHash);
}
