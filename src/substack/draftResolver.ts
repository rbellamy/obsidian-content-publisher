import type { SubstackDraftResponse } from "./types";

interface DraftLookupAPI {
  getDraft(
    publication: string,
    draftId: string
  ): Promise<{ status: number }>;
  listDrafts(publication: string): Promise<SubstackDraftResponse[]>;
}

export interface DraftResolution {
  id: string;
  source: "frontmatter" | "title";
}

interface ResolveDraftOptions {
  publication: string;
  title: string;
  storedDraftId?: string | undefined;
}

export function normalizeDraftId(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }

  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }

  return null;
}

export async function resolveExistingDraft(
  api: DraftLookupAPI,
  options: ResolveDraftOptions
): Promise<DraftResolution | null> {
  const storedDraftId = normalizeDraftId(options.storedDraftId);

  if (storedDraftId) {
    const response = await api.getDraft(options.publication, storedDraftId);
    if (response.status === 200) {
      return { id: storedDraftId, source: "frontmatter" };
    }
    if (response.status !== 404) {
      throw new Error(
        `Could not verify Substack draft ${storedDraftId} (HTTP ${response.status})`
      );
    }
  }

  const drafts = await api.listDrafts(options.publication);
  const matches = drafts.filter(
    (draft) =>
      draft.is_published !== true && draft.draft_title === options.title
  );

  if (matches.length > 1) {
    throw new Error(
      `Multiple Substack drafts have the title "${options.title}". Delete the duplicate before saving again.`
    );
  }

  const matchingDraft = matches[0];
  if (!matchingDraft) {
    return null;
  }

  const id = normalizeDraftId(matchingDraft.id);
  if (!id) {
    throw new Error("Substack returned a draft with an invalid ID");
  }

  return { id, source: "title" };
}
