# API

All routes support cross-origin browser requests.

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

Allowed roots are the latest finalized million-block boundary, or any of the latest 512 heights ending at the service's indexed finalized height. Recent roots must also be at or above that million-block boundary. For finalized height `25,123,456`, accepted roots are `25,000,000` and
`25,122,945` through `25,123,456`, inclusive.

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

