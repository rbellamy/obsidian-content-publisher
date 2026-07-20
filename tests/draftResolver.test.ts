import { describe, expect, it, vi } from "vitest";
import {
  normalizeDraftId,
  resolveExistingDraft,
} from "../src/substack/draftResolver";
import type { SubstackDraftResponse } from "../src/substack/types";

function createLookupAPI() {
  return {
    getDraft: vi.fn<
      (publication: string, draftId: string) => Promise<{ status: number }>
    >(),
    listDrafts: vi.fn<
      (publication: string) => Promise<SubstackDraftResponse[]>
    >(),
  };
}

describe("normalizeDraftId", () => {
  it.each([
    [123, "123"],
    ["456", "456"],
    [" 789 ", "789"],
  ])("normalizes %j to a canonical string", (value, expected) => {
    expect(normalizeDraftId(value)).toBe(expected);
  });

  it.each([undefined, null, "", "   ", 0, -1, 1.5, Number.NaN])(
    "rejects invalid ID %j",
    (value) => {
      expect(normalizeDraftId(value)).toBeNull();
    },
  );
});

describe("resolveExistingDraft", () => {
  it("uses a verified frontmatter ID without listing drafts", async () => {
    const api = createLookupAPI();
    api.getDraft.mockResolvedValue({ status: 200 });

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
        storedDraftId: "123",
      }),
    ).resolves.toEqual({ id: "123", source: "frontmatter" });
    expect(api.listDrafts).not.toHaveBeenCalled();
  });

  it("falls back from a missing stored ID to an exact draft title", async () => {
    const api = createLookupAPI();
    api.getDraft.mockResolvedValue({ status: 404 });
    api.listDrafts.mockResolvedValue([
      { id: "456", draft_title: "Title", is_published: false },
    ]);

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
        storedDraftId: "123",
      }),
    ).resolves.toEqual({ id: "456", source: "title" });
  });

  it("fails closed when a stored ID cannot be verified", async () => {
    const api = createLookupAPI();
    api.getDraft.mockResolvedValue({ status: 401 });

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
        storedDraftId: "123",
      }),
    ).rejects.toThrow("Could not verify Substack draft 123 (HTTP 401)");
    expect(api.listDrafts).not.toHaveBeenCalled();
  });

  it("returns null only after a successful lookup finds no draft", async () => {
    const api = createLookupAPI();
    api.listDrafts.mockResolvedValue([]);

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
      }),
    ).resolves.toBeNull();
  });

  it("does not treat a published post as an editable draft", async () => {
    const api = createLookupAPI();
    api.listDrafts.mockResolvedValue([
      { id: "123", draft_title: "Title", is_published: true },
    ]);

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
      }),
    ).resolves.toBeNull();
  });

  it("rejects ambiguous exact-title matches", async () => {
    const api = createLookupAPI();
    api.listDrafts.mockResolvedValue([
      { id: "123", draft_title: "Title", is_published: false },
      { id: "456", draft_title: "Title", is_published: false },
    ]);

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
      }),
    ).rejects.toThrow("Multiple Substack drafts have the title \"Title\"");
  });

  it("propagates draft-list failures instead of permitting creation", async () => {
    const api = createLookupAPI();
    api.listDrafts.mockRejectedValue(new Error("HTTP 500"));

    await expect(
      resolveExistingDraft(api, {
        publication: "mypub",
        title: "Title",
      }),
    ).rejects.toThrow("HTTP 500");
  });
});
