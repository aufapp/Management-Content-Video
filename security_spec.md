# Security Specification — NaskahStudio (Firebase Firestore)

## 1. Data Invariants
1. **Strict Ownership**: Every `/naskah/{naskahId}`, `/parts/{partId}`, and `/settings/{userId}` document is bound to `ownerId == request.auth.uid` (or explicit verified admin `rahmansatu1@gmail.com`).
2. **Verified Identity**: Only signed-in users with `request.auth.token.email_verified == true` may read or write data.
3. **Referential Integrity**: A `/parts/{partId}` document cannot be created unless its parent `/naskah/{idNaskah}` exists and is owned by `request.auth.uid`.
4. **Immutability**: `id`, `idPart`, `idNaskah`, `ownerId`, `createdAt`, and `tanggalDibuat` cannot be mutated after creation.
5. **Server Timestamps**: `createdAt` and `updatedAt` must equal `request.time`.
6. **Size & Key Bounds**: All strings enforce `.size()` bounds and `keys().hasOnly(...)` rejects shadow fields.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: `{ "request.auth": null }` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `{ "auth": { "email": "rahmansatu1@gmail.com", "email_verified": false } }` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: `{ "id": "NSK-1", "ownerId": "victim_uid", ... }` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: `{ "id": "NSK-1", "ownerId": "uid", "isAdmin": true, ... }` -> `PERMISSION_DENIED`.
5. **Path ID Poisoning**: Document path `/naskah/${"a".repeat(200)}` or `/naskah/bad$id` -> `PERMISSION_DENIED`.
6. **Orphan Part Creation**: Creating `/parts/PRT-1` with non-existent `idNaskah: "NSK-missing"` -> `PERMISSION_DENIED`.
7. **Cross-Owner Part Attach**: Creating `/parts/PRT-1` pointing to another user's `idNaskah` -> `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: Updating `/naskah/NSK-1` changing `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/naskah/NSK-1` with past client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
10. **Invalid Enum Status**: Updating `status: "Deleted"` -> `PERMISSION_DENIED`.
11. **Oversized Payload (Denial of Wallet)**: Setting `judul` with 10,000 chars or `naskah` > 250,000 chars -> `PERMISSION_DENIED`.
12. **Blanket List Query**: Running `getDocs(collection(db, "naskah"))` without `where("ownerId", "==", uid)` -> `PERMISSION_DENIED`.
