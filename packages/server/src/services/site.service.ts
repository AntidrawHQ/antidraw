import { SiteUploadError, type CommitResult } from "@antidraw/site-upload/server";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { err, ok, type Result } from "neverthrow";
import type { Db } from "../db";
import { publish, site } from "../db/schema";
import { apiError, type ApiError } from "../lib/errors";
import { slugCandidates } from "../lib/slug";

// url is the site's share page, the address to give out; its files are
// served from <slug>.antidraw.app, which the share page reads.
export type CreatedSite = { id: string; slug: string; url: string };

export const shareUrl = (pattern: string, slug: string) => pattern.replace("*", slug);

// A site with a version live. url is its share page, as CreatedSite's;
// filesUrl is where its files are served (canvas.json, each component's
// /preview), for a canvas that shows them itself. version counts the
// publishes that have gone live, and publishedAt is when the live one did.
// forkable: the live version's source was kept (see source.service.ts), which
// versions published by older apps didn't have.
export type PublishedSite = CreatedSite & {
  title: string;
  filesUrl: string;
  version: number;
  publishedAt: number;
  forkable: boolean;
};

// A site and its live version, as they're read; `published` makes a
// PublishedSite of the row.
const liveSite = {
  id: site.id,
  slug: site.slug,
  title: site.title,
  version: site.seq,
  committedAt: publish.committedAt,
  startedAt: publish.createdAt,
  repo: site.sourceRepo,
  commit: publish.sourceCommit,
};

type UrlPatterns = { share: string; files: string };

const published =
  (patterns: UrlPatterns) =>
  ({
    committedAt,
    startedAt,
    repo,
    commit,
    ...row
  }: {
    id: string;
    slug: string;
    title: string;
    version: number;
    committedAt: Date | null;
    startedAt: Date;
    repo: string | null;
    commit: string | null;
  }): PublishedSite => ({
    ...row,
    url: shareUrl(patterns.share, row.slug),
    filesUrl: patterns.files.replace("*", row.slug),
    publishedAt: (committedAt ?? startedAt).getTime(),
    forkable: repo !== null && commit !== null,
  });

/** The user's sites that have a version live, the latest published first. */
export const listPublishedSites = async (db: Db, ownerId: string, patterns: UrlPatterns): Promise<PublishedSite[]> => {
  const rows = await db
    .select(liveSite)
    .from(site)
    // Leaves out a site made but never published: it has nothing to show.
    .innerJoin(publish, eq(publish.id, site.livePublishId))
    .where(eq(site.ownerId, ownerId))
    .orderBy(desc(publish.committedAt), site.slug);
  return rows.map(published(patterns));
};

/**
 * The site with this slug, whoever's it is, if it has a version live: what
 * its share page shows. Null for a slug that names none, or one never
 * published.
 */
export const findPublishedSite = async (db: Db, slug: string, patterns: UrlPatterns): Promise<PublishedSite | null> => {
  const [row] = await db
    .select(liveSite)
    .from(site)
    .innerJoin(publish, eq(publish.id, site.livePublishId))
    .where(eq(site.slug, slug));
  return row ? published(patterns)(row) : null;
};

export const createSite = async (
  db: Db,
  ownerId: string,
  title: string,
  urlPattern: string,
): Promise<Result<CreatedSite, ApiError>> => {
  // Never reused, and the key for the site's files in R2 (see models/site.model.ts).
  const id = crypto.randomUUID();
  for (const slug of slugCandidates(title)) {
    const [row] = await db
      .insert(site)
      .values({ id, ownerId, slug, title })
      .onConflictDoNothing({ target: site.slug })
      .returning({ id: site.id });
    if (row) return ok({ id, slug, url: shareUrl(urlPattern, slug) });
  }
  // Only after several random suffixes all collided.
  return err(apiError(503, "SLUG_UNAVAILABLE", "Couldn't find a free name for the site; try again"));
};

export const ownsSite = async (db: Db, siteId: string, ownerId: string): Promise<boolean> => {
  const [row] = await db
    .select({ id: site.id })
    .from(site)
    .where(and(eq(site.id, siteId), eq(site.ownerId, ownerId)));
  return row !== undefined;
};

/**
 * Starts a publish on top of the site's current version (its seq now), built
 * from sourceCommit in the site's repo.
 */
export const startPublish = async (db: Db, siteId: string, sourceCommit: string): Promise<string> => {
  const publishId = crypto.randomUUID();
  // base_seq is read in the same statement, so it's the seq at this instant.
  await db.insert(publish).values({
    id: publishId,
    siteId,
    baseSeq: sql`(select ${site.seq} from ${site} where ${site.id} = ${siteId})`,
    sourceCommit,
  });
  return publishId;
};

/**
 * Makes a publish live, once @antidraw/site-upload has checked its files are
 * all stored: only if nothing went live since it started. Throws the
 * library's errors, which handleUpload answers with.
 */
export const commitPublish = async (
  db: Db,
  siteId: string,
  publishId: string,
  now: number,
): Promise<CommitResult> => {
  const baseSeq = sql`(select ${publish.baseSeq} from ${publish} where ${publish.id} = ${publishId} and ${publish.siteId} = ${siteId})`;
  // One transaction: the switch, and the publish's record if it went live.
  const [[switched]] = await db.batch([
    db
      .update(site)
      // SQLite reads every right-hand side from the row as it was, so
      // previous becomes the publish that was live until now.
      .set({ previousPublishId: sql`${site.livePublishId}`, livePublishId: publishId, seq: sql`${site.seq} + 1` })
      .where(and(eq(site.id, siteId), eq(site.seq, baseSeq)))
      .returning({ previous: site.previousPublishId }),
    db
      .update(publish)
      .set({ committedAt: new Date(now) })
      .where(
        and(
          eq(publish.id, publishId),
          isNull(publish.committedAt),
          sql`exists (select 1 from ${site} where ${site.id} = ${siteId} and ${site.livePublishId} = ${publishId})`,
        ),
      ),
  ]);
  if (switched) return { publishId, previous: switched.previous, alreadyCommitted: false };

  // A retry of a commit that went through (its answer was lost), or too late.
  const [row] = await db
    .select({ live: site.livePublishId, previous: site.previousPublishId })
    .from(site)
    .where(eq(site.id, siteId));
  if (row?.live === publishId) return { publishId, previous: row.previous, alreadyCommitted: true };
  const [started] = await db
    .select({ id: publish.id })
    .from(publish)
    .where(and(eq(publish.id, publishId), eq(publish.siteId, siteId)));
  if (!started) throw new SiteUploadError("NOT_FOUND", `No publish ${publishId} was started for this site`);
  throw new SiteUploadError("SUPERSEDED", `Publish ${row?.live} went live after ${publishId} started`, {
    live: row?.live ?? null,
  });
};
