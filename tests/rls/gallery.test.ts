// What the gallery shows: who is in the round, and small photos instead of full uploads.
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { currentRound, isInRound } from "@/lib/data/cycle";
import { savePhoto, signPhotos, signSmallPhotos } from "@/lib/data/photos";
import { fakeSelfie, smallPath } from "@/lib/photo-files";
import { TINY_JPEG, createMember, createRushee, openActiveCycle, serviceClient } from "../helpers";

type Server = Parameters<typeof signPhotos>[0];

describe("the current round", () => {
  const now = new Date("2027-01-13T18:00:00Z");
  const events = (open?: number) =>
    ["2027-01-12T03:00:00Z", "2027-01-13T03:00:00Z", "2027-01-14T02:30:00Z", "2027-01-15T02:00:00Z"].map((starts_at, i) => ({
      round_number: i + 1, starts_at, checkin_open: open === i + 1,
    }));
  const person = (current_round: number, internal_status = "active", cut_after_round: number | null = null) => ({ current_round, internal_status, cut_after_round });

  it("is Round 1 before rush, then the latest round that started or has check-in open", () => {
    expect(currentRound(events(), new Date("2027-01-10T00:00:00Z"), [person(1)])).toBe(1);
    expect(currentRound(events(), now, [person(1)])).toBe(2);
    expect(currentRound(events(3), now, [person(1)])).toBe(3);
  });

  it("moves on when a cut is made, before the next event starts", () => {
    expect(currentRound(events(), now, [person(3), person(2, "cut", 2)])).toBe(3);
  });

  it("leaves out only people cut before it", () => {
    expect(isInRound(person(2, "cut", 2), 3)).toBe(false);
    expect(isInRound(person(2, "cut", 2), 2)).toBe(true);
    expect(isInRound(person(1), 3)).toBe(true); // nobody has been cut yet
    expect(isInRound(person(5, "no_bid"), 5)).toBe(true);
  });
});

describe("small photos", () => {
  let cycleId: string;
  let rushee: Awaited<ReturnType<typeof createRushee>>;
  let active: Awaited<ReturnType<typeof createMember>>;
  const newPath = () => `${cycleId}/${rushee.rushee.id}/registration-${randomUUID().slice(0, 8)}.jpg`;

  beforeAll(async () => {
    cycleId = (await openActiveCycle()).id;
    rushee = await createRushee();
    active = await createMember("active", "approved");
  });

  it("an upload is stored at 1000px with a 256px copy, and the list gets the copy", async () => {
    const noise = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 40 } } })
      .withExif({ IFD3: { GPSLatitude: "34/1 4/1 0/1", GPSLatitudeRef: "N" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(noise).metadata()).exif).toBeDefined();
    const path = newPath();
    expect(await savePhoto(path, new File([new Uint8Array(noise)], "x.jpg", { type: "image/jpeg" }))).toBeNull();

    const get = async (url: string) => Buffer.from(await (await fetch(url)).arrayBuffer());
    const client = active.client as unknown as Server;
    const full = await get((await signPhotos(client, [path])).get(path)!);
    const small = await get((await signSmallPhotos(client, [path])).get(path)!);
    const fullInfo = await sharp(full).metadata();
    expect([fullInfo.width, fullInfo.height]).toEqual([1000, 667]);
    expect(fullInfo.exif, "location data is removed").toBeUndefined();
    const smallInfo = await sharp(small).metadata();
    expect([smallInfo.width, smallInfo.height]).toEqual([256, 256]);
    expect(small.length).toBeLessThan(full.length / 4);
  });

  it("photos from before small copies existed still show", async () => {
    const path = newPath();
    await serviceClient().storage.from("photos").upload(path, TINY_JPEG, { contentType: "image/jpeg" });
    const url = (await signSmallPhotos(active.client as unknown as Server, [path])).get(path)!;
    expect(url).not.toContain(smallPath(path));
    expect((await fetch(url)).status).toBe(200);
  });

  it("demo selfies can be made from color and black and white portraits", async () => {
    const color = sharp({ create: { width: 128, height: 128, channels: 3, background: "#a86" } });
    for (const portrait of [await color.clone().jpeg().toBuffer(), await color.clone().greyscale().jpeg().toBuffer()]) {
      for (const round of [1, 2, 3]) {
        const info = await sharp((await fakeSelfie(portrait, round)).full).metadata();
        expect([info.width, info.height, info.channels]).toEqual([720, 720, 3]);
      }
    }
  });

  it("the small copy follows the same role check, and something that is not a photo is refused", async () => {
    const other = await createRushee();
    const path = newPath();
    await savePhoto(path, new File([new Uint8Array(await sharp({ create: { width: 300, height: 300, channels: 3, background: "red" } }).jpeg().toBuffer())], "x.jpg", { type: "image/jpeg" }));
    expect((await signSmallPhotos(other.client as unknown as Server, [path])).size).toBe(0);
    expect((await active.client.storage.from("photos").createSignedUrl(smallPath(path), 60)).data?.signedUrl).toBeFalsy();
    expect(await savePhoto(newPath(), new File(["<html>"], "x.jpg", { type: "image/jpeg" }))).toMatch(/JPG, PNG or WebP/);
  });
});
