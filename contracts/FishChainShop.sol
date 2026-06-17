// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ERC1155Supply} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Supply.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/**
 * @title FishChainShop
 * @notice On-chain ERC-1155 shop for FishChain rods & bait on Base mainnet.
 *
 *  Why ERC-1155?
 *  - Rods are scarce, capped collectibles (Mythic Trident 50, Titan Pro 100,
 *    Carbon Rod 5000) — perfect as semi-unique editions.
 *  - Bait is a consumable fungible — ERC-1155 lets us mint stacks cheaply.
 *  - Both live under one contract, so OpenSea renders them as a single
 *    collection page with per-token art and traits.
 *
 *  Metadata strategy:
 *  - Fully on-chain. `uri(id)` returns a base64-encoded JSON data URI that
 *    references a stable IPFS / HTTPS image (configurable per token).
 *  - `contractURI()` returns the collection-level metadata OpenSea reads to
 *    show the banner, description, royalties, and external link.
 *  - All metadata fields (name, description, image, attributes, rarity) are
 *    editable by the owner so artwork can be improved after launch without
 *    redeploying.
 *
 *  Payments:
 *  - Native ETH only. msg.value forwarded to the immutable `treasury`.
 *  - Per-purchase idempotency via (buyer, id, nonce). Replaying reverts.
 *  - Hard supply caps enforced for capped editions.
 */
contract FishChainShop is ERC1155Supply, Ownable, ReentrancyGuard {
    using Strings for uint256;

    // -------- Token IDs (stable, human-readable) --------
    uint256 public constant ROD_CARBON  = 1;
    uint256 public constant ROD_TITAN   = 2;
    uint256 public constant ROD_MYTHIC  = 3;
    uint256 public constant BAIT_WORM   = 100;
    uint256 public constant BAIT_SHRIMP = 101;
    uint256 public constant BAIT_SQUID  = 102;
    uint256 public constant BAIT_GOLDEN = 103;

    struct Item {
        string  name;
        string  description;
        string  image;        // ipfs:// or https://
        string  category;     // "Rod" | "Bait"
        string  rarity;       // "Common" | "Rare" | "Epic" | "Legendary" | "Mythic"
        uint128 price;        // wei per unit
        uint64  cap;          // 0 = uncapped
        uint32  amountPerBuy; // units minted per purchase (e.g. 10 for bait packs)
        bool    enabled;
    }

    mapping(uint256 => Item) public items;
    mapping(bytes32 => bool) public consumed; // idempotency receipts

    // Collection-level metadata for OpenSea / marketplaces.
    string private _contractURI;

    // Fallback image used by uri(id) when an item has no image set yet,
    // so OpenSea never renders a blank/placeholder tile.
    string public defaultImage;

    address public immutable treasury;

    // EIP-2981 style royalty info (OpenSea reads contractURI fields too).
    address public royaltyReceiver;
    uint96  public royaltyBps; // 500 = 5%

    event ItemConfigured(uint256 indexed id, uint128 price, uint64 cap, bool enabled);
    event Purchased(
        address indexed buyer,
        uint256 indexed id,
        uint256 nonce,
        uint256 paid,
        uint256 amount,
        uint256 newTotalSupply
    );
    event ContractURIUpdated(string newURI);

    constructor(address _treasury, string memory contractURI_, string memory defaultImage_)
        ERC1155("") // base URI unused — we override uri(id) per token
        Ownable(msg.sender)
    {
        require(_treasury != address(0), "treasury=0");
        treasury = _treasury;
        royaltyReceiver = _treasury;
        royaltyBps = 500; // 5%
        _contractURI = contractURI_;
        defaultImage = defaultImage_;

        // ---- Seed catalog ----
        _setItem(ROD_CARBON, Item({
            name: "Carbon Rod",
            description: "Lightweight carbon-fibre rod. Faster casts and a higher catch rate. Capped at 5,000 units across FishChain.",
            image: "ipfs://bafybeigfishchainplaceholder/carbon.png",
            category: "Rod",
            rarity: "Rare",
            price: 0.01 ether,
            cap: 5000,
            amountPerBuy: 1,
            enabled: true
        }));
        _setItem(ROD_TITAN, Item({
            name: "Titan Pro Rod",
            description: "Tournament-grade titanium rod. Pulls in epic catches with ease. Only 100 will ever exist.",
            image: "ipfs://bafybeigfishchainplaceholder/titan.png",
            category: "Rod",
            rarity: "Epic",
            price: 0.05 ether,
            cap: 100,
            amountPerBuy: 1,
            enabled: true
        }));
        _setItem(ROD_MYTHIC, Item({
            name: "Mythic Trident",
            description: "Forged by the deep. The ultimate FishChain rod. Hard-capped at 50 across all of Base.",
            image: "ipfs://bafybeigfishchainplaceholder/mythic.png",
            category: "Rod",
            rarity: "Mythic",
            price: 0.20 ether,
            cap: 50,
            amountPerBuy: 1,
            enabled: true
        }));

        _setItem(BAIT_WORM, Item({
            name: "Worm Pack",
            description: "Classic worms. A reliable starter bait. Pack of 10.",
            image: "ipfs://bafybeigfishchainplaceholder/worm.png",
            category: "Bait", rarity: "Common",
            price: 0.001 ether, cap: 0, amountPerBuy: 10, enabled: true
        }));
        _setItem(BAIT_SHRIMP, Item({
            name: "Shrimp Pack",
            description: "Fresh shrimp — irresistible to mid-tier fish. Pack of 10.",
            image: "ipfs://bafybeigfishchainplaceholder/shrimp.png",
            category: "Bait", rarity: "Uncommon",
            price: 0.005 ether, cap: 0, amountPerBuy: 10, enabled: true
        }));
        _setItem(BAIT_SQUID, Item({
            name: "Squid Pack",
            description: "Deep-sea squid bait. Lures rare oceanic catches. Pack of 10.",
            image: "ipfs://bafybeigfishchainplaceholder/squid.png",
            category: "Bait", rarity: "Rare",
            price: 0.015 ether, cap: 0, amountPerBuy: 10, enabled: true
        }));
        _setItem(BAIT_GOLDEN, Item({
            name: "Golden Lure",
            description: "Hand-crafted golden lure. Dramatically boosts legendary spawn rate. Pack of 10.",
            image: "ipfs://bafybeigfishchainplaceholder/golden.png",
            category: "Bait", rarity: "Legendary",
            price: 0.04 ether, cap: 0, amountPerBuy: 10, enabled: true
        }));
    }

    // ---------------- Admin ----------------

    function _setItem(uint256 id, Item memory it) internal {
        items[id] = it;
        emit ItemConfigured(id, it.price, it.cap, it.enabled);
    }

    function setItem(uint256 id, Item calldata it) external onlyOwner {
        _setItem(id, it);
    }

    function setItemImage(uint256 id, string calldata image) external onlyOwner {
        items[id].image = image;
        emit ItemConfigured(id, items[id].price, items[id].cap, items[id].enabled);
    }

    function setContractURI(string calldata newURI) external onlyOwner {
        _contractURI = newURI;
        emit ContractURIUpdated(newURI);
    }

    function setDefaultImage(string calldata image) external onlyOwner {
        defaultImage = image;
    }

    function setRoyalty(address receiver, uint96 bps) external onlyOwner {
        require(bps <= 1000, "max 10%");
        royaltyReceiver = receiver;
        royaltyBps = bps;
    }

    // ---------------- Purchase ----------------

    /// @notice Buy `id`. `nonce` is any client-chosen uint making the logical
    ///         purchase unique; replaying the same (buyer, id, nonce) reverts.
    function purchase(uint256 id, uint256 nonce) external payable nonReentrant {
        Item memory it = items[id];
        require(it.enabled, "item disabled");
        require(msg.value == it.price, "wrong price");

        uint256 minted = totalSupply(id);
        if (it.cap != 0) {
            require(minted + it.amountPerBuy <= it.cap, "sold out");
        }

        bytes32 receipt = keccak256(abi.encodePacked(msg.sender, id, nonce));
        require(!consumed[receipt], "replay");
        consumed[receipt] = true;

        _mint(msg.sender, id, it.amountPerBuy, "");

        (bool ok, ) = treasury.call{value: msg.value}("");
        require(ok, "treasury xfer failed");

        emit Purchased(msg.sender, id, nonce, msg.value, it.amountPerBuy, totalSupply(id));
    }

    /// @notice Remaining supply (type(uint64).max if uncapped).
    function remaining(uint256 id) external view returns (uint256) {
        Item memory it = items[id];
        if (it.cap == 0) return type(uint64).max;
        uint256 minted = totalSupply(id);
        return minted >= it.cap ? 0 : it.cap - minted;
    }

    // ---------------- Metadata ----------------

    /// @notice Per-token metadata as a base64 JSON data URI. OpenSea, Rarible,
    ///         Zora, and Magic Eden all consume this format.
    function uri(uint256 id) public view override returns (string memory) {
        Item memory it = items[id];
        require(bytes(it.name).length != 0, "unknown id");

        string memory capStr = it.cap == 0 ? "Unlimited" : it.cap.toString();
        // Fallback image guarantees OpenSea always has something to render.
        string memory img = bytes(it.image).length == 0 ? defaultImage : it.image;

        bytes memory json = abi.encodePacked(
            '{"name":"', it.name,
            '","description":"', it.description,
            '","image":"', img,
            '","external_url":"https://fishchain.game/item/', id.toString(),
            '","attributes":[',
                '{"trait_type":"Category","value":"', it.category, '"},',
                '{"trait_type":"Rarity","value":"', it.rarity, '"},',
                '{"trait_type":"Supply Cap","value":"', capStr, '"},',
                '{"trait_type":"Pack Size","display_type":"number","value":', uint256(it.amountPerBuy).toString(), '},',
                '{"trait_type":"Price (wei)","display_type":"number","value":', uint256(it.price).toString(), '},',
                '{"trait_type":"Minted","display_type":"number","value":', totalSupply(id).toString(), '}',
            ']}'
        );

        return string(
            abi.encodePacked(
                "data:application/json;base64,",
                Base64.encode(json)
            )
        );
    }

    /// @notice Collection-level metadata read by OpenSea (name, image, banner,
    ///         description, fee_recipient, seller_fee_basis_points, external_link).
    ///         Should point to an IPFS or HTTPS JSON document matching:
    ///         https://docs.opensea.io/docs/contract-level-metadata
    function contractURI() external view returns (string memory) {
        return _contractURI;
    }

    // ---------------- EIP-2981 royalties ----------------

    function royaltyInfo(uint256, uint256 salePrice)
        external view returns (address receiver, uint256 royaltyAmount)
    {
        receiver = royaltyReceiver;
        royaltyAmount = (salePrice * royaltyBps) / 10_000;
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        // 0x2a55205a = EIP-2981
        return interfaceId == 0x2a55205a || super.supportsInterface(interfaceId);
    }
}
