# Proof API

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

The tree covers blocks zero through `root`, inclusive. `block` must not exceed
`root`.

`root` must be between the latest finalized million-block boundary and the
service's indexed finalized height, inclusive. For example, at finalized height
`25,123,456`, roots from `25,000,000` through `25,123,456` are accepted. Before
height `1,000,000`, the boundary is zero.

### Response

```json
{
  "siblings": ["0x…"]
}
```

`siblings` contains 32 hashes, ordered from the leaf upward. At each level, the
corresponding bit of the block number determines ordering: zero places the
accumulated hash on the left; one places it on the right.

The consumer supplies the block hash and independently authenticates the
expected Merkle root.

| Status | Meaning |
| --- | --- |
| **200** | Proof returned |
| **400** | Invalid parameters, `block > root`, or root below the million-block boundary |
| **404** | Unknown route or unsupported chain |
| **405** | Method other than GET on `/proof` |
| **409** | Root exceeds the indexed finalized height |
| **503** | Required historical data has not been indexed |
| **500** | Unexpected service error |

Errors include an `error` message. Roots below the boundary also include
`boundaryHeight`; roots above finalization include `finalizedHeight`.

Successful proofs are cacheable for one year with `immutable`. Errors are not
cacheable.

## `GET /health`

Returns **200** when the server is responding:

```json
{ "status": "ok" }
```

This does not indicate that historical data has been backfilled or indexing is
up to date.
