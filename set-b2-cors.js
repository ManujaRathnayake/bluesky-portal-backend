// Sets CORS rules on the B2 bucket so the browser can upload/download directly.
// Run from the server folder:   node set-b2-cors.js
// Run again after you get the Vercel URL (put it in CLIENT_URL in .env first).
import 'dotenv/config';

const { B2_KEY_ID, B2_APP_KEY, B2_BUCKET } = process.env;
if (!B2_KEY_ID || !B2_APP_KEY || !B2_BUCKET) {
  console.error('❌ B2_KEY_ID, B2_APP_KEY and B2_BUCKET must be set in .env');
  process.exit(1);
}

// Allowed websites: localhost (for testing) + everything in CLIENT_URL
const origins = [
  'http://localhost:5173',
  ...(process.env.CLIENT_URL || '').split(',').map((s) => s.trim().replace(/\/$/, '')),
].filter((o, i, a) => o && a.indexOf(o) === i);

const corsRules = [{
  corsRuleName: 'portalUploads',
  allowedOrigins: origins,
  allowedOperations: ['s3_put', 's3_get', 's3_head'],
  allowedHeaders: ['*'],
  exposeHeaders: ['ETag'],
  maxAgeSeconds: 3600,
}];

async function main() {
  // 1. Log in to B2
  const basic = Buffer.from(`${B2_KEY_ID}:${B2_APP_KEY}`).toString('base64');
  const authRes = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
    headers: { Authorization: `Basic ${basic}` },
  });
  const auth = await authRes.json();
  if (!authRes.ok) throw new Error(`Login failed: ${auth.message || authRes.status} (check B2_KEY_ID / B2_APP_KEY)`);

  const call = async (name, body) => {
    const r = await fetch(`${auth.apiUrl}/b2api/v2/${name}`, {
      method: 'POST',
      headers: { Authorization: auth.authorizationToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(`${name} failed: ${j.message || r.status}`);
    return j;
  };

  // 2. Find the bucket id
  let bucketId = auth.allowed?.bucketId;
  if (!bucketId) {
    const { buckets } = await call('b2_list_buckets', { accountId: auth.accountId, bucketName: B2_BUCKET });
    bucketId = buckets?.[0]?.bucketId;
  }
  if (!bucketId) throw new Error(`Bucket "${B2_BUCKET}" not found for this key`);

  // 3. Save the CORS rules
  const updated = await call('b2_update_bucket', { accountId: auth.accountId, bucketId, corsRules });
  console.log(`✅ CORS rules saved on "${updated.bucketName}"`);
  console.log('   Allowed websites:', origins.join(', '));
}

main().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});