import sharp from "sharp";

// Every stored photo has a small copy beside it. Lists load the small one, so 200
// faces stay light on a weak signal. Server code and the seed script only.

const FULL = 1000;
const SMALL = 256;

export const smallPath = (path: string) => path.replace(/\.(jpg|png|webp)$/, "-sm.webp");

// Re-encoding also drops what phones hide in photos, such as where they were taken.
// Throws if the file is not an image.
export async function photoFiles(input: Buffer) {
  const upright = sharp(input, { limitInputPixels: 50_000_000 }).rotate();
  const [full, small] = await Promise.all([
    upright.clone().resize(FULL, FULL, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(),
    upright.clone().resize(SMALL, SMALL, { fit: "cover", position: "attention" }).webp({ quality: 70 }).toBuffer(),
  ]);
  return { full, small };
}

type Storage = { from: (bucket: string) => { upload: (path: string, body: Buffer, opts: { contentType: string; upsert: boolean }) => Promise<{ error: { message: string } | null }> } };

export async function putPhoto(storage: Storage, path: string, files: { full: Buffer; small: Buffer }) {
  const bucket = storage.from("photos");
  const results = await Promise.all([
    bucket.upload(path, files.full, { contentType: "image/jpeg", upsert: true }),
    bucket.upload(smallPath(path), files.small, { contentType: "image/webp", upsert: true }),
  ]);
  return results.find((r) => r.error)?.error?.message ?? null;
}

// A made up selfie for demo and test data: the portrait mirrored, cropped closer and
// lit differently by round, so it is easy to tell apart from the registration photo.
export async function fakeSelfie(portrait: Buffer, round: number) {
  const light = ["#ffe9cf", "#d9e4ff", "#e0f5dc"][(round - 1) % 3];
  const size = 720;
  const image = await sharp(portrait)
    .flop()
    .resize(Math.round(size * 1.15))
    .extract({ left: Math.round(size * 0.075), top: 0, width: size, height: size })
    // A colored layer works on black and white portraits too.
    .composite([{ input: { create: { width: size, height: size, channels: 3, background: light } }, blend: "multiply" }])
    .jpeg({ quality: 85 })
    .toBuffer();
  return photoFiles(image);
}
