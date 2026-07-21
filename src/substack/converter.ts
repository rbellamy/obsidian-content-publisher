/**
 * Markdown to Substack JSON converter
 * Adapted from substack-mcp-plus Python implementation
 */

import {
  TextContent,
  TextMark,
  InlineContent,
  ParagraphBlock,
  HeaderBlock,
  ListItemBlock,
  BulletListBlock,
  OrderedListBlock,
  CodeBlock,
  BlockquoteBlock,
  ImageBlock,
  HorizontalRuleBlock,
  FootnoteAnchor,
  FootnoteBlock,
  SubstackBlock,
  SubstackDocument
} from "./types";

// Escape sequences for protected characters
const ESCAPED_ASTERISK = "\x00ESCAPED_ASTERISK\x00";
const ESCAPED_BRACKET_OPEN = "\x00ESCAPED_BRACKET_OPEN\x00";
const ESCAPED_BRACKET_CLOSE = "\x00ESCAPED_BRACKET_CLOSE\x00";
const ESCAPED_CARET = "\x00ESCAPED_CARET\x00";
const INLINE_FOOTNOTE_BRACKET_CLOSE =
  "\x00INLINE_FOOTNOTE_BRACKET_CLOSE\x00";

interface CodeFence {
  marker: "`" | "~";
  length: number;
}

interface FootnoteContext {
  definitions: Map<string, string>;
  references: string[];
}

interface ExtractedFootnotes {
  markdown: string;
  definitions: Map<string, string>;
}

type OrderedListDelimiter = "." | ")";

interface ParsedListParagraph {
  lineIndex: number;
  content: string;
}

interface ParsedListLine {
  lineIndex: number;
  markerIndent: number;
  contentIndent: number;
  ordered: boolean;
  orderedDelimiter: OrderedListDelimiter | null;
  orderedStart: number | null;
  paragraphs: ParsedListParagraph[];
}

type ListBlock = BulletListBlock | OrderedListBlock;

/**
 * Builder class for creating Substack JSON blocks
 */
class BlockBuilder {
  paragraph(content: string | InlineContent[]): ParagraphBlock {
    if (typeof content === "string") {
      return {
        type: "paragraph",
        content: [{ type: "text", text: content }]
      };
    }
    return { type: "paragraph", content };
  }

  hardBreak(): { type: "hardBreak" } {
    return { type: "hardBreak" };
  }

  footnoteAnchor(number: number): FootnoteAnchor {
    return {
      type: "footnoteAnchor",
      attrs: { number }
    };
  }

  footnote(number: number, content: SubstackBlock[]): FootnoteBlock {
    return {
      type: "footnote",
      attrs: { number },
      content: content.length > 0 ? content : [this.paragraph([])]
    };
  }

  header(content: InlineContent[], level: number): HeaderBlock {
    if (level < 1 || level > 6) {
      throw new Error("Header level must be between 1 and 6");
    }

    return {
      type: "heading",
      attrs: { level: level as 1 | 2 | 3 | 4 | 5 | 6 },
      content
    };
  }

  listItem(content: ListItemBlock["content"]): ListItemBlock {
    return {
      type: "listItem",
      content
    };
  }

  unorderedList(items: ListItemBlock[]): BulletListBlock {
    return {
      type: "bulletList",
      content: items
    };
  }

  orderedList(items: ListItemBlock[], start: number): OrderedListBlock {
    const list: OrderedListBlock = {
      type: "orderedList",
      content: items
    };
    if (start !== 1) {
      list.attrs = { start };
    }
    return list;
  }

  codeBlock(code: string, language: string = ""): CodeBlock {
    const block: CodeBlock = {
      type: "codeBlock",
      content: [{ type: "text", text: code }]
    };
    if (language) {
      block.attrs = { language };
    }
    return block;
  }

  blockquote(content: InlineContent[]): BlockquoteBlock {
    return {
      type: "blockquote",
      content: [this.paragraph(content)]
    };
  }

  image(src: string, alt: string, title: string = ""): ImageBlock {
    const attrs: ImageBlock["attrs"] = {
      src,
      fullscreen: false
    };
    if (alt) attrs.alt = alt;
    if (title) attrs.title = title;
    return {
      type: "image2",
      attrs
    };
  }

  horizontalRule(): HorizontalRuleBlock {
    return { type: "horizontal_rule" };
  }

  text(
    textContent: string,
    marks?: Array<"strong" | "em" | "code">
  ): TextContent {
    const textObj: TextContent = { type: "text", text: textContent };
    if (marks && marks.length > 0) {
      textObj.marks = marks.map((mark) => ({ type: mark }));
    }
    return textObj;
  }
}

/**
 * Converts Markdown text to Substack JSON block format
 */
export class MarkdownConverter {
  private builder: BlockBuilder;

  constructor() {
    this.builder = new BlockBuilder();
  }

  /**
   * Convert markdown text to Substack document format
   */
  convert(markdown: string): SubstackDocument {
    const blocks = this.convertToBlocks(markdown);
    return {
      type: "doc",
      content: blocks
    };
  }

  /**
   * Convert markdown text to Substack JSON blocks
   */
  convertToBlocks(markdown: string): SubstackBlock[] {
    if (!markdown || !markdown.trim()) {
      return [];
    }

    const extracted = this.extractFootnoteDefinitions(markdown);
    const footnotes: FootnoteContext = {
      definitions: extracted.definitions,
      references: []
    };
    const blocks = this.parseBlocks(extracted.markdown, footnotes);

    // Substack expects a one-to-one, sequential anchor/block pair for every
    // reference. Repeated Markdown references therefore duplicate the block.
    for (let i = 0; i < footnotes.references.length; i++) {
      const definition = footnotes.references[i] ?? "";
      blocks.push(
        this.builder.footnote(i + 1, this.parseBlocks(definition))
      );
    }

    return blocks;
  }

  private parseBlocks(
    markdown: string,
    footnotes?: FootnoteContext
  ): SubstackBlock[] {
    const blocks: SubstackBlock[] = [];
    const lines = markdown.split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (line === undefined) {
        i++;
        continue;
      }

      // Skip empty lines
      if (!line.trim()) {
        i++;
        continue;
      }

      // Check for code blocks
      if (line.trim().startsWith("```")) {
        const result = this.parseCodeBlock(lines, i);
        if (result.block) {
          blocks.push(result.block);
        }
        i = result.nextIndex;
        continue;
      }

      // Check for headers
      if (line.startsWith("#")) {
        const block = this.parseHeader(line, footnotes);
        if (block) {
          blocks.push(block);
          i++;
          continue;
        }
      }

      // Check for horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
        blocks.push(this.builder.horizontalRule());
        i++;
        continue;
      }

      // Check for blockquote
      if (line.startsWith(">")) {
        const result = this.parseBlockquote(lines, i, footnotes);
        if (result.block) {
          blocks.push(result.block);
        }
        i = result.nextIndex;
        continue;
      }

      // Check for lists
      if (this.parseListLine(line, i)) {
        const result = this.parseList(lines, i, footnotes);
        if (result.block) {
          blocks.push(result.block);
        }
        i = result.nextIndex;
        continue;
      }

      // Default to paragraph
      const result = this.parseParagraph(lines, i, footnotes);
      if (result.block) {
        blocks.push(result.block);
      }
      i = result.nextIndex;
    }

    return blocks;
  }

  /**
   * Extract Obsidian/GFM footnote definitions without touching fenced code.
   * Continuation lines use Obsidian's two-space indentation convention.
   */
  private extractFootnoteDefinitions(markdown: string): ExtractedFootnotes {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const bodyLines: string[] = [];
    const definitions = new Map<string, string>();
    let codeFence: CodeFence | null = null;
    let i = 0;

    while (i < lines.length) {
      const line = lines[i] ?? "";
      const trimmedLine = line.trim();
      const fenceRun = trimmedLine.match(/^(`{3,}|~{3,})/)?.[1];

      if (codeFence) {
        if (
          fenceRun &&
          fenceRun[0] === codeFence.marker &&
          fenceRun.length >= codeFence.length &&
          !trimmedLine.slice(fenceRun.length).trim()
        ) {
          codeFence = null;
        }
        bodyLines.push(line);
        i++;
        continue;
      }

      if (fenceRun) {
        codeFence = {
          marker: fenceRun[0] as "`" | "~",
          length: fenceRun.length
        };
        bodyLines.push(line);
        i++;
        continue;
      }

      const match = line.match(
        /^[ \t]{0,3}\[\^([^\]\n]+)\]:[ \t]*(.*)$/
      );

      if (!match || !match[1]) {
        bodyLines.push(line);
        i++;
        continue;
      }

      const label = this.normalizeFootnoteLabel(match[1]);
      const definitionLines = [match[2] ?? ""];
      let nextIndex = i + 1;

      while (nextIndex < lines.length) {
        const continuationLine = lines[nextIndex] ?? "";
        const continuation = continuationLine.match(/^(?: {2,}|\t)(.*)$/);
        if (continuation) {
          definitionLines.push(continuation[1] ?? "");
          nextIndex++;
          continue;
        }

        if (!continuationLine.trim()) {
          let followingIndex = nextIndex;
          while (
            followingIndex < lines.length &&
            !(lines[followingIndex] ?? "").trim()
          ) {
            followingIndex++;
          }

          const followingLine = lines[followingIndex] ?? "";
          if (/^(?: {2,}|\t)/.test(followingLine)) {
            while (nextIndex < followingIndex) {
              definitionLines.push("");
              nextIndex++;
            }
            continue;
          }
        }

        break;
      }

      if (label && !definitions.has(label)) {
        definitions.set(label, definitionLines.join("\n").trim());
      }

      // Preserve a block boundary where the definition was removed.
      bodyLines.push("");
      i = nextIndex;
    }

    return {
      markdown: bodyLines.join("\n"),
      definitions
    };
  }

  private normalizeFootnoteLabel(label: string): string {
    return label.trim().toLowerCase();
  }

  private parseHeader(
    line: string,
    footnotes?: FootnoteContext
  ): HeaderBlock | null {
    const match = line.match(/^(#{1,6})\s+(.+)$/);
    if (match && match[1] && match[2]) {
      const level = match[1].length;
      const content = this.parseInlineFormatting(match[2].trim(), footnotes);
      return this.builder.header(content, level);
    }
    return null;
  }

  private parseCodeBlock(
    lines: string[],
    start: number
  ): { block: CodeBlock | null; nextIndex: number } {
    const line = lines[start];
    if (!line || !line.trim().startsWith("```")) {
      return { block: null, nextIndex: start + 1 };
    }

    // Extract language if present
    const language = line.trim().slice(3).trim();

    // Find the closing ```
    const codeLines: string[] = [];
    let i = start + 1;
    while (i < lines.length) {
      const currentLine = lines[i];
      if (currentLine !== undefined && currentLine.trim() === "```") {
        const code = codeLines.join("\n");
        return {
          block: this.builder.codeBlock(code, language),
          nextIndex: i + 1
        };
      }
      codeLines.push(currentLine ?? "");
      i++;
    }

    // If no closing found, treat as paragraph
    return { block: null, nextIndex: start + 1 };
  }

  private parseBlockquote(
    lines: string[],
    start: number,
    footnotes?: FootnoteContext
  ): { block: BlockquoteBlock | null; nextIndex: number } {
    const quoteLines: string[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (!line || !line.trim().startsWith(">")) {
        break;
      }
      const content = line.trim().slice(1).trim();
      quoteLines.push(content);
      i++;
    }

    if (quoteLines.length > 0) {
      const quoteText = quoteLines.join(" ");
      return {
        block: this.builder.blockquote(
          this.parseInlineFormatting(quoteText, footnotes)
        ),
        nextIndex: i
      };
    }

    return { block: null, nextIndex: start + 1 };
  }

  private parseList(
    lines: string[],
    start: number,
    footnotes?: FootnoteContext
  ): { block: BulletListBlock | OrderedListBlock | null; nextIndex: number } {
    const listLines: ParsedListLine[] = [];
    const activeItems: ParsedListLine[] = [];
    let activeParagraph: ParsedListParagraph | null = null;
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (line === undefined) {
        i++;
        continue;
      }

      if (!line.trim()) {
        let nextIndex = i + 1;
        while (nextIndex < lines.length && !lines[nextIndex]?.trim()) {
          nextIndex++;
        }

        const nextLine = lines[nextIndex];
        if (nextLine === undefined) {
          break;
        }

        if (this.parseListLine(nextLine, nextIndex)) {
          i = nextIndex;
          continue;
        }

        if (this.startsStandaloneBlock(nextLine)) {
          break;
        }

        const owner = this.findListContinuationOwner(activeItems, nextLine);
        if (!owner) {
          break;
        }

        const paragraph = {
          lineIndex: nextIndex,
          content: nextLine.trim()
        };
        owner.paragraphs.push(paragraph);
        activeParagraph = paragraph;
        i = nextIndex + 1;
        continue;
      }

      const parsedLine = this.parseListLine(line, i);
      if (!parsedLine) {
        if (!activeParagraph || this.startsStandaloneBlock(line)) {
          break;
        }

        activeParagraph.content += ` ${line.trim()}`;
        i++;
        continue;
      }

      while (
        activeItems.length > 0 &&
        parsedLine.markerIndent <
          (activeItems[activeItems.length - 1]?.contentIndent ?? 0)
      ) {
        activeItems.pop();
      }

      const firstListLine = listLines[0];
      if (
        activeItems.length === 0 &&
        firstListLine &&
        (parsedLine.markerIndent < firstListLine.markerIndent ||
          parsedLine.ordered !== firstListLine.ordered ||
          (parsedLine.ordered &&
            parsedLine.orderedDelimiter !== firstListLine.orderedDelimiter))
      ) {
        break;
      }

      listLines.push(parsedLine);
      activeItems.push(parsedLine);
      activeParagraph = parsedLine.paragraphs[0] ?? null;
      i++;
    }

    const firstListLine = listLines[0];
    if (!firstListLine) {
      return { block: null, nextIndex: start + 1 };
    }

    const parsedList = this.buildList(
      listLines,
      0,
      firstListLine.markerIndent,
      firstListLine.ordered,
      firstListLine.orderedDelimiter,
      footnotes
    );
    const unconsumedLine = listLines[parsedList.nextItem];

    return {
      block: parsedList.block,
      nextIndex: unconsumedLine?.lineIndex ?? i
    };
  }

  private parseListLine(
    line: string,
    lineIndex: number
  ): ParsedListLine | null {
    const match = line.match(
      /^([ \t]*)(\d{1,9}[.)]|[-+*])([ \t]+)(.+)$/
    );
    if (!match || !match[2] || !match[4]) {
      return null;
    }

    const marker = match[2];
    const orderedMarker = marker.match(/^(\d{1,9})([.)])$/);
    const orderedDelimiter = orderedMarker?.[2];
    const markerIndent = this.getIndentWidth(match[1] ?? "");
    const markerEnd = markerIndent + marker.length;
    const orderedStart = orderedMarker?.[1]
      ? Number.parseInt(orderedMarker[1], 10)
      : null;

    return {
      lineIndex,
      markerIndent,
      contentIndent: this.getIndentWidth(match[3] ?? "", markerEnd),
      ordered: orderedMarker !== null,
      orderedDelimiter:
        orderedDelimiter === "." || orderedDelimiter === ")"
          ? orderedDelimiter
          : null,
      orderedStart:
        orderedStart !== null && Number.isSafeInteger(orderedStart)
          ? orderedStart
          : null,
      paragraphs: [{ lineIndex, content: match[4] }]
    };
  }

  private getIndentWidth(text: string, initialWidth = 0): number {
    const leadingWhitespace = text.match(/^[ \t]*/)?.[0] ?? "";
    let width = initialWidth;

    for (const character of leadingWhitespace) {
      width += character === "\t" ? 4 - (width % 4) : 1;
    }

    return width;
  }

  private findListContinuationOwner(
    lines: ParsedListLine[],
    continuationLine: string
  ): ParsedListLine | null {
    const indentation = this.getIndentWidth(continuationLine);

    for (let i = lines.length - 1; i >= 0; i--) {
      const candidate = lines[i];
      if (candidate && indentation >= candidate.contentIndent) {
        return candidate;
      }
    }

    return null;
  }

  private startsStandaloneBlock(line: string): boolean {
    const trimmedLine = line.trim();
    return (
      /^#{1,6}\s+/.test(line) ||
      line.startsWith(">") ||
      trimmedLine.startsWith("```") ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(trimmedLine) ||
      /^!\[[^\]]*\]\([^\s)]+(?:\s+"[^"]+")?\)$/.test(trimmedLine)
    );
  }

  private buildList(
    lines: ParsedListLine[],
    start: number,
    minimumIndent: number,
    ordered: boolean,
    orderedDelimiter: OrderedListDelimiter | null,
    footnotes?: FootnoteContext
  ): { block: ListBlock; nextItem: number } {
    const items: ListItemBlock[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (
        !line ||
        line.markerIndent < minimumIndent ||
        line.ordered !== ordered ||
        (ordered && line.orderedDelimiter !== orderedDelimiter)
      ) {
        break;
      }

      const firstParagraph = line.paragraphs[0];
      if (!firstParagraph) {
        break;
      }
      const itemContent: ListItemBlock["content"] = [
        this.builder.paragraph(
          this.parseInlineFormatting(firstParagraph.content, footnotes)
        )
      ];
      let paragraphIndex = 1;
      i++;

      while (paragraphIndex < line.paragraphs.length || i < lines.length) {
        const paragraph = line.paragraphs[paragraphIndex];
        const nestedLine = lines[i];
        const hasNestedList =
          nestedLine !== undefined &&
          nestedLine.markerIndent >= line.contentIndent;

        if (
          paragraph &&
          (!hasNestedList || paragraph.lineIndex < nestedLine.lineIndex)
        ) {
          itemContent.push(
            this.builder.paragraph(
              this.parseInlineFormatting(paragraph.content, footnotes)
            )
          );
          paragraphIndex++;
          continue;
        }

        if (!hasNestedList || !nestedLine) {
          break;
        }

        const nestedList = this.buildList(
          lines,
          i,
          line.contentIndent,
          nestedLine.ordered,
          nestedLine.orderedDelimiter,
          footnotes
        );
        itemContent.push(nestedList.block);
        i = nestedList.nextItem;
      }

      items.push(this.builder.listItem(itemContent));
    }

    const block = ordered
      ? this.builder.orderedList(items, lines[start]?.orderedStart ?? 1)
      : this.builder.unorderedList(items);
    return { block, nextItem: i };
  }

  private parseParagraph(
    lines: string[],
    start: number,
    footnotes?: FootnoteContext
  ): { block: ParagraphBlock | ImageBlock | null; nextIndex: number } {
    const paragraphLines: string[] = [];
    let i = start;

    while (i < lines.length) {
      const line = lines[i];
      if (line === undefined) {
        break;
      }

      const trimmedLine = line.trim();

      // Stop at empty lines or special syntax
      if (
        !trimmedLine ||
        line.startsWith("#") ||
        line.startsWith(">") ||
        trimmedLine.startsWith("```") ||
        this.parseListLine(line, i) !== null ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(trimmedLine)
      ) {
        break;
      }

      paragraphLines.push(line);
      i++;
    }

    if (paragraphLines.length > 0) {
      // Check for images first (single line only)
      if (paragraphLines.length === 1 && paragraphLines[0]) {
        const imgMatch = paragraphLines[0]
          .trim()
          .match(/^!\[([^\]]*)\]\(([^\s)]+)(?:\s+"([^"]+)")?\)$/);
        if (imgMatch) {
          const altText = imgMatch[1] ?? "";
          const src = imgMatch[2] ?? "";
          const caption = imgMatch[3] ?? "";
          return {
            block: this.builder.image(src, altText, caption),
            nextIndex: i
          };
        }
      }

      // Parse each line and insert hardBreak between lines
      const content: InlineContent[] = [];
      for (let j = 0; j < paragraphLines.length; j++) {
        const line = paragraphLines[j];
        if (line === undefined) continue;

        const lineContent = this.parseInlineFormatting(line, footnotes);
        content.push(...lineContent);

        // Add hardBreak between lines (not after the last line)
        if (j < paragraphLines.length - 1) {
          content.push(this.builder.hardBreak());
        }
      }

      return { block: this.builder.paragraph(content), nextIndex: i };
    }

    return { block: null, nextIndex: start + 1 };
  }

  private parseInlineFormatting(
    text: string,
    footnotes?: FootnoteContext
  ): InlineContent[] {
    // Handle escaped characters
    const escapedText = text
      .replace(/\\\*/g, ESCAPED_ASTERISK)
      .replace(/\\\[/g, ESCAPED_BRACKET_OPEN)
      .replace(/\\\]/g, ESCAPED_BRACKET_CLOSE)
      .replace(/\\\^/g, ESCAPED_CARET);
    const processedText = this.protectInlineFootnoteBrackets(escapedText);

    const elements: InlineContent[] = [];
    let remaining = processedText;

    const patterns: Array<{ regex: RegExp; type: string }> = [
      { regex: /\*\*\*([^*]+)\*\*\*/, type: "bold_italic" },
      { regex: /\*\*([^*]+)\*\*/, type: "bold" },
      { regex: /\*([^*]+)\*/, type: "italic" },
      { regex: /\[([^\]]+)\]\(([^)]+)\)/, type: "link" },
      { regex: /`([^`]+)`/, type: "code" },
      { regex: /\[\^([^\]\n]+)\]/, type: "footnote_reference" },
      { regex: /\^\[([^\]\n]+)\]/, type: "inline_footnote" }
    ];

    while (remaining) {
      let earliestPos = remaining.length;
      let nextMatch: RegExpExecArray | null = null;
      let nextType: string | null = null;

      for (const { regex, type } of patterns) {
        const match = regex.exec(remaining);
        if (match && match.index < earliestPos) {
          earliestPos = match.index;
          nextMatch = match;
          nextType = type;
        }
      }

      if (nextMatch && nextType) {
        // Add text before the match
        if (nextMatch.index > 0) {
          const plainText = remaining.slice(0, nextMatch.index);
          elements.push(
            this.restoreEscapedChars({ type: "text", text: plainText })
          );
        }

        // Add the formatted element
        switch (nextType) {
        case "bold_italic":
          elements.push(
            ...this.applyMarks(
              this.parseInlineFormatting(nextMatch[1] ?? "", footnotes),
              [{ type: "strong" }, { type: "em" }]
            )
          );
          break;
        case "bold":
          elements.push(
            ...this.applyMarks(
              this.parseInlineFormatting(nextMatch[1] ?? "", footnotes),
              [{ type: "strong" }]
            )
          );
          break;
        case "italic":
          elements.push(
            ...this.applyMarks(
              this.parseInlineFormatting(nextMatch[1] ?? "", footnotes),
              [{ type: "em" }]
            )
          );
          break;
        case "link":
          elements.push(
            ...this.applyMarks(
              this.parseInlineFormatting(nextMatch[1] ?? "", footnotes),
              [
                {
                  type: "link",
                  attrs: { href: nextMatch[2] ?? "" }
                }
              ]
            )
          );
          break;
        case "code":
          elements.push(
            this.restoreEscapedChars(
              this.builder.text(nextMatch[1] ?? "", ["code"])
            )
          );
          break;
        case "footnote_reference": {
          const label = this.normalizeFootnoteLabel(nextMatch[1] ?? "");
          const definition = footnotes?.definitions.get(label);
          if (definition !== undefined && footnotes) {
            footnotes.references.push(definition);
            elements.push(
              this.builder.footnoteAnchor(footnotes.references.length)
            );
          } else {
            elements.push(
              this.restoreEscapedChars(
                this.builder.text(nextMatch[0])
              )
            );
          }
          break;
        }
        case "inline_footnote":
          if (footnotes) {
            footnotes.references.push(
              (nextMatch[1] ?? "").replace(
                new RegExp(INLINE_FOOTNOTE_BRACKET_CLOSE, "g"),
                "]"
              )
            );
            elements.push(
              this.builder.footnoteAnchor(footnotes.references.length)
            );
          } else {
            elements.push(
              this.restoreEscapedChars(
                this.builder.text(nextMatch[0])
              )
            );
          }
          break;
        }

        remaining = remaining.slice(nextMatch.index + nextMatch[0].length);
      } else {
        // No more formatting, add the rest as plain text
        elements.push(
          this.restoreEscapedChars({ type: "text", text: remaining })
        );
        break;
      }
    }

    return elements.length > 0
      ? this.coalescePlainText(elements)
      : [{ type: "text", text: "" }];
  }

  /**
   * Protect closing brackets nested inside Obsidian inline footnotes so the
   * inline matcher can include Markdown links and other bracketed content.
   */
  private protectInlineFootnoteBrackets(text: string): string {
    let protectedText = "";
    let cursor = 0;

    while (cursor < text.length) {
      const start = text.indexOf("^[", cursor);
      if (start === -1) {
        protectedText += text.slice(cursor);
        break;
      }

      let depth = 1;
      let end = -1;
      let content = "";

      for (let i = start + 2; i < text.length; i++) {
        const character = text[i] ?? "";
        if (character === "[") {
          depth++;
          content += character;
        } else if (character === "]") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
          content += INLINE_FOOTNOTE_BRACKET_CLOSE;
        } else {
          content += character;
        }
      }

      if (end === -1) {
        protectedText += text.slice(cursor);
        break;
      }

      protectedText += `${text.slice(cursor, start)}^[${content}]`;
      cursor = end + 1;
    }

    return protectedText;
  }

  private applyMarks(
    elements: InlineContent[],
    marks: TextMark[]
  ): InlineContent[] {
    return elements.map((element) => {
      if (element.type !== "text") {
        return element;
      }

      return {
        ...element,
        marks: [...(element.marks ?? []), ...marks]
      };
    });
  }

  private coalescePlainText(elements: InlineContent[]): InlineContent[] {
    const merged: InlineContent[] = [];

    for (const element of elements) {
      const previous = merged[merged.length - 1];
      if (
        element.type === "text" &&
        previous?.type === "text" &&
        !element.marks &&
        !previous.marks
      ) {
        previous.text += element.text;
      } else {
        merged.push(element);
      }
    }

    return merged;
  }

  private restoreEscapedChars(element: TextContent): TextContent {
    if (element.text) {
      element.text = element.text
        .replace(new RegExp(ESCAPED_ASTERISK, "g"), "*")
        .replace(new RegExp(ESCAPED_BRACKET_OPEN, "g"), "[")
        .replace(new RegExp(ESCAPED_BRACKET_CLOSE, "g"), "]")
        .replace(new RegExp(ESCAPED_CARET, "g"), "^")
        .replace(new RegExp(INLINE_FOOTNOTE_BRACKET_CLOSE, "g"), "]");
    }
    return element;
  }
}
