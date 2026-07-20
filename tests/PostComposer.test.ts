import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

vi.mock("obsidian", () => {
  class Modal {
    app: unknown;

    constructor(app: unknown) {
      this.app = app;
    }

    close(): void {
      // Replaced by a spy in the test.
    }
  }

  return {
    Modal,
    Notice: class {},
    Setting: class {},
    TFile: class {},
    requestUrl: vi.fn(),
  };
});

import { SubstackPostComposer } from "../src/substack/PostComposer";
import type { PostComposerDefaults } from "../src/substack/PostComposer";
import type { SubstackAPI } from "../src/substack/api";
import type { ILogger } from "../src/utils/logger";

interface TestableComposer {
  title: string;
  activeFile: object | null;
  getMarkdownContent: () => Promise<string | null>;
  saveDraft: () => Promise<void>;
  close: () => void;
}

const defaults: PostComposerDefaults = {
  defaultPublication: "mypub",
  defaultSectionId: null,
  defaultAudience: "everyone",
  defaultTags: [],
  paidSubscribersEnabled: false,
  defaultAddWordPressLink: false,
};

function createLogger(): ILogger {
  return {
    setDevMode: vi.fn(),
    setApp: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    time: vi.fn(),
    timeEnd: vi.fn(),
    group: vi.fn(),
    groupEnd: vi.fn(),
    table: vi.fn(),
    logPluginLoad: vi.fn(),
    logPluginUnload: vi.fn(),
    logCommandExecution: vi.fn(),
    logSettingsChange: vi.fn(),
    setLogLevel: vi.fn(),
  };
}

describe("SubstackPostComposer draft identity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retries ID persistence and updates the same draft after a title change", async () => {
    const noteFrontmatter: Record<string, unknown> = {};
    const processFrontMatter = vi
      .fn()
      .mockRejectedValueOnce(new Error("disk unavailable"))
      .mockImplementationOnce(
        async (
          _file: object,
          update: (frontmatter: Record<string, unknown>) => void,
        ) => {
          update(noteFrontmatter);
        },
      );
    const app = {
      vault: {},
      metadataCache: {},
      fileManager: { processFrontMatter },
    };
    const api = {
      listDrafts: vi.fn().mockResolvedValue([]),
      createDraft: vi.fn().mockResolvedValue({ status: 201, json: { id: 987 } }),
      getDraft: vi.fn().mockResolvedValue({ status: 200 }),
      updateDraft: vi.fn().mockResolvedValue({ status: 200 }),
      updateDraftSection: vi.fn(),
    };
    const composer = new SubstackPostComposer(
      app as unknown as App,
      api as unknown as SubstackAPI,
      ["mypub"],
      createLogger(),
      defaults,
    ) as unknown as TestableComposer;
    composer.title = "Original title";
    composer.activeFile = {};
    composer.getMarkdownContent = vi.fn().mockResolvedValue("Body");
    composer.close = vi.fn();

    await composer.saveDraft();

    expect(composer.close).not.toHaveBeenCalled();
    expect(noteFrontmatter.substack_draft_id).toBeUndefined();

    composer.title = "Renamed title";
    await composer.saveDraft();

    expect(api.createDraft).toHaveBeenCalledOnce();
    expect(api.listDrafts).toHaveBeenCalledOnce();
    expect(api.getDraft).toHaveBeenCalledWith("mypub", "987");
    expect(api.updateDraft).toHaveBeenCalledOnce();
    expect(noteFrontmatter.substack_draft_id).toBe("987");
    expect(composer.close).toHaveBeenCalledOnce();
  });
});
