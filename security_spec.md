# Vesper V2 Security Specification

## 1. Data Invariants
1. **Authenticated Account Required for Chat**: Only signed-in users (`request.auth != null && request.auth.uid is string`) with an existing `/profiles/{uid}` document can create channels or post messages.
2. **Admin Email Verification**: Email-based admin elevation strictly enforces `request.auth.token.email == 'pichzachary@gmail.com' && request.auth.token.email_verified == true`.
3. **Identity Integrity**: Every document owner/author field (`uid`, `createdBy`, `authorUid`) must strictly match `request.auth.uid` on create and remain immutable afterward.
4. **PII Isolation**: User login identifiers (`email`) are stored only in `/users/{userId}/private/{docId}`, readable and writable strictly by `userId == request.auth.uid` (or verified admin). Public `/profiles/{userId}` documents contain zero PII (`uid`, `username`, `displayName`, `avatarColor`, `bio`, `createdAt`, `updatedAt`).
5. **Channel Access Boundary**: Public rooms (`visibility == 'public'`) are visible to signed-in users; 1-on-1 DM channels (`visibility == 'dm'`) enforce `memberUids.size() == 2` containing `request.auth.uid` and strictly block list/get/write from non-members.
6. **Temporal Integrity & Path Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), and all `createdAt`/`updatedAt`/`lastMessageAt` timestamps must equal `request.time`.

## 2. Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read `/profiles/uid1` or write `/channels/general/messages/msg1` with `request.auth == null`.
2. **Unverified Admin Email Spoof**: Privilege escalation attempt where `request.auth.token.email == 'pichzachary@gmail.com'` and `email_verified == false`.
3. **Author UID Spoofing**: Create `/channels/general/messages/msg1` with `authorUid: 'victim_uid'` when authenticated as `'attacker_uid'`.
4. **Chat Without Account Profile**: Signed-in user with NO `/profiles/{uid}` attempts to create `/channels/general/messages/msg1`.
5. **Shadow Field Injection on Profile**: Create `/profiles/{uid}` including an extra field `isAdmin: true` or `role: 'admin'`.
6. **PII Cross-Read**: Signed-in User B tries `get('/users/userA/private/account')`.
7. **DM Eavesdrop (List/Get)**: User C tries to `list` or `get` `/channels/dm_userA_userB/messages/m1` where `allowedUids` is `['userA', 'userB']`.
8. **DM Message Spoof in Public Room**: User A sets `channelVisibility: 'dm'` inside a `'public'` room or spoofs `allowedUids` mismatching parent channel `memberUids`.
9. **Resource Exhaustion / 1MB Text**: Create `/channels/general/messages/m1` with `text` of length `2000` (exceeds `800` max).
10. **ID Poisoning**: Create `/channels/invalid$id!/messages/m1` or ID > 128 characters.
11. **Backdated Timestamp**: Create message with `createdAt` set to `2020-01-01T00:00:00Z` instead of `request.time`.
12. **Profile UID Mutate / Privilege Escalation**: Update `/profiles/{uid}` changing `uid` or `createdAt`, or editing another user's message.
