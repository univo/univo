# Proof commitments

## API

- `roots()` returns five inclusive heights and hashes, ordered by checkpoint
  interval: 1,000,000; 100,000; 10,000; 1,000; 100. Heights may coincide.
- `tip()` returns the last appended height and block hash.
- `append(bytes[] headers)` accepts RLP-encoded headers, newest to oldest,
  from an authenticated anchor down through `tip + 1`. The anchor must be in the
  previous 256 blocks or saved by `checkpoint`. Headers are validated backward
  to the stored tip, then appended chronologically in one atomic transaction,
  updating the tip and any crossed checkpoint roots.
- `checkpoint(bytes[] headers)` authenticates descending headers from a native
  or saved anchor and saves the starting hash and oldest header's parent hash.
  It does not update the tree, tip, or roots.

Both write functions are permissionless. Invalid submissions revert atomically.

## Deployment

Deploy on the chain whose history is being committed. Choose a finalized
bootstrap height and reproduce its state using a trusted RPC:

```sh
node services/proofs/scripts/root.mjs \
  --chain 1 --root 25000000 --concurrency 8 --rpc https://YOUR_TRUSTED_RPC
```

Pass these constructor arguments to `Proofs`:

| Argument | Value |
| --- | --- |
| `height` | Inclusive bootstrap height (`rootHeight` in the script output) |
| `blockHash` | `lastBlockHash` |
| `initialFrontier` | The script's 33-slot `frontier`, replacing `null` with zero bytes32 |
| `hashes` | Five Merkle roots at the bootstrap height rounded down to each API interval, in that order |

Run the script at each distinct rounded height to obtain the five roots; reuse
the result when heights coincide. For height `25,000,000`, all five slots use
the same root. The frontier must always come from the exact bootstrap height.

Verify and publish these inputs before deploying: the constructor checks
structure and some consistency, but does not authenticate bootstrap history.
There is no owner or upgrade path. Prefer a recent bootstrap height so the first
ordinary `append` fits comfortably in one transaction.

## Recovery after missed updates

Missing an update does not impose a fixed deadline. Recovery is needed when the
gap from `tip()` to a recent native anchor is too large for one `append`.

1. Choose an anchor in the previous 256 blocks and submit a descending batch
   with `checkpoint`. This saves both the starting anchor and the parent of the
   oldest supplied header.
2. Continue backward with `checkpoint`, starting each batch at the lower saved
   anchor, until a saved anchor is within appendable distance of the tip.
3. Submit `append` batches forward from `tip + 1`, each ending at a saved anchor.
   Each batch still supplies its headers newest to oldest.

For tip `1,000`, anchor `3,000`, and batches of 500:

```text
checkpoint: headers 3,000 → 2,501; saves anchors 3,000 and 2,500
checkpoint: headers 2,500 → 2,001; saves anchor 2,000
checkpoint: headers 2,000 → 1,501; saves anchor 1,500

append: headers 1,500 → 1,001
append: headers 2,000 → 1,501
append: headers 2,500 → 2,001
append: headers 3,000 → 2,501
```

Only the initial native anchor must still be within the 256-block window when
captured. Saved anchors remain usable after that window expires. Recovery
supplies headers twice and stores boundary hashes, making it more expensive
than normal updates. Choose batch sizes that fit the transaction gas limit;
500 is illustrative, not a measured safe size.

An anchor used as an append endpoint is deleted. Concurrent updates can make
prepared batches stale; reread `tip()` and rebuild them as needed.

Reorgs removing an anchor also remove the later transactions that saved or
appended it, rolling back contract state automatically. `BLOCKHASH` authenticates
canonical ancestry, not finality; wait for finality before treating roots as
permanent.
