# FishChain — Metadata Pipeline

End-to-end flow to ship OpenSea-accurate metadata for the `FishChainShop`
ERC-1155 contract on Base mainnet.

## Files
- `catalog.ts` — single source of truth for token ids, names, traits, prices.
- `generate-metadata.ts` — writes local preview JSON to `out/local/`.
- `upload-ipfs.ts` — pins art + JSON to IPFS via Pinata, emits `out/manifest.json`.
- `apply-onchain.ts` — pushes `manifest.json` to the deployed contract
  (`setContractURI`, `setDefaultImage`, `setItemImage`). Idempotent.
- `validate-opensea.ts` — reads `uri(id)` + `contractURI()` from chain,
  validates schema + image reachability for every token in `CATALOG`.

## Required art
Drop PNGs (1024×1024 recommended) into `scripts/metadata/art/`:
```
carbon.png  titan.png   mythic.png
worm.png    shrimp.png  squid.png   golden.png
default.png   ← fallback for any unset image
logo.png      ← collection thumbnail
banner.png    ← OpenSea banner (1400×400)
```

## Run
```bash
# 1. Preview JSON locally (no network)
bun run scripts/metadata/generate-metadata.ts

# 2. Pin everything to IPFS
PINATA_JWT=... TREASURY_ADDRESS=0x... \
  bun run scripts/metadata/upload-ipfs.ts

# 3. Apply on-chain (one tx per dirty field)
BASE_RPC_URL=https://mainnet.base.org \
DEPLOYER_PRIVATE_KEY=0x... \
SHOP_CONTRACT_ADDRESS=0x... \
  bun run scripts/metadata/apply-onchain.ts

# 4. Validate every tokenURI + contractURI for OpenSea
SHOP_CONTRACT_ADDRESS=0x... \
  bun run scripts/metadata/validate-opensea.ts
```

## Fallback
If `setItemImage` is never called for a given id, `uri(id)` substitutes
`defaultImage`, so OpenSea always renders something instead of a blank tile.
`validate-opensea.ts` prints a `⚠` for any token still using the fallback.
