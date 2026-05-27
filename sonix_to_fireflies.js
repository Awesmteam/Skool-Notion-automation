const SONIX_API_KEY = process.env.SONIX_API_KEY;
const FIREFLIES_API_KEY = process.env.FIREFLIES_API_KEY;

async function fetchSonixMedia() {
  const res = await fetch('https://api.sonix.ai/v1/media', {
    headers: { Authorization: `Bearer ${SONIX_API_KEY}` },
  });
  if (!res.ok) throw new Error(`Sonix error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.media || [];
}

async function uploadToFireflies(title, mp4Url) {
  const query = `
    mutation ($input: AudioUploadInput) {
      uploadAudio(input: $input) {
        success
        title
        message
      }
    }
  `;
  const variables = { input: { url: mp4Url, title, attendees: [] } };

  const res = await fetch('https://api.fireflies.ai/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${FIREFLIES_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`Fireflies HTTP error: ${res.status} ${await res.text()}`);
  const data = await res.json();
  if (data.errors) throw new Error(`Fireflies GQL error: ${JSON.stringify(data.errors)}`);
  return data.data.uploadAudio;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('Fetching Sonix media list...');
  const media = await fetchSonixMedia();
  console.log(`Found ${media.length} media files\n`);

  let success = 0;
  let failed = 0;

  for (let i = 0; i < media.length; i++) {
    const item = media[i];
    const { name, id, mp4_file } = item;

    if (!mp4_file) {
      console.log(`[${i + 1}/${media.length}] SKIP (no MP4): ${name}`);
      continue;
    }

    process.stdout.write(`[${i + 1}/${media.length}] Uploading: ${name} ... `);
    try {
      const result = await uploadToFireflies(name, mp4_file);
      if (result.success) {
        console.log(`OK`);
        success++;
      } else {
        console.log(`FAILED: ${result.message || 'unknown'}`);
        failed++;
      }
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      failed++;
    }

    // small delay to avoid hammering the API
    if (i < media.length - 1) await sleep(500);
  }

  console.log(`\nDone. Success: ${success}, Failed: ${failed}`);
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
