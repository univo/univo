# Changelog

## v0.4.11

[compare changes](https://github.com/univo/univo/compare/v0.4.10...v0.4.11)

### 🚀 Enhancements

- **metadata:** Allow lazily defined Postgres clients ([#124](https://github.com/univo/univo/pull/124))

### 🩹 Fixes

- **metadata:** Remove Node dependencies from Postgres adapter ([#123](https://github.com/univo/univo/pull/123))

### ✅ Tests

- **univo:** Replace invalid reorg fixtures and remove obsolete exception test ([#122](https://github.com/univo/univo/pull/122))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.9...v0.4.10

[compare changes](https://github.com/univo/univo/compare/v0.4.9...v0.4.10)

### 🚀 Enhancements

- **metadata:** Add Postgres adapter ([#120](https://github.com/univo/univo/pull/120))

### 🩹 Fixes

- **indexer:** Clean up finalized metadata after finalization ([#119](https://github.com/univo/univo/pull/119))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.8...v0.4.9

[compare changes](https://github.com/univo/univo/compare/v0.4.8...v0.4.9)

### 🩹 Fixes

- **indexer:** Fix incorrectly filtered action commits ([#117](https://github.com/univo/univo/pull/117))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.7...v0.4.8

[compare changes](https://github.com/univo/univo/compare/v0.4.7...v0.4.8)

### 🔥 Performance

- **indexer:** Improve finalization speed ([#115](https://github.com/univo/univo/pull/115))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.6...v0.4.7

[compare changes](https://github.com/univo/univo/compare/v0.4.6...v0.4.7)

### 🩹 Fixes

- **realtime:** Improve indexer finalization strategy ([#113](https://github.com/univo/univo/pull/113))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.5...v0.4.6

[compare changes](https://github.com/univo/univo/compare/v0.4.5...v0.4.6)

### 🚀 Enhancements

- **indexer:** Make finalization batch size configurable ([#111](https://github.com/univo/univo/pull/111))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.4...v0.4.5

[compare changes](https://github.com/univo/univo/compare/v0.4.4...v0.4.5)

### 🔥 Performance

- **indexer:** Safely increase finalization batch size ([#108](https://github.com/univo/univo/pull/108))

### 🩹 Fixes

- **serialization:** Support Arbitrum and Base serialization edge cases ([#109](https://github.com/univo/univo/pull/109))

### 🏡 Chore

- **readme:** Update README ([#107](https://github.com/univo/univo/pull/107))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.3...v0.4.4

[compare changes](https://github.com/univo/univo/compare/v0.4.3...v0.4.4)

### 🚀 Enhancements

- **indexer:** Indicate filter matching during backfills ([#104](https://github.com/univo/univo/pull/104))

### 🏡 Chore

- **cli:** Remove CLI ([#105](https://github.com/univo/univo/pull/105))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.4.2...v0.4.3

[compare changes](https://github.com/univo/univo/compare/v0.4.2...v0.4.3)

### 🚀 Enhancements

- **realtime:** Optimistically finalize indexer on start up ([#101](https://github.com/univo/univo/pull/101))

### 🏡 Chore

- **proxy:** Improve proxy memory usage ([#102](https://github.com/univo/univo/pull/102))

### ❤️ Contributors

- Sam Potter <sam.potter@hotmail.com>

## v0.4.1...v0.4.2

[compare changes](https://github.com/univo/univo/compare/v0.4.1...v0.4.2)

### 🚀 Enhancements

- **indexer:** Filter blocks by function selector ([#99](https://github.com/univo/univo/pull/99))

### 🩹 Fixes

- **indexer:** Verify blocks with invalid EIP-7702 authorizations ([#98](https://github.com/univo/univo/pull/98))

### ❤️ Contributors

- Sam Potter <sam.potter@hotmail.com>

## v0.4.0...v0.4.1

[compare changes](https://github.com/univo/univo/compare/v0.4.0...v0.4.1)

### 🚀 Enhancements

- **realtime:** Introduce browser transport for EIP6963 supported indexing ([#96](https://github.com/univo/univo/pull/96))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.3.3...v0.4.0

[compare changes](https://github.com/univo/univo/compare/v0.3.3...v0.4.0)

### 🚀 Enhancements

- **indexer:** Introduce defineAction, defineEvent, and http proxy ([#90](https://github.com/univo/univo/pull/90))
- **indexer:** Verify incoming block hash ([#91](https://github.com/univo/univo/pull/91))
- **rpc:** Add method public_writeFinalizedHeight ([#92](https://github.com/univo/univo/pull/92))
- **indexer:** Use metadata blocks when writing finalized heads ([#93](https://github.com/univo/univo/pull/93))

### 🏡 Chore

- **indexer:** Simplify error messages ([#89](https://github.com/univo/univo/pull/89))
- **indexer:** Import viem fns directly ([#94](https://github.com/univo/univo/pull/94))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.3.2...v0.3.3

### 🩹 Fixes

- **indexer:** Allow unsupported tx types during RPC verification ([#87](https://github.com/univo/univo/pull/87))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.3.1...v0.3.2

[compare changes](https://github.com/univo/univo/compare/v0.3.1...v0.3.2)

### 🩹 Fixes

- **indexer:** Verification of legacy transaction types ([#85](https://github.com/univo/univo/pull/85))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.3.0...v0.3.1

[compare changes](https://github.com/univo/univo/compare/v0.3.0...v0.3.1)

### 🩹 Fixes

- **metadata:** Fix empty commits causing Content-Length issues ([#82](https://github.com/univo/univo/pull/82))
- **realtime:** Reduce finalize requests ([#83](https://github.com/univo/univo/pull/83))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.24...v0.3.0

[compare changes](https://github.com/univo/univo/compare/v0.2.24...v0.3.0)

### 🚀 Enhancements

- **metadata:** Implement object storage interface and adapters ([#75](https://github.com/univo/univo/pull/75))
- **indexer:** Limit concurrency when processing unfinalized heads ([#76](https://github.com/univo/univo/pull/76))
- **actions:** Execute all actions on finalization ([#77](https://github.com/univo/univo/pull/77))
- **indexer:** Simplify finalization mechanism ([#78](https://github.com/univo/univo/pull/78))
- **indexer:** Verify RPC response integrity ([#79](https://github.com/univo/univo/pull/79))
- **indexer:** Migrate exports ([#80](https://github.com/univo/univo/pull/80))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.23...v0.2.24

[compare changes](https://github.com/univo/univo/compare/v0.2.23...v0.2.24)

### 🚀 Enhancements

- **realtime:** Accept local transport on realtime client ([#73](https://github.com/univo/univo/pull/73))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.22...v0.2.23

[compare changes](https://github.com/univo/univo/compare/v0.2.22...v0.2.23)

### 🩹 Fixes

- **realtime:** Fix metadata garbage collection ([#71](https://github.com/univo/univo/pull/71))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.21...v0.2.22

[compare changes](https://github.com/univo/univo/compare/v0.2.21...v0.2.22)

### 🩹 Fixes

- **indexer:** Ensure height metadata is cleaned up ([#69](https://github.com/univo/univo/pull/69))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.20...v0.2.21

[compare changes](https://github.com/univo/univo/compare/v0.2.20...v0.2.21)

### 🩹 Fixes

- **realtime:** Fix AbortController ([#67](https://github.com/univo/univo/pull/67))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.19...v0.2.20

[compare changes](https://github.com/univo/univo/compare/v0.2.19...v0.2.20)

### 🩹 Fixes

- **realtime:** Fix infinite abort signal ([#65](https://github.com/univo/univo/pull/65))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.18...v0.2.19

[compare changes](https://github.com/univo/univo/compare/v0.2.18...v0.2.19)

### 🚀 Enhancements

- **indexer:** Increase timeout when finalizing heads ([#60](https://github.com/univo/univo/pull/60))
- **actions:** Add support for actions ([#63](https://github.com/univo/univo/pull/63))

### 🩹 Fixes

- **wss:** Healthcheck fails to reinitialise socket transport ([#59](https://github.com/univo/univo/pull/59))
- **realtime:** Use interval polling for finalization ([#61](https://github.com/univo/univo/pull/61))
- **indexer:** Simplify finalization strategy ([#62](https://github.com/univo/univo/pull/62))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.18

[compare changes](https://github.com/univo/univo/compare/v0.2.17...v0.2.18)

### 🚀 Enhancements

- **indexer:** Improve reorg handling ([#55](https://github.com/univo/univo/pull/55))
- **events:** Make storage delete required ([#57](https://github.com/univo/univo/pull/57))

### 🩹 Fixes

- **indexer:** Remove unused method public_writeUnfinalizedHeads ([#56](https://github.com/univo/univo/pull/56))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.17

[compare changes](https://github.com/univo/univo/compare/v0.2.16...v0.2.17)

### 🚀 Enhancements

- **transport:** Increase default timeout ([#52](https://github.com/univo/univo/pull/52))
- **realtime:** Simplify unfinalized head delivery ([#53](https://github.com/univo/univo/pull/53))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.16

[compare changes](https://github.com/univo/univo/compare/v0.2.15...v0.2.16)

### 🚀 Enhancements

- **realtime:** Implement local chain pruning ([#48](https://github.com/univo/univo/pull/48))
- **indexer:** Implement public_writeUnfinalizedHead ([#50](https://github.com/univo/univo/pull/50))

### 🩹 Fixes

- **cli:** Fix univo dev command ([#47](https://github.com/univo/univo/pull/47))
- **cli:** Use url safe base64 for univo dev ([#49](https://github.com/univo/univo/pull/49))

### 🏡 Chore

- **server:** Refactor HTTP handler ([#45](https://github.com/univo/univo/pull/45))
- **filter:** Remove matchFilter from public API ([#46](https://github.com/univo/univo/pull/46))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.15

[compare changes](https://github.com/univo/univo/compare/v0.2.14...v0.2.15)

### 🚀 Enhancements

- **storage:** Migrate metadata storage adapter ([#43](https://github.com/univo/univo/pull/43))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.14

[compare changes](https://github.com/univo/univo/compare/v0.2.13...v0.2.14)

### 🩹 Fixes

- **head:** Add parent hash to result type ([#41](https://github.com/univo/univo/pull/41))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.13

[compare changes](https://github.com/univo/univo/compare/v0.2.12...v0.2.13)

### 🩹 Fixes

- **errors:** Return error results instead of throwing in `private_writeEventsAndGetKeys` ([#39](https://github.com/univo/univo/pull/39))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.12

[compare changes](https://github.com/univo/univo/compare/v0.2.11...v0.2.12)

### 🚀 Enhancements

- **transport:** Add local transport for RPC ([#36](https://github.com/univo/univo/pull/36))
- **keys:** Use provided RPC methods for public_writeEventsAndGetKeys ([#37](https://github.com/univo/univo/pull/37))

### 🏡 Chore

- **examples:** Pin univo version for examples ([#35](https://github.com/univo/univo/pull/35))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.11

[compare changes](https://github.com/univo/univo/compare/v0.2.10...v0.2.11)

### 🩹 Fixes

- **rpc:** Ensure RPC errors are propagated ([#33](https://github.com/univo/univo/pull/33))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.10

[compare changes](https://github.com/univo/univo/compare/v0.2.9...v0.2.10)

### 🚀 Enhancements

- **timeout:** Add default timeout to RPC requests ([#31](https://github.com/univo/univo/pull/31))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.9

[compare changes](https://github.com/univo/univo/compare/v0.2.8...v0.2.9)

### 🚀 Enhancements

- **correctness:** Ensure heads are unfinalized for public_writeUnfinalizedHeads ([#29](https://github.com/univo/univo/pull/29))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.8

[compare changes](https://github.com/univo/univo/compare/v0.2.7...v0.2.8)

### 🩹 Fixes

- **client-sync:** Prevent client out-of-sync issue ([#27](https://github.com/univo/univo/pull/27))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.7

[compare changes](https://github.com/univo/univo/compare/v0.2.6...v0.2.7)

### 🚀 Enhancements

- **retry-recovery:** Increase retry success rate when finalizing heads ([#25](https://github.com/univo/univo/pull/25))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.6

[compare changes](https://github.com/univo/univo/compare/v0.2.5...v0.2.6)

### 🚀 Enhancements

- **memory:** Reduce memory usage of public_getFinalizedHeight ([#23](https://github.com/univo/univo/pull/23))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.5

[compare changes](https://github.com/univo/univo/compare/v0.2.4...v0.2.5)

### 🩹 Fixes

- **correctness:** Fix finalisation at chain initialisation ([#21](https://github.com/univo/univo/pull/21))

### 🏡 Chore

- **examples:** Update realtime example ([#12](https://github.com/univo/univo/pull/12))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.4

[compare changes](https://github.com/univo/univo/compare/v0.2.3...v0.2.4)

### 🩹 Fixes

- **finalized-height:** Ensure public_getFinalizedHeight never returns unfinalized height ([#19](https://github.com/univo/univo/pull/19))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.3

[compare changes](https://github.com/univo/univo/compare/v0.2.2...v0.2.3)

### 🩹 Fixes

- **assert:** Remove assert utility ([#17](https://github.com/univo/univo/pull/17))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.2

[compare changes](https://github.com/univo/univo/compare/v0.2.1...v0.2.2)

### 🚀 Enhancements

- **rpc:** Export RPC types ([#15](https://github.com/univo/univo/pull/15))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.1

[compare changes](https://github.com/univo/univo/compare/v0.2.0...v0.2.1)

### 🩹 Fixes

- **assert:** Fix missing assert import ([#13](https://github.com/univo/univo/pull/13))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.2.0

[compare changes](https://github.com/univo/univo/compare/v0.1.19...v0.2.0)

### 🚀 Enhancements

- **deletions:** Improve support for handling chain reorganisations ([#8](https://github.com/univo/univo/pull/8))
- **metadata:** Add KV metadata storage ([#9](https://github.com/univo/univo/pull/9))
- **correctness:** Move correctness inside metadata storage ([#10](https://github.com/univo/univo/pull/10))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.1.19

[compare changes](https://github.com/univo/univo/compare/v0.1.18...v0.1.19)

### 🚀 Enhancements

- **dropped-subscriptions:** Ensure dropped subscriptions reinitialise ([#7](https://github.com/univo/univo/pull/7))

### ❤️ Contributors

- Sam Potter ([@sam-potter](https://github.com/sam-potter))

## v0.1.18

[compare changes](https://github.com/univo/univo/compare/v0.1.17...v0.1.18)

## v0.1.17

[compare changes](https://github.com/univo/univo/compare/v0.1.16...v0.1.17)

## v0.1.16

[compare changes](https://github.com/univo/univo/compare/v0.1.15...v0.1.16)

## v0.1.15
