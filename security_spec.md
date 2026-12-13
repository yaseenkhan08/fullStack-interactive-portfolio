# Security Specification & Dirty Dozen Threat Matrix

## 1. Data Invariants
1. **Owner-Only Portfolio Mutations**: Only the verified portfolio owner (`isAdmin()`) can create, update, or delete `profile`, `projects`, and `skills` documents.
2. **PII Isolation**: Public `profile/public`, `projects`, and `skills` contain zero PII. Contact messages in `inquiries/{inquiryId}` contain `senderEmail` and are readable/updatable/deletable strictly by `isAdmin()`.
3. **Immutable Ownership & Timestamps**: `ownerUid` and `createdAt` cannot be modified after creation. All `createdAt` and `updatedAt` fields must equal `request.time`.
4. **Verified Identity for Writes**: All Firestore writes require `request.auth != null && request.auth.token.email_verified == true`.
5. **Bounded Payloads & Array Guarding**: Every string has strict `.size()` bounds and `techStack` is bounded to `1..10` items with string element verification.
6. **Valid Document IDs**: All document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.

## 2. The Dirty Dozen Payloads
1. **Unauthenticated Project Create**: Non-signed-in user tries to create `/projects/hack1`. -> `PERMISSION_DENIED`
2. **Non-Admin Project Create**: Signed-in non-admin user tries to create `/projects/hack2`. -> `PERMISSION_DENIED`
3. **Shadow Field Injection on Project**: Admin sends extra `isVerifiedByGoogle: true` key in `/projects/p1`. -> `PERMISSION_DENIED`
4. **Email Spoof Without Verification**: User with admin email but `email_verified: false` attempts write. -> `PERMISSION_DENIED`
5. **ID Poisoning**: Attacker requests `/projects/a...1500chars` or invalid characters `bad/id$`. -> `PERMISSION_DENIED`
6. **Timestamp Spoofing**: Admin tries to set `createdAt` to a client past timestamp instead of `request.time`. -> `PERMISSION_DENIED`
7. **Immutable Owner Tampering**: Admin update tries to change `ownerUid` on an existing project. -> `PERMISSION_DENIED`
8. **Unbounded Array / Value Poisoning**: `techStack` contains 15 items or non-string first element. -> `PERMISSION_DENIED`
9. **PII Blanket Read on Inquiries**: Signed-in non-admin attempts `get` or `list` on `/inquiries`. -> `PERMISSION_DENIED`
10. **Inquiry Sender Spoofing**: Signed-in user submits inquiry with `senderUid` set to another user's UID or `status: 'read'`. -> `PERMISSION_DENIED`
11. **Self-Assigned Admin Escalation**: Signed-in user attempts to create `/admins/{theirUid}`. -> `PERMISSION_DENIED`
12. **Profile Listing Scrape**: Visitor attempts `list` query on `/profile` instead of direct `get`. -> `PERMISSION_DENIED`
