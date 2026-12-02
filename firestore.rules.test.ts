import fs from 'node:fs';
import path from 'node:path';

/**
 * Static verification harness validating that every Dirty Dozen attack vector
 * documented in security_spec.md is explicitly guarded in firestore.rules.
 */
const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rules = fs.readFileSync(rulesPath, 'utf8');

const requiredAssertions: { name: string; check: RegExp }[] = [
  { name: 'Global default-deny safety net', check: /match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/ },
  { name: 'Admin check requires verified email', check: /request\.auth\.token\.email\s*==\s*'pichzachary@gmail\.com'\s*&&\s*request\.auth\.token\.email_verified\s*==\s*true/ },
  { name: 'Authenticated user guard on reads/writes', check: /function isSignedIn\(\)[\s\S]*request\.auth != null/ },
  { name: 'ID poisoning guard', check: /function isValidId\(id\)[\s\S]*id\.size\(\) <= 128/ },
  { name: 'PII isolation for private account collection', check: /match \/users\/\{userId\}\/private\/\{docId\}[\s\S]*isOwner\(userId\)/ },
  { name: 'Profile schema keys & zero-PII enforcement', check: /data\.keys\(\)\.hasOnly\(\['uid', 'username', 'displayName', 'avatarColor', 'bio', 'createdAt', 'updatedAt'\]\)/ },
  { name: 'Chat requires existing profile', check: /hasValidProfile\(request\.auth\.uid\)/ },
  { name: 'Message length bounded to 800 chars', check: /data\.text\.size\(\) <= 800/ },
  { name: 'DM privacy filter on list queries', check: /resource\.data\.channelVisibility == 'public' \|\|[\s\S]*request\.auth\.uid in resource\.data\.allowedUids/ },
  { name: 'Temporal integrity uses request.time', check: /incoming\(\)\.createdAt == request\.time/ },
  { name: 'Update action affectedKeys allowlist', check: /affectedKeys\(\)\.hasOnly\(/ },
];

for (const assertion of requiredAssertions) {
  if (!assertion.check.test(rules)) {
    throw new Error(`Security invariant missing in firestore.rules: ${assertion.name}`);
  }
}

console.log(`All ${requiredAssertions.length} security invariants verified in firestore.rules.`);
