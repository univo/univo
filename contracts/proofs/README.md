# Proof commitments

This contract maintains a depth-32 Merkle tree containing this chain's block hashes from genesis through its current tip, inclusive. Each leaf is indexed by block number. The contract retains five checkpoint merkle roots. A univo indexers can use these merkle roots to verify that untrusted block data is canonical.

## API

### Reads

- `roots()` returns five inclusive heights and Merkle roots, ordered by checkpoint interval: 1,000,000; 100,000; 10,000; 1,000; 100. Each height is the tip rounded down to a multiple of its interval. Heights and roots may coincide.

- `bootstrap()` returns the original constructor arguments: `height`, `blockHash`, `initialFrontier`, and `hashes`. These remain unchanged once the contract is published. This allows anybody to audit that the contract was published with the correct merkle roots.

- `tip()` returns the inclusive height and hash of the last committed block.

### Writes

- `update()` reads native `BLOCKHASH` values and commits every missing block through `block.number - 1`. It takes no arguments and reverts if there are no new blocks or the oldest missing hash is unavailable.

- `recover(bytes[] headers)` authenticates RLP headers supplied newest to oldest, then commits their block hashes chronologically. The oldest header must be for `tip + 1`; the newest must match a native hash or a saved recovery anchor.

- `checkpoint(bytes[] headers)` authenticates RLP headers supplied newest to oldest and saves sparse recovery anchors. It preserves the starting hash and the oldest header's parent hash without changing the tree, tip, or roots. The starting hash must be native or previously saved; the batch cannot extend below the tip.

All writes are permissionless and atomic. Both commitment paths use the same tree and capture checkpoint roots as their heights are crossed. The contract has no proof-verification function, owner, or upgrade mechanism.

## Normal updates

Anyone can call `update()` to catch up to the block immediately preceding the transaction's execution block. No headers or caller-supplied hashes are needed. The number of blocks committed depends on how far the stored tip lags when the transaction executes; there is no fixed batch size.

For execution block `B`, native hashes are available for blocks `B - 256` through `B - 1`, inclusive. The oldest missing block, `tip + 1`, must still be in that window. Choose a submission cadence that leaves room for transaction inclusion delays and retries: submitting a transaction does not preserve hashes before it executes.

Updates include recent, unfinalized blocks. `BLOCKHASH` authenticates canonical ancestry, not finality. A same-chain reorg also removes update transactions on the discarded branch, rolling back their state changes. Consumers should wait for finality before treating roots as permanent.

## Recovery

If the oldest missing block has left the native window, `update()` cannot bridge the gap. Supply headers with `recover()` instead. A single call is sufficient if all missing headers through a recent native anchor fit within the transaction gas limit.

For larger gaps, use `checkpoint()` to authenticate sparse anchors backward from a recent block, then use `recover()` to advance the tree forward:

1. Choose a block in the previous 256 blocks and submit descending headers with `checkpoint()`. This saves its hash and the parent hash below the batch.
2. Continue backward with `checkpoint()`, starting each batch at the lower saved anchor, until an anchor is close enough to the tip for one recovery transaction.
3. Submit `recover()` batches in chronological batch order, each connecting the current tip to an authenticated anchor. Within each batch, headers must still be ordered newest to oldest.
4. Resume `update()` once every remaining missing block is within the native window.

For a tip of `1,000`, a recent anchor at `1,600`, and illustrative batches of 200:

```text
checkpoint: headers 1,600 → 1,401; saves anchors 1,600 and 1,400
checkpoint: headers 1,400 → 1,201; saves anchor 1,200

recover: headers 1,200 → 1,001
recover: headers 1,400 → 1,201
recover: headers 1,600 → 1,401
```

Only the initial native anchor must be within the window when captured. Saved anchors remain usable after their native hashes expire, so downtime does not permanently prevent recovery. Recovery can supply headers twice and stores boundary hashes, making it more expensive than normal updates. Choose batch sizes according to transaction gas limits, not the example.

An anchor used as a commitment endpoint is deleted. Concurrent updates can make prepared batches stale; reread `tip()` before preparing each transaction. A reorg removing an anchor also removes later transactions that saved or committed it.

## Deployment

Deploy on the chain whose history is being committed. Bootstrap establishes the trusted history before permissionless updates begin.

Choose a finalized bootstrap height and fetch constructor arguments from the proof service:

```sh
curl 'https://YOUR_PROOF_SERVICE/bootstrap?chain=1&root=25000000'
```

Pass the returned fields to the constructor in this order:

| Argument | Meaning |
| --- | --- |
| `height` | Inclusive bootstrap height |
| `blockHash` | Hash of the bootstrap tip |
| `initialFrontier` | 33-slot unpadded frontier, with zero bytes32 in unused slots |
| `hashes` | Five Merkle roots at the bootstrap height rounded down to each checkpoint interval, in API order |

The service uses indexed history to produce these values. Its response is not independently authenticated: the constructor checks structure and some consistency, but does not verify the historical commitments.

To independently reproduce the bootstrap state using a trusted RPC and Node.js 24+:

```sh
node services/proofs/scripts/root.mjs \
  --chain 1 --root 25000000 --concurrency 8 --rpc https://YOUR_TRUSTED_RPC
```

Compare `lastBlockHash` and `frontier` with the service response, treating `null` frontier entries as zero bytes32. Run the script at each distinct rounded checkpoint height to check all five roots. The original deployment inputs remain publicly readable through `bootstrap()`.

Prefer a recent bootstrap height so that the first `update()` can obtain every missing hash natively. Otherwise, initialize the remaining history through recovery before switching to normal updates.
