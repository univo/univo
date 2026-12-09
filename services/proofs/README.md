# Service

This service indexes canonical block hashes and provides Merkle inclusion proofs so clients can verify historical blocks against an independently authenticated root. It is intended to be used by browser univo `realtime` clients to load block data and an inclusion proof to provide to indexers so that they can accept that the block provided is canonical.

## `GET /proof`

Returns a Merkle inclusion proof for a block hash.

```http
GET /proof?chain=1&block=1000000&root=25000000
```

Supply each parameter exactly once as a nonnegative decimal integer:

| Parameter | Meaning |
| --- | --- |
| `chain` | Chain ID |
| `block` | Block number to prove |
| `root` | Inclusive ending block height, **not a root hash** |

The tree covers blocks zero through `root`, inclusive. `block` must not exceed `root`.

Allowed roots are the latest million-block, hundred-thousand-block,
ten-thousand-block, thousand-block, and
hundred-block checkpoints. Each checkpoint rounds the finalized height down
to a multiple of its interval.

For finalized height `25,123,456`, accepted roots are:

```text
25,000,000
25,100,000
25,120,000
25,123,000
25,123,400
```

Checkpoint heights can coincide. As indexing advances, allowed roots change;
clients can retry using a height listed in the error message. These heights
reflect indexed finalization, not roots authenticated by an onchain contract.

### Response

```json
{
  "siblings": ["0x…"]
}
```

`siblings` contains 32 hashes, ordered from the leaf upward. At each level, the corresponding bit of the block number determines ordering: zero places the accumulated hash on the left; one places it on the right. The consumer supplies the block hash and independently authenticates the expected Merkle root.

| Status | Meaning |
| --- | --- |
| **200** | Proof returned |
| **400** | Invalid parameters, `block > root`, or root not among the allowed heights |
| **404** | Unknown route or unsupported chain |
| **405** | Method other than GET on `/proof` |
| **409** | Root exceeds the indexed finalized height |
| **503** | Required historical data has not been indexed |
| **500** | Unexpected service error |

Errors include an `error` message with relevant details. Successful proofs are cacheable for one year with `immutable`. Errors are not cacheable.

## `GET /health`

Returns **200** when the server is responding:

```json
{ 
  "status": "ok"
}
```

This does not indicate that historical data has been backfilled or indexing is up to date.

## `POST /indexer`

The JSON-RPC endpoint for the univo indexer.

# Audit

You can independently verify a Merkle root at a given height using a trusted RPC and Node.js 24+, with no  other dependencies by running the following script:

```sh
node services/proofs/scripts/root.mjs \
  --chain 1 --root 25000000 --concurrency 32 --rpc https://YOUR_TRUSTED_RPC
```
