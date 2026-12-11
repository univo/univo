# Proof commitments

## API

- `bootstrap()` returns the original constructor arguments: `height`, `blockHash`, `initialFrontier`, and `hashes`. These remain unchanged after updates, allowing anyone to inspect and independently verify the deployment inputs.
- `roots()` returns five inclusive heights and hashes, ordered by checkpoint interval: 1,000,000; 100,000; 10,000; 1,000; 100. Heights may coincide.
- `tip()` returns the last appended height and block hash.
- `update()` appends every block from `tip + 1` through `block.number - 1`, reading hashes directly from `BLOCKHASH`. No arguments or headers are supplied. Every new block must be in the previous 256 blocks when the transaction executes. Reverts if there are no new blocks.
- `recover(bytes[] headers)` accepts RLP-encoded headers, newest to oldest, from an authenticated anchor down through `tip + 1`. The anchor must be in the previous 256 blocks or saved by `checkpoint`. Headers are validated backward to the stored tip, then appended chronologically in one atomic transaction, updating the tip and any crossed checkpoint roots.
- `checkpoint(bytes[] headers)` authenticates descending headers from a native or saved anchor and saves the starting hash and oldest header's parent hash. It does not update the tree, tip, or roots.

All write functions are permissionless. Invalid submissions revert atomically.

## Normal updates

Call `update()` approximately every 32 blocks. Each call catches up through the block before the transaction's execution block, so inclusion timing determines the actual batch size. Every block gets its own leaf, with the same Merkle encoding and proofs as header-based updates.

Updates include recent, unfinalized blocks; `BLOCKHASH` authenticates canonical history, not finality. For execution block `B`, all new blocks must lie between `B - 256` and `B - 1`, inclusive. Submission alone is not enough: the transaction must be included while the oldest new hash is available. Ethereum epochs contain 32 slots, so 32-block batches need not align with epochs.

## Deployment

Deploy on the chain whose history is being committed. Choose a finalized bootstrap height and fetch the constructor arguments from the proof service:

```sh
curl 'https://YOUR_PROOF_SERVICE/bootstrap?chain=1&root=25000000'
```

Pass these constructor arguments to `Proofs`:

| Argument | Value |
| --- | --- |
| `height` | Inclusive bootstrap height |
| `blockHash` | Hash of the bootstrap tip |
| `initialFrontier` | 33-slot unpadded frontier, with zero bytes32 in unused slots |
| `hashes` | Five Merkle roots at the bootstrap height rounded down to each API interval, in that order |

The response supplies all four arguments directly, using indexed history rather than fetching every block from RPC again. This trusts the proof service.

To independently verify the result, reproduce state using a trusted RPC:

```sh
node services/proofs/scripts/root.mjs \
  --chain 1 --root 25000000 --concurrency 8 --rpc https://YOUR_TRUSTED_RPC
```

Compare `lastBlockHash` and `frontier` with the service response, treating `null` frontier entries as zero bytes32. Run the script at each distinct rounded height to check the five roots. At height `25,000,000`, all five slots use the same root.

Verify the deployment inputs; they remain readable through `bootstrap()` after deployment. The constructor checks structure and some consistency, but does not authenticate bootstrap history. There is no owner or upgrade path. Prefer a recent bootstrap height so the first `update` can start while all new blocks are in the native window.

## Recovery after missed updates

If the oldest new block has left the native window, use header-based updates. Missing an update does not impose a fixed deadline. Recovery is needed when the gap from `tip()` to a recent native anchor is too large for one `recover`.

1. Choose an anchor in the previous 256 blocks and submit a descending batch with `checkpoint`. This saves both the starting anchor and the parent of the oldest supplied header.
2. Continue backward with `checkpoint`, starting each batch at the lower saved anchor, until a saved anchor is within appendable distance of the tip.
3. Submit `recover` batches forward from `tip + 1`, each ending at a saved anchor. Each batch still supplies its headers newest to oldest.

Once the remaining new blocks fit in the native window, resume `update`.

For tip `1,000`, anchor `3,000`, and batches of 500:

```text
checkpoint: headers 3,000 → 2,501; saves anchors 3,000 and 2,500
checkpoint: headers 2,500 → 2,001; saves anchor 2,000
checkpoint: headers 2,000 → 1,501; saves anchor 1,500

recover: headers 1,500 → 1,001
recover: headers 2,000 → 1,501
recover: headers 2,500 → 2,001
recover: headers 3,000 → 2,501
```

Only the initial native anchor must still be within the 256-block window when captured. Saved anchors remain usable after that window expires. Recovery supplies headers twice and stores boundary hashes, making it more expensive than normal updates. Choose batch sizes that fit the transaction gas limit; 500 is illustrative, not a measured safe size.

An anchor used as a recovery endpoint is deleted. Concurrent updates can make prepared batches stale; reread `tip()` and rebuild them as needed.

Reorgs removing an anchor also remove the later transactions that saved or appended it, rolling back contract state automatically. `BLOCKHASH` authenticates canonical ancestry, not finality; wait for finality before treating roots as permanent.
