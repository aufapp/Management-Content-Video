/**
 * Reference security verification scenarios for firestore.rules
 * Validates that all Dirty Dozen adversarial payloads are rejected (PERMISSION_DENIED).
 */
export interface DirtyPayloadCase {
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid?: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyPayloadCase[] = [
  {
    name: '1. Unauthenticated list on /naskah',
    operation: 'list',
    path: '/naskah',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified email spoof attempt as admin',
    operation: 'get',
    path: '/naskah/NSK-1',
    auth: { uid: 'spoof-uid', email: 'rahmansatu1@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Identity spoofing on create',
    operation: 'create',
    path: '/naskah/NSK-1',
    auth: { uid: 'attacker', email: 'a@example.com', email_verified: true },
    payload: { id: 'NSK-1', ownerId: 'victim', judul: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Shadow field injection',
    operation: 'create',
    path: '/naskah/NSK-2',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { id: 'NSK-2', ownerId: 'u1', judul: 'Test', shadowFlag: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Path ID poisoning (>128 chars)',
    operation: 'create',
    path: `/naskah/${'a'.repeat(140)}`,
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Orphan Part creation with missing parent naskah',
    operation: 'create',
    path: '/parts/PRT-1',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { idPart: 'PRT-1', idNaskah: 'NSK-missing', ownerId: 'u1', judulPart: 'Part 1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Cross-owner Part attachment',
    operation: 'create',
    path: '/parts/PRT-2',
    auth: { uid: 'attacker', email: 'a@example.com', email_verified: true },
    payload: { idPart: 'PRT-2', idNaskah: 'NSK-victim', ownerId: 'attacker', judulPart: 'Part 1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Immutable ownerId tampering on update',
    operation: 'update',
    path: '/naskah/NSK-1',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { ownerId: 'other-user' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Client timestamp forgery',
    operation: 'create',
    path: '/naskah/NSK-3',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { id: 'NSK-3', ownerId: 'u1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Invalid status enum value',
    operation: 'update',
    path: '/naskah/NSK-1',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { status: 'InvalidStatus' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Oversized judul exceeding 500 chars',
    operation: 'create',
    path: '/naskah/NSK-4',
    auth: { uid: 'u1', email: 'u1@example.com', email_verified: true },
    payload: { id: 'NSK-4', ownerId: 'u1', judul: 'x'.repeat(501) },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Unscoped settings read across users',
    operation: 'get',
    path: '/settings/victim-uid',
    auth: { uid: 'attacker', email: 'a@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
