import { describe, it, expect } from "vitest";
import { MarkdownConverter } from "../src/substack/converter";

describe("MarkdownConverter", () => {
  const converter = new MarkdownConverter();

  describe("convert", () => {
    it("should return empty content for empty markdown", () => {
      const result = converter.convert("");
      expect(result).toEqual({ type: "doc", content: [] });
    });

    it("should return empty content for whitespace-only markdown", () => {
      const result = converter.convert("   \n\n   ");
      expect(result).toEqual({ type: "doc", content: [] });
    });
  });

  describe("paragraphs", () => {
    it("should convert simple paragraph", () => {
      const result = converter.convert("Hello world");
      expect(result.content).toHaveLength(1);
      expect(result.content[0]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Hello world" }],
      });
    });

    it("should handle multiple paragraphs", () => {
      const result = converter.convert("First paragraph\n\nSecond paragraph");
      expect(result.content).toHaveLength(2);
      expect(result.content[0]).toMatchObject({ type: "paragraph" });
      expect(result.content[1]).toMatchObject({ type: "paragraph" });
    });

    it("should preserve line breaks within paragraphs with hardBreak", () => {
      const result = converter.convert("Line one\nLine two");
      expect(result.content).toHaveLength(1);
      const paragraph = result.content[0];
      expect(paragraph).toMatchObject({ type: "paragraph" });
      if (paragraph && "content" in paragraph) {
        expect(paragraph.content).toContainEqual({ type: "hardBreak" });
      }
    });
  });

  describe("headers", () => {
    it("should convert h1 header", () => {
      const result = converter.convert("# Title");
      expect(result.content[0]).toMatchObject({
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Title" }],
      });
    });

    it("should convert h2-h6 headers", () => {
      for (let level = 2; level <= 6; level++) {
        const markdown = `${"#".repeat(level)} Header ${level}`;
        const result = converter.convert(markdown);
        expect(result.content[0]).toMatchObject({
          type: "heading",
          attrs: { level },
          content: [{ type: "text", text: `Header ${level}` }],
        });
      }
    });

    it("should require space after hash marks", () => {
      // Without space, the line is not recognized as a header
      // and is skipped (starts with # but doesn't match header pattern)
      const result = converter.convert("#NoSpace");
      expect(result.content).toHaveLength(0);
    });
  });

  describe("inline formatting", () => {
    it("should convert bold text", () => {
      const result = converter.convert("This is **bold** text");
      const paragraph = result.content[0];
      if (paragraph && "content" in paragraph) {
        const boldElement = paragraph.content.find(
          (el: { type: string; marks?: Array<{ type: string }> }) =>
            el.marks?.some((m: { type: string }) => m.type === "strong"),
        );
        expect(boldElement).toMatchObject({
          type: "text",
          text: "bold",
          marks: [{ type: "strong" }],
        });
      }
    });

    it("should convert italic text", () => {
      const result = converter.convert("This is *italic* text");
      const paragraph = result.content[0];
      if (paragraph && "content" in paragraph) {
        const italicElement = paragraph.content.find(
          (el: { type: string; marks?: Array<{ type: string }> }) =>
            el.marks?.some((m: { type: string }) => m.type === "em"),
        );
        expect(italicElement).toMatchObject({
          type: "text",
          text: "italic",
          marks: [{ type: "em" }],
        });
      }
    });

    it("should convert bold italic text", () => {
      const result = converter.convert("This is ***bold italic*** text");
      const paragraph = result.content[0];
      if (paragraph && "content" in paragraph) {
        const element = paragraph.content.find(
          (el: { type: string; marks?: Array<{ type: string }> }) =>
            el.marks?.length === 2,
        );
        expect(element).toMatchObject({
          type: "text",
          text: "bold italic",
          marks: expect.arrayContaining([{ type: "strong" }, { type: "em" }]),
        });
      }
    });

    it("should convert inline code", () => {
      const result = converter.convert("Use `code` here");
      const paragraph = result.content[0];
      if (paragraph && "content" in paragraph) {
        const codeElement = paragraph.content.find(
          (el: { type: string; marks?: Array<{ type: string }> }) =>
            el.marks?.some((m: { type: string }) => m.type === "code"),
        );
        expect(codeElement).toMatchObject({
          type: "text",
          text: "code",
          marks: [{ type: "code" }],
        });
      }
    });

    it("should convert links", () => {
      const result = converter.convert("Click [here](https://example.com)");
      const paragraph = result.content[0];
      if (paragraph && "content" in paragraph) {
        const linkElement = paragraph.content.find(
          (el: { type: string; marks?: Array<{ type: string }> }) =>
            el.marks?.some((m: { type: string }) => m.type === "link"),
        );
        expect(linkElement).toMatchObject({
          type: "text",
          text: "here",
          marks: [{ type: "link", attrs: { href: "https://example.com" } }],
        });
      }
    });

    it("should handle escaped asterisks", () => {
      const result = converter.convert("Use \\* for asterisk");
      const paragraph = result.content[0];
      if (paragraph && "content" in paragraph) {
        const textContent = paragraph.content
          .filter((el: { type: string }) => el.type === "text")
          .map((el: { type: string; text?: string }) => el.text)
          .join("");
        expect(textContent).toContain("*");
      }
    });
  });

  describe("footnotes", () => {
    it("should convert a reference and definition to native Substack nodes", () => {
      const result = converter.convert(
        "A claim[^42] follows.\n\n[^42]: Supporting detail.",
      );

      expect(result).toEqual({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "A claim" },
              { type: "footnoteAnchor", attrs: { number: 1 } },
              { type: "text", text: " follows." },
            ],
          },
          {
            type: "footnote",
            attrs: { number: 1 },
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Supporting detail." }],
              },
            ],
          },
        ],
      });
    });

    it("should number named footnotes by reference order and append them last", () => {
      const markdown = `First[^book] then[^study].

[^study]: Study definition.
[^book]: Book definition.

After the definitions.`;
      const result = converter.convert(markdown);

      expect(result.content.map((block) => block.type)).toEqual([
        "paragraph",
        "paragraph",
        "footnote",
        "footnote",
      ]);
      expect(result.content[0]).toMatchObject({
        content: [
          { type: "text", text: "First" },
          { type: "footnoteAnchor", attrs: { number: 1 } },
          { type: "text", text: " then" },
          { type: "footnoteAnchor", attrs: { number: 2 } },
          { type: "text", text: "." },
        ],
      });
      expect(result.content[2]).toMatchObject({
        type: "footnote",
        attrs: { number: 1 },
        content: [{ content: [{ text: "Book definition." }] }],
      });
      expect(result.content[3]).toMatchObject({
        type: "footnote",
        attrs: { number: 2 },
        content: [{ content: [{ text: "Study definition." }] }],
      });
    });

    it("should create a unique anchor and block for repeated references", () => {
      const result = converter.convert(
        "One[^note] two[^note].\n\n[^note]: Repeated detail.",
      );
      const paragraph = result.content[0];

      expect(paragraph).toMatchObject({ type: "paragraph" });
      if (paragraph?.type === "paragraph") {
        expect(
          paragraph.content.filter((node) => node.type === "footnoteAnchor"),
        ).toEqual([
          { type: "footnoteAnchor", attrs: { number: 1 } },
          { type: "footnoteAnchor", attrs: { number: 2 } },
        ]);
      }
      expect(result.content.slice(1)).toEqual([
        {
          type: "footnote",
          attrs: { number: 1 },
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Repeated detail." }],
            },
          ],
        },
        {
          type: "footnote",
          attrs: { number: 2 },
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Repeated detail." }],
            },
          ],
        },
      ]);
    });

    it("should convert Obsidian inline footnotes", () => {
      const result = converter.convert("A thought^[An inline **note**.]");

      expect(result.content[0]).toMatchObject({
        type: "paragraph",
        content: [
          { type: "text", text: "A thought" },
          { type: "footnoteAnchor", attrs: { number: 1 } },
        ],
      });
      expect(result.content[1]).toMatchObject({
        type: "footnote",
        attrs: { number: 1 },
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "An inline " },
              { type: "text", text: "note", marks: [{ type: "strong" }] },
              { type: "text", text: "." },
            ],
          },
        ],
      });
    });

    it("should preserve links inside Obsidian inline footnotes", () => {
      const result = converter.convert(
        "Claim^[See [source](https://example.com).] tail.",
      );

      expect(result.content[0]).toMatchObject({
        type: "paragraph",
        content: [
          { type: "text", text: "Claim" },
          { type: "footnoteAnchor", attrs: { number: 1 } },
          { type: "text", text: " tail." },
        ],
      });
      expect(result.content[1]).toMatchObject({
        type: "footnote",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "See " },
              {
                type: "text",
                text: "source",
                marks: [
                  {
                    type: "link",
                    attrs: { href: "https://example.com" },
                  },
                ],
              },
              { type: "text", text: "." },
            ],
          },
        ],
      });
    });

    it("should convert references nested inside emphasis", () => {
      const result = converter.convert(
        "**Bold claim[^note]** and *italic claim[^note]*.\n\n[^note]: Detail.",
      );
      const paragraph = result.content[0];

      if (paragraph?.type === "paragraph") {
        expect(paragraph.content).toEqual([
          {
            type: "text",
            text: "Bold claim",
            marks: [{ type: "strong" }],
          },
          { type: "footnoteAnchor", attrs: { number: 1 } },
          { type: "text", text: " and " },
          {
            type: "text",
            text: "italic claim",
            marks: [{ type: "em" }],
          },
          { type: "footnoteAnchor", attrs: { number: 2 } },
          { type: "text", text: "." },
        ]);
      }
      expect(result.content.slice(1).map((block) => block.type)).toEqual([
        "footnote",
        "footnote",
      ]);
    });

    it("should preserve multiline and multiparagraph definitions", () => {
      const markdown = `Claim[^detail].

[^detail]: First line
  continued line.

  Second paragraph.`;
      const result = converter.convert(markdown);
      const footnote = result.content[1];

      expect(footnote).toMatchObject({
        type: "footnote",
        attrs: { number: 1 },
      });
      if (footnote?.type === "footnote") {
        expect(footnote.content).toEqual([
          {
            type: "paragraph",
            content: [
              { type: "text", text: "First line" },
              { type: "hardBreak" },
              { type: "text", text: "continued line." },
            ],
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Second paragraph." }],
          },
        ]);
      }
    });

    it("should preserve inline formatting inside definitions", () => {
      const result = converter.convert(
        "Claim[^source].\n\n[^source]: **Bold**, *italic*, `code`, and [link](https://example.com).",
      );
      const footnote = result.content[1];

      if (footnote?.type === "footnote") {
        const paragraph = footnote.content[0];
        if (paragraph?.type === "paragraph") {
          expect(paragraph.content).toEqual(
            expect.arrayContaining([
              { type: "text", text: "Bold", marks: [{ type: "strong" }] },
              { type: "text", text: "italic", marks: [{ type: "em" }] },
              { type: "text", text: "code", marks: [{ type: "code" }] },
              {
                type: "text",
                text: "link",
                marks: [
                  {
                    type: "link",
                    attrs: { href: "https://example.com" },
                  },
                ],
              },
            ]),
          );
        }
      }
    });

    it("should leave unresolved references literal and drop unused definitions", () => {
      const result = converter.convert(
        "Dangling[^missing].\n\n[^unused]: Hidden detail.",
      );

      expect(result).toEqual({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Dangling[^missing]." }],
          },
        ],
      });
    });

    it("should ignore footnote syntax inside fenced and inline code", () => {
      const fenced = converter.convert("```\n[^1]: not a note\ncode [^1]\n```");
      const inline = converter.convert(
        "`code [^1]`\n\n[^1]: Unreferenced note.",
      );

      expect(fenced.content).toEqual([
        {
          type: "codeBlock",
          content: [{ type: "text", text: "[^1]: not a note\ncode [^1]" }],
        },
      ]);
      expect(inline.content).toEqual([
        {
          type: "paragraph",
          content: [
            { type: "text", text: "code [^1]", marks: [{ type: "code" }] },
          ],
        },
      ]);
    });

    it("should not extract definitions from tilde-fenced code", () => {
      const result = converter.convert(`~~~
[^hidden]: should stay code
inside [^hidden]
~~~

Outside [^hidden].`);
      const serialized = JSON.stringify(result);

      expect(serialized).not.toContain("footnoteAnchor");
      expect(result.content.some((block) => block.type === "footnote")).toBe(
        false,
      );
      expect(serialized).toContain("[^hidden]: should stay code");
      expect(serialized).toContain("Outside [^hidden].");
    });

    it("should convert references inside blockquotes", () => {
      const result = converter.convert(
        "> Quoted claim[^note]\n\n[^note]: Quoted detail.",
      );

      expect(result.content[0]).toMatchObject({
        type: "blockquote",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Quoted claim" },
              { type: "footnoteAnchor", attrs: { number: 1 } },
            ],
          },
        ],
      });
      expect(result.content[1]).toMatchObject({
        type: "footnote",
        attrs: { number: 1 },
      });
    });

    it("should preserve escaped reference and inline markers", () => {
      const result = converter.convert(
        "Escaped \\[^1] and \\^[inline].\n\n[^1]: Hidden detail.",
      );

      expect(result.content).toEqual([
        {
          type: "paragraph",
          content: [{ type: "text", text: "Escaped [^1] and ^[inline]." }],
        },
      ]);
    });

    it("should reset footnote numbering for every conversion", () => {
      const markdown = "Claim[^note].\n\n[^note]: Detail.";

      expect(converter.convert(markdown).content[0]).toMatchObject({
        content: expect.arrayContaining([
          { type: "footnoteAnchor", attrs: { number: 1 } },
        ]),
      });
      expect(converter.convert(markdown).content[0]).toMatchObject({
        content: expect.arrayContaining([
          { type: "footnoteAnchor", attrs: { number: 1 } },
        ]),
      });
    });

    it("should convert references in nested list items", () => {
      const result = converter.convert(
        "- Parent\n  - Item[^note]\n\n[^note]: List detail.",
      );

      expect(result.content[0]).toMatchObject({
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "Parent" }],
              },
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    content: [
                      {
                        type: "paragraph",
                        content: [
                          { type: "text", text: "Item" },
                          { type: "footnoteAnchor", attrs: { number: 1 } },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect(result.content[1]).toMatchObject({
        type: "footnote",
        attrs: { number: 1 },
      });
    });
  });

  describe("code blocks", () => {
    it("should convert code block without language", () => {
      const result = converter.convert("```\nconst x = 1;\n```");
      expect(result.content[0]).toMatchObject({
        type: "codeBlock",
        content: [{ type: "text", text: "const x = 1;" }],
      });
    });

    it("should convert code block with language", () => {
      const result = converter.convert("```javascript\nconst x = 1;\n```");
      expect(result.content[0]).toMatchObject({
        type: "codeBlock",
        attrs: { language: "javascript" },
        content: [{ type: "text", text: "const x = 1;" }],
      });
    });

    it("should preserve multiline code", () => {
      const result = converter.convert("```\nline 1\nline 2\nline 3\n```");
      const codeBlock = result.content[0];
      if (codeBlock && "content" in codeBlock) {
        expect(codeBlock.content[0]).toMatchObject({
          type: "text",
          text: "line 1\nline 2\nline 3",
        });
      }
    });
  });

  describe("lists", () => {
    it("should convert unordered list with asterisk", () => {
      const result = converter.convert("* Item 1\n* Item 2");
      expect(result.content[0]).toMatchObject({
        type: "bulletList",
      });
      const list = result.content[0];
      if (list && "content" in list) {
        expect(list.content).toHaveLength(2);
      }
    });

    it("should convert unordered list with dash", () => {
      const result = converter.convert("- Item 1\n- Item 2");
      expect(result.content[0]).toMatchObject({
        type: "bulletList",
      });
    });

    it("should convert ordered list", () => {
      const result = converter.convert("1. First\n2. Second\n3. Third");
      expect(result.content[0]).toMatchObject({
        type: "orderedList",
      });
      const list = result.content[0];
      if (list && "content" in list) {
        expect(list.content).toHaveLength(3);
      }
    });

    it("should preserve a non-default ordered list start", () => {
      const result = converter.convert("42. Answer\n43. Next");

      expect(result.content).toMatchObject([
        {
          type: "orderedList",
          attrs: { start: 42 },
          content: [{ type: "listItem" }, { type: "listItem" }],
        },
      ]);
    });

    it("should omit the default ordered list start", () => {
      const result = converter.convert("1. First\n9. Second");
      const list = result.content[0];

      expect(list?.type).toBe("orderedList");
      expect(list).not.toHaveProperty("attrs");
    });

    it("should normalize zero and zero-padded ordered list starts", () => {
      const zeroBased = converter.convert("0. Zero\n1. One");
      const zeroPadded = converter.convert("003. Three\n004. Four");

      expect(zeroBased.content[0]).toMatchObject({
        type: "orderedList",
        attrs: { start: 0 },
      });
      expect(zeroPadded.content[0]).toMatchObject({
        type: "orderedList",
        attrs: { start: 3 },
      });
    });

    it("should reject ordered list markers longer than nine digits", () => {
      const result = converter.convert("1234567890. Not a list item");

      expect(result.content).toMatchObject([
        {
          type: "paragraph",
          content: [{ type: "text", text: "1234567890. Not a list item" }],
        },
      ]);
    });

    it("should preserve a nested ordered list start", () => {
      const result = converter.convert(
        "- Parent\n  7. Seventh\n  8. Eighth\n- Sibling",
      );

      expect(result.content).toMatchObject([
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph" },
                {
                  type: "orderedList",
                  attrs: { start: 7 },
                  content: [{ type: "listItem" }, { type: "listItem" }],
                },
              ],
            },
            { type: "listItem" },
          ],
        },
      ]);
    });

    it("should support parenthesized ordered list markers", () => {
      const result = converter.convert(
        "3) Third\n4) Fourth\n   8) Nested eighth\n5) Fifth",
      );

      expect(result.content).toMatchObject([
        {
          type: "orderedList",
          attrs: { start: 3 },
          content: [
            { type: "listItem" },
            {
              type: "listItem",
              content: [
                { type: "paragraph" },
                {
                  type: "orderedList",
                  attrs: { start: 8 },
                  content: [{ type: "listItem" }],
                },
              ],
            },
            { type: "listItem" },
          ],
        },
      ]);
    });

    it("should recognize a parenthesized list after paragraph text", () => {
      const result = converter.convert("Introduction\n1) First\n2) Second");

      expect(result.content.map((block) => block.type)).toEqual([
        "paragraph",
        "orderedList",
      ]);
    });

    it("should separate ordered lists when their delimiters change", () => {
      const result = converter.convert("1. Dot\n2) Parenthesized");

      expect(result.content).toMatchObject([
        { type: "orderedList", content: [{ type: "listItem" }] },
        {
          type: "orderedList",
          attrs: { start: 2 },
          content: [{ type: "listItem" }],
        },
      ]);
    });

    it("should keep blank-separated continuation paragraphs in the list item", () => {
      const result = converter.convert(
        "1. Root\n\n   continued paragraph\n   on another line\n2. Next",
      );

      expect(result.content).toMatchObject([
        {
          type: "orderedList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Root" }],
                },
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "continued paragraph on another line",
                    },
                  ],
                },
              ],
            },
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Next" }],
                },
              ],
            },
          ],
        },
      ]);
    });

    it("should keep lazy continuation text in the current paragraph", () => {
      const result = converter.convert(
        "1. First line\nlazy continuation\n2. Next",
      );

      expect(result.content).toMatchObject([
        {
          type: "orderedList",
          content: [
            {
              content: [
                {
                  type: "paragraph",
                  content: [
                    {
                      type: "text",
                      text: "First line lazy continuation",
                    },
                  ],
                },
              ],
            },
            { type: "listItem" },
          ],
        },
      ]);
    });

    it("should keep a hashtag-only line as lazy continuation text", () => {
      const result = converter.convert("1. Topic\n#tag\n2. Next");
      const list = result.content[0];
      if (list?.type !== "orderedList") {
        throw new Error("Expected an ordered list");
      }

      expect(list.content[0]).toMatchObject({
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Topic #tag" }],
          },
        ],
      });
    });

    it("should leave unindented text after a blank outside the list", () => {
      const result = converter.convert("1. Item\n\nOutside paragraph");

      expect(result.content.map((block) => block.type)).toEqual([
        "orderedList",
        "paragraph",
      ]);
    });

    it("should not move a continuation across root list boundaries", () => {
      const result = converter.convert("- A\n100. B\n\n  continuation");

      expect(result.content.map((block) => block.type)).toEqual([
        "bulletList",
        "orderedList",
        "paragraph",
      ]);
      const bulletList = result.content[0];
      if (bulletList?.type !== "bulletList") {
        throw new Error("Expected a bullet list");
      }
      expect(bulletList.content[0]?.content).toHaveLength(1);
    });

    it("should not move a continuation to an earlier ordered sibling", () => {
      const result = converter.convert("1. A\n100. B\n\n   outside");
      const list = result.content[0];
      if (list?.type !== "orderedList") {
        throw new Error("Expected an ordered list");
      }

      expect(result.content.map((block) => block.type)).toEqual([
        "orderedList",
        "paragraph",
      ]);
      expect(list.content[0]?.content).toHaveLength(1);
      expect(list.content[1]?.content).toHaveLength(1);
    });

    it("should attach a continuation to the active multi-digit item", () => {
      const result = converter.convert(
        "1. A\n100. B\n\n     B continuation",
      );
      const list = result.content[0];
      if (list?.type !== "orderedList") {
        throw new Error("Expected an ordered list");
      }

      expect(list.content[1]?.content).toMatchObject([
        {
          type: "paragraph",
          content: [{ type: "text", text: "B" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "B continuation" }],
        },
      ]);
    });

    it("should preserve parent continuation order after a nested list", () => {
      const result = converter.convert(
        "- Parent\n  - Child\n\n  Parent continuation\n- Sibling",
      );
      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }

      expect(rootList.content[0]?.content).toMatchObject([
        {
          type: "paragraph",
          content: [{ type: "text", text: "Parent" }],
        },
        { type: "bulletList" },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Parent continuation" }],
        },
      ]);
      expect(rootList.content).toHaveLength(2);
    });

    it("should keep lazy text in a parent continuation after a nested list", () => {
      const result = converter.convert(
        "- Parent\n  - Child\n\n  Parent continuation\nUnindented continuation\n- Sibling",
      );
      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }

      expect(rootList.content[0]?.content).toMatchObject([
        { type: "paragraph" },
        {
          type: "bulletList",
          content: [
            {
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Child" }],
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Parent continuation Unindented continuation",
            },
          ],
        },
      ]);
    });

    it("should keep an unblanked lazy line in the active child paragraph", () => {
      const result = converter.convert(
        "- Parent\n  - Child\n  Lazy child continuation\n- Sibling",
      );
      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }
      const childList = rootList.content[0]?.content[1];
      if (childList?.type !== "bulletList") {
        throw new Error("Expected a child bullet list");
      }

      expect(childList.content[0]).toMatchObject({
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Child Lazy child continuation" },
            ],
          },
        ],
      });
    });

    it("should parse footnotes in blank-separated list paragraphs", () => {
      const result = converter.convert(
        "1. Root\n\n   Continued with a note[^note]\n2. Next\n\n[^note]: Detail",
      );
      const list = result.content[0];
      if (list?.type !== "orderedList") {
        throw new Error("Expected an ordered list");
      }
      const continuation = list.content[0]?.content[1];

      expect(continuation).toMatchObject({
        type: "paragraph",
        content: [
          { type: "text", text: "Continued with a note" },
          { type: "footnoteAnchor", attrs: { number: 1 } },
        ],
      });
      expect(result.content.at(-1)).toMatchObject({
        type: "footnote",
        attrs: { number: 1 },
      });
    });

    it("should number footnotes in nested list source order", () => {
      const result = converter.convert(`- Parent[^parent]
  - Child[^child]

  Parent after[^after]
- Sibling

[^parent]: Parent note
[^child]: Child note
[^after]: After note`);
      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }
      const parentItem = rootList.content[0];
      const parentParagraph = parentItem?.content[0];
      const childList = parentItem?.content[1];
      const afterParagraph = parentItem?.content[2];
      if (
        parentParagraph?.type !== "paragraph" ||
        childList?.type !== "bulletList" ||
        afterParagraph?.type !== "paragraph"
      ) {
        throw new Error("Expected parent, nested list, and continuation blocks");
      }
      const childParagraph = childList.content[0]?.content[0];
      if (childParagraph?.type !== "paragraph") {
        throw new Error("Expected a child paragraph");
      }

      expect(parentParagraph.content.at(-1)).toMatchObject({
        type: "footnoteAnchor",
        attrs: { number: 1 },
      });
      expect(childParagraph.content.at(-1)).toMatchObject({
        type: "footnoteAnchor",
        attrs: { number: 2 },
      });
      expect(afterParagraph.content.at(-1)).toMatchObject({
        type: "footnoteAnchor",
        attrs: { number: 3 },
      });
      expect(result.content.slice(-3)).toMatchObject([
        { type: "footnote", attrs: { number: 1 } },
        { type: "footnote", attrs: { number: 2 } },
        { type: "footnote", attrs: { number: 3 } },
      ]);
    });

    it("should use tab stops when a marker is followed by a tab", () => {
      const result = converter.convert("-\tParent\n    - Child\n- Sibling");

      expect(result.content).toMatchObject([
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph" },
                {
                  type: "bulletList",
                  content: [{ type: "listItem" }],
                },
              ],
            },
            { type: "listItem" },
          ],
        },
      ]);
    });

    it("should use tab stops for mixed leading indentation", () => {
      const result = converter.convert(
        "- Root\n  \t1. Child\n       - Grandchild\n- Sibling",
      );

      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }
      const childList = rootList.content[0]?.content[1];
      if (childList?.type !== "orderedList") {
        throw new Error("Expected a child ordered list");
      }

      expect(childList.content[0]).toMatchObject({
        type: "listItem",
        content: [
          { type: "paragraph" },
          {
            type: "bulletList",
            content: [{ type: "listItem" }],
          },
        ],
      });
      expect(rootList.content).toHaveLength(2);
    });

    it("should handle inline formatting in list items", () => {
      const result = converter.convert("* **Bold** item\n* *Italic* item");
      const list = result.content[0];
      if (list && "content" in list) {
        const firstItem = list.content[0];
        if (firstItem && "content" in firstItem) {
          const paragraph = firstItem.content[0];
          if (paragraph && "content" in paragraph) {
            const boldElement = paragraph.content.find(
              (el: { type: string; marks?: Array<{ type: string }> }) =>
                el.marks?.some((m: { type: string }) => m.type === "strong"),
            );
            expect(boldElement).toBeDefined();
          }
        }
      }
    });

    it("should preserve nested unordered list hierarchy", () => {
      const markdown = `- **14 · Ca**
    - **Element:** CAP
    - **Family:** Distribution
    - **Status:** Impossibility theorem
    - **Boundary or behavior:** Partition tradeoff
    - **Engineering response:** Choose where operations may fail
    - **Engineering in operation:** The minority refuses writes

- **15 · Pa**
    - **Element:** PACELC
    - **Family:** Distribution
    - **Status:** Design framework
    - **Boundary or behavior:** Latency-consistency tradeoff
    - **Engineering response:** Place replicas intentionally
    - **Engineering in operation:** Local quorum waits for two replicas`;

      const result = converter.convert(markdown);

      expect(result.content).toHaveLength(1);
      const rootList = result.content[0];
      expect(rootList?.type).toBe("bulletList");
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }

      expect(rootList.content).toHaveLength(2);
      expect(rootList.content[0]).toMatchObject({
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "14 · Ca",
                marks: [{ type: "strong" }],
              },
            ],
          },
          { type: "bulletList" },
        ],
      });
      expect(rootList.content[1]).toMatchObject({
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "15 · Pa",
                marks: [{ type: "strong" }],
              },
            ],
          },
          { type: "bulletList" },
        ],
      });

      const capDetails = rootList.content[0]?.content[1];
      const pacelcDetails = rootList.content[1]?.content[1];
      if (
        capDetails?.type !== "bulletList" ||
        pacelcDetails?.type !== "bulletList"
      ) {
        throw new Error("Expected nested detail lists");
      }
      expect(capDetails.content).toHaveLength(6);
      expect(pacelcDetails.content).toHaveLength(6);
      const detailText = (item: (typeof capDetails.content)[number]) => {
        const paragraph = item.content[0];
        if (paragraph?.type !== "paragraph") {
          throw new Error("Expected a detail paragraph");
        }
        return paragraph.content
          .map((node) => (node.type === "text" ? node.text : ""))
          .join("");
      };
      expect(capDetails.content.map(detailText)).toEqual([
        "Element: CAP",
        "Family: Distribution",
        "Status: Impossibility theorem",
        "Boundary or behavior: Partition tradeoff",
        "Engineering response: Choose where operations may fail",
        "Engineering in operation: The minority refuses writes",
      ]);
      expect(pacelcDetails.content.map(detailText)).toEqual([
        "Element: PACELC",
        "Family: Distribution",
        "Status: Design framework",
        "Boundary or behavior: Latency-consistency tradeoff",
        "Engineering response: Place replicas intentionally",
        "Engineering in operation: Local quorum waits for two replicas",
      ]);
      for (const detail of [...capDetails.content, ...pacelcDetails.content]) {
        const paragraph = detail.content[0];
        if (paragraph?.type !== "paragraph") {
          throw new Error("Expected a detail paragraph");
        }
        expect(paragraph.content[0]).toMatchObject({
          marks: [{ type: "strong" }],
        });
      }
    });

    it("should return to the correct level after three levels of nesting", () => {
      const result = converter.convert(
        "- Parent\n  - Child\n    - Grandchild\n- Sibling",
      );

      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }
      const childList = rootList.content[0]?.content[1];
      if (childList?.type !== "bulletList") {
        throw new Error("Expected a child bullet list");
      }
      const grandchildList = childList.content[0]?.content[1];
      if (grandchildList?.type !== "bulletList") {
        throw new Error("Expected a grandchild bullet list");
      }

      expect(grandchildList.content[0]).toMatchObject({
        content: [{ content: [{ text: "Grandchild" }] }],
      });
      expect(rootList.content).toHaveLength(2);
      expect(rootList.content[1]).toMatchObject({
        content: [{ content: [{ text: "Sibling" }] }],
      });
    });

    it("should preserve mixed nested list types", () => {
      const result = converter.convert(
        "- Parent\n  1. First\n  2. Second\n- Sibling",
      );

      expect(result.content).toMatchObject([
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph" },
                {
                  type: "orderedList",
                  content: [{ type: "listItem" }, { type: "listItem" }],
                },
              ],
            },
            { type: "listItem" },
          ],
        },
      ]);
    });

    it("should keep wrapped child content inside the nested list", () => {
      const result = converter.convert(
        "- Parent\n    - Child line one\n      continued child text\n    - Child two\n- Next",
      );

      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }
      const childList = rootList.content[0]?.content[1];
      if (childList?.type !== "bulletList") {
        throw new Error("Expected a child bullet list");
      }

      expect(result.content).toHaveLength(1);
      expect(rootList.content).toHaveLength(2);
      expect(childList.content).toHaveLength(2);
      expect(childList.content[0]).toMatchObject({
        content: [
          {
            content: [{ text: "Child line one continued child text" }],
          },
        ],
      });
    });

    it("should normalize equivalent child indentation", () => {
      const result = converter.convert(
        "- Parent\n    - Child one\n  - Child two\n- Sibling",
      );

      const rootList = result.content[0];
      if (rootList?.type !== "bulletList") {
        throw new Error("Expected a root bullet list");
      }
      const childLists = rootList.content[0]?.content.filter(
        (block) => block.type === "bulletList",
      );

      expect(childLists).toHaveLength(1);
      expect(childLists?.[0]?.content).toHaveLength(2);
      expect(rootList.content).toHaveLength(2);
    });

    it("should keep adjacent root lists with different marker types separate", () => {
      const result = converter.convert("- Bullet\n1. Ordered");

      expect(result.content.map((block) => block.type)).toEqual([
        "bulletList",
        "orderedList",
      ]);
    });
  });

  describe("blockquotes", () => {
    it("should convert simple blockquote", () => {
      const result = converter.convert("> This is a quote");
      expect(result.content[0]).toMatchObject({
        type: "blockquote",
      });
    });

    it("should merge multiline blockquotes", () => {
      const result = converter.convert("> Line one\n> Line two");
      expect(result.content).toHaveLength(1);
      expect(result.content[0]).toMatchObject({
        type: "blockquote",
      });
    });
  });

  describe("images", () => {
    it("should convert image", () => {
      const result = converter.convert(
        "![Alt text](https://example.com/image.png)",
      );
      expect(result.content[0]).toMatchObject({
        type: "image2",
        attrs: {
          src: "https://example.com/image.png",
          alt: "Alt text",
          fullscreen: false,
        },
      });
    });

    it("should handle image with title", () => {
      const result = converter.convert(
        '![Alt](https://example.com/img.png "Title")',
      );
      expect(result.content[0]).toMatchObject({
        type: "image2",
        attrs: {
          src: "https://example.com/img.png",
          alt: "Alt",
          title: "Title",
        },
      });
    });
  });

  describe("horizontal rules", () => {
    it("should convert horizontal rule with dashes", () => {
      const result = converter.convert("---");
      expect(result.content[0]).toMatchObject({
        type: "horizontal_rule",
      });
    });

    it("should convert horizontal rule with asterisks", () => {
      const result = converter.convert("***");
      expect(result.content[0]).toMatchObject({
        type: "horizontal_rule",
      });
    });

    it("should convert horizontal rule with underscores", () => {
      const result = converter.convert("___");
      expect(result.content[0]).toMatchObject({
        type: "horizontal_rule",
      });
    });
  });

  describe("complex documents", () => {
    it("should handle mixed content", () => {
      const markdown = `# Title

This is a paragraph with **bold** and *italic*.

## Section

- Item 1
- Item 2

> A quote

\`\`\`js
code();
\`\`\`
`;
      const result = converter.convert(markdown);

      const types = result.content.map((block) => block.type);
      expect(types).toContain("heading");
      expect(types).toContain("paragraph");
      expect(types).toContain("bulletList");
      expect(types).toContain("blockquote");
      expect(types).toContain("codeBlock");
    });
  });
});
