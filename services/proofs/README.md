# Proof service

A standalone Node service that indexes block hashes with Univo, stores them in
local SQLite, and serves Merkle inclusion proofs through Hono v5 and its Node
HTTP adapter. It does not interact with a
contract or authenticate commitments for consumers.

## Run

Requires Node **24+** and pnpm.

```sh
pnpm install
pnpm --filter @univo/proofs build
cd services/proofs
ETHEREUM_URL=wss://YOUR_ETHEREUM_RPC node dist/main.js
```

Alternatively, `ETHEREUM_URL=wss://YOUR_ETHEREUM_RPC pnpm --filter @univo/proofs dev`
runs the TypeScript source directly.

`ETHEREUM_URL` is the only configuration setting. The chain ID is discovered using
`eth_chainId`; each process serves that RPC's chain. The HTTP listener is fixed
at `127.0.0.1:3000`, and SQLite is stored at `./data/<chainId>.sqlite`, relative
to the working directory. Do not commit private RPC credentials.

RPC endpoints must use secure WebSockets (`wss://`) and support
`eth_chainId`, `eth_getBlockByNumber` (including `finalized`), and
`eth_getBlockReceipts`, and `eth_subscribe` for new heads. Realtime/finalization uses Univo's existing full-payload
integrity checks; compatibility with a chain's header/transaction formats is
therefore also constrained by Univo's support.

Update orchestration belongs to Univo. After initializing SQLite, this service
starts Univo's realtime client with the local indexer for live ingestion and
finalization. It does not implement custom polling or update scheduling.
Historical data is populated through the Univo
dashboard. There are no worker threads or external databases.
SIGINT/SIGTERM close the HTTP server and databases.

## API

```http
GET /proof?chain=1&block=1000000&root=25000000
```

- `chain`: decimal chain ID discovered from the RPC.
- `block`: decimal block number to prove.
- `root`: **inclusive ending block height**, not a root hash.

The tree contains blocks **0 through `root` inclusive**. Both heights must fit
within the depth-32 tree, and `block <= root`.

For blocks at or below the latest finalized million-block boundary, `root`
must equal that boundary. For blocks after it, `root` must equal Univo's indexed
finalized height. For example, at finalized height `25,123,456`, block
`1,000,000` requires root `25,000,000`, while block `25,100,000` requires root
`25,123,456`. Before height `1,000,000`, the boundary is zero.

```json
{
  "siblings": ["0x…"]
}
```

`siblings` contains
exactly 32 hashes, ordered from the leaf upward. At level `l`, bit `l` of the
block number determines ordering: zero means the accumulated hash is the left
child; one means it is the right child.

Responses:

- **200:** proof, cacheable for a year with `immutable`.
- **400:** invalid, missing, duplicate, or out-of-range parameters.
- **404:** unknown route or chain.
- **405:** method other than GET.
- **409:** requested tree height exceeds Univo's indexed finalized height.
- **503:** historical data needed for the proof has not yet been indexed.
- **500:** unexpected service failure.

Errors are not cacheable. A root that does not match the required coverage
returns **400** with `expectedRootHeight`; roots beyond finalization return **409**.
For multichain response caches, the key is `(chain, block, rootHeight)`.

## Frozen tree format

- Hash function: **Keccak-256**, not SHA3-256.
- Fixed depth: **32** (capacity `2^32` blocks).
- Leaf index: block number; genesis is index zero.
- Populated leaf:
  `keccak256(0x00 || uint256_be(chainId) || uint256_be(blockNumber) || bytes32(blockHash))`.
  Both integers occupy exactly 32 bytes.
- Parent: `keccak256(0x01 || bytes32(left) || bytes32(right))`.
- Empty leaf: zero bytes32, **not** the populated leaf encoding of a zero hash.
- Empty subtree hashes are recursively derived with the parent function.
- Positions above the requested ending height use empty hashes.

There is one format, with no format-based cache partition. Chain IDs are
positive JavaScript-safe integers; block heights range from 0 to `2^32 - 1`.
Chain ID domains assume each configured ID uniquely identifies one network.
The future contract/bootstrap tooling must use this exact format.

## SQLite storage

One database per chain, using WAL mode and a busy timeout. At startup, the
service reads the supported chains from Univo's metadata and calls
`initialize(chain)` from `src/sqlite.ts` for each before accepting HTTP requests.
HTTP queries, event storage handlers, and the metadata adapter reuse these
connections without performing initialization themselves. The RPC connection,
Univo indexer, metadata adapter, and Hono app are statically defined module
exports.

| Table | Purpose |
|---|---|
| `blocks(number, hash)` | Indexed block hashes, including unfinalized events |
| `merkle_nodes(level, position, hash)` | Rebuildable cache of completed internal subtrees |
| `univo_metadata(key, body, etag)` | Univo metadata |

Univo event handlers perform idempotent block upserts and deletes by block
number. Changing/deleting a block invalidates its cached ancestors.
Indexing does **not** eagerly populate Merkle nodes.

A proof request checks `public_getFinalizedHeight` through the local indexer
RPC before touching the Merkle cache. Checking the requested block alone
would be insufficient: the entire root version must be finalized.

Reads and lazy Merkle-cache writes live in the HTTP query layer; block writes
live directly in the Univo event storage handlers. Neither path wraps its work
in a transaction.

Missing subtree nodes are calculated recursively from leaves and persisted
on demand. Only complete subtrees are cached under
`(level, position)`; partial subtrees are recomputed for the requested height.
No root/leaf-count version table is required.

**Cold proofs may read/hash essentially the entire requested history and block
the HTTP event loop for a substantial time.** Warm proofs reuse persistent
subtrees. There is intentionally no background proof execution or CDN/cache
dependency in this implementation.

Missing historical leaves cause proof generation to fail, even if Univo's
realtime manifest is already ahead. Neither max stored height nor the
manifest alone is treated as evidence that all earlier leaves exist.

### Local metadata adapter

`src/sqlite.ts` implements Univo's custom adapter interface using `node:sqlite`,
including ETags, atomic conditional writes, literal case-sensitive prefix
listing, and keyset pagination. It is local to this service for now, ready to
upstream separately. Database/schema setup is handled by its exported
`initialize(chain)` function; the metadata adapter is a static export.

## Operations and trust

Use persistent local disk and one service process per data directory. Back up
SQLite using SQLite-aware tooling or stop the process before copying files:
copying only the main database while WAL writes are active is unsafe.

The RPC is trusted for ingestion. Univo integrity checks do
not replace consensus/finality authentication. A consumer must independently
authenticate the expected commitment and verify the proof; block transactions
and receipts require their own header-commitment checks.

Unfinalized blocks can change. Only requests whose **root height** is at or
below Univo's finalized height are accepted. Immutable HTTP caching assumes
finalized history does not change.

## Checks

```sh
pnpm --filter @univo/proofs typecheck
pnpm --filter @univo/proofs build
```
